// Agent SDK 실측 스크립트(docs/03-agent-sdk-migration.md 2절). 사용: node docs/03-agent-sdk-probe.mjs <임시 폴더> <방식> [값]
// 방식: basic · env [scrub] · remember · resume <session id> · mcp · messaging [user-config] · send <세션 이름> · deadurl [CLAUDE_CODE_MAX_RETRIES]
// <임시 폴더> 에 먼저 `npm install @anthropic-ai/claude-agent-sdk@<버전>` 을 실행해 둔다. 이 저장소에는 SDK 를 설치하지 않는다.
// 자식 Claude Code 는 임시 HOME · CLAUDE_CONFIG_DIR 로 띄워 사용자의 ~/.claude 를 읽지도 쓰지도 않는다.
// API 키는 환경 변수 CLAUDE_PEER_API_KEY, 없으면 ~/.config/claude-peer/.env 의 같은 줄을 읽어 자식 환경에만 넣고, 출력에서는 지운다.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const [ROOT, mode, arg] = process.argv.slice(2)
if (!ROOT || !mode) {
  console.error('사용법: node docs/03-agent-sdk-probe.mjs <임시 폴더> <방식> [값]')
  process.exit(2)
}
const MODULES = join(resolve(ROOT), 'node_modules')
const { query, tool, createSdkMcpServer } = await import(join(MODULES, '@anthropic-ai/claude-agent-sdk/sdk.mjs'))
const { z } = await import(join(MODULES, 'zod/index.js'))
const run = promisify(execFile)

const HOME = join(resolve(ROOT), 'home')
const WORK = join(resolve(ROOT), 'work')
mkdirSync(join(HOME, '.claude'), { recursive: true })
mkdirSync(WORK, { recursive: true })

const readDotEnvKey = () => {
  const file = join(homedir(), '.config/claude-peer/.env')
  if (!existsSync(file)) return null
  return readFileSync(file, 'utf8').match(/^CLAUDE_PEER_API_KEY=(.*)$/m)?.[1].trim().replace(/^["']|["']$/g, '') ?? null
}
const KEY = process.env.CLAUDE_PEER_API_KEY?.trim() || readDotEnvKey()
if (!KEY) {
  console.error('CLAUDE_PEER_API_KEY 가 없다')
  process.exit(2)
}
const scrub = (text) => String(text).split(KEY).join('[KEY]')
const say = (label, value) => console.log(label, scrub(typeof value == 'string' ? value : JSON.stringify(value)))

const childEnv = (extra = {}) => ({
  PATH: process.env.PATH,
  HOME,
  CLAUDE_CONFIG_DIR: join(HOME, '.claude'),
  TMPDIR: process.env.TMPDIR,
  ANTHROPIC_API_KEY: KEY,
  PROBE_MARKER: '1',
  ...extra,
})

// 이 node 프로세스의 자손 프로세스와 RSS(KB)를 읽는다.
const descendants = async () => {
  const { stdout } = await run('ps', ['-axo', 'pid=,ppid=,rss=,comm='])
  const rows = stdout.trim().split('\n').map((line) => line.trim().split(/\s+/))
  const found = []
  const parents = new Set([String(process.pid)])
  for (let added = true; added;) {
    added = false
    for (const [pid, ppid, rss, ...comm] of rows) {
      if (!parents.has(ppid) || parents.has(pid)) continue
      parents.add(pid)
      found.push({ pid: Number(pid), rss: Number(rss), comm: comm.join(' ').split('/').pop() })
      added = true
    }
  }
  return found
}

const drive = async (prompt, options) => {
  const started = Date.now()
  let peakRss = 0
  let peakChildren = 0
  const sampler = setInterval(async () => {
    const list = await descendants()
    peakChildren = Math.max(peakChildren, list.length)
    peakRss = Math.max(peakRss, list.reduce((sum, item) => sum + item.rss, 0))
  }, 250)
  const toolResults = []
  let result = null
  const stream = query({ prompt, options: { cwd: WORK, model: 'claude-haiku-5-5', settingSources: [], ...options } })
  const guarded = async function* () {
    try {
      yield* stream
    } catch (error) {
      say('thrown', { ms: Date.now() - started, name: error.constructor?.name, errorClass: error.errorClass, message: String(error.message).slice(0, 300) })
    }
  }
  for await (const message of guarded()) {
    if (message.type == 'system' && message.subtype == 'init') {
      say('init', { ms: Date.now() - started, session: message.session_id, model: message.model, tools: message.tools, mcp: message.mcp_servers, children: (await descendants()).map((item) => item.comm) })
    }
    if (message.type == 'user' && Array.isArray(message.message?.content)) {
      for (const block of message.message.content) {
        if (block.type == 'tool_result') toolResults.push(typeof block.content == 'string' ? block.content : JSON.stringify(block.content))
      }
    }
    if (message.type == 'result') result = message
  }
  clearInterval(sampler)
  say('result', {
    ms: Date.now() - started,
    subtype: result?.subtype,
    isError: result?.is_error,
    text: String(result?.result ?? result?.errors ?? '').slice(0, 400),
    costUsd: result?.total_cost_usd,
    turns: result?.num_turns,
    usage: result?.usage && { in: result.usage.input_tokens, out: result.usage.output_tokens, cacheRead: result.usage.cache_read_input_tokens, cacheWrite: result.usage.cache_creation_input_tokens },
    peakChildren,
    peakRssMb: Math.round(peakRss / 1024),
  })
  return toolResults
}


if (mode == 'basic') {
  await drive('Reply with exactly: OK', { tools: [], env: childEnv() })
}

if (mode == 'env') {
  const results = await drive('Run this bash command and reply with nothing else: env | cut -d= -f1 | sort | tr "\\n" " "', {
    tools: ['Bash'], allowedTools: ['Bash'], env: childEnv(arg == 'scrub' ? { CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' } : {}),
  })
  say('bash-env-names', results.join(' | '))
}

if (mode == 'remember') {
  await drive('Remember the code word ZEBRA-7341. Then run the bash command `sleep 90` and reply DONE.', {
    tools: ['Bash'], allowedTools: ['Bash'], env: childEnv(),
  })
}

if (mode == 'resume') {
  await drive('What was the code word I gave you earlier? Reply with only the code word.', { tools: [], resume: arg, env: childEnv() })
}

if (mode == 'mcp') {
  const calls = []
  const peers = createSdkMcpServer({
    name: 'peers',
    version: '0.0.1',
    tools: [tool('peer_send', 'Send a message to another peer', { to: z.string(), text: z.string() }, async (args) => {
      calls.push(args)
      return { content: [{ type: 'text', text: `queued for ${args.to}` }] }
    })],
  })
  await drive('Call the peer_send tool with to="review" and text="hello". Then reply SENT.', {
    tools: [], mcpServers: { peers }, allowedTools: ['mcp__peers__peer_send'], env: childEnv(),
  })
  say('handler-calls', calls)
}

// Claude Code 의 세션 간 메시지 도구(ListAgents · SendMessage)가 SDK 세션에 있는지 본다. 메시지는 보내지 않는다.
// 값 user-config 를 주면 임시 설정 폴더 대신 사용자의 HOME 과 기본 설정 폴더(~/.claude)로 띄운다.
if (mode == 'messaging') {
  const { CLAUDE_CONFIG_DIR, ...userConfigEnv } = childEnv({ HOME: homedir() })
  const results = await drive('Call the ListAgents tool once. Then reply with only two things: the name this session has, and how many peer sessions the tool listed. Do not call any other tool.', {
    tools: { type: 'preset', preset: 'claude_code' }, allowedTools: ['ListAgents'], env: arg == 'user-config' ? userConfigEnv : childEnv(),
  })
  say('listagents-result', results.join(' | ').slice(0, 600))
}

// 사용자의 설정 폴더로 띄운 SDK 세션이 SendMessage 로 이름이 <값> 인 Claude Code 세션에 한 줄을 보낸다.
if (mode == 'send') {
  const { CLAUDE_CONFIG_DIR, ...userConfigEnv } = childEnv({ HOME: homedir() })
  const results = await drive(`Use the SendMessage tool once to send this exact text to the session named "${arg}": "claude-peer SDK probe: SendMessage from an Agent SDK session works." Then reply SENT. Do not call any other tool.`, {
    tools: { type: 'preset', preset: 'claude_code' }, allowedTools: ['SendMessage'], env: userConfigEnv,
  })
  say('sendmessage-result', results.join(' | ').slice(0, 600))
}

if (mode == 'deadurl') {
  await drive('Reply with exactly: OK', { tools: [], env: childEnv({ ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ...(arg ? { CLAUDE_CODE_MAX_RETRIES: arg } : {}) }) })
}
