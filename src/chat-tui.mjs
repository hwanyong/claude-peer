// The new TUI's conversation screen (docs/04-improvement-plan.md 7.2 ~ 7.7, card k81) on pi-tui 1.10.0.
// It is a client of a session socket (src/session.mjs): `claude-peer tui` starts a SessionHost in the
// same process and connects to it, as the old TUI (src/tui.mjs, `tui --classic`) does. The screen is
// the terminal's main screen (TuiMainScreen): a finished message is written once and then stays in the
// terminal's scrollback; only the lines below the last finished one are drawn again (the answer being
// streamed, the permission prompt, the editor and the status lines).
import {
  Box,
  Container,
  Editor,
  Markdown,
  ProcessTerminal,
  Text,
  TuiMainScreen,
  isKeyRelease,
  matchesKey,
  truncateToWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import { displayText } from './display-text.mjs';
import { EVENTS } from './events.mjs';
import { settledMarkdown } from './markdown-stream.mjs';

const ESC = '\x1b[';
const style = (code) => (s) => `${ESC}${code}m${s}${ESC}0m`;
const dim = style(2);
const bold = style(1);
const cyan = style(36);
const yellow = style(33);
const green = style(32);
const red = style(31);
const inverse = style(7);

// The thread of the local user's prompts: attach and the old TUI use the same one (src/session.mjs).
const THREAD = 'tui';

const MARKDOWN_THEME = {
  heading: bold,
  link: cyan,
  linkUrl: dim,
  code: yellow,
  codeBlock: (s) => s,
  codeBlockBorder: dim,
  quote: dim,
  quoteBorder: dim,
  hr: dim,
  listBullet: cyan,
  bold,
  italic: style(3),
  strikethrough: style(9),
  underline: style(4),
};
// Every text a Markdown component draws goes through displayText (NFC, 7.3).
const MARKDOWN_OPTIONS = { transform: (markdown) => displayText(markdown) };

// The user's messages (sent, steer, queue) in a block: 256-color background 238 (#444444) with text
// color 255 (#eeeeee), the version the user approved in a real terminal on 2026-12-16 (7.2). The text
// color is set too, so the contrast is the same on dark and light terminals, and 256 colors draw the
// same in a terminal without truecolor (macOS Terminal.app). Markdown inside the block ends its styles
// with a full reset (CSI 0 m or CSI m) or the default colors (39, 49: pi-tui ends a wrapped table cell
// with CSI 22;23;24;25;27;28;29;39 m), which also end the block's colors, so both are set again after each.
const USER_BLOCK_STYLE = `${ESC}48;5;238m${ESC}38;5;255m`;
const SGR = /\x1b\[([0-9;:]*)m/g;

// Whether an SGR's parameters end a color: 0 (or none), 39 or 49. The arguments of 38 and 48 (5;n or
// 2;r;g;b) are skipped: in 38;5;39 the 39 is a color.
function endsBlockColor(params) {
  const list = params.split(';');
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i];
    if (p == '' || p == '0' || p == '39' || p == '49') return true;
    if (p == '38' || p == '48') i += list[i + 1] == '5' ? 2 : list[i + 1] == '2' ? 4 : 0;
  }
  return false;
}

const userBlockBg = (s) =>
  `${USER_BLOCK_STYLE}${s.replace(SGR, (sgr, params) => (endsBlockColor(params) ? `${sgr}${USER_BLOCK_STYLE}` : sgr))}${ESC}0m`;

const EDITOR_THEME = {
  borderColor: dim,
  selectList: { selectedPrefix: cyan, selectedText: inverse, description: dim, scrollInfo: dim, noMatch: dim },
};

// The permission modes in Shift+Tab order (7.5) and the session.configure patch of each. The ask mode
// is the engine's `ask` setting (EngineTaskRunner, card k77).
const PERMISSION_MODES = Object.freeze([
  { id: 'read-only', patch: { readOnly: true, ask: false } },
  { id: 'ask', patch: { readOnly: false, ask: true } },
  { id: 'write', patch: { readOnly: false, ask: false } },
]);

function permissionMode(settings) {
  if (settings.readOnly) return 'read-only';
  return settings.ask ? 'ask' : 'write';
}

// The answers of a permission request (src/engine-runner.mjs PERMISSION_DECISIONS), in the order the
// engine lists them; the number key of each is its place in the request's decisions.
const DECISION_LABELS = Object.freeze({
  allow_once: 'Allow once',
  allow_session: 'Allow this same request for the rest of the session',
  deny: 'Deny',
  deny_with_instruction: 'Deny and tell Claude what to do instead',
});

// Milliseconds after a permission prompt appears in which its keys (numbers, up, down, Enter) do
// nothing: a key typed for the editor just as the prompt appeared must not answer it or choose for it.
const PROMPT_GUARD_MS = 400;

// The answer the first up or down chooses: the one that lets nothing run.
const FIRST_CHOICE = 'deny';

// Lines of one tool call shown by Ctrl+O; the rest is counted.
const TOOL_LINES_MAX = 200;

// Signals that end the screen as Ctrl+C twice does. In raw mode Ctrl+C is a key, so SIGINT comes from
// outside (kill -INT).
const QUIT_SIGNALS = Object.freeze(['SIGTERM', 'SIGHUP', 'SIGINT']);

const KEY_HINT = 'Enter send/steer · Tab queue · Esc stop · Shift+Tab mode · Ctrl+O tools · Ctrl+L redraw · Ctrl+C clear/exit';

// What a tool call is about, on one line: the file, the command or the pattern it was given.
function toolTarget(input) {
  if (!input || typeof input !== 'object') return '';
  const value = input.file_path ?? input.command ?? input.pattern ?? input.path ?? input.url ?? input.description;
  const text = typeof value === 'string' ? value : JSON.stringify(input);
  return text.replace(/\s*\n\s*/g, ' ');
}

// One tool call: a line with its name, target and state; Ctrl+O shows its input and output under it.
class ToolCall {
  constructor(view, { threadId, name, input }) {
    this.view = view;
    this.threadId = threadId;
    this.name = name || '?';
    this.input = input;
    // running, done, error, or stopped: the turn ended (interrupted, failed) with no tool.end for it
    this.state = 'running';
    this.output = '';
  }

  end({ isError, content }) {
    this.state = isError ? 'error' : 'done';
    this.output = typeof content === 'string' ? content : JSON.stringify(content ?? '');
  }

  stop() {
    this.state = 'stopped';
  }

  render(width) {
    const mark = { running: yellow('*'), done: green('✓'), error: red('✗'), stopped: dim('-') }[this.state];
    const head = truncateToWidth(` ${mark} ${bold(displayText(this.name))} ${dim(displayText(toolTarget(this.input)))}`, width);
    if (!this.view.expanded) return [head];
    const output = this.state == 'done' || this.state == 'error' ? ['', ...displayText(this.output).replace(/\n+$/, '').split('\n')] : [];
    const body = [...displayText(JSON.stringify(this.input ?? {}, null, 2)).split('\n'), ...output];
    const shown = body.slice(0, TOOL_LINES_MAX);
    if (body.length > shown.length) shown.push(`(${body.length - shown.length} more lines)`);
    const lines = [head];
    for (const line of shown) lines.push(...wrapTextWithAnsi(dim(`   ${line}`), width));
    return lines;
  }

  invalidate() {}
}

// An answer being streamed: whole lines only, a code fence or a table once it is closed (7.3).
class AnswerStream {
  constructor() {
    this.text = '';
    this.component = new Markdown('', 1, 0, MARKDOWN_THEME, undefined, MARKDOWN_OPTIONS);
  }

  append(delta) {
    this.text += delta;
    this.component.setText(settledMarkdown(this.text));
  }

  finish() {
    this.component.setText(this.text);
  }
}

// The permission prompt of the ask mode (7.6), over the editor: the first waiting request and its
// answers with their number keys.
class PermissionPrompt {
  constructor(view) {
    this.view = view;
  }

  render(width) {
    const request = this.view.permissions[0];
    if (!request) return [];
    const more = this.view.permissions.length > 1 ? dim(` (${this.view.permissions.length - 1} more waiting)`) : '';
    const lines = [dim('─'.repeat(width)), truncateToWidth(` ${bold(displayText(request.toolName))} asks for permission${more}`, width)];
    const target = toolTarget(request.input);
    if (target) lines.push(...wrapTextWithAnsi(`   ${displayText(target)}`, width));
    // Claude Code's description of a Write is the file's own path again, of a Bash call what it does
    const described = request.description && !target.endsWith(request.description) ? request.description : null;
    const reason = request.decisionReason || request.title || described;
    if (reason) lines.push(...wrapTextWithAnsi(dim(`   ${displayText(reason)}`), width));
    request.decisions.forEach((decision, i) => {
      const label = ` ${i + 1}. ${DECISION_LABELS[decision] ?? displayText(decision)}`;
      lines.push(truncateToWidth(this.view.choiceMoved && i == this.view.choice ? inverse(label) : label, width));
    });
    if (this.view.instructing) lines.push(...wrapTextWithAnsi(cyan(' Type what Claude should do instead and press Enter. Esc goes back.'), width));
    return lines;
  }

  invalidate() {}
}

// The two lines under the editor: the session's state (7.7), then a notice or the key hint.
class StatusLines {
  constructor(view) {
    this.view = view;
  }

  render(width) {
    const view = this.view;
    const s = view.settings;
    const parts = [displayText(s.model || '?')];
    if (s.effort) parts.push(`effort ${displayText(s.effort)}`);
    parts.push(permissionMode(s));
    // what changes while a turn runs comes before what stays: a narrow line is cut from the end
    parts.push(`queue ${view.queued.filter((q) => !q.started).length}`);
    if (view.working()) parts.push(yellow('working'));
    parts.push(`context ${view.context ? `${view.context.percentage}%` : '-'}`);
    parts.push(`$${Number(view.costUsd).toFixed(4)}`);
    if (Number(s.maxBudgetUsd) > 0) parts.push(`limit $${Number(s.maxBudgetUsd).toFixed(2)}/task`);
    parts.push(displayText(view.handle || 'no peer-bridge'));
    return [
      truncateToWidth(` ${parts.join(' · ')}`, width),
      truncateToWidth(dim(` ${displayText(view.notice || KEY_HINT)}`), width),
    ];
  }

  invalidate() {}
}

// Runs the conversation screen on clientConn (connectSessionClient) until the user exits or the session
// closes. terminal is pi-tui's ProcessTerminal unless given.
export async function runChatTui({ clientConn, terminal = new ProcessTerminal() } = {}) {
  if (!clientConn) throw new Error('clientConn is required');
  const snapshot = await clientConn.request('session.snapshot');
  const tui = new TuiMainScreen(terminal);
  const history = new Container();
  const editor = new Editor(tui, EDITOR_THEME);

  const view = {
    settings: { ...(snapshot.settings || {}) },
    handle: snapshot.handle || null,
    costUsd: Number(snapshot.usage?.total_cost_usd) || 0,
    context: null,
    // prompts of this client still waiting for their turn's result (session.prompt, steer, queue)
    inflight: new Set(),
    // queue prompts sent while a turn ran: { id, started }; started once the turn before them ended
    queued: [],
    // background turns of THREAD running (a Bash command Claude Code moved to the background ended)
    backgroundTurns: 0,
    // prompts this client drew itself, { id, text }: their turn.start / turn.input events are not drawn
    // again; one whose request failed is taken out
    echoes: [],
    // threadId -> AnswerStream being streamed
    streams: new Map(),
    // tool_use id -> ToolCall
    tools: new Map(),
    // permission.request events waiting for an answer; the first is shown
    permissions: [...(snapshot.pendingPermissions || [])],
    // the answer ↑/↓ chose; Enter takes it only once the user moved it (no answer is chosen by default,
    // and the first move chooses FIRST_CHOICE)
    choice: 0,
    choiceMoved: false,
    // when the shown request appeared (PROMPT_GUARD_MS)
    promptShownAt: Date.now(),
    // requestId of the permission request whose instruction the editor takes (deny_with_instruction)
    instructing: null,
    // the editor's text while it takes an instruction, put back afterwards
    draft: '',
    expanded: false,
    notice: '',
    ctrlC: 0,
    working: () => view.inflight.size > 0 || view.backgroundTurns > 0,
  };

  const permissionPrompt = new PermissionPrompt(view);
  const status = new StatusLines(view);
  tui.addChild(history);
  tui.addChild(permissionPrompt);
  tui.addChild(editor);
  tui.addChild(status);
  tui.setFocus(editor);

  let nextId = 1;
  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  let stopped = false;

  const render = () => {
    if (!stopped) tui.requestRender();
  };
  const notify = (text) => {
    view.notice = text;
    render();
  };
  // line: a styled line; each value in it from outside has gone through displayText
  const addLine = (line) => {
    history.addChild(new Text(line, 1, 0));
    render();
  };
  const addUserMessage = (text, label = null) => {
    const box = new Box(1, 1, userBlockBg);
    box.addChild(new Markdown(label ? `**[${label}]** ${text}` : text, 0, 0, MARKDOWN_THEME, undefined, MARKDOWN_OPTIONS));
    history.addChild(box);
    render();
  };
  // a thread other than THREAD (a peer's), as drawn
  const threadLabel = (threadId) => (threadId && threadId != THREAD ? displayText(threadId) : null);

  const finishStream = (threadId) => {
    const stream = view.streams.get(threadId);
    if (!stream) return;
    stream.finish();
    view.streams.delete(threadId);
  };

  const refreshContext = async () => {
    try {
      const res = await clientConn.request('session.context', { threadId: THREAD });
      // null: no open query (closed after --query-idle, or not opened yet)
      view.context = res?.context ?? null;
      render();
    } catch {
      // an older session without session.context: the status line shows "-"
    }
  };

  // Draws a prompt of the local user, sends it and waits for the result of the turn it went into.
  // label: the block's label (steer, queue).
  const sendPrompt = async (method, text, { queued = false, label = null } = {}) => {
    const id = nextId++;
    view.echoes.push({ id, text });
    addUserMessage(displayText(text), label);
    view.inflight.add(id);
    if (queued) view.queued.push({ id, started: false });
    render();
    try {
      await clientConn.request(method, { prompt: text, threadId: THREAD }, 0);
    } catch (err) {
      view.echoes = view.echoes.filter((e) => e.id != id);
      addLine(red(`[error] ${method}: ${displayText(err.message)}`));
    } finally {
      view.inflight.delete(id);
      view.queued = view.queued.filter((q) => q.id != id);
      render();
    }
  };

  const answerPermission = async (requestId, decision, message) => {
    try {
      await clientConn.request('session.permission', { requestId, decision, ...(message ? { message } : {}) });
    } catch (err) {
      addLine(red(`[error] session.permission: ${displayText(err.message)}`));
    }
  };

  const endInstruction = () => {
    view.instructing = null;
    editor.setText(view.draft);
    view.draft = '';
    render();
  };

  // A request became the shown one: no answer chosen, and its keys wait PROMPT_GUARD_MS.
  const showPrompt = () => {
    view.choice = 0;
    view.choiceMoved = false;
    view.promptShownAt = Date.now();
  };

  const choose = (index) => {
    const request = view.permissions[0];
    const decision = request?.decisions[index];
    if (!decision) return;
    view.choice = index;
    if (decision == 'deny_with_instruction') {
      view.instructing = request.requestId;
      // expanded: setText('') drops the editor's pastes, so a marker ([paste #1 +12 lines]) put back
      // would be sent as it is
      view.draft = editor.getExpandedText();
      editor.setText('');
      render();
      return;
    }
    answerPermission(request.requestId, decision);
  };

  // Stops the screen and ends runChatTui: with err, runChatTui rejects with it.
  const quit = (err = null) => {
    if (stopped) return;
    stopped = true;
    for (const signal of QUIT_SIGNALS) process.off(signal, onSignal);
    process.off('uncaughtException', onUncaught);
    clientConn.setOnEvent?.(null);
    clientConn.setOnDisconnect?.(null);
    tui.stop();
    if (err) rejectDone(err);
    else resolveDone();
  };
  const onSignal = () => quit();
  // An error thrown from a timer, as pi-tui's render throws for a line wider than the terminal (after
  // restoring the terminal): runChatTui rejects, so its caller's finally removes the session socket.
  const onUncaught = (err) => quit(err);

  editor.onSubmit = (text) => {
    if (view.instructing) {
      if (!text.trim()) return;
      const requestId = view.instructing;
      answerPermission(requestId, 'deny_with_instruction', text);
      endInstruction();
      return;
    }
    if (!text.trim()) return;
    editor.addToHistory(text);
    const steer = view.working();
    sendPrompt(steer ? 'session.steer' : 'session.prompt', text, { label: steer ? 'steer' : null });
  };

  const onEvent = (evt) => {
    if (!evt || typeof evt !== 'object') return;
    const label = threadLabel(evt.threadId);
    switch (evt.type) {
      case EVENTS.TURN_START:
      case EVENTS.TURN_INPUT: {
        if (evt.origin == 'background') {
          if (!label) view.backgroundTurns += 1;
          addLine(dim(`${label ? `[${label}] ` : ''}(a background command ended; Claude continues)`));
          return;
        }
        const echo = !label ? view.echoes.findIndex((e) => e.text == evt.prompt) : -1;
        if (echo >= 0) {
          view.echoes.splice(echo, 1);
          return;
        }
        const kind = evt.type == EVENTS.TURN_INPUT ? 'steer' : evt.delivery == 'queue' ? null : evt.delivery;
        addUserMessage(displayText(evt.prompt ?? ''), [label, kind].filter(Boolean).join(' ') || null);
        return;
      }
      case EVENTS.TEXT_DELTA: {
        let stream = view.streams.get(evt.threadId);
        if (!stream) {
          if (label) history.addChild(new Text(dim(`[${label}]`), 1, 0));
          stream = new AnswerStream();
          view.streams.set(evt.threadId, stream);
          history.addChild(stream.component);
        }
        stream.append(evt.text || '');
        render();
        return;
      }
      case EVENTS.TOOL_START: {
        finishStream(evt.threadId);
        const tool = new ToolCall(view, evt);
        if (evt.id) view.tools.set(evt.id, tool);
        history.addChild(tool);
        render();
        return;
      }
      case EVENTS.TOOL_END: {
        const tool = view.tools.get(evt.id);
        if (!tool) return;
        tool.end(evt);
        view.tools.delete(evt.id);
        render();
        return;
      }
      case EVENTS.TURN_END: {
        finishStream(evt.threadId);
        for (const [id, tool] of view.tools) {
          if (tool.threadId != evt.threadId) continue;
          tool.stop();
          view.tools.delete(id);
        }
        view.costUsd += Number(evt.costUsd) || 0;
        if (!label) {
          if (evt.origin == 'background') view.backgroundTurns = Math.max(0, view.backgroundTurns - 1);
          const next = view.queued.find((q) => !q.started);
          if (evt.origin != 'background' && next) next.started = true;
        }
        if (evt.error) addLine(red(`${label ? `[${label}] ` : ''}[error] ${displayText(evt.error)}`));
        else if (evt.stopReason == 'interrupted') addLine(dim(`${label ? `[${label}] ` : ''}(interrupted)`));
        if (!label) refreshContext();
        render();
        return;
      }
      case EVENTS.PERMISSION_REQUEST:
        view.permissions.push(evt);
        if (view.permissions.length == 1) showPrompt();
        render();
        return;
      case EVENTS.PERMISSION_RESOLVED:
        if (view.instructing == evt.requestId) endInstruction();
        if (view.permissions[0]?.requestId == evt.requestId) showPrompt();
        view.permissions = view.permissions.filter((p) => p.requestId != evt.requestId);
        render();
        return;
      case EVENTS.CONFIG_UPDATED:
        if (evt.settings) view.settings = { ...evt.settings };
        render();
        return;
      case EVENTS.PEER_INBOUND:
        addLine(dim(`[peer <- ${displayText(evt.senderHandle || evt.from || '?')}] ${displayText(evt.preview || '')}`));
        return;
      case EVENTS.QUERY_WAITING:
        notify(`waiting for a free query (--max-queries ${evt.maxQueries})`);
        return;
      default:
    }
  };

  // Keys of the screen, before the editor gets them. pi-tui hands the editor no key release, but a
  // listener gets them all (Kitty flag 2): a release is passed on here, so one press counts once
  // (7.10, "다른 점" 3). matchesKey compares the base layout key under the Kitty protocol, so Ctrl+C in
  // the Korean input mode is Ctrl+C, not Ctrl+ㅊ (7.4).
  tui.addInputListener((data) => {
    if (isKeyRelease(data)) return undefined;
    if (matchesKey(data, 'ctrl+c')) {
      if (editor.getText().length > 0) {
        editor.setText('');
        view.ctrlC = 0;
        render();
        return { consume: true };
      }
      if (view.instructing) {
        endInstruction();
        return { consume: true };
      }
      view.ctrlC += 1;
      if (view.ctrlC >= 2) {
        quit();
        return { consume: true };
      }
      notify('Press Ctrl+C again to exit');
      return { consume: true };
    }
    view.ctrlC = 0;
    if (view.notice) view.notice = '';

    const request = view.permissions[0];
    if (request && !view.instructing) {
      const settled = Date.now() - view.promptShownAt >= PROMPT_GUARD_MS;
      const count = request.decisions.length;
      // matchesKey: a digit with NumLock or CapsLock on comes as CSI 49;129 u under the Kitty protocol
      const number = request.decisions.findIndex((_, i) => matchesKey(data, String(i + 1)));
      if (number >= 0) {
        if (settled) choose(number);
        return { consume: true };
      }
      if (matchesKey(data, 'up') || matchesKey(data, 'down')) {
        if (!settled) return { consume: true };
        const step = matchesKey(data, 'up') ? -1 : 1;
        const first = request.decisions.indexOf(FIRST_CHOICE);
        view.choice = view.choiceMoved ? (view.choice + step + count) % count : first >= 0 ? first : count - 1;
        view.choiceMoved = true;
        render();
        return { consume: true };
      }
      // Enter is CR (or the Kitty Enter key): without the Kitty protocol matchesKey takes LF too, which
      // is Ctrl+J, the editor's new line
      if (matchesKey(data, 'enter') && data != '\n') {
        if (settled && view.choiceMoved) choose(view.choice);
        else notify(`Answer the permission prompt: 1 ~ ${count}, or ↑/↓ then Enter`);
        return { consume: true };
      }
    }
    if (matchesKey(data, 'escape')) {
      if (view.instructing) {
        endInstruction();
        return { consume: true };
      }
      if (!view.working()) return undefined;
      clientConn.request('session.interrupt', { threadId: THREAD }).catch((err) => addLine(red(`[error] session.interrupt: ${displayText(err.message)}`)));
      return { consume: true };
    }
    if (matchesKey(data, 'tab') && view.working() && !view.instructing && editor.getText().trim()) {
      // expanded: a pasted text shows as a marker in getText; a paste of blank lines sends nothing
      const text = editor.getExpandedText();
      if (!text.trim()) return { consume: true };
      editor.addToHistory(text);
      editor.setText('');
      sendPrompt('session.queue', text, { queued: true, label: 'queue' });
      return { consume: true };
    }
    if (matchesKey(data, 'shift+tab')) {
      const current = PERMISSION_MODES.findIndex((m) => m.id == permissionMode(view.settings));
      const next = PERMISSION_MODES[(current + 1) % PERMISSION_MODES.length];
      clientConn
        .request('session.configure', { patch: next.patch })
        .then((res) => {
          if (res?.settings) view.settings = { ...res.settings };
          render();
        })
        .catch((err) => addLine(red(`[error] session.configure: ${displayText(err.message)}`)));
      return { consume: true };
    }
    if (matchesKey(data, 'ctrl+o')) {
      view.expanded = !view.expanded;
      history.invalidate();
      render();
      return { consume: true };
    }
    if (matchesKey(data, 'ctrl+l')) {
      tui.requestRender(true);
      return { consume: true };
    }
    if (matchesKey(data, 'ctrl+t')) {
      notify('The session list (Ctrl+T) is not in this version yet.');
      return { consume: true };
    }
    // A paste or typed text in NFD (a file name copied on macOS) goes into the editor composed (7.3).
    const composed = data.normalize('NFC');
    return composed == data ? undefined : { data: composed };
  });

  addLine(`${bold('claude-peer')} ${dim(displayText(snapshot.cwd || process.cwd()))}`);
  if (!view.settings.hasApiKey) {
    addLine(red('No API key: set CLAUDE_PEER_API_KEY or ~/.config/claude-peer/.env, or enter one with `claude-peer tui --classic` (Settings).'));
  }
  clientConn.setOnEvent?.(onEvent);
  clientConn.setOnDisconnect?.(() => {
    if (stopped) return;
    history.addChild(new Text(red('The session closed.'), 1, 0));
    // now: quit stops the screen before a requested render would run
    tui.renderNow();
    quit();
  });
  for (const signal of QUIT_SIGNALS) process.on(signal, onSignal);
  process.on('uncaughtException', onUncaught);
  tui.start();
  refreshContext();
  await done;
}
