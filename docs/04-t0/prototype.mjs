#!/usr/bin/env node
// T0 시제품: pi-tui 1.10.0 의 main screen(inline) 대화 화면. API 를 부르지 않는다.
// 계획 문서 docs/04-improvement-plan.md 7.10절이 재는 법과 결과를 갖는다.
//
// 키: Enter 보냄(작업 중이면 steer 라벨) · Tab 작업 중이면 queue 라벨 · Esc 가짜 스트리밍 중단
//     Ctrl+C 입력 비움, 빈 입력에서 두 번이면 종료 · Ctrl+J 줄바꿈
// 명령: /flood N  메시지 N개를 한꺼번에 더한다(긴 scrollback 측정용)
//       /stream    가짜 스트리밍 한 번
//       /quit      종료
// 환경 변수:
//   T0_LOG=<path>        입력 · 제출 · 키 판정을 JSON 줄로 적는다
//   T0_FLOOD=<N>         시작할 때 메시지 N개를 더한다
//   T0_BREAK_CURSOR=1    렌더 뒤 hardware cursor 를 옮기지 않는다(일부러 깬 판)
//   T0_CHUNK_MS=<ms>     가짜 스트리밍 조각 간격(기본 40)
//   T0_USER_BLOCK=0      사용자 메시지를 배경색 블록 없이 그린다(블록과 비교하는 판)
import fs from 'node:fs';
import {
  Box, Container, Editor, Markdown, ProcessTerminal, TuiMainScreen, isKeyRelease, matchesKey, truncateToWidth,
} from '@earendil-works/pi-tui';

const ESC = '\x1b[';
const c = (code) => (s) => `${ESC}${code}m${s}${ESC}0m`;
const dim = c(2), bold = c(1), cyan = c(36), yellow = c(33), green = c(32), inverse = c(7);

const logPath = process.env.T0_LOG;
const log = (event) => { if (logPath) fs.appendFileSync(logPath, JSON.stringify({ t: Date.now(), ...event }) + '\n'); };

const markdownTheme = {
  heading: bold, link: cyan, linkUrl: dim, code: yellow, codeBlock: (s) => s, codeBlockBorder: dim,
  quote: dim, quoteBorder: dim, hr: dim, listBullet: cyan, bold, italic: c(3), strikethrough: c(9), underline: c(4),
};
// 사용자 메시지 블록: 256색 배경 238(#444444) 위에 글자색 255(#eeeeee). 글자색까지 정해 두므로 터미널 기본
// 글자색(어두운 배경의 흰색 · 밝은 배경의 검은색)과 상관없이 대비가 같다. truecolor 가 아니라 256색을 고른 것은
// truecolor 를 받지 않는 터미널(macOS Terminal.app)에서도 같은 색으로 그려지기 때문이다.
// 블록 안 마크다운의 전체 reset(CSI 0 m)이 배경을 끊으므로, reset 뒤마다 배경 · 글자색을 다시 건다.
const USER_BLOCK_STYLE = `${ESC}48;5;238m${ESC}38;5;255m`;
const userBlockBg = (s) => `${USER_BLOCK_STYLE}${s.replaceAll(`${ESC}0m`, `${ESC}0m${USER_BLOCK_STYLE}`)}${ESC}0m`;
const userBlockEnabled = process.env.T0_USER_BLOCK !== '0';
const editorTheme = {
  borderColor: dim,
  selectList: { selectedPrefix: cyan, selectedText: inverse, description: dim, scrollInfo: dim, noMatch: dim },
};

// 한국어 · 영어 · 이모지 · 결합 문자 · 코드 펜스 · 표가 섞인 응답. 조각으로 잘라 흘린다.
const REPLY = [
  '## 변경 요약\n\n',
  '`src/session-host.mjs` 의 입력 전달을 세 가지로 나눴습니다. ',
  'The steer path forwards the text to the running turn; ',
  '대기열(queue)은 턴이 끝난 뒤 보냅니다. 이모지 🚀✅ 와 결합 문자 é · 한글 자모 각 도 섞었습니다. ',
  '아주 긴 한국어 문장은 터미널 폭에서 접혀야 하고 줄 끝을 넘지 않아야 합니다: 가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하.\n\n',
  '```js\nconst delivery = { steer: \'next\', queue: \'later\' };\n',
  'for (const [k, v] of Object.entries(delivery)) console.log(k, v); // 한글 주석\n```\n\n',
  '| 전달 | priority | 설명 |\n|---|---|---|\n',
  '| steer | `next` | 진행 중 턴의 다음 모델 호출 |\n',
  '| queue | `later` | 턴이 끝난 뒤 |\n',
  '| replace | - | 중단 후 교체 🔁 |\n\n',
  'Done. 끝났습니다.\n',
];

const terminal = new ProcessTerminal();
const tui = new TuiMainScreen(terminal);
const history = new Container();
const editor = new Editor(tui, editorTheme);
// 상태 줄: 폭에 맞춰 자른 한 줄.
const status = {
  text: '',
  setText(text) { this.text = text; },
  render(width) { return [truncateToWidth(this.text, width)]; },
  invalidate() {},
};
tui.addChild(history);
tui.addChild(editor);
tui.addChild(status);
tui.setFocus(editor);

if (process.env.T0_BREAK_CURSOR === '1') {
  // 일부러 깬 판: 커서를 caret 자리로 옮기지 않고 숨기기만 한다.
  tui.positionHardwareCursor = function () { this.terminal.hideCursor(); };
}

const state = { working: false, stream: null, timer: null, queued: [], messages: 0, ctrlC: 0 };

function updateStatus() {
  const s = state.working ? yellow('작업 중') : green('idle');
  status.setText(dim(`fake-model · ${s} · queue ${state.queued.length} · 메시지 ${state.messages} · Enter=보냄/steer Tab=queue Esc=중단 Ctrl+C=비움`));
}

function addMessage(text) {
  history.addChild(new Markdown(text, 1, 0, markdownTheme));
  state.messages += 1;
}

// 사용자가 보낸 메시지(보냄 · steer · queue). 블록 폭은 터미널 폭이고, 마크다운은 블록 안 폭에서 접힌다.
function addUserMessage(text) {
  if (!userBlockEnabled) return addMessage(text);
  const box = new Box(1, 1, userBlockBg);
  box.addChild(new Markdown(text, 0, 0, markdownTheme));
  history.addChild(box);
  state.messages += 1;
}

function startStream() {
  if (state.working) return;
  state.working = true;
  const md = new Markdown('', 1, 0, markdownTheme);
  history.addChild(md);
  state.messages += 1;
  let i = 0, text = '';
  state.stream = md;
  const tick = () => {
    if (i >= REPLY.length) return finishStream('end');
    text += REPLY[i++];
    md.setText(text);
    tui.requestRender();
  };
  state.timer = setInterval(tick, Number(process.env.T0_CHUNK_MS) || 40);
  updateStatus();
  tui.requestRender();
}

function finishStream(reason) {
  clearInterval(state.timer);
  state.timer = null;
  state.working = false;
  state.stream = null;
  log({ type: 'turn.end', reason });
  if (reason === 'interrupt') addMessage(dim('_(중단됨)_'));
  const next = state.queued.shift();
  if (next !== undefined) { addUserMessage(`**queue → 보냄** ${next}`); startStream(); }
  updateStatus();
  tui.requestRender();
}

function flood(n) {
  for (let k = 0; k < n; k++) addMessage(`메시지 ${k + 1}: 한국어 English 🚀 \`code\` 가나다라마바사 ${'·'.repeat(k % 20)}`);
  log({ type: 'flood', n, messages: state.messages });
  updateStatus();
  tui.requestRender();
}

function quit() {
  log({ type: 'quit' });
  tui.stop();
  process.exit(0);
}

editor.onSubmit = (text) => {
  log({ type: 'submit', text, working: state.working });
  const t = text.trim();
  if (t === '/quit') return quit();
  if (t.startsWith('/flood')) return flood(Number(t.split(/\s+/)[1]) || 2000);
  if (t === '/stream') return startStream();
  if (!t) return;
  editor.addToHistory(text);
  if (state.working) { addUserMessage(`**[steer]** ${text}`); updateStatus(); tui.requestRender(); return; }
  addUserMessage(`**나:** ${text}`);
  startStream();
};

tui.addInputListener((data) => {
  log({ type: 'input', data });
  // Kitty flag 2 는 key release 도 보낸다. 컴포넌트는 TUI 가 거르지만 input listener 는 받으므로 여기서 거른다.
  if (isKeyRelease(data)) return undefined;
  if (matchesKey(data, 'ctrl+c')) {
    log({ type: 'key', key: 'ctrl+c', data });
    if (editor.getText().length > 0) { editor.setText(''); state.ctrlC = 0; tui.requestRender(); return { consume: true }; }
    state.ctrlC += 1;
    if (state.ctrlC >= 2) quit();
    status.setText(dim('빈 입력에서 Ctrl+C 를 한 번 더 누르면 종료'));
    tui.requestRender();
    return { consume: true };
  }
  state.ctrlC = 0;
  if (matchesKey(data, 'tab') && state.working && editor.getText().trim()) {
    const text = editor.getText();
    state.queued.push(text);
    log({ type: 'queue', text });
    addUserMessage(`**[queue]** ${text}`);
    editor.setText('');
    updateStatus();
    tui.requestRender();
    return { consume: true };
  }
  if (matchesKey(data, 'escape') && state.working) { finishStream('interrupt'); return { consume: true }; }
  return undefined;
});

updateStatus();
addMessage(`${bold('claude-peer T0 시제품')} ${dim('(pi-tui 1.10.0 · main screen · API 호출 없음)')}`);
if (process.env.T0_FLOOD) flood(Number(process.env.T0_FLOOD));
tui.start();
// stdin 의 원본 chunk 를 적는다(입력 chunk 측정용). pi-tui 의 처리 뒤 이벤트는 type 'input'.
if (logPath) process.stdin.on('data', (data) => log({ type: 'stdin', data: String(data) }));
log({ type: 'start', columns: terminal.columns, rows: terminal.rows });
