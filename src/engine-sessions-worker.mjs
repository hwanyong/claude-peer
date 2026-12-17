// The worker of EngineTaskRunner.resumableSessions (src/engine-runner.mjs): the SDK's listSessions reads
// the sessions under process.env.CLAUDE_CONFIG_DIR, which this worker is given as the engine's config
// folder. Posts [{ sessionId, summary, lastModified }], or { error }.
import { parentPort, workerData } from 'node:worker_threads';
import { listSessions } from '@anthropic-ai/claude-agent-sdk';

try {
  const sessions = await listSessions({ dir: workerData.dir, limit: workerData.limit, includeWorktrees: false });
  parentPort.postMessage(sessions.map((s) => ({ sessionId: s.sessionId, summary: s.customTitle || s.summary || s.firstPrompt || '', lastModified: s.lastModified })));
} catch (err) {
  parentPort.postMessage({ error: err?.message || String(err) });
}
