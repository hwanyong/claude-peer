// Text as the new TUI shows it (docs/04-improvement-plan.md 7.3). pi-tui measures a run of conjoining
// Hangul jamo (U+1100 U+1161 U+11A8) as one grapheme of 2 columns, but a terminal that draws each code
// point in its own East Asian Width cells takes 4, so the line runs past the edge (7.10, "다른 점" 4).
// macOS keeps file names in NFD, so a Korean path in a tool output comes as such jamo. displayText
// composes them (NFC); jamo NFC cannot compose (Old Hangul, a lone vowel or final) become the
// compatibility jamo of the same letter (U+3131 ~ U+318E, 2 columns), or U+XXXX when there is none.
// Only what is drawn changes: the text sent to the engine or copied stays as it was.

const CONJOINING_JAMO = /[\u1100-\u11FF\uA960-\uA97F\uD7B0-\uD7FF]/gu;

// The finals U+11A8 ~ U+11C2 in order, as compatibility jamo. NFKC maps a compatibility consonant to
// the initial (U+1100 ~), not to the final, so the finals are listed here.
const MODERN_FINALS = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';

// The Hangul filler U+3164 (NFKC: the vowel filler U+1160) is left out: pi-tui measures it as 0 columns
// and a Unicode 11 terminal draws it in 2, so U+1160 is shown as U+1160.
const HANGUL_FILLER = 0x3164;

// conjoining jamo -> compatibility jamo. NFKC of each compatibility jamo (U+3131 ~ U+318E) gives the
// initials, the vowels and the Old Hangul letters that have one.
const COMPATIBILITY_JAMO = (() => {
  const map = new Map();
  for (let cp = 0x3131; cp <= 0x318e; cp += 1) {
    if (cp == HANGUL_FILLER) continue;
    const compat = String.fromCodePoint(cp);
    const conjoining = compat.normalize('NFKC');
    if (conjoining.length == 1 && /[\u1100-\u11FF\uA960-\uA97F\uD7B0-\uD7FF]/u.test(conjoining) && !map.has(conjoining)) {
      map.set(conjoining, compat);
    }
  }
  [...MODERN_FINALS].forEach((compat, i) => map.set(String.fromCodePoint(0x11a8 + i), compat));
  return map;
})();

function codePointLabel(ch) {
  return `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
}

// Control characters other than newline and tab. A model's answer, a tool's output or a peer's message
// could carry ESC sequences that move the cursor or recolor lines, and so draw over the permission prompt
// or the status line; they are shown as U+XXXX instead. Line separators end a line in some terminals.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/gu;

// Bidirectional formatting characters: ALM, LRM, RLM, the embeddings and overrides LRE ~ RLO and the
// isolates LRI ~ PDI. One in a command or a path reorders the letters drawn after it, so what is shown
// is not what runs (Trojan Source, CVE-2021-42574). They are shown as U+XXXX everywhere.
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

// Characters drawn as nothing: zero width space, ZWNJ, ZWJ, word joiner, the invisible operators and
// the BOM. Shown as U+XXXX only where what Claude asks to run is shown (the permission prompt): in the
// conversation ZWJ joins an emoji sequence (👨‍👩‍👧) and ZWNJ is part of some scripts' spelling.
const INVISIBLE = /[\u200b-\u200d\u2060-\u2064\ufeff]/gu;

// Text from outside (events, tool input and output, settings) as it is drawn. The new TUI's own styles
// are added after it: a styled string must not go through it, as its ESC would be shown as U+001B.
//   strict   also show the invisible characters as U+XXXX: the permission prompt, where the user
//            judges what will run
export function displayText(text, { strict = false } = {}) {
  const shown = String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(CONTROL, codePointLabel)
    .replace(BIDI, codePointLabel);
  return (strict ? shown.replace(INVISIBLE, codePointLabel) : shown)
    .normalize('NFC')
    .replace(CONJOINING_JAMO, (ch) => COMPATIBILITY_JAMO.get(ch) ?? codePointLabel(ch));
}

// Whether text holds a control or bidirectional formatting character (CONTROL, BIDI): such a name (a
// file named with ESC) is not offered to the editor, which draws its text as it is.
export function hasControlText(text) {
  return new RegExp(`${CONTROL.source}|${BIDI.source}`, 'u').test(String(text ?? ''));
}

// Text the user typed or pasted, as the editor draws it: composed (NFC) so a terminal that draws each
// conjoining jamo in its own cells takes the columns pi-tui measured. The editor keeps the text as it
// came, and that is what is sent: on macOS a file name copied from Finder is NFD, and on an SMB share
// the NFC spelling of an existing Korean file name does not open it (measured 2026-12-09, 0 of 15).
// Only composition: a line of the editor is already styled, and jamo that do not compose keep the
// width pi-tui measured.
export function composedText(text) {
  return String(text ?? '').normalize('NFC');
}
