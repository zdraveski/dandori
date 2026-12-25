// File storage, pure side: one to-do as a markdown file in its project's connected folder, and what to write, read and delete.
import { isDate } from './due'
import { isRepeat, nextId } from './repeat'
import {
  canonicalProject,
  cutText,
  edgeOrder,
  isDone,
  isoTime,
  isStatus,
  normalizeLink,
  parentOf,
  parentProblem,
  parseTodos,
  REF_PATTERN,
  repoKey,
  WAIT_FOR_MAX,
  DONE_BY_MAX,
  waitProblem,
  cleanTag,
  type Priority,
  type Status,
  type Todo,
  type Wait,
  noControls
} from './model'
import { LEGACY_IGNORE_FILE, LEGACY_TODO_DIR } from './legacy'
import { fitsLine, LIST_MARKER, listPath, splitListPath } from './listfile'
import { isConnected, type Project } from './projects'

export const TODO_DIR = '.dandori/todos'

/** Storage key of the files last written or read, by absolute path. */
export const FILES_KEY = 'files'

/**
 * What a file holds; agent sessions, project and order stay in Orca. `parent` is the parent's address; `wait.by` the
 * blocking to-do's address (its id when it has none); `extra`: front-matter lines Dandori does not know, verbatim.
 */
export type FileTodo = Pick<
  Todo,
  'id' | 'ref' | 'title' | 'status' | 'priority' | 'tags' | 'links' | 'description' | 'notes' | 'createdAt' | 'updatedAt' | 'doneAt' | 'doneBy' | 'wait' | 'due' | 'repeat'
> & { parent?: string | null; extra?: string }

/** `todo` as its file holds it: with its parent's address, and its blocker's address in `wait.by`. */
export const fileView = (todos: readonly Todo[], todo: Todo): Todo & { parent: string | null } => {
  const by = todo.wait?.by
  const blocker = by === undefined ? undefined : todos.find((t) => t.id === by)
  return {
    ...todo,
    ...(todo.wait && blocker?.ref ? { wait: { ...todo.wait, by: blocker.ref } } : {}),
    parent: parentOf(todos, todo)?.ref || null
  }
}

/**
 * A file as last synced: its to-do, content hash, lower-case project and the unknown front-matter lines to write back.
 * `kept`: a file Dandori did not write, left byte for byte until its to-do changes in Dandori; the hash of the to-do as read.
 * `raw`: the hash of the file's text, to tell an edit made outside, and empty when its text never reached a to-do, so
 * it is never deleted; `left`: its to-do was deleted or moved, and the file stayed because of such an edit.
 * A list item is recorded at `file#key` (`listPath`); `lines`: the hash of its lines as last read or written (`itemHash`);
 * `fields`: the `LINE_KEYS` whose word on the line has held the to-do's value, so only those words' absence clears it.
 * Its `hash` leaves those fields out: `extra` holds their words as last read or written.
 */
export type SyncRecord = { id: string; hash: string; project: string; extra?: string; kept?: string; raw?: string; left?: boolean; moved?: boolean; lines?: string; fields?: string[]; ignored?: boolean; unstored?: boolean; orphan?: { parent?: string; by?: string }; local?: Pick<Todo, 'sessions' | 'codeFolder' | 'createdBy'>; ref?: string }
export type Synced = Record<string, SyncRecord>

/**
 * Starts the key of a record kept for a file that is gone, before its path: what of its to-do would be lost with the
 * file (unknown lines; `local`: what no file holds; `ref`: its address), for the file that next holds it. One without
 * these is of a hand-written file whose folder was disconnected: it says whose file that is, and by `kept` whether its
 * to-do was edited since.
 */
export const GONE = 'gone:'
export const isGone = (path: string): boolean => path.startsWith(GONE)
/** To-dos that went with their file, not deleted in Dandori: a file of theirs in another worktree brings them back. */
const wentWithFile = (synced: Synced): Set<string> => new Set(Object.entries(synced).flatMap(([path, rec]) => (isGone(path) && rec.local ? [rec.id] : [])))

/** Storage key of each connected project's folder status, by lower-case project. */
export const FOLDER_STATUS_KEY = 'folders.status'
/** Storage key set once `storage.mode` and old file records became connected folders. */
export const MIGRATED_KEY = 'folders.migrated'

/** A file's problem: an `error` line is not read, a `warning` line is read maybe not as meant. `file` is relative to the folder; `ref`: the address on that line; `tasks` set for a file that holds several. */
export type FolderProblem = { file: string; error: string; level: 'error' | 'warning'; line?: number; ref?: string; tasks?: number }

/** `ok`; `no-repo`: no local checkout open in Orca; `no-folder`: a folder that held synced files is gone (writes pause). `imports`: todo.txt files not yet imported, repo-relative, with their task count; `unread`: edited files, relative to the folder, that are not written until they are read. */
export type FolderStatus = {
  state: 'ok' | 'no-repo' | 'no-folder'
  files: number
  problems: FolderProblem[]
  imports?: { file: string; tasks: number }[]
  unread?: string[]
  at: number
}
export type FolderStatuses = Record<string, FolderStatus>

const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0

/** Problems stored before levels existed read as errors. */
export function parseFolderStatuses(value: unknown): FolderStatuses {
  const out: FolderStatuses = Object.create(null) as FolderStatuses
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return out
  for (const [key, v] of Object.entries(value)) {
    const r = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null
    if (!r || (r.state !== 'ok' && r.state !== 'no-repo' && r.state !== 'no-folder')) continue
    const problems = Array.isArray(r.problems)
      ? r.problems.flatMap((p): FolderProblem[] => {
          const q = typeof p === 'object' && p !== null ? (p as Record<string, unknown>) : null
          if (!q || typeof q.file !== 'string' || typeof q.error !== 'string') return []
          return [
            {
              file: q.file,
              error: q.error,
              level: q.level === 'warning' ? 'warning' : 'error',
              ...(count(q.line) ? { line: q.line } : {}),
              ...(typeof q.ref === 'string' && q.ref ? { ref: q.ref } : {}),
              ...(count(q.tasks) ? { tasks: q.tasks } : {})
            }
          ]
        })
      : []
    const files = typeof r.files === 'number' && Number.isFinite(r.files) ? r.files : 0
    const at = typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : 0
    const imports = Array.isArray(r.imports)
      ? r.imports.flatMap((i): { file: string; tasks: number }[] => {
          const q = typeof i === 'object' && i !== null ? (i as Record<string, unknown>) : null
          return q && typeof q.file === 'string' && typeof q.tasks === 'number' && Number.isFinite(q.tasks) ? [{ file: q.file, tasks: q.tasks }] : []
        })
      : []
    const unread = Array.isArray(r.unread) ? r.unread.filter((f): f is string => typeof f === 'string') : []
    out[key.toLowerCase()] = { state: r.state, files, problems, ...(imports.length ? { imports } : {}), ...(unread.length ? { unread } : {}), at }
  }
  return out
}

/** Storage key of the Dandori edits a changed file kept from being written, by to-do id. */
export const CONFLICTS_KEY = 'folders.conflicts'

/** A file's fields, as `Conflict.fields` names them. */
const FILE_FIELDS: readonly (keyof FileTodo)[] = ['id', 'ref', 'title', 'status', 'priority', 'tags', 'links', 'description', 'notes', 'createdAt', 'updatedAt', 'doneAt', 'parent', 'extra', 'wait', 'doneBy', 'due', 'repeat']
const isFileField = (v: unknown): v is keyof FileTodo => FILE_FIELDS.includes(v as keyof FileTodo)

/**
 * `file`: the file or list item path (`listPath`) that changed outside; `mine`: the edit not written; `fields`: the
 * fields that edit changed (absent: all of them).
 */
export type Conflict = { file: string; mine: FileTodo; at: number; fields?: (keyof FileTodo)[] }

export function parseConflicts(value: unknown): Record<string, Conflict> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([id, v]): [string, Conflict][] => {
      const r = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null
      if (!r || typeof r.file !== 'string' || !r.file || typeof r.at !== 'number' || !Number.isFinite(r.at)) return []
      const [todo] = parseTodos([r.mine])
      if (!todo) return []
      const m = r.mine as Record<string, unknown>
      const { sessions: _s, project: _p, parentId: _pa, order: _o, ...fields } = todo
      const mine: FileTodo = {
        ...fields,
        ...(typeof m.parent === 'string' || m.parent === null ? { parent: m.parent } : {}),
        ...(typeof m.extra === 'string' && m.extra ? { extra: m.extra } : {})
      }
      const changed = Array.isArray(r.fields) ? [...new Set(r.fields.filter(isFileField))] : undefined
      return [[id, { file: r.file, mine, at: r.at, ...(changed ? { fields: changed } : {}) }]]
    })
  )
}

/**
 * `todo` with the fields of `mine`, the edit a changed file kept from being written: only `fields` (all when absent),
 * so a change made in the file to another field stays; its address and place stay. `todos` resolves the parent and
 * blocker addresses in `mine`.
 */
export function applyMine(todo: Todo, mine: FileTodo, now: number, fields?: readonly (keyof FileTodo)[], todos: readonly Todo[] = []): Todo {
  const takes = (field: keyof FileTodo): boolean => !fields || fields.includes(field)
  const next: Todo = {
    ...todo,
    ...(takes('title') ? { title: mine.title } : {}),
    ...(takes('status') ? { status: mine.status, doneAt: mine.status === 'done' ? (mine.doneAt ?? todo.doneAt ?? now) : null } : {}),
    ...(takes('priority') ? { priority: mine.priority } : {}),
    ...(takes('tags') ? { tags: mine.tags } : {}),
    ...(takes('links') ? { links: mine.links } : {}),
    ...(takes('description') ? { description: mine.description } : {}),
    ...(takes('notes') ? { notes: mine.notes } : {}),
    updatedAt: now
  }
  if (takes('parent') && mine.parent !== undefined) {
    if (mine.parent === null) next.parentId = null
    else {
      const parent = todos.find((t) => t.ref !== '' && t.ref === mine.parent!.toUpperCase())
      if (parent && !parentProblem(todos, todo.id, parent.id)) next.parentId = parent.id
    }
  }
  if (takes('wait')) {
    delete next.wait
    if (mine.wait) {
      const { by, ...rest } = mine.wait
      const blocker = by === undefined ? undefined : todos.find((t) => t.id === by || (t.ref !== '' && t.ref === by.toUpperCase()))
      const wait: Wait = blocker && !waitProblem(todos, todo.id, blocker.id) ? { ...rest, by: blocker.id } : rest
      if (wait.for || wait.by || wait.until) next.wait = wait
    }
  }
  if (takes('doneBy')) {
    delete next.doneBy
    if (mine.doneBy) next.doneBy = mine.doneBy
  }
  if (next.status !== 'done') delete next.doneBy
  if (takes('due')) {
    delete next.due
    if (mine.due) next.due = mine.due
  }
  if (takes('repeat')) {
    delete next.repeat
    if (mine.repeat) next.repeat = mine.repeat
  }
  return next
}

const trimDir = (dir: string): string => dir.replace(/[\\/]+$/, '')
export const todoPath = (dir: string, ref: string): string => `${trimDir(dir)}/${ref}.md`
export const todoDir = (dir: string): string => trimDir(dir)
const slashAt = (path: string): number => Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
const dirOf = (path: string): string => {
  const i = slashAt(path)
  return i === -1 ? '' : path.slice(0, i)
}
const baseName = (path: string): string => path.slice(slashAt(path) + 1)
export const dirKey = (dir: string): string => {
  const clean = dir.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^(?:[a-zA-Z]:|\/\/)/.test(clean) ? clean.toLowerCase() : clean
}
export const pathKey = (path: string): string => {
  const at = splitListPath(path)
  return at ? listPath(dirKey(at.file), at.key) : dirKey(path)
}

/** Files Refresh never reads: READMEs and similar, and names starting with `_` or `.`. */
export const isSkippedFile = (name: string): boolean =>
  /^[_.]/.test(name) || /^(readme|index|changelog|license|contributing|agents|claude)\.md$/i.test(name)

const NOTES_HEADING = /^## Notes[ \t]*$/
// Inside the notes such a line is written with a backslash, so it is not taken for the heading.
const escapeNotes = (s: string): string => s.replace(/^\\*## Notes[ \t]*$/gm, '\\$&')
const unescapeNotes = (s: string): string => s.replace(/^\\(\\*## Notes[ \t]*)$/gm, '$1')

const plain = (s: string, flow: boolean): boolean =>
  s !== '' &&
  s === s.trim() &&
  /^[\p{L}\p{N}]/u.test(s) &&
  !/: |:$| #|["\n\r\t]/.test(s) &&
  !(flow && /[,[\]{}]/.test(s)) &&
  !/^(null|true|false|yes|no|on|off|none)$/i.test(s) &&
  !/^[+-]?(\d|\.\d)/.test(s)

const scalar = (s: string, flow = false): string => (plain(s, flow) ? s : JSON.stringify(s))
const iso = (ms: number | null): string => (ms === null ? '' : new Date(ms).toISOString())
const trimBlock = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd()
const line = (key: string, value: string): string => (value ? `${key}: ${value}` : `${key}:`)

export const serializeTodo = (todo: FileTodo): string => render(todo, (ms) => (ms ? iso(ms) : ''))

function render(todo: FileTodo, date: (ms: number | null) => string): string {
  const front = [
    line('id', scalar(todo.id)),
    line('ref', todo.ref),
    ...(todo.parent ? [line('parent', todo.parent)] : []),
    line('title', scalar(todo.title)),
    line('status', todo.status),
    line('priority', todo.priority ?? ''),
    ...(todo.due ? [line('due', todo.due)] : []),
    ...(todo.repeat ? [line('repeat', todo.repeat)] : []),
    line('labels', `[${todo.tags.map((t) => scalar(t, true)).join(', ')}]`),
    todo.links.length ? ['links:', ...todo.links.map((l) => `  - ${scalar(l)}`)].join('\n') : 'links: []',
    line('created', date(todo.createdAt)),
    line('updated', date(todo.updatedAt)),
    line('completed', date(todo.doneAt)),
    ...(todo.doneBy ? [line('done_by', scalar(todo.doneBy))] : []),
    ...(todo.wait?.for ? [line('waiting_for', scalar(todo.wait.for))] : []),
    ...(todo.wait?.by ? [line('blocked_by', scalar(todo.wait.by))] : []),
    ...(todo.wait?.until ? [line('until', todo.wait.until)] : []),
    ...(todo.extra ? [todo.extra] : [])
  ]
  const body = [trimBlock(todo.description), '## Notes', escapeNotes(trimBlock(todo.notes))].filter(Boolean).join('\n\n')
  return `---\n${front.join('\n')}\n---\n\n${body}\n`
}

/** Index of the quote that closes the quoted text at the start of `v`, or -1 (also when `v` does not start with a quote). */
function quoteEnd(v: string): number {
  const q = v[0]
  if (q !== '"' && q !== "'") return -1
  for (let i = 1; i < v.length; i++) {
    if (q === '"' && v[i] === '\\') i++
    else if (v[i] === q) {
      if (q === "'" && v[i + 1] === "'") i++
      else return i
    }
  }
  return -1
}

/** `v` without a `# comment` that follows its quoted text; `v` itself when other text follows. */
function noComment(v: string): string {
  const end = quoteEnd(v)
  if (end === -1) return v
  const rest = v.slice(end + 1)
  return rest.trim() === '' || /^\s+#/.test(rest) ? v.slice(0, end + 1) : v
}

/** `[a, b] # c` → `[a, b]`: the text after the bracket that closes the list, when it is only a comment. */
function flowText(raw: string): string {
  const v = raw.trim()
  let quote: string | null = null
  for (let i = 1; i < v.length; i++) {
    const ch = v[i]
    if (quote) {
      if (ch === '\\' && quote === '"') i++
      else if (ch === quote) {
        if (quote === "'" && v[i + 1] === "'") i++
        else quote = null
      }
    } else if ((ch === '"' || ch === "'") && /[[,]\s*$/.test(v.slice(0, i))) quote = ch
    else if (ch === ']') return /^\s*(#.*)?$/.test(v.slice(i + 1)) ? v.slice(0, i + 1) : v
  }
  return v
}

function readScalar(raw: string): string {
  const v = noComment(raw.trim())
  if (v.startsWith('"')) return JSON.parse(v) as string
  if (v.startsWith("'") && v.endsWith("'") && v.length > 1) return v.slice(1, -1).replace(/''/g, "'")
  return v
}

/** `[a, "b, c"]` → items. */
function readFlow(raw: string): string[] {
  const text = flowText(raw)
  // A list left open keeps its last character.
  const inner = text.slice(1, text.endsWith(']') ? -1 : undefined)
  const items: string[] = []
  let current = ''
  let quote: string | null = null
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quote) {
      current += ch
      if (ch === '\\' && quote === '"') current += inner[++i] ?? ''
      else if (ch === quote) {
        if (quote === "'" && inner[i + 1] === "'") current += inner[++i]
        else quote = null
      }
      // A quote opens one only at the start of an item: `don't` is a word.
    } else if ((ch === '"' || ch === "'") && !current.trim()) {
      quote = ch
      current += ch
    } else if (ch === ',') {
      items.push(current)
      current = ''
    } else current += ch
  }
  items.push(current)
  return items.map(readScalar).filter(Boolean)
}

const isNull = (v: string): boolean => v === '' || /^(null|~|none)$/i.test(v)

/** `Date.parse`, but a date alone is local midnight and must be a real calendar date. */
export const dateMs = (v: string): number => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return isDate(v) ? new Date(`${v}T00:00:00`).getTime() : Number.NaN
  return Date.parse(v)
}

function readStructured(raw: string | undefined): string {
  const v = (raw ?? '').trim()
  if (!v) return ''
  return v.startsWith('"') || v.startsWith("'") ? readScalar(v) : v.replace(/\s+#.*$/, '').trim()
}

function readDate(raw: string | undefined, name: string): number | string | null {
  const v = readStructured(raw)
  if (isNull(v)) return null
  const ms = dateMs(v)
  return Number.isNaN(ms) ? `${name} is not a date: ${cutText(v, 80)}` : ms
}

/**
 * Keys added after files already held them in any form: read only as one plain line with a valid value, and otherwise
 * kept as an unknown key, verbatim.
 */
const OPTIONAL_KEYS: Record<string, (value: string) => boolean> = { due: isDate, repeat: isRepeat }

/** The value of an optional key's `line` when it is in the one form Dandori writes (quotes allowed), else null. */
function optionalValue(key: string, line: string): string | null {
  const m = new RegExp(`^${key}:[ \\t]*(["']?)([^"'\\s]+)\\1[ \\t]*$`).exec(line)
  return m && OPTIONAL_KEYS[key](m[2]) ? m[2] : null
}

/**
 * A to-do from a file, or what is wrong with it; `id` and `ref` may be empty for a hand-written file. `name`: the file name, for a title.
 * `before`: as read before the optional keys were known, to recognise a file synced then.
 */
export function parseTodoFile(text: string, name?: string, before = false): FileTodo | string {
  try {
    return readTodoFile(text, name, before)
  } catch {
    return 'a quoted value is not valid'
  }
}

/** `status`/`state` values other tools write, as statuses. */
const STATE_ALIASES: Record<string, Status> = {
  open: 'ready',
  todo: 'ready',
  'in-progress': 'doing',
  wip: 'doing',
  started: 'doing',
  blocked: 'backlog',
  waiting: 'backlog',
  later: 'backlog',
  someday: 'backlog',
  closed: 'done',
  done: 'done',
  fixed: 'done'
}
const STATE_HELP = 'status and state also accept open, todo, in-progress, wip, started, blocked, waiting, later, someday, closed, done, fixed'
const KNOWN_KEYS = ['id', 'ref', 'parent', 'title', 'status', 'priority', 'labels', 'links', 'created', 'updated', 'completed', 'done_by', 'waiting_for', 'blocked_by', 'until']

/** `fix-login.md` → `Fix login`. */
const titleFromName = (name: string): string => {
  const words = baseName(name).replace(/\.md$/i, '').replace(/[-_\s]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const LIST_NAME = /^(todo|todos|tasks?|plan|roadmap|backlog|work|inbox|someday)$/i

/** Top-level task lines when a file without front matter is a list of to-dos, else 0. */
function listTasks(lines: string[], name?: string): number {
  let tasks = 0
  let section: string | null = null
  const sections = new Set<string | null>()
  for (const l of lines) {
    if (l.startsWith('## ')) section = l.slice(3).trim()
    else if (/^[-*] \[[ xX]\] /.test(l)) {
      tasks++
      if (section !== null) sections.add(section)
    }
  }
  if (tasks < 2) return 0
  const first = lines.find((l) => l.trim() !== '') ?? ''
  const base = name === undefined ? '' : baseName(name).replace(/\.md$/i, '')
  return !first.startsWith('# ') || LIST_NAME.test(base) || sections.size >= 2 ? tasks : 0
}

const FRONT_KEYS = new Set([...KNOWN_KEYS, 'state', 'created_at', 'date', 'closed_at', 'done_at', 'tags', 'url', 'html_url'])
const isKeyLine = (l: string): boolean => {
  const m = /^([A-Za-z_][\w-]*)\s*:/.exec(l)
  return !!m && FRONT_KEYS.has(m[1].toLowerCase())
}

/** A quoted value whose closing quote is on its own line: nothing indented below it continues it. */
const closedQuote = (v0: string): boolean => {
  const v = noComment(v0)
  if (v.startsWith('"')) {
    try {
      JSON.parse(v)
      return true
    } catch {
      return false
    }
  }
  return v.length > 1 && v.startsWith("'") && v.endsWith("'")
}

/** Where the front matter of `lines` opens and closes: `end` is -1 when it is not closed, 0 without front matter. */
function fence(lines: readonly string[]): { open: number; fronted: boolean; end: number } {
  // A BOM or blank lines above the opening `---` do not make the front matter body text.
  const open = lines.findIndex((l) => l.trim() !== '')
  let fronted = open !== -1 && lines[open].trim() === '---'
  // Trailing space on the closing line is fine; an indented `---` is a line of a value block above it.
  let end = fronted ? lines.findIndex((l, i) => i > open && l.trimEnd() === '---') : 0
  // Below the first line a `---` is a markdown rule unless what it fences holds a front matter key.
  if (fronted && open > 0 && (end === -1 || !lines.slice(open + 1, end).some(isKeyLine))) {
    fronted = false
    end = 0
  }
  return { open, fronted, end }
}

/** Top-level tasks of a file without front matter that reads as a list of to-dos, else 0. */
export function fileTasks(text: string, name?: string): number {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  return fence(lines).fronted ? 0 : listTasks(lines, name)
}

/** `text` opted in as a list file: the marker added to its front matter, or a front matter holding only it. */
export function markList(text: string): string {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = text.slice(bom.length).split('\n')
  const { open, fronted, end } = fence(lines.map((l) => l.replace(/\r$/, '')))
  if (!fronted || end === -1) return `${bom}---\n${LIST_MARKER}\n---\n\n${lines.join('\n')}`
  const eol = lines[open].endsWith('\r') ? '\r' : ''
  // A list file's front matter is read from the first line: blank lines above it go.
  return [bom + lines[open], `${LIST_MARKER}${eol}`, ...lines.slice(open + 1)].join('\n')
}

/** The list file new to-dos go to, of a folder's list files: the only one, else `todo-list.md` (any case), else the first by name. */
export const pickList = (names: readonly string[]): string | null =>
  names.find((n) => n.toLowerCase() === 'todo-list.md') ?? [...names].sort()[0] ?? null

/** Whether each line of `lines` is part of a ``` or ~~~ code block; `closed`: only of one that closes. */
function inCode(lines: readonly string[], closed = false): boolean[] {
  let open = ''
  let from = 0
  const code = lines.map((l, i) => {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(l)
    if (open) {
      if (mark && mark[1].startsWith(open) && !mark[2].trim()) open = ''
      return true
    }
    if (!mark || (mark[1][0] === '`' && mark[2].includes('`'))) return false
    open = mark[1]
    from = i
    return true
  })
  return open && closed ? code.map((c, i) => c && i < from) : code
}

/** Index of the first `# heading` of `body` outside ``` and ~~~ code blocks, or -1. */
function headingAt(body: readonly string[]): number {
  const code = inCode(body)
  return body.findIndex((l, i) => !code[i] && /^#\s+\S/.test(l))
}

/** Keys whose values are links. */
const LINK_KEY = /^(links|url|html_url)$/

/** A link as written in a list: without the `url:` of an object item, or a `# comment` after an unquoted link. */
const linkText = (raw: string): string => {
  const v = raw.trim().replace(/^url\s*:\s+/, '')
  // Only a `#` with a space after it: `/h #1` is still read as part of the link.
  const bare = /^([^"'\s].*?)\s+#(\s|$)/.exec(v)?.[1]
  return bare && normalizeLink(bare) ? bare : v
}

/** A `- ` line of a list. */
const ITEM_LINE = /^\s*-\s+/

/** A key's line and the lines below it; `read`: the indexes of those that went into its value. */
type Block = { key: string; lines: string[]; read?: Set<number> }

function readTodoFile(text: string, name: string | undefined, before: boolean): FileTodo | string {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const { open, fronted, end } = fence(lines)
  if (end === -1) return 'missing the --- line that closes the frontmatter'
  if (fronted && lines.slice(open + 1, end).some((l) => /^(<{7}|>{7})( |$)/.test(l))) return 'the frontmatter holds git conflict markers; resolve them first'
  if (!fronted) {
    // Both ends of a conflict: a line of seven `>` alone may be a quote.
    const code = inCode(lines, true)
    if ([/^<{7}( |$)/, /^>{7}( |$)/].every((mark) => lines.some((l, i) => !code[i] && mark.test(l)))) return 'the file holds git conflict markers; resolve them first'
    const tasks = listTasks(lines, name)
    if (tasks) return `holds ${tasks} tasks; add "${LIST_MARKER}" to its front matter to read it as a list, or split it into files`
  }
  // No prototype: a front matter key named `constructor` or `__proto__` is a key like any other.
  const values: Record<string, string> = Object.create(null)
  const lists: Record<string, string[]> = Object.create(null)
  const blocks: Block[] = []
  // The block that indented lines and `- ` items below the current line continue.
  let cur: Block | null = null
  const rawBlock = (l: string): Block => {
    const block = { key: `\0raw${blocks.length}`, lines: [l] }
    values[block.key] = ''
    blocks.push(block)
    return block
  }
  for (const l of lines.slice(open + 1, end)) {
    const item = /^\s+-\s+(.*)$/s.exec(l) ?? (cur && /^-\s+(.*)$/s.exec(l))
    if (item && cur) {
      if (FRONT_KEYS.has(cur.key)) {
        ;(lists[cur.key] ??= []).push(readScalar(LINK_KEY.test(cur.key) ? linkText(item[1]) : item[1]))
      } else {
        try {
          ;(lists[cur.key] ??= []).push(readScalar(item[1]))
        } catch {
          // Unknown key with non-JSON YAML list syntax: keep its lines verbatim in `extra`.
        }
      }
      cur.lines.push(l)
      continue
    }
    const pair = /^([A-Za-z_][\w-]*)\s*:(.*)$/s.exec(l)
    if (!pair) {
      if (cur && /^\s+\S/.test(l)) {
        // An object in a list of links: its `url:` line below the `- ` one is a link too.
        const url = LINK_KEY.test(cur.key) && lists[cur.key] ? /^\s+url\s*:\s+(.+)$/.exec(l) : null
        if (url) {
          lists[cur.key].push(readScalar(linkText(url[1])))
          ;(cur.read ??= new Set()).add(cur.lines.length)
        }
        cur.lines.push(l)
      }
      // A blank line stays inside the block above it (trailing ones are trimmed below).
      else if (cur && l.trim() === '') cur.lines.push('')
      // A column-0 comment is not a key: what is indented below it still belongs to the key above it. It stays in
      // an unknown key's block where it was; below a key Dandori reads, it is kept as a block of its own.
      else if (/^#/.test(l)) {
        if (cur && !FRONT_KEYS.has(cur.key)) cur.lines.push(l)
        else rawBlock(l)
      }
      // Any other column-0 line Dandori does not read (a key with a space) is kept as an unknown key, owning the lines below it.
      else if (l.trim() !== '' && !/^\s/.test(l)) cur = rawBlock(l)
      continue
    }
    const key = pair[1].toLowerCase()
    values[key] = pair[2].trim()
    cur = { key, lines: [l] }
    blocks.push(cur)
  }
  for (const b of blocks) while (b.lines.length > 1 && b.lines[b.lines.length - 1] === '') b.lines.pop()
  // Indented lines under a key without `- ` items continue its value: a value wrapped onto the next
  // line, a `>`/`|` block scalar, a flow list or quoted text that spans lines (what formatters write).
  // An indented `key: value` line under a value that is already complete is a mis-indented key, not a
  // continuation; under an empty value, a block scalar or open quoted text, key-looking text is content.
  for (const b of blocks) {
    if (lists[b.key]) continue
    const head = values[b.key]
    if (closedQuote(head)) continue
    const scalarBlock = /^([>|])[+-]?\d*$/.exec(head)
    const content = scalarBlock !== null || head === '' || /^["']/.test(head)
    const taken = [...b.lines.keys()]
      .slice(1)
      .filter((i) => (content || !/^\s+[A-Za-z_][\w-]*\s*:(\s|$)/.test(b.lines[i])) && !/^(#|$)/.test(b.lines[i].trim()))
    const cont = taken.map((i) => b.lines[i].trim())
    if (!cont.length) continue
    b.read = new Set(taken)
    values[b.key] = scalarBlock ? JSON.stringify(cont.join(scalarBlock[1] === '>' ? ' ' : '\n')) : [head, ...cont].filter(Boolean).join(' ')
  }
  const used = new Set(KNOWN_KEYS)
  /** The first of `names` present; marks it read so it is not kept as unknown. */
  const pick = (...names: string[]): string | undefined => {
    const found = names.find((n) => n in values)
    if (found) used.add(found)
    return found
  }
  /** The keys whose `- ` items are their value. */
  const itemsRead = new Set<string>()
  const list = (name: string | undefined): string[] => {
    if (!name) return []
    const v = values[name] ?? ''
    if (v.startsWith('[')) return readFlow(v)
    if (lists[name]) {
      itemsRead.add(name)
      return lists[name]
    }
    return isNull(v) ? [] : readScalar(LINK_KEY.test(name) ? linkText(v) : v).split(',').map((s) => s.trim()).filter(Boolean)
  }
  const str = (name: string | undefined): string => (name ? readScalar(values[name] ?? '') : '')
  /** Values cut short or not taken, as comments: a write replaces their lines. */
  const cut: string[] = []
  /** A free-text value on one line: an unquoted `~`, `none` or `null` is nothing, a quoted one is that text. */
  const freeText = (name: string, max: number): string => {
    const text = isNull(noComment(values[name] ?? '')) ? '' : str(name).replace(/\s+/g, ' ').trim()
    if (text.length > max) cut.push(`${KEPT_LINE}${name}: ${text}`)
    return text.slice(0, max)
  }
  let body = fronted ? lines.slice(end + 1) : lines
  let title = str('title')
  if (!title) {
    const heading = headingAt(body)
    if (heading !== -1) {
      title = body[heading].replace(/^#\s+/, '').trim()
      body = [...body.slice(0, heading), ...body.slice(heading + 1)]
    } else if (name) title = titleFromName(name)
  }
  // It is printed by the CLI and typed to agents. Line breaks and tabs stay, as they round-trip; the CLI prints one line.
  title = noControls(title)
  if (!title) return fronted ? 'title is missing' : 'missing frontmatter: the file must start with a --- line'
  const statusKey = readStructured(values.status) ? 'status' : 'state'
  const raw = readStructured(statusKey === 'status' ? values.status : values[pick('state') ?? '']).toLowerCase()
  const status = !raw ? 'ready' : isStatus(raw) ? raw : Object.hasOwn(STATE_ALIASES, raw) ? STATE_ALIASES[raw] : undefined
  if (!status) return `${statusKey} must be backlog, ready, doing, review or done, not ${cutText(raw, 80)}; ${STATE_HELP}`
  const level = readStructured(values.priority).toLowerCase()
  const priority: Priority | null = isNull(level) ? null : level === 'medium' ? 'med' : (level as Priority)
  if (priority !== null && !['high', 'med', 'low'].includes(priority)) return `priority must be high, med, low or empty, not ${cutText(level, 80)}`
  const createdKey = pick('created', 'created_at', 'date')
  const completedKey = pick('completed', 'closed_at', 'done_at')
  const created = readDate(createdKey && values[createdKey], createdKey ?? 'created')
  const updated = readDate(values.updated, 'updated')
  const completed = readDate(completedKey && values[completedKey], completedKey ?? 'completed')
  for (const d of [created, updated, completed]) if (typeof d === 'string') return d
  // An until that is not an ISO date stays an unknown key, verbatim, as it was before waits: an old file still reads.
  const untilText = str('until')
  const until = isNull(untilText) ? null : isoTime(untilText)
  if (!isNull(untilText) && !until) used.delete('until')
  /** By optional key read: the comment lines of its block, which stay. */
  const under: Record<string, string[]> = Object.create(null)
  const optional = (key: string): string | null => {
    const mine = blocks.filter((b) => b.key === key)
    if (before || mine.length !== 1) return null
    const [first, ...rest] = mine[0].lines
    const value = rest.every((l) => l === '' || l.startsWith('#')) ? optionalValue(key, first) : null
    if (value) {
      used.add(key)
      under[key] = rest.filter(Boolean)
    }
    return value
  }
  const due = optional('due')
  const repeat = optional('repeat')
  const waitFor = freeText('waiting_for', WAIT_FOR_MAX)
  const blockedBy = str('blocked_by').trim()
  const wait: Wait = {
    ...(waitFor ? { for: waitFor } : {}),
    ...(isNull(blockedBy) ? {} : { by: blockedBy }),
    ...(until ? { until } : {})
  }
  const doneBy = status === 'done' ? freeText('done_by', DONE_BY_MAX) : ''
  const ref = str('ref').toUpperCase()
  if (!isNull(ref) && !REF_PATTERN.test(ref)) cut.push(`${KEPT_LINE}ref: ${values.ref}`)
  const parent = str('parent').toUpperCase()
  // Dandori writes its own heading last, whatever block a person left open above it; in a hand-written file one in a
  // code block is text. Every file and list item Dandori writes names its id or address.
  const code = 'id' in values || 'ref' in values ? [] : inCode(body, true)
  let split = -1
  for (let i = body.length - 1; i >= 0 && split === -1; i--) if (NOTES_HEADING.test(body[i]) && !code[i]) split = i
  const tags = list(pick('labels', 'tags')).map((t) => t.replace(/^#+/, '').trim().toLowerCase())
  const links = [...list('links'), ...list(pick('url')), ...list(pick('html_url'))]
  const createdAt = (created as number | null) ?? 0
  const updatedAt = (updated as number | null) ?? createdAt
  // A value that is no link (a path, a note) is kept under its own key, so a rewrite does not delete it.
  const others = links.filter((l) => l.trim() && !normalizeLink(l))
  // One `links_other:` key: an existing one is read here and written again with the new values.
  const kept = others.length ? list(pick('links_other')) : []
  // Below a key Dandori reads, what did not go into its value is kept as comments: a write drops the key's own lines.
  const unread = (b: Block): string[] =>
    b.lines.flatMap((l, i) => {
      const t = l.trim()
      // A mis-indented key Dandori knows (`  status: doing`) is still left out.
      if (i === 0 || !t || b.read?.has(i) || (itemsRead.has(b.key) && ITEM_LINE.test(l)) || (!lists[b.key] && /^\s/.test(l) && isKeyLine(t))) return []
      return [t.startsWith('#') ? t : `${KEPT_LINE}${t}`]
    })
  const extra = [
    ...blocks.flatMap((b) => (used.has(b.key) ? (under[b.key] ?? unread(b)) : b.lines)),
    ...cut,
    ...(others.length ? ['links_other:', ...[...new Set([...kept, ...others])].map((l) => `  - ${scalar(l)}`)] : [])
  ].join('\n')
  return {
    id: str('id'),
    ref: REF_PATTERN.test(ref) ? ref : '',
    ...(isNull(parent) ? {} : { parent }),
    title,
    status,
    priority,
    tags: [...new Set(tags.filter(Boolean))],
    links: [...new Set(links.flatMap((l) => normalizeLink(l) ?? []))],
    description: trimBlock((split === -1 ? body : body.slice(0, split)).join('\n')),
    notes: split === -1 ? '' : unescapeNotes(trimBlock(body.slice(split + 1).join('\n'))),
    createdAt,
    updatedAt,
    doneAt: status === 'done' ? ((completed as number | null) ?? updatedAt) : null,
    ...(doneBy ? { doneBy } : {}),
    ...(wait.for || wait.by || wait.until ? { wait } : {}),
    ...(due ? { due } : {}),
    ...(repeat ? { repeat } : {}),
    ...(extra ? { extra } : {})
  }
}

/** FNV-1a of the file's content, `updated` and unknown keys left out so changes to those alone don't count. */
export function fileHash(todo: FileTodo): string {
  return textHash(render({ ...todo, updatedAt: 0, extra: undefined }, iso))
}

/** FNV-1a of a text. */
export function textHash(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0
  return hash.toString(16).padStart(8, '0')
}

/** A file's text for `SyncRecord.raw`, line endings aside: git may rewrite those. */
const rawHash = (text: string): string => textHash(text.replace(/\r\n?/g, '\n'))

/**
 * Whether the file still reads as Dandori last wrote or read it; only such a file is deleted. A record without
 * `raw` (from before it) goes by the to-do fields and unknown keys.
 */
export function unchangedFile(path: string, text: string, rec: SyncRecord): boolean {
  if (rec.raw !== undefined) return rawHash(text) === rec.raw
  return readsAs(path, text, rec)
}

/** Whether the file's to-do fields and unknown keys are what `rec` holds, read as now or as before the optional keys. */
/** The keys `serializeTodo` writes for a list item itself; every other front-matter line of one is a word of its line. */
const ITEM_KEYS = new Set(['id', 'ref', 'parent', 'title', 'status', 'priority', 'labels', 'links', 'created', 'updated', 'completed'])

/**
 * `parseTodoFile` for what sits at `path`. A list item keeps every `key:value` word of its line in `extra`, the ones
 * read as fields too (`due`, `repeat`, waiting, done-by): the line is written back from `extra`, so a word lifted out
 * of it would leave the file.
 */
function parseAt(path: string, text: string, before = false): FileTodo | string {
  const parsed = parseTodoFile(text, baseName(path), before)
  if (typeof parsed === 'string' || !inList(path)) return parsed
  const lines = text.split('\n')
  const words = lines.slice(1, lines.indexOf('---', 1)).filter((l) => {
    const key = /^([A-Za-z_][\w-]*)\s*:/.exec(l)?.[1]
    return key !== undefined && !ITEM_KEYS.has(key)
  })
  return words.length ? { ...parsed, extra: words.join('\n') } : parsed
}

function readsAs(path: string, text: string, rec: SyncRecord): boolean {
  return [false, true].some((before) => {
    const parsed = parseAt(path, text, before)
    return typeof parsed !== 'string' && fileHash(viewAt(path, parsed)) === rec.hash && (parsed.extra ?? '') === (rec.extra ?? '')
  })
}

/** The to-do's fields a person edits in Dandori; address, id and dates left out. */
const keptHash = (todo: FileTodo): string => fileHash({ ...todo, id: '', ref: '', createdAt: 0, doneAt: null })

const inList = (path: string): boolean => splitListPath(path) !== null

const DAY = 86_400_000
/**
 * The day a list writes for `ms`, as its UTC midnight: a list holds dates as YYYY-MM-DD. It is your day on the clock
 * here; a time that already is a UTC midnight was read from such a date, and keeps it.
 */
export const dayOf = (ms: number): number => {
  if (ms % DAY === 0) return ms
  const at = new Date(ms)
  return Date.UTC(at.getFullYear(), at.getMonth(), at.getDate())
}

/**
 * What a list item holds of a to-do: no id; the completion day; no creation date (a line may not have one);
 * a `---` line reads back as `***`; wait, done-by, due and repeat are left out (`asHeld` keeps them).
 */
const listView = <T extends FileTodo>({ wait: _w, doneBy: _d, due: _u, repeat: _r, ...todo }: T): T => ({
  ...(todo as unknown as T),
  id: '',
  createdAt: 0,
  updatedAt: 0,
  doneAt: todo.doneAt ? dayOf(todo.doneAt) : null,
  description: todo.description.replace(/\r\n?/g, '\n').replace(/^---$/gm, '***'),
  notes: todo.notes.replace(/\r\n?/g, '\n').replace(/^---$/gm, '***')
})

/** `todo` as the file at `path` holds it, without the fields a list line holds as words: what a list record's `hash` covers. */
export const viewAt = <T extends FileTodo>(path: string, todo: T): T => (inList(path) ? listView(todo) : todo)

/** `todo` with everything the file at `path` holds, a list line's field words too. */
const asHeld = <T extends FileTodo>(path: string, todo: T): T => {
  if (!inList(path)) return todo
  const { wait, doneBy, due, repeat } = todo
  return { ...listView(todo), ...(wait ? { wait } : {}), ...(doneBy ? { doneBy } : {}), ...(due ? { due } : {}), ...(repeat ? { repeat } : {}) }
}

/** The fields a list line holds as `key:value` words, by the key a to-do file writes them under. */
const LINE_KEYS = ['due', 'repeat', 'waiting_for', 'blocked_by', 'until', 'done_by'] as const
type LineKey = (typeof LINE_KEYS)[number]

const valueOf = (todo: FileTodo, key: LineKey): string | undefined =>
  ({ due: todo.due, repeat: todo.repeat, waiting_for: todo.wait?.for, blocked_by: todo.wait?.by, until: todo.wait?.until, done_by: todo.doneBy })[key]

const isKey = (line: string, key: LineKey): boolean => line.startsWith(`${key}:`)
const linesOf = (extra: string | undefined): string[] => (extra ? extra.split('\n') : [])
const wordsOf = (extra: string | undefined, key: LineKey): string => linesOf(extra).filter((l) => isKey(l, key)).join('\n')

const readWords = (words: string): FileTodo | string => parseTodoFile(`---\ntitle: x\nstatus: done\n${words}\n---\n`)

/** The value a key's words give a to-do, read as a file reads them; undefined when they give none. */
function readWord(key: LineKey, words: string): string | undefined {
  if (!words) return undefined
  const parsed = readWords(words)
  const value = typeof parsed === 'string' ? undefined : valueOf(parsed, key)
  // A list line's word never says `~`, `none` or `null`, quoted or not: that value stays in Dandori.
  return value === undefined || isNull(value) ? undefined : value
}

const sameWord = (key: LineKey, a: string | undefined, b: string | undefined): boolean => {
  if (a === undefined || b === undefined) return false
  if (key === 'blocked_by') return a.toUpperCase() === b.toUpperCase()
  return key === 'until' ? Date.parse(a) === Date.parse(b) : a === b
}

/** A value as a line's word holds it: quoted when it would not read back as one plain word. */
const wordValue = (value: string): string =>
  /^[^\s"'\\#][^\s"'\\]*$/.test(value) &&!/^(null|~|none)$/i.test(value) && !normalizeLink(value) ? value : JSON.stringify(value)

/**
 * A list line's `key:value` lines brought to `todo`'s fields: each value's word added or replaced (words that give no
 * value, or that the line never held the value under, are renamed `was_<key>`), a word that already gives it kept as written, and a word whose value is gone dropped
 * only when the line held it (`held`). For a value no word can say, a word giving another is renamed too. `fields`: the keys the line holds after that.
 */
export function lineWords(extra: string | undefined, held: readonly string[] | undefined, todo: FileTodo): { extra?: string; fields?: string[] } {
  let lines = linesOf(extra)
  const fields: LineKey[] = []
  for (const key of LINE_KEYS) {
    const words = wordsOf(lines.join('\n'), key)
    const value = valueOf(todo, key)
    const read = readWord(key, words)
    if (value === undefined) {
      if (held?.includes(key) && read !== undefined) lines = lines.filter((l) => !isKey(l, key))
      continue
    }
    const word = `${key}: ${wordValue(value)}`
    if (!sameWord(key, read, value) && readWord(key, word) === undefined) {
      // A word cannot say it (`none`): it stays in Dandori, and an old word no longer reads as current.
      if (read !== undefined) lines = lines.map((l) => (isKey(l, key) ? `was_${l}` : l))
      continue
    }
    fields.push(key)
    if (sameWord(key, read, value)) continue
    const at = lines.findIndex((l) => isKey(l, key))
    if (at < 0) lines.push(word)
    else {
      lines = lines.flatMap((l, i) => {
        if (!isKey(l, key)) return [l]
        // A word the line never held the to-do's value under may be all that is left of what it says: renamed, not lost.
        const old = read === undefined || !held?.includes(key) ? [`was_${l}`] : []
        return i === at ? [...old, word] : old
      })
    }
  }
  return { ...(lines.length ? { extra: lines.join('\n') } : {}), ...(fields.length ? { fields } : {}) }
}

/** The keys whose word holds `todo`'s value, or held it and is still as `rec` had it. */
const heldWords = (extra: string | undefined, rec: SyncRecord | undefined, todo: FileTodo): string[] =>
  LINE_KEYS.filter((key) => {
    const words = wordsOf(extra, key)
    if (!words) return false
    return sameWord(key, readWord(key, words), valueOf(todo, key)) || (rec?.fields?.includes(key) === true && words === wordsOf(rec.extra, key))
  })

/**
 * Whether `todo` holds a value its list line (`line`, the words read now) does not have yet, under a key that counts:
 * one the line held, or one whose words changed on the line too. A value from before the line could hold it is no change.
 */
function unwritten(rec: SyncRecord, line: string | undefined, todo: FileTodo): boolean {
  const { extra } = lineWords(rec.extra, rec.fields, todo)
  return LINE_KEYS.some((key) => {
    const was = wordsOf(rec.extra, key)
    return wordsOf(extra, key) !== was && (rec.fields?.includes(key) === true || wordsOf(line, key) !== was)
  })
}

/**
 * A list item as read, its field words resolved against its to-do: a changed word sets the field; one removed after the
 * line held it clears it; a word unchanged since `rec`, one that gives no value, or one never there leaves the to-do's.
 */
function overLine(line: FileTodo, todo: FileTodo, rec: SyncRecord | undefined): FileTodo {
  const take = (key: LineKey): string | undefined => {
    const read = valueOf(line, key)
    // Ticked on the line: its `done_by:` word now counts.
    if (key === 'done_by' && todo.status !== 'done' && read !== undefined) return read
    const words = wordsOf(line.extra, key)
    const mine = valueOf(todo, key)
    if (rec && words === wordsOf(rec.extra, key)) return mine
    if (words) return read ?? mine
    return rec?.fields?.includes(key) ? undefined : mine
  }
  const [due, repeat, waitFor, by, until, doneBy] = LINE_KEYS.map(take)
  const wait: Wait = { ...(waitFor ? { for: waitFor } : {}), ...(by ? { by } : {}), ...(until ? { until } : {}) }
  const { wait: _w, doneBy: _d, due: _u, repeat: _r, ...rest } = line
  return {
    ...rest,
    ...(wait.for || wait.by || wait.until ? { wait } : {}),
    ...(doneBy && line.status === 'done' ? { doneBy } : {}),
    ...(due ? { due } : {}),
    ...(repeat ? { repeat } : {})
  }
}

/**
 * A list line's words as its to-do's own file takes them: a word for a value the file writes as a field goes, and one it
 * would read back as a value the to-do does not have is dropped when the line held it, else renamed `was_<key>`.
 */
export function ownFileWords(extra: string | undefined, held: readonly string[] | undefined, todo: FileTodo): string | undefined {
  const lines = linesOf(extra).flatMap((l) => {
    const key = LINE_KEYS.find((k) => isKey(l, k))
    if (!key) return [l]
    const read = readWord(key, wordsOf(extra, key))
    const value = valueOf(todo, key)
    if (value !== undefined) {
      if (!sameWord(key, read, value)) return [`was_${l}`]
      // Longer than its field may be: the whole of it stays, as a file read with it keeps it.
      const parsed = readWords(l)
      return typeof parsed !== 'string' && parsed.extra ? [`${KEPT_LINE}${l}`] : []
    }
    if (read === undefined) return [l]
    return held?.includes(key) ? [] : [`was_${l}`]
  })
  return lines.length ? lines.join('\n') : undefined
}

export function parseSynced(value: unknown): Synced {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([path, r]): [string, SyncRecord][] => {
      const rec = r as Partial<SyncRecord> | null
      if (typeof rec?.id !== 'string' || typeof rec.hash !== 'string' || typeof rec.project !== 'string') return []
      const base: SyncRecord = { id: rec.id, hash: rec.hash, project: rec.project }
      if (typeof rec.extra === 'string' && rec.extra) base.extra = rec.extra
      if (typeof rec.kept === 'string') base.kept = rec.kept
      if (typeof rec.raw === 'string') base.raw = rec.raw
      if (rec.left === true) base.left = true
      if (rec.moved === true) base.moved = true
      if (typeof rec.lines === 'string') base.lines = rec.lines
      if (Array.isArray(rec.fields)) base.fields = rec.fields.filter((f): f is string => typeof f === 'string')
      if (rec.ignored === true) base.ignored = true
      if (rec.unstored === true) base.unstored = true
      if (typeof rec.local === 'object' && rec.local !== null) {
        const [todo] = parseTodos([{ ...rec.local, id: rec.id, title: 'x' }])
        if (todo) base.local = { sessions: todo.sessions, ...(todo.codeFolder ? { codeFolder: todo.codeFolder } : {}), ...(todo.createdBy ? { createdBy: todo.createdBy } : {}) }
      }
      if (typeof rec.ref === 'string' && REF_PATTERN.test(rec.ref)) base.ref = rec.ref
      const { parent, by } = (rec.orphan ?? {}) as { parent?: unknown; by?: unknown }
      if (typeof parent === 'string' || typeof by === 'string') base.orphan = { ...(typeof parent === 'string' ? { parent } : {}), ...(typeof by === 'string' ? { by } : {}) }
      return [[path, base]]
    })
  )
}

const withExtra = (rec: SyncRecord, extra: string | undefined): SyncRecord => {
  const { extra: _old, ...rest } = rec
  return extra ? { ...rest, extra } : rest
}
const withFields = (rec: SyncRecord, fields: string[] | undefined): SyncRecord => {
  const { fields: _old, ...rest } = rec
  return fields?.length ? { ...rest, fields } : rest
}

const withOrphan = (rec: SyncRecord, orphan: SyncRecord['orphan']): SyncRecord => {
  const { orphan: _old, ...rest } = rec
  return orphan?.parent || orphan?.by ? { ...rest, orphan } : rest
}

/** `view` with the parent and blocker its file names that have not arrived yet, so a write keeps those lines. */
const awaiting = <T extends FileTodo>(view: T, rec: SyncRecord | undefined): T => {
  if (!rec?.orphan || rec.id !== view.id) return view
  const { parent, by } = rec.orphan
  return { ...view, ...(parent && !view.parent ? { parent } : {}), ...(by && !view.wait?.by ? { wait: { ...view.wait, by } } : {}) }
}

/**
 * A file kept whose text never reached a to-do (`raw` empty): it may hold a person's edit or just an old copy, so it
 * is never its to-do's file again; it is read only once it is newer than its to-do.
 */
export const isHeld = (rec: SyncRecord): boolean => rec.left === true && rec.raw === ''

/** The recorded file of to-do `id` in `dir`, if any; a held file is not one. */
export function pathOf(synced: Synced, id: string, dir: string): string | undefined {
  const d = dirKey(dir)
  return Object.keys(synced).find((path) => synced[path].id === id && dirKey(dirOf(path)) === d && !isHeld(synced[path]))
}

/** `pathOf` for many lookups: one walk of the records, the first of an id in a folder winning. */
export function pathIndex(synced: Synced): (id: string, dir: string) => string | undefined {
  const paths = new Map<string, string>()
  for (const path of Object.keys(synced)) {
    if (isHeld(synced[path])) continue
    const entry = `${synced[path].id}\n${dirKey(dirOf(path))}`
    if (!paths.has(entry)) paths.set(entry, path)
  }
  return (id, dir) => paths.get(`${id}\n${dirKey(dir)}`)
}

/**
 * `synced` with each renamed file's record moved along: a record whose file is gone, or now holds another to-do, goes
 * to a file of the same folder that holds its id. A left file's record stays where it is.
 */
export function followRenames(synced: Synced, files: readonly { path: string; text: string }[]): Synced {
  /** By path: the id each file holds, empty when it has none or does not parse. */
  const ids = new Map<string, string>()
  const idsByKey = new Map<string, string>()
  const texts = new Map(files.map((file) => [file.path, file.text]))
  for (const file of files) {
    if (isSkippedFile(baseName(file.path))) continue
    const parsed = parseTodoFile(file.text, baseName(file.path))
    const id = typeof parsed === 'string' ? '' : parsed.id
    ids.set(file.path, id)
    if (!idsByKey.has(pathKey(file.path))) idsByKey.set(pathKey(file.path), id)
  }
  const syncedByKey = new Map<string, SyncRecord>()
  for (const [path, rec] of Object.entries(synced)) {
    if (!isGone(path) && !syncedByKey.has(pathKey(path))) syncedByKey.set(pathKey(path), rec)
  }
  /** New path to old. */
  const moves = new Map<string, string>()
  for (const [path, rec] of Object.entries(synced)) {
    const holds = ids.get(path) ?? idsByKey.get(pathKey(path))
    // A list item is no file of its own: its record is not moved.
    if (rec.left || inList(path) || holds === '' || holds === rec.id) continue
    const fromDir = dirKey(dirOf(path))
    for (const [to, id] of ids) {
      const target = synced[to] ?? syncedByKey.get(pathKey(to))
      if (id !== rec.id || dirKey(dirOf(to)) !== fromDir || moves.has(to) || target?.left || target?.id === id) continue
      moves.set(to, path)
      break
    }
    // No id to go by: a renamed file is the one without a record that still reads word for word.
    if (holds !== undefined || !rec.raw) continue
    for (const [to, id] of ids) {
      if (id || dirKey(dirOf(to)) !== fromDir || moves.has(to) || synced[to] || syncedByKey.has(pathKey(to)) || rawHash(texts.get(to)!) !== rec.raw) continue
      moves.set(to, path)
      break
    }
  }
  if (moves.size === 0) return synced
  const next = { ...synced }
  for (const from of moves.values()) delete next[from]
  // A file that is not the one Dandori wrote may be an old copy: marked, so the Refresh that reads it, however much
  // later, still saves the to-do's side.
  for (const [to, from] of moves) next[to] = unchangedFile(to, texts.get(to)!, synced[from]) ? synced[from] : { ...synced[from], moved: true }
  return next
}

/** How many records of vanished files are kept that hold no session or code folder, only who the to-do was. */
const VANISHED_MAX = 1000

/**
 * `synced` after a write removed the files and items at `removed`, recorded in `before`: a to-do that lives on with no
 * file keeps its unknown lines for its next one, and they are dropped once it has that.
 */
export function retire(synced: Synced, before: Synced, removed: readonly string[], todos: readonly Todo[]): Synced {
  const ids = new Set(todos.map((t) => t.id))
  const filed = new Set(Object.entries(synced).flatMap(([path, rec]) => (isGone(path) ? [] : [rec.id])))
  // One with `local` is of a to-do whose file vanished, which may come back: it goes once the to-do lives again (Restore).
  // Else it is kept only while the to-do lives.
  const next = Object.fromEntries(Object.entries(synced).filter(([path, rec]) => !isGone(path) || (rec.local !== undefined ? !ids.has(rec.id) : !filed.has(rec.id) && ids.has(rec.id))))
  const bare = Object.keys(next).filter((path) => isGone(path) && next[path].local && !next[path].local.sessions.length && !next[path].local.codeFolder && !next[path].local.createdBy)
  for (const path of bare.slice(0, -VANISHED_MAX)) delete next[path]
  for (const path of removed) {
    const rec = before[path]
    if (!rec?.extra || synced[path] || !ids.has(rec.id) || filed.has(rec.id)) continue
    const { id, project, extra, fields } = rec
    next[`${GONE}${path}`] = { id, hash: '', project, left: true, extra, ...(fields ? { fields } : {}) }
  }
  return next
}

/** A project renamed: its records follow it. */
export const renameSynced = (synced: Synced, from: string, to: string): Synced =>
  Object.fromEntries(
    Object.entries(synced).map(([path, rec]) => [path, rec.project === from.toLowerCase() ? { ...rec, project: to.toLowerCase() } : rec])
  )

/**
 * A project disconnected or deleted: its records go, its files stay; a kept file's record stays too, to say what it is.
 * A file Dandori never wrote may hold no id: whose it is stays noted, so it is not a second to-do when it is read again.
 */
export const dropSynced = (synced: Synced, project: string): Synced =>
  Object.fromEntries(
    Object.entries(synced).flatMap(([path, rec]): [string, SyncRecord][] => {
      if (rec.project !== project.toLowerCase() || rec.left) return [[path, rec]]
      if (rec.kept === undefined || !rec.raw || inList(path)) return []
      return [[`${GONE}${path}`, { id: rec.id, hash: '', project: rec.project, left: true, raw: rec.raw, kept: rec.kept }]]
    })
  )

/** The folder for a project's files: its main checkout, else the worktree on main or master, else the first. */
export function pickFolder(candidates: readonly { path: string; branch: string | null; primary: boolean }[]): string | null {
  const pick =
    candidates.find((c) => c.primary) ?? candidates.find((c) => c.branch === 'main' || c.branch === 'master') ?? candidates[0]
  return pick?.path ?? null
}

/** Connected projects only, by lower-case name: `root` is the repo's checkout (main first), `dir` the absolute folder. */
export type Folders = ReadonlyMap<string, { name: string; root: string; dir: string }>

/** A local checkout of a workspace's repo (`project`, as `workspace.list` names it). */
export type Checkout = { project: string; path: string; branch: string | null; primary: boolean }

const byRepo = (checkouts: readonly Checkout[]): Map<string, Checkout[]> => {
  const map = new Map<string, Checkout[]>()
  for (const c of checkouts) {
    const key = repoKey(c.project)
    map.set(key, [...(map.get(key) ?? []), c])
  }
  return map
}

export function resolveFolders(projects: readonly Project[], checkouts: readonly Checkout[]): Folders {
  const repos = byRepo(checkouts)
  const map = new Map<string, { name: string; root: string; dir: string }>()
  for (const p of projects) {
    if (!isConnected(p)) continue
    const root = pickFolder(repos.get(repoKey(p.repo)) ?? [])
    if (root) map.set(p.name.toLowerCase(), { name: p.name, root, dir: `${trimDir(root)}/${p.folder}` })
  }
  return map
}

/**
 * Each project the old storage mode synced becomes connected to its old folder, `.dandori/todos` under the earlier name, with its repo pinned
 * (its linked repo, else the repo named like it unless another project links that repo); a project
 * with records but no checkout open keeps them, connected by its linked or guessed repo.
 */
export function migrateToFolders(projects: readonly Project[], synced: Synced, checkouts: readonly Checkout[]): Project[] {
  const repos = byRepo(checkouts)
  const linked = new Set(projects.flatMap((p) => (p.repo ? [repoKey(p.repo)] : [])))
  const recorded = new Set(Object.values(synced).map((r) => r.project))
  /** The old rules: the repo each project's files lived in, as `workspace.list` names it. */
  const legacyRepo = (p: Project): string | null => {
    const repo = p.repo ? repoKey(p.repo) : linked.has(p.name.toLowerCase()) ? null : p.name.toLowerCase()
    const list = repo ? repos.get(repo) : undefined
    return list && pickFolder(list) ? (p.repo ?? list[0].project) : null
  }
  return projects.map((p) => {
    if (isConnected(p)) return p
    const repo = legacyRepo(p) ?? (recorded.has(p.name.toLowerCase()) ? (p.repo ?? p.name) : null)
    return repo ? { ...p, repo, folder: LEGACY_TODO_DIR } : p
  })
}

const WAIT_KEYS: Record<keyof Wait, string> = { for: 'waiting_for', by: 'blocked_by', until: 'until' }

/** How a line starts that keeps a value Dandori could not read, once its key was set in Dandori. */
const KEPT_LINE = '# was '

const KEY_LINE = /^([A-Za-z_][\w-]*)\s*:/
/** An indented or list line, which continues the key above it. */
const CONTINUES = /^(\s+\S|-\s)/

/**
 * `extra` without the lines of each wait key whose part is set, and of `done_by` when `doneBy` is (the field wins over an old
 * unknown line of that name, such as `until: next sprint`); a key's lines are its own line and the indented or list lines under it.
 * An optional key that is set drops an old line Dandori can read, and turns any other into a comment, so it is not lost.
 * Every other line stays as it is.
 */
export function withoutSetKeys(extra: string | undefined, todo: Pick<Todo, 'wait' | 'doneBy' | 'due' | 'repeat'>): string | undefined {
  const wait = todo.wait ?? {}
  const drop = new Set([
    ...Object.entries(WAIT_KEYS).flatMap(([part, key]) => (wait[part as keyof Wait] ? [key] : [])),
    ...(todo.doneBy ? ['done_by'] : [])
  ])
  const set = new Set(Object.keys(OPTIONAL_KEYS).filter((key) => todo[key as keyof typeof todo]))
  if (!extra || (drop.size === 0 && set.size === 0)) return extra
  const lines = extra.split('\n')
  /** For each line, the index of the key line it is part of; null for a line of its own. */
  let above: number | null = null
  const owner = lines.map((l, i): number | null => {
    if (KEY_LINE.test(l)) return (above = i)
    if (CONTINUES.test(l)) return above
    // A blank line is part of a key only when the key goes on below it.
    if (l.trim() === '') return CONTINUES.test(lines.slice(i + 1).find((n) => n.trim() !== '') ?? '') ? above : null
    // A column-0 comment leaves what is indented below it with the key; any other line ends the key.
    if (!l.startsWith('#')) above = null
    return null
  })
  const keyOf = (l: string): string => KEY_LINE.exec(l)![1].toLowerCase()
  const keys = lines.filter((l) => KEY_LINE.test(l)).map(keyOf)
  const kept = lines.flatMap((l, i) => {
    const at = owner[i]
    if (at === null) return [l]
    const key = keyOf(lines[at])
    if (drop.has(key)) return []
    if (!set.has(key)) return [l]
    // Readable as the parser has it: the key once, on one line, in the form Dandori writes.
    const readable = keys.filter((k) => k === key).length === 1 && owner.filter((o) => o === at).length === 1 && optionalValue(key, l) !== null
    if (readable) return []
    return l.trim() === '' ? [l] : [`${KEPT_LINE}${l}`]
  })
  return kept.join('\n') || undefined
}
/** A file to write: its path (a list item's `listPath`), its to-do with the parent's address, its text and its record. */
export type FileWrite = { path: string; todo: Todo & { parent: string | null }; text: string; record: SyncRecord }

/**
 * Files to write (changed since last written) and to delete. A to-do keeps its recorded file in its
 * project's folder; a new one gets an item in the folder's list file (`lists`, by folder) when it has one,
 * else `<REF>.md`, or `<REF>-2.md` and so on when `taken` (paths present in the folders) or another record
 * holds that name. A kept file is written only once its to-do changed in Dandori. Deleted: files of to-dos
 * gone (but not with their file, in another worktree) or moved to another project, only in connected folders; a
 * project not connected for now keeps its files. A list item's `text` is empty: the worker patches it into its list. `listFiles`: the files that are lists now.
 */
export function planWrites(
  todos: readonly Todo[],
  folders: Folders,
  synced: Synced,
  taken: ReadonlySet<string>,
  lists: ReadonlyMap<string, string> = new Map(),
  listFiles: ReadonlySet<string> = new Set(lists.values())
): { write: FileWrite[]; remove: string[] } {
  const desired = new Map<string, Todo & { parent: string | null }>()
  const desiredKeys = new Set<string>()
  const claimed = new Set(Object.keys(synced))
  const claimedKeys = new Set(Object.keys(synced).map(pathKey))
  /** File names in use, without case: Windows and macOS take `web-1.md` and `WEB-1.md` for one file. */
  const used = new Set([...taken, ...claimed].map((path) => pathKey(path).toLowerCase()))
  const byId = new Map(todos.map((t) => [t.id, t]))
  const listFileByKey = new Map([...listFiles].map((file) => [pathKey(file), file]))
  const listByDir = new Map([...lists].map(([dir, file]) => [dirKey(dir), file]))
  /** By the id a ticked recurring list item gives its next one: the list that one goes into. */
  const followsIn = new Map(
    Object.entries(synced).flatMap(([path, rec]): [string, string][] => {
      const at = splitListPath(path)
      const listFile = at ? (listFiles.has(at.file) ? at.file : listFileByKey.get(pathKey(at.file))) : undefined
      return listFile ? [[nextId(rec.id, byId.get(rec.id)?.due), listFile]] : []
    })
  )
  const recordedPath = pathIndex(synced)
  for (const t of todos) {
    const folder = t.project && t.ref ? folders.get(t.project.toLowerCase()) : undefined
    if (!folder) continue
    let path = recordedPath(t.id, folder.dir)
    const after = followsIn.get(t.id)
    let list = path ? undefined : after !== undefined && dirKey(dirOf(after)) === dirKey(folder.dir) ? after : (lists.get(folder.dir) ?? listByDir.get(dirKey(folder.dir)))
    // Keys or a label a list line cannot hold (moved here from a file of its own): it gets a file, so none is lost.
    if (list && (t.tags.some((tag) => !cleanTag(tag)) || !fitsLine(lineWords(Object.values(synced).find((r) => r.id === t.id && r.extra)?.extra, undefined, t).extra))) list = undefined
    const item = list && listPath(list, t.ref)
    if (item && !claimedKeys.has(pathKey(item)) && !desiredKeys.has(pathKey(item))) path = item
    if (!path) {
      const base = todoPath(folder.dir, t.ref).slice(0, -3)
      for (let n = 1; !path; n++) {
        const candidate = n === 1 ? `${base}.md` : `${base}-${n}.md`
        if (!used.has(pathKey(candidate).toLowerCase())) path = candidate
      }
    }
    used.add(pathKey(path).toLowerCase())
    desired.set(path, awaiting(fileView(todos, t), synced[path]))
    desiredKeys.add(pathKey(path))
  }
  /** The record whose unknown lines or words `path` takes over, with where it is. */
  const sourceOf = (path: string, id: string): [string, SyncRecord] | undefined =>
    synced[path]?.id === id ? [path, synced[path]] : Object.entries(synced).find(([, r]) => r.id === id && r.extra)
  const write = [...desired].flatMap(([path, todo]) => {
    const view = viewAt(path, todo)
    const hash = fileHash(view)
    const rec = synced[path]
    const same = rec?.id === todo.id
    // A file named in `.dandoriignore` is left as it is.
    if (same && rec.ignored) return []
    if (same && rec.kept === keptHash(asHeld(path, todo))) return []
    // What of a parent or blocker still missing the written file names.
    const waiting = same ? rec.orphan : undefined
    const named = waiting && { ...(waiting.parent && view.parent === waiting.parent ? { parent: waiting.parent } : {}), ...(waiting.by && view.wait?.by === waiting.by ? { by: waiting.by } : {}) }
    const project = todo.project!.toLowerCase()
    const [from, source] = sourceOf(path, todo.id) ?? []
    if (inList(path)) {
      const words = lineWords(source?.extra, source?.fields, todo)
      if (same && rec.hash === hash && words.extra === rec.extra) return []
      return [{ path, todo, text: '', record: withOrphan(withFields(withExtra({ id: todo.id, hash, project }, words.extra), words.fields), named) }]
    }
    if (same && rec.hash === hash) return []
    const extra = withoutSetKeys(from && inList(from) ? ownFileWords(source!.extra, source!.fields, todo) : source?.extra, todo)
    const text = serializeTodo({ ...todo, extra })
    const record = withOrphan(withExtra({ id: todo.id, hash, project, raw: rawHash(text) }, extra), named)
    return [{ path, todo, text, record }]
  })
  const away = wentWithFile(synced)
  const remove = Object.entries(synced)
    .filter(([path, rec]) => {
      const folder = folders.get(rec.project)
      if (isGone(path) || rec.ignored || desired.has(path) || desiredKeys.has(pathKey(path)) || !folder || dirKey(folder.dir) !== dirKey(dirOf(path))) return false
      const todo = byId.get(rec.id)
      if (!todo && away.has(rec.id)) return false
      return !todo || todo.project?.toLowerCase() !== rec.project
    })
    .map(([path]) => path)
  return { write, remove }
}

/**
 * Why not to overwrite `existing` (at `path`) with `todo`: `unparseable` (a person's half-edited work), `other` (it
 * holds another to-do; Refresh imports it), `changed` (changed since last synced, whatever its `updated` says;
 * Refresh reads it first); null to write. A missing file is written again, and one that already holds `todo` may be.
 */
export function writeRefusal(existing: string | null, todo: FileTodo, rec: SyncRecord | undefined, path = ''): 'unparseable' | 'other' | 'changed' | null {
  if (existing === null) return null
  const parsed = parseTodoFile(existing, baseName(path))
  if (typeof parsed === 'string') return 'unparseable'
  // Another to-do's text: written over only once Refresh has saved it in a copy (it leaves `hash` empty).
  if (parsed.id && parsed.id !== todo.id) return rec?.id === todo.id && rec.hash === '' && unchangedFile(path, existing, rec) ? null : 'other'
  if (rec?.id === todo.id && unchangedFile(path, existing, rec)) return null
  return fileHash(parsed) === fileHash(todo) && (!parsed.extra || parsed.extra === rec?.extra) ? null : 'changed'
}

export const shouldWrite = (existing: string | null, todo: FileTodo, rec: SyncRecord | undefined, path = ''): boolean =>
  writeRefusal(existing, todo, rec, path) === null

/** `tasks`: a file without front matter that holds several, reported instead of read. `kept`, only when there is something to say: files that stayed after their to-do was deleted or moved, and copies saved. */
export type RefreshSummary = {
  added: number
  updated: number
  removed: number
  errors: { file: string; error: string; tasks?: number }[]
  kept?: { file: string; note: string }[]
}

/** A list item's problem is its list file's, led by the item's key. */
const errorAt = (path: string, error: string): { file: string; error: string } => {
  const at = splitListPath(path)
  return at ? { file: at.file, error: `${at.key}: ${error}` } : { file: path, error }
}

/** The to-do's fields, as `name "value"`, that `file` holds differently; an empty value loses nothing. */
function replacedValues(todo: FileTodo, file: FileTodo): string {
  const fields = ['title', 'status', 'priority', 'tags', 'links', 'description', 'notes', 'parent', 'wait', 'doneBy', 'due', 'repeat'] as const
  const shown = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v !== null ? Object.values(v).join(', ') : String(v ?? ''))
  return fields.flatMap((f) => (shown(todo[f]) && shown(todo[f]) !== shown(file[f]) ? [`${f} "${shown(todo[f])}"`] : [])).join(', ')
}

/**
 * Merges the files read from `dirs`: new ones become to-dos, changed ones update theirs (both
 * changed: newest `updated` wins, or the file when Dandori did not change a kept one), and synced files
 * now missing remove their to-dos; a renamed one keeps its record. A file read without a record is kept (no write
 * until a Dandori edit), unless Dandori just created it (`created`). `copies`: where both sides changed, the text of the
 * side that lost, to be saved before anything is written; `_` names, so never read back. List items come as files at
 * `listPath(file, key)`: one changed in its list since last synced wins (a list has no `updated`); wait, done-by, due
 * and repeat follow their words (`overLine`); one without a record takes the to-do of its address that no file read holds. `held`: list files with lines that did not read, whose missing items
 * stay. `protect`: paths whose to-dos and records stay while missing (an item whose line does not read). `force`:
 * paths whose file wins whatever its `updated` says (read just before a write, so nothing is overwritten).
 */
export function mergeFiles(
  todos: readonly Todo[],
  files: readonly { path: string; project: string; text: string }[],
  dirs: readonly string[],
  stored: Synced,
  now: number,
  newId: () => string,
  created: ReadonlySet<string> = new Set(),
  held: ReadonlySet<string> = new Set(),
  protect: ReadonlySet<string> = new Set(),
  force: ReadonlySet<string> = new Set(),
  ignored: ReadonlySet<string> = new Set()
): { todos: Todo[]; synced: Synced; summary: RefreshSummary; copies: { path: string; text: string; from: string }[] } {
  const synced = followRenames(stored, files)
  let next = [...todos]
  const copies: { path: string; text: string; from: string }[] = []
  /** Queues `text` to be saved beside `path`; returns the copy's name, the same for the same text. */
  const saveCopy = (path: string, ref: string, text: string): string => {
    const name = `_${ref}-${textHash(text)}.md`
    copies.push({ path: `${dirOf(path)}/${name}`, text, from: path })
    return name
  }
  const nextSynced = { ...synced }
  const summary: RefreshSummary = { added: 0, updated: 0, removed: 0, errors: [] }
  const seenIds = new Set<string>()
  /** To-dos added from files in this pass. */
  const arrived = new Set<string>()
  const away = wentWithFile(synced)
  const dirKeys = new Set(dirs.map(dirKey))
  const protectKeys = new Set([...protect].map(pathKey))
  const heldKeys = new Set([...held].map(pathKey))
  const ignoredKeys = new Set([...ignored].map(pathKey))
  const createdKeys = new Set([...created].map(pathKey))
  const forceKeys = new Set([...force].map(pathKey))
  const syncedEntry = new Map<string, [string, SyncRecord]>()
  const goneEntry = new Map<string, [string, SyncRecord]>()
  for (const [path, rec] of Object.entries(synced)) {
    if (isGone(path)) {
      const k = pathKey(path.slice(GONE.length))
      if (!goneEntry.has(k)) goneEntry.set(k, [path, rec])
    } else {
      const k = pathKey(path)
      if (!syncedEntry.has(k)) syncedEntry.set(k, [path, rec])
    }
  }
  const findSynced = (path: string): [string, SyncRecord] | undefined =>
    Object.hasOwn(synced, path) ? [path, synced[path]] : syncedEntry.get(pathKey(path))
  const findGone = (path: string): [string, SyncRecord] | undefined => {
    const exact = `${GONE}${path}`
    return Object.hasOwn(synced, exact) ? [exact, synced[exact]] : goneEntry.get(pathKey(path))
  }
  const setSynced = (path: string, value: SyncRecord, oldKey?: string): void => {
    if (oldKey && oldKey !== path) delete nextSynced[oldKey]
    nextSynced[path] = value
  }
  /** By to-do id: the folder and project of each file or list item on record. */
  const places = new Map<string, { dir: string; project: string }[]>()
  for (const [path, rec] of Object.entries(synced)) {
    if (!isGone(path)) places.set(rec.id, [...(places.get(rec.id) ?? []), { dir: dirKey(dirOf(path)), project: rec.project }])
  }
  /** Whether to-do `id` has a file or list item on record other than `file`; one in another worktree of its project does not count. */
  const filed = (id: string, file: { path: string; project: string }): boolean =>
    places.get(id)?.some((at) => at.dir === dirKey(dirOf(file.path)) || at.project !== file.project.toLowerCase()) ?? false
  /** Parent addresses to resolve once every file is in. */
  const parents: { id: string; file: string; ref: string | null }[] = []
  /** Blocker addresses (or ids) to resolve once every file is in. */
  const waits: { id: string; file: string; by: string }[] = []
  /** Kept files read this pass; their `kept` hash is taken once parents are resolved. */
  const kept: string[] = []
  /** List items read, with the record each had; their `fields` are taken once every to-do is as it ends up. */
  const lined: { path: string; before: SyncRecord | undefined }[] = []
  const note = (file: string, text: string): void => {
    ;(summary.kept ??= []).push({ file, note: text })
  }
  const movedNote = (todo: Todo): string =>
    `${todo.ref} moved to ${todo.project ?? 'No project'}; this edited file was kept and is not read. Delete it if you no longer need it`
  // A held file: no record says whether a person edited it, so the note does not claim so.
  const heldNote = (todo: Todo): string =>
    `${todo.ref} is in ${todo.project ?? 'No project'}; this older file of it was kept and is not read. Delete it if you no longer need it`
  const present = new Set(files.filter((f) => !isSkippedFile(baseName(f.path))).map((f) => f.path))
  const presentByKey = new Map<string, string>()
  for (const p of present) if (!presentByKey.has(pathKey(p))) presentByKey.set(pathKey(p), p)
  const isPresent = (path: string): boolean => present.has(path) || presentByKey.has(pathKey(path))
  /** By to-do id: its own file, the only one read when others hold its id too (a copy). */
  const owns = new Map<string, string>()
  const projectIn = (id: string): string | undefined => todos.find((t) => t.id === id)?.project?.toLowerCase()
  /** To-dos whose recorded file was read this pass. */
  const recorded = new Set(Object.entries(synced).flatMap(([path, rec]) => (isPresent(path) ? [rec.id] : [])))
  // The recorded file first.
  for (const [path, rec] of Object.entries(synced)) {
    if (owns.has(rec.id) || isHeld(rec) || projectIn(rec.id) !== rec.project) continue
    const current = present.has(path) ? path : presentByKey.get(pathKey(path))
    if (current) owns.set(rec.id, current)
  }
  // Else, among files with no record in the to-do's project: `<REF>.md`, else the first.
  const named = new Set<string>(owns.keys())
  for (const file of files) {
    if (!present.has(file.path) || findSynced(file.path)) continue
    const parsed = parseAt(file.path, file.text)
    // `named`: ids whose file is settled.
    if (typeof parsed === 'string' || !parsed.id || named.has(parsed.id)) continue
    const local = todos.find((t) => t.id === parsed.id)
    if (local && local.project?.toLowerCase() !== canonicalProject(todos, file.project).toLowerCase()) continue
    const isNamed = baseName(file.path) === `${local?.ref || parsed.ref}.md`
    if (isNamed) named.add(parsed.id)
    if (isNamed || !owns.has(parsed.id)) owns.set(parsed.id, file.path)
  }
  /**
   * `text` of `owner`'s own file at `path` holds another to-do: saved in a copy, and the record returned lets the next
   * write replace exactly this text. Null for any other file: a second file of a to-do is never written again.
   */
  const freeFile = (path: string, rec: SyncRecord, record: SyncRecord, text: string, why: (owner: Todo) => string): SyncRecord | null => {
    const owner = next.find((t) => t.id === rec.id)
    const ownerPath = owner ? pathOf(synced, owner.id, dirOf(path)) : undefined
    if (!owner || owner.project?.toLowerCase() !== record.project || !ownerPath || pathKey(ownerPath) !== pathKey(path)) return null
    const copy = saveCopy(path, owner.ref, text)
    note(path, `${why(owner)}; the file's text is saved in ${copy}, and the file is ${owner.ref} again`)
    // An empty `hash` marks it.
    return { id: rec.id, hash: '', project: rec.project, raw: record.raw, ...(rec.extra ? { extra: rec.extra } : {}) }
  }
  /** Second files of a to-do, to be noted once every file is in. */
  const seconds: { path: string; project: string; own: string; id: string; parsed: FileTodo }[] = []
  for (const file of files) {
    const name = baseName(file.path)
    if (isSkippedFile(name)) continue
    const list = inList(file.path)
    const matched = findSynced(file.path)
    const recKey = matched?.[0]
    const rec = matched?.[1]
    // A file Dandori knows that is now empty was cut short, not rewritten: reading it would clear its to-do.
    if (!list && rec && !file.text.replace(/^\uFEFF/, '').trim()) {
      summary.errors.push(errorAt(file.path, 'the file is empty; restore its text, or delete the file to delete the to-do'))
      continue
    }
    const parsed = parseAt(file.path, file.text)
    if (typeof parsed === 'string') {
      const tasks = list ? 0 : fileTasks(file.text, name)
      summary.errors.push({ ...errorAt(file.path, parsed), ...(tasks ? { tasks } : {}) })
      continue
    }
    // Deleted in Dandori, and its file, not edited since, not removed yet: its record stays, so the write that follows
    // removes it. Not one that only went with its file, in another worktree: this file brings it back.
    if (rec && !away.has(rec.id) && !rec.left && !rec.ignored && !rec.unstored && rec.hash !== '' && (!parsed.id || parsed.id === rec.id) && !next.some((t) => t.id === rec.id) && unchangedFile(file.path, file.text, rec)) {
      if (recKey && recKey !== file.path) setSynced(file.path, rec, recKey)
      continue
    }
    // Read without a record, a file is matched by id (above) or else by address among the to-dos without a project or in this one.
    const addressed =
      !rec && !parsed.id && parsed.ref
        ? next.find((t) => {
            if (t.ref !== parsed.ref || seenIds.has(t.id) || recorded.has(t.id)) return false
            return !t.project || t.project.toLowerCase() === canonicalProject(next, file.project).toLowerCase()
          })
        : undefined
    // With neither id nor address (a hand-written file, its record dropped since): the to-do of its title and text that
    // has no file, so it is not added twice. An unchanged one before one edited since.
    const twins =
      !rec && !parsed.id && !parsed.ref && !list
        ? next.filter(
            (t) =>
              t.title === parsed.title &&
              trimBlock(t.description) === parsed.description &&
              // Project names match without case.
              t.project?.toLowerCase() === file.project.toLowerCase() &&
              !seenIds.has(t.id) &&
              !filed(t.id, file) &&
              !owns.has(t.id)
          )
        : []
    // No id in it, but a record of whose file or line this was.
    const goneMatch = rec ? undefined : findGone(file.path)
    const canReuseGone = (r: SyncRecord): boolean => !seenIds.has(r.id) && !filed(r.id, file) && !owns.has(r.id)
    const exactWas = !rec && !parsed.id ? goneMatch?.[1] : undefined
    const free =
      (exactWas && canReuseGone(exactWas) ? exactWas : undefined) ??
      (!rec && !parsed.id && parsed.ref
        ? Object.entries(synced)
            .filter(
              ([p, r]) =>
                isGone(p) &&
                r.local !== undefined &&
                r.project === file.project.toLowerCase() &&
                r.ref === parsed.ref &&
                canReuseGone(r) &&
                !next.some((t) => t.id === r.id)
            )
            .at(-1)?.[1]
        : undefined)
    const sameText = free?.raw !== undefined && free.raw === rawHash(file.text)
    const holder = free && next.find((t) => t.id === free.id)
    /** Its folder was disconnected since, and the to-do is still here: another file now under that name is not its. */
    const known =
      free && !free.local && !list && !parsed.ref && holder?.project?.toLowerCase() === file.project.toLowerCase() && (sameText || holder.title === parsed.title) ? holder : undefined
    /** Its to-do went with it. A line is the one of its address; a file with no address must read as it did. */
    const returned = free?.local && !holder && (parsed.ref ? parsed.ref === free.ref : !list && sameText) ? free.id : undefined
    const reads = (t: Todo): boolean => keptHash(parsed) === keptHash(fileView(next, t))
    const unchanged = known ? (reads(known) ? known : undefined) : twins.find(reads)
    const id = parsed.id || rec?.id || addressed?.id || (known ?? unchanged ?? twins[0])?.id || returned || newId()
    const local = next.find((t) => t.id === id)
    /** The record of whose file this was when its folder was disconnected. */
    const dropped = goneMatch?.[1]
    /** The to-do still reads as this file did then: only the file changed since, whatever its `updated` says. */
    const unedited = local !== undefined && dropped?.id === id && dropped.kept !== undefined && dropped.kept === keptHash(asHeld(file.path, fileView(next, local)))
    // The file a moved to-do left in its old project: reading it would move the to-do back.
    if (local && rec?.id === id && local.project?.toLowerCase() !== rec.project) {
      if (recKey && recKey !== file.path) setSynced(file.path, rec, recKey)
      // A held file still reads as when it was held: to-do fields and unknown keys, as `rec.raw` is empty.
      if (isHeld(rec) && readsAs(file.path, file.text, rec)) note(file.path, heldNote(local))
      else if (!unchangedFile(file.path, file.text, rec)) note(file.path, movedNote(local))
      continue
    }
    const hash = fileHash(viewAt(file.path, parsed))
    const project = canonicalProject(next, file.project)
    const record = withExtra({ id, hash, project: project.toLowerCase(), raw: rawHash(file.text) }, parsed.extra)
    const own = owns.get(id)
    // A second file holding the id (a copy): not read, so never over the to-do's own. Left and held files, and files in
    // another project's folder than the to-do's, go on below.
    if (own && own !== file.path && !rec?.left && (!local || record.project === local.project?.toLowerCase())) {
      const ref = local?.ref || parsed.ref || id
      const why = local && parsed.updatedAt < local.updatedAt ? 'is newer in Dandori' : 'has its own file'
      const freed = rec && rec.id !== id ? freeFile(file.path, rec, record, file.text, () => `${baseName(file.path)} held ${ref}'s id, and ${ref} ${why}`) : null
      if (freed) setSynced(file.path, freed, recKey)
      else seconds.push({ path: file.path, project: file.project, own, id, parsed })
      continue
    }
    const newer = local !== undefined && hash !== fileHash(viewAt(file.path, fileView(next, local))) && parsed.updatedAt >= local.updatedAt
    // Its file is gone from the to-do's folder and the to-do still reads as that file did: moved on another computer,
    // whatever changed only here since.
    const movedAway =
      local !== undefined &&
      !rec &&
      local.project?.toLowerCase() !== record.project &&
      Object.entries(synced).some(([path, r]) => {
        if (r.id !== id || r.left || r.ignored || r.project !== local.project?.toLowerCase()) return false
        if (isPresent(path) || protect.has(path) || protectKeys.has(pathKey(path)) || !dirKeys.has(dirKey(dirOf(path)))) return false
        const was = fileView(next, local)
        return r.hash === fileHash(viewAt(path, was)) || r.kept === keptHash(asHeld(path, was))
      })
    // No record (dropped on disconnect or relink) and the to-do is in another project: a file not newer than it is not
    // read, and is held as one left behind, so it is never deleted or written over.
    if (local && !rec && !addressed && local.project?.toLowerCase() !== record.project && !newer && !movedAway) {
      seenIds.add(id)
      setSynced(file.path, { ...record, raw: '', left: true }, recKey)
      note(file.path, heldNote(local))
      continue
    }
    // A held file whose to-do is back in this project: read only when newer; else the to-do has its own new file.
    if (local && rec && isHeld(rec) && !newer) {
      if (recKey && recKey !== file.path) setSynced(file.path, rec, recKey)
      note(file.path, readsAs(file.path, file.text, rec) ? heldNote(local) : `${local.ref} is in ${local.project}; this edited file is older than it, so it was kept and is not read. Delete it if you no longer need it`)
      continue
    }
    // A file held by an earlier read does not stand in for its to-do's own file, deleted since.
    seenIds.add(id)
    if (dropped?.id === id && !dropped.local && goneMatch) delete nextSynced[goneMatch[0]]
    // A to-do matched by address moves into the project, even when the file holds it unchanged.
    if (addressed && local && local.project !== project) next = next.map((t) => (t.id === id ? { ...t, project } : t))
    const parentRef = parsed.parent ?? null
    const waitBy = parsed.wait?.by
    if (!local) {
      // What only Dandori held, kept when its file went.
      const went = away.has(id) ? Object.keys(synced).filter((path) => isGone(path) && synced[path].id === id && synced[path].local) : []
      const back = went.at(-1)
      for (const path of went) delete nextSynced[path]
      arrived.add(id)
      parents.push({ id, file: file.path, ref: parentRef })
      if (waitBy) waits.push({ id, file: file.path, by: waitBy })
      const { parent: _new, extra: _x, ...fresh } = parsed
      const address = back ? synced[back].ref : undefined
      next.push({
        ...fresh,
        // An address never changes: a file that names none gives its to-do the one it had, unless another has it now.
        ref: parsed.ref || (address && !next.some((t) => t.ref === address) ? address : ''),
        id,
        sessions: [],
        project,
        parentId: null,
        order: edgeOrder(next, parsed.status, 'last'),
        createdAt: parsed.createdAt || now,
        updatedAt: parsed.updatedAt || now,
        doneAt: parsed.status === 'done' ? parsed.doneAt || (list ? now : parsed.updatedAt || now) : null,
        ...(back ? synced[back].local : {})
      })
      setSynced(file.path, record, recKey)
      if (list) lined.push({ path: file.path, before: undefined })
      if (!created.has(file.path) && !createdKeys.has(pathKey(file.path))) kept.push(file.path)
      summary.added++
      // A record and no to-do: it was deleted in Dandori, and its file brings it back. Not `unstored`: never a to-do yet.
      if (rec?.id === id && !rec.unstored && !back) {
        const what = isHeld(rec) ? 'an older file of it, never read,' : 'its file'
        note(file.path, `${parsed.ref || baseName(file.path)} was deleted in Dandori; ${what} was still there, so it is back. Delete it again to remove both`)
      }
      continue
    }
    const mineRec = rec?.id === id ? rec : undefined
    const localFull = awaiting(fileView(next, local), mineRec)
    const read = list ? overLine(parsed, localFull, mineRec) : parsed
    const localHash = fileHash(viewAt(file.path, localFull))
    // A file matched by title and text holds no id, address or creation date: those are no difference.
    const differs = list ? fileHash(asHeld(file.path, read)) !== fileHash(asHeld(file.path, localFull)) : hash !== localHash && !unchanged
    const keptSame = rec?.kept !== undefined && rec.kept === keptHash(asHeld(file.path, localFull))
    /** The file changed since last synced; a list item also when one of its field words did. */
    const touched = rec?.hash !== hash || (list && LINE_KEYS.some((key) => wordsOf(mineRec?.extra, key) !== wordsOf(parsed.extra, key)))
    // A kept file whose to-do came back to this project: what was typed in it wins.
    const fileWins =
      differs &&
      (force.has(file.path) ||
        forceKeys.has(pathKey(file.path)) ||
        movedAway ||
        unedited ||
        rec?.left === true ||
        (touched && (list || rec?.hash === localHash || keptSame || parsed.updatedAt >= local.updatedAt)))
    if (list) lined.push({ path: file.path, before: mineRec })
    if (!differs || fileWins) {
      setSynced(file.path, record, recKey)
      if (rec ? rec.kept !== undefined : !created.has(file.path) && !createdKeys.has(pathKey(file.path))) kept.push(file.path)
    } else if (!rec) {
      // No record (dropped on disconnect) and older than its to-do: its text is saved, and the to-do is written over it.
      const copy = saveCopy(file.path, local.ref, file.text)
      note(file.path, `${baseName(file.path)} differed from ${local.ref}, which is newer in Dandori; the file now matches Dandori, and its old text is saved in ${copy}`)
      setSynced(file.path, { ...record, hash: '' }, recKey)
    } else {
      let stays = withExtra(rec, parsed.extra)
      // The to-do wins over a file changed outside: the next write replaces it, so its text must be kept first.
      if (mineRec && !unchangedFile(file.path, file.text, mineRec)) {
        // Only formatting or unknown keys differ, and those are written back: nothing to save.
        if (hash === mineRec.hash && mineRec.raw !== '') stays = { ...stays, raw: record.raw }
        // A kept file whose to-do did not change is not written, so it stays as it is.
        else if (!keptSame) {
          stays = { ...stays, raw: record.raw }
          const copy = saveCopy(file.path, local.ref, file.text)
          // An empty `raw`: the file was never read, so nothing says a person changed it.
          const what = mineRec.raw === '' ? 'differs between Dandori and this file' : 'changed in Dandori and in this file'
          note(file.path, `${local.ref} ${what}; Dandori's version stays, and the file's text is saved in ${copy}`)
        }
      }
      // Another to-do's text, pasted over this file and older than that to-do: saved, so this file can be its own again.
      // Only the file its to-do is written to: a second file of it is never written again, so it is left as it is.
      if (rec.id !== id) {
        stays = freeFile(file.path, rec, record, file.text, () => `${baseName(file.path)} held ${local.ref}'s id, and ${local.ref} is newer in Dandori`) ?? stays
      }
      setSynced(file.path, stays, recKey)
    }
    // A parent or blocker that had not arrived: looked for again while the to-do has none of its own.
    const missing = mineRec?.orphan
    if (missing && !fileWins) {
      const mine = next.find((t) => t.id === id)!
      if (missing.parent && !mine.parentId) parents.push({ id, file: file.path, ref: missing.parent })
      if (missing.by && !mine.wait?.by) waits.push({ id, file: file.path, by: missing.by })
      nextSynced[file.path] = withOrphan(nextSynced[file.path], undefined)
    }
    if (!fileWins) continue
    parents.push({ id, file: file.path, ref: parentRef })
    const by = read.wait?.by
    if (by) waits.push({ id, file: file.path, by })
    const { parent: _changed, extra: _y, ...fields } = read
    // A file without dates keeps Dandori's creation date; a done item keeps Dandori's completion time when its line only has the day; a list item's empty notes keep Dandori's.
    const dates = {
      notes: list && !rec && !parsed.notes ? local.notes : parsed.notes,
      createdAt: parsed.createdAt || local.createdAt,
      doneAt:
        parsed.status !== 'done'
          ? null
          : list
            ? parsed.doneAt && dayOf(parsed.doneAt) !== dayOf(local.doneAt ?? 0)
              ? parsed.doneAt
              : (local.doneAt ?? now)
            : parsed.doneAt || local.doneAt || now
    }
    const todo: Todo = {
      ...local,
      ...fields,
      ...dates,
      id,
      ref: parsed.ref || local.ref,
      project,
      order: parsed.status === local.status ? local.order : edgeOrder(next, parsed.status, 'first', id),
      // A file without dates reads as 0: keep what the to-do has, never 1970.
      createdAt: parsed.createdAt || local.createdAt,
      updatedAt: parsed.updatedAt > local.updatedAt ? parsed.updatedAt : now
    }
    if (!list) todo.doneAt = parsed.status === 'done' ? parsed.doneAt || (local.status === 'done' ? local.doneAt : null) || todo.updatedAt : null
    if (!fields.wait) delete todo.wait
    if (!fields.doneBy) delete todo.doneBy
    if (!fields.due) delete todo.due
    if (!fields.repeat) delete todo.repeat
    // Both changed (or moved back onto its kept file) and the file wins: what Dandori changed is said and saved.
    const bothChanged =
      mineRec !== undefined &&
      !keptSame &&
      (mineRec.hash !== localHash || (list && unwritten(mineRec, parsed.extra, localFull)))
    // No record (and not only the file changed), or a renamed file older than its to-do (it may be an old copy): what Dandori had is saved too.
    const unsure = mineRec ? (rec !== (recKey ? stored[recKey] : undefined) || mineRec.moved === true) && parsed.updatedAt < local.updatedAt : !unedited
    if (bothChanged || unsure) {
      const mine = fileView(next, local)
      // `notes` as the to-do ends up: a list item without a record keeps Dandori's when its line has none.
      const lost = replacedValues(asHeld(file.path, mine), asHeld(file.path, { ...read, notes: dates.notes }))
      if (lost) {
        const copy = saveCopy(file.path, todo.ref, serializeTodo({ ...mine, extra: withoutSetKeys(mineRec?.extra, mine) }))
        const what = !bothChanged
          ? `differed from ${baseName(file.path)} in ${file.project}'s folder; the file`
          : mineRec?.left
            ? 'was read from its kept file, which'
            : 'changed in Dandori and in this file; the file'
        note(file.path, `${todo.ref} ${what} replaced: ${lost}. Dandori's version is saved in ${copy}`)
      }
    }
    next = next.map((t) => (t.id === id ? todo : t))
    summary.updated++
  }
  /**
   * Of the to-dos at `ref` (pulled ones may share addresses with local ones until renumbered), the one `child`'s file
   * means: the one it has, else one this pass added with it, else one in its project.
   */
  const atRef = (ref: string, child: string, has: (t: Todo) => string | null | undefined): Todo | undefined => {
    const self = next.find((t) => t.id === child)
    const rank = (t: Todo): number =>
      t.id === child ? -1 : (self && has(self) === t.id ? 4 : 0) + (arrived.has(t.id) ? 2 : 0) + (t.project?.toLowerCase() === self?.project?.toLowerCase() ? 1 : 0)
    return next.filter((t) => t.ref === ref).sort((a, b) => rank(b) - rank(a))[0]
  }
  for (const p of parents) {
    const parent = p.ref ? atRef(p.ref, p.id, (t) => t.parentId) : undefined
    const problem = !p.ref ? null : parent ? parentProblem(next, p.id, parent.id) : 'no to-do has that address'
    if (problem) summary.errors.push(errorAt(p.file, `parent ${p.ref}: ${problem}`))
    const parentId = parent && !problem ? parent.id : null
    if (p.ref && !parent && nextSynced[p.file]) nextSynced[p.file] = withOrphan(nextSynced[p.file], { ...nextSynced[p.file].orphan, parent: p.ref })
    next = next.map((t) => (t.id === p.id && t.parentId !== parentId ? { ...t, parentId } : t))
  }
  // Every address to an id first, so a loop between two new files is seen; then a loop or an unknown address drops `by`.
  const resolved = waits.map((w) => {
    const blocker = atRef(w.by.toUpperCase(), w.id, (t) => t.wait?.by) ?? next.find((t) => t.id === w.by)
    return { ...w, byId: blocker?.id ?? null }
  })
  const setBy = (id: string, by: string | null): void => {
    next = next.map((t) => {
      if (t.id !== id || (!t.wait && !by) || t.wait?.by === (by ?? undefined)) return t
      const { by: _old, ...rest } = t.wait ?? {}
      const wait: Wait = by ? { ...rest, by } : rest
      const { wait: _w, ...todo } = t
      return wait.for || wait.by || wait.until ? { ...todo, wait } : todo
    })
  }
  for (const w of resolved) {
    setBy(w.id, w.byId)
    if (!w.byId && nextSynced[w.file]) nextSynced[w.file] = withOrphan(nextSynced[w.file], { ...nextSynced[w.file].orphan, by: w.by })
  }
  for (const w of resolved) {
    const blocker = w.byId ? next.find((t) => t.id === w.byId) : undefined
    // A done blocker is no problem here: the next save releases it.
    const problem = !blocker ? 'no to-do has that address' : isDone(blocker) ? null : waitProblem(next, w.id, blocker.id)
    if (!problem) continue
    summary.errors.push(errorAt(w.file, `blocked_by ${w.by}: ${problem}`))
    setBy(w.id, null)
  }
  const folderOf = new Map(files.map((f) => [f.path, f.project]))
  for (const { path, project, own, id, parsed } of seconds) {
    const todo = next.find((t) => t.id === id)
    const ref = todo?.ref || parsed.ref || id
    const at = folderOf.get(own)
    const where = at === project ? '' : ` in ${project}'s folder`
    // Deleting is advised only for a file that holds nothing its to-do does not.
    const same = todo && fileHash(asHeld(path, parsed)) === fileHash(asHeld(path, fileView(next, todo))) && (!parsed.extra || parsed.extra === nextSynced[own]?.extra)
    const advice = same ? 'Delete it if you no longer need it' : `It differs from ${ref}: copy what you want to keep into ${baseName(own)} before you delete it`
    note(path, `${baseName(path)}${where} has the same id as ${baseName(own)}, ${ref}'s file in ${at}'s folder, so it is not read. ${advice}`)
  }
  for (const path of kept) {
    const local = next.find((t) => t.id === nextSynced[path].id)
    if (local) nextSynced[path] = { ...nextSynced[path], kept: keptHash(asHeld(path, fileView(next, local))) }
  }
  for (const { path, before } of lined) {
    const rec = nextSynced[path]
    const local = rec && next.find((t) => t.id === rec.id)
    if (local) nextSynced[path] = withFields(rec, heldWords(rec.extra, before, fileView(next, local)))
  }
  /** Addresses of the to-dos removed with their files, by id. */
  const vanished = new Map<string, string>()
  for (const [path, rec] of Object.entries(synced)) {
    const at = splitListPath(path)
    if (isPresent(path)) {
      const current = present.has(path) ? path : presentByKey.get(pathKey(path))!
      if (nextSynced[current]?.ignored) {
        const { ignored: _was, ...rest } = nextSynced[current]
        nextSynced[current] = rest
      }
      if (current !== path && Object.hasOwn(nextSynced, current)) delete nextSynced[path]
      continue
    }
    if (protect.has(path) || protectKeys.has(pathKey(path)) || !dirKeys.has(dirKey(dirOf(path))) || (at && (held.has(at.file) || heldKeys.has(pathKey(at.file))))) continue
    // Named in `.dandoriignore`: not read and not written, and its to-do stays.
    const target = at?.file ?? path
    if ((ignored.has(target) || ignoredKeys.has(pathKey(target))) && next.some((t) => t.id === rec.id)) {
      nextSynced[path] = { ...rec, ignored: true }
      continue
    }
    delete nextSynced[path]
    // A kept file deleted by hand takes no to-do with it.
    if (seenIds.has(rec.id) || rec.left) continue
    const local = next.find((t) => t.id === rec.id)
    if (!local || local.project?.toLowerCase() !== rec.project) continue
    next = next.filter((t) => t.id !== rec.id)
    summary.removed++
    if (local.ref) vanished.set(local.id, local.ref)
    // The file may come back (another branch): what no file holds is kept for then.
    const { sessions, codeFolder, createdBy } = local
    nextSynced[`${GONE}${path}`] = {
      id: rec.id,
      hash: '',
      project: rec.project,
      left: true,
      ...(local.ref ? { ref: local.ref } : {}),
      ...(rec.raw && !at ? { raw: rec.raw } : {}),
      local: { sessions, ...(codeFolder ? { codeFolder } : {}), ...(createdBy ? { createdBy } : {}) }
    }
  }
  // It may also come back in a moment (a stash): the files naming it keep those lines, and link to it again then.
  for (const t of next) {
    const parent = t.parentId ? vanished.get(t.parentId) : undefined
    const by = t.wait?.by ? vanished.get(t.wait.by) : undefined
    if (!parent && !by) continue
    const path = Object.keys(nextSynced).find((p) => nextSynced[p].id === t.id && !nextSynced[p].left)
    if (!path) continue
    nextSynced[path] = withOrphan(nextSynced[path], { ...nextSynced[path].orphan, ...(parent ? { parent } : {}), ...(by ? { by } : {}) })
    if (by) setBy(t.id, null)
  }
  // A child whose parent is gone becomes top level, as `todos.remove` does, so it can take sub-issues.
  const ids = new Set(next.map((t) => t.id))
  next = next.map((t) => (t.parentId && !ids.has(t.parentId) ? { ...t, parentId: null } : t))
  return { todos: next, synced: nextSynced, summary, copies }
}

/** Names a folder's `.dandoriignore` asks Dandori not to read. */
export const IGNORE_FILE = '.dandoriignore'
/** The ignore files read in a folder, the old one too. */
export const IGNORE_FILES = [IGNORE_FILE, LEGACY_IGNORE_FILE] as const

/** Without case or Unicode form: macOS may name a file in NFD what is typed in NFC. */
const foldName = (name: string): string => name.normalize('NFC').toLowerCase()

/** Whether a file name is listed: one name per line, `#` comments, case-insensitive, trailing `*` = prefix. */
export function ignoreList(text: string | null): (name: string) => boolean {
  const exact = new Set<string>()
  const prefixes: string[] = []
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = foldName(raw.trim())
    if (!line || line.startsWith('#')) continue
    if (line.endsWith('*')) prefixes.push(line.slice(0, -1))
    else exact.add(line)
  }
  return (name) => {
    const n = foldName(name)
    return exact.has(n) || prefixes.some((p) => n.startsWith(p))
  }
}
