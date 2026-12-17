// The new TUI's conversation screen (docs/04-improvement-plan.md 7.2 ~ 7.7, card k81) on pi-tui 1.10.0.
// It is a client of a session socket (src/session.mjs): `claude-peer tui` starts a SessionHost in the
// same process and connects to it, and `claude-peer attach` connects to a running one. The screen is
// the terminal's main screen (TuiMainScreen): a finished message is written once and then stays in the
// terminal's scrollback; only the lines below the last finished one are drawn again (the answer being
// streamed, the permission prompt, the editor and the status lines). Card k82 added the slash commands
// (/model, /effort, /resume, /config), the history search (Ctrl+R), the external editor (Ctrl+G) and
// the `/` and `@` completions (src/chat-complete.mjs) (7.4, 7.5).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Box,
  CURSOR_MARKER,
  Container,
  Editor,
  Input,
  Markdown,
  ProcessTerminal,
  Text,
  TuiMainScreen,
  isKeyRelease,
  matchesKey,
  truncateToWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import { ChatCompletions } from './chat-complete.mjs';
import { EFFORT_LEVELS, KNOWN_MODELS } from './config.mjs';
import { composedText, displayText } from './display-text.mjs';
import { EVENTS } from './events.mjs';
import { settledMarkdown } from './markdown-stream.mjs';
import { oneLine, toolTarget } from './turn-state.mjs';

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
export const DECISION_LABELS = Object.freeze({
  allow_once: 'Allow once',
  allow_session: 'Allow this same request for the rest of the session',
  deny: 'Deny',
  deny_with_instruction: 'Deny and tell Claude what to do instead',
});

// Milliseconds after a permission prompt appears in which its keys (numbers, up, down, Enter) do
// nothing: a key typed for the editor just as the prompt appeared must not answer it or choose for it.
export const PROMPT_GUARD_MS = 400;

// The answer the first up or down chooses: the one that lets nothing run.
export const FIRST_CHOICE = 'deny';

// Lines of one tool call shown by Ctrl+O; the rest is counted.
const TOOL_LINES_MAX = 200;

// Signals that end the screen as Ctrl+C twice does. In raw mode Ctrl+C is a key, so SIGINT comes from
// outside (kill -INT).
export const QUIT_SIGNALS = Object.freeze(['SIGTERM', 'SIGHUP', 'SIGINT']);

const KEY_HINT = 'Enter send/steer · Tab queue · Esc stop · Shift+Tab mode · Ctrl+T/← sessions · Ctrl+R history · Ctrl+G editor · Ctrl+O tools · / commands · @ files · Ctrl+C clear/exit';

// Lines a list (a picker, the history search's matches) shows at once.
const LIST_ROWS = 8;

// How long the models session.models answered are used again: /model's argument list asks at every key.
const MODELS_CACHE_MS = 30_000;

// The /config form's fields (not model, effort and read-only: /model, /effort and Shift+Tab set those)
// and where each action saves (session.configure persist: the user .env or the user config.json).
const CONFIG_FIELDS = Object.freeze([
  { key: 'apiKey', label: 'API key', secret: true },
  { key: 'baseUrl', label: 'Base URL' },
  { key: 'maxBudgetUsd', label: 'Max budget (USD/task)', number: true },
  { key: 'maxTurns', label: 'Max turns', number: true },
  { key: 'maxTokens', label: 'Max tokens', number: true },
]);
const CONFIG_ACTIONS = Object.freeze([
  { persist: 'none', label: 'Apply to this session' },
  { persist: 'dotenv', label: 'Apply and save to the user .env' },
  { persist: 'user', label: 'Apply and save to the user config.json' },
]);

// The editor: it keeps the text as typed or pasted, which is what is sent, and draws it composed (NFC,
// composedText). Its autocomplete list is drawn by it too, so a file name read from disk (NFD on macOS)
// is drawn composed and put in the editor as it is on disk.
class ChatEditor extends Editor {
  render(width) {
    return super.render(width).map(composedText);
  }
}

// A one-line input (history search, /config field, session list filter and peek input), composed
// when drawn as the editor.
export class ChatInput extends Input {
  render(width) {
    return super.render(width).map(composedText);
  }
}

function eventSignature(evt) {
  if (!evt || typeof evt !== 'object') return '';
  return JSON.stringify([
    evt.ts ?? null,
    evt.type ?? null,
    evt.threadId ?? null,
    evt.id ?? null,
    evt.requestId ?? null,
    evt.turn ?? null,
    typeof evt.prompt === 'string' ? evt.prompt.slice(0, 64) : null,
    typeof evt.text === 'string' ? `${evt.text.length}:${evt.text.slice(0, 32)}` : null,
  ]);
}

// Erases the live bottom area (permission prompt, panel, editor, status) from the main screen
// while leaving finished history intact in scrollback, positioning the cursor directly after history.
function clearBottomLiveArea(terminal, renderState, historyRows) {
  if (!renderState || renderState.previousLines.length === 0) return;
  const clearFrom = Math.max(renderState.previousViewportTop, historyRows);
  const diff = clearFrom - renderState.hardwareCursorRow;
  const move = diff < 0 ? `\x1b[${-diff}A` : diff > 0 ? `\x1b[${diff}B` : '';
  terminal.write(`${move}\r\x1b[J`);
}

// Moves the cursor below the last rendered line when exiting after a preserveScreen stop.
function finishBelowScreen(terminal, renderState) {
  if (!renderState || renderState.previousLines.length === 0) return;
  const diff = renderState.previousLines.length - renderState.hardwareCursorRow;
  const move = diff > 0 ? `\x1b[${diff}B` : diff < 0 ? `\x1b[${-diff}A` : '';
  terminal.write(`${move}\r\n`);
}

// The API key field of /config: one * per character (at most 40, and no more than the line holds
// after "> " and the caret), never the key. The caret stays at the end of the stars.
class SecretInput extends Input {
  render(width) {
    const stars = '*'.repeat(Math.min(this.getValue().length, 40, Math.max(0, width - 3)));
    return [truncateToWidth(`> ${stars}${this.focused ? CURSOR_MARKER : ''}`, width)];
  }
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
    // What Claude asks to run is shown with every invisible and bidirectional character as U+XXXX: the
    // user judges it from what is drawn (displayText strict). Both session and thread names are shown
    // so a request from another session or peer thread is never mistaken for another.
    const shown = (text) => displayText(text, { strict: true });
    const scopeParts = [
      this.view.sessionName ? shown(this.view.sessionName) : null,
      request.threadId ? shown(request.threadId) : null,
    ].filter(Boolean);
    const scope = scopeParts.length ? `${yellow(`[${scopeParts.join(' · ')}]`)} ` : '';
    const lines = [dim('─'.repeat(width)), truncateToWidth(` ${scope}${bold(shown(request.toolName))} asks for permission${more}`, width)];
    const target = toolTarget(request.input);
    if (target) lines.push(...wrapTextWithAnsi(`   ${shown(target)}`, width));
    // Claude Code's description of a Write is the file's own path again, of a Bash call what it does
    const described = request.description && !target.endsWith(request.description) ? request.description : null;
    const reason = request.decisionReason || request.title || described;
    if (reason) lines.push(...wrapTextWithAnsi(dim(`   ${shown(reason)}`), width));
    request.decisions.forEach((decision, i) => {
      const label = ` ${i + 1}. ${DECISION_LABELS[decision] ?? shown(decision)}`;
      lines.push(truncateToWidth(this.view.choiceMoved && i == this.view.choice ? inverse(label) : label, width));
    });
    if (this.view.instructing) lines.push(...wrapTextWithAnsi(cyan(' Type what Claude should do instead and press Enter. Esc goes back.'), width));
    return lines;
  }

  invalidate() {}
}

// What a slash command, Ctrl+R or /config shows over the editor (view.panel): { render(width), key(data)
// -> taken, typing() -> its input takes the other keys }.
class Panel {
  constructor(view) {
    this.view = view;
  }

  render(width) {
    const panel = this.view.panel;
    return panel ? [dim('─'.repeat(width)), ...panel.render(width)] : [];
  }

  invalidate() {}
}

// The rows of a list with the chosen one inverted, at most LIST_ROWS around it.
function listRows(items, index, width) {
  const first = Math.max(0, Math.min(index - Math.floor(LIST_ROWS / 2), items.length - LIST_ROWS));
  const rows = items.slice(first, first + LIST_ROWS).map((item, i) => {
    const row = ` ${item.label}${item.description ? `  ${dim(item.description)}` : ''}`;
    return truncateToWidth(first + i == index ? inverse(` ${item.label}`) + (item.description ? `  ${dim(item.description)}` : '') : row, width);
  });
  if (items.length > LIST_ROWS) rows.push(dim(` (${index + 1}/${items.length})`));
  return rows;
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

// Runs the conversation screen on clientConn (connectSessionClient) until the user exits, switches
// to another session via onOpenSessions (or requests the session list when onOpenSessions is omitted),
// or the session closes.
// Resolves to { action: 'exit' | 'sessions' | 'disconnected' | 'attach', session? }.
export async function runChatTui({
  clientConn,
  terminal = new ProcessTerminal(),
  allowSessions = true,
  onOpenSessions = null,
  seenEventsBySession = null,
} = {}) {
  if (!clientConn) throw new Error('clientConn is required');
  const snapshot = await clientConn.request('session.snapshot');
  const defaultThread = snapshot.threadId || THREAD;
  const sessionKey = snapshot.sessionId || null;
  let seenRecord = sessionKey && seenEventsBySession ? seenEventsBySession.get(sessionKey) ?? null : null;
  if (sessionKey && seenEventsBySession && !seenRecord) {
    seenRecord = { seenKeys: new Set() };
    seenEventsBySession.set(sessionKey, seenRecord);
  }
  const tui = new TuiMainScreen(terminal);
  // Starts the screen again after stop({ preserveScreen: true }) (the session list, Ctrl+G). pi-tui
  // 1.10.0's stop() drops a render that was pending (its timer, or a nextTick that then sees stopped)
  // but leaves renderRequested set, so start()'s requestRender() and every later one do nothing until a
  // key forces a render (k93). renderNow() draws at once and clears renderRequested; without force it
  // is the usual differential render, so the scrollback is not written again (7.2).
  const restartScreen = () => {
    tui.start();
    tui.renderNow();
  };
  const history = new Container();
  const editor = new ChatEditor(tui, EDITOR_THEME);

  const view = {
    sessionName: snapshot.name || snapshot.sessionId || null,
    kind: snapshot.kind || null,
    settings: { ...(snapshot.settings || {}) },
    handle: snapshot.handle || null,
    costUsd: Number(snapshot.usage?.total_cost_usd) || 0,
    context: null,
    // prompts of this client still waiting for their turn's result (session.prompt, steer, queue)
    inflight: new Set(),
    // queue prompts sent while a turn ran: { id, started }; started once the turn before them ended
    queued: [],
    // background turns of defaultThread running (a Bash command Claude Code moved to the background ended)
    backgroundTurns: 0,
    // turn started by the host itself (e.g. a card) or another attached client on defaultThread
    remoteBusy: Boolean(
      (Array.isArray(snapshot.activeThreads) && snapshot.activeThreads.includes(defaultThread)) ||
        (snapshot.kind === 'card' && snapshot.busy),
    ),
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
    // what a slash command, Ctrl+R or /config shows over the editor (Panel), null when nothing
    panel: null,
    // the inputs this client sent, as sent (raw), oldest first: Ctrl+R searches them
    sent: [],
    working: () => view.inflight.size > 0 || view.backgroundTurns > 0 || view.remoteBusy,
  };

  const permissionPrompt = new PermissionPrompt(view);
  const panel = new Panel(view);
  const status = new StatusLines(view);
  tui.addChild(history);
  tui.addChild(permissionPrompt);
  tui.addChild(panel);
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
  let paused = false;
  let disconnectedWhilePaused = false;

  const render = () => {
    if (!stopped && !paused) tui.requestRender();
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
  // a thread other than defaultThread (a peer's), as drawn
  const threadLabel = (threadId) => (threadId && threadId != defaultThread ? displayText(threadId) : null);

  const finishStream = (threadId) => {
    const stream = view.streams.get(threadId);
    if (!stream) return;
    stream.finish();
    view.streams.delete(threadId);
  };

  const refreshContext = async () => {
    try {
      const res = await clientConn.request('session.context', { threadId: defaultThread });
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
      await clientConn.request(method, { prompt: text, threadId: defaultThread }, 0);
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

  // An input sent: ↑/↓ (the editor's history) and Ctrl+R (view.sent) find it again.
  const remember = (text) => {
    editor.addToHistory(text);
    view.sent = [...view.sent.filter((t) => t != text), text];
  };

  // Closes the panel; the editor takes the keys again.
  const closePanel = () => {
    view.panel = null;
    tui.setFocus(editor);
    render();
  };
  // input: a ChatInput or SecretInput the panel types into (it takes the keys and the hardware cursor,
  // so a Korean letter being composed is drawn at its caret, 7.4)
  // A permission prompt that came while the panel waited (/model asks the session for the models)
  // keeps the keys: the panel does not open.
  const openPanel = (next, input = null) => {
    if (view.permissions.length) {
      notify('Answer the permission prompt first, then run the command again');
      return;
    }
    view.panel = next;
    tui.setFocus(input ?? editor);
    render();
  };

  const configure = async (patch, persist = 'none') => {
    try {
      const res = await clientConn.request('session.configure', { patch, persist });
      if (res?.settings) view.settings = { ...res.settings };
      render();
      return res;
    } catch (err) {
      addLine(red(`[error] session.configure: ${displayText(err.message)}`));
      return null;
    }
  };

  // A list to choose from (up/down, Enter, Esc). onPick gets the chosen item.
  const openPicker = (title, items, onPick, index = 0) => {
    if (!items.length) {
      notify(`${title}: nothing to choose`);
      return;
    }
    const picker = {
      index: Math.max(0, Math.min(index, items.length - 1)),
      render: (width) => [truncateToWidth(` ${bold(title)} ${dim('↑/↓ choose · Enter take · Esc close')}`, width), ...listRows(items, picker.index, width)],
      key: (data) => {
        if (matchesKey(data, 'up') || matchesKey(data, 'down')) {
          picker.index = (picker.index + (matchesKey(data, 'up') ? -1 : 1) + items.length) % items.length;
          render();
          return true;
        }
        if (matchesKey(data, 'enter') && data != '\n') {
          closePanel();
          onPick(items[picker.index]);
          return true;
        }
        return false;
      },
    };
    openPanel(picker);
  };

  // The models for /model: the known ones and those session.models answers, kept MODELS_CACHE_MS (or
  // until the key or the base URL changes, CONFIG_UPDATED).
  let modelsCache = null;
  const modelItems = () => {
    if (modelsCache && Date.now() - modelsCache.at < MODELS_CACHE_MS) return modelsCache.items;
    modelsCache = { at: Date.now(), items: loadModelItems() };
    return modelsCache.items;
  };
  const loadModelItems = async () => {
    const ids = KNOWN_MODELS.map((m) => ({ value: m.id, label: m.id, description: m.label }));
    try {
      const res = await clientConn.request('session.models', { limit: 50 });
      for (const m of res?.models?.data ?? []) {
        if (typeof m?.id == 'string' && !ids.some((i) => i.value == m.id)) ids.push({ value: m.id, label: displayText(m.id), description: displayText(m.display_name || '') });
      }
    } catch {
      // the Models API is not reachable (no key, another base URL): the known models only
    }
    return ids;
  };
  const effortItems = () => [{ value: 'default', label: 'default', description: "the model's own" }, ...EFFORT_LEVELS.map((e) => ({ value: e, label: e }))];

  const setModel = async (model) => {
    const res = await configure({ model });
    if (res) notify(`model ${displayText(res.settings.model)}: the next model call uses it`);
  };
  const setEffort = async (level) => {
    if (level != 'default' && !EFFORT_LEVELS.includes(level)) {
      notify(`/effort takes default, ${EFFORT_LEVELS.join(', ')}`);
      return;
    }
    const res = await configure({ effort: level == 'default' ? null : level });
    if (res) notify(`effort ${res.settings.effort ?? 'default'}`);
  };

  const resume = async (sdkSessionId, summary = '') => {
    try {
      await clientConn.request('session.resume', { sdkSessionId, threadId: defaultThread });
      // the closed query's context use is not the resumed session's
      view.context = null;
      addLine(dim(`(resumed session ${displayText(sdkSessionId)}${summary ? `: ${displayText(summary)}` : ''}; the next message continues it)`));
    } catch (err) {
      addLine(red(`[error] session.resume: ${displayText(err.message)}`));
    }
  };
  const pickSession = async () => {
    let sessions;
    try {
      sessions = (await clientConn.request('session.resumable', { limit: 30 }))?.sessions ?? [];
    } catch (err) {
      addLine(red(`[error] session.resumable: ${displayText(err.message)}`));
      return;
    }
    const items = sessions.map((x) => ({
      value: x.sessionId,
      label: displayText(oneLine(String(x.summary || '(no title)'), ' ')),
      description: `${new Date(x.lastModified).toLocaleString()} · ${x.sessionId.slice(0, 8)}`,
    }));
    openPicker('Resume a session', items, (item) => resume(item.value, item.label));
  };

  // /config: the key, the base URL and the limits; an action applies them and saves them as the old
  // Settings form did (session.configure persist). The key is typed into a SecretInput and shown as
  // stars, the session's own key only as apiKeyMasked.
  const openConfig = () => {
    const rows = [...CONFIG_FIELDS, ...CONFIG_ACTIONS];
    const form = { index: 0, draft: {}, field: null, input: null };
    const value = (f) => {
      if (f.secret) return form.draft.apiKey !== undefined ? '*'.repeat(Math.min(form.draft.apiKey.length, 40)) : displayText(view.settings.apiKeyMasked || '(not set)');
      const v = form.draft[f.key] ?? view.settings[f.key];
      return v === undefined || v === null || v === '' ? dim('-') : displayText(String(v));
    };
    form.render = (width) => {
      const lines = [truncateToWidth(` ${bold('Settings')} ${dim('↑/↓ choose · Enter edit or apply · Esc close')}`, width)];
      rows.forEach((row, i) => {
        const text = row.persist ? ` [ ${row.label} ]` : ` ${row.label.padEnd(22)} ${value(row)}`;
        lines.push(truncateToWidth(i == form.index ? inverse(text) : text, width));
      });
      if (form.field) {
        lines.push(truncateToWidth(cyan(` ${form.field.label}: Enter keeps it, Esc leaves it as it was`), width));
        lines.push(...form.input.render(width));
      }
      return lines;
    };
    form.typing = () => Boolean(form.field);
    form.key = (data) => {
      if (form.field) {
        if (matchesKey(data, 'escape')) {
          form.field = null;
          tui.setFocus(editor);
          render();
          return true;
        }
        if (matchesKey(data, 'enter') && data != '\n') {
          const text = form.input.getValue().trim();
          if (form.field.number && text && !Number.isFinite(Number(text))) {
            notify(`${form.field.label} takes a number`);
            return true;
          }
          // an empty field keeps the value, but an empty base URL clears it (the default endpoint)
          if (text || form.field.key == 'baseUrl') form.draft[form.field.key] = form.field.number ? Number(text) : text;
          form.field = null;
          tui.setFocus(editor);
          render();
          return true;
        }
        // the input takes the rest
        return false;
      }
      if (matchesKey(data, 'up') || matchesKey(data, 'down')) {
        form.index = (form.index + (matchesKey(data, 'up') ? -1 : 1) + rows.length) % rows.length;
        render();
        return true;
      }
      if (matchesKey(data, 'enter') && data != '\n') {
        const row = rows[form.index];
        if (row.persist) {
          const patch = { ...form.draft };
          closePanel();
          configure(patch, row.persist).then((res) => {
            if (!res) return;
            // a value the session did not take (a limit below its minimum) is neither applied nor saved
            const ignored = CONFIG_FIELDS.filter((f) => res.ignored?.includes(f.key)).map((f) => f.label);
            const saved = row.persist == 'none' ? '' : ` and saved (${row.persist == 'dotenv' ? 'user .env' : 'user config.json'})`;
            notify(`settings applied${saved}${ignored.length ? `; not taken: ${ignored.join(', ')}` : ''}`);
          });
          return true;
        }
        form.field = row;
        form.input = row.secret ? new SecretInput() : new ChatInput();
        if (!row.secret) form.input.setValue(String(form.draft[row.key] ?? view.settings[row.key] ?? ''));
        tui.setFocus(form.input);
        render();
        return true;
      }
      return false;
    };
    openPanel(form);
  };

  // Ctrl+R: the inputs sent before that hold what is typed, newest first; Ctrl+R again goes to the
  // older one, Enter puts it in the editor.
  const openSearch = () => {
    const input = new ChatInput({ prompt: 'search: ' });
    const search = { skip: 0, query: '' };
    // a changed query starts again from the newest match; called before a key uses skip too, since the
    // keys of one input chunk come before the next render
    const syncQuery = () => {
      if (input.getValue() == search.query) return;
      search.query = input.getValue();
      search.skip = 0;
    };
    const matches = () => {
      const want = input.getValue().normalize('NFC').toLowerCase();
      return [...view.sent].reverse().filter((t) => t.normalize('NFC').toLowerCase().includes(want));
    };
    search.render = (width) => {
      syncQuery();
      const found = matches();
      const match = found[Math.min(search.skip, found.length - 1)];
      return [
        truncateToWidth(` ${bold('History search')} ${dim('Ctrl+R older · Enter use · Esc close')}`, width),
        ...input.render(width),
        truncateToWidth(match === undefined ? dim(' (no match)') : ` ${displayText(oneLine(match, ' ⏎ '))} ${dim(`(${Math.min(search.skip, found.length - 1) + 1}/${found.length})`)}`, width),
      ];
    };
    search.typing = () => true;
    search.key = (data) => {
      syncQuery();
      if (matchesKey(data, 'ctrl+r')) {
        search.skip = Math.min(search.skip + 1, Math.max(0, matches().length - 1));
        render();
        return true;
      }
      if (matchesKey(data, 'enter') && data != '\n') {
        const found = matches();
        const match = found[Math.min(search.skip, found.length - 1)];
        closePanel();
        if (match !== undefined) editor.setText(match);
        render();
        return true;
      }
      return false;
    };
    openPanel(search, input);
  };

  // Ctrl+G: the editor's text (pastes expanded) in $VISUAL or $EDITOR; what the file holds when the
  // editor exits replaces it. The screen stops while the editor owns the terminal and draws again from
  // where it was afterwards (the editor of a terminal draws on the alternate screen). With the screen
  // stopped the terminal is out of raw mode, so its Ctrl+C sends SIGINT to this process as well as to
  // the editor: SIGINT is ignored until the editor exits. SIGTERM and SIGHUP still end the screen.
  const editExternally = () => {
    const command = process.env.VISUAL || process.env.EDITOR;
    if (!command) {
      notify('Set $VISUAL or $EDITOR to edit the input in an editor (Ctrl+G)');
      return;
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-peer-edit-'));
    const file = path.join(dir, 'prompt.md');
    const ignore = () => {};
    try {
      fs.writeFileSync(file, editor.getExpandedText(), { mode: 0o600 });
      tui.stop({ preserveScreen: true });
      process.off('SIGINT', onSignal);
      process.on('SIGINT', ignore);
      // through sh, as git runs $EDITOR: the value can carry arguments (code --wait)
      const run = spawnSync('/bin/sh', ['-c', `${command} "$1"`, 'sh', file], { stdio: 'inherit' });
      process.off('SIGINT', ignore);
      process.on('SIGINT', onSignal);
      restartScreen();
      if (run.error || run.status !== 0) {
        notify(`The editor ended with ${run.error ? displayText(run.error.message) : `status ${run.status ?? run.signal}`}; the input is as it was`);
        return;
      }
      let text;
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch (err) {
        notify(`The edited file could not be read (${displayText(err.code || err.message)}); the input is as it was`);
        return;
      }
      editor.setText(text.replace(/\n$/, ''));
      render();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  // The slash commands (7.5): name -> { run(argument), description, argumentHint, args(prefix) }.
  // An input that starts with / but names none of them is sent as it is (a path: /Users/...).
  const COMMANDS = {
    model: {
      description: 'change the model; the running query keeps its claude process',
      argumentHint: '[name]',
      run: async (arg) => (arg ? setModel(arg) : openPicker('Model', await modelItems(), (item) => setModel(item.value), 0)),
      args: async (prefix) => (await modelItems()).filter((m) => m.value.startsWith(prefix)),
    },
    effort: {
      description: 'change the effort',
      argumentHint: '[level]',
      run: (arg) => (arg ? setEffort(arg) : openPicker('Effort', effortItems(), (item) => setEffort(item.value))),
      args: (prefix) => effortItems().filter((e) => e.value.startsWith(prefix)),
    },
    resume: {
      description: 'continue an earlier session of this folder',
      run: () => pickSession(),
    },
    config: {
      description: 'API key, base URL and limits',
      run: () => openConfig(),
    },
    sessions: {
      description: 'open the session list (Ctrl+T, or ← on empty input)',
      run: () => openSessions(),
    },
  };
  const completions = new ChatCompletions({
    cwd: snapshot.cwd || process.cwd(),
    commands: Object.entries(COMMANDS).map(([name, c]) => ({ name, description: c.description, argumentHint: c.argumentHint, args: c.args })),
  });
  editor.setAutocompleteProvider(completions);

  // Runs text as a slash command when it names one: true. A command is not sent to the model.
  const runCommand = (text) => {
    const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
    const command = m && Object.hasOwn(COMMANDS, m[1]) ? COMMANDS[m[1]] : null;
    if (!command) return false;
    if (view.working() && m[1] == 'resume') {
      notify('/resume waits for the turn to end (or Esc to stop it)');
      return true;
    }
    Promise.resolve(command.run((m[2] ?? '').trim())).catch((err) => addLine(red(`[error] /${m[1]}: ${displayText(err.message)}`)));
    return true;
  };

  // Stops the screen and ends runChatTui: with err, runChatTui rejects with it.
  const quit = (err = null, result = { action: 'exit' }, { alreadyStopped = false } = {}) => {
    if (stopped) return;
    stopped = true;
    for (const signal of QUIT_SIGNALS) process.off(signal, onSignal);
    process.off('uncaughtException', onUncaught);
    clientConn.setOnEvent?.(null);
    clientConn.setOnDisconnect?.(null);
    if (!alreadyStopped) tui.stop();
    if (err) rejectDone(err);
    else resolveDone(result);
  };
  const openSessions = () => {
    if (!allowSessions) {
      notify('The session list is not available here');
      return;
    }
    if (typeof onOpenSessions !== 'function') {
      quit(null, { action: 'sessions' });
      return;
    }
    if (paused || stopped) return;
    paused = true;
    const width = Math.max(1, terminal.columns);
    const historyRows = history.render(width).length;
    const renderState = tui.captureRenderState();
    for (const signal of QUIT_SIGNALS) process.off(signal, onSignal);
    process.off('uncaughtException', onUncaught);
    // Pause main screen in place: TuiAltScreen runs on the alternate screen buffer and exits with
    // preserveScreen, so returning to this same session redraws 0 duplicated lines in scrollback.
    tui.stop({ preserveScreen: true });
    Promise.resolve(onOpenSessions({ sessionId: snapshot.sessionId }))
      .then((outcome) => {
        if (stopped) return;
        const returningSame =
          outcome?.action === 'return' ||
          (outcome?.action === 'attach' && outcome.session?.sessionId && outcome.session.sessionId === snapshot.sessionId);
        if (returningSame) {
          if (disconnectedWhilePaused) {
            clearBottomLiveArea(terminal, renderState, historyRows);
            quit(null, { action: 'disconnected' }, { alreadyStopped: true });
            return;
          }
          paused = false;
          for (const signal of QUIT_SIGNALS) process.on(signal, onSignal);
          process.on('uncaughtException', onUncaught);
          restartScreen();
          refreshContext();
          return;
        }
        if (outcome?.action === 'attach' && outcome.session?.sockPath) {
          clearBottomLiveArea(terminal, renderState, historyRows);
          quit(null, { action: 'attach', session: outcome.session }, { alreadyStopped: true });
          return;
        }
        finishBelowScreen(terminal, renderState);
        quit(null, { action: 'exit' }, { alreadyStopped: true });
      })
      .catch((err) => {
        finishBelowScreen(terminal, renderState);
        quit(err, undefined, { alreadyStopped: true });
      });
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
    remember(text);
    if (runCommand(text)) return;
    const steer = view.working();
    sendPrompt(steer ? 'session.steer' : 'session.prompt', text, { label: steer ? 'steer' : null });
  };

  const applyEvent = (evt, { replay = false } = {}) => {
    if (!evt || typeof evt !== 'object') return;
    if (seenRecord) {
      const sig = eventSignature(evt);
      if (replay && seenRecord.seenKeys.has(sig)) return;
      seenRecord.seenKeys.add(sig);
    }
    const label = threadLabel(evt.threadId);
    const pushLine = (line) => {
      history.addChild(new Text(line, 1, 0));
      if (!replay) render();
    };
    const pushUser = (text, msgLabel = null) => {
      const box = new Box(1, 1, userBlockBg);
      box.addChild(new Markdown(msgLabel ? `**[${msgLabel}]** ${text}` : text, 0, 0, MARKDOWN_THEME, undefined, MARKDOWN_OPTIONS));
      history.addChild(box);
      if (!replay) render();
    };
    switch (evt.type) {
      case EVENTS.TURN_START:
      case EVENTS.TURN_INPUT: {
        if (evt.origin == 'background') {
          if (!replay && !label) view.backgroundTurns += 1;
          pushLine(dim(`${label ? `[${label}] ` : ''}(a background command ended; Claude continues)`));
          return;
        }
        if (!replay && !label && evt.type == EVENTS.TURN_START) view.remoteBusy = true;
        const echo = !replay && !label ? view.echoes.findIndex((e) => e.text == evt.prompt) : -1;
        if (echo >= 0) {
          view.echoes.splice(echo, 1);
          return;
        }
        const kind = evt.type == EVENTS.TURN_INPUT ? 'steer' : evt.delivery == 'queue' ? null : evt.delivery;
        pushUser(displayText(evt.prompt ?? ''), [label, kind].filter(Boolean).join(' ') || null);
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
        if (!replay) render();
        return;
      }
      case EVENTS.TOOL_START: {
        finishStream(evt.threadId);
        const tool = new ToolCall(view, evt);
        if (evt.id) view.tools.set(evt.id, tool);
        history.addChild(tool);
        if (!replay) render();
        return;
      }
      case EVENTS.TOOL_END: {
        const tool = view.tools.get(evt.id);
        if (!tool) return;
        tool.end(evt);
        view.tools.delete(evt.id);
        if (!replay) render();
        return;
      }
      case EVENTS.TURN_END: {
        const hadStream = view.streams.has(evt.threadId);
        finishStream(evt.threadId);
        if (replay && !hadStream && typeof evt.text === 'string' && evt.text && !evt.error) {
          if (label) history.addChild(new Text(dim(`[${label}]`), 1, 0));
          history.addChild(new Markdown(evt.text, 1, 0, MARKDOWN_THEME, undefined, MARKDOWN_OPTIONS));
        }
        for (const [id, tool] of view.tools) {
          if (tool.threadId != evt.threadId) continue;
          tool.stop();
          view.tools.delete(id);
        }
        if (!replay) {
          view.costUsd += Number(evt.costUsd) || 0;
          if (!label) {
            if (evt.origin == 'background') view.backgroundTurns = Math.max(0, view.backgroundTurns - 1);
            else view.remoteBusy = false;
            const next = view.queued.find((q) => !q.started);
            if (evt.origin != 'background' && next) next.started = true;
          }
        }
        if (evt.error) pushLine(red(`${label ? `[${label}] ` : ''}[error] ${displayText(evt.error)}`));
        else if (evt.stopReason == 'interrupted') pushLine(dim(`${label ? `[${label}] ` : ''}(interrupted)`));
        if (!replay && !label) refreshContext();
        if (!replay) render();
        return;
      }
      case EVENTS.PERMISSION_REQUEST:
        if (replay) return;
        view.permissions.push(evt);
        // the prompt takes the keys: a panel's input would otherwise get its numbers
        if (view.panel) closePanel();
        if (view.permissions.length == 1) showPrompt();
        render();
        return;
      case EVENTS.PERMISSION_RESOLVED:
        if (replay) return;
        if (view.instructing == evt.requestId) endInstruction();
        if (view.permissions[0]?.requestId == evt.requestId) showPrompt();
        view.permissions = view.permissions.filter((p) => p.requestId != evt.requestId);
        render();
        return;
      case EVENTS.CONFIG_UPDATED:
        if (replay) return;
        if (evt.settings) view.settings = { ...evt.settings };
        if (evt.changed?.some((k) => k == 'apiKey' || k == 'baseUrl')) modelsCache = null;
        render();
        return;
      case EVENTS.PEER_INBOUND:
        pushLine(dim(`[peer <- ${displayText(evt.senderHandle || evt.from || '?')}] ${displayText(evt.preview || '')}`));
        return;
      case EVENTS.QUERY_WAITING:
        if (!replay) notify(`waiting for a free query (--max-queries ${evt.maxQueries})`);
        return;
      default:
    }
  };
  const onEvent = (evt) => applyEvent(evt, { replay: false });

  // Keys of the screen, before the editor gets them. pi-tui hands the editor no key release, but a
  // listener gets them all (Kitty flag 2): a release is passed on here, so one press counts once
  // (7.10, "다른 점" 3). matchesKey compares the base layout key under the Kitty protocol, so Ctrl+C in
  // the Korean input mode is Ctrl+C, not Ctrl+ㅊ (7.4).
  tui.addInputListener((data) => {
    if (isKeyRelease(data)) return undefined;
    if (matchesKey(data, 'ctrl+c')) {
      if (view.panel) {
        closePanel();
        return { consume: true };
      }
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

    if (view.panel) {
      if (matchesKey(data, 'escape')) {
        if (!view.panel.key(data)) closePanel();
        return { consume: true };
      }
      if (view.panel.key(data)) return { consume: true };
      // the panel's input (focused) takes the rest; a panel without one takes no other key
      return view.panel.typing?.() ? undefined : { consume: true };
    }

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
      clientConn.request('session.interrupt', { threadId: defaultThread }).catch((err) => addLine(red(`[error] session.interrupt: ${displayText(err.message)}`)));
      return { consume: true };
    }
    // Tab chooses from the completion list when there is one (the editor's), else queues while working.
    // Not while a permission prompt waits (the draft is not for the turn yet), nor after a word the
    // list is for (@alp, /mo): its list comes a moment after the keys (a debounce, a folder read).
    const cursor = editor.getCursor();
    if (
      matchesKey(data, 'tab') &&
      view.working() &&
      !request &&
      !view.instructing &&
      !editor.isShowingAutocomplete() &&
      !completions.completing(editor.getLines(), cursor.line, cursor.col) &&
      editor.getText().trim()
    ) {
      // expanded: a pasted text shows as a marker in getText; a paste of blank lines sends nothing
      const text = editor.getExpandedText();
      if (!text.trim()) return { consume: true };
      remember(text);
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
    if (matchesKey(data, 'ctrl+t') && !view.instructing) {
      openSessions();
      return { consume: true };
    }
    if (
      allowSessions &&
      matchesKey(data, 'left') &&
      !view.panel &&
      !view.instructing &&
      !editor.isShowingAutocomplete() &&
      editor.getText().length === 0
    ) {
      openSessions();
      return { consume: true };
    }
    if (matchesKey(data, 'ctrl+r') && !request && !view.instructing) {
      openSearch();
      return { consume: true };
    }
    if (matchesKey(data, 'ctrl+g') && !request) {
      editExternally();
      return { consume: true };
    }
    // Typed and pasted text goes into the editor as it came (NFD stays NFD) and is sent so; ChatEditor
    // draws it composed (7.3).
    return undefined;
  });

  const who = [snapshot.name ? displayText(snapshot.name) : null, snapshot.kind ? displayText(snapshot.kind) : null]
    .filter(Boolean)
    .join(' · ');
  addLine(`${bold('claude-peer')}${who ? ` ${cyan(`[${who}]`)}` : ''} ${dim(displayText(snapshot.cwd || process.cwd()))}`);
  if (!view.settings.hasApiKey) {
    addLine(red('No API key: set CLAUDE_PEER_API_KEY or ~/.config/claude-peer/.env, or enter one with /config.'));
  }
  for (const evt of snapshot.recentEvents || []) applyEvent(evt, { replay: true });
  clientConn.setOnEvent?.(onEvent);
  clientConn.setOnDisconnect?.(() => {
    if (stopped) return;
    if (paused) {
      disconnectedWhilePaused = true;
      return;
    }
    history.addChild(new Text(red('The session closed.'), 1, 0));
    // now: quit stops the screen before a requested render would run
    tui.renderNow();
    quit(null, { action: 'disconnected' });
  });
  for (const signal of QUIT_SIGNALS) process.on(signal, onSignal);
  process.on('uncaughtException', onUncaught);
  tui.start();
  refreshContext();
  return await done;
}
