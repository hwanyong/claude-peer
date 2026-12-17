// Session list aggregation and peek payload builders shared by the alternate-screen session list
// (src/sessions-tui.mjs) and the non-interactive `claude-peer peek` CLI (bin/claude-peer.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { isForeignHost, listCards, resolveCardsDir } from './card.mjs';
import { displayText } from './display-text.mjs';
import { defaultEngineConfigDir } from './engine.mjs';
import { EVENTS } from './events.mjs';
import { isPathInside } from './paths.mjs';
import {
  connectSessionClient,
  isOwnPidAlive,
  listActiveSessions,
  matchSessionInList,
  openOwnRegularFile,
  resolveSessionDir,
} from './session.mjs';
import {
  applyEventToTurn,
  eventTimestampIso,
  hydrateTurnState,
  normalizeToolSummary,
  oneLine,
  snapshotTurn,
  toolTarget,
} from './turn-state.mjs';

export const SESSION_GROUPS = Object.freeze(['waiting', 'working', 'idle', 'ended']);
export const GROUP_LABELS = Object.freeze({
  waiting: 'waiting for input',
  working: 'working',
  idle: 'idle',
  ended: 'ended',
});
export const UNRESPONSIVE_STATE = 'unresponsive';

// Maximum tail read from an ended card's SDK transcript JSONL for peek.
const MAX_TRANSCRIPT_READ_BYTES = 512 * 1024;
const CARD_SESSION_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function inferKind(meta = {}, snapshot = null) {
  const explicit = snapshot?.kind || meta?.kind;
  if (explicit === 'serve' || explicit === 'tui' || explicit === 'card') return explicit;
  if ((snapshot?.threadId || meta?.threadId) === 'card') return 'card';
  if (snapshot?.handle || meta?.handle) return 'serve';
  return 'tui';
}

function lastEventTimestamp(recentEvents) {
  if (!Array.isArray(recentEvents) || recentEvents.length === 0) return null;
  for (let i = recentEvents.length - 1; i >= 0; i -= 1) {
    const iso = eventTimestampIso(recentEvents[i]?.ts);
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

// Fallback for an older SessionHost that does not include lastTurn in session.snapshot.
function reconstructLastTurn(recentEvents, defaultThread = 'tui') {
  if (!Array.isArray(recentEvents) || recentEvents.length === 0) return null;
  const turns = new Map();
  let lastThread = null;
  for (const evt of recentEvents) {
    if (!evt || typeof evt !== 'object') continue;
    const threadId = evt.threadId || defaultThread;
    const next = applyEventToTurn(turns.get(threadId) ?? null, evt, { threadId });
    if (next) {
      turns.set(threadId, next);
      if (evt.type !== EVENTS.TOOL_END) lastThread = threadId;
    }
  }
  return lastThread ? snapshotTurn(turns.get(lastThread)) : null;
}

export function buildPeekFromSnapshot(meta = {}, snapshot = null, { prevEntry = null } = {}) {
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
  let turn;
  if (snapshot && 'lastTurn' in snapshot) {
    turn = hydrateTurnState(snapshot.lastTurn);
  } else if (snapshot && 'recentEvents' in snapshot) {
    turn = hydrateTurnState(reconstructLastTurn(snapshot.recentEvents, threadId));
  } else {
    turn = prevEntry?.turn ?? null;
  }
  const lastActivityAt =
    eventTimestampIso(snapshot?.lastActivityAt) ||
    lastEventTimestamp(snapshot?.recentEvents) ||
    eventTimestampIso(snapshot?.createdAt) ||
    eventTimestampIso(meta?.createdAt);
  return {
    sessionId,
    shortId: kind === 'card' ? sessionId.slice(0, 8) : null,
    name,
    kind,
    group,
    state,
    unresponsive: false,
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
    createdAt: eventTimestampIso(snapshot?.createdAt || meta?.createdAt),
    lastActivityAt,
    turn,
    pendingPermissions,
    card: null,
  };
}

function buildUnresponsiveEntry(meta, prevEntry = null) {
  const kind = inferKind(meta, prevEntry);
  const group = prevEntry?.group && prevEntry.group !== 'ended' ? prevEntry.group : 'idle';
  return {
    sessionId: meta.sessionId,
    shortId: kind === 'card' ? meta.sessionId.slice(0, 8) : null,
    name: meta.name || meta.sessionId,
    kind,
    group,
    state: UNRESPONSIVE_STATE,
    unresponsive: true,
    alive: true,
    busy: Boolean(prevEntry?.busy),
    activeThreads: Array.isArray(prevEntry?.activeThreads) ? [...prevEntry.activeThreads] : [],
    threadId: prevEntry?.threadId || (kind === 'card' ? 'card' : 'tui'),
    configurable: prevEntry?.configurable !== undefined ? Boolean(prevEntry.configurable) : kind !== 'card',
    handle: meta.handle ?? prevEntry?.handle ?? null,
    cwd: meta.cwd || prevEntry?.cwd || '',
    model: prevEntry?.model ?? null,
    effort: prevEntry?.effort ?? null,
    pid: meta.pid ?? null,
    sockPath: meta.sockPath ?? null,
    createdAt: eventTimestampIso(meta.createdAt),
    lastActivityAt: prevEntry?.lastActivityAt || eventTimestampIso(meta.createdAt),
    turn: prevEntry?.turn ?? null,
    pendingPermissions: Array.isArray(prevEntry?.pendingPermissions) ? [...prevEntry.pendingPermissions] : [],
    card: null,
  };
}

// Updates a live peek object in place when a session.event notification arrives while peeking.
export function applyLiveEventToPeek(peek, evt) {
  if (!peek || !peek.alive || !evt || typeof evt !== 'object') return peek;
  const ts = eventTimestampIso(evt.ts) || new Date().toISOString();
  peek.lastActivityAt = ts;
  peek.unresponsive = false;
  const threadId = evt.threadId || peek.threadId || 'tui';

  if (evt.type === EVENTS.TURN_START) {
    peek.busy = true;
    if (!peek.activeThreads.includes(threadId)) peek.activeThreads.push(threadId);
    peek.turn = applyEventToTurn(null, evt, { threadId, ts });
  } else if (evt.type === EVENTS.TURN_END) {
    peek.activeThreads = peek.activeThreads.filter((id) => id !== threadId);
    peek.busy = peek.activeThreads.length > 0;
    const base = peek.turn && peek.turn.threadId === threadId ? peek.turn : null;
    peek.turn = applyEventToTurn(base, evt, { threadId, ts });
  } else if (
    evt.type === EVENTS.TURN_INPUT ||
    evt.type === EVENTS.TEXT_DELTA ||
    evt.type === EVENTS.TOOL_START ||
    evt.type === EVENTS.TOOL_END
  ) {
    const base = peek.turn && peek.turn.threadId === threadId ? peek.turn : null;
    const next = applyEventToTurn(base, evt, { threadId, ts });
    if (next) peek.turn = next;
  } else if (evt.type === EVENTS.PERMISSION_REQUEST) {
    const norm = normalizePermission(evt);
    if (norm && !peek.pendingPermissions.some((p) => p.requestId === norm.requestId)) {
      peek.pendingPermissions.push(norm);
    }
  } else if (evt.type === EVENTS.PERMISSION_RESOLVED) {
    peek.pendingPermissions = peek.pendingPermissions.filter((p) => p.requestId !== evt.requestId);
  } else if (evt.type === EVENTS.CONFIG_UPDATED) {
    if (evt.settings?.model) peek.model = evt.settings.model;
    if (evt.settings && 'effort' in evt.settings) peek.effort = evt.settings.effort;
  }

  peek.group = peek.pendingPermissions.length > 0 ? 'waiting' : peek.busy ? 'working' : 'idle';
  peek.state = peek.group === 'waiting' ? 'waiting' : peek.group === 'working' ? 'working' : 'idle';
  return peek;
}

// Reads an ended card's SDK transcript JSONL only when it lives at
// <engineConfigDir>/projects/<project>/<sessionId>.jsonl and opens cleanly with O_NOFOLLOW + fstat.
function readEndedCardTranscript(transcriptPath, sessionId) {
  if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
  if (typeof sessionId !== 'string' || !CARD_SESSION_UUID.test(sessionId)) return null;
  const expectedName = `${sessionId}.jsonl`;
  if (path.basename(transcriptPath) !== expectedName) return null;

  let projectsRoot;
  let parentReal;
  try {
    projectsRoot = fs.realpathSync(path.join(defaultEngineConfigDir(), 'projects'));
    parentReal = fs.realpathSync(path.dirname(transcriptPath));
  } catch {
    return null;
  }
  if (!isPathInside(projectsRoot, parentReal) || parentReal === projectsRoot) return null;

  const opened = openOwnRegularFile(path.join(parentReal, expectedName));
  if (!opened) return null;
  const { fd, stat } = opened;
  let content;
  try {
    if (stat.size === 0) return null;
    const start = Math.max(0, stat.size - MAX_TRANSCRIPT_READ_BYTES);
    const len = stat.size - start;
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    content = buf.toString('utf8');
    if (start > 0) {
      const nl = content.indexOf('\n');
      content = nl >= 0 ? content.slice(nl + 1) : '';
    }
  } catch {
    return null;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore
    }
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
      if (blocks.some((b) => b?.type === 'tool_result')) {
        for (const b of blocks) {
          if (b?.type !== 'tool_result') continue;
          const tool = toolsById.get(b.tool_use_id);
          if (tool) {
            tool.state = b.is_error ? 'error' : 'done';
            tool.isError = Boolean(b.is_error);
          }
        }
      } else {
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
          const tool = normalizeToolSummary({ id: b.id ?? null, name: b.name || '?', input: b.input ?? null, state: 'done', isError: false });
          tools.push(tool);
          if (tool.id) toolsById.set(tool.id, tool);
        }
      }
    }
  }

  if (!sawAssistant && !prompt) return null;
  return snapshotTurn({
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
  });
}

function buildPeekFromEndedCard(card, { readTranscript = true } = {}) {
  const startedAt = eventTimestampIso(card.startedAt);
  const endedAt = eventTimestampIso(card.endedAt);
  const lastActivityAt = endedAt || startedAt;
  let turn = readTranscript ? readEndedCardTranscript(card.transcriptPath, card.sessionId) : null;
  if (turn) {
    turn.finishReason = card.exitReason ?? null;
    turn.isError = card.state === 'failed' || card.state === 'blocked';
    turn.error = card.detail ?? null;
    turn.startedAt = startedAt;
    turn.endedAt = endedAt;
  } else if (card.detail) {
    turn = snapshotTurn({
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
    unresponsive: false,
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

// Probes one live session via a short-lived socket using summary mode (no recentEvents / lastTurn).
// Never touches or closes a live peekConn. When the probe times out or fails while the pid is still
// alive, returns an unresponsive fallback row so the session never vanishes from the list.
async function fetchSummaryForSession(meta, { timeoutMs = 2_000, prevEntry = null } = {}) {
  let conn = null;
  try {
    conn = await connectSessionClient({ sockPath: meta.sockPath });
    const snap = await conn.request('session.snapshot', { summary: true }, timeoutMs);
    return buildPeekFromSnapshot(meta, snap, { prevEntry });
  } catch {
    if (isOwnPidAlive(meta.pid)) return buildUnresponsiveEntry(meta, prevEntry);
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

// Lists every local session on this Mac: live serve/tui/card sessions via lightweight
// session.snapshot({ summary: true }), plus ended card sessions (`claude-peer cards --all`).
export async function listAllSessions({
  sessionDir = resolveSessionDir(),
  cardsDir = resolveCardsDir(),
  snapshotTimeoutMs = 2_000,
  prevEntriesById = null,
} = {}) {
  const active = listActiveSessions({ sessionDir });
  const probed = await Promise.all(
    active.map((meta) =>
      fetchSummaryForSession(meta, {
        timeoutMs: snapshotTimeoutMs,
        prevEntry: prevEntriesById?.get(meta.sessionId) ?? null,
      }),
    ),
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
  const matchedLive = matchSessionInList(active, key, { kindLabel: 'Session' });
  if (matchedLive) {
    let conn = null;
    try {
      conn = await connectSessionClient({ sockPath: matchedLive.sockPath });
      const snap = await conn.request('session.snapshot', {}, timeoutMs);
      return sanitizePeekOutput(buildPeekFromSnapshot(matchedLive, snap));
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
  const matchedCard = matchSessionInList(endedCards, key, { kindLabel: 'Ended card' });
  if (matchedCard) {
    return sanitizePeekOutput(buildPeekFromEndedCard(matchedCard, { readTranscript: true }));
  }

  const avail = active.map((s) => `${s.sessionId} (${s.name})`).join(', ') || 'none';
  throw new Error(`No session matching "${key}". Active: ${avail}`);
}

function sanitizePeekOutput(peek) {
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
    turn: snapshotTurn(peek.turn),
    pendingPermissions: peek.pendingPermissions,
    ...(peek.card ? { card: peek.card } : {}),
  };
}

// Plain-text output for `claude-peer peek <name|id>`. Every external string passes through
// displayText (and strict mode for permission requests) so ESC/OSC/bidi sequences from another
// session never reach the user's terminal; `--json` keeps raw strings intact.
export function formatPeekText(peek) {
  const lines = [];
  const meta = [
    displayText(peek.kind),
    displayText(GROUP_LABELS[peek.group] || peek.group),
    displayText(peek.state),
    displayText(peek.model || '-'),
    displayText(peek.cwd || '-'),
    displayText(peek.lastActivityAt || '-'),
  ].join(' · ');
  lines.push(`${displayText(oneLine(peek.name, ' '))} (${meta})`);

  if (peek.pendingPermissions?.length) {
    const strict = (s) => displayText(s, { strict: true });
    lines.push('');
    for (const req of peek.pendingPermissions) {
      const scope = `[${strict(oneLine(peek.name, ' '))}${req.threadId ? ` · ${strict(oneLine(req.threadId, ' '))}` : ''}]`;
      const target = req.target ? ` ${strict(req.target)}` : '';
      lines.push(`[permission] ${scope} ${strict(req.toolName)}${target}`);
      const described = req.description && !String(req.target || '').endsWith(req.description) ? req.description : null;
      const reason = req.decisionReason || req.title || described;
      if (reason) lines.push(`  reason: ${strict(reason)}`);
      if (req.decisions?.length) lines.push(`  decisions: ${req.decisions.map(strict).join(', ')}`);
    }
  }

  const turn = peek.turn;
  if (turn) {
    if (turn.tools?.length) {
      lines.push('');
      for (const tool of turn.tools) {
        const mark = { running: '*', done: '✓', error: '✗', stopped: '-' }[tool.state] || '-';
        const target = tool.target ? ` ${displayText(tool.target)}` : '';
        lines.push(`  ${mark} ${displayText(tool.name)}${target}`);
      }
    }
    if (turn.steers?.length) {
      lines.push('');
      for (const s of turn.steers) lines.push(`  [steer] ${displayText(oneLine(s, ' '))}`);
    }
    if (turn.text) {
      lines.push('');
      lines.push(displayText(turn.text));
    }
    if (turn.error && turn.error !== turn.text) {
      lines.push('');
      lines.push(`[error] ${displayText(turn.error)}`);
    }
  } else if (!peek.pendingPermissions?.length) {
    lines.push('');
    lines.push(peek.alive ? '(no output yet)' : '(no transcript output)');
  }

  if (!peek.alive && peek.card) {
    const parts = [`state=${displayText(peek.state)}`];
    if (peek.card.exitReason) parts.push(`exit=${displayText(peek.card.exitReason)}`);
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
