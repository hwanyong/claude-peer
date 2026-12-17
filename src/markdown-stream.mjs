// The part of a streaming answer the new TUI draws (docs/04-improvement-plan.md 7.3): whole lines
// only, and a code fence or a table only once it is closed (Codex code_fence.rs, table_holdback.rs).
// Drawing a half line, an open fence or half a table would redraw lines that are already on screen
// when the rest arrives: an open fence turns every later line into code, and a table's column widths
// change with each row.

// A fence opens with 3 or more backticks or tildes, indented at most 3 spaces (CommonMark 4.5). The info
// string after backticks has no backtick, so a line that starts with an inline code span (```a``` b) is
// not a fence.
const FENCE_OPEN = /^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/;

function closesFence(line, marker) {
  const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
  return Boolean(m) && m[1][0] == marker[0] && m[1].length >= marker.length;
}

// A row of a table, or a line that may start one: a table is closed by the first line without a pipe.
function mayBeTableRow(line) {
  return line.includes('|');
}

// The prefix of text to draw while the answer is still streaming.
export function settledMarkdown(text) {
  const end = text.lastIndexOf('\n');
  if (end < 0) return '';
  const lines = text.slice(0, end).split('\n');
  let openFence = -1;
  let marker = null;
  lines.forEach((line, i) => {
    if (openFence >= 0) {
      if (closesFence(line, marker)) openFence = -1;
      return;
    }
    const m = FENCE_OPEN.exec(line);
    if (m) {
      openFence = i;
      marker = m[1] ?? m[2];
    }
  });
  let cut = openFence >= 0 ? openFence : lines.length;
  while (cut > 0 && openFence < 0 && mayBeTableRow(lines[cut - 1])) cut -= 1;
  return cut > 0 ? `${lines.slice(0, cut).join('\n')}\n` : '';
}
