// Agent SDK 실측 스크립트(docs/03-agent-sdk-migration.md 2절). 사용: node docs/03-agent-sdk-probe.mjs <임시 폴더> <방식> [값]
// 방식: basic · env [scrub] · remember · resume <session id> · mcp · messaging [user-config] · send <세션 이름> · deadurl [CLAUDE_CODE_MAX_RETRIES]
//       sources <settingSources> [nomark,split,link,preset] · stall <멈출 초 | forever> [CLAUDE_CODE_MAX_RETRIES | KEY=VALUE,…]
//       window · compact [CLAUDE_AUTOCOMPACT_PCT_OVERRIDE] · hooks <settingSources> [resume 횟수] · usercfg · pair [B 의 이름] · sessionid [fresh | nofork]
// <settingSources> 는 쉼표로 잇는다(user,project). none 은 [] 다.
// 환경 변수 PROBE_CLAUDE_EXE 를 주면 그 경로의 실행 파일을 pathToClaudeCodeExecutable 로 쓴다.
// <임시 폴더> 에 먼저 `npm install @anthropic-ai/claude-agent-sdk@<버전>` 을 실행해 둔다. 이 저장소에는 SDK 를 설치하지 않는다.
// 자식 Claude Code 는 임시 HOME · CLAUDE_CONFIG_DIR 로 띄워 사용자의 ~/.claude 를 읽지도 쓰지도 않는다.
// API 키는 환경 변수 CLAUDE_PEER_API_KEY, 없으면 ~/.config/claude-peer/.env 의 같은 줄을 읽어 자식 환경에만 넣고, 출력에서는 지운다.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { request } from 'node:https'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const [ROOT, mode, arg, arg2] = process.argv.slice(2)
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

// 시스템 메시지 중 init 이 아닌 것(api_retry · compact_boundary · hook_started 등)은 events 에 시각과 함께 모은다.
// on.init(stream, message) · on.result(message) 를 주면 그 메시지를 받은 자리에서 부른다.
const drive = async (prompt, options, on = {}) => {
  const started = Date.now()
  let peakRss = 0
  let peakChildren = 0
  const sampler = setInterval(async () => {
    const list = await descendants()
    peakChildren = Math.max(peakChildren, list.length)
    peakRss = Math.max(peakRss, list.reduce((sum, item) => sum + item.rss, 0))
  }, 250)
  const toolResults = []
  const events = []
  let result = null
  let init = null
  const executable = process.env.PROBE_CLAUDE_EXE ? { pathToClaudeCodeExecutable: process.env.PROBE_CLAUDE_EXE } : {}
  const stream = query({ prompt, options: { cwd: WORK, model: 'claude-haiku-5-5', settingSources: [], includeHookEvents: true, ...executable, ...options } })
  const guarded = async function* () {
    try {
      yield* stream
    } catch (error) {
      say('thrown', { ms: Date.now() - started, name: error.constructor?.name, errorClass: error.errorClass, message: String(error.message).slice(0, 300) })
    }
  }
  for await (const message of guarded()) {
    if (message.type == 'system' && message.subtype == 'init') {
      init = { ...message, ms: Date.now() - started }
      say('init', { ms: init.ms, session: message.session_id, model: message.model, tools: message.tools, mcp: message.mcp_servers, plugins: message.plugins, children: (await descendants()).map((item) => item.comm) })
      if (on.init) await on.init(stream, message)
    }
    if (message.type == 'system' && message.subtype != 'init') {
      const { type, uuid, session_id, ...rest } = message
      events.push({ ms: Date.now() - started, ...rest })
    }
    if (message.type == 'user' && Array.isArray(message.message?.content)) {
      for (const block of message.message.content) {
        if (block.type == 'tool_result') toolResults.push(typeof block.content == 'string' ? block.content : JSON.stringify(block.content))
      }
    }
    if (message.type == 'result') {
      result = message
      if (on.result) on.result(message)
    }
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
    session: result?.session_id,
  })
  if (events.length) say('events', events.map((event) => ({ ms: event.ms, subtype: event.subtype, hook: event.hook_event ?? event.hook_name, attempt: event.attempt, error: event.error, noResponse: event.no_response, compact: event.compact_metadata && { trigger: event.compact_metadata.trigger, pre: event.compact_metadata.pre_tokens, post: event.compact_metadata.post_tokens, durationMs: event.compact_metadata.duration_ms } })))
  return { toolResults, result, init, events }
}


if (mode == 'basic') {
  await drive('Reply with exactly: OK', { tools: [], env: childEnv() })
}

if (mode == 'env') {
  const { toolResults: results } = await drive('Run this bash command and reply with nothing else: env | cut -d= -f1 | sort | tr "\\n" " "', {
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
  const { toolResults: results } = await drive('Call the ListAgents tool once. Then reply with only two things: the name this session has, and how many peer sessions the tool listed. Do not call any other tool.', {
    tools: { type: 'preset', preset: 'claude_code' }, allowedTools: ['ListAgents'], env: arg == 'user-config' ? userConfigEnv : childEnv(),
  })
  say('listagents-result', results.join(' | ').slice(0, 600))
}

// 사용자의 설정 폴더로 띄운 SDK 세션이 SendMessage 로 이름이 <값> 인 Claude Code 세션에 한 줄을 보낸다.
if (mode == 'send') {
  const { CLAUDE_CONFIG_DIR, ...userConfigEnv } = childEnv({ HOME: homedir() })
  const { toolResults: results } = await drive(`Use the SendMessage tool once to send this exact text to the session named "${arg}": "claude-peer SDK probe: SendMessage from an Agent SDK session works." Then reply SENT. Do not call any other tool.`, {
    tools: { type: 'preset', preset: 'claude_code' }, allowedTools: ['SendMessage'], env: userConfigEnv,
  })
  say('sendmessage-result', results.join(' | ').slice(0, 600))
}

if (mode == 'deadurl') {
  await drive('Reply with exactly: OK', { tools: [], env: childEnv({ ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ...(arg ? { CLAUDE_CODE_MAX_RETRIES: arg } : {}) }) })
}

const parseSources = (text) => (text == 'none' ? [] : text.split(','))
const flags = new Set((arg2 ?? '').split(',').filter(Boolean))
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const sessionFiles = (configDir) => {
  const projects = join(configDir, 'projects')
  if (!existsSync(projects)) return []
  return readdirSync(projects).flatMap((folder) => readdirSync(join(projects, folder)).filter((name) => name.endsWith('.jsonl')).map((name) => join(projects, folder, name)))
}

// settingSources 가 어느 CLAUDE.md 를 읽는지 본다. 임시 HOME 의 .claude/CLAUDE.md 와 작업 폴더의 CLAUDE.md 에 서로 다른 표식 낱말을 둔다.
// 세 번째 값(쉼표로 잇는다): nomark 면 파일을 지운 채로 묻는다. preset 이면 systemPrompt 를 Claude Code preset 으로 둔다.
// split 이면 CLAUDE_CONFIG_DIR 을 <임시 폴더>/config 로 HOME/.claude 와 나누고, 그 폴더의 CLAUDE.md 에 세 번째 표식 낱말을 둔다.
// 작업 폴더의 조상 폴더에 있는 CLAUDE.md 도 project 로 읽히므로 <임시 폴더> 는 ~/.claude 밖에 둔다.
if (mode == 'sources') {
  const configDir = join(resolve(ROOT), 'config')
  const files = [
    [join(HOME, '.claude/CLAUDE.md'), 'The home-level marker word is HERON-USER-51.\n'],
    [join(WORK, 'CLAUDE.md'), 'The project-level marker word is OTTER-PROJECT-62.\n'],
    [join(configDir, 'CLAUDE.md'), 'The config-dir marker word is LYNX-CONFIG-73.\n'],
  ]
  mkdirSync(configDir, { recursive: true })
  for (const [file, text] of files) {
    rmSync(file, { force: true })
    if (!flags.has('nomark')) writeFileSync(file, text)
  }
  // link 면 config 폴더의 CLAUDE.md 를 HOME/.claude/CLAUDE.md 를 가리키는 심볼릭 링크로 바꾼다.
  if (flags.has('link')) {
    rmSync(files[2][0], { force: true })
    symlinkSync(files[0][0], files[2][0])
  }
  const preset = flags.has('preset') ? { systemPrompt: { type: 'preset', preset: 'claude_code' } } : {}
  await drive('List every marker word that appears in your instructions or memory files. Reply with only the marker words separated by spaces, or NONE if there are none.', {
    tools: [], settingSources: parseSources(arg), env: childEnv(flags.has('split') ? { CLAUDE_CONFIG_DIR: configDir } : {}), ...preset,
  })
}

// 접속은 받고 <멈출 초> 동안 응답하지 않는 로컬 HTTP 서버를 ANTHROPIC_BASE_URL 로 둔다. 그 뒤에 온 요청은 api.anthropic.com 으로 넘긴다.
// <멈출 초> 가 forever 면 끝까지 응답하지 않는다. 멈춘 동안 받은 요청에는 끝까지 응답하지 않는다(그 사이 끊긴 연결과 같다).
if (mode == 'stall') {
  const stallMs = arg == 'forever' ? Infinity : Number(arg) * 1000
  const opened = Date.now()
  const arrivals = []
  const server = createServer((req, res) => {
    const at = Date.now() - opened
    const held = at < stallMs
    const arrival = { at, method: req.method, path: req.url.split('?')[0], held }
    arrivals.push(arrival)
    req.on('close', () => { arrival.closedAt ??= Date.now() - opened })
    if (held) return
    // agent: false 로 keep-alive 연결을 남기지 않는다. 남으면 측정이 끝난 뒤에도 node 가 끝나지 않았다.
    const upstream = request({ agent: false, host: 'api.anthropic.com', port: 443, method: req.method, path: req.url, headers: { ...req.headers, host: 'api.anthropic.com' } }, (answer) => {
      arrival.status = answer.statusCode
      res.writeHead(answer.statusCode, answer.headers)
      answer.pipe(res)
    })
    upstream.on('error', () => res.destroy())
    // 자식이 응답을 받기 전에 요청을 끊으면 api.anthropic.com 쪽 연결도 끊는다. 남으면 측정이 끝난 뒤에도 node 가 끝나지 않았다.
    res.on('close', () => upstream.destroy())
    req.pipe(upstream)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  // 세 번째 값이 숫자면 CLAUDE_CODE_MAX_RETRIES 다. KEY=VALUE 를 쉼표로 이으면 그 환경 변수들을 넣는다.
  const extra = !arg2 ? {} : /^\d+$/.test(arg2) ? { CLAUDE_CODE_MAX_RETRIES: arg2 } : Object.fromEntries(arg2.split(',').map((pair) => pair.split('=')))
  await drive('Reply with exactly: OK', { tools: [], env: childEnv({ ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ...extra }) })
  say('arrivals', arrivals)
  server.closeAllConnections()
  server.close()
}

// 설정(autoCompactWindow · CLAUDE_AUTOCOMPACT_PCT_OVERRIDE)마다 getContextUsage 가 내는 자동 compact 문턱을 읽는다.
if (mode == 'window') {
  const cases = [
    { label: 'default', settings: undefined, extra: {} },
    { label: 'autoCompactWindow 300000', settings: { autoCompactWindow: 300000 }, extra: {} },
    { label: 'autoCompactWindow 100000', settings: { autoCompactWindow: 100000 }, extra: {} },
    { label: 'autoCompactWindow 50000', settings: { autoCompactWindow: 50000 }, extra: {} },
    { label: 'autoCompactWindow 100000 + PCT 20', settings: { autoCompactWindow: 100000 }, extra: { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '20' } },
  ]
  for (const item of cases) {
    await drive('Reply with exactly: OK', { tools: [], env: childEnv(item.extra), ...(item.settings ? { settings: item.settings } : {}) }, {
      init: async (stream) => {
        const usage = await stream.getContextUsage()
        say('window', { label: item.label, autoCompactThreshold: usage.autoCompactThreshold, isAutoCompactEnabled: usage.isAutoCompactEnabled, maxTokens: usage.maxTokens, rawMaxTokens: usage.rawMaxTokens, totalTokens: usage.totalTokens })
      },
    })
  }
}

// 같은 세션을 resume 으로 이어 가며 문맥을 채워 자동 compact 를 부른다. 첫 query 에 준 낱말을 compact 뒤에 묻는다.
// 문턱은 settings.autoCompactWindow 100000 과 CLAUDE_AUTOCOMPACT_PCT_OVERRIDE <값> 으로 낮춘다.
if (mode == 'compact') {
  const env = childEnv(arg ? { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: arg } : {})
  const base = { tools: [], settings: { autoCompactWindow: 100000 }, env }
  const filler = (round) => Array.from({ length: 2500 }, (_, index) => `r${round}w${index}`).join(' ')
  let session = null
  let compacted = false
  const step = async (label, prompt) => {
    const { result, events } = await drive(prompt, { ...base, ...(session ? { resume: session } : {}) }, {
      init: async (stream) => {
        const usage = await stream.getContextUsage()
        say('context', { label, totalTokens: usage.totalTokens, autoCompactThreshold: usage.autoCompactThreshold })
      },
    })
    session = result?.session_id ?? session
    compacted ||= events.some((event) => event.subtype == 'compact_boundary')
    say('step', { label, costUsd: result?.total_cost_usd, modelUsage: result?.modelUsage, compacted })
  }
  await step('seed', 'Remember the code word KESTREL-4417. Reply with exactly: OK')
  for (let round = 1; round <= 12 && !compacted; round++) {
    await step(`filler ${round}`, `Ignore the following filler text and reply with exactly: OK\n\n${filler(round)}`)
  }
  await step('recall', 'What was the code word I gave you at the start? Reply with only the code word, or UNKNOWN.')
}

// 임시 설정 폴더에 표식 파일을 쓰는 사용자 훅(SessionStart · PreToolUse)과 SessionStart 훅을 가진 로컬 플러그인을 두고,
// settingSources <값> 에서 그 훅이 실행되는지 본다. 세 번째 값 n 을 주면 같은 세션을 resume 으로 n 번 더 이어 간다.
if (mode == 'hooks') {
  const marks = join(resolve(ROOT), 'hook-marks.log')
  const mark = (label) => `echo "${label} $(date +%s)" >> '${marks}'`
  const market = join(resolve(ROOT), 'market')
  const plugin = join(market, 'probe-plugin')
  // 플러그인 설치가 settings.json 에 enabledPlugins · extraKnownMarketplaces 를 적으므로 설치 뒤에 훅만 합친다.
  if (!existsSync(join(HOME, '.claude/plugins/installed_plugins.json'))) {
    mkdirSync(join(market, '.claude-plugin'), { recursive: true })
    mkdirSync(join(plugin, '.claude-plugin'), { recursive: true })
    mkdirSync(join(plugin, 'hooks'), { recursive: true })
    writeFileSync(join(market, '.claude-plugin/marketplace.json'), JSON.stringify({ name: 'probe-market', owner: { name: 'probe' }, plugins: [{ name: 'probe-plugin', source: './probe-plugin' }] }))
    writeFileSync(join(plugin, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'probe-plugin', version: '0.0.1' }))
    writeFileSync(join(plugin, 'hooks/hooks.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: mark('plugin-SessionStart') }] }] } }))
    const exe = process.env.PROBE_CLAUDE_EXE ?? join(MODULES, `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`)
    for (const args of [['plugin', 'marketplace', 'add', market], ['plugin', 'install', 'probe-plugin@probe-market']]) {
      const { stdout, stderr } = await run(exe, args, { env: childEnv(), cwd: WORK })
      say('plugin-setup', `${args.join(' ')}: ${stdout}${stderr}`.trim().slice(0, 300))
    }
  }
  const settingsFile = join(HOME, '.claude/settings.json')
  const settings = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {}
  settings.hooks = {
    SessionStart: [{ hooks: [{ type: 'command', command: mark('user-SessionStart') }] }],
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: mark('user-PreToolUse') }] }],
  }
  writeFileSync(settingsFile, JSON.stringify(settings, null, 2))
  say('settings-keys', Object.keys(settings))
  rmSync(marks, { force: true })
  const readMarks = () => (existsSync(marks) ? readFileSync(marks, 'utf8').trim().split('\n').filter(Boolean).map((line) => line.split(' ')[0]) : [])
  let session = null
  for (let round = 0; round <= Number(arg2 ?? 0); round++) {
    const before = readMarks().length
    const { result, init } = await drive('Run the bash command `true`, then reply with exactly: DONE', {
      tools: ['Bash'], allowedTools: ['Bash'], settingSources: parseSources(arg), env: childEnv(), ...(session ? { resume: session } : {}),
    })
    session = result?.session_id ?? session
    say('hook-marks', { round, initMs: init?.ms, plugins: init?.plugins?.map((item) => item.name), added: readMarks().slice(before) })
  }
}

// 사용자의 HOME 과 설정 폴더(~/.claude)로 settingSources: [] 세션을 띄운다. 그 세션이 도는 동안 claude agents --json --all 을 읽는다.
// init 의 플러그인 · MCP 서버 · 스킬과 훅 이벤트(includeHookEvents)를 낸다. 사용자 파일은 고치지 않는다(세션 기록은 ~/.claude/projects/ 에 남는다).
if (mode == 'usercfg') {
  const { CLAUDE_CONFIG_DIR, ...userConfigEnv } = childEnv({ HOME: homedir() })
  const title = 'k62-sdk-probe'
  let listing = null
  const { init, events, result } = await drive('Run the bash command `sleep 20`, then reply with exactly: DONE', {
    tools: ['Bash'], allowedTools: ['Bash'], title, env: userConfigEnv,
  }, {
    init: async (stream, message) => {
      listing = sleep(8000).then(async () => {
        const { stdout } = await run('claude', ['agents', '--json', '--all'], { maxBuffer: 16 * 1024 * 1024 })
        const agents = JSON.parse(stdout)
        return { total: agents.length, matches: agents.filter((item) => item.sessionId == message.session_id || item.name == title || String(item.cwd).startsWith(WORK)) }
      })
    },
  })
  say('usercfg', {
    plugins: init?.plugins,
    mcpServers: init?.mcp_servers?.map((item) => `${item.name}:${item.status}`),
    skills: init?.skills,
    slashCommands: init?.slash_commands?.length,
    hookEvents: events.filter((event) => event.subtype?.startsWith('hook_')).length,
    result: result?.result,
  })
  say('claude-agents', await listing)
}

// 같은 임시 설정 폴더로 SDK 세션 두 개를 띄운다. B(title <값>, 기본 probe-b)는 streaming input 으로 떠 있고,
// A(title probe-a)가 ListAgents 를 부른 뒤 SendMessage 로 이름 probe-b 에 한 줄을 보낸다. B 에 그 줄이 도착하는지 본다.
if (mode == 'pair') {
  const titleB = arg ?? 'probe-b'
  let release = null
  const closed = new Promise((done) => { release = done })
  const bResults = []
  const input = async function* () {
    yield { type: 'user', message: { role: 'user', content: 'Reply with exactly: READY' }, parent_tool_use_id: null }
    await closed
  }
  const b = drive(input(), { tools: [], title: titleB, env: childEnv() }, { result: (message) => bResults.push(message.result) })
  for (let waited = 0; !bResults.length && waited < 60000; waited += 500) await sleep(500)
  const a = await drive('Call the ListAgents tool once. Then use the SendMessage tool once to send this exact text to the session named "probe-b": "PING-K62 from probe-a". Then reply with the names ListAgents listed and whether the send succeeded.', {
    tools: { type: 'preset', preset: 'claude_code' }, allowedTools: ['ListAgents', 'SendMessage', 'ToolSearch'], title: 'probe-a', env: childEnv(),
  })
  say('a-tool-results', a.toolResults.join(' | ').slice(0, 800))
  // B 가 떠 있는 동안 사용자의 claude agents 목록(사용자 설정 폴더)에 임시 설정 폴더의 B 가 있는지 본다.
  const { stdout } = await run('claude', ['agents', '--json', '--all'], { maxBuffer: 16 * 1024 * 1024 })
  const agents = JSON.parse(stdout)
  say('claude-agents', { total: agents.length, matches: agents.filter((item) => item.name == titleB || String(item.cwd).startsWith(WORK)) })
  for (let waited = 0; bResults.length < 2 && waited < 30000; waited += 500) await sleep(500)
  release()
  await b
  const delivered = sessionFiles(join(HOME, '.claude')).filter((file) => readFileSync(file, 'utf8').includes('PING-K62'))
  say('b-results', bResults)
  say('ping-in-files', delivered.map((file) => file.split('/').pop()))
}

// sessionId(호출자가 정한 UUID)로 새 세션을 만들고, resume + forkSession + sessionId 로 새 id 의 세션이 앞 내용을 이어받는지 본다.
// 세 번째 값: nofork 면 forkSession 없이 resume + sessionId 를 준다. fresh 면 두 번째 query 에 resume 을 주지 않는다.
if (mode == 'sessionid') {
  const first = randomUUID()
  const second = randomUUID()
  const seed = await drive('Remember the code word HERON-2208. Reply with exactly: OK', { tools: [], sessionId: first, env: childEnv() })
  say('sessionid-seed', { asked: first, got: seed.result?.session_id })
  const link = arg == 'fresh' ? {} : arg == 'nofork' ? { resume: first } : { resume: first, forkSession: true }
  const next = await drive('What was the code word I gave you earlier? Reply with only the code word, or UNKNOWN.', { tools: [], sessionId: second, env: childEnv(), ...link })
  const files = sessionFiles(join(HOME, '.claude')).map((file) => file.split('/').pop())
  say('sessionid-next', { asked: second, got: next.result?.session_id, firstFile: files.includes(`${first}.jsonl`), secondFile: files.includes(`${second}.jsonl`) })
}
