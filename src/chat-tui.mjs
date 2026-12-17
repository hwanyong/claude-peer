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
// with a full reset (CSI 0 m), which also ends the background, so both colors are set again after it.
const USER_BLOCK_STYLE = `${ESC}48;5;238m${ESC}38;5;255m`;
const userBlockBg = (s) => `${USER_BLOCK_STYLE}${s.replaceAll(`${ESC}0m`, `${ESC}0m${USER_BLOCK_STYLE}`)}${ESC}0m`;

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

// Milliseconds after a permission prompt appears in which its keys do nothing: a number or Enter typed
// for the editor just as the prompt appeared must not answer it.
const PROMPT_GUARD_MS = 400;

// Lines of one tool call shown by Ctrl+O; the rest is counted.
const TOOL_LINES_MAX = 200;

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
  constructor(view, { name, input }) {
    this.view = view;
    this.name = name || '?';
    this.input = input;
    this.state = 'running';
    this.output = '';
  }

  end({ isError, content }) {
    this.state = isError ? 'error' : 'done';
    this.output = typeof content === 'string' ? content : JSON.stringify(content ?? '');
  }

  render(width) {
    const mark = this.state == 'running' ? yellow('*') : this.state == 'done' ? green('✓') : red('✗');
    const head = truncateToWidth(` ${mark} ${bold(displayText(this.name))} ${dim(displayText(toolTarget(this.input)))}`, width);
    if (!this.view.expanded) return [head];
    const body = [
      ...JSON.stringify(this.input ?? {}, null, 2).split('\n'),
      ...(this.state == 'running' ? [] : ['', ...this.output.replace(/\n+$/, '').split('\n')]),
    ];
    const shown = body.slice(0, TOOL_LINES_MAX);
    if (body.length > shown.length) shown.push(`(${body.length - shown.length} more lines)`);
    const lines = [head];
    for (const line of shown) lines.push(...wrapTextWithAnsi(dim(`   ${displayText(line)}`), width));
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
      const label = ` ${i + 1}. ${DECISION_LABELS[decision] ?? decision}`;
      lines.push(truncateToWidth(this.view.choiceMoved && i == this.view.choice ? inverse(label) : label, width));
    });
    if (this.view.instructing) lines.push(cyan(' Type what Claude should do instead and press Enter. Esc goes back.'));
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
    // prompts this client drew itself: their turn.start / turn.input events are not drawn again
    echoes: [],
    // threadId -> AnswerStream being streamed
    streams: new Map(),
    // tool_use id -> ToolCall
    tools: new Map(),
    // permission.request events waiting for an answer; the first is shown
    permissions: [...(snapshot.pendingPermissions || [])],
    // the answer ↑/↓ chose; Enter takes it only once the user moved it (no answer is chosen by default)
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
  const done = new Promise((resolve) => {
    resolveDone = resolve;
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
      if (res?.context) view.context = res.context;
      render();
    } catch {
      // an older session without session.context: the status line shows "-"
    }
  };

  // Sends a prompt of the local user and waits for the result of the turn it went into.
  const sendPrompt = async (method, text, { queued = false } = {}) => {
    const id = nextId++;
    view.inflight.add(id);
    if (queued) view.queued.push({ id, started: false });
    render();
    try {
      await clientConn.request(method, { prompt: text, threadId: THREAD }, 0);
    } catch (err) {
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
      view.draft = editor.getText();
      editor.setText('');
      render();
      return;
    }
    answerPermission(request.requestId, decision);
  };

  const quit = () => {
    if (stopped) return;
    stopped = true;
    process.off('SIGTERM', quit);
    process.off('SIGHUP', quit);
    clientConn.setOnEvent?.(null);
    clientConn.setOnDisconnect?.(null);
    tui.stop();
    resolveDone();
  };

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
    view.echoes.push(text);
    addUserMessage(displayText(text), steer ? 'steer' : null);
    sendPrompt(steer ? 'session.steer' : 'session.prompt', text);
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
        const echo = !label ? view.echoes.indexOf(evt.prompt) : -1;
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
      const number = Number(data);
      if (Number.isInteger(number) && number >= 1 && number <= request.decisions.length) {
        if (settled) choose(number - 1);
        return { consume: true };
      }
      if (matchesKey(data, 'up') || matchesKey(data, 'down')) {
        const step = matchesKey(data, 'up') ? -1 : 1;
        view.choice = view.choiceMoved ? (view.choice + step + request.decisions.length) % request.decisions.length : 0;
        view.choiceMoved = true;
        render();
        return { consume: true };
      }
      if (matchesKey(data, 'enter')) {
        if (settled && view.choiceMoved) choose(view.choice);
        else notify(`Answer the permission prompt: 1 ~ ${request.decisions.length}, or ↑/↓ then Enter`);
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
      const text = editor.getExpandedText();
      editor.addToHistory(text);
      editor.setText('');
      view.echoes.push(text);
      addUserMessage(displayText(text), 'queue');
      sendPrompt('session.queue', text, { queued: true });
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
    addLine(red('The session closed.'));
    quit();
  });
  process.on('SIGTERM', quit);
  process.on('SIGHUP', quit);
  tui.start();
  refreshContext();
  await done;
}
