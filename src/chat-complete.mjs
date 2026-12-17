// The new TUI's autocomplete (docs/04-improvement-plan.md 7.4, card k82): `/` names a slash command at
// the start of the first line, `@` a file or folder in the session's working folder. It is pi-tui's
// AutocompleteProvider (the Editor shows the list; Tab or Enter takes the chosen one). pi-tui's own
// CombinedAutocompleteProvider is not used: it lists `@` files with the fd executable, and it takes
// ~/, / and ../, so it lists files outside the working folder.
import fs from 'node:fs';
import path from 'node:path';
import { displayText, hasControlText } from './display-text.mjs';

// Folders the `@` search does not go into.
const SKIPPED_DIRS = new Set(['.git', 'node_modules']);
// How deep and how wide one `@` search reads: the working folder can be on a network share (SMB),
// where every folder read is a request.
const SEARCH_MAX_DEPTH = 4;
const SEARCH_MAX_ENTRIES = 3000;
const SUGGESTIONS_MAX = 20;

// `@` and what follows it up to the cursor, when it starts a word: '@' then the query. A query that
// starts with a quote runs to the cursor, spaces and all: a folder with a space is put in the editor as
// @"my dir/ (completionValue), and what is typed after it goes on searching in that folder.
const AT_TOKEN = /(?:^|\s)@("[^"]*|\S*)$/u;

// Names compared as the user sees them: a typed query is NFC, a file name on macOS is NFD.
const comparable = (text) => text.normalize('NFC').toLowerCase();

// Whether target (a real path) is the folder root or inside it. A name that only starts with two dots
// (..notes) is inside.
function inside(root, target) {
  const rel = path.relative(root, target);
  return rel == '' || (rel != '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

// Whether file (a real path) is a folder; null when it is gone (removed after its folder was read).
function isFolder(file) {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return null;
  }
}

function realPath(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
}

// The entries of dir (a folder inside root) as dirents gives them, with what each is: a symbolic link
// whose target is outside root is left out, as is one that leads nowhere. A name with a control or
// bidirectional formatting character is left out too: the editor draws what it is given, so its ESC
// would reach the terminal.
function entriesOf(root, dir, dirents) {
  const out = [];
  for (const entry of dirents) {
    if (hasControlText(entry.name)) continue;
    if (!entry.isSymbolicLink()) {
      out.push({ name: entry.name, isDirectory: entry.isDirectory(), followed: entry.isDirectory() });
      continue;
    }
    const target = realPath(path.join(dir, entry.name));
    if (!target || !inside(root, target)) continue;
    const isDirectory = isFolder(target);
    if (isDirectory === null) continue;
    // a linked folder is listed but not searched: it can lead back to a folder already read
    out.push({ name: entry.name, isDirectory, followed: false });
  }
  return out;
}

// The value put in the editor for a path: @path, quoted when it has a space. A folder's quote is left
// open (@"my dir/), so the search goes on in it as its names are typed (AT_TOKEN).
function completionValue(rel, isDirectory) {
  if (!/\s/u.test(rel)) return isDirectory ? `@${rel}/` : `@${rel}`;
  return isDirectory ? `@"${rel}/` : `@"${rel}"`;
}

// The files and folders for the query after `@`, as a generator: it yields each folder it reads and is
// given that folder's dirents back (searchFiles reads them as it goes, searchFilesNow at once). With a
// folder part (src/ch) the entries of that folder whose names start with the rest; without one, a
// search of the working folder for names that hold the query, those that start with it first. A query
// that names a place outside the working folder (/, ~, ..) gets nothing.
function* fileSearch(root, query) {
  const raw = query.startsWith('"') ? query.slice(1) : query;
  if (raw.startsWith('/') || raw.startsWith('~')) return [];
  const slash = raw.lastIndexOf('/');
  if (slash >= 0) {
    const folder = raw.slice(0, slash + 1);
    const dir = realPath(path.resolve(root, folder));
    if (!dir || !inside(root, dir)) return [];
    const want = comparable(raw.slice(slash + 1));
    return entriesOf(root, dir, yield dir)
      .filter((e) => comparable(e.name).startsWith(want))
      .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name))
      .slice(0, SUGGESTIONS_MAX)
      .map((e) => ({ value: completionValue(`${folder}${e.name}`, e.isDirectory), label: displayText(e.name) + (e.isDirectory ? '/' : '') }));
  }
  const want = comparable(raw);
  const found = [];
  let read = 0;
  const queue = [{ dir: root, rel: '', depth: 1 }];
  while (queue.length && read < SEARCH_MAX_ENTRIES) {
    const { dir, rel, depth } = queue.shift();
    for (const entry of entriesOf(root, dir, yield dir)) {
      // one folder can hold more than SEARCH_MAX_ENTRIES
      if (read >= SEARCH_MAX_ENTRIES) break;
      read += 1;
      if (SKIPPED_DIRS.has(entry.name)) continue;
      const file = rel ? `${rel}/${entry.name}` : entry.name;
      const name = comparable(entry.name);
      const score = !want ? 1 : name.startsWith(want) ? 3 : name.includes(want) ? 2 : 0;
      if (score) found.push({ file, score, depth, isDirectory: entry.isDirectory });
      if (entry.followed && depth < SEARCH_MAX_DEPTH) queue.push({ dir: path.join(dir, entry.name), rel: file, depth: depth + 1 });
    }
    // without a query only the working folder's own entries are listed
    if (!want) break;
  }
  return found
    .sort((a, b) => b.score - a.score || a.depth - b.depth || a.file.length - b.file.length || a.file.localeCompare(b.file))
    .slice(0, SUGGESTIONS_MAX)
    .map((f) => ({ value: completionValue(f.file, f.isDirectory), label: displayText(path.basename(f.file)) + (f.isDirectory ? '/' : ''), description: displayText(f.file) }));
}

async function searchFiles(root, query, signal) {
  const search = fileSearch(root, query);
  let step = search.next();
  while (!step.done) {
    if (signal?.aborted) return [];
    const dirents = await fs.promises.readdir(step.value, { withFileTypes: true }).catch(() => []);
    step = search.next(dirents);
  }
  return step.value;
}

function searchFilesNow(root, query) {
  const search = fileSearch(root, query);
  let step = search.next();
  while (!step.done) {
    let dirents = [];
    try {
      dirents = fs.readdirSync(step.value, { withFileTypes: true });
    } catch {
      // unreadable: no entries
    }
    step = search.next(dirents);
  }
  return step.value;
}

export class ChatCompletions {
  //   cwd        the session's working folder: `@` lists only what is in it
  //   commands   [{ name, description, argumentHint, args(prefix) }]: args gives the items of the
  //              command's argument (a value and a label each), or null
  constructor({ cwd, commands = [] }) {
    this.root = realPath(cwd) ?? path.resolve(cwd);
    this.commands = commands;
    this.triggerCharacters = ['@'];
  }

  // What the text before the cursor completes: { at: query } for `@`, { items, prefix } for a command
  // name, { spec, argument } for a command's argument, or null.
  _context(lines, cursorLine, cursorCol) {
    const before = (lines[cursorLine] || '').slice(0, cursorCol);
    const at = AT_TOKEN.exec(before);
    if (at) return { at: at[1] };
    const command = before.trimStart();
    if (cursorLine != 0 || !command.startsWith('/')) return null;
    const space = command.indexOf(' ');
    if (space < 0) {
      const name = command.slice(1);
      const items = this.commands
        .filter((c) => c.name.startsWith(name))
        .map((c) => ({ value: c.name, label: `/${c.name}`, description: c.argumentHint ? `${c.argumentHint}  ${c.description}` : c.description }));
      return { items, prefix: command };
    }
    const spec = this.commands.find((c) => c.name == command.slice(1, space));
    return spec ? { spec, argument: command.slice(space + 1) } : null;
  }

  async getSuggestions(lines, cursorLine, cursorCol, { signal } = {}) {
    const context = this._context(lines, cursorLine, cursorCol);
    if (!context) return null;
    if (context.at !== undefined) {
      const items = await searchFiles(this.root, context.at, signal);
      return items.length ? { items, prefix: `@${context.at}` } : null;
    }
    if (context.items) return context.items.length ? context : null;
    const items = (await context.spec.args?.(context.argument)) ?? [];
    return items.length ? { items, prefix: context.argument } : null;
  }

  // The prefix a list for context replaces: the one getSuggestions gives with it.
  _prefix(context) {
    if (context.at !== undefined) return `@${context.at}`;
    return context.items ? context.prefix : context.argument;
  }

  // Whether the text before the cursor is one this provider completes (an `@` word, a command name, a
  // command's argument): Tab there is for the list, which may not have come yet (src/chat-tui.mjs).
  completing(lines, cursorLine, cursorCol) {
    const context = this._context(lines, cursorLine, cursorCol);
    return Boolean(context && (context.at !== undefined || context.items?.length || context.spec));
  }

  // The editor asks for the list again as the text changes, but the answer comes after the keys of the
  // same input chunk: a word and Enter in one chunk (an IME commits the last syllable with the Enter,
  // 7.4) find the list made for the text before them. So the chosen item is taken only when the prefix
  // of the text as it is now is the list's prefix: the list was made for this text. Otherwise the first
  // item for the text as it is now is taken, found at once, or the text stays as it is. A command's
  // argument list that asks the session (/model) is not found at once.
  applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
    const context = this._context(lines, cursorLine, cursorCol);
    if (context && this._prefix(context) == prefix) return this._apply(lines, cursorLine, cursorCol, item, prefix);
    const fresh = context ? this._itemsNow(context) : [];
    return fresh.length ? this._apply(lines, cursorLine, cursorCol, fresh[0], this._prefix(context)) : { lines, cursorLine, cursorCol };
  }

  // The items for context found without waiting: [] when they need a wait.
  _itemsNow(context) {
    if (context.at !== undefined) return searchFilesNow(this.root, context.at);
    if (context.items) return context.items;
    const items = context.spec.args?.(context.argument);
    return Array.isArray(items) ? items : [];
  }

  _apply(lines, cursorLine, cursorCol, item, prefix) {
    const line = lines[cursorLine] || '';
    const start = cursorCol - prefix.length;
    const command = prefix.startsWith('/') && line.slice(0, start).trim() == '';
    const inserted = command ? `/${item.value} ` : item.value.endsWith('/') ? item.value : `${item.value} `;
    const next = [...lines];
    next[cursorLine] = `${line.slice(0, start)}${inserted}${line.slice(cursorCol)}`;
    return { lines: next, cursorLine, cursorCol: start + inserted.length };
  }

  // Tab with no list opens one only for a `/` or `@` word (getSuggestions), not for any word as a path.
  shouldTriggerFileCompletion(lines, cursorLine, cursorCol) {
    return AT_TOKEN.test((lines[cursorLine] || '').slice(0, cursorCol));
  }
}
