import { calculateUsageCostUsd, normalizeEffort, resolveModel } from './config.mjs';

const RETRYABLE_STATUSES = new Set([429, 502, 503, 504, 529]);

export class AnthropicApiError extends Error {
  constructor(status, errorType, message, details = null) {
    super(message || `Anthropic API error (${status})`);
    this.name = 'AnthropicApiError';
    this.status = status;
    this.errorType = errorType || 'api_error';
    this.details = details;
  }
}

export class CostTracker {
  constructor() {
    this.turns = 0;
    this.inputTokens = 0;
    this.outputTokens = 0;
    this.cacheCreationTokens = 0;
    this.cacheReadTokens = 0;
    this.totalCostUsd = 0;
  }

  record(model, usage = {}) {
    const input = Math.max(0, Number(usage?.input_tokens || 0));
    const output = Math.max(0, Number(usage?.output_tokens || 0));
    const cacheCreation = Math.max(0, Number(usage?.cache_creation_input_tokens || 0));
    const cacheRead = Math.max(0, Number(usage?.cache_read_input_tokens || 0));
    const costUsd = calculateUsageCostUsd(model, usage);

    this.turns += 1;
    this.inputTokens += input;
    this.outputTokens += output;
    this.cacheCreationTokens += cacheCreation;
    this.cacheReadTokens += cacheRead;
    this.totalCostUsd += costUsd;
    return costUsd;
  }

  snapshot() {
    return {
      turns: this.turns,
      input_tokens: this.inputTokens,
      output_tokens: this.outputTokens,
      cache_creation_input_tokens: this.cacheCreationTokens,
      cache_read_input_tokens: this.cacheReadTokens,
      total_cost_usd: Number(this.totalCostUsd.toFixed(6)),
    };
  }
}

function cloneWithCacheControl(block) {
  return { ...block, cache_control: { type: 'ephemeral' } };
}

// Breakpoints: end of system, end of tools, the convention context block (contextBreakpoint:
// { messageIndex, blockIndex }, before the date and git status that change), and the last user message.
// The API allows 4 per request.
export function applyPromptCaching({ system, tools, messages, contextBreakpoint = null }) {
  let cachedSystem = system;
  if (typeof system === 'string' && system.trim()) {
    cachedSystem = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }];
  } else if (Array.isArray(system) && system.length > 0) {
    cachedSystem = system.map((block, idx) =>
      idx === system.length - 1 ? cloneWithCacheControl(block) : { ...block },
    );
  }

  let cachedTools = tools;
  if (Array.isArray(tools) && tools.length > 0) {
    cachedTools = tools.map((tool, idx) =>
      idx === tools.length - 1 ? cloneWithCacheControl(tool) : { ...tool },
    );
  }

  let cachedMessages = messages;
  if (Array.isArray(messages) && messages.length > 0) {
    cachedMessages = messages.map((msg) => ({
      ...msg,
      content: Array.isArray(msg.content) ? msg.content.map((b) => ({ ...b })) : msg.content,
    }));

    const ctxMsg = contextBreakpoint ? cachedMessages[contextBreakpoint.messageIndex] : null;
    if (Array.isArray(ctxMsg?.content) && ctxMsg.content[contextBreakpoint.blockIndex]) {
      ctxMsg.content[contextBreakpoint.blockIndex] = cloneWithCacheControl(
        ctxMsg.content[contextBreakpoint.blockIndex],
      );
    }

    for (let i = cachedMessages.length - 1; i >= 0; i--) {
      if (cachedMessages[i].role === 'user') {
        const target = cachedMessages[i];
        if (typeof target.content === 'string') {
          target.content = [
            { type: 'text', text: target.content, cache_control: { type: 'ephemeral' } },
          ];
        } else if (Array.isArray(target.content) && target.content.length > 0) {
          const lastIdx = target.content.length - 1;
          target.content[lastIdx] = cloneWithCacheControl(target.content[lastIdx]);
        }
        break;
      }
    }
  }

  return { system: cachedSystem, tools: cachedTools, messages: cachedMessages };
}

function buildMessagesEndpoint(baseUrl) {
  const trimmed = String(baseUrl || 'https://api.anthropic.com').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/v1/messages')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/messages`;
  return `${trimmed}/v1/messages`;
}

function parseRetryDelayMs(headers, attempt) {
  const retryAfter = headers?.get?.('retry-after');
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec) && sec >= 0) {
      return Math.min(30_000, Math.round(sec * 1000));
    }
    const ts = Date.parse(retryAfter);
    if (Number.isFinite(ts)) {
      return Math.min(30_000, Math.max(0, ts - Date.now()));
    }
  }
  return Math.min(8_000, 500 * 2 ** attempt);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildModelsEndpoint(baseUrl) {
  const trimmed = String(baseUrl || 'https://api.anthropic.com').trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/v1/messages')) return `${trimmed.slice(0, -'/messages'.length)}/models`;
  if (trimmed.endsWith('/v1')) return `${trimmed}/models`;
  return `${trimmed}/v1/models`;
}

function mergeUsage(target, src) {
  if (!src || typeof src !== 'object') return target;
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'number' && v === 0 && typeof target[k] === 'number' && target[k] > 0) {
      continue;
    }
    target[k] = v;
  }
  return target;
}

async function readBodyText(res, onChunk) {
  const body = res.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        onChunk(typeof value === 'string' ? value : decoder.decode(value, { stream: true }));
      }
      const tail = decoder.decode();
      if (tail) onChunk(tail);
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    return;
  }
  onChunk(await res.text());
}

async function parseAnthropicSse(res, { status = 200, onTextDelta = null } = {}) {
  let message = null;
  const usage = {};
  const blocks = [];
  const toolJson = new Map();
  let buffer = '';

  const handleEvent = (eventName, dataStr) => {
    if (!dataStr) return;
    let evt;
    try {
      evt = JSON.parse(dataStr);
    } catch {
      return;
    }
    const type = evt?.type || eventName;
    switch (type) {
      case 'message_start': {
        message = { ...(evt.message || {}) };
        message.content = [];
        mergeUsage(usage, evt.message?.usage);
        break;
      }
      case 'content_block_start': {
        const idx = Number(evt.index ?? blocks.length);
        const block = { ...(evt.content_block || {}) };
        if (block.type === 'text' && typeof block.text !== 'string') block.text = '';
        if (block.type === 'tool_use') {
          block.input = {};
          toolJson.set(idx, '');
        }
        blocks[idx] = block;
        break;
      }
      case 'content_block_delta': {
        const idx = Number(evt.index ?? 0);
        const delta = evt.delta || {};
        const block = blocks[idx];
        if (!block) break;
        if (delta.type === 'text_delta' && typeof delta.text === 'string') {
          block.text = (block.text || '') + delta.text;
          if (typeof onTextDelta === 'function') onTextDelta(delta.text);
        } else if (delta.type === 'input_json_delta') {
          toolJson.set(idx, (toolJson.get(idx) || '') + String(delta.partial_json ?? ''));
        } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
          block.thinking = (block.thinking || '') + delta.thinking;
        } else if (delta.type === 'signature_delta' && typeof delta.signature === 'string') {
          block.signature = delta.signature;
        }
        break;
      }
      case 'content_block_stop': {
        const idx = Number(evt.index ?? 0);
        const block = blocks[idx];
        if (block?.type === 'tool_use' && toolJson.has(idx)) {
          const raw = toolJson.get(idx);
          if (raw && raw.trim()) {
            try {
              block.input = JSON.parse(raw);
            } catch {
              throw new AnthropicApiError(
                status,
                'invalid_stream_tool_json',
                `Invalid tool input JSON in stream for tool "${block.name}": ${raw.slice(0, 200)}`,
              );
            }
          } else {
            block.input = {};
          }
          toolJson.delete(idx);
        }
        break;
      }
      case 'message_delta': {
        if (!message) message = { content: [] };
        if (evt.delta) {
          if (evt.delta.stop_reason !== undefined) message.stop_reason = evt.delta.stop_reason;
          if (evt.delta.stop_sequence !== undefined) message.stop_sequence = evt.delta.stop_sequence;
        }
        mergeUsage(usage, evt.usage);
        break;
      }
      case 'error': {
        const err = evt.error || {};
        throw new AnthropicApiError(
          status,
          err.type || 'stream_error',
          err.message || 'Stream error',
          err,
        );
      }
      default:
        break; // message_stop, ping, unknown
    }
  };

  const processBlock = (rawBlock) => {
    let eventName = '';
    const dataLines = [];
    for (const line of rawBlock.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') eventName = value;
      else if (field === 'data') dataLines.push(value);
    }
    handleEvent(eventName, dataLines.join('\n'));
  };

  await readBodyText(res, (chunk) => {
    buffer = (buffer + chunk).replace(/\r\n/g, '\n');
    let sep;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const rawBlock = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      processBlock(rawBlock);
    }
  });
  if (buffer.trim()) processBlock(buffer);

  if (!message) {
    throw new AnthropicApiError(status, 'invalid_stream_response', 'Stream ended without message_start');
  }
  // At max_tokens the API sends no content_block_stop for the cut tool_use, so its input stays {}
  // and the agent's max_tokens branch closes it. Without that stop_reason the stream was cut off.
  if (toolJson.size > 0 && message.stop_reason !== 'max_tokens') {
    throw new AnthropicApiError(
      status,
      'truncated_tool_use',
      'Stream ended before tool_use block completed',
    );
  }
  message.content = blocks.filter(Boolean);
  message.usage = { ...usage };
  return { message, usage: { ...usage } };
}

export class AnthropicClient {
  constructor({
    apiKey,
    baseUrl = 'https://api.anthropic.com',
    anthropicVersion = '2023-06-01',
    fetchImpl = globalThis.fetch,
    maxRetries = 3,
    enableCaching = true,
    timeoutMs = 300_000,
    sleepImpl = sleep,
  } = {}) {
    this.apiKey = String(apiKey || '').trim();
    this.baseUrl = baseUrl;
    this.endpoint = buildMessagesEndpoint(baseUrl);
    this.anthropicVersion = anthropicVersion;
    this.fetchImpl = fetchImpl;
    this.maxRetries = Math.max(0, Number(maxRetries ?? 3));
    this.enableCaching = enableCaching !== false;
    this.timeoutMs = Math.max(1000, Number(timeoutMs ?? 300_000));
    this.sleepImpl = sleepImpl;
  }

  setCredentials({ apiKey, baseUrl } = {}) {
    if (apiKey !== undefined) this.apiKey = String(apiKey || '').trim();
    if (baseUrl !== undefined && baseUrl !== null && String(baseUrl).trim()) {
      this.baseUrl = String(baseUrl).trim();
      this.endpoint = buildMessagesEndpoint(this.baseUrl);
    }
  }

  async listModels({ limit = 20 } = {}) {
    if (!this.apiKey) {
      throw new AnthropicApiError(
        401,
        'missing_api_key',
        'Missing API key. Set CLAUDE_PEER_API_KEY in .env or environment.',
      );
    }
    const n = Math.max(1, Math.min(1000, Math.floor(Number(limit) || 20)));
    const url = `${buildModelsEndpoint(this.baseUrl)}?limit=${n}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          'x-api-key': this.apiKey,
          'anthropic-version': this.anthropicVersion,
        },
        signal: controller.signal,
      });
      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        throw new AnthropicApiError(
          res.status,
          data?.error?.type || 'http_error',
          data?.error?.message || rawText.slice(0, 300) || `HTTP ${res.status}`,
          data?.error || null,
        );
      }
      if (!data || typeof data !== 'object') {
        throw new AnthropicApiError(res.status, 'invalid_json_response', 'Invalid JSON from /v1/models');
      }
      return data;
    } catch (err) {
      if (err instanceof AnthropicApiError) throw err;
      const isAbort = err?.name === 'AbortError';
      throw new AnthropicApiError(
        isAbort ? 408 : 0,
        isAbort ? 'timeout_error' : 'network_error',
        isAbort ? `Request timed out after ${this.timeoutMs}ms` : err?.message || String(err),
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async createMessage({
    model,
    system,
    messages,
    tools = [],
    maxTokens = 16384,
    effort = null,
    temperature,
    metadata,
    stream = false,
    onTextDelta = null,
    contextBreakpoint = null,
  }) {
    if (!this.apiKey) {
      throw new AnthropicApiError(
        401,
        'missing_api_key',
        'Missing API key. Set CLAUDE_PEER_API_KEY in .env or environment.',
      );
    }
    const resolvedModel = resolveModel(model);
    const normalizedEffort = normalizeEffort(effort);
    const prepared = this.enableCaching
      ? applyPromptCaching({ system, tools, messages, contextBreakpoint })
      : { system, tools, messages };

    const body = {
      model: resolvedModel,
      max_tokens: maxTokens,
      messages: prepared.messages,
    };
    if (prepared.system) body.system = prepared.system;
    if (Array.isArray(prepared.tools) && prepared.tools.length > 0) {
      body.tools = prepared.tools;
    }
    if (normalizedEffort) body.output_config = { effort: normalizedEffort };
    if (temperature !== undefined) body.temperature = temperature;
    if (metadata !== undefined) body.metadata = metadata;
    const wantStream = stream === true || typeof onTextDelta === 'function';
    if (wantStream) body.stream = true;

    let droppedEffort = false;
    let lastError = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(this.endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': this.anthropicVersion,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
        if (res.ok && contentType.includes('text/event-stream')) {
          const parsed = await parseAnthropicSse(res, { status: res.status, onTextDelta });
          const costUsd = calculateUsageCostUsd(resolvedModel, parsed.usage);
          return { message: parsed.message, usage: parsed.usage, costUsd };
        }

        const rawText = await res.text();
        let data = null;
        try {
          data = rawText ? JSON.parse(rawText) : null;
        } catch {
          data = null;
        }

        if (res.ok) {
          if (!data || typeof data !== 'object') {
            throw new AnthropicApiError(
              res.status,
              'invalid_json_response',
              `Received HTTP ${res.status} with invalid JSON body: ${rawText.slice(0, 200)}`,
            );
          }
          const usage = data.usage || {};
          const costUsd = calculateUsageCostUsd(resolvedModel, usage);
          if (typeof onTextDelta === 'function') {
            const text = Array.isArray(data.content)
              ? data.content
                  .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
                  .map((b) => b.text)
                  .join('')
              : '';
            if (text) onTextDelta(text);
          }
          return { message: data, usage, costUsd };
        }

        const errType = data?.error?.type || 'http_error';
        const errMsg = data?.error?.message || rawText.slice(0, 300) || `HTTP ${res.status}`;
        if (
          res.status === 400 &&
          body.output_config &&
          !droppedEffort &&
          /output_config|effort/i.test(errMsg)
        ) {
          droppedEffort = true;
          delete body.output_config;
          attempt -= 1;
          continue;
        }
        const apiErr = new AnthropicApiError(res.status, errType, errMsg, data?.error || null);

        if (RETRYABLE_STATUSES.has(res.status) && attempt < this.maxRetries) {
          lastError = apiErr;
          const delayMs = parseRetryDelayMs(res.headers, attempt);
          await this.sleepImpl(delayMs);
          continue;
        }
        throw apiErr;
      } catch (err) {
        if (err instanceof AnthropicApiError) throw err;
        const isAbort = err?.name === 'AbortError';
        const wrapped = new AnthropicApiError(
          isAbort ? 408 : 0,
          isAbort ? 'timeout_error' : 'network_error',
          isAbort ? `Request timed out after ${this.timeoutMs}ms` : err?.message || String(err),
        );
        // Never blind-retry client timeout aborts to avoid paying twice for long generations
        if (!isAbort && attempt < this.maxRetries) {
          lastError = wrapped;
          await this.sleepImpl(Math.min(8_000, 500 * 2 ** attempt));
          continue;
        }
        throw wrapped;
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError || new AnthropicApiError(500, 'unknown_error', 'Request failed after retries');
  }
}
