// The events of the session socket (src/session.mjs SessionHost) and of `ask --output-format
// stream-json` (bin/claude-peer.mjs): their names and fields are defined here and only here
// (docs/04-improvement-plan.md H1). Code that emits one builds it with makeEvent; code that reads one
// compares evt.type with EVENTS. docs/executor-contract.md section 6 lists them.

// The version of the session socket protocol. 1 was the protocol before card k76; 2 adds the RPCs
// session.steer, session.queue, session.replace, session.interrupt and session.permission and the
// events turn.input, query.*, permission.* (cards k76, k77) and the protocol field itself (card k78).
// Every event and the session.snapshot result carry it.
export const SESSION_PROTOCOL = 2;

// The JSON-RPC notification method the session socket sends each event with (params is the event).
export const SESSION_EVENT_METHOD = 'session.event';

export const EVENTS = Object.freeze({
  TURN_START: 'turn.start',
  TURN_INPUT: 'turn.input',
  TEXT_DELTA: 'text.delta',
  TOOL_START: 'tool.start',
  TOOL_END: 'tool.end',
  TURN_END: 'turn.end',
  PERMISSION_REQUEST: 'permission.request',
  PERMISSION_RESOLVED: 'permission.resolved',
  QUERY_OPENED: 'query.opened',
  QUERY_CLOSED: 'query.closed',
  QUERY_WAITING: 'query.waiting',
  CONFIG_UPDATED: 'config.updated',
  PEER_INBOUND: 'peer.inbound',
  PEER_REJECTED: 'peer.rejected',
  RESULT: 'result',
});

// The fields of each event besides protocol, type and ts (ts: when it was emitted; a number of ms
// from src/engine-runner.mjs, an ISO string from src/bridge.mjs). makeEvent keeps only these.
export const EVENT_FIELDS = Object.freeze({
  // A turn started: a prompt (delivery 'queue' | 'replace', or 'steer' with no turn running) or, with
  // origin 'background', the turn Claude Code runs when a Bash command it moved to the background ends.
  [EVENTS.TURN_START]: Object.freeze(['threadId', 'prompt', 'delivery', 'origin']),
  // A steered prompt went into the running turn.
  [EVENTS.TURN_INPUT]: Object.freeze(['threadId', 'prompt', 'delivery']),
  // turn counts the model's responses in the query (src/engine-runner.mjs createEventMapper).
  [EVENTS.TEXT_DELTA]: Object.freeze(['threadId', 'turn', 'text']),
  [EVENTS.TOOL_START]: Object.freeze(['threadId', 'turn', 'id', 'name', 'input']),
  [EVENTS.TOOL_END]: Object.freeze(['threadId', 'turn', 'id', 'name', 'isError', 'content']),
  // A turn ended: the task result of src/engine-runner.mjs _turnResult, with finish_reason
  // (docs/executor-contract.md section 1) and error (the text of a failed turn).
  [EVENTS.TURN_END]: Object.freeze([
    'threadId',
    'origin',
    'finish_reason',
    'text',
    'isError',
    'denials',
    'authFailed',
    'apiError',
    'turns',
    'stopReason',
    'usage',
    'costUsd',
    'totalCostUsd',
    'sessionCostUsd',
    'sessionId',
    'transcriptPath',
    'turnId',
    'background',
    'delivered',
    'error',
  ]),
  // The ask mode waits for session.permission with one of decisions.
  [EVENTS.PERMISSION_REQUEST]: Object.freeze([
    'threadId',
    'requestId',
    'toolName',
    'input',
    'title',
    'description',
    'decisionReason',
    'blockedPath',
    'decisions',
  ]),
  [EVENTS.PERMISSION_RESOLVED]: Object.freeze(['threadId', 'requestId', 'decision']),
  [EVENTS.QUERY_OPENED]: Object.freeze(['threadId', 'resumed']),
  // reason 'idle' | 'max_queries' | 'budget' | 'settings' | 'resume' (tui /resume, session.resume)
  [EVENTS.QUERY_CLOSED]: Object.freeze(['threadId', 'reason', 'idleSec', 'forThread']),
  [EVENTS.QUERY_WAITING]: Object.freeze(['threadId', 'maxQueries']),
  [EVENTS.CONFIG_UPDATED]: Object.freeze(['changed', 'settings']),
  [EVENTS.PEER_INBOUND]: Object.freeze(['from', 'senderHandle', 'threadId', 'hasContract', 'preview']),
  [EVENTS.PEER_REJECTED]: Object.freeze(['from', 'senderHandle', 'threadId', 'requestId', 'reason']),
  // `ask --output-format stream-json` only: follows each turn.end, and the last line is one.
  [EVENTS.RESULT]: Object.freeze([
    'threadId',
    'origin',
    'finish_reason',
    'text',
    'is_error',
    'turns',
    'denials',
    'usage',
    'cost_usd',
    'session_id',
  ]),
});

// The events of one turn: `ask --output-format stream-json` writes these and result, and leaves out
// the session's own (query.*, config.updated, peer.*).
export const TURN_EVENTS = new Set([
  EVENTS.TURN_START,
  EVENTS.TURN_INPUT,
  EVENTS.TEXT_DELTA,
  EVENTS.TOOL_START,
  EVENTS.TOOL_END,
  EVENTS.TURN_END,
  EVENTS.PERMISSION_REQUEST,
  EVENTS.PERMISSION_RESOLVED,
]);

// An event of type with the fields EVENT_FIELDS names for it, taken from fields (undefined ones are
// left out), and ts when fields has it. Throws for a type EVENT_FIELDS does not define.
export function makeEvent(type, fields = {}) {
  if (!Object.hasOwn(EVENT_FIELDS, type)) throw new Error(`unknown event type "${type}"`);
  const names = EVENT_FIELDS[type];
  const evt = { protocol: SESSION_PROTOCOL, type };
  if (fields.ts !== undefined) evt.ts = fields.ts;
  for (const name of names) {
    if (fields[name] !== undefined) evt[name] = fields[name];
  }
  return evt;
}

// The result event of a turn.end event for `ask --output-format stream-json`, with ts (ms) of when it
// is made, as the events of src/engine-runner.mjs have. finish is the
// finish_reason `ask` exits with when it differs from the turn's (a signal before the turn ran).
export function resultEvent(turnEnd, finish = turnEnd.finish_reason) {
  return makeEvent(EVENTS.RESULT, {
    ts: Date.now(),
    threadId: turnEnd.threadId,
    origin: turnEnd.origin,
    finish_reason: finish,
    text: turnEnd.text,
    is_error: turnEnd.isError,
    turns: turnEnd.turns,
    denials: turnEnd.denials,
    usage: turnEnd.usage,
    cost_usd: turnEnd.costUsd,
    session_id: turnEnd.sessionId,
  });
}
