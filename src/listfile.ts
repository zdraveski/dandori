// List files, pure side: many to-dos as one checklist file, read into items and patched line by line.
import { isDate } from './due'
import { cleanTag, normalizeLink, parseQuickAdd, REF_PATTERN, STATUSES, type Priority, type Status } from './model'
import { LEGACY_LIST_KEY } from './legacy'
import { dateMs, serializeTodo } from './todofile'

/** The front-matter line that makes a file a list; the old key still does. */
const LIST_LINE = new RegExp(`^(dandori|${LEGACY_LIST_KEY})\\s*:\\s*list$`, 'i')
export const LIST_MARKER = 'dandori: list'

/** Whether the file's leading front matter holds the `dandori: list` line (or its old key). */
export function isListFile(text: string): boolean {
  const lines = text.split('\n')
  if (lines[0]?.trim() !== '---') return false
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim()
    if (l === '---') return false
    if (LIST_LINE.test(l)) return true
  }
  return false
}

/**
 * One to-do of a list. `extra`: `key: value` lines, like `FileTodo.extra`; `parent`: the parent's address.
 * `done`/`created`: the `done:`/`created:` dates (YYYY-MM-DD); `created` undefined in a `set` keeps the line's own.
 */
export type ListTodo = {
  ref: string
  title: string
  status: Status
  priority: Priority | null
  tags: string[]
  links: string[]
  extra: string
  description: string
  notes: string
  parent: string | null
  done: string | null
  created?: string | null
}

/** A line Dandori cannot read (`error`) or may read not as meant (`warning`); `line` 1-based, `ref`: the address on that line. */
export type ListProblem = { line: number; level: 'error' | 'warning'; error: string; ref?: string }

/** `key`: the address, or `new-<n>` for the n-th item without one (1-based, file order); `start`/`end`: its own lines (0-based, end exclusive), sub-issues excluded. */
export type ListItem = ListTodo & { key: string; depth: 0 | 1; start: number; end: number }

export const listPath = (file: string, key: string): string => `${file}#${key}`

/** `dir/todo-list.md#GEN-2` → its file and key; null for a plain path. */
export function splitListPath(path: string): { file: string; key: string } | null {
  const at = path.lastIndexOf('#')
  const file = path.slice(0, at)
  const key = path.slice(at + 1)
  return at > 0 && /\.md$/i.test(file) && (REF_PATTERN.test(key) || /^new-[1-9]\d*$/.test(key)) ? { file, key } : null
}

export type ListChange =
  | { kind: 'set'; key: string; todo: ListTodo }
  | { kind: 'remove'; key: string }
  | { kind: 'add'; todo: ListTodo }
  | { kind: 'address'; key: string; ref: string }

const SECTIONS = new Map<string, Status>([
  ['backlog', 'backlog'],
  ['later', 'backlog'],
  ['someday', 'backlog'],
  ['ready', 'ready'],
  ['to do', 'ready'],
  ['todo', 'ready'],
  ['open', 'ready'],
  ['next', 'ready'],
  ['doing', 'doing'],
  ['in progress', 'doing'],
  ['wip', 'doing'],
  ['review', 'review'],
  ['in review', 'review'],
  ['done', 'done'],
  ['closed', 'done'],
  ['shipped', 'done']
])
const SECTION_NAME: Record<Status, string> = { backlog: 'Backlog', ready: 'Ready', doing: 'Doing', review: 'Review', done: 'Done' }

/** The status a `## <name>` line sets, else null. */
function sectionOf(line: string): Status | null {
  const name = /^##[ \t]+(.+?)[ \t#:]*\r?$/.exec(line)?.[1]
  return name ? (SECTIONS.get(name.toLowerCase().replace(/[\s-]+/g, ' ')) ?? null) : null
}

const blank = (l: string): boolean => l.trim() === ''
const trimBlock = (s: string): string => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd()

/** Leading whitespace in columns (a tab counts 4). */
function indentOf(line: string): { width: number; at: number } {
  let width = 0
  let at = 0
  for (; at < line.length; at++) {
    if (line[at] === ' ') width++
    else if (line[at] === '\t') width += 4
    else break
  }
  return { width, at }
}

/** `line` without up to `n` columns of leading whitespace. */
function dedent(line: string, n: number): string {
  let width = 0
  let at = 0
  while (at < line.length && width < n && (line[at] === ' ' || line[at] === '\t')) width += line[at++] === '\t' ? 4 : 1
  return line.slice(at)
}

type Box = { indent: number; done: boolean; text: string }

function checkbox(line: string): Box | null {
  const { width, at } = indentOf(line)
  const m = /^[-*] \[([ xX])\](?:[ \t]+(.*))?$/.exec(line.slice(at))
  return m ? { indent: width, done: m[1] !== ' ', text: (m[2] ?? '').trim() } : null
}

/** The address a text starts with, if any. */
function refOf(text: string): string | undefined {
  const word = text.trim().split(/\s+/, 1)[0]
  return REF_PATTERN.test(word) ? word : undefined
}

/** `- []`, `-[ ]`, `- [ x]`, `- [y]`, `- [ ]text`, or `[ ] text` without a bullet. */
export const BAD_BOX = /^[-*+][ \t]*\[[ \t]*[^\]\s]?[ \t]*\](?![(:[])|^\[[ \t]*[xX]?[ \t]*\](?=[ \t]+\S)/
const BAD_BOX_HINT = 'looks like a to-do but is not read; write `- [ ] ` (or `- [x] `) then the title'

/** A line that looks like a to-do but is no checkbox: the address on it, else null. */
function badBox(line: string): { ref: string | undefined } | null {
  if (checkbox(line)) return null
  const rest = line.slice(indentOf(line).at)
  const box = BAD_BOX.exec(rest)?.[0]
  return box ? { ref: refOf(rest.slice(box.length)) } : null
}

const STATUS_WORD = /^@(backlog|ready|doing|review)$/i
const FIELD_WORD = /^([a-z][a-z0-9_-]*):(\S+)$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
/** One word of a line; a `waiting_for:` or `done_by:` value in quotes is one word, spaces and all. */
const WORD = /(?<!\S)(?:was_)?(?:waiting_for|done_by):"(?:\\.|[^"\\])*"(?!\S)|\S+/g
const QUOTED_WORD = /^((?:was_)?(?:waiting_for|done_by)):("(?:\\.|[^"\\])*")$/
/** Front-matter keys Dandori reads; such `key:value` words stay in the title. */
const FRONT_KEYS = new Set(['id', 'ref', 'parent', 'title', 'status', 'priority', 'labels', 'links', 'created', 'updated', 'completed'])
/** Keys the single-file reader also takes as dates: a word such as `date:friday` is title text, not a field. */
const DATE_KEYS = new Set(['date', 'created_at', 'closed_at', 'done_at'])
const isField = (key: string, value: string): boolean => !FRONT_KEYS.has(key) && !normalizeLink(value) && !(DATE_KEYS.has(key) && Number.isNaN(Date.parse(value)))

/** What an `@word` that is no status should be. */
function statusHint(word: string): string {
  const meant = SECTIONS.get(word.slice(1).toLowerCase().replace(/[-_]+/g, ' '))
  const hint = meant === 'done' ? 'use [x] for done' : meant ? `write @${meant}` : 'status is @backlog, @ready, @doing or @review'
  return `\`${word}\` is not a status; ${hint}`
}

/** An item's text after its checkbox: address, tokens and title; `warnings`: words read as title that look like tokens. */
function readWords(
  text: string
): Omit<ListTodo, 'status' | 'description' | 'notes' | 'created'> & { created: string | null; override: Status | null; warnings: string[] } {
  const words: string[] = text.match(WORD) ?? []
  const ref = words.length && REF_PATTERN.test(words[0]) ? (words.shift() as string) : ''
  const title: string[] = []
  const tags: string[] = []
  const links: string[] = []
  const extra: string[] = []
  const warnings: string[] = []
  let priority: Priority | null = null
  let parent: string | null = null
  let override: Status | null = null
  let done: string | null = null
  let created: string | null = null
  for (const word of words) {
    if (word.startsWith('\\') && escapable(word) !== null) {
      title.push(word.slice(1))
      continue
    }
    const quoted = QUOTED_WORD.exec(word)
    if (quoted) {
      extra.push(`${quoted[1]}: ${quoted[2]}`)
      continue
    }
    const quick = parseQuickAdd(word)
    const field = FIELD_WORD.exec(word)
    const state = STATUS_WORD.exec(word)?.[1]
    if (field && field[1] === 'done' && isDate(field[2])) done = field[2]
    else if (field && field[1] === 'created' && isDate(field[2])) created = field[2]
    else if (quick.links.length) {
      if (!links.includes(quick.links[0])) links.push(quick.links[0])
    } else if (field && isField(field[1], field[2])) extra.push(`${field[1]}: ${field[2]}`)
    else if (state) override = state.toLowerCase() as Status
    else if (quick.tags.length) {
      if (!tags.includes(quick.tags[0])) tags.push(quick.tags[0])
    } else if (quick.parent) parent = quick.parent
    else if (quick.priority) priority = quick.priority
    else {
      if (/^!\p{L}/u.test(word)) warnings.push(`\`${word}\` is not a priority; priority is !high, !med or !low`)
      else if (/^@\p{L}/u.test(word)) warnings.push(statusHint(word))
      title.push(word)
    }
  }
  return { ref, title: title.join(' '), priority, tags, links, extra: extra.join('\n'), parent, done, created, override, warnings }
}

/** Whether `word`, bare in an item's line, is read as a field rather than as part of the title. */
const isToken = (word: string): boolean => readWords(`A-1 ${word}`).title !== word
/** A word after its backslashes, when it is one a line reads as a field; else null. */
const escapable = (word: string): string | null => {
  const bare = word.replace(/^\\+/, '')
  return bare && isToken(bare) ? bare : null
}
/** `title` as an item's line holds it: a word that would be read as a field gets a `\`, which the reader takes off. */
const titleWords = (title: string): string => title.replace(/\S+/g, (w) => (escapable(w) === null ? w : `\\${w}`))

/**
 * A checkbox line, or one like it, in the text of a top-level item is written this much further in: 2 spaces in, it would be
 * read as a sub-issue (or end the item). It is taken off again on read, so the text comes back as typed.
 */
const BOX_SHIFT = '   '
const boxLike = (line: string): boolean => checkbox(line) !== null || badBox(line) !== null

/** An item and its raw lines; `implicit`: its status comes from its section (no `[x]`, no `@status`). */
type Node = { item: ListItem; lines: string[]; implicit: boolean; valid: boolean }
/** A top-level item, then its sub-issues and the other indented lines among them. */
type Group = { top: Node; rest: (string | Node)[] }
type Part = string | Group
type Doc = { head: string[]; parts: Part[]; trailing: boolean; cr: string; nodes: Node[]; problems: ListProblem[] }

/** Description lines dedented by the item's indent `pad`, as one block. */
const block = (lines: readonly string[], pad: number, depth: 0 | 1): string => {
  const text = lines.map((l) => {
    if (blank(l)) return ''
    const out = dedent(l, pad)
    const shifted = (depth === 0 && boxLike(out)) || out.trim() === 'Notes:'
    return shifted && indentOf(out).width >= BOX_SHIFT.length ? dedent(out, BOX_SHIFT.length) : out
  })
  return trimBlock(text.join('\n'))
}

function read(text: string): Doc {
  const trailing = text.endsWith('\n')
  const raw = text.split('\n')
  if (trailing) raw.pop()
  const lines = raw.map((l) => l.replace(/\r$/, ''))
  const opened = lines[0]?.trim() === '---'
  const close = opened ? lines.findIndex((l, i) => i > 0 && l.trim() === '---') : -1
  const doc: Doc = { head: raw.slice(0, close + 1), parts: [], trailing, cr: text.includes('\r\n') ? '\r' : '', nodes: [], problems: [] }
  const problem = (at: number, level: ListProblem['level'], error: string, ref?: string): void => {
    doc.problems.push({ line: at + 1, level, error, ...(ref ? { ref } : {}) })
  }
  const make = (start: number, end: number, box: Box, depth: 0 | 1, section: Status, parent: string | null): Node => {
    const { override, warnings, ...words } = readWords(box.text)
    for (const w of warnings) problem(start, 'warning', w, words.ref)
    // A `Notes:` line at the description's indent starts the notes.
    const own = lines.slice(start + 1, end)
    const least = Math.min(...own.filter((l) => !blank(l)).map((l) => indentOf(l).width))
    const pad = depth ? Math.min(box.indent + 2, Math.max(4, least)) : 2
    const split = own.findIndex((l) => l.trim() === 'Notes:' && indentOf(l).width === pad)
    const item: ListItem = {
      ...words,
      status: box.done ? 'done' : (override ?? section),
      description: block(split === -1 ? own : own.slice(0, split), pad, depth),
      notes: split === -1 ? '' : block(own.slice(split + 1), pad, depth),
      parent: depth ? parent : words.parent,
      key: '',
      depth,
      start,
      end
    }
    const node: Node = { item, lines: raw.slice(start, end), implicit: !box.done && !override, valid: true }
    doc.nodes.push(node)
    return node
  }
  let section: Status = 'ready'
  let i = close + 1
  while (i < lines.length) {
    const box = checkbox(lines[i])
    if (!box || box.indent > 0) {
      const bad = !box && indentOf(lines[i]).width === 0 ? badBox(lines[i]) : null
      if (bad) problem(i, 'error', BAD_BOX_HINT, bad.ref)
      section = sectionOf(lines[i]) ?? section
      doc.parts.push(raw[i++])
      continue
    }
    // Indented lines up to the next unindented one: the item's description, then sub-issues with theirs.
    let topEnd = i + 1
    let end = i + 1
    let owner: 'top' | 'sub' | null = 'top'
    const subs: { start: number; end: number; box: Box }[] = []
    for (let j = i + 1; j < lines.length; j++) {
      if (blank(lines[j])) continue
      const { width } = indentOf(lines[j])
      const b = checkbox(lines[j])
      if (width < 2) {
        // One space in: not part of the item above.
        const stray = width === 1 ? (b ? { ref: refOf(b.text) } : badBox(lines[j])) : null
        if (stray) problem(j, 'error', 'indented by 1 space, so not read; start an item at the line start, or a sub-issue 2 spaces in', stray.ref)
        else if (width === 1) problem(j, 'warning', 'indented by 1 space, so not part of the item above; indent description lines by 2')
        break
      }
      const cur = subs.length ? subs[subs.length - 1] : null
      const inSub = owner === 'sub' && cur !== null && width > cur.box.indent
      const bad = !b && width <= 4 && !inSub ? badBox(lines[j]) : null
      if (b && b.indent <= 4 && !inSub) {
        subs.push({ start: j, end: j + 1, box: b })
        owner = 'sub'
      } else if (bad) {
        // A broken sub-issue: kept as it is, and what follows it belongs to no item.
        problem(j, 'error', BAD_BOX_HINT, bad.ref)
        owner = null
      } else if (owner === 'top') topEnd = j + 1
      else if (owner === 'sub' && cur && (width >= 4 || b)) cur.end = j + 1
      else owner = null
      end = j + 1
    }
    const top = make(i, topEnd, box, 0, section, null)
    const rest: (string | Node)[] = []
    let at = topEnd
    for (const sub of subs) {
      while (at < sub.start) rest.push(raw[at++])
      rest.push(make(sub.start, sub.end, sub.box, 1, section, top.item.ref || null))
      at = sub.end
    }
    while (at < end) rest.push(raw[at++])
    doc.parts.push({ top, rest })
    i = end
  }
  const marker = lines.findIndex((l) => CONFLICT.test(l))
  if ((opened && close === -1) || marker !== -1) {
    // Without its closing line, or with a git conflict in it, no line of the file is read.
    for (const node of doc.nodes) node.valid = false
    doc.problems = [
      marker === -1
        ? { line: 1, level: 'error', error: 'the front matter is not closed; add a `---` line after `dandori: list`' }
        : { line: marker + 1, level: 'error', error: 'the file holds git conflict markers; resolve them first' }
    ]
    return doc
  }
  const seen = new Set<string>()
  let fresh = 0
  for (const node of doc.nodes) {
    const { item } = node
    const error = !item.title ? 'the item has no title' : item.ref && seen.has(item.ref) ? `${item.ref} is listed twice` : null
    if (error) {
      node.valid = false
      problem(item.start, 'error', error, item.ref)
      continue
    }
    if (item.ref) seen.add(item.ref)
    item.key = item.ref || `new-${++fresh}`
  }
  doc.problems.sort((a, b) => a.line - b.line)
  return doc
}

/** The file's items in file order, and its problems in line order: an `error` line is not an item. */
export function parseList(text: string): { items: ListItem[]; errors: ListProblem[] } {
  const doc = read(text)
  return { items: doc.nodes.filter((n) => n.valid).map((n) => n.item), errors: doc.problems }
}

/** The item as a single to-do file that `parseTodoFile` reads back: front matter, description and notes; dates only when the line has them. */
export function listItemFile(item: ListTodo): string {
  const done = item.status === 'done' ? item.done : null
  const text = serializeTodo({
    id: '',
    ref: item.ref,
    parent: item.parent,
    title: item.title,
    status: item.status,
    priority: item.priority,
    tags: item.tags,
    links: item.links,
    description: item.description,
    notes: item.notes,
    createdAt: item.created ? dateMs(item.created) : 0,
    updatedAt: 0,
    doneAt: done ? dateMs(done) : null,
    ...(item.extra ? { extra: item.extra } : {})
  })
  // serializeTodo always writes id and dates; a list item has no id, and only the dates its line holds.
  const skip = new RegExp(`^(id|updated${item.created ? '' : '|created'}${done ? '' : '|completed'}):`)
  const close = text.indexOf('\n---\n')
  const front = text
    .slice(0, close)
    .split('\n')
    .filter((l) => !skip.test(l))
  return `${front.join('\n')}${text.slice(close)}`
}

/** FNV-1a, as `fileHash`. */
function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
  return h.toString(16).padStart(8, '0')
}

/** A line git leaves at the start or end of a conflict. */
const CONFLICT = /^(<{7}|>{7})( |\r?$)/

/** A list whose front matter is not closed, or that holds git conflict markers: no line of it is read, so none is written. */
export const unclosed = (text: string): boolean => {
  const [first, ...rest] = text.split('\n')
  return (first.trim() === '---' && !rest.some((l) => l.trim() === '---')) || [first, ...rest].some((l) => CONFLICT.test(l))
}

/** Each item's hash by key, for the last few texts: the worker asks per item, and a read per item is quadratic. */
const hashed = new Map<string, Map<string, string>>()

/** What an item takes from where its line is: its section's status, when it has none of its own, and a sub-issue's parent. */
const placeOf = (n: Node): string => `${n.implicit ? n.item.status : ''}${n.item.depth && n.item.parent ? `^${n.item.parent}` : ''}`

/** Hash of the item's own lines, then its place, null when absent: tells whether it changed outside since last read. */
export function itemHash(text: string, key: string): string | null {
  let hashes = hashed.get(text)
  if (!hashes) {
    hashes = new Map()
    for (const n of read(text).nodes) if (n.valid && !hashes.has(n.item.key)) hashes.set(n.item.key, `${hash(n.lines.join('\n'))}-${placeOf(n)}`)
    // Four: a write compares a list before and after, and a few lists take turns.
    if (hashed.size >= 4) hashed.delete(hashed.keys().next().value!)
    hashed.set(text, hashes)
  }
  return hashes.get(key) ?? null
}

/** Whether `now` (from `itemHash`) is the item as recorded in `stored`; one stored before hashes held the place has only its lines. */
export const sameLines = (stored: string | undefined, now: string | null): boolean =>
  now !== null && stored !== undefined && (stored === now || (!stored.includes('-') && now.startsWith(`${stored}-`)))

const shortLink = (url: string): string => url.replace(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)$/, '$1/$2#$3')

/** `extra` lines that fit in one word as `key:value`. */
const fieldWords = (extra: string): string[] =>
  extra.split('\n').flatMap((l) => {
    const m = /^([a-z][a-z0-9_-]*):[ \t]*(\S+|".*")[ \t]*$/.exec(l)
    // On a line `done:` with a date is the day the item was done, not a field.
    if (!m || !isField(m[1], m[2]) || (m[1] === 'done' && isDate(m[2]))) return []
    const word = `${m[1]}:${m[2]}`
    return /\s/.test(m[2]) && !QUOTED_WORD.test(word) ? [] : [word]
  })

/** Whether a list line can hold every line of `extra` as a word; blank lines aside. */
export const fitsLine = (extra: string | undefined): boolean => {
  const lines = (extra ?? '').split('\n').filter((l) => !blank(l))
  return fieldWords(lines.join('\n')).length === lines.length
}

/** The item's lines in a section with status `section`; a sub-issue's section is its parent's, and `indent` is how far in it is. */
function itemLines(todo: ListTodo, depth: 0 | 1, section: Status, cr: string, indent = '  '): string[] {
  const done = todo.status === 'done'
  const words = [
    todo.ref,
    // One line: what follows a line break would be read as text under the item, or as another item.
    titleWords(todo.title.replace(/[\r\n\u2028\u2029]+/g, ' ').trim()),
    todo.priority ? `!${todo.priority}` : '',
    // One no line can hold (only digits or signs) would be read as part of the title.
    ...new Set(todo.tags.map(cleanTag).filter(Boolean).map((t) => `#${t}`)),
    ...todo.links.map(shortLink),
    depth === 0 && todo.parent ? `^${todo.parent}` : '',
    !done && todo.status !== section ? `@${todo.status}` : '',
    ...fieldWords(todo.extra),
    todo.created ? `created:${todo.created}` : '',
    done && todo.done ? `done:${todo.done}` : ''
  ].filter(Boolean)
  const pad = depth ? `${indent}  ` : '  '
  const indented = (text: string): string[] => {
    const lines = trimBlock(text.replace(/\r\n?/g, '\n'))
    // A typed `Notes:` line goes further in too, or it would be read as the heading of the notes.
    const shift = (l: string): string => ((depth === 0 && boxLike(l)) || l.trim() === 'Notes:' ? BOX_SHIFT : '')
    return lines ? lines.split('\n').map((l) => (blank(l) ? '' : pad + shift(l) + (l === '---' ? '***' : l))) : []
  }
  const notes = indented(todo.notes)
  const body = [...indented(todo.description), ...(notes.length ? [`${pad}Notes:`, ...notes] : [])]
  return [`${depth ? indent : ''}- [${done ? 'x' : ' '}] ${words.join(' ')}`, ...body].map((l) => l + cr)
}

const fields = (t: ListTodo): ListTodo => ({
  ref: t.ref,
  title: t.title,
  status: t.status,
  priority: t.priority,
  tags: t.tags,
  links: t.links,
  extra: t.extra,
  description: t.description,
  notes: t.notes,
  parent: t.parent,
  done: t.done,
  created: t.created ?? null
})

const isBlankPart = (p: Part | undefined): boolean => typeof p === 'string' && blank(p)

/** The status of the section `parts[index]` sits in. */
function sectionAt(parts: readonly Part[], index: number): Status {
  for (let p = index - 1; p >= 0; p--) {
    const part = parts[p]
    const status = typeof part === 'string' ? sectionOf(part) : null
    if (status) return status
  }
  return 'ready'
}

/** Takes out `parts[index]`, and a blank line it leaves doubled. */
function cut(parts: Part[], index: number): void {
  parts.splice(index, 1)
  if (isBlankPart(parts[index - 1]) && (index === parts.length || isBlankPart(parts[index]))) parts.splice(index - 1, 1)
}

/** Puts `group` at the end of its status section, creating the section in canonical order when missing. */
function place(doc: Doc, group: Group, status: Status): void {
  const { parts, cr } = doc
  const heads = parts.flatMap((p, i) => {
    const s = typeof p === 'string' ? sectionOf(p) : null
    return s ? [{ i, s }] : []
  })
  const lastGroup = (from: number, to: number): number => {
    for (let p = to - 1; p >= from; p--) if (typeof parts[p] !== 'string') return p
    return -1
  }
  const own = heads.findIndex((h) => h.s === status)
  if (own !== -1) {
    const h = heads[own].i
    const last = lastGroup(h + 1, heads[own + 1]?.i ?? parts.length)
    if (last !== -1) return void parts.splice(last + 1, 0, group)
    // Past indented text under the heading: before it, that text would read as the new item's description.
    let at = h + 1
    for (let p = at; p < parts.length; p++) {
      const part = parts[p]
      if (typeof part !== 'string' || !(blank(part) || /^[ \t]/.test(part))) break
      if (!blank(part)) at = p + 1
    }
    parts.splice(at, 0, group)
    if (at + 1 < parts.length && !isBlankPart(parts[at + 1])) parts.splice(at + 1, 0, cr)
    return
  }
  // Items before any section are Ready.
  if (status === 'ready') {
    const last = lastGroup(0, heads[0]?.i ?? parts.length)
    if (last !== -1) return void parts.splice(last + 1, 0, group)
  }
  const name = `## ${SECTION_NAME[status]}${cr}`
  const next = heads.find((h) => STATUSES.indexOf(h.s) > STATUSES.indexOf(status))
  if (next) return void parts.splice(next.i, 0, name, group, cr)
  const tail = parts.length ? parts[parts.length - 1] : doc.head[doc.head.length - 1]
  if (tail !== undefined && !isBlankPart(tail)) parts.push(cr)
  parts.push(name, group)
}

function find(doc: Doc, key: string): { index: number; group: Group; node: Node } | null {
  for (const [index, part] of doc.parts.entries()) {
    if (typeof part === 'string') continue
    for (const node of [part.top, ...part.rest]) {
      if (typeof node !== 'string' && node.valid && key && (node.item.key === key || node.item.ref === key)) return { index, group: part, node }
    }
  }
  return null
}

/** A new item's node; it gets no `created:`, only a line that had one keeps it. */
const newNode = (todo: ListTodo, depth: 0 | 1, section: Status, cr: string): Node => {
  const own = { ...todo, created: null }
  return {
    item: { ...fields(own), key: todo.ref, depth, start: -1, end: -1 },
    lines: itemLines(own, depth, section, cr),
    implicit: todo.status !== 'done' && todo.status === section,
    valid: true
  }
}

/** Takes sub-issue `node` out of `group`, with blank lines it leaves at the end. */
function dropSub(group: Group, node: Node): void {
  const { rest } = group
  rest.splice(rest.indexOf(node), 1)
  while (typeof rest[rest.length - 1] === 'string' && blank(rest[rest.length - 1] as string)) rest.pop()
}

/** `node` as a top-level item at the end of `todo`'s section; its line carries `^parent` when it has one. */
function promote(doc: Doc, node: Node, todo: ListTodo): void {
  node.item = { ...node.item, ...fields(todo), depth: 0 }
  node.lines = itemLines(todo, 0, todo.status, doc.cr)
  node.implicit = todo.status !== 'done'
  place(doc, { top: node, rest: [] }, todo.status)
}

function apply(doc: Doc, change: ListChange): void {
  const { parts, cr } = doc
  if (change.kind === 'add') {
    const { todo } = change
    const parent = todo.parent ? parts.findIndex((p) => typeof p !== 'string' && p.top.valid && p.top.item.ref === todo.parent) : -1
    if (parent === -1) return place(doc, { top: newNode(todo, 0, todo.status, cr), rest: [] }, todo.status)
    ;(parts[parent] as Group).rest.push(newNode(todo, 1, sectionAt(parts, parent), cr))
    return
  }
  const found = find(doc, change.key)
  if (!found) return
  const { index, group, node } = found
  const nested = node !== group.top
  if (change.kind === 'address') {
    if (node.item.ref) return
    const line = node.lines[0]
    const at = /^\s*[-*] \[[ xX]\][ \t]+/.exec(line)?.[0].length ?? line.length
    node.lines[0] = `${line.slice(0, at)}${change.ref} ${line.slice(at)}`
    node.item = { ...node.item, ref: change.ref }
    return
  }
  if (change.kind === 'remove') {
    if (nested) return dropSub(group, node)
    const section = sectionAt(parts, index)
    cut(parts, index)
    // Lines under it that are no valid item (a broken or invalid sub-issue, stray text) stay where it was, at the line
    // start so the item above does not take them; a checkbox or heading among them stays indented, so it does not become
    // a to-do or a section. A valid sub-issue whose address appears twice stays in place rather than jumping past its twin.
    const looseLine = (r: string): string => (checkbox(r) || sectionOf(r.trimStart()) ? ' ' : '') + r.replace(/^[ \t]+/, '')
    const stay: Part[] = []
    const promoted: Node[] = []
    for (const r of group.rest) {
      if (typeof r === 'string') {
        if (!blank(r)) stay.push(looseLine(r))
      } else if (!r.valid) {
        for (const l of r.lines) if (!blank(l)) stay.push(looseLine(l))
      } else if (r.item.ref && doc.nodes.filter((other) => other.item.ref === r.item.ref).length > 1) {
        const todo = fields(r.item)
        r.item = { ...r.item, ...todo, depth: 0 }
        r.lines = itemLines(todo, 0, section, cr)
        r.implicit = todo.status !== 'done' && todo.status === section
        stay.push({ top: r, rest: [] })
      } else promoted.push(r)
    }
    parts.splice(index, 0, ...stay)
    // Its valid non-duplicate sub-issues become top-level items in their own sections, still naming it as their parent.
    for (const sub of promoted) promote(doc, sub, fields(sub.item))
    return
  }
  // `created:` stays only on a line that has it; undefined keeps its date.
  const had = node.item.created
  const todo = { ...change.todo, created: had ? (change.todo.created === undefined ? had : change.todo.created) : null }
  if (nested) {
    // A new parent, or none: it leaves this one.
    if (todo.parent !== (group.top.item.ref || null)) {
      dropSub(group, node)
      return promote(doc, node, todo)
    }
    const section = sectionAt(parts, index)
    // As far in as it was: moved to 2 spaces, the siblings further in would read as its description.
    node.lines = itemLines(todo, 1, section, cr, /^[ \t]*/.exec(node.lines[0])![0])
    node.implicit = todo.status !== 'done' && todo.status === section
    node.item = { ...node.item, ...fields(todo) }
    return
  }
  const from = sectionAt(parts, index)
  // An address on a second line too: moved past it, that line would become the to-do. It stays, with `@status`.
  const twice = [group.top, ...group.rest].some((n) => typeof n !== 'string' && n.item.ref && doc.nodes.filter((other) => other.item.ref === n.item.ref).length > 1)
  if (todo.status === node.item.status || twice) node.lines = itemLines(todo, 0, from, cr)
  else {
    cut(parts, index)
    node.lines = itemLines(todo, 0, todo.status, cr)
    // Sub-issues that took the old section's status keep it.
    if (from !== todo.status) {
      for (const sub of group.rest) {
        if (typeof sub === 'string' || !sub.implicit) continue
        // Done has no `@status` word: its box says it.
        sub.lines[0] = sub.item.status === 'done' ? sub.lines[0].replace('[ ]', '[x]') : `${sub.lines[0].replace(/\r$/, '')} @${sub.item.status}${cr}`
        sub.implicit = false
      }
    }
    place(doc, group, todo.status)
  }
  node.item = { ...node.item, ...fields(todo) }
}

/** Applies `changes` in order; lines no change names stay byte for byte. */
export function patchList(text: string, changes: readonly ListChange[]): string {
  if (!changes.length) return text
  const doc = read(text)
  for (const change of changes) apply(doc, change)
  const lines = doc.parts.flatMap((p) => (typeof p === 'string' ? [p] : [...p.top.lines, ...p.rest.flatMap((r) => (typeof r === 'string' ? [r] : r.lines))]))
  return [...doc.head, ...lines].join('\n') + (doc.trailing ? '\n' : '')
}
