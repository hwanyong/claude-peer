// 프로젝트 AGENTS.md 가 엔진 요청에 몇 번 · 누구에 의해 들어가는지 재는 스크립트(docs/03-agent-sdk-migration.md 2.11).
// 사용: node docs/05-agents-md-probe.mjs <SDK 폴더> [agents-only|import]
// <SDK 폴더> 는 node_modules/@anthropic-ai/claude-agent-sdk 가 있는 폴더다. 그 SDK 의 플랫폼 패키지에 든 Claude Code 실행 파일을
// claude-peer 의 EngineTaskRunner(이 저장소의 src, 이 저장소에 설치한 SDK)에 pathToClaudeCodeExecutable 로 넘겨 task 하나를 돌린다.
// 입력: agents-only(기본) 는 CLAUDE.md 없이 AGENTS.md 만 둔 저장소, import 는 CLAUDE.md 가 @AGENTS.md 를 import 하는 저장소.
// 두 경우 모두 임시 HOME 에 사용자 ~/.claude/CLAUDE.md 를 두고 저장소를 신뢰한 폴더로 적는다(claude-peer 를 쓰는 사람의 조건).
// 대조로 같은 저장소를 Claude Code 만으로(CLAUDE_CONFIG_DIR=~/.claude, settingSources user · project) 띄워 mod 가 넣는지도 잰다.
// 모델 요청은 127.0.0.1 의 모의 Messages API 로 가고 키는 지어낸 문자열이라 API 비용은 0 이다. 기능 플래그(tengu_agents_md_mod)는
// Claude Code 가 평소대로 받아 온 값을 쓴다.
// 마지막 줄 verdict: once-by-claude-peer · once-by-claude-code · twice · missing(표식 0번) · error.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const [sdkDir, input = 'agents-only'] = process.argv.slice(2)
const INPUTS = ['agents-only', 'import']
if (!sdkDir || !INPUTS.includes(input)) {
  console.error(`사용: node docs/05-agents-md-probe.mjs <SDK 폴더> [${INPUTS.join('|')}]`)
  process.exit(2)
}
const sdkPackage = path.join(path.resolve(sdkDir), 'node_modules/@anthropic-ai/claude-agent-sdk')
const requireFromSdk = createRequire(path.join(sdkPackage, 'package.json'))
const sdkVersion = JSON.parse(fs.readFileSync(path.join(sdkPackage, 'package.json'), 'utf8')).version
const executable = requireFromSdk.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude${process.platform == 'win32' ? '.exe' : ''}`)
const { query } = await import(path.join(sdkPackage, 'sdk.mjs'))

const AGENTS_MARK = 'AGENTSMD-7301'
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-agents-md-')))
const home = path.join(base, 'home')
const repo = path.join(home, 'work', 'repo')
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
fs.mkdirSync(repo, { recursive: true })
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
execFileSync('git', ['-C', repo, 'init', '-q'], { env: gitEnv })
write(path.join(home, '.claude', 'CLAUDE.md'), 'USERMD-7302\n')
write(path.join(repo, 'AGENTS.md'), `${AGENTS_MARK}\n`)
if (input == 'import') write(path.join(repo, 'CLAUDE.md'), 'PROJECTMD-7303\n@AGENTS.md\n')
write(path.join(home, '.claude.json'), JSON.stringify({ projects: { [repo]: { hasTrustDialogAccepted: true } } }))

// 모의 Messages API: 어떤 요청에도 text OK 를 SSE 로 답하고 본문을 모은다.
const bodies = []
const server = http.createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    if (!req.url.startsWith('/v1/messages') || req.method != 'POST') {
      res.writeHead(404, { 'content-type': 'application/json' })
      return res.end('{}')
    }
    const body = JSON.parse(raw || '{}')
    bodies.push(body)
    const events = [
      { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    res.end()
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const baseUrl = `http://127.0.0.1:${server.address().port}`

// 도구가 있는 마지막 요청(세션 제목 요청은 도구가 없다)에서 표식 수와 넣은 쪽을 센다.
const count = (text, needle) => text.split(needle).length - 1
const lastTaskBody = (from) => JSON.stringify(bodies.slice(from).filter((b) => b.tools?.length).at(-1) ?? {})
const tally = (text) => ({
  marks: count(text, AGENTS_MARK),
  byClaudePeer: count(text, 'AGENTS.md, added by claude-peer'),
  byClaudeCode: count(text, 'AGENTS.md (project instructions, checked into the codebase)'),
})

// 자식 환경의 HOME 은 process.env 에서 온다(src/engine.mjs buildEngineEnv).
Object.assign(process.env, { HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' })
console.log(`SDK ${sdkVersion}, Claude Code ${execFileSync(executable, ['--version'], { encoding: 'utf8' }).trim()}, input ${input}`)

// 1. Claude Code 만: 보통 세션(설정 폴더 ~/.claude)에서 mod 가 AGENTS.md 를 넣는가. 사용자 CLAUDE.md 는 그 설정 폴더의 것이라 판정에 들지 않는다.
let from = bodies.length
let memoryFiles = null
const q = query({
  prompt: 'SAY hi',
  options: {
    cwd: repo,
    pathToClaudeCodeExecutable: executable,
    env: { PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), ANTHROPIC_API_KEY: 'sk-probe-key', ANTHROPIC_BASE_URL: baseUrl, CLAUDE_CODE_MAX_RETRIES: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    tools: ['Read'],
    settingSources: ['user', 'project'],
    persistSession: false,
    maxTurns: 1,
    hooks: { UserPromptSubmit: [{ hooks: [async () => { memoryFiles = (await q.getContextUsage({ detail: 'summary' })).memoryFiles.map((m) => path.relative(home, m.path)); return {} }] }] },
  },
})
for await (const m of q) void m
const plain = tally(lastTaskBody(from))
console.log(`claude-code-only: marks=${plain.marks} memoryFiles=${JSON.stringify(memoryFiles)}`)

// 2. claude-peer: card · ask --context 와 같은 EngineTaskRunner task. 먼저 doctor 의 판정(inspectAgentsMd)을 낸다.
const { EngineTaskRunner } = await import('../src/engine-runner.mjs')
const engine = new EngineTaskRunner({ apiKey: 'sk-probe-key', baseUrl, model: 'haiku', cwd: repo, homeDir: home, context: true, maxRetries: 0, claudeExecutable: executable, logger: null })
const inspected = await engine.inspectAgentsMd()
console.log(`claude-peer judgement: ${inspected.files.map((f) => `${path.relative(home, f.path)} by ${f.by}`).join(', ') || `none (claudeMd ${inspected.claudeMd})`}`)
from = bodies.length
const res = await engine.runTask('SAY hi', { threadId: 'probe' })
const peer = tally(lastTaskBody(from))
console.log(`claude-peer task: isError=${res.isError} marks=${peer.marks} byClaudePeer=${peer.byClaudePeer} byClaudeCode=${peer.byClaudeCode}`)
server.close()
fs.rmSync(base, { recursive: true, force: true })

let verdict = 'error'
if (!res.isError) {
  if (peer.marks == 0) verdict = 'missing'
  else if (peer.marks > 1) verdict = 'twice'
  else verdict = peer.byClaudePeer ? 'once-by-claude-peer' : 'once-by-claude-code'
}
console.log(`verdict: ${verdict}`)
