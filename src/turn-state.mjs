// Single source of truth for reducing session turn events into a bounded lastTurn snapshot.
// Used by SessionHost (src/session.mjs), fallback replay (reconstructLastTurn) and live peek
// updates (applyLiveEventToPeek) in src/session-peek.mjs so all three follow identical rules.
import { EVENTS } from './events.mjs';

// Byte cap on stored lastTurn text (UTF-8 bytes, holds > 64 KB outputs without truncation while
// bounding memory and IPC payload size even for multi-byte CJK text).
const MAX_TURN_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_TURN_TOOLS = 200;
const MAX_TOOL_TARGET_BYTES = 1024;

export function eventTimestampIso(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
    return value;
  }
  return null;
}

// text on one line: only spaces and tabs next to a line break go with it (\s would eat U+FEFF and
// other invisible characters that strict displayText reveals as U+XXXX).
export function oneLine(text, joint = ' ') {
  return String(text ?? '').replace(/[ \t]*\r?\n[ \t]*/g, joint);
}

// Slices str so its UTF-8 encoding is at most maxBytes without splitting a surrogate pair.
function sliceUtf8Bytes(str, maxBytes) {
  const s = String(str ?? '');
  if (maxBytes <= 0 || !s) return '';
  if (Buffer.byteLength(s, 'utf8') <= maxBytes) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (Buffer.byteLength(s.slice(0, mid), 'utf8') <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  // Avoid leaving an unpaired leading surrogate at the end of the slice.
  if (lo > 0) {
    const code = s.charCodeAt(lo - 1);
    if (code >= 0xd800 && code <= 0xdbff) lo -= 1;
  }
  return s.slice(0, lo);
}

// What a tool call is about, on one line: file, command, pattern, path, url or description.
// Bounded to maxBytes when bounded is true (for lastTurn storage; permission prompts pass unbounded).
export function toolTarget(input, { maxBytes = 0 } = {}) {
  if (!input || typeof input !== 'object') return '';
  const value = input.file_path ?? input.command ?? input.pattern ?? input.path ?? input.url ?? input.description;
  const text = typeof value === 'string' ? value : JSON.stringify(input);
  const single = oneLine(text, ' ');
  return maxBytes > 0 ? sliceUtf8Bytes(single, maxBytes) : single;
}

function createTurnState(threadId, { origin = null, prompt = '', startedAt = null } = {}) {
  return {
    threadId: threadId ?? null,
    origin: origin ?? null,
    prompt: typeof prompt === 'string' ? prompt : '',
    steers: [],
    text: '',
    tools: [],
    running: true,
    finishReason: null,
    isError: false,
    error: null,
    startedAt: eventTimestampIso(startedAt),
    endedAt: null,
    _textBytes: 0,
    _hasTextDelta: false,
    _afterTool: false,
  };
}

export function normalizeToolSummary(tool) {
  const target =
    typeof tool?.target === 'string'
      ? sliceUtf8Bytes(oneLine(tool.target, ' '), MAX_TOOL_TARGET_BYTES)
      : toolTarget(tool?.input, { maxBytes: MAX_TOOL_TARGET_BYTES });
  return {
    id: tool?.id ?? null,
    name: tool?.name || '?',
    target,
    state: tool?.state || 'done',
    isError: Boolean(tool?.isError),
  };
}

export function snapshotTurn(turn) {
  if (!turn || typeof turn !== 'object') return null;
  const text = sliceUtf8Bytes(typeof turn.text === 'string' ? turn.text : '', MAX_TURN_TEXT_BYTES);
  return {
    threadId: turn.threadId ?? null,
    origin: turn.origin ?? null,
    prompt: typeof turn.prompt === 'string' ? turn.prompt : '',
    steers: Array.isArray(turn.steers) ? turn.steers.map((s) => String(s ?? '')) : [],
    text,
    tools: Array.isArray(turn.tools) ? turn.tools.map(normalizeToolSummary) : [],
    running: Boolean(turn.running),
    finishReason: turn.finishReason ?? null,
    isError: Boolean(turn.isError),
    error: turn.error ?? null,
    startedAt: eventTimestampIso(turn.startedAt),
    endedAt: eventTimestampIso(turn.endedAt),
  };
}

// Hydrates a snapshotTurn into a mutable turn state for further live event updates.
export function hydrateTurnState(turn) {
  const clean = snapshotTurn(turn);
  if (!clean) return null;
  return {
    ...clean,
    _textBytes: Buffer.byteLength(clean.text, 'utf8'),
    _hasTextDelta: clean.text.length > 0,
    _afterTool: false,
  };
}

function appendTurnText(turn, chunk) {
  if (!chunk) return;
  if (turn._textBytes === undefined) turn._textBytes = Buffer.byteLength(turn.text, 'utf8');
  if (turn._textBytes >= MAX_TURN_TEXT_BYTES) return;
  const prefix = turn._afterTool && turn.text && !turn.text.endsWith('\n') ? '\n' : '';
  turn._afterTool = false;
  const remaining = MAX_TURN_TEXT_BYTES - turn._textBytes;
  const piece = sliceUtf8Bytes(`${prefix}${chunk}`, remaining);
  if (piece) {
    turn.text += piece;
    turn._textBytes += Buffer.byteLength(piece, 'utf8');
  }
}

// Applies one session event onto turn (or starts a fresh turn on TURN_START) and returns the turn.
export function applyEventToTurn(turn, evt, { threadId = null, ts = null } = {}) {
  if (!evt || typeof evt !== 'object') return turn;
  const resolvedThread = evt.threadId || threadId || turn?.threadId || null;
  const iso = eventTimestampIso(ts ?? evt.ts);

  switch (evt.type) {
    case EVENTS.TURN_START:
      return createTurnState(resolvedThread, {
        origin: evt.origin ?? null,
        prompt: typeof evt.prompt === 'string' ? evt.prompt : '',
        startedAt: iso,
      });
    case EVENTS.TURN_INPUT: {
      const target = turn ?? createTurnState(resolvedThread, { startedAt: iso });
      if (typeof evt.prompt === 'string') target.steers.push(evt.prompt);
      return target;
    }
    case EVENTS.TEXT_DELTA: {
      const target = turn ?? createTurnState(resolvedThread, { startedAt: iso });
      const chunk = typeof evt.text === 'string' ? evt.text : '';
      if (chunk) {
        target._hasTextDelta = true;
        appendTurnText(target, chunk);
      }
      return target;
    }
    case EVENTS.TOOL_START: {
      const target = turn ?? createTurnState(resolvedThread, { startedAt: iso });
      target._afterTool = true;
      target.tools.push({
        id: evt.id ?? null,
        name: evt.name || '?',
        target: toolTarget(evt.input, { maxBytes: MAX_TOOL_TARGET_BYTES }),
        state: 'running',
        isError: false,
      });
      if (target.tools.length > MAX_TURN_TOOLS) target.tools.shift();
      return target;
    }
    case EVENTS.TOOL_END: {
      if (!turn) return null;
      const tool = [...turn.tools]
        .reverse()
        .find((t) => (evt.id ? t.id === evt.id : t.name === evt.name && t.state === 'running'));
      if (tool) {
        tool.state = evt.isError ? 'error' : 'done';
        tool.isError = Boolean(evt.isError);
      }
      return turn;
    }
    case EVENTS.TURN_END: {
      const target = turn ?? createTurnState(resolvedThread, { origin: evt.origin ?? null, startedAt: iso });
      for (const tool of target.tools) {
        if (tool.state === 'running') tool.state = 'stopped';
      }
      target.running = false;
      target.finishReason = evt.finish_reason ?? null;
      target.isError = Boolean(evt.isError);
      target.error = evt.error || (evt.isError && typeof evt.text === 'string' && evt.text ? evt.text : null);
      target.endedAt = iso;
      if (!target._hasTextDelta && typeof evt.text === 'string' && evt.text) {
        target.text = sliceUtf8Bytes(evt.text, MAX_TURN_TEXT_BYTES);
        target._textBytes = Buffer.byteLength(target.text, 'utf8');
      }
      return target;
    }
    default:
      return turn;
  }
}
