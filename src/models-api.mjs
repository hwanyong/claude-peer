// The one Anthropic API request claude-peer makes itself: GET /v1/models, for `claude-peer models` and
// the model list of attach and tui (/models). Every model request runs in the SDK's `claude` child;
// the SDK has no call for the Models API (its Query.supportedModels() gives Claude Code's model
// choices, such as "default" and "sonnet", and needs a running query). docs/03-agent-sdk-migration.md, P4.

const ANTHROPIC_VERSION = '2023-06-01';

// <baseUrl>/v1/models, also when baseUrl already ends in /v1 or /v1/messages.
function modelsEndpoint(baseUrl) {
  const trimmed = String(baseUrl || 'https://api.anthropic.com').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/v1/messages')) return `${trimmed.slice(0, -'/messages'.length)}/models`;
  if (trimmed.endsWith('/v1')) return `${trimmed}/models`;
  return `${trimmed}/v1/models`;
}

// Returns the response body ({ data: [{ id, display_name, created_at, ... }], ... }). Throws an Error
// with the API's message (status in error.status) when the request fails, and with
// "Request timed out after <ms>ms" when no answer comes within timeoutMs.
export async function listModels({ apiKey, baseUrl, limit = 20, timeoutMs = 300_000, fetchImpl = globalThis.fetch } = {}) {
  const key = String(apiKey || '').trim();
  if (!key) throw Object.assign(new Error('Missing API key. Set CLAUDE_PEER_API_KEY in .env or environment.'), { status: 401 });
  const n = Math.max(1, Math.min(1000, Math.floor(Number(limit) || 20)));
  let res;
  try {
    res = await fetchImpl(`${modelsEndpoint(baseUrl)}?limit=${n}`, {
      method: 'GET',
      headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') throw Object.assign(new Error(`Request timed out after ${timeoutMs}ms`), { status: 408 });
    throw Object.assign(new Error(error?.message || String(error)), { status: 0 });
  }
  const rawText = await res.text();
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message || rawText.slice(0, 300) || `HTTP ${res.status}`), { status: res.status });
  }
  if (!data || typeof data !== 'object') throw Object.assign(new Error('Invalid JSON from /v1/models'), { status: res.status });
  return data;
}
