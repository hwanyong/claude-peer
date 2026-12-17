import readline from 'node:readline';
import { EFFORT_LEVELS, KNOWN_MODELS } from './config.mjs';
import { EVENTS } from './events.mjs';

export const SETTINGS_FIELDS = Object.freeze([
  { key: 'model', label: 'Model', kind: 'model' },
  { key: 'effort', label: 'Effort', kind: 'enum' },
  { key: 'apiKey', label: 'API Key', kind: 'secret' },
  { key: 'baseUrl', label: 'Base URL', kind: 'text' },
  { key: 'readOnly', label: 'Read-only', kind: 'bool' },
  { key: 'maxBudgetUsd', label: 'Max budget (USD)', kind: 'number' },
  { key: 'maxTurns', label: 'Max turns', kind: 'number' },
  { key: 'maxTokens', label: 'Max tokens', kind: 'number' },
  { key: 'applySession', label: 'Apply to session', kind: 'action' },
  { key: 'saveDotenv', label: 'Apply + save to user .env', kind: 'action' },
  { key: 'saveUser', label: 'Apply + save to user config.json', kind: 'action' },
]);
const PERSIST = { applySession: 'none', saveDotenv: 'dotenv', saveUser: 'user' };
const ESC = '\x1b[';
const c = (code, s) => `${ESC}${code}m${s}${ESC}0m`;
const fit = (s, w) => { const t = String(s ?? '').replace(/[\r\t]/g, ' '); return t.length > w ? t.slice(0, Math.max(0, w - 1)) + '…' : t.padEnd(w); };

const draftFrom = (settings = {}) => ({ ...settings, apiKey: '' });

export function createTuiState(snapshot = {}) {
  const settings = { ...(snapshot.settings || {}) };
  const state = {
    handle: snapshot.handle || snapshot.name || 'claude-peer', state: snapshot.state || 'idle',
    cwd: snapshot.cwd || process.cwd(), settings, usage: { ...(snapshot.usage || {}) },
    availableModels: KNOWN_MODELS.map((m) => ({ id: m.id, label: m.label })),
    entries: [], scrollOffset: 0, inputBuffer: '', statusLine: '',
    settingsOpen: !settings.hasApiKey, settingsIndex: 0, draftSettings: draftFrom(settings),
    editingField: null, editBuffer: '',
  };
  for (const evt of snapshot.recentEvents || []) applySessionEventToState(state, evt, { replay: true });
  return state;
}

const closeStreaming = (state) => state.entries.forEach((e) => { e.streaming = false; });

// Sender of a peer.inbound event. The bridge records senderHandle; events from an older serve carry only the
// broker envelope's from object ({ id, runtime, name }), which printed as [object Object].
const inboundSender = (evt) => {
  if (evt.senderHandle) return evt.senderHandle;
  if (typeof evt.from === 'string') return evt.from;
  if (evt.from?.runtime && evt.from?.name) return `${evt.from.runtime}:${evt.from.name}`;
  return '?';
};

export function applySessionEventToState(state, evt, { replay = false } = {}) {
  if (!evt || typeof evt !== 'object') return state;
  const push = (e) => state.entries.push(e);
  switch (evt.type) {
    case EVENTS.TURN_START: closeStreaming(state); push({ kind: 'user', text: `You > ${evt.prompt ?? ''}` }); state.state = 'busy'; break;
    // a steer that went into the running turn
    case EVENTS.TURN_INPUT: closeStreaming(state); push({ kind: 'user', text: `You (steer) > ${evt.prompt ?? ''}` }); break;
    case EVENTS.PEER_INBOUND: push({ kind: 'peer', text: `[peer <- ${inboundSender(evt)}] ${evt.preview || ''}` }); break;
    case EVENTS.TEXT_DELTA: {
      const last = state.entries[state.entries.length - 1];
      if (last && last.kind === 'claude' && last.streaming) last.text += evt.text || '';
      else push({ kind: 'claude', text: `Claude > ${evt.text || ''}`, streaming: true });
      break;
    }
    case EVENTS.TOOL_START: closeStreaming(state); push({ kind: 'tool', id: evt.id, name: evt.name, status: 'running', text: `[tool] ${evt.name}` }); break;
    case EVENTS.TOOL_END: {
      const t = [...state.entries].reverse().find((e) => e.kind === 'tool' && (evt.id ? e.id === evt.id : e.name === evt.name && e.status === 'running'));
      if (t) t.status = evt.isError ? 'err' : 'ok';
      break;
    }
    case EVENTS.TURN_END: {
      closeStreaming(state);
      state.state = 'idle';
      if (!replay && evt.usage) {
        const u = state.usage;
        for (const k of ['turns', 'input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) u[k] = (u[k] || 0) + (evt.usage[k] || 0);
        u.total_cost_usd = Number(((u.total_cost_usd || 0) + (Number(evt.costUsd) || 0)).toFixed(6));
      }
      if (evt.error) push({ kind: 'error', text: `[error] ${evt.error}` });
      break;
    }
    case EVENTS.CONFIG_UPDATED:
      if (evt.settings) { state.settings = { ...evt.settings }; if (!state.settingsOpen) state.draftSettings = draftFrom(state.settings); }
      break;
  }
  return state;
}

function headerText(state) {
  const s = state.settings, u = state.usage;
  const eff = s.effort ? ` [${s.effort}]` : '';
  const budget = s.maxBudgetUsd > 0 ? `/$${Number(s.maxBudgetUsd).toFixed(2)}` : '';
  return ` ${state.handle} | ${state.state} | ${s.model || '?'}${eff} | ${s.readOnly ? 'RO' : 'RW'} | $${Number(u.total_cost_usd || 0).toFixed(4)}${budget} | cache_read ${u.cache_read_input_tokens || 0} | key ${s.apiKeyMasked || '(not set)'}`;
}

function fieldValue(state, f) {
  const d = state.draftSettings;
  if (state.editingField === f.key) return (f.kind === 'secret' ? '*'.repeat(state.editBuffer.length) : state.editBuffer) + '▏';
  if (f.kind === 'action') return '';
  if (f.kind === 'secret') return d.apiKey ? '*'.repeat(Math.min(d.apiKey.length, 24)) : state.settings.apiKeyMasked || '(not set)';
  if (f.kind === 'bool') return d[f.key] ? 'on' : 'off';
  if (f.key === 'effort') return d.effort || 'default';
  return d[f.key] ?? '';
}

function wrap(text, w) {
  const out = [];
  for (const line of String(text).split('\n')) {
    if (!line) { out.push(''); continue; }
    for (let i = 0; i < line.length; i += w) out.push(line.slice(i, i + w));
  }
  return out;
}

const COLORS = { user: '1;36', peer: '35', claude: '0', tool: '33', error: '31', info: '2' };

export function renderTuiFrame(state, { cols = 100, rows = 30 } = {}) {
  const lines = [c('7', fit(headerText(state), cols))];
  const bodyRows = Math.max(1, rows - 4);
  const body = [];
  if (state.settingsOpen) {
    body.push(c('1', fit(' Settings  (↑/↓ move, Enter edit/apply, m model, e effort, Esc close)', cols)));
    SETTINGS_FIELDS.forEach((f, i) => {
      const cur = i === state.settingsIndex ? '>' : ' ';
      const txt = f.kind === 'action' ? ` ${cur} [ ${f.label} ]` : ` ${cur} ${f.label.padEnd(18)} ${fieldValue(state, f)}`;
      body.push(i === state.settingsIndex ? c('1;32', fit(txt, cols)) : fit(txt, cols));
    });
    body.push('', fit(` Models: ${state.availableModels.slice(0, 8).map((m) => m.id).join(', ')}`, cols));
  } else {
    const all = [];
    for (const e of state.entries) {
      const suffix = e.kind === 'tool' ? ` (${e.status})` : '';
      for (const l of wrap(e.text + suffix, cols)) all.push(c(e.kind === 'tool' && e.status === 'err' ? '31' : COLORS[e.kind] || '0', fit(l, cols)));
    }
    const maxOff = Math.max(0, all.length - bodyRows);
    state.scrollOffset = Math.min(Math.max(0, state.scrollOffset), maxOff);
    const end = all.length - state.scrollOffset;
    body.push(...all.slice(Math.max(0, end - bodyRows), end));
  }
  while (body.length < bodyRows) body.push(' '.repeat(cols));
  lines.push(...body.slice(0, bodyRows));
  lines.push(c('2', fit(state.statusLine || ` cwd ${state.cwd}`, cols)));
  lines.push(fit(`> ${state.settingsOpen ? '' : state.inputBuffer}`, cols));
  lines.push(c('2', fit(' [Ctrl+S] Settings  [/models] Models  [/quit] Exit  [PgUp/PgDn] Scroll', cols)));
  return `${ESC}H${lines.join(`${ESC}K\r\n`)}${ESC}K`;
}

const ARG_CMDS = { model: 'model', effort: 'effort', key: 'apiKey', baseurl: 'baseUrl', readonly: 'readOnly', budget: 'maxBudgetUsd', turns: 'maxTurns', tokens: 'maxTokens', save: 'save' };

export function parseSlashCommand(line) {
  const t = String(line ?? '').trim();
  if (!t.startsWith('/')) return null;
  const [rawCmd, ...rest] = t.slice(1).split(/\s+/);
  const cmd = rawCmd.toLowerCase(), arg = rest.join(' ').trim();
  if (cmd === 'settings' || cmd === 'config') return { cmd: 'settings' };
  if (['models', 'clear', 'help', 'quit', 'exit', 'q'].includes(cmd)) return { cmd: ['exit', 'q'].includes(cmd) ? 'quit' : cmd };
  if (cmd === 'interrupt') return { cmd: 'interrupt' };
  // How a prompt goes into a running turn (session.steer / session.queue); Enter alone is session.prompt.
  if (cmd === 'steer' || cmd === 'queue') return arg ? { cmd: 'send', method: `session.${cmd}`, prompt: arg } : { cmd: 'error', message: `/${cmd} <prompt>` };
  const key = ARG_CMDS[cmd];
  if (!key) return { cmd: 'unknown', name: cmd };
  if (!arg) return { cmd: 'error', message: `/${cmd} requires an argument` };
  if (key === 'save') return ['dotenv', 'user'].includes(arg) ? { cmd: 'save', persist: arg } : { cmd: 'error', message: '/save <dotenv|user>' };
  if (key === 'readOnly') {
    if (!['on', 'off', 'true', 'false'].includes(arg)) return { cmd: 'error', message: '/readonly <on|off>' };
    return { cmd: 'configure', patch: { readOnly: arg === 'on' || arg === 'true' } };
  }
  if (['maxBudgetUsd', 'maxTurns', 'maxTokens'].includes(key)) {
    const n = Number(arg);
    return Number.isFinite(n) && n >= 0 ? { cmd: 'configure', patch: { [key]: n } } : { cmd: 'error', message: `/${cmd} <number>` };
  }
  return { cmd: 'configure', patch: { [key]: arg } };
}

const HELP = '/steer <prompt> /queue <prompt> /interrupt /settings /models /model <id> /effort <lvl> /key <k> /baseurl <url> /readonly <on|off> /budget <n> /turns <n> /tokens <n> /save <dotenv|user> /clear /quit';

function buildPatch(state) {
  const d = state.draftSettings, s = state.settings, patch = {};
  for (const f of SETTINGS_FIELDS) {
    if (f.kind === 'action') continue;
    if (f.key === 'apiKey') { if (d.apiKey) patch.apiKey = d.apiKey; continue; }
    if (d[f.key] !== s[f.key]) patch[f.key] = d[f.key];
  } return patch;
}

export async function runInteractiveTui({ clientConn, stdin = process.stdin, stdout = process.stdout, onExit = null } = {}) {
  if (!clientConn) throw new Error('clientConn is required');
  const st = createTuiState(await clientConn.request('session.snapshot'));
  let done = false, resolveDone; const finished = new Promise((r) => (resolveDone = r));
  const size = () => ({ cols: stdout.columns || 100, rows: stdout.rows || 30 });
  const draw = () => { if (!done) stdout.write(renderTuiFrame(st, size())); };
  const info = (text, kind = 'info') => { st.entries.push({ kind, text }); draw(); };
  const status = (s) => { st.statusLine = s; draw(); };
  const call = async (method, params, label) => {
    const earlier = new Set(st.entries);
    const prompting = ['session.prompt', 'session.steer', 'session.queue'].includes(method);
    try { return await clientConn.request(method, params, prompting ? 0 : 60_000); }
    catch (err) {
      // a failed turn is already on screen through its turn.end event, which arrives before this reply
      const shown = prompting && st.entries.some((e) => !earlier.has(e) && e.kind === 'error' && e.text === `[error] ${err.message}`);
      if (!shown) info(`[error] ${label || method}: ${err.message}`, 'error');
      return null;
    }
  };
  const configure = async (patch, persist = 'none') => {
    const res = await call('session.configure', { patch, persist });
    if (res?.settings) { st.settings = { ...res.settings }; st.draftSettings = draftFrom(st.settings); status(` settings applied${persist !== 'none' ? ` + saved (${persist})` : ''}`); }
    return res;
  };
  const loadModels = async (show) => {
    const res = await call('session.models', { limit: 50 });
    const list = res?.models?.data || (Array.isArray(res?.models) ? res.models : null);
    if (list?.length) st.availableModels = list.map((m) => ({ id: m.id, label: m.display_name || m.label || m.id }));
    if (show) info(`Models: ${st.availableModels.map((m) => m.id).join(', ')}`);
    else draw();
  };
  const cycle = (arr, cur) => arr[(arr.indexOf(cur) + 1) % arr.length];
  const restoreTerminal = () => {
    try {
      if (stdin.isTTY) stdin.setRawMode(false);
    } catch {
      // ignore
    }
    try {
      stdout.write(`${ESC}?25h${ESC}?1049l`);
    } catch {
      // ignore
    }
  };
  const onProcSignal = () => exit();
  const exit = () => {
    if (done) return;
    done = true;
    process.off('exit', restoreTerminal);
    process.off('SIGTERM', onProcSignal);
    process.off('SIGHUP', onProcSignal);
    stdin.off('keypress', onKey);
    stdout.off?.('resize', draw);
    restoreTerminal();
    stdin.pause();
    clientConn.setOnEvent?.(null);
    onExit?.();
    resolveDone();
  };
  const submit = async (line) => {
    const p = parseSlashCommand(line);
    if (!p) { st.scrollOffset = 0; status(' running…'); await call('session.prompt', { prompt: line }); return status(''); }
    switch (p.cmd) {
      case 'quit': return exit();
      case 'send': st.scrollOffset = 0; await call(p.method, { prompt: p.prompt }); return;
      case 'interrupt': { const r = await call('session.interrupt', {}); if (r) status(r.interrupted ? ' interrupted' : ' no turn running'); return; }
      case 'settings': st.settingsOpen = true; st.draftSettings = draftFrom(st.settings); return draw();
      case 'models': return loadModels(true);
      case 'clear': st.entries = []; st.scrollOffset = 0; return draw();
      case 'help': return info(HELP);
      case 'configure': return configure(p.patch);
      case 'save': return configure(buildPatch(st), p.persist);
      case 'error': return status(` ${p.message}`);
      default: return status(` unknown command /${p.name} — try /help`);
    }
  };
  const onSettingsKey = (str, key) => {
    const f = SETTINGS_FIELDS[st.settingsIndex], d = st.draftSettings;
    if (st.editingField) {
      if (key.name === 'escape') { st.editingField = null; }
      else if (key.name === 'return') {
        const v = st.editBuffer.trim();
        if (f.kind === 'number') { const n = Number(v); if (Number.isFinite(n) && n >= 0) d[f.key] = n; else status(' invalid number'); }
        else if (v || f.kind !== 'model') d[f.key] = v;
        st.editingField = null;
      } else if (key.name === 'backspace') st.editBuffer = st.editBuffer.slice(0, -1);
      else if (str && !key.ctrl && !key.meta) {
        const clean = str.replace(/[\r\n]+/g, '');
        if (clean && clean >= ' ') st.editBuffer += clean;
      }
      return draw();
    }
    if (key.name === 'escape') { st.settingsOpen = false; st.draftSettings = draftFrom(st.settings); }
    else if (key.name === 'up') st.settingsIndex = (st.settingsIndex + SETTINGS_FIELDS.length - 1) % SETTINGS_FIELDS.length;
    else if (key.name === 'down') st.settingsIndex = (st.settingsIndex + 1) % SETTINGS_FIELDS.length;
    else if (str === 'm') d.model = cycle(st.availableModels.map((m) => m.id), d.model);
    else if (str === 'e') d.effort = cycle([null, ...EFFORT_LEVELS], d.effort ?? null);
    else if (key.name === 'return') {
      if (f.kind === 'action') {
        const patch = buildPatch(st);
        configure(patch, PERSIST[f.key]).then((r) => {
          if (r && patch.apiKey) loadModels(false).catch(() => {});
          if (r && st.settings.hasApiKey) { st.settingsOpen = false; draw(); }
        });
        return;
      }
      if (f.kind === 'bool') d[f.key] = !d[f.key];
      else if (f.kind === 'enum') d.effort = cycle([null, ...EFFORT_LEVELS], d.effort ?? null);
      else { st.editingField = f.key; st.editBuffer = f.kind === 'secret' ? '' : String(d[f.key] ?? ''); }
    }
    draw();
  };
  function onKey(str, key = {}) {
    if (done) return;
    if (key.ctrl && (key.name === 'c' || key.name === 'd')) return exit();
    if (key.ctrl && key.name === 's') { st.settingsOpen = !st.settingsOpen; st.editingField = null; st.draftSettings = draftFrom(st.settings); return draw(); }
    if (key.name === 'pageup') { st.scrollOffset += Math.max(1, size().rows - 6); return draw(); }
    if (key.name === 'pagedown') { st.scrollOffset = Math.max(0, st.scrollOffset - Math.max(1, size().rows - 6)); return draw(); }
    if (st.settingsOpen) return onSettingsKey(str, key);
    if (key.name === 'return') {
      const line = st.inputBuffer.trim();
      st.inputBuffer = '';
      draw();
      if (line) submit(line);
      return;
    }
    if (key.name === 'backspace') st.inputBuffer = st.inputBuffer.slice(0, -1);
    else if (key.name === 'escape') st.inputBuffer = '';
    else if (str && !key.ctrl && !key.meta) {
      const clean = str.replace(/[\r\n]+/g, '');
      if (clean && clean >= ' ') st.inputBuffer += clean;
    }
    draw();
  }
  clientConn.setOnEvent?.((evt) => { applySessionEventToState(st, evt); draw(); });
  clientConn.setOnDisconnect?.(exit);
  process.once('exit', restoreTerminal);
  process.once('SIGTERM', onProcSignal);
  process.once('SIGHUP', onProcSignal);
  readline.emitKeypressEvents(stdin);
  if (stdin.isTTY) stdin.setRawMode(true);
  stdin.on('keypress', onKey);
  stdin.resume();
  stdout.on?.('resize', draw);
  stdout.write(`${ESC}?1049h${ESC}2J${ESC}?25l`);
  draw();
  if (st.settings.hasApiKey) loadModels(false).catch(() => {});
  await finished;
  return st;
}
