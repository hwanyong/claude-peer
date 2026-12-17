// The new TUI's alternate-screen session list, live peek and session navigator
// (docs/04-improvement-plan.md 7.2, P4, card k90) on pi-tui 1.10.0.
// Lists every local serve, tui and card session grouped by state (waiting for input, working, idle, ended),
// peeks the chosen session's recent output with an inline reply input (steer/prompt/permission), and
// attaches to a live session in the same process via runChatTui.
import {
  ProcessTerminal,
  TuiAltScreen,
  isKeyRelease,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import { resolveCardsDir } from './card.mjs';
import {
  ChatInput,
  DECISION_LABELS,
  FIRST_CHOICE,
  PROMPT_GUARD_MS,
  QUIT_SIGNALS,
  runChatTui,
} from './chat-tui.mjs';
import { displayText } from './display-text.mjs';
import {
  GROUP_LABELS,
  SESSION_GROUPS,
  UNRESPONSIVE_STATE,
  applyLiveEventToPeek,
  buildPeekFromSnapshot,
  formatActivityTime,
  listAllSessions,
  loadEndedCardPeek,
  shortenCwd,
} from './session-peek.mjs';
import { connectSessionClient, resolveSessionDir } from './session.mjs';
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

const REFRESH_INTERVAL_MS = 2_000;

function padRightVisible(text, targetWidth) {
  const cut = truncateToWidth(text, targetWidth);
  const gap = Math.max(0, targetWidth - visibleWidth(cut));
  return `${cut}${' '.repeat(gap)}`;
}

function groupHeader(group, count, width) {
  const label = `▼ ${GROUP_LABELS[group]} (${count})`;
  const styled =
    group === 'waiting'
      ? yellow(bold(label))
      : group === 'working'
        ? cyan(bold(label))
        : group === 'idle'
          ? green(bold(label))
          : dim(bold(label));
  return truncateToWidth(` ${styled}`, width);
}

// Formats one session row with all six required fields:
// name · kind (serve | tui | card) · state · cwd · model · lastActivityAt.
// Every external string goes through displayText before styling or truncation.
function formatSessionRow(entry, { selected, isCurrent, width }) {
  const prefix = selected ? '▸ ' : '  ';
  const nameRaw = displayText(oneLine(entry.name || entry.sessionId, ' '));
  const nameText = isCurrent ? `${nameRaw}*` : nameRaw;
  const kindText = displayText(entry.kind || '-');
  const stateRaw = entry.unresponsive
    ? UNRESPONSIVE_STATE
    : entry.group === 'waiting' && entry.pendingPermissions?.length > 1
      ? `waiting(${entry.pendingPermissions.length})`
      : entry.group === 'ended' && entry.card?.exitReason
        ? `${entry.state}/${entry.card.exitReason}`
        : entry.state || entry.group;
  const stateText = displayText(stateRaw);
  const modelText = displayText(oneLine(entry.model || '-', ' '));
  const timeText = displayText(formatActivityTime(entry.lastActivityAt));
  const cwdText = displayText(oneLine(shortenCwd(entry.cwd), ' '));

  let raw;
  if (width >= 96) {
    const nameW = 16;
    const kindW = 5;
    const stateW = 14;
    const modelW = 18;
    const timeW = 11;
    const fixed = 2 + nameW + 1 + kindW + 1 + stateW + 1 + modelW + 1 + timeW + 1;
    const cwdW = Math.max(8, width - fixed);
    raw =
      prefix +
      padRightVisible(nameText, nameW) +
      ' ' +
      padRightVisible(kindText, kindW) +
      ' ' +
      padRightVisible(stateText, stateW) +
      ' ' +
      padRightVisible(modelText, modelW) +
      ' ' +
      padRightVisible(timeText, timeW) +
      ' ' +
      truncateToWidth(cwdText, cwdW);
  } else {
    // Compact layout for narrow terminals: keeps every field present and never overflows width.
    raw = `${prefix}${nameText} · ${kindText} · ${stateText} · ${modelText} · ${timeText} · ${cwdText}`;
  }
  const fitted = truncateToWidth(raw, width);
  if (selected) return inverse(padRightVisible(fitted, width));
  if (entry.unresponsive) return yellow(fitted);
  if (entry.group === 'ended') return dim(fitted);
  return fitted;
}

function matchesFilter(entry, query) {
  const q = query.trim().normalize('NFC').toLowerCase();
  if (!q) return true;
  const fields = [entry.name, entry.sessionId, entry.shortId, entry.kind, entry.group, entry.state, entry.cwd, entry.model];
  return fields.some((v) => v && String(v).normalize('NFC').toLowerCase().includes(q));
}

// Runs the alternate-screen session list until the user attaches to a session, returns to the
// previous conversation screen (Esc/q when canReturn), or exits (Ctrl+C twice or signal).
// Resolves to { action: 'attach', session } | { action: 'return' } | { action: 'exit' }.
export async function runSessionsTui({
  sessionDir = resolveSessionDir(),
  cardsDir = resolveCardsDir(),
  terminal = new ProcessTerminal(),
  currentSessionId = null,
  canReturn = false,
  initialNotice = '',
} = {}) {
  const tui = new TuiAltScreen(terminal, undefined, undefined, { mouse: false });
  const filterInput = new ChatInput({ prompt: '/ ', placeholder: 'filter sessions…' });
  const peekInput = new ChatInput({ prompt: 'prompt> ' });

  const view = {
    allEntries: [],
    selectedId: currentSessionId,
    filterOpen: false,
    peekOpen: false,
    peekSessionId: null,
    peekData: null,
    peekConn: null,
    peekLoading: false,
    // permission prompt state inside peek
    choice: 0,
    choiceMoved: false,
    promptShownAt: Date.now(),
    shownRequestId: null,
    instructing: null,
    peekDraft: '',
    notice: initialNotice || '',
    ctrlC: 0,
    loading: true,
  };

  let stopped = false;
  let refreshing = false;
  let refreshTimer = null;
  let peekToken = 0;
  let peekReady = Promise.resolve();
  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const render = () => {
    if (!stopped) tui.requestRender();
  };

  const notify = (msg) => {
    view.notice = String(msg ?? '');
    render();
  };

  // Visual order matches the rendered group order so ↑/↓ always moves one row at a time.
  const visibleEntries = () => {
    const q = filterInput.getValue();
    const filtered = view.allEntries.filter((e) => matchesFilter(e, q));
    return SESSION_GROUPS.flatMap((g) => filtered.filter((e) => e.group === g));
  };

  const selectedEntry = () => {
    const list = visibleEntries();
    if (!list.length) return null;
    return list.find((e) => e.sessionId === view.selectedId) || list[0];
  };

  const syncSelection = () => {
    const list = visibleEntries();
    if (!list.length) {
      view.selectedId = null;
      return null;
    }
    const found = list.find((e) => e.sessionId === view.selectedId);
    if (!found) view.selectedId = list[0].sessionId;
    return found || list[0];
  };

  const syncPermissionPromptState = () => {
    const headId = view.peekData?.pendingPermissions?.[0]?.requestId ?? null;
    if (headId !== view.shownRequestId) {
      view.shownRequestId = headId;
      view.choice = 0;
      view.choiceMoved = false;
      view.promptShownAt = Date.now();
      if (view.instructing && !view.peekData?.pendingPermissions?.some((p) => p.requestId === view.instructing)) {
        view.instructing = null;
        peekInput.setValue(view.peekDraft);
        view.peekDraft = '';
      }
    }
  };

  const syncFocus = () => {
    if (stopped) return;
    if (view.filterOpen) {
      tui.setFocus(filterInput);
      return;
    }
    if (view.peekOpen && view.peekData?.alive) {
      const hasPending = (view.peekData.pendingPermissions?.length || 0) > 0;
      if (hasPending && !view.instructing) {
        tui.setFocus(null);
        return;
      }
      if (view.instructing) {
        peekInput.prompt = 'instruction> ';
      } else if (view.peekData.busy || view.peekData.turn?.running) {
        peekInput.prompt = 'steer> ';
      } else {
        peekInput.prompt = 'prompt> ';
      }
      tui.setFocus(peekInput);
      return;
    }
    tui.setFocus(null);
  };

  const closePeekConn = () => {
    peekToken += 1;
    const conn = view.peekConn;
    view.peekConn = null;
    if (conn) {
      try {
        conn.setOnEvent?.(null);
        conn.setOnDisconnect?.(null);
        conn.close();
      } catch {
        // ignore
      }
    }
  };

  const closePeek = () => {
    closePeekConn();
    view.peekOpen = false;
    view.peekSessionId = null;
    view.peekData = null;
    view.peekLoading = false;
    view.instructing = null;
    view.peekDraft = '';
    view.shownRequestId = null;
    peekInput.setValue('');
    syncFocus();
    render();
  };

  // Keeps the list row in sync with live events observed on the peeked session.
  const syncListEntryFromPeek = () => {
    if (!view.peekData) return;
    const idx = view.allEntries.findIndex((e) => e.sessionId === view.peekData.sessionId);
    if (idx < 0) return;
    view.allEntries[idx] = { ...view.allEntries[idx], ...view.peekData };
  };

  const openPeekFor = async (entry) => {
    closePeekConn();
    if (!entry) {
      closePeek();
      return;
    }
    const token = ++peekToken;
    view.peekOpen = true;
    view.peekSessionId = entry.sessionId;
    view.instructing = null;
    view.peekDraft = '';
    view.shownRequestId = null;
    peekInput.setValue('');

    if (!entry.alive) {
      view.peekLoading = false;
      view.peekData = loadEndedCardPeek(entry);
      syncFocus();
      render();
      return;
    }

    // Seed with the latest snapshot already fetched for the list so the pane appears immediately.
    view.peekData = entry;
    view.peekLoading = true;
    syncPermissionPromptState();
    syncFocus();
    render();

    const connectWork = (async () => {
      let conn = null;
      try {
        conn = await connectSessionClient({ sockPath: entry.sockPath, target: entry.sessionId });
        if (stopped || token !== peekToken) {
          conn.close();
          return;
        }
        const snap = await conn.request('session.snapshot', {}, 3_000);
        if (stopped || token !== peekToken) {
          conn.close();
          return;
        }
        view.peekConn = conn;
        view.peekLoading = false;
        view.peekData = buildPeekFromSnapshot(entry, snap);
        syncListEntryFromPeek();
        syncPermissionPromptState();
        syncFocus();

        conn.setOnEvent?.((evt) => {
          if (stopped || token !== peekToken || !view.peekData) return;
          applyLiveEventToPeek(view.peekData, evt);
          syncListEntryFromPeek();
          syncPermissionPromptState();
          syncFocus();
          render();
        });
        conn.setOnDisconnect?.(() => {
          if (stopped || token !== peekToken) return;
          view.peekConn = null;
          if (view.peekData) {
            view.peekData.alive = false;
            view.peekData.busy = false;
          }
          notify(`Session ${displayText(entry.name)} closed.`);
          syncFocus();
          refresh();
        });
        render();
      } catch (err) {
        try {
          conn?.close();
        } catch {
          // ignore
        }
        if (stopped || token !== peekToken) return;
        view.peekLoading = false;
        notify(`Peek failed: ${displayText(err?.message || String(err))}`);
        syncFocus();
        render();
      }
    })();
    peekReady = connectWork;
    await connectWork;
  };

  const refresh = async () => {
    if (stopped || refreshing) return;
    refreshing = true;
    try {
      const prevEntriesById = new Map(view.allEntries.map((e) => [e.sessionId, e]));
      if (view.peekData?.sessionId) prevEntriesById.set(view.peekData.sessionId, view.peekData);
      const { entries } = await listAllSessions({ sessionDir, cardsDir, prevEntriesById });
      if (stopped) return;
      view.allEntries = entries;
      view.loading = false;
      syncSelection();
      if (view.peekOpen && view.peekSessionId) {
        const updated = entries.find((e) => e.sessionId === view.peekSessionId);
        if (updated && updated.alive && view.peekConn && view.peekData) {
          // Keep the live peekConn and streamed turn intact; reflect unresponsive state if probe timed out.
          view.peekData.unresponsive = Boolean(updated.unresponsive);
          view.peekData.state = updated.unresponsive ? UNRESPONSIVE_STATE : updated.state;
        } else if (updated && updated.alive && !view.peekConn && !view.peekLoading) {
          view.peekData = updated;
          syncPermissionPromptState();
          syncFocus();
        } else if (updated && !updated.alive && view.peekData?.alive) {
          closePeekConn();
          view.peekData = loadEndedCardPeek(updated);
          syncPermissionPromptState();
          syncFocus();
        } else if (!updated && !view.peekConn && !view.peekLoading) {
          // Peeked session exited and its socket is gone: close peek.
          closePeek();
        }
      }
      render();
    } catch (err) {
      if (!stopped) notify(`Refresh failed: ${displayText(err?.message || String(err))}`);
    } finally {
      refreshing = false;
    }
  };

  const stopAndResolve = (err = null, outcome = { action: 'exit' }) => {
    if (stopped) return;
    stopped = true;
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    for (const signal of QUIT_SIGNALS) process.off(signal, onSignal);
    process.off('uncaughtException', onUncaught);
    closePeekConn();
    tui.stop({ preserveScreen: true });
    if (err) rejectDone(err);
    else resolveDone(outcome);
  };
  const onSignal = () => stopAndResolve(null, { action: 'exit' });
  const onUncaught = (err) => stopAndResolve(err);

  const attachSelected = () => {
    const entry = selectedEntry();
    if (!entry) {
      notify('No session selected');
      return;
    }
    if (!entry.alive || !entry.sockPath) {
      notify(`"${displayText(entry.name)}" has ended and cannot be attached.`);
      return;
    }
    stopAndResolve(null, { action: 'attach', session: entry });
  };

  const moveSelection = (delta) => {
    const list = visibleEntries();
    if (!list.length) return;
    const cur = Math.max(0, list.findIndex((e) => e.sessionId === view.selectedId));
    const next = list[(cur + delta + list.length) % list.length];
    if (next.sessionId === view.selectedId) return;
    view.selectedId = next.sessionId;
    if (view.peekOpen) {
      openPeekFor(next);
    } else {
      render();
    }
  };

  const sendPeekPermission = async (requestId, decision, message) => {
    if (!view.peekConn && view.peekLoading) await peekReady;
    if (!view.peekConn) {
      notify('Not connected to session');
      return;
    }
    try {
      await view.peekConn.request('session.permission', { requestId, decision, ...(message ? { message } : {}) });
      notify(`Permission ${decision} sent to ${displayText(view.peekData?.name || '')}`);
    } catch (err) {
      if (err?.code === 'CONNECTION_CLOSED') {
        notify('session.permission: connection closed; result unknown (it may have been applied)');
      } else {
        notify(`Permission error: ${displayText(err?.message || String(err))}`);
      }
    }
  };

  const choosePeekPermission = (index) => {
    const request = view.peekData?.pendingPermissions?.[0];
    const decision = request?.decisions?.[index];
    if (!decision) return;
    view.choice = index;
    if (decision === 'deny_with_instruction') {
      view.instructing = request.requestId;
      view.peekDraft = peekInput.getValue();
      peekInput.setValue('');
      syncFocus();
      render();
      return;
    }
    sendPeekPermission(request.requestId, decision);
  };

  const endPeekInstruction = () => {
    view.instructing = null;
    peekInput.setValue(view.peekDraft);
    view.peekDraft = '';
    syncFocus();
    render();
  };

  const submitPeekInput = async () => {
    const raw = peekInput.getValue();
    if (view.instructing) {
      if (!raw.trim()) return;
      const requestId = view.instructing;
      sendPeekPermission(requestId, 'deny_with_instruction', raw);
      endPeekInstruction();
      return;
    }
    if (!raw.trim()) {
      // Empty Enter in peek attaches to the selected session.
      attachSelected();
      return;
    }
    const token = peekToken;
    peekInput.setValue('');
    render();
    if (!view.peekConn && view.peekLoading) await peekReady;
    if (stopped || token !== peekToken || !view.peekConn || !view.peekData?.alive) {
      if (!stopped) notify('Session is not connected');
      return;
    }
    const isWorking = Boolean(view.peekData.busy || view.peekData.turn?.running);
    const method = isWorking ? 'session.steer' : 'session.prompt';
    const threadId = view.peekData.threadId || 'tui';
    const targetName = view.peekData.name;
    notify(`Sent ${isWorking ? 'steer' : 'prompt'} to ${displayText(targetName)}`);
    // Fire without blocking the TUI; errors (e.g. card blocked/ended) surface in the status notice.
    view.peekConn.request(method, { prompt: raw, threadId }, 0).catch((err) => {
      if (stopped) return;
      if (err?.code === 'CONNECTION_CLOSED') {
        notify(`${method}: connection closed; result unknown (it may have run)`);
      } else {
        notify(`${method} error: ${displayText(err?.message || String(err))}`);
      }
    });
    render();
  };

  // Renders the peek pane within budget rows (always <= budget lines, every line <= width).
  const renderPeekPane = (width, budget) => {
    const peek = view.peekData;
    if (!peek || budget <= 0) return [];
    const headerMeta = [
      displayText(peek.name || peek.sessionId),
      displayText(peek.kind || '-'),
      displayText(peek.unresponsive ? UNRESPONSIVE_STATE : peek.state || peek.group),
      displayText(peek.model || '-'),
      peek.alive ? (view.peekLoading ? 'connecting…' : peek.unresponsive ? UNRESPONSIVE_STATE : 'live') : 'ended',
    ].join(' · ');
    const header = truncateToWidth(`${dim('──')} ${bold('Peek:')} ${cyan(headerMeta)} ${dim('─'.repeat(width))}`, width);
    if (budget === 1) return [header];

    const pending = peek.alive ? peek.pendingPermissions || [] : [];
    const hasPending = pending.length > 0;
    const showInput = peek.alive && (!hasPending || Boolean(view.instructing));

    let bottomLines = [];
    if (!peek.alive) {
      const cardInfo = peek.card
        ? `ended (${displayText(peek.state)}${peek.card.exitReason ? `/${displayText(peek.card.exitReason)}` : ''}, $${Number(peek.card.costUsd || 0).toFixed(4)}); read-only`
        : 'ended; read-only';
      bottomLines = [truncateToWidth(dim(` ${cardInfo}`), width)];
    } else if (showInput) {
      bottomLines = peekInput.render(width).slice(0, 1);
    }

    let permLines = [];
    if (hasPending) {
      const req = pending[0];
      const shown = (t) => displayText(t, { strict: true });
      const more = pending.length > 1 ? dim(` (${pending.length - 1} more waiting)`) : '';
      // Both session name and thread name in strict mode (requirement 5).
      const scopeParts = [shown(peek.name || peek.sessionId), req.threadId ? shown(req.threadId) : null].filter(Boolean);
      const scope = yellow(`[${scopeParts.join(' · ')}]`);
      permLines.push(truncateToWidth(` ${scope} ${bold(shown(req.toolName))} asks for permission${more}`, width));
      const target = toolTarget(req.input);
      if (target) permLines.push(...wrapTextWithAnsi(`   ${shown(target)}`, width));
      const described = req.description && !target.endsWith(req.description) ? req.description : null;
      const reason = req.decisionReason || req.title || described;
      if (reason) permLines.push(...wrapTextWithAnsi(dim(`   ${shown(reason)}`), width));
      if (!view.instructing) {
        req.decisions.forEach((decision, i) => {
          const label = ` ${i + 1}. ${DECISION_LABELS[decision] ?? shown(decision)}`;
          permLines.push(truncateToWidth(view.choiceMoved && i === view.choice ? inverse(label) : label, width));
        });
      } else {
        permLines.push(...wrapTextWithAnsi(cyan(' Type what Claude should do instead and press Enter. Esc goes back.'), width));
      }
    }

    const availableForContent = Math.max(0, budget - 1 - bottomLines.length);
    // Keep permission prompt fully visible whenever there is space; fill remaining rows above with turn output.
    if (permLines.length > availableForContent) {
      permLines = permLines.slice(0, availableForContent);
    }
    const bodyBudget = Math.max(0, availableForContent - permLines.length);

    const bodyLines = [];
    const turn = peek.turn;
    if (turn) {
      for (const tool of turn.tools || []) {
        const mark = { running: yellow('*'), done: green('✓'), error: red('✗'), stopped: dim('-') }[tool.state] || dim('-');
        const target = tool.target ?? toolTarget(tool.input);
        bodyLines.push(truncateToWidth(` ${mark} ${bold(displayText(tool.name))} ${dim(displayText(target))}`, width));
      }
      for (const s of turn.steers || []) {
        bodyLines.push(truncateToWidth(cyan(` [steer] ${displayText(oneLine(s, ' '))}`), width));
      }
      if (turn.text) {
        const safeText = displayText(turn.text).replace(/\n+$/, '');
        for (const rawLine of safeText.split('\n')) {
          if (!rawLine) bodyLines.push('');
          else bodyLines.push(...wrapTextWithAnsi(` ${rawLine}`, width));
        }
      }
      if (turn.error && turn.error !== turn.text) {
        bodyLines.push(...wrapTextWithAnsi(red(` [error] ${displayText(turn.error)}`), width));
      }
    }
    if (bodyLines.length === 0 && !hasPending) {
      bodyLines.push(truncateToWidth(dim(peek.alive ? ' (no output yet)' : ' (no transcript output)'), width));
    }

    let shownBody = bodyLines;
    if (bodyLines.length > bodyBudget && bodyBudget > 0) {
      if (bodyBudget === 1) {
        shownBody = bodyLines.slice(-1);
      } else {
        const skipped = bodyLines.length - (bodyBudget - 1);
        shownBody = [truncateToWidth(dim(` (${skipped} earlier lines)`), width), ...bodyLines.slice(-(bodyBudget - 1))];
      }
    } else if (bodyBudget === 0) {
      shownBody = [];
    }

    const out = [header, ...shownBody, ...permLines];
    while (out.length < budget - bottomLines.length) out.push('');
    out.push(...bottomLines);
    return out.slice(0, budget);
  };

  const root = {
    render(width) {
      const safeW = Math.max(10, width);
      const height = Math.max(1, terminal.rows || 24);
      const filtered = visibleEntries();
      const sel = syncSelection();

      const counts = { waiting: 0, working: 0, idle: 0, ended: 0 };
      for (const e of filtered) counts[e.group] = (counts[e.group] || 0) + 1;
      const summary = [
        yellow(`${GROUP_LABELS.waiting} ${counts.waiting}`),
        cyan(`${GROUP_LABELS.working} ${counts.working}`),
        green(`${GROUP_LABELS.idle} ${counts.idle}`),
        dim(`${GROUP_LABELS.ended} ${counts.ended}`),
      ].join(' · ');
      const filterTag =
        !view.filterOpen && filterInput.getValue().trim()
          ? `  ${cyan(`[filter: ${displayText(oneLine(filterInput.getValue().trim(), ' '))}]`)}`
          : '';
      const topLines = [truncateToWidth(` ${bold('claude-peer sessions')}  ${summary}${filterTag}`, safeW)];
      if (view.filterOpen) {
        topLines.push(...filterInput.render(safeW).slice(0, 1));
      }

      // Build grouped list lines and remember the selected row index so scrolling keeps it in view.
      const listLines = [];
      let selectedLineIndex = 0;
      if (view.loading && filtered.length === 0) {
        listLines.push(truncateToWidth(dim(' Loading sessions…'), safeW));
      } else if (filtered.length === 0) {
        listLines.push(
          truncateToWidth(dim(filterInput.getValue().trim() ? ' (no matching sessions)' : ' (no sessions found)'), safeW),
        );
      } else {
        for (const group of SESSION_GROUPS) {
          const items = filtered.filter((e) => e.group === group);
          if (items.length === 0) continue;
          listLines.push(groupHeader(group, items.length, safeW));
          for (const entry of items) {
            const isSel = sel && entry.sessionId === sel.sessionId;
            if (isSel) selectedLineIndex = listLines.length;
            listLines.push(
              formatSessionRow(entry, {
                selected: Boolean(isSel),
                isCurrent: Boolean(currentSessionId && entry.sessionId === currentSessionId),
                width: safeW,
              }),
            );
          }
        }
      }

      const footerHint = view.filterOpen
        ? 'Type to filter · ↑/↓ select · Enter keep filter · Esc clear'
        : view.peekOpen
          ? view.peekData?.pendingPermissions?.length && !view.instructing
            ? '1~4 or ↑/↓+Enter answer permission · Esc close peek · Ctrl+C exit'
            : view.peekData?.alive
              ? 'Enter send (or attach if empty) · ↑/↓ switch session · Esc close peek · Ctrl+C clear/exit'
              : 'Space/Esc close peek · ↑/↓ switch session · Ctrl+C exit'
          : `↑/↓ select · Space peek · Enter attach · / filter · r refresh${canReturn ? ' · Esc/q back' : ' · q quit'} · Ctrl+C exit`;
      const footer = truncateToWidth(
        view.notice ? yellow(` ${displayText(oneLine(view.notice, ' '))}`) : dim(` ${footerHint}`),
        safeW,
      );

      const footerCount = height >= 2 ? 1 : 0;
      const middleBudget = Math.max(0, height - topLines.length - footerCount);
      let listBudget = middleBudget;
      let peekBudget = 0;
      if (view.peekOpen && middleBudget >= 2) {
        if (middleBudget >= 4) {
          const preferredList = Math.max(1, Math.min(listLines.length, Math.floor(middleBudget * 0.42)));
          listBudget = Math.min(preferredList, middleBudget - 2);
          peekBudget = middleBudget - listBudget;
        } else {
          listBudget = 1;
          peekBudget = middleBudget - 1;
        }
      }

      // Window listLines around selectedLineIndex so the selected session (and its header when room) stays visible.
      let windowStart = 0;
      if (listBudget > 0 && listLines.length > listBudget) {
        const anchor = listBudget > 1 ? Math.max(0, selectedLineIndex - 1) : selectedLineIndex;
        windowStart = Math.max(0, Math.min(anchor, listLines.length - listBudget));
        if (selectedLineIndex >= windowStart + listBudget) {
          windowStart = selectedLineIndex - listBudget + 1;
        }
      }
      const visibleList = listBudget > 0 ? listLines.slice(windowStart, windowStart + listBudget) : [];

      const lines = [...topLines, ...visibleList];
      if (view.peekOpen && peekBudget > 0) {
        while (lines.length < topLines.length + listBudget) lines.push('');
        lines.push(...renderPeekPane(safeW, peekBudget));
      }
      if (footerCount) {
        while (lines.length < height - 1) lines.push('');
        lines.push(footer);
      }
      return lines.slice(0, height);
    },
    invalidate() {},
  };

  tui.setLayoutRoot(root);

  tui.addInputListener((data) => {
    if (isKeyRelease(data)) return undefined;

    if (matchesKey(data, 'ctrl+c')) {
      if (view.filterOpen) {
        view.filterOpen = false;
        filterInput.setValue('');
        view.ctrlC = 0;
        syncFocus();
        render();
        return { consume: true };
      }
      if (view.peekOpen) {
        if (peekInput.getValue().length > 0) {
          peekInput.setValue('');
          view.ctrlC = 0;
          render();
          return { consume: true };
        }
        if (view.instructing) {
          endPeekInstruction();
          view.ctrlC = 0;
          return { consume: true };
        }
        closePeek();
        view.ctrlC = 0;
        return { consume: true };
      }
      view.ctrlC += 1;
      if (view.ctrlC >= 2) {
        stopAndResolve(null, { action: 'exit' });
        return { consume: true };
      }
      notify('Press Ctrl+C again to exit');
      return { consume: true };
    }
    view.ctrlC = 0;
    if (view.notice) view.notice = '';

    // Filter input mode
    if (view.filterOpen) {
      if (matchesKey(data, 'escape')) {
        view.filterOpen = false;
        filterInput.setValue('');
        syncFocus();
        render();
        return { consume: true };
      }
      if (matchesKey(data, 'enter') && data !== '\n') {
        view.filterOpen = false;
        syncFocus();
        render();
        return { consume: true };
      }
      if (matchesKey(data, 'up')) {
        moveSelection(-1);
        return { consume: true };
      }
      if (matchesKey(data, 'down')) {
        moveSelection(1);
        return { consume: true };
      }
      // Everything else goes to focused filterInput (including Korean IME text).
      return undefined;
    }

    // Peek mode
    if (view.peekOpen) {
      const pending = view.peekData?.alive ? view.peekData.pendingPermissions || [] : [];
      const req = pending[0] || null;
      if (req && !view.instructing) {
        if (matchesKey(data, 'escape') || data === ' ' || matchesKey(data, 'space')) {
          closePeek();
          return { consume: true };
        }
        const settled = Date.now() - view.promptShownAt >= PROMPT_GUARD_MS;
        const count = req.decisions.length;
        const number = req.decisions.findIndex((_, i) => matchesKey(data, String(i + 1)));
        if (number >= 0) {
          if (settled) choosePeekPermission(number);
          return { consume: true };
        }
        if (matchesKey(data, 'up') || matchesKey(data, 'down')) {
          if (!settled) return { consume: true };
          const step = matchesKey(data, 'up') ? -1 : 1;
          const first = req.decisions.indexOf(FIRST_CHOICE);
          view.choice = view.choiceMoved ? (view.choice + step + count) % count : first >= 0 ? first : count - 1;
          view.choiceMoved = true;
          render();
          return { consume: true };
        }
        if (matchesKey(data, 'enter') && data !== '\n') {
          if (settled && view.choiceMoved) choosePeekPermission(view.choice);
          else notify(`Answer the permission prompt: 1 ~ ${count}, or ↑/↓ then Enter`);
          return { consume: true };
        }
        return { consume: true };
      }

      if (matchesKey(data, 'escape')) {
        if (view.instructing) {
          endPeekInstruction();
          return { consume: true };
        }
        closePeek();
        return { consume: true };
      }
      if (matchesKey(data, 'up')) {
        if (!view.instructing) moveSelection(-1);
        return { consume: true };
      }
      if (matchesKey(data, 'down')) {
        if (!view.instructing) moveSelection(1);
        return { consume: true };
      }
      if (matchesKey(data, 'enter') && data !== '\n') {
        if (view.peekData?.alive) submitPeekInput();
        else notify(`"${displayText(view.peekData?.name || '')}" has ended and cannot be attached.`);
        return { consume: true };
      }
      // On an ended card (read-only peek, no input focused), Space closes peek.
      if (!view.peekData?.alive && (data === ' ' || matchesKey(data, 'space'))) {
        closePeek();
        return { consume: true };
      }
      // While peekInput is focused, let all other keys (typing, Korean IME, cursor edits) reach peekInput.
      if (view.peekData?.alive) return undefined;
      return { consume: true };
    }

    // List navigation mode
    if (matchesKey(data, 'up') || matchesKey(data, 'k')) {
      moveSelection(-1);
      return { consume: true };
    }
    if (matchesKey(data, 'down') || matchesKey(data, 'j')) {
      moveSelection(1);
      return { consume: true };
    }
    if (data === ' ' || matchesKey(data, 'space')) {
      const sel = selectedEntry();
      if (sel) openPeekFor(sel);
      else notify('No session to peek');
      return { consume: true };
    }
    if (matchesKey(data, 'enter') && data !== '\n') {
      attachSelected();
      return { consume: true };
    }
    if (data === '/' || matchesKey(data, '/')) {
      view.filterOpen = true;
      syncFocus();
      render();
      return { consume: true };
    }
    if (matchesKey(data, 'r')) {
      refresh();
      return { consume: true };
    }
    if (matchesKey(data, 'ctrl+l')) {
      tui.requestRender(true);
      return { consume: true };
    }
    if (matchesKey(data, 'escape') || matchesKey(data, 'q')) {
      if (filterInput.getValue().trim()) {
        filterInput.setValue('');
        render();
        return { consume: true };
      }
      stopAndResolve(null, { action: canReturn ? 'return' : 'exit' });
      return { consume: true };
    }
    return { consume: true };
  });

  for (const signal of QUIT_SIGNALS) process.on(signal, onSignal);
  process.on('uncaughtException', onUncaught);

  // Load initial list before first paint (or right as the screen opens) so sessions appear promptly.
  await refresh();
  if (stopped) return await done;

  tui.start();
  refreshTimer = setInterval(() => {
    refresh();
  }, REFRESH_INTERVAL_MS);
  refreshTimer.unref?.();

  return await done;
}

// Switches between the conversation screen (runChatTui, main screen) and the session list screen
// (runSessionsTui, alternate screen) in the same process, closing each socket when leaving it.
export async function runSessionNavigator({
  initialTarget = null,
  openListFirst = false,
  ownSessionId = null,
  sessionDir = resolveSessionDir(),
  cardsDir = resolveCardsDir(),
  terminal = new ProcessTerminal(),
} = {}) {
  let mode = openListFirst || !initialTarget ? 'list' : 'chat';
  let currentTarget = initialTarget;
  let returnTarget = initialTarget;
  let lastSessionId = initialTarget?.sessionId ?? ownSessionId ?? null;
  let listNotice = '';
  let isFirstAttach = Boolean(initialTarget && !openListFirst);

  const seenEventsBySession = new Map();

  for (;;) {
    if (mode === 'chat') {
      let clientConn;
      try {
        clientConn = await connectSessionClient(
          currentTarget.sockPath
            ? { sockPath: currentTarget.sockPath, target: currentTarget.sessionId }
            : { target: currentTarget.target, sessionDir },
        );
      } catch (err) {
        if (isFirstAttach) throw err;
        listNotice = `Cannot attach: ${err?.message || err}`;
        if (returnTarget?.sessionId === currentTarget?.sessionId) returnTarget = null;
        mode = 'list';
        continue;
      }
      isFirstAttach = false;
      const attachedId = clientConn.session?.sessionId || currentTarget.sessionId || lastSessionId;
      lastSessionId = attachedId;
      returnTarget = { sockPath: clientConn.session.sockPath, sessionId: attachedId };

      let outcome;
      try {
        outcome = await runChatTui({
          clientConn,
          terminal,
          allowSessions: true,
          seenEventsBySession,
          onOpenSessions: ({ sessionId }) =>
            runSessionsTui({
              sessionDir,
              cardsDir,
              terminal,
              currentSessionId: sessionId || attachedId,
              canReturn: true,
            }),
        });
      } finally {
        try {
          clientConn.close();
        } catch {
          // ignore
        }
      }

      if (outcome?.action === 'attach' && outcome.session?.sockPath) {
        currentTarget = { sockPath: outcome.session.sockPath, sessionId: outcome.session.sessionId };
        mode = 'chat';
        continue;
      }
      if (outcome?.action === 'sessions') {
        listNotice = '';
        mode = 'list';
        continue;
      }
      if (outcome?.action === 'disconnected') {
        if (ownSessionId && attachedId !== ownSessionId) {
          listNotice = 'Attached session closed.';
          returnTarget = null;
          mode = 'list';
          continue;
        }
        return;
      }
      return;
    }

    const outcome = await runSessionsTui({
      sessionDir,
      cardsDir,
      terminal,
      currentSessionId: lastSessionId,
      canReturn: Boolean(returnTarget),
      initialNotice: listNotice,
    });
    listNotice = '';

    if (outcome?.action === 'attach' && outcome.session?.sockPath) {
      currentTarget = { sockPath: outcome.session.sockPath, sessionId: outcome.session.sessionId };
      mode = 'chat';
      continue;
    }
    if (outcome?.action === 'return' && returnTarget) {
      currentTarget = returnTarget;
      mode = 'chat';
      continue;
    }
    return;
  }
}
