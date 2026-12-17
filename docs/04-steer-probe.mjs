// SDK 입력 priority 의 반영 시점 실측 스크립트(docs/04-improvement-plan.md 5절). 사용: node docs/04-steer-probe.mjs <SDK 폴더> <none|now|next|later>
// <SDK 폴더> 는 node_modules/@anthropic-ai/claude-agent-sdk 가 있는 폴더다. 이 저장소에는 SDK 를 설치하지 않는다.
// 첫 Read 도구 호출을 받은 순간 「최종 답 끝에 STEERED 를 붙여라」를 그 priority 로 넣고, result 마다 STEERED 가 있는지 본다.
// 마지막 줄 verdict: steer(진행 중 턴에 반영) · queue(턴이 끝난 뒤 실행) · replace(턴을 끊고 새로 시작) · unknown.
// 자식 Claude Code 는 임시 HOME · CLAUDE_CONFIG_DIR 로 띄운다. API 키는 src/config.mjs 의 loadConfig 로 읽어 자식 환경에만 넣고 출력하지 않는다.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConfig } from '../src/config.mjs'

const [sdkDir, priority] = process.argv.slice(2)
const PRIORITIES = ['none', 'now', 'next', 'later']
if (!sdkDir || !PRIORITIES.includes(priority)) {
  console.error(`사용: node docs/04-steer-probe.mjs <SDK 폴더> <${PRIORITIES.join('|')}>`)
  process.exit(2)
}
const { query } = await import(path.join(path.resolve(sdkDir), 'node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs'))
const { apiKey } = loadConfig({})
if (!apiKey) {
  console.error('API 키가 없다(CLAUDE_PEER_API_KEY 또는 ~/.config/claude-peer/.env)')
  process.exit(2)
}

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-steer-'))
const ws = path.join(base, 'ws')
const home = path.join(base, 'home')
fs.mkdirSync(ws)
fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
for (const [file, word] of [['a.txt', 'apple'], ['b.txt', 'banana'], ['c.txt', 'cherry'], ['d.txt', 'date']]) fs.writeFileSync(path.join(ws, file), `${word}\n`)

// prompt 로 넘기는 입력 스트림. push 한 메시지를 차례대로 내고, 'END' 를 받으면 끝난다.
const queue = []
let wake = null
const push = (message) => {
  queue.push(message)
  wake?.()
  wake = null
}
const input = async function* () {
  while (true) {
    while (queue.length) {
      const message = queue.shift()
      if (message == 'END') return
      yield message
    }
    await new Promise((resolve) => { wake = resolve })
  }
}
const userMessage = (text, p) => ({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, ...(p == 'none' ? {} : { priority: p }) })

const startedAt = Date.now()
const log = (line) => console.log(`${String(Date.now() - startedAt).padStart(6)}ms ${line}`)
push(userMessage('Use the Read tool to read a.txt, then b.txt, then c.txt, then d.txt. Make exactly one tool call per message, never in parallel. After all four, answer with the four words in order on one line.', 'none'))

const q = query({
  prompt: input(),
  options: {
    cwd: ws,
    model: 'haiku',
    tools: ['Read'],
    allowedTools: ['Read'],
    settingSources: [],
    persistSession: false,
    maxTurns: 20,
    maxBudgetUsd: 0.1,
    env: { PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), ANTHROPIC_API_KEY: apiKey },
  },
})

let pushed = false
const results = []
let idleTimer = null
const hardStop = setTimeout(() => {
  log('150초가 지나 입력을 닫는다')
  push('END')
}, 150_000)
for await (const m of q) {
  if (m.type == 'assistant') {
    const parts = m.message.content.map((b) => b.type == 'tool_use' ? `tool_use(${b.name} ${path.basename(String(b.input?.file_path ?? ''))})` : b.type == 'text' ? `text(${b.text.slice(0, 60).replace(/\n/g, ' ')})` : b.type)
    log(`assistant ${parts.join(' ')}`)
    if (pushed || !m.message.content.some((b) => b.type == 'tool_use')) continue
    pushed = true
    push(userMessage('Additional instruction: end your final answer with the word STEERED.', priority))
    log(`>> priority=${priority} 로 두 번째 메시지를 넣었다`)
    continue
  }
  if (m.type != 'result') continue
  const text = String(m.result ?? '')
  results.push({ text, steered: text.includes('STEERED') })
  log(`result #${results.length} subtype=${m.subtype} turns=${m.num_turns} cost=${m.total_cost_usd} steered=${text.includes('STEERED')} text=${text.slice(0, 80).replace(/\n/g, ' ')}`)
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    log('result 뒤 25초 동안 메시지가 없어 입력을 닫는다')
    push('END')
  }, 25_000)
}
clearTimeout(hardStop)
clearTimeout(idleTimer)
fs.rmSync(base, { recursive: true })

const [first, second] = results
const verdict = results.length == 1 && first.steered ? 'steer'
  : results.length == 2 && !first.steered && first.text.trim() != '' && second.steered ? 'queue'
  : results.length == 2 && first.text.trim() == '' && second.steered ? 'replace'
  : 'unknown'
console.log(`verdict: ${verdict}`)
