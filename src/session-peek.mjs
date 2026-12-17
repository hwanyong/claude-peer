// Session list aggregation and peek payload builders shared by the alternate-screen session list
// (src/sessions-tui.mjs) and the non-interactive `claude-peer peek` CLI (bin/claude-peer.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { isForeignHost, listCards, resolveCardsDir } from './card.mjs';
import { EVENTS } from './events.mjs';
import { connectSessionClient, listActiveSessions, resolveSessionDir } from './session.mjs';

export const SESSION_GROUPS = Object.freeze(['waiting', 'working', 'idle', 'ended']);
export const GROUP_LABELS = Object.freeze({
  waiting: '입력 대기',
  working: '작업 중',
  idle: 'idle',
  ended: '끝남',
});

// Maximum tail read from an ended card's SDK transcript JSONL for peek.
const MAX_TRANSCRIPT_READ_BYTES = 512 * 1024;
const MAX_LIVE_TURN_TEXT_CHARS = 2 * 1024 * 1024;
const MAX_LIVE_TURN_TOOLS = 200;

// text on one line: only spaces and tabs next to a line break go with it (\s would eat U+FEFF and
// other invisible characters that strict displayText reveals as U+XXXX).
export function oneLine(text, joint = ' ') {
  return String(text ?? '').replace(/[ \t]*\r?\n[ \t]*/g, joint);
}

// What a tool call is about, on one line: file, command, pattern, path, url or description.
export function toolTarget(input) {
  if (!input || typeof input !== 'object') return '';
  const value = input.file_path ?? input.command ?? input.pattern ?? input.path ?? input.url ?? input.description;
  const text = typeof value === 'string' ? value : JSON.stringify(input);
  return oneLine(text, ' ');
}

function inferKind(meta = {}, snapshot = null) {
  const explicit = snapshot?.kind || meta?.kind;
  if (explicit === 'serve' || explicit === 'tui' || explicit === 'card') return explicit;
  if ((snapshot?.threadId || meta?.threadId) === 'card') return 'card';
  if (snapshot?.handle || meta?.handle) return 'serve';
  return 'tui';
}

function normalizeIsoTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
    return value;
  }
  return null;
}

function lastEventTimestamp(recentEvents) {
  if (!Array.isArray(recentEvents) || recentEvents.length === 0) return null;
  for (let i = recentEvents.length - 1; i >= 0; i -= 1) {
    const iso = normalizeIsoTimestamp(recentEvents[i]?.ts);
    if (iso) return iso;
  }
  return null;
}

function normalizePermission(req) {
  if (!req || typeof req !== 'object') return null;
  return {
    requestId: req.requestId ?? null,
    threadId: req.threadId ?? null,
    toolName: req.toolName || '?',
    input: req.input ?? null,
    target: toolTarget(req.input),
    title: req.title ?? null,
    description: req.description ?? null,
    decisionReason: req.decisionReason ?? null,
    blockedPath: req.blockedPath ?? null,
    decisions: Array.isArray(req.decisions) ? [...req.decisions] : [],
  };
}

function normalizeTool(tool) {
  return {
    id: tool?.id ?? null,
    name: tool?.name || '?',
    input: tool?.input ?? null,
    target: toolTarget(tool?.input),
    state: tool?.state || 'done',
    isError: Boolean(tool?.isError),
  };
}

function normalizeTurn(turn) {
  if (!turn || typeof turn !== 'object') return null;
  return {
    threadId: turn.threadId ?? null,
    origin: turn.origin ?? null,
    prompt: typeof turn.prompt === 'string' ? turn.prompt : '',
    steers: Array.isArray(turn.steers) ? turn.steers.map((s) => String(s ?? '')) : [],
    text: typeof turn.text === 'string' ? turn.text : '',
    tools: Array.isArray(turn.tools) ? turn.tools.map(normalizeTool) : [],
    running: Boolean(turn.running),
    finishReason: turn.finishReason ?? null,
    isError: Boolean(turn.isError),
    error: turn.error ?? null,
    startedAt: normalizeIsoTimestamp(turn.startedAt),
    endedAt: normalizeIsoTimestamp(turn.endedAt),
  };
}

// Fallback for an older SessionHost that does not include lastTurn in session.snapshot.
function reconstructLastTurn(recentEvents, defaultThread = 'tui') {
  if (!Array.isArray(recentEvents) || recentEvents.length === 0) return null;
  const turns = new Map();
  let lastThread = null;
  const ensure = (threadId, ts) => {
    let t = turns.get(threadId);
    if (!t) {
      t = {
        threadId,
        origin: null,
        prompt: '',
        steers: [],
        text: '',
        hasTextDelta: false,
        afterTool: false,
        tools: [],
        running: true,
        finishReason: null,
        isError: false,
        error: null,
        startedAt: ts,
        endedAt: null,
      };
      turns.set(threadId, t);
    }
    return t;
  };
  for (const evt of recentEvents) {
    if (!evt || typeof evt !== 'object') continue;
    const threadId = evt.threadId || defaultThread;
    const ts = normalizeIsoTimestamp(evt.ts);
    switch (evt.type) {
      case EVENTS.TURN_START:
        lastThread = threadId;
        turns.set(threadId, {
          threadId,
          origin: evt.origin ?? null,
          prompt: typeof evt.prompt === 'string' ? evt.prompt : '',
          steers: [],
          text: '',
          hasTextDelta: false,
          afterTool: false,
          tools: [],
          running: true,
          finishReason: null,
          isError: false,
          error: null,
          startedAt: ts,
          endedAt: null,
        });
        break;
      case EVENTS.TURN_INPUT: {
        lastThread = threadId;
        const t = ensure(threadId, ts);
        if (typeof evt.prompt === 'string') t.steers.push(evt.prompt);
        break;
      }
      case EVENTS.TEXT_DELTA: {
        lastThread = threadId;
        const t = ensure(threadId, ts);
        const chunk = typeof evt.text === 'string' ? evt.text : '';
        if (chunk) {
          if (t.afterTool && t.text && !t.text.endsWith('\n')) t.text += '\n';
          t.afterTool = false;
          t.hasTextDelta = true;
          t.text += chunk;
        }
        break;
      }
      case EVENTS.TOOL_START: {
        lastThread = threadId;
        const t = ensure(threadId, ts);
        t.afterTool = true;
        t.tools.push({ id: evt.id ?? null, name: evt.name || '?', input: evt.input ?? null, state: 'running', isError: false });
        break;
      }
      case EVENTS.TOOL_END: {
        const t = turns.get(threadId);
        if (!t) break;
        const tool = [...t.tools]
          .reverse()
          .find((item) => (evt.id ? item.id === evt.id : item.name === evt.name && item.state === 'running'));
        if (tool) {
          tool.state = evt.isError ? 'error' : 'done';
          tool.isError = Boolean(evt.isError);
        }
        break;
      }
      case EVENTS.TURN_END: {
        lastThread = threadId;
        const t = ensure(threadId, ts);
        for (const tool of t.tools) {
          if (tool.state === 'running') tool.state = 'stopped';
        }
        t.running = false;
        t.finishReason = evt.finish_reason ?? null;
        t.isError = Boolean(evt.isError);
        t.error = evt.error || (evt.isError && typeof evt.text === 'string' && evt.text ? evt.text : null);
        t.endedAt = ts;
        if (!t.hasTextDelta && typeof evt.text === 'string' && evt.text) t.text = evt.text;
        break;
      }
      default:
    }
  }
  return lastThread ? normalizeTurn(turns.get(lastThread)) : null;
}

export function buildPeekFromSnapshot(meta = {}, snapshot = null) {
  const sessionId = snapshot?.sessionId || meta?.sessionId || '';
  const name = snapshot?.name || meta?.name || sessionId;
  const kind = inferKind(meta, snapshot);
  const threadId = snapshot?.threadId || (kind === 'card' ? 'card' : 'tui');
  const pendingPermissions = (snapshot?.pendingPermissions || []).map(normalizePermission).filter(Boolean);
  const activeThreads = Array.isArray(snapshot?.activeThreads) ? [...snapshot.activeThreads] : [];
  const busy = Boolean(
    snapshot?.busy || activeThreads.length > 0 || snapshot?.state === 'busy' || snapshot?.state === 'working',
  );
  const group = pendingPermissions.length > 0 ? 'waiting' : busy ? 'working' : 'idle';
  const state =
    group === 'waiting'
      ? 'waiting'
      : group === 'working'
        ? 'working'
        : snapshot?.state === 'error'
          ? 'error'
          : 'idle';
  const rawTurn =
    snapshot?.lastTurn !== undefined
      ? normalizeTurn(snapshot.lastTurn)
      : reconstructLastTurn(snapshot?.recentEvents, threadId);
  const lastActivityAt =
    normalizeIsoTimestamp(snapshot?.lastActivityAt) ||
    lastEventTimestamp(snapshot?.recentEvents) ||
    normalizeIsoTimestamp(snapshot?.createdAt) ||
    normalizeIsoTimestamp(meta?.createdAt);
  return {
    sessionId,
    shortId: kind === 'card' ? sessionId.slice(0, 8) : null,
    name,
    kind,
    group,
    state,
    alive: true,
    busy,
    activeThreads,
    threadId,
    configurable: snapshot?.configurable !== undefined ? Boolean(snapshot.configurable) : kind !== 'card',
    handle: snapshot?.handle ?? meta?.handle ?? null,
    cwd: snapshot?.cwd || meta?.cwd || '',
    model: snapshot?.settings?.model || null,
    effort: snapshot?.settings?.effort ?? null,
    pid: meta?.pid ?? null,
    sockPath: meta?.sockPath ?? null,
    createdAt: normalizeIsoTimestamp(snapshot?.createdAt || meta?.createdAt),
    lastActivityAt,
    turn: rawTurn,
    pendingPermissions,
    card: null,
  };
}

// Updates a live peek object in place when a session.event notification arrives while peeking.
export function applyLiveEventToPeek(peek, evt) {
  if (!peek || !peek.alive || !evt || typeof evt !== 'object') return peek;
  const ts = normalizeIsoTimestamp(evt.ts) || new Date().toISOString();
  peek.lastActivityAt = ts;
  const threadId = evt.threadId || peek.threadId || 'tui';

  const ensureTurn = () => {
    if (!peek.turn || peek.turn.threadId !== threadId) {
      peek.turn = {
        threadId,
        origin: null,
        prompt: '',
        steers: [],
        text: '',
        tools: [],
        running: true,
        finishReason: null,
        isError: false,
        error: null,
        startedAt: ts,
        endedAt: null,
        _afterTool: false,
        _hasTextDelta: false,
      };
    }
    return peek.turn;
  };

  switch (evt.type) {
    case EVENTS.TURN_START:
      peek.busy = true;
      if (!peek.activeThreads.includes(threadId)) peek.activeThreads.push(threadId);
      peek.turn = {
        threadId,
        origin: evt.origin ?? null,
        prompt: typeof evt.prompt === 'string' ? evt.prompt : '',
        steers: [],
        text: '',
        tools: [],
        running: true,
        finishReason: null,
        isError: false,
        error: null,
        startedAt: ts,
        endedAt: null,
        _afterTool: false,
        _hasTextDelta: false,
      };
      break;
    case EVENTS.TURN_INPUT: {
      const turn = ensureTurn();
      if (typeof evt.prompt === 'string') turn.steers.push(evt.prompt);
      break;
    }
    case EVENTS.TEXT_DELTA: {
      const turn = ensureTurn();
      const chunk = typeof evt.text === 'string' ? evt.text : '';
      if (chunk) {
        if (turn._afterTool && turn.text && !turn.text.endsWith('\n')) turn.text += '\n';
        turn._afterTool = false;
        turn._hasTextDelta = true;
        if (turn.text.length < MAX_LIVE_TURN_TEXT_CHARS) {
          turn.text += chunk.slice(0, MAX_LIVE_TURN_TEXT_CHARS - turn.text.length);
        }
      }
      break;
    }
    case EVENTS.TOOL_START: {
      const turn = ensureTurn();
      turn._afterTool = true;
      turn.tools.push(
        normalizeTool({ id: evt.id ?? null, name: evt.name || '?', input: evt.input ?? null, state: 'running', isError: false }),
      );
      if (turn.tools.length > MAX_LIVE_TURN_TOOLS) turn.tools.shift();
      break;
    }
    case EVENTS.TOOL_END: {
      const turn = peek.turn;
      if (turn && turn.threadId === threadId) {
        const tool = [...turn.tools]
          .reverse()
          .find((item) => (evt.id ? item.id === evt.id : item.name === evt.name && item.state === 'running'));
        if (tool) {
          tool.state = evt.isError ? 'error' : 'done';
          tool.isError = Boolean(evt.isError);
        }
      }
      break;
    }
    case EVENTS.TURN_END: {
      peek.activeThreads = peek.activeThreads.filter((id) => id !== threadId);
      peek.busy = peek.activeThreads.length > 0;
      const turn = ensureTurn();
      for (const tool of turn.tools) {
        if (tool.state === 'running') tool.state = 'stopped';
      }
      turn.running = false;
      turn.finishReason = evt.finish_reason ?? null;
      turn.isError = Boolean(evt.isError);
      turn.error = evt.error || (evt.isError && typeof evt.text === 'string' && evt.text ? evt.text : null);
      turn.endedAt = ts;
      if (!turn._hasTextDelta && !turn.text && typeof evt.text === 'string' && evt.text) {
        turn.text = evt.text.slice(0, MAX_LIVE_TURN_TEXT_CHARS);
      }
      break;
    }
    case EVENTS.PERMISSION_REQUEST: {
      const norm = normalizePermission(evt);
      if (norm && !peek.pendingPermissions.some((p) => p.requestId === norm.requestId)) {
        peek.pendingPermissions.push(norm);
      }
      break;
    }
    case EVENTS.PERMISSION_RESOLVED:
      peek.pendingPermissions = peek.pendingPermissions.filter((p) => p.requestId !== evt.requestId);
      break;
    case EVENTS.CONFIG_UPDATED:
      if (evt.settings?.model) peek.model = evt.settings.model;
      if (evt.settings && 'effort' in evt.settings) peek.effort = evt.settings.effort;
      break;
    default:
  }

  peek.group = peek.pendingPermissions.length > 0 ? 'waiting' : peek.busy ? 'working' : 'idle';
  peek.state = peek.group === 'waiting' ? 'waiting' : peek.group === 'working' ? 'working' : 'idle';
  return peek;
}

function isOwnRegularFile(filePath) {
  try {
    const st = fs.lstatSync(filePath);
    if (!st.isFile() || st.isSymbolicLink()) return false;
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return false;
    return st;
  } catch {
    return null;
  }
}

// Extracts the last turn's assistant text and tool calls from an ended card's SDK JSONL transcript.
function readEndedCardTranscript(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
  const st = isOwnRegularFile(transcriptPath);
  if (!st || st.size === 0) return null;
  let content;
  try {
    const start = Math.max(0, st.size - MAX_TRANSCRIPT_READ_BYTES);
    const len = st.size - start;
    const fd = fs.openSync(transcriptPath, 'r');
    try {
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      content = buf.toString('utf8');
      if (start > 0) {
        const nl = content.indexOf('\n');
        content = nl >= 0 ? content.slice(nl + 1) : '';
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }

  let prompt = '';
  let textParts = [];
  const tools = [];
  const toolsById = new Map();
  let sawAssistant = false;

  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (!rec || typeof rec !== 'object') continue;
    const msg = rec.message && typeof rec.message === 'object' ? rec.message : null;
    if (rec.type === 'user' && msg) {
      const blocks = Array.isArray(msg.content) ? msg.content : [];
      const hasToolResult = blocks.some((b) => b?.type === 'tool_result');
      if (hasToolResult) {
        for (const b of blocks) {
          if (b?.type !== 'tool_result') continue;
          const tool = toolsById.get(b.tool_use_id);
          if (tool) {
            tool.state = b.is_error ? 'error' : 'done';
            tool.isError = Boolean(b.is_error);
          }
        }
      } else {
        // Start of a new user turn in the transcript.
        const userText =
          typeof msg.content === 'string'
            ? msg.content
            : blocks
                .filter((b) => b?.type === 'text' && typeof b.text === 'string')
                .map((b) => b.text)
                .join('\n');
        if (userText) {
          prompt = userText;
          textParts = [];
          tools.length = 0;
          toolsById.clear();
          sawAssistant = false;
        }
      }
    } else if (rec.type === 'assistant' && msg && Array.isArray(msg.content)) {
      sawAssistant = true;
      for (const b of msg.content) {
        if (b?.type === 'text' && typeof b.text === 'string' && b.text) {
          textParts.push(b.text);
        } else if (b?.type === 'tool_use') {
          const tool = normalizeTool({ id: b.id ?? null, name: b.name || '?', input: b.input ?? null, state: 'done', isError: false });
          tools.push(tool);
          if (tool.id) toolsById.set(tool.id, tool);
        }
      }
    }
  }

  if (!sawAssistant && !prompt) return null;
  return {
    threadId: 'card',
    origin: null,
    prompt,
    steers: [],
    text: textParts.join('\n'),
    tools,
    running: false,
    finishReason: null,
    isError: false,
    error: null,
    startedAt: null,
    endedAt: null,
  };
}

function buildPeekFromEndedCard(card, { readTranscript = true } = {}) {
  const startedAt = normalizeIsoTimestamp(card.startedAt);
  const endedAt = normalizeIsoTimestamp(card.endedAt);
  const lastActivityAt = endedAt || startedAt;
  let turn = readTranscript ? readEndedCardTranscript(card.transcriptPath) : null;
  if (turn) {
    turn.finishReason = card.exitReason ?? null;
    turn.isError = card.state === 'failed' || card.state === 'blocked';
    turn.error = card.detail ?? null;
    turn.startedAt = startedAt;
    turn.endedAt = endedAt;
  } else if (card.detail) {
    turn = normalizeTurn({
      threadId: 'card',
      prompt: '',
      steers: [],
      text: card.detail,
      tools: [],
      running: false,
      finishReason: card.exitReason ?? null,
      isError: card.state === 'failed' || card.state === 'blocked',
      error: card.state === 'failed' || card.state === 'blocked' ? card.detail : null,
      startedAt,
      endedAt,
    });
  }
  return {
    sessionId: card.sessionId,
    shortId: card.shortId ?? card.sessionId.slice(0, 8),
    name: card.name || card.shortId || card.sessionId,
    kind: 'card',
    group: 'ended',
    state: card.state || 'done',
    alive: false,
    busy: false,
    activeThreads: [],
    threadId: 'card',
    configurable: false,
    handle: null,
    cwd: card.cwd || '',
    model: card.model || null,
    effort: card.effort ?? null,
    pid: null,
    sockPath: null,
    createdAt: startedAt,
    lastActivityAt,
    turn,
    pendingPermissions: [],
    card: {
      exitReason: card.exitReason ?? null,
      detail: card.detail ?? null,
      costUsd: card.costUsd ?? 0,
      usage: card.usage ?? null,
      endedAt,
      transcriptPath: card.transcriptPath ?? null,
    },
  };
}

// Loads the transcript for an ended card entry (skipped during fast list polling, read on peek).
export function loadEndedCardPeek(entry) {
  if (!entry || entry.alive || !entry.card) return entry;
  return buildPeekFromEndedCard(
    {
      sessionId: entry.sessionId,
      shortId: entry.shortId,
      name: entry.name,
      cwd: entry.cwd,
      model: entry.model,
      effort: entry.effort,
      state: entry.state,
      startedAt: entry.createdAt,
      endedAt: entry.card.endedAt,
      exitReason: entry.card.exitReason,
      detail: entry.card.detail,
      costUsd: entry.card.costUsd,
      usage: entry.card.usage,
      transcriptPath: entry.card.transcriptPath,
    },
    { readTranscript: true },
  );
}

async function fetchSnapshotForSession(meta, { timeoutMs = 2_000, existingConnections = null } = {}) {
  const reused = existingConnections?.get(meta.sessionId) ?? null;
  if (reused) {
    try {
      const snap = await reused.request('session.snapshot', {}, timeoutMs);
      return buildPeekFromSnapshot(meta, snap);
    } catch {
      // fall through to a fresh probe if the reused connection closed
    }
  }
  let conn = null;
  try {
    conn = await connectSessionClient({ sockPath: meta.sockPath });
    const snap = await conn.request('session.snapshot', {}, timeoutMs);
    return buildPeekFromSnapshot(meta, snap);
  } catch {
    return null;
  } finally {
    try {
      conn?.close();
    } catch {
      // ignore
    }
  }
}

function compareEntries(a, b) {
  const ta = a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0;
  const tb = b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0;
  if (tb !== ta) return tb - ta;
  return String(a.name).localeCompare(String(b.name)) || String(a.sessionId).localeCompare(String(b.sessionId));
}

// Lists every local session on this Mac: live serve/tui/card sessions via session.snapshot, plus
// ended card sessions from the card state directory (`claude-peer cards --all`).
export async function listAllSessions({
  sessionDir = resolveSessionDir(),
  cardsDir = resolveCardsDir(),
  snapshotTimeoutMs = 2_000,
  existingConnections = null,
} = {}) {
  const active = listActiveSessions({ sessionDir });
  const probed = await Promise.all(
    active.map((meta) => fetchSnapshotForSession(meta, { timeoutMs: snapshotTimeoutMs, existingConnections })),
  );
  const liveEntries = probed.filter(Boolean);
  const liveIds = new Set(liveEntries.map((e) => e.sessionId));

  let endedEntries = [];
  try {
    const cards = listCards({ dir: cardsDir, all: true });
    endedEntries = cards
      .filter((c) => !isForeignHost(c) && (c.pid ?? null) === null && !liveIds.has(c.sessionId))
      .map((c) => buildPeekFromEndedCard(c, { readTranscript: false }));
  } catch {
    endedEntries = [];
  }

  const groups = { waiting: [], working: [], idle: [], ended: [] };
  for (const entry of [...liveEntries, ...endedEntries]) {
    groups[entry.group].push(entry);
  }
  for (const g of SESSION_GROUPS) groups[g].sort(compareEntries);
  const entries = SESSION_GROUPS.flatMap((g) => groups[g]);
  return { entries, groups };
}

// Non-interactive peek payload for `claude-peer peek <name|session_id> [--json]`.
export async function peekSession(
  target,
  { sessionDir = resolveSessionDir(), cardsDir = resolveCardsDir(), timeoutMs = 5_000 } = {},
) {
  const key = String(target ?? '').trim();
  if (!key) throw new Error('A session name or id is required.');

  const active = listActiveSessions({ sessionDir });
  let matchedLive = active.find((s) => s.sessionId === key) ?? null;
  if (!matchedLive) {
    const byName = active.filter((s) => s.name === key);
    if (byName.length === 1) matchedLive = byName[0];
    else if (byName.length > 1) {
      throw new Error(`Session name "${key}" is ambiguous; use a session id: ${byName.map((s) => s.sessionId).join(', ')}`);
    }
  }
  if (!matchedLive) {
    const byShort = active.filter((s) => s.sessionId.slice(0, 8) === key);
    if (byShort.length === 1) matchedLive = byShort[0];
    else if (byShort.length > 1) {
      throw new Error(`Session id prefix "${key}" is ambiguous; use a full session id: ${byShort.map((s) => s.sessionId).join(', ')}`);
    }
  }

  if (matchedLive) {
    let conn = null;
    try {
      conn = await connectSessionClient({ sockPath: matchedLive.sockPath });
      const snap = await conn.request('session.snapshot', {}, timeoutMs);
      const data = buildPeekFromSnapshot(matchedLive, snap);
      return sanitizePeekOutput(data);
    } finally {
      try {
        conn?.close();
      } catch {
        // ignore
      }
    }
  }

  // Not an active socket session: check local ended card sessions.
  const endedCards = listCards({ dir: cardsDir, all: true }).filter((c) => !isForeignHost(c) && (c.pid ?? null) === null);
  let matchedCard = endedCards.find((c) => c.sessionId === key || c.shortId === key) ?? null;
  if (!matchedCard) {
    const byName = endedCards.filter((c) => c.name === key);
    if (byName.length === 1) matchedCard = byName[0];
    else if (byName.length > 1) {
      throw new Error(
        `Ended card name "${key}" is ambiguous; use a session id: ${byName.map((c) => `${c.shortId} (${c.sessionId})`).join(', ')}`,
      );
    }
  }
  if (matchedCard) {
    return sanitizePeekOutput(buildPeekFromEndedCard(matchedCard, { readTranscript: true }));
  }

  const avail = active.map((s) => `${s.sessionId} (${s.name})`).join(', ') || 'none';
  throw new Error(`No session matching "${key}". Active: ${avail}`);
}

// Drops internal helper properties (like _afterTool) and local socket path noise from CLI JSON.
function sanitizePeekOutput(peek) {
  const turn = peek.turn
    ? {
        threadId: peek.turn.threadId,
        origin: peek.turn.origin,
        prompt: peek.turn.prompt,
        steers: [...peek.turn.steers],
        text: peek.turn.text,
        tools: peek.turn.tools.map((t) => ({
          id: t.id,
          name: t.name,
          target: t.target,
          input: t.input,
          state: t.state,
          isError: t.isError,
        })),
        running: peek.turn.running,
        finishReason: peek.turn.finishReason,
        isError: peek.turn.isError,
        error: peek.turn.error,
        startedAt: peek.turn.startedAt,
        endedAt: peek.turn.endedAt,
      }
    : null;
  return {
    sessionId: peek.sessionId,
    shortId: peek.shortId,
    name: peek.name,
    kind: peek.kind,
    group: peek.group,
    state: peek.state,
    alive: peek.alive,
    busy: peek.busy,
    threadId: peek.threadId,
    handle: peek.handle,
    cwd: peek.cwd,
    model: peek.model,
    effort: peek.effort,
    createdAt: peek.createdAt,
    lastActivityAt: peek.lastActivityAt,
    turn,
    pendingPermissions: peek.pendingPermissions,
    ...(peek.card ? { card: peek.card } : {}),
  };
}

export function formatPeekText(peek) {
  const lines = [];
  const meta = [
    peek.kind,
    GROUP_LABELS[peek.group] || peek.group,
    peek.state,
    peek.model || '-',
    peek.cwd || '-',
    peek.lastActivityAt || '-',
  ].join(' · ');
  lines.push(`${peek.name} (${meta})`);

  if (peek.pendingPermissions?.length) {
    lines.push('');
    for (const req of peek.pendingPermissions) {
      const scope = `[${peek.name}${req.threadId ? ` · ${req.threadId}` : ''}]`;
      lines.push(`[permission] ${scope} ${req.toolName}${req.target ? ` ${req.target}` : ''}`);
      const described = req.description && !String(req.target || '').endsWith(req.description) ? req.description : null;
      const reason = req.decisionReason || req.title || described;
      if (reason) lines.push(`  reason: ${reason}`);
      if (req.decisions?.length) lines.push(`  decisions: ${req.decisions.join(', ')}`);
    }
  }

  const turn = peek.turn;
  if (turn) {
    if (turn.tools?.length) {
      lines.push('');
      for (const tool of turn.tools) {
        const mark = { running: '*', done: '✓', error: '✗', stopped: '-' }[tool.state] || '-';
        lines.push(`  ${mark} ${tool.name}${tool.target ? ` ${tool.target}` : ''}`);
      }
    }
    if (turn.steers?.length) {
      lines.push('');
      for (const s of turn.steers) lines.push(`  [steer] ${oneLine(s, ' ')}`);
    }
    if (turn.text) {
      lines.push('');
      lines.push(turn.text);
    }
    if (turn.error && turn.error !== turn.text) {
      lines.push('');
      lines.push(`[error] ${turn.error}`);
    }
  } else if (!peek.pendingPermissions?.length) {
    lines.push('');
    lines.push(peek.alive ? '(no output yet)' : '(no transcript output)');
  }

  if (!peek.alive && peek.card) {
    const parts = [`state=${peek.state}`];
    if (peek.card.exitReason) parts.push(`exit=${peek.card.exitReason}`);
    if (Number.isFinite(Number(peek.card.costUsd))) parts.push(`cost=$${Number(peek.card.costUsd).toFixed(4)}`);
    lines.push('');
    lines.push(`[ended] ${parts.join(' · ')}`);
  }

  return `${lines.join('\n')}\n`;
}

// Format a timestamp for compact display in the session list table.
export function formatActivityTime(iso, now = Date.now()) {
  if (!iso) return '-';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '-';
  const d = new Date(ms);
  const n = new Date(now);
  const pad = (v) => String(v).padStart(2, '0');
  const hhmmss = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) {
    return hhmmss;
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function shortenCwd(cwd, homeDir = process.env.HOME || '') {
  if (!cwd) return '-';
  if (homeDir && (cwd === homeDir || cwd.startsWith(homeDir + path.sep))) {
    return `~${cwd.slice(homeDir.length)}`;
  }
  return cwd;
}
