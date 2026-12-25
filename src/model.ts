// Pure to-do rules, shared by the worker and the UI.
import { foldText } from './fold'
import { cleanCodeFolder, folderLine, storedCodeFolder } from './codefolder'
import { dueInput, isDate, localDay } from './due'
import { isRepeat, nextDue, nextId, repeatInput } from './repeat'
import { DATA_NOTE, dataBlock, promptLine, UNSAFE } from './untrusted'

export type Priority = 'high' | 'med' | 'low'
export type Status = 'backlog' | 'ready' | 'doing' | 'review' | 'done'

export type Todo = {
  id: string
  /** Short address such as `WEB-12`; empty until the worker assigns it. */
  ref: string
  title: string
  status: Status
  priority: Priority | null
  tags: string[]
  /** Markdown; `- [ ]` lines are a checklist. */
  description: string
  notes: string
  links: string[]
  /** Agent sessions working on it, newest first. */
  sessions: Session[]
  /** Matched case-insensitively. */
  project: string | null
  /** The to-do this one is a sub-issue of; one level deep. */
  parentId: string | null
  /** Sort key within its status. */
  order: number
  createdAt: number
  /** Last user-visible change. */
  updatedAt: number
  doneAt: number | null
  /** Who ticked it done, when the tick said so (an agent's name); a tick in Dandori records no one. Gone once reopened. */
  doneBy?: string
  /** Who added it, when the CLI said so (`--by` / `$DANDORI_BY`, self-reported). Kept in Orca, never in its file. */
  createdBy?: string
  /** Set while the to-do waits; absent means not waiting. The status stays as it is. */
  wait?: Wait
  /** Where its code is on this computer, a full path; absent uses its parent's, then its project's. Kept in Orca, never in its file. */
  codeFolder?: string
  /** A calendar date `YYYY-MM-DD`, the local day; absent means no due date. */
  due?: string
  /** A repeat rule such as `weekly` or `2w` (repeat.ts); ticking the to-do creates the next one and moves the rule to it. */
  repeat?: string
}

/**
 * What a to-do waits for; at least one part is set. `for`: a person or thing, cleared only by hand;
 * `by`: the id of the to-do blocking it, released once that one is done or gone; `until`: an ISO time, released once passed.
 */
export type Wait = { for?: string; by?: string; until?: string }

export const WAIT_FOR_MAX = 200
export const DONE_BY_MAX = 80

/** Cleans a self-reported actor name (`--by` / `$DANDORI_BY`), idempotent across storage and export restore. */
export const cleanBy = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const clean = cutText(value.replace(/\s+/g, ' ').replace(UNSAFE, '').replace(/\s+/g, ' ').trim(), DONE_BY_MAX).trim()
  return clean || undefined
}

export type AgentState = 'working' | 'blocked' | 'waiting' | 'done'
export const AGENT_STATES: readonly AgentState[] = ['working', 'blocked', 'waiting', 'done']
export const isAgentState = (v: unknown): v is AgentState => AGENT_STATES.some((s) => s === v)

/** A turn that failed: at a usage limit or not, when that limit resets, and whether the reset was told. */
export type Stopped = { limit: boolean; resetsAt?: number; told?: true }

/** Where an agent works on a to-do. `workspaceId` is a `workspace.list` id. */
export type Session = {
  workspaceId: string
  /** Display name when linked. */
  workspace: string
  branch: string | null
  /** `claude`, `codex`, `omp`, … */
  agent: string | null
  terminalId: string | null
  sessionId: string | null
  state: AgentState | null
  /** Last change. */
  at: number
  /** Its last turn failed (limit.ts); gone once it works again. */
  stopped?: Stopped
  /** When this run began (time on task): its link, kept on later updates, until a link or agent event after `done` or no state starts a new run. */
  startedAt: number
  /** The to-do's status before this run moved it to Doing; Stop puts it back. */
  from?: Status
}

export const SESSIONS_MAX = 10

export const sessionKey = (s: Session): string => s.terminalId ?? s.sessionId ?? s.workspaceId

/** The agent waits for you: blocked or waiting ("Needs you" in the panel). */
export const agentNeedsYou = (s: Session): boolean => s.state === 'blocked' || s.state === 'waiting'

/** Only the worker writes this key. */
export const STORAGE_KEY = 'todos'

export const STATUSES: readonly Status[] = ['backlog', 'ready', 'doing', 'review', 'done']
export const STATUS_NAME: Record<Status, string> = {
  backlog: 'Backlog',
  ready: 'Ready',
  doing: 'In progress',
  review: 'In review',
  done: 'Done'
}
export const ACTIVE: readonly Status[] = ['ready', 'doing', 'review']

export const TEXT_FIELDS = ['description', 'notes'] as const
export type TextField = (typeof TEXT_FIELDS)[number]
export const TEXT_MAX = 20_000

/** `waiting`: open to-dos with a wait, whatever their status; `needs`: open to-dos that need you (`needsYou`). An older version reads `needs` as `active`. */
export type Filter = 'active' | 'backlog' | 'done' | 'all' | 'waiting' | 'needs'
export const FILTERS: readonly Filter[] = ['active', 'backlog', 'done', 'all', 'waiting', 'needs']

export type PriorityFilter = 'any' | Priority | 'none'
/** By due date: past; today and past; the next 7 days and past. */
export type DueFilter = 'any' | 'overdue' | 'today' | 'week'
/** How a view orders its to-dos; `manual` is the order they were put in, and breaks every tie. */
export type Sort = 'manual' | 'due' | 'priority' | 'newest' | 'oldest'
export const SORTS: readonly Sort[] = ['manual', 'due', 'priority', 'newest', 'oldest']
/** What narrows and orders a view besides the search: a priority filter alone, or with a due filter and a sort. */
export type Narrow = PriorityFilter | { priority: PriorityFilter; due: DueFilter; sort?: Sort }
export const narrowed = (n: Narrow): { priority: PriorityFilter; due: DueFilter; sort?: Sort } => (typeof n === 'string' ? { priority: n, due: 'any' } : n)

/** `tag` as quick add and a list file read one: letters, digits, `_` and `-`, not all digits; else ''. */
export const cleanTag = (tag: string): string => {
  const clean = tag.split(/[^\p{L}\p{M}\p{N}_-]+/u).filter(Boolean).join('-').toLowerCase()
  return /^\d+$/.test(clean) ? '' : clean
}

const PRIORITY_WORDS: Record<string, Priority> = {
  high: 'high',
  h: 'high',
  med: 'med',
  medium: 'med',
  m: 'med',
  low: 'low',
  l: 'low'
}

const isPriority = (v: unknown): v is Priority => v === 'high' || v === 'med' || v === 'low'
export const isStatus = (v: unknown): v is Status => STATUSES.some((s) => s === v)
export const isDone = (todo: Todo): boolean => todo.status === 'done'
export const isWaiting = (todo: Todo): boolean => todo.wait !== undefined && !isDone(todo)
/** Snoozed: open and waiting only until a time still ahead (not for a person or another to-do). */
export function isSnoozed(todo: Todo, now: number): boolean {
  const w = todo.wait
  if (!w || isDone(todo) || w.for !== undefined || w.by !== undefined || w.until === undefined) return false
  const at = Date.parse(w.until)
  return Number.isFinite(at) && at > now
}
/** Out of sight: snoozed, and nothing on it needs you (an agent asking, or a question in review, always keeps it in view). */
export const hiddenBySnooze = (todo: Todo, now: number): boolean => isSnoozed(todo, now) && !needsYou(todo)

const WAIT_PARTS = ['for', 'by', 'until']
/** A date, or a date and time (seconds and fraction optional) with an optional zone; nothing before or after. bin/dandori.mjs holds a copy. */
export const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/
/**
 * `2026-12-20`, `2026-12-20T09:00:00Z` and the like, as an ISO string; null when not exactly such a date (or not a real day).
 * A date alone is local midnight (Date.parse would read it as UTC midnight), like a date and time without a zone.
 */
export function isoTime(text: string): string | null {
  const t = text.trim()
  const m = ISO_TIME.exec(t)
  if (!m) return null
  const year = Number(m[1])
  if (year < 1000) return null
  const day = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])))
  if (day.getUTCMonth() !== Number(m[2]) - 1 || day.getUTCDate() !== Number(m[3])) return null
  let date: Date
  if (t.length === 10) {
    date = new Date(year, Number(m[2]) - 1, Number(m[3]))
  } else {
    // Reject 24:xx rollover that Date.parse accepts in V8.
    const hour = Number(t.slice(11, 13))
    const minute = Number(t.slice(14, 16))
    if (hour > 23 || minute > 59) return null
    const ms = Date.parse(t)
    if (Number.isNaN(ms)) return null
    date = new Date(ms)
  }
  const utcYear = date.getUTCFullYear()
  if (utcYear < 1000 || utcYear > 9999) return null
  return date.toISOString()
}

/** Validates an outside wait: null clears; a string names what is wrong. `by` stays as given (an id or address). */
export function parseWait(value: unknown): Wait | null | string {
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) return 'wait must be { for?, by?, until? } or null to stop waiting'
  const r = value as Record<string, unknown>
  const other = Object.keys(r).find((k) => !WAIT_PARTS.includes(k))
  if (other) return `wait has no part ${other.slice(0, 40)}; it takes for, by and until`
  const wait: Wait = {}
  if (r.for !== undefined && r.for !== null) {
    if (typeof r.for !== 'string') return 'wait.for must be a string: who or what it waits for'
    const text = r.for.replace(/\s+/g, ' ').trim()
    if (text.length > WAIT_FOR_MAX) return `wait.for must be at most ${WAIT_FOR_MAX} characters`
    if (!text) return 'wait.for must not be empty; leave it out instead'
    wait.for = text
  }
  if (r.by !== undefined && r.by !== null) {
    if (typeof r.by !== 'string' || !r.by.trim()) return 'wait.by must be a to-do id or address, such as "WEB-12"'
    wait.by = r.by.trim()
  }
  if (r.until !== undefined && r.until !== null) {
    const until = typeof r.until === 'string' ? isoTime(r.until) : null
    if (!until) return 'wait.until must be an ISO time, such as "2026-12-20T09:00:00Z"'
    wait.until = until
  }
  if (!wait.for && !wait.by && !wait.until) return 'wait needs for, by or until; send wait: null to stop waiting'
  return wait
}

/** A stored wait, keeping the parts that are well formed; undefined when none is. */
function storedWait(value: unknown, selfId?: string): Wait | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const r = value as Record<string, unknown>
  const wait: Wait = {}
  if (typeof r.for === 'string' && r.for.trim()) wait.for = r.for.trim().slice(0, WAIT_FOR_MAX)
  const by = typeof r.by === 'string' ? r.by.trim() : ''
  if (by && by !== selfId) wait.by = by
  const until = typeof r.until === 'string' ? isoTime(r.until) : null
  if (until) wait.until = until
  return wait.for || wait.by || wait.until ? wait : undefined
}

/** Why `id` cannot wait on `byId`: itself, missing, already done, or `byId` already waits on `id` (directly or down a chain); null when it can. */
export function waitProblem(todos: readonly Todo[], id: string, byId: string): string | null {
  if (id === byId) return 'a to-do cannot wait on itself'
  const blocker = todos.find((t) => t.id === byId)
  if (!blocker) return `no to-do with id ${byId}`
  const name = blocker.ref || blocker.id
  if (isDone(blocker)) return `${name} is already done`
  const seen = new Set<string>()
  for (let at: Todo | undefined = blocker; at?.wait?.by && !seen.has(at.id); ) {
    if (at.wait.by === id) return `${name} already waits on this to-do, directly or through others; that would be a loop`
    seen.add(at.id)
    const by: string = at.wait.by
    at = todos.find((t) => t.id === by)
  }
  return null
}

/** Timers longer than 2^31-1 ms fire at once; a later until waits in steps of this (24 days). */
export const WAIT_TIMER_MAX_MS = 24 * 24 * 60 * 60 * 1000

/** Ms until the earliest `until` of an open to-do (0 when passed, at most `max`), or null when none waits on a time. */
export function nextWaitDelay(todos: readonly Todo[], now: number, max = WAIT_TIMER_MAX_MS): number | null {
  const times = todos.flatMap((t) => (t.wait?.until && !isDone(t) ? [Date.parse(t.wait.until)] : [])).filter((ms) => !Number.isNaN(ms))
  if (!times.length) return null
  return Math.min(Math.max(0, Math.min(...times) - now), max)
}

/**
 * Drops the wait parts that are over: `by` once its to-do is done or gone, `until` once passed; a wait with nothing left goes.
 * Done to-dos stay as they are. `updatedAt` is not stamped: the changed file hash rewrites the file, and a file edited
 * since with a newer `updated` still wins (shouldWrite). Null when nothing changes.
 */
export function releaseWaits(todos: readonly Todo[], now: number): Todo[] | null {
  const byId = new Map(todos.map((t) => [t.id, t]))
  let changed = false
  const next = todos.map((t) => {
    if (!t.wait || isDone(t)) return t
    const { for: what, by, until } = t.wait
    const blocker = by === undefined ? undefined : byId.get(by)
    const keepBy = blocker !== undefined && blocker.id !== t.id && !isDone(blocker)
    const keepUntil = until !== undefined && !(Date.parse(until) <= now)
    if (keepBy === (by !== undefined) && keepUntil === (until !== undefined)) return t
    changed = true
    const { wait: _old, ...rest } = t
    const wait: Wait = { ...(what ? { for: what } : {}), ...(keepBy ? { by } : {}), ...(keepUntil ? { until } : {}) }
    return wait.for || wait.by || wait.until ? { ...rest, wait } : rest
  })
  return changed ? next : null
}

/** Cuts the sentence punctuation after a URL; a `)` stays when it closes a `(` inside the URL (Wikipedia-style links). */
export function trimLinkEnd(url: string): string {
  let end = url.length
  let balance = 0 // `(` minus `)` in url[0, end)
  for (const c of url) balance += c === '(' ? 1 : c === ')' ? -1 : 0
  while (end > 0) {
    const c = url[end - 1]
    if (c === ')' && balance >= 0) break
    if (c === ')') balance++
    else if (c === '(' || !'.,;:!?]'.includes(c)) break
    end--
  }
  return url.slice(0, end)
}

/** A URL, bare github/gitlab path or `owner/repo#123` as a URL; null if not a link. Its length counts as stored: encoded, a link can be much longer than typed. */
export function normalizeLink(text: string): string | null {
  const word = trimLinkEnd(text.trim())
  const short = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(word)
  const candidate = short ? `https://github.com/${short[1]}/${short[2]}/issues/${short[3]}` : /^(github\.com|gitlab\.com)\//i.test(word) ? `https://${word}` : word
  if (!/^https?:\/\//i.test(candidate) || candidate.length > LINK_MAX_LENGTH) return null
  try {
    const url = new URL(candidate)
    return url.hostname.includes('.') && url.href.length <= LINK_MAX_LENGTH ? url.href : null
  } catch {
    return null
  }
}

export const LINKS_MAX = 20
const LINK_MAX_LENGTH = 2000

/** Pulls `#tag`, `!priority`, `+project`, `^REF` (parent), `due:`, `repeat:` and links out of quick-add text; `now` dates `today`, `tomorrow` and weekdays. */
export function parseQuickAdd(
  text: string,
  now: number = Date.now()
): {
  title: string
  priority: Priority | null
  tags: string[]
  links: string[]
  project: string | null
  parent: string | null
  due?: string
  repeat?: string
} {
  const words: string[] = []
  const tags: string[] = []
  const links: string[] = []
  let priority: Priority | null = null
  let project: string | null = null
  let parent: string | null = null
  let due: string | null = null
  let repeat: string | null = null
  for (const word of text.trim().split(/\s+/)) {
    const link = normalizeLink(word)
    if (link) {
      if (!links.includes(link) && links.length < LINKS_MAX) links.push(link)
      continue
    }
    const tag = /^#([\p{L}\p{M}\p{N}_-]+)$/u.exec(word)?.[1]
    if (tag && !/^\d+$/.test(tag)) {
      const lower = tag.toLowerCase()
      if (!tags.includes(lower)) tags.push(lower)
      continue
    }
    const named = /^\+([\p{L}\p{M}\p{N}_.-]+)$/u.exec(word)?.[1]
    if (named && named.length <= PROJECT_MAX && !/^\d+$/.test(named)) {
      project = named
      continue
    }
    const ref = /^\^([A-Za-z0-9]{1,6}-[1-9]\d*)$/.exec(word)?.[1]
    if (ref) {
      parent = ref.toUpperCase()
      continue
    }
    const urgency = word.startsWith('!') ? word.slice(1).toLowerCase() : ''
    // Own keys only: `!constructor` is a word of the title.
    const level = Object.hasOwn(PRIORITY_WORDS, urgency) ? PRIORITY_WORDS[urgency] : undefined
    if (level) {
      priority = level
      continue
    }
    const every = /^repeat:(.+)$/i.exec(word)?.[1]
    const rule = every ? repeatInput(every) : null
    if (rule) {
      repeat = rule
      continue
    }
    // A date or rule it cannot read stays in the title, so nothing typed is lost.
    const dated = /^due:(.+)$/i.exec(word)?.[1]
    const day = dated ? dueInput(dated, now) : null
    if (day) {
      due = day
      continue
    }
    if (word) words.push(word)
  }
  return { title: words.join(' '), priority, tags, links, project, parent, ...(due ? { due } : {}), ...(repeat ? { repeat } : {}) }
}

const byOrder = (a: Todo, b: Todo): number => a.order - b.order
const RANK = { high: 0, med: 1, low: 2 } as const
const rank = (t: Todo): number => (t.priority ? RANK[t.priority] : 3)
const BY_SORT: Record<Sort, (a: Todo, b: Todo) => number> = {
  manual: () => 0,
  // Code units, not a locale: '~' sorts after every date.
  due: (a, b) => ((a.due ?? '~') < (b.due ?? '~') ? -1 : (a.due ?? '~') > (b.due ?? '~') ? 1 : 0),
  priority: (a, b) => rank(a) - rank(b),
  newest: (a, b) => b.createdAt - a.createdAt,
  oldest: (a, b) => a.createdAt - b.createdAt
}

export function edgeOrder(todos: readonly Todo[], status: Status, edge: 'first' | 'last', except?: string): number {
  const orders = todos.filter((t) => t.status === status && t.id !== except).map((t) => t.order)
  if (orders.length === 0) return 0
  return edge === 'first' ? Math.min(...orders) - 1 : Math.max(...orders) + 1
}

/** Null when no title remains. A `+project` in the text beats the parent's project, which beats `project`; a sub-issue starts with its parent's labels. */
export function addTodo(
  todos: readonly Todo[],
  text: string,
  now: number,
  id: string,
  project: string | null = null,
  status: Status = 'ready',
  parent: Todo | null = null,
  literal = false
): Todo | null {
  // `literal`: the text is the title as written (a checklist line turned into a sub-issue), and no word of it is read.
  const quick = literal
    ? { title: text.trim().split(/\s+/).join(' '), priority: null, tags: [], links: [], project: null, parent: null, due: undefined, repeat: undefined }
    : parseQuickAdd(text, now)
  if (!quick.title) return null
  const name = quick.project ?? parent?.project ?? project
  return {
    id,
    ref: '',
    title: quick.title,
    status,
    priority: quick.priority,
    tags: parent ? [...new Set([...parent.tags, ...quick.tags])] : quick.tags,
    description: '',
    notes: '',
    links: quick.links,
    sessions: [],
    project: name ? canonicalProject(todos, name) : null,
    parentId: parent?.id ?? null,
    order: edgeOrder(todos, status, 'last'),
    createdAt: now,
    updatedAt: now,
    doneAt: status === 'done' ? now : null,
    ...(quick.due ? { due: quick.due } : {}),
    ...(quick.repeat ? { repeat: quick.repeat } : {})
  }
}

/**
 * A copy of to-do `id` under `newId`, placed right after it: the title, description (its checklist unticked), priority, labels,
 * links, project, parent, code folder and due date. Not its notes, agent sessions, sub-issues, wait or repeat (two copies of a
 * rule would make two chains). A done to-do's copy is Ready. Null when there is no such to-do.
 */
export function duplicateTodo(todos: readonly Todo[], id: string, newId: string, now: number): Todo | null {
  const t = todos.find((o) => o.id === id)
  if (!t) return null
  const status: Status = isDone(t) ? 'ready' : t.status
  const later = todos.filter((o) => o.status === status && o.order > t.order).map((o) => o.order)
  const next = Math.min(...later)
  const middle = (t.order + next) / 2
  // With no number left between them it takes the to-do's own: the later of two equals in the list sorts second.
  const order = isDone(t) ? edgeOrder(todos, status, 'last') : later.length ? (middle < next ? middle : t.order) : t.order + 1
  return {
    id: newId,
    ref: '',
    title: t.title,
    status,
    priority: t.priority,
    tags: [...t.tags],
    description: unticked(t.description),
    notes: '',
    links: [...t.links],
    sessions: [],
    project: t.project,
    parentId: t.parentId,
    order,
    createdAt: now,
    updatedAt: now,
    doneAt: null,
    ...(t.codeFolder ? { codeFolder: t.codeFolder } : {}),
    ...(t.due ? { due: t.due } : {})
  }
}

/** `todos` with a `duplicateTodo` of `id` right after it. When no number is left between it and the next, that status is numbered anew. */
export function withDuplicate(todos: readonly Todo[], id: string, newId: string, now: number): { todos: Todo[]; todo: Todo } | null {
  const copy = duplicateTodo(todos, id, newId, now)
  if (!copy) return null
  const column = todos.filter((t) => t.status === copy.status).sort(byOrder)
  const at = column.findIndex((t) => t.id === id)
  const next = at === -1 ? undefined : column[at + 1]
  if (!next || (copy.order > column[at].order && copy.order < next.order)) return { todos: [...todos, copy], todo: copy }
  const place = new Map(column.map((t, i) => [t.id, i]))
  const todo = { ...copy, order: at + 0.5 }
  return { todos: [...todos.map((t) => ({ ...t, order: place.get(t.id) ?? t.order })), todo], todo }
}

export type TodoPatch = {
  title?: string
  status?: Status
  priority?: Priority | null
  tags?: string[]
  description?: string
  notes?: string
  links?: string[]
  project?: string | null
  /** Replaces the whole wait; null clears it. `by` is a to-do id once the worker resolved it. */
  wait?: Wait | null
  /** Who ticks it done (`by` in a request); used only when this patch moves it to done. */
  doneBy?: string
  /** A full path; null clears it. */
  codeFolder?: string | null
  /** `YYYY-MM-DD`; null clears it. A request may also say `today`, `tomorrow` or a weekday. */
  due?: string | null
  /** A repeat rule; null clears it. */
  repeat?: string | null
}

/** Validates an outside patch; a string names the first bad field. */
export function parsePatch(input: unknown): TodoPatch | string {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return 'expected an object'
  const r = input as Record<string, unknown>
  const patch: TodoPatch = {}
  if ('title' in r) {
    if (typeof r.title !== 'string' || !r.title.trim()) return 'title must be a non-empty string'
    // One line: a break in a title would write lines of its own into a list file.
    patch.title = r.title.replace(/[\r\n\u2028\u2029]+/g, ' ').trim()
  }
  if ('status' in r) {
    if (!isStatus(r.status)) return `status must be one of ${STATUSES.map((s) => `"${s}"`).join(', ')}`
    patch.status = r.status
  }
  if ('priority' in r) {
    const priority = r.priority
    if (priority !== null && !isPriority(priority)) return 'priority must be "high", "med", "low" or null'
    patch.priority = priority
  }
  if ('tags' in r) {
    const tags = r.tags
    if (!Array.isArray(tags) || !tags.every((t) => typeof t === 'string')) return 'tags must be a list of strings'
    patch.tags = [...new Set(tags.map((t: string) => t.replace(/^#+/, '').trim().toLowerCase()).filter(Boolean))]
  }
  for (const field of TEXT_FIELDS) {
    if (!(field in r)) continue
    const text = r[field]
    if (typeof text !== 'string') return `${field} must be a string (markdown)`
    if (text.length > TEXT_MAX) return `${field} must be at most ${TEXT_MAX} characters`
    patch[field] = text
  }
  if ('project' in r) {
    const project = r.project
    if (project !== null && typeof project !== 'string') return 'project must be a name (string) or null'
    const name = typeof project === 'string' ? project.replace(/\s+/g, ' ').trim() : ''
    if (name.length > PROJECT_MAX) return `project must be at most ${PROJECT_MAX} characters`
    patch.project = name || null
  }
  if ('links' in r) {
    const links = r.links
    if (!Array.isArray(links) || !links.every((l) => typeof l === 'string')) return 'links must be a list of URLs'
    const urls: string[] = []
    for (const text of links) {
      const url = normalizeLink(text)
      if (!url) return `not a link: ${text.slice(0, 80)} (use an http(s) URL or owner/repo#123)`
      if (!urls.includes(url)) urls.push(url)
    }
    if (urls.length > LINKS_MAX) return `at most ${LINKS_MAX} links`
    patch.links = urls
  }
  if ('wait' in r) {
    const wait = parseWait(r.wait)
    if (typeof wait === 'string') return wait
    patch.wait = wait
  }
  if ('by' in r) {
    if (typeof r.by !== 'string') return 'by must be a name (string): who ticks it done'
    const name = r.by.replace(/\s+/g, ' ').replace(UNSAFE, '').replace(/\s+/g, ' ').trim()
    if (name.length > DONE_BY_MAX) return `by must be at most ${DONE_BY_MAX} characters`
    if (name) patch.doneBy = name
  }
  if ('codeFolder' in r) {
    const folder = cleanCodeFolder(r.codeFolder)
    if (folder !== null && typeof folder === 'object') return folder.error
    patch.codeFolder = folder
  }
  if ('due' in r) {
    const due = typeof r.due === 'string' ? dueInput(r.due.trim(), Date.now()) : null
    if (r.due !== null && !due) return 'due must be a date such as "2027-01-20", "today", "tomorrow", a weekday such as "friday", or null'
    patch.due = due
  }
  if ('repeat' in r) {
    const rule = typeof r.repeat === 'string' ? repeatInput(r.repeat) : null
    if (r.repeat !== null && !rule) return 'repeat must be "daily", "weekly", "monthly", "yearly", a count such as "2w" (d, w, m or y), or null'
    patch.repeat = rule
  }
  return patch
}

/** `answer`: the change is the user's (the panel, the CLI, a drag), so leaving review answers its Needs you lines. */
export type ChangeBy = { answer?: boolean }

/**
 * A new status puts the to-do first in it and sets or clears `doneAt` and `doneBy`; a real change stamps `updatedAt`.
 * With `answer`, a move out of review marks its Needs you lines answered; an agent event or report never does.
 */
export function updateTodo(
  todos: readonly Todo[],
  id: string,
  patch: TodoPatch,
  now: number,
  by: ChangeBy = {}
): { todos: Todo[]; todo: Todo } | null {
  const old = todos.find((t) => t.id === id)
  if (!old) return null
  const todo = patched(old, patch, now, by, {
    project: (name) => canonicalProject(todos.filter((t) => t.id !== id), name),
    top: (status) => edgeOrder(todos, status, 'first', id)
  })
  return { todos: todos.map((t) => (t.id === id ? todo : t)), todo }
}

/** `old` with `patch`: the rule of `updateTodo`, which asks the list only for a project's spelling and a column's top. */
function patched(
  old: Todo,
  patch: TodoPatch,
  now: number,
  by: ChangeBy,
  list: { project: (name: string) => string; top: (status: Status) => number }
): Todo {
  const { wait, doneBy, codeFolder, due, repeat, ...rest } = patch
  const todo: Todo = { ...old, ...rest }
  // A tag already there stays as it is; a new one must be one a list file can hold.
  if (patch.tags) todo.tags = [...new Set(patch.tags.map((t) => (old.tags.includes(t) ? t : cleanTag(t))).filter(Boolean))]
  if (due) todo.due = due
  else if (due === null) delete todo.due
  if (repeat) todo.repeat = repeat
  else if (repeat === null) delete todo.repeat
  if (wait) todo.wait = wait
  else if (wait === null) delete todo.wait
  if (codeFolder) todo.codeFolder = codeFolder
  else if (codeFolder === null) delete todo.codeFolder
  if (patch.project) todo.project = list.project(patch.project)
  if (patch.status && patch.status !== old.status) {
    todo.order = list.top(patch.status)
    todo.doneAt = patch.status === 'done' ? now : null
    if (patch.status === 'done' && doneBy) todo.doneBy = doneBy
    else delete todo.doneBy
    // You took it out of review: its Needs you lines were answered. They stay as notes but need no one back in review.
    if (by.answer && old.status === 'review') todo.notes = answeredNotes(todo.notes)
  }
  const keys = Object.keys(patch) as (keyof TodoPatch)[]
  if (keys.some((k) => JSON.stringify(todo[k]) !== JSON.stringify(old[k]))) todo.updatedAt = now
  return todo
}

/** What a bulk edit can set on every to-do it names; null clears. */
export type BulkPatch = Pick<TodoPatch, 'status' | 'priority' | 'project' | 'due'>
export type BulkChange = { delete: true } | { patch: BulkPatch }

/** Whether `change` would do anything to `todo`; a project spelled otherwise is the same project. */
export function bulkChanges(todo: Todo, change: BulkChange): boolean {
  if ('delete' in change) return true
  const { status, priority, project, due } = change.patch
  return (
    (status !== undefined && status !== todo.status) ||
    (priority !== undefined && priority !== todo.priority) ||
    (project !== undefined && (project?.toLowerCase() ?? null) !== (todo.project?.toLowerCase() ?? null)) ||
    (due !== undefined && due !== (todo.due ?? null))
  )
}

/**
 * Makes one change to every to-do in `ids`, for the panel and the worker: a delete leaves their sub-issues top level, as a single
 * delete does; a patch is the user's own change to each, as `updateTodo` makes it. `found`: the ids that named a to-do, once each.
 */
export function bulkTodos(todos: readonly Todo[], ids: readonly string[], change: BulkChange, now: number): { todos: Todo[]; found: string[] } {
  const at = new Map<string, number>()
  for (const [i, t] of todos.entries()) {
    const id = t.id
    if (!at.has(id)) at.set(id, i)
  }
  const found = [...new Set(ids)].filter((id) => at.has(id))
  if ('delete' in change) {
    const gone = new Set(found)
    const kept = todos.filter((t) => !gone.has(t.id)).map((t) => (t.parentId && gone.has(t.parentId) ? { ...t, parentId: null } : t))
    return { todos: kept, found }
  }
  // What `updateTodo` would ask the whole list for each time, kept up to date instead: the column's lowest order, and the
  // first two to-dos in the named project (a to-do takes the spelling of the first one that is not itself).
  const { status, project } = change.patch
  const next = [...todos]
  let lowest = Infinity
  if (status) for (const t of next) if (t.status === status) lowest = Math.min(lowest, t.order)
  const name = project?.toLowerCase()
  let first = Infinity
  let second = Infinity
  const inProject = (i: number): void => {
    if (i === first || i === second) return
    if (i < first) [first, second] = [i, first]
    else if (i < second) second = i
  }
  if (name) for (const [i, t] of next.entries()) if (second === Infinity && t.project?.toLowerCase() === name) inProject(i)
  const changed = new Map<string, Todo>()
  // Last first: a new status puts each at the top of its column, so they end up in the order given.
  for (const id of [...found].reverse()) {
    const i = at.get(id)!
    const old = next[i]
    const todo = patched(old, change.patch, now, { answer: true }, {
      project: (given) => {
        const other = first === i ? second : first
        return other === Infinity ? given : next[other].project!
      },
      top: () => (lowest === Infinity ? 0 : lowest - 1)
    })
    next[i] = todo
    changed.set(id, todo)
    if (status && old.status !== status) lowest = todo.order
    if (name) inProject(i)
  }
  return { todos: next.map((t) => changed.get(t.id) ?? t), found }
}

/** Every checklist box outside fenced code, unticked. */
function unticked(markdown: string): string {
  const lines = markdown.split('\n')
  const fenced = fencedLines(lines)
  return lines.map((line, i) => (fenced[i] ? line : line.replace(CHECK_LINE, '$1[ ]'))).join('\n')
}

/**
 * The one place a recurring to-do makes its next occurrence: for each to-do that was not done in `before` and is done in
 * `after` with a `repeat`, the rule moves to a new ready to-do. So a to-do already done, or one that arrives done, makes
 * none, and ticking it again after a reopen finds no rule. The new one's id comes from the old one (repeat.ts `nextId`):
 * where it is already there, none is added.
 */
export function spawnRepeats(before: readonly Todo[], after: Todo[], now: number): Todo[] {
  const open = new Set(before.filter((t) => !isDone(t)).map((t) => t.id))
  let todos = after
  for (const ticked of after) {
    const { repeat, ...old } = ticked
    if (!repeat || !isDone(ticked) || !open.has(ticked.id)) continue
    todos = todos.map((t) => (t.id === ticked.id ? { ...old, updatedAt: now } : t))
    const id = nextId(ticked.id, ticked.due)
    if (todos.some((t) => t.id === id)) continue
    todos = [
      ...todos,
      {
        id,
        ref: '',
        title: ticked.title,
        status: 'ready',
        priority: ticked.priority,
        tags: ticked.tags,
        description: unticked(ticked.description),
        notes: '',
        links: ticked.links,
        sessions: [],
        project: ticked.project,
        parentId: ticked.parentId,
        order: edgeOrder(todos, 'ready', 'last'),
        createdAt: now,
        updatedAt: now,
        doneAt: null,
        ...(ticked.codeFolder ? { codeFolder: ticked.codeFolder } : {}),
        due: nextDue(ticked.due, repeat, now),
        repeat
      }
    ]
  }
  return todos
}

/** Moves `id` into `status` before `beforeId` (null: last). When no number is left between its new neighbours, that status is numbered anew. */
export function moveTodo(
  todos: readonly Todo[],
  id: string,
  status: Status,
  beforeId: string | null,
  now: number,
  by: ChangeBy = {}
): { todos: Todo[]; todo: Todo } | null {
  const moved = updateTodo(todos, id, { status }, now, by)
  if (!moved) return null
  const column = moved.todos.filter((t) => t.status === status && t.id !== id).sort(byOrder)
  const at = beforeId === null ? -1 : column.findIndex((t) => t.id === beforeId)
  const prev = at === -1 ? column[column.length - 1] : column[at - 1]
  const next = at === -1 ? undefined : column[at]
  let order =
    prev && next ? (prev.order + next.order) / 2 : prev ? prev.order + 1 : next ? next.order - 1 : 0
  let list = moved.todos
  if (prev && next && (order <= prev.order || order >= next.order)) {
    const place = new Map(column.map((t, i) => [t.id, i]))
    list = list.map((t) => ({ ...t, order: place.get(t.id) ?? t.order }))
    order = at - 0.5
  }
  const old = todos.find((t) => t.id === id)
  const changed = order !== old?.order || status !== old.status
  const todo = { ...moved.todo, order, updatedAt: changed ? now : moved.todo.updatedAt }
  return { todos: list.map((t) => (t.id === id ? todo : t)), todo }
}

const sameSession = (a: Pick<Session, 'terminalId' | 'sessionId' | 'workspaceId'>, b: Session): boolean =>
  (a.terminalId !== null && a.terminalId === b.terminalId) ||
  (a.sessionId !== null && a.sessionId === b.sessionId) ||
  (a.terminalId === null && a.sessionId === null && b.terminalId === null && b.sessionId === null && a.workspaceId === b.workspaceId)

/** The sessions that keep an agent off "Not on a to-do": an open to-do's, and a done one's while its turn lasts (ticked mid-turn). */
export const linkedSessions = (todos: readonly Todo[]): Session[] =>
  todos.flatMap((t) => (isDone(t) ? t.sessions.filter((s) => s.state !== null && s.state !== 'done') : t.sessions))

type Ranked = { state: AgentState; since: number }
const stateRank = (state: AgentState): number => (state === 'done' ? 2 : state === 'working' ? 1 : 0)
/** Sorts listed agents: the ones that need you, then working, then done; the newest of each first. The first on a terminal is its row. */
export const agentOrder = (a: Ranked, b: Ranked): number => stateRank(a.state) - stateRank(b.state) || b.since - a.since

/** Puts `session` first, replacing records of the same terminal or session; a working agent starts the to-do. */
export function linkSession(
  todos: readonly Todo[],
  id: string,
  session: Omit<Session, 'at' | 'startedAt'>,
  now: number
): { todos: Todo[]; todo: Todo } | null {
  const old = todos.find((t) => t.id === id)
  if (!old) return null
  const same = old.sessions.filter((s) => sameSession(session, s))
  // A record that finished or has no state ends its run: linking it again starts a new one.
  const running = same.filter((s) => s.state !== 'done' && s.state !== null)
  const start = session.state === 'working' && (old.status === 'backlog' || old.status === 'ready')
  // An agent put back to work in review: Stop puts it back there. A reopened to-do gets none, or Stop would tick it again.
  const again = session.state === 'working' && old.status === 'review' && !running.length
  const from = start || again ? old.status : running.find((s) => s.from)?.from
  const linked: Session = {
    ...session,
    ...(from ? { from } : {}),
    terminalId: session.terminalId ?? same.find((s) => s.terminalId)?.terminalId ?? null,
    sessionId: session.sessionId ?? same.find((s) => s.sessionId)?.sessionId ?? null,
    at: now,
    startedAt: running.length ? Math.min(...running.map((s) => s.startedAt)) : now
  }
  const sessions = [linked, ...old.sessions.filter((s) => !same.includes(s))].slice(0, SESSIONS_MAX)
  const moved = updateTodo(todos, id, start ? { status: 'doing' } : {}, now)
  if (!moved) return null
  const todo = { ...moved.todo, sessions, updatedAt: now }
  return { todos: moved.todos.map((t) => (t.id === id ? todo : t)), todo }
}

/** Marks why the turn of the agent in `terminalId` failed, on the open to-dos it is linked to; null when none waits for that. */
export function markStopped(todos: readonly Todo[], terminalId: string, stopped: Stopped): Todo[] | null {
  let changed = false
  const next = todos.map((t) => {
    // Working again since the read began: the failure is old news.
    const hit = (s: Session): boolean => s.terminalId === terminalId && s.state === 'done' && !s.stopped
    if (isDone(t) || !t.sessions.some(hit)) return t
    changed = true
    return { ...t, sessions: t.sessions.map((s) => (hit(s) ? { ...s, stopped } : s)) }
  })
  return changed ? next : null
}

/** The limit resets now due and not yet told, with the list that marks them told; null when there is none. */
export function takeResets(todos: readonly Todo[], now: number): { todos: Todo[]; reset: Todo[] } | null {
  const reset: Todo[] = []
  const due = (s: Session): boolean => !!s.stopped?.resetsAt && s.stopped.resetsAt <= now && !s.stopped.told
  const next = todos.map((t) => {
    if (isDone(t) || !t.sessions.some(due)) return t
    const changed = { ...t, sessions: t.sessions.map((s) => (due(s) ? { ...s, stopped: { ...s.stopped!, told: true as const } } : s)) }
    reset.push(changed)
    return changed
  })
  return reset.length ? { todos: next, reset } : null
}

/** Null when the to-do or the session (by `sessionKey`) is missing. */
export function unlinkSession(
  todos: readonly Todo[],
  id: string,
  key: string,
  now: number
): { todos: Todo[]; todo: Todo } | null {
  const old = todos.find((t) => t.id === id)
  if (!old || !old.sessions.some((s) => sessionKey(s) === key)) return null
  const todo = { ...old, sessions: old.sessions.filter((s) => sessionKey(s) !== key), updatedAt: now }
  return { todos: todos.map((t) => (t.id === id ? todo : t)), todo }
}

/** Its agent has a turn under way: working, or waiting for you. */
export const agentRunning = (s: Session): boolean => s.state === 'working' || agentNeedsYou(s)

/**
 * As `unlinkSession`, for a stopped agent: the to-do also goes back to the status it had before that start, unless another
 * agent still works on it or the status was moved on by hand (only Doing and In review come from the agent).
 */
export function stopSession(
  todos: readonly Todo[],
  id: string,
  key: string,
  now: number
): { todos: Todo[]; todo: Todo } | null {
  const session = todos.find((t) => t.id === id)?.sessions.find((s) => sessionKey(s) === key)
  const unlinked = session && unlinkSession(todos, id, key, now)
  if (!session || !unlinked) return null
  const { todo } = unlinked
  if (!session.from || session.from === 'done' || (todo.status !== 'doing' && todo.status !== 'review') || todo.sessions.some(agentRunning)) return unlinked
  return updateTodo(unlinked.todos, id, { status: session.from }, now)
}

export type AgentEvent = {
  terminalId?: string
  sessionId?: string
  state: AgentState
  /** `mainAgent.outcome` of `agent.status.changed`. */
  outcome?: string
}

const FAILED = ['failure', 'cancellation', 'interruption']
/** Agent states a person resumes from. */
const ANSWERING = ['waiting', 'blocked', 'done']

/** Records a live agent state on matching sessions and moves their to-dos; null when nothing changes. */
export function applyAgentEvent(todos: readonly Todo[], event: AgentEvent, now: number): Todo[] | null {
  const matches = (s: Session): boolean =>
    (event.terminalId !== undefined && s.terminalId === event.terminalId) ||
    (event.sessionId !== undefined && s.sessionId === event.sessionId)
  let next: Todo[] = [...todos]
  let changed = false
  for (const old of todos) {
    // A done to-do is left alone, but for its agent's turn ending: ticked mid-turn, it would read `working` for good.
    const ticked = isDone(old)
    if ((ticked && event.state !== 'done') || !old.sessions.some(matches)) continue
    let touched = false
    const sessions = old.sessions.map((s) => {
      if (!matches(s) || (ticked && (s.state === 'done' || s.state === null))) return s
      const { stopped, ...kept } = s
      const updated: Session = {
        ...(event.state === 'done' ? s : kept),
        state: event.state,
        terminalId: event.terminalId ?? s.terminalId,
        sessionId: event.sessionId ?? s.sessionId
      }
      if (updated.state === s.state && updated.terminalId === s.terminalId && updated.sessionId === s.sessionId) return s
      touched = true
      // An agent that goes live after it finished, or after a link with no state, starts a new run.
      const fresh = (s.state === 'done' || s.state === null) && event.state !== 'done'
      return { ...updated, at: now, startedAt: fresh ? now : s.startedAt }
    })
    // Out of review only when an agent starts working again: Orca repeats `working` for one already working (a title update).
    const resumed = old.sessions.some((s) => matches(s) && s.state !== 'working')
    const status =
      event.state === 'working' && (old.status === 'backlog' || old.status === 'ready' || (old.status === 'review' && resumed))
        ? 'doing'
        : event.state === 'done' &&
            old.status === 'doing' &&
            !FAILED.includes(event.outcome ?? '') &&
            old.sessions.some((s) => matches(s) && s.state !== 'done') &&
            !sessions.some(agentRunning)
          ? 'review'
          : null
    if (status) {
      touched = true
      // Only a person resumes a stopped or waiting agent (an answer typed in its terminal, a prompt approved): out of review, that answers its Needs you lines.
      const answer = status === 'doing' && old.status === 'review' && old.sessions.some((s) => matches(s) && ANSWERING.includes(s.state ?? ''))
      next = updateTodo(next, old.id, { status }, now, { answer })?.todos ?? next
    }
    if (!touched) continue
    changed = true
    // Stop puts the to-do back here. Out of review it may be the run Start began, whose agent read as done while it booted.
    const from = (s: Session): Status => (old.status === 'review' ? (s.from ?? old.status) : old.status)
    const kept = status === 'doing' ? sessions.map((s) => (matches(s) ? { ...s, from: from(s) } : s)) : sessions
    next = next.map((t) => (t.id === old.id ? { ...t, sessions: kept, updatedAt: now } : t))
  }
  return changed ? next : null
}

/** The description, notes and links, one data block each (untrusted.ts); empty ones are blank. */
function promptDetails(todo: Todo): string[] {
  return [dataBlock('description', todo.description), dataBlock('notes', todo.notes), dataBlock('links', todo.links.map((url) => `- ${url}`).join('\n'))]
}

/** `DATA_NOTE` before the first block of `parts`, when there is one: it says the blocks are data. */
const withDataNote = (parts: readonly string[]): string[] => (parts.some((part) => part.includes('<dandori-data')) ? [DATA_NOTE, ...parts] : [...parts])

/** Where a pasted image is saved, from the repo's root. */
export const IMAGE_DIR = '.dandori/images'
/** An image reaches the worker in parts of base64 this long, at most this many: Orca refuses a panel message over 64 KB, or 120 in 10 seconds. */
export const IMAGE_PART_CHARS = 48_000
export const IMAGE_PARTS = 90

/** The first line an agent reads about a to-do: its address (its id until it has one) and title, cleaned and on that line, but in no data block. */
const todoLine = (todo: Todo): string => promptLine(`Dandori to-do ${todo.ref || todo.id}: ${todo.title}`)

/** What a new agent is told: with `folder`, first to work there; then the address and title, description, notes and links; last the report `footer` (reports.ts), when given. */
/** `typed`: your own words in place of the to-do's lines. */
export function agentPrompt(todo: Todo, folder?: string | null, footer?: string | null, typed?: string): string {
  // A to-do can come from a repo's file: none of its control characters reach the agent's terminal.
  const lines = typed === undefined ? [todoLine(todo), ...withDataNote(promptDetails(todo))] : [typed]
  return [folder ? folderLine(folder) : '', ...lines, footer ?? ''].filter(Boolean).join('\n\n')
}

/** What an agent asked to split a to-do is told: not to do it, the to-do as Start gives it, then `footer` (reports.ts splitFooter). */
export function splitPrompt(todo: Todo, folder: string | null | undefined, footer: string): string {
  return `Split this Dandori to-do into sub-issues; do not do it.\n\n${agentPrompt(todo, folder, footer)}`
}

/** What an agent asked to review a to-do is told: not to carry it on, the to-do as Start gives it, then `footer` (reports.ts reviewFooter). */
export function reviewPrompt(todo: Todo, folder: string | null | undefined, footer: string): string {
  return `Review the work done for this Dandori to-do; do not do more work on it.\n\n${agentPrompt(todo, folder, footer)}`
}

/** What an agent asked to flesh a to-do out is told: not to do it, the to-do as Start gives it, then `footer` (reports.ts fleshFooter). */
export function fleshPrompt(todo: Todo, folder: string | null | undefined, footer: string): string {
  return `Flesh out this Dandori to-do with a description and a checklist; do not do it.\n\n${agentPrompt(todo, folder, footer)}`
}

// No `orca plugin dev request` line: a plugin cannot learn its own key or whether it is a development load.
// So the agent reports back by appending a line to an inbox file the worker reads instead (the `footer`, reports.ts).
/** What an agent is handed: the address and title, the file in file mode, the description, notes and links, then with `all` its parent or sub-issues; last the report `footer`, when given. */
export function handoffText(todo: Todo, file?: string | null, all: readonly Todo[] = [], footer?: string | null): string {
  const parent = parentOf(all, todo)
  const children = childrenOf(all, todo.id)
  const family = dataBlock(
    parent ? 'parent' : 'sub-issues',
    parent
      ? [`Sub-issue of ${parent.ref || parent.id}: ${parent.title}`, parent.description.trim()].filter(Boolean).join('\n\n')
      : children.length
        ? `Sub-issues:\n${children.map((c) => `- ${c.ref || c.id} (${STATUS_NAME[c.status]}): ${c.title}`).join('\n')}`
        : ''
  )
  return [todoLine(todo), file ? `File: ${file}` : '', ...withDataNote([...promptDetails(todo), family]), footer ?? '']
    .filter(Boolean)
    .join('\n\n')
}

/**
 * A to-do as plain Markdown, for a doc, an issue or a chat: `# REF Title`, a line of its status, priority, due date, project and
 * labels, the description as written (its checklist with it), the sub-issues as a checklist, then the links. No notes: they are the
 * agents' log, not the to-do.
 */
export function todoMarkdown(todo: Todo, all: readonly Todo[] = []): string {
  const facts = [
    STATUS_NAME[todo.status],
    todo.priority ? `${PRIORITY_LABEL[todo.priority]} priority` : '',
    todo.due ? `due ${todo.due}` : '',
    todo.project ? `project ${todo.project}` : '',
    todo.tags.length ? todo.tags.map((t) => `#${t}`).join(' ') : ''
  ].filter(Boolean)
  const children = childrenOf(all, todo.id)
  return [
    `# ${todo.ref ? `${todo.ref} ` : ''}${todo.title}`,
    facts.join(' · '),
    todo.description.trim(),
    children.length ? `## Sub-issues\n\n${children.map((c) => `- [${isDone(c) ? 'x' : ' '}] ${c.ref ? `${c.ref} ` : ''}${c.title}`).join('\n')}` : '',
    todo.links.length ? `## Links\n\n${todo.links.map((url) => `- ${url}`).join('\n')}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')
}

const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', med: 'Medium', low: 'Low' }

// terminal.sendText types text as-is (a newline would submit early): one bracketed paste with CR line breaks and no control bytes, as Orca pastes its own prompts.
/** `text` as a single paste for an agent's prompt. */
/** `text` without the control characters a terminal would act on; line breaks and tabs stay. */
export const noControls = (text: string): string => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')

export const asPaste = (text: string): string =>
  `\x1b[200~${text.replace(/\r\n?|\n/g, '\r').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')}\x1b[201~`

/** Typed before the to-do pasted into a running agent: the agent reads a line outside the paste as the user's own ask, so it starts the work instead of asking what the paste is for. */
export const SEND_LEAD = 'Work on this to-do: '

export const toggledStatus = (todo: Todo): Status => (isDone(todo) ? 'ready' : 'done')

export function cyclePriority(priority: Priority | null): Priority | null {
  if (priority === null) return 'high'
  if (priority === 'high') return 'med'
  if (priority === 'med') return 'low'
  return null
}

export function matchesPriority(todo: Todo, priority: PriorityFilter): boolean {
  if (priority === 'any') return true
  return (todo.priority ?? 'none') === priority
}

/** An open to-do due within the filter; any to-do with no filter. */
export function matchesDue(todo: Todo, due: DueFilter, now: number): boolean {
  if (due === 'any') return true
  if (isDone(todo) || !todo.due) return false
  if (due === 'overdue') return todo.due < localDay(now)
  const d = new Date(now)
  return todo.due <= localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + (due === 'week' ? 6 : 0)).getTime())
}

export function matchesStatus(todo: Todo, filter: Filter): boolean {
  if (filter === 'all') return true
  if (filter === 'active') return ACTIVE.includes(todo.status)
  if (filter === 'waiting') return isWaiting(todo)
  if (filter === 'needs') return needsYou(todo)
  return todo.status === filter
}

/** Whether a label of `t` holds `part`, as search compares them: `part` is folded (fold.ts). */
export const hasTag = (t: Pick<Todo, 'tags'>, part: string): boolean => t.tags.some((tag) => foldText(tag).includes(part))

/** One folded search word: `#label`, `!priority`, `+project` and `@agent` (a name's start) read that field alone; any other word, the text. */
function matchesTerm(t: Todo, term: string): boolean {
  // A number after # is an issue number in a title or link.
  if (/^#\D/.test(term)) return hasTag(t, term.slice(1))
  if (term === '!high' || term === '!med' || term === '!low') return t.priority === term.slice(1)
  if (term.startsWith('+')) return !!t.project && foldText(t.project).startsWith(term.slice(1))
  // `@claude`: a to-do with a session of that agent (a name's start), or one an agent reported done.
  if (/^@\S/.test(term)) {
    const who = term.slice(1)
    return t.sessions.some((s) => !!s.agent && foldText(s.agent).startsWith(who)) || foldText(t.doneBy ?? '').startsWith(who)
  }
  const holds = (text: string): boolean => foldText(text).includes(term)
  return (
    holds(t.ref) ||
    holds(t.title) ||
    hasTag(t, term) ||
    holds(t.description) ||
    holds(t.notes) ||
    t.links.some(holds) ||
    t.sessions.some((s) => holds(s.workspace) || (!!s.agent && holds(s.agent)))
  )
}

export function visibleTodos(
  todos: readonly Todo[],
  filter: Filter,
  query: string,
  narrow: Narrow = 'any',
  withSnoozed = false
): Todo[] {
  const { priority, due, sort = 'manual' } = narrowed(narrow)
  const now = Date.now()
  const terms = foldText(query).split(/\s+/).filter((w) => w && w !== '#' && w !== '+' && w !== '@')
  // A snoozed to-do is out of the lists until it wakes, except in the Waiting tab and when a word is searched for.
  const hide = !withSnoozed && filter !== 'waiting' && terms.length === 0
  return todos
    .filter((t) => {
      if (!matchesStatus(t, filter) || !matchesPriority(t, priority) || !matchesDue(t, due, now)) return false
      if (hide && hiddenBySnooze(t, now)) return false
      return terms.every((term) => matchesTerm(t, term))
    })
    .sort(byOrder)
    .sort(BY_SORT[sort])
}

/** `all`, `none`, `project:<name>`, `repo:<owner/repo>` or `workspace:<id>`. */
export type Scope = 'all' | 'none' | `project:${string}` | `repo:${string}` | `workspace:${string}`

export function parseScope(value: unknown): Scope {
  if (value === 'none') return 'none'
  if (typeof value === 'string' && /^(project|repo|workspace):.+/.test(value)) return value as Scope
  return 'all'
}

/** `owner/repo` of a GitHub or GitLab URL, or null. */
export function repoOf(href: string): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter(Boolean)
  const host = url.hostname.replace(/^www\./, '')
  if (host === 'github.com') return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null
  if (host === 'gitlab.com') {
    const dash = parts.indexOf('-')
    const project = dash === -1 ? parts : parts.slice(0, dash)
    return project.length >= 2 ? project.join('/') : null
  }
  return null
}

/** A repo's short name: the last folder of a local path, else the repo as given. */
export function repoLabel(repo: string): string {
  if (!/^(\/|~|[A-Za-z]:[\\/])/.test(repo)) return repo
  return repo.split(/[\\/]/).filter(Boolean).pop() ?? repo
}

/** What makes two spellings one repo: a path's case, separators and trailing slash do not; `owner/name` only its case. */
export function repoKey(repo: string): string {
  const path = /^(\/|~|[A-Za-z]:[\\/])/.test(repo)
  return (path ? repo.replace(/\\/g, '/').replace(/(.)\/+$/, '$1') : repo).toLowerCase()
}

/** `repos`: lower-case project → the repo it is linked to, which a repo focus also matches. */
export function matchesScope(todo: Todo, scope: Scope, repos: ReadonlyMap<string, string> = new Map()): boolean {
  if (scope === 'all') return true
  if (scope === 'none') return todo.project === null
  const [kind, ...rest] = scope.split(':')
  if (kind === 'workspace') return todo.sessions.some((s) => s.workspaceId === rest.join(':'))
  const name = rest.join(':').toLowerCase()
  if (kind === 'project') return todo.project?.toLowerCase() === name
  const repo = repoKey(rest.join(':'))
  const own = todo.project ? repos.get(todo.project.toLowerCase()) : undefined
  if (own !== undefined && repoKey(own) === repo) return true
  return todo.links.some((href) => repoKey(repoOf(href) ?? '') === repo)
}

/** The focused workspace as the list follows it: its id, else its name and branch; terminal changes keep it. */
export function workspaceKey(context: { workspaceId?: string; displayName: string; branch: string } | null): string | null {
  if (!context) return null
  return context.workspaceId ?? `${context.displayName}\n${context.branch}`
}

/**
 * The scope that follows a workspace (its `workspaces.list` row): a project linked to its repo (one with a folder,
 * then the first by name), else the repo when a to-do links it, else all. Worktrees of a repo share it.
 */
export function followScope(
  row: { project: string | null } | null | undefined,
  projects: readonly { name: string; repo: string | null; folder: string | null }[],
  todos: readonly Todo[]
): Scope {
  const key = row?.project?.toLowerCase()
  if (!key) return 'all'
  const linked = projects
    .filter((p) => p.repo && repoKey(p.repo) === repoKey(key))
    .sort((a, b) => Number(b.folder !== null) - Number(a.folder !== null) || a.name.localeCompare(b.name))
  if (linked.length) return `project:${linked[0].name}`
  for (const t of todos) {
    const repo = t.links.flatMap((href) => repoOf(href) ?? []).find((r) => r.toLowerCase() === key)
    if (repo) return `repo:${repo}`
  }
  return 'all'
}

/**
 * Projects (every record, even empty, then any other a to-do names), repos (from links and linked projects) and
 * workspaces with their open counts; a workspace is named by its newest session.
 */
export function scopesOf(
  todos: readonly Todo[],
  records: readonly { name: string; repo: string | null }[] = []
): {
  projects: { name: string; open: number }[]
  repos: { name: string; open: number }[]
  workspaces: { id: string; name: string; open: number }[]
  noProject: number
} {
  const projects = new Map<string, { name: string; open: number }>()
  const repos = new Map<string, { name: string; open: number }>()
  const workspaces = new Map<string, { id: string; name: string; open: number; at: number }>()
  const linked = new Map<string, string>()
  for (const p of records) {
    projects.set(p.name.toLowerCase(), { name: p.name, open: 0 })
    if (p.repo) {
      linked.set(p.name.toLowerCase(), p.repo)
      const id = repoKey(p.repo)
      if (!repos.has(id)) repos.set(id, { name: p.repo, open: 0 })
    }
  }
  let noProject = 0
  for (const t of todos) {
    const open = isDone(t) ? 0 : 1
    if (t.project) {
      const entry = projects.get(t.project.toLowerCase()) ?? { name: t.project, open: 0 }
      entry.open += open
      projects.set(t.project.toLowerCase(), entry)
    } else noProject += open
    const own = t.project ? linked.get(t.project.toLowerCase()) : undefined
    const named = new Map([...t.links.flatMap((href) => repoOf(href) ?? []), ...(own ? [own] : [])].map((r) => [repoKey(r), r]))
    for (const [key, repo] of named) {
      const entry = repos.get(key) ?? { name: repo, open: 0 }
      entry.open += open
      repos.set(key, entry)
    }
    const seen = new Set<string>()
    for (const s of t.sessions) {
      const entry = workspaces.get(s.workspaceId) ?? { id: s.workspaceId, name: s.workspace, open: 0, at: s.at }
      if (s.at > entry.at) Object.assign(entry, { name: s.workspace, at: s.at })
      if (!seen.has(s.workspaceId)) entry.open += open
      seen.add(s.workspaceId)
      workspaces.set(s.workspaceId, entry)
    }
  }
  const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name)
  return {
    projects: [...projects.values()].sort(byName),
    repos: [...repos.values()].sort(byName),
    workspaces: [...workspaces.values()].map(({ id, name, open }) => ({ id, name, open })).sort(byName),
    noProject
  }
}

/** Reuses an existing project's spelling (`nova` → `Nova`). */
export function canonicalProject(todos: readonly Todo[], name: string): string {
  const lower = name.toLowerCase()
  return todos.find((t) => t.project?.toLowerCase() === lower)?.project ?? name
}

export const PROJECT_MAX = 60

/** The first `max` characters of `text`, one fewer where the cut would leave half an emoji. */
export const cutText = (text: string, max: number): string => (text.length > max ? text.slice(0, max).replace(/[\ud800-\udbff]$/, '') : text)

/** The project a to-do made in a workspace of `repo` gets: the Dandori project linked to it, else the repo's name. */
export function agentProject(
  repo: string | null,
  projects: readonly { name: string; repo: string | null; folder: string | null }[],
  todos: readonly Todo[]
): string | null {
  if (!repo) return null
  const scope = followScope({ project: repo }, projects, todos)
  if (scope.startsWith('project:')) return scope.slice('project:'.length)
  return canonicalProject(todos, cutText(repo.replace(/\s+/g, ' ').trim(), PROJECT_MAX).trim()) || null
}

/** Whether the focus picker's `scope` shows an agent of a workspace of `repo`, which is on no to-do yet. */
export function agentInScope(
  agent: { repo: string | null; workspaceId: string },
  scope: Scope,
  projects: readonly { name: string; repo: string | null; folder: string | null }[],
  todos: readonly Todo[]
): boolean {
  if (scope === 'all') return true
  if (scope === 'none') return !agent.repo
  const rest = scope.slice(scope.indexOf(':') + 1)
  if (scope.startsWith('workspace:')) return agent.workspaceId === rest
  if (!agent.repo) return false
  const key = repoKey(agent.repo)
  if (scope.startsWith('repo:')) return repoKey(rest) === key
  const name = rest.toLowerCase()
  return (
    agentProject(agent.repo, projects, todos)?.toLowerCase() === name ||
    projects.some((p) => p.name.toLowerCase() === name && p.repo !== null && repoKey(p.repo) === key)
  )
}

export const AGENT_TITLE_MAX = 200

/** The title of a to-do made from an agent: its task, else its terminal title, without spinner marks or invisible formatting characters, capped by characters. */
export function agentTitle(task: string | null, title: string | null, agent: string | null, workspace: string): string {
  const clean = (text: string | null): string =>
    [...(text ?? '').replace(/(?!\u200d)\p{Cf}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').replace(/^[^\p{L}\p{N}\p{Ps}"'#@/.]+/u, '')].slice(0, AGENT_TITLE_MAX).join('').trim()
  const name = clean(title)
  // A terminal still named after the program says nothing about the work.
  const bare = [agent, `${agent} code`, 'agent'].some((n) => n?.toLowerCase() === name.toLowerCase())
  return clean(task) || (bare ? '' : name) || `Agent work in ${workspace}`
}

export function priorityCounts(todos: readonly Todo[]): Record<Priority | 'none', number> {
  const result = { high: 0, med: 0, low: 0, none: 0 }
  for (const t of todos) result[t.priority ?? 'none']++
  return result
}

/** The tabs' counts. A snoozed to-do that is out of sight (`hiddenBySnooze`) counts only as `snoozed` and under Waiting. */
export function counts(all: readonly Todo[], now: number = Date.now()): Record<Filter | Status | 'open' | 'snoozed', number> {
  const todos = all.filter((t) => !hiddenBySnooze(t, now))
  const by = (status: Status): number => todos.filter((t) => t.status === status).length
  const done = by('done')
  const backlog = by('backlog')
  return {
    active: todos.length - done - backlog,
    backlog,
    done,
    all: todos.length,
    open: todos.length - done,
    ready: by('ready'),
    doing: by('doing'),
    review: by('review'),
    waiting: all.filter(isWaiting).length,
    needs: todos.filter(needsYou).length,
    snoozed: all.length - todos.length
  }
}

/** The line `dandori needs` writes into a to-do's notes when a step waits on the user. */
export const NEEDS_YOU_LINE = 'Needs you:'
/** What a Needs you line becomes once its to-do leaves review: you answered it. */
export const ANSWERED_LINE = 'Answered:'

/** `notes` with each Needs you line marked answered. */
export const answeredNotes = (notes: string): string =>
  notes
    .split('\n')
    .map((l) => (l.startsWith(NEEDS_YOU_LINE) ? ANSWERED_LINE + l.slice(NEEDS_YOU_LINE.length) : l))
    .join('\n')

/** An open to-do that needs you: an agent on it is blocked or waiting, or it is in review with a "Needs you:" line in its notes. */
export const needsYou = (todo: Todo): boolean =>
  !isDone(todo) &&
  (todo.sessions.some(agentNeedsYou) || (todo.status === 'review' && todo.notes.split('\n').some((l) => l.startsWith(NEEDS_YOU_LINE))))

/** The agent terminals Orca lists now, and the workspaces whose list failed (`agents.live`). */
export type LiveTerminals = { terminals: readonly string[]; failed: readonly string[] }

/**
 * `todos` without the needs-you sessions whose terminal Orca no longer lists: an agent that died while it waited
 * needs no one. A session in a workspace whose list failed, or without a terminal, is kept. The panel drops the same
 * ones (ui/view.ts staleTerminals); this is for the worker's status bar and notifications.
 */
export function withoutGoneAgents(todos: readonly Todo[], live: LiveTerminals): Todo[] {
  const alive = new Set(live.terminals)
  const failed = new Set(live.failed)
  const gone = (s: Session): boolean => agentNeedsYou(s) && s.terminalId !== null && !alive.has(s.terminalId) && !failed.has(s.workspaceId)
  return todos.map((t) => (t.sessions.some(gone) ? { ...t, sessions: t.sessions.filter((s) => !gone(s)) } : t))
}

export const STATUS_TEXT_MAX = 64
export const STATUS_TOOLTIP_MAX = 256
const clipTo = (text: string, max: number): string => (text.length > max ? `${cutText(text, max - 1)}…` : text)

/** The status bar item: what needs you first, then waiting, in progress and open; `warning` while anything needs you. */
export function statusBarText(todos: readonly Todo[], now: number = Date.now()): { text: string; tooltip: string; tone: 'neutral' | 'warning' } {
  const n = counts(todos, now)
  const needs = todos.filter(needsYou)
  const late = todos.filter((t) => !hiddenBySnooze(t, now) && matchesDue(t, 'overdue', now)).length
  const overdue = late ? `${late} overdue` : ''
  const waiting = todos.filter((t) => isWaiting(t) && !hiddenBySnooze(t, now)).length
  const snoozed = n.snoozed ? `${n.snoozed} snoozed` : ''
  const open = n.open ? `${n.open} open` : snoozed || 'No open to-dos'
  const text = [
    needs.length ? `${needs.length} ${needs.length === 1 ? 'needs' : 'need'} you` : '',
    overdue,
    waiting ? `${waiting} waiting` : '',
    n.doing ? `${n.doing} in progress` : '',
    open
  ]
  const breakdown = [overdue, waiting ? `${waiting} waiting` : '', n.doing ? `${n.doing} in progress` : '', n.review ? `${n.review} in review` : '', open, n.open ? snoozed : '']
  const tooltip = [
    needs.length ? `Needs you: ${needs.map((t) => `${t.ref || t.id} ${t.title}`).join(', ')}` : '',
    breakdown.filter(Boolean).join(', '),
    'Click to show or hide the right sidebar.'
  ]
  return {
    text: clipTo(text.filter(Boolean).join(' · '), STATUS_TEXT_MAX),
    // A long needs-you list clips the counts and the click hint off the tooltip; the text keeps the counts.
    tooltip: clipTo(tooltip.filter(Boolean).join('. '), STATUS_TOOLTIP_MAX),
    tone: needs.length ? 'warning' : 'neutral'
  }
}

/** Group 1: marker and indent; group 2: the tick. */
export const CHECK_LINE = /^(\s*[-*+]\s+)\[( |x|X)\](?=\s|$)/

/** A code fence opens on this line (group 1: indent; group 2: the backtick run; group 3: language) and closes on `closesFence`; the markdown renderer and `fencedLines` share both. As in CommonMark, the info string after the opener has no backtick, and a closing fence has no info string. */
// Each lookahead stops a part from handing characters on to the next one: without them a long line that fails backtracks quadratically.
export const FENCE_OPEN = /^([ \t]*)(`{3,}|~{3,})[ \t]*(?![ \t])([\w+#.-]*)(?![\w+#.-])(.*)$/
/** A closing fence candidate (group 1: the fence run). */
export const FENCE_CLOSE = /^\s*(`{3,}|~{3,})\s*$/

/** Whether this line opens a code fence: indent, run length, fence character and language, or null (CommonMark: a backtick fence's info string cannot hold a backtick). */
export function openFence(line: string): { indent: number; ticks: number; char: '`' | '~'; lang: string } | null {
  const match = FENCE_OPEN.exec(line)
  if (!match || (match[2][0] === '`' && match[4].includes('`'))) return null
  return { indent: match[1].length, ticks: match[2].length, char: match[2][0] as '`' | '~', lang: match[3] }
}

/** Whether this line closes a fence opened with `ticks` of `char`: a bare run of at least as many. */
export function closesFence(line: string, ticks: number, char: '`' | '~' = '`'): boolean {
  const run = FENCE_CLOSE.exec(line)
  return run !== null && run[1][0] === char && run[1].length >= ticks
}

/** For each line, whether it is a fence marker or inside one (an unclosed fence runs to the end): such lines render as code. */
export function fencedLines(lines: readonly string[]): boolean[] {
  let open: { ticks: number; char: '`' | '~' } | null = null
  return lines.map((line) => {
    if (open) {
      if (closesFence(line, open.ticks, open.char)) open = null
      return true
    }
    const fence = openFence(line)
    if (!fence) return false
    open = { ticks: fence.ticks, char: fence.char }
    return true
  })
}

/** Done and total checklist lines; lines in fenced code render as code, not boxes, so they are not counted. */
export function checklist(markdown: string): { done: number; total: number } {
  let done = 0
  let total = 0
  const lines = markdown.split('\n')
  const fenced = fencedLines(lines)
  for (const [i, line] of lines.entries()) {
    const match = fenced[i] ? null : CHECK_LINE.exec(line)
    if (!match) continue
    total++
    if (match[2] !== ' ') done++
  }
  return { done, total }
}

/** The checklist items as they render (fenced code holds none), in order; `at` is the index toggleChecklistItem takes. */
export function checklistItems(markdown: string): { done: boolean; text: string; at: number }[] {
  const items: { done: boolean; text: string; at: number }[] = []
  const lines = markdown.split('\n')
  const fenced = fencedLines(lines)
  let at = -1
  for (const [i, line] of lines.entries()) {
    const match = CHECK_LINE.exec(line)
    if (!match) continue
    at++
    if (!fenced[i]) items.push({ done: match[2] !== ' ', text: line.slice(match[0].length).trim(), at })
  }
  return items
}

export function toggleChecklistItem(markdown: string, index: number): string {
  let seen = -1
  return markdown
    .split('\n')
    .map((line) => {
      const match = CHECK_LINE.exec(line)
      if (!match || ++seen !== index) return line
      return `${match[1]}[${match[2] === ' ' ? 'x' : ' '}]${line.slice(match[0].length)}`
    })
    .join('\n')
}

/** Removes the index-th checklist line (counted like toggleChecklistItem) and returns its text; out of range changes nothing. */
export function removeChecklistItem(markdown: string, index: number): { markdown: string; text: string } {
  const lines = markdown.split('\n')
  let seen = -1
  const at = lines.findIndex((line) => CHECK_LINE.test(line) && ++seen === index)
  if (at === -1) return { markdown, text: '' }
  const text = lines[at].replace(CHECK_LINE, '').trim()
  lines.splice(at, 1)
  return { markdown: lines.join('\n'), text }
}

/** Text without its leading blank lines and trailing space, with `\n` ends. */
const bare = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd()
/** Whether `text` goes on from `head` on a new line, or is `head`. */
const goesOn = (text: string, head: string): boolean => text.startsWith(head) && /^[ \t]*(?:\n|$)/.test(text.slice(head.length))

/**
 * The text to save for an editor that started from `base` and now holds `typed`, over `stored`: lines added after `base`
 * meanwhile (an agent's) stay, after what was typed. Stored text changed any other way is replaced by what was typed.
 * The result stays within `TEXT_MAX`: an added line with no room is left out and given to `dropped`.
 */
export function mergeEdit(typed: string, base: string, stored: string, dropped?: (line: string) => void): string {
  const [old, now, mine] = [bare(base), bare(stored), bare(typed)]
  const added = old ? (goesOn(now, old) ? now.slice(old.length) : '') : now
  if (!added) return typed
  // Sent twice: the stored text already holds what was typed.
  if (mine && mine.startsWith(old) && goesOn(now, mine)) return stored
  const [gap] = /^(?:[ \t]*\n)*/.exec(added)!
  const body = added.slice(gap.length)
  const head = mine ? `${typed}${'\n'.repeat(old ? Math.min(2, gap.split('\n').length - 1) : 2)}` : ''
  const lines = body.split('\n')
  const left: string[] = []
  while (lines.length && `${head}${lines.join('\n')}`.length > TEXT_MAX) left.unshift(lines.pop()!)
  for (const line of left) if (line.trim()) dropped?.(line)
  const kept = lines.join('\n').trimEnd()
  return kept ? `${head}${kept}` : mine ? typed : ''
}

export function todoChecklist(todo: Todo): { done: number; total: number } {
  const a = checklist(todo.description)
  const b = checklist(todo.notes)
  return { done: a.done + b.done, total: a.total + b.total }
}

type Families = { byId: Map<string, Todo>; children: Map<string, Todo[]> }

/** Built once per list, as every card asks. A list is never changed in place (a change makes a new one), so it stays true. */
const families = new WeakMap<readonly Todo[], Families>()

function familiesOf(todos: readonly Todo[]): Families {
  let found = families.get(todos)
  if (found) return found
  found = { byId: new Map(), children: new Map() }
  for (const t of todos) {
    if (!found.byId.has(t.id)) found.byId.set(t.id, t)
    const parent = t.parentId
    if (parent === null) continue
    const siblings = found.children.get(parent)
    if (siblings) siblings.push(t)
    else found.children.set(parent, [t])
  }
  for (const siblings of found.children.values()) siblings.sort((a, b) => a.createdAt - b.createdAt)
  families.set(todos, found)
  return found
}

export const todoById = (todos: readonly Todo[], id: string): Todo | undefined => familiesOf(todos).byId.get(id)

/** A to-do's sub-issues, oldest first. */
export const childrenOf = (todos: readonly Todo[], id: string): Todo[] => [...(familiesOf(todos).children.get(id) ?? [])]

/** The to-do `todo` is a sub-issue of, if it still exists. */
export const parentOf = (todos: readonly Todo[], todo: Todo): Todo | null =>
  todo.parentId ? (familiesOf(todos).byId.get(todo.parentId) ?? null) : null

/** Why `childId` cannot be a sub-issue of `parentId` (one level, never itself), or null when it can. */
export function parentProblem(todos: readonly Todo[], childId: string, parentId: string): string | null {
  if (childId === parentId) return 'a to-do cannot be its own parent'
  const parent = todos.find((t) => t.id === parentId)
  if (!parent) return `no parent to-do with id ${parentId}`
  const name = parent.ref || parent.id
  if (parent.parentId) return `${name} is itself a sub-issue; sub-issues go one level deep`
  if (todos.some((t) => t.parentId === childId)) return 'a to-do with sub-issues cannot become a sub-issue'
  return null
}

/** How many of a to-do's sub-issues are done. */
export function subProgress(todos: readonly Todo[], id: string): { done: number; total: number } {
  const children = childrenOf(todos, id)
  return { done: children.filter(isDone).length, total: children.length }
}

/** `WEB-12`: prefix and number, of at most 15 digits so it stays exact as a number. */
export const REF_PATTERN = /^([A-Z0-9]{1,6})-([1-9]\d{0,14})$/

const stringOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

const parseStop = (value: unknown): { stopped?: Stopped } => {
  if (typeof value !== 'object' || value === null) return {}
  const v = value as Record<string, unknown>
  const resetsAt = typeof v.resetsAt === 'number' && Number.isFinite(v.resetsAt) ? { resetsAt: v.resetsAt } : {}
  return { stopped: { limit: v.limit === true, ...resetsAt, ...(v.told === true ? { told: true as const } : {}) } }
}

function parseSessions(value: unknown): Session[] {
  if (!Array.isArray(value)) return []
  return value
    .flatMap((v): Session[] => {
      if (typeof v !== 'object' || v === null) return []
      const r = v as Record<string, unknown>
      if (typeof r.workspaceId !== 'string' || !r.workspaceId) return []
      return [
        {
          workspaceId: r.workspaceId,
          workspace: typeof r.workspace === 'string' && r.workspace ? r.workspace : r.workspaceId,
          branch: stringOrNull(r.branch),
          agent: stringOrNull(r.agent),
          terminalId: stringOrNull(r.terminalId),
          sessionId: stringOrNull(r.sessionId),
          state: isAgentState(r.state) ? r.state : null,
          at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : 0,
          // Older records predate it: their last change stands in.
          startedAt:
            typeof r.startedAt === 'number' && Number.isFinite(r.startedAt)
              ? r.startedAt
              : typeof r.at === 'number' && Number.isFinite(r.at)
                ? r.at
                : 0,
          ...parseStop(r.stopped),
          ...(isStatus(r.from) && r.from !== 'done' ? { from: r.from } : {})
        }
      ]
    })
    .slice(0, SESSIONS_MAX)
}

/** Drops malformed records and migrates old shapes; a parentId naming no to-do (its parent was removed) reads as top-level. */
export function parseTodos(value: unknown): Todo[] {
  if (!Array.isArray(value)) return []
  const todos = parseTodoRecords(value)
  const byId = new Map(todos.map((t) => [t.id, t]))
  const badParent = (t: Todo): boolean => {
    if (t.parentId === null) return false
    const parent = byId.get(t.parentId)
    return !parent || parent.id === t.id || parent.parentId !== null
  }
  return todos.some(badParent) ? todos.map((t) => (badParent(t) ? { ...t, parentId: null } : t)) : todos
}

function parseTodoRecords(value: unknown[]): Todo[] {
  const seen = new Set<string>()
  return value.flatMap((v, index): Todo[] => {
    if (typeof v !== 'object' || v === null) return []
    const r = v as Record<string, unknown>
    if (typeof r.id !== 'string' || !r.id || typeof r.title !== 'string' || !r.title || seen.has(r.id)) return []
    seen.add(r.id)
    // Legacy: `todo` is now `ready`; `done: true` predates statuses.
    const status: Status = isStatus(r.status) ? r.status : r.status === 'todo' ? 'ready' : r.done === true ? 'done' : 'ready'
    const createdAt = typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0
    const doneAt = status === 'done' && typeof r.doneAt === 'number' && Number.isFinite(r.doneAt) ? r.doneAt : null
    const wait = storedWait(r.wait, r.id)
    const doneBy = status === 'done' ? cleanBy(r.doneBy) : undefined
    const createdBy = cleanBy(r.createdBy)
    const codeFolder = storedCodeFolder(r.codeFolder)
    return [
      {
        id: r.id,
        ref: typeof r.ref === 'string' && REF_PATTERN.test(r.ref) ? r.ref : '',
        title: r.title,
        status,
        priority: isPriority(r.priority) ? r.priority : null,
        tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string') : [],
        description: typeof r.description === 'string' ? r.description : '',
        notes: typeof r.notes === 'string' ? r.notes : '',
        links: Array.isArray(r.links)
          ? r.links.flatMap((l): string[] => {
              const url = typeof l === 'string' ? normalizeLink(l) : null
              return url ? [url] : []
            })
          : [],
        sessions: parseSessions(r.sessions),
        project: typeof r.project === 'string' && r.project.trim() ? cutText(r.project.trim(), PROJECT_MAX) : null,
        parentId: typeof r.parentId === 'string' && r.parentId ? r.parentId : null,
        order: typeof r.order === 'number' && Number.isFinite(r.order) ? r.order : index,
        createdAt,
        updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Math.max(createdAt, doneAt ?? 0),
        doneAt,
        ...(doneBy ? { doneBy } : {}),
        ...(createdBy ? { createdBy } : {}),
        ...(wait ? { wait } : {}),
        ...(codeFolder ? { codeFolder } : {}),
        ...(isDate(r.due) ? { due: r.due } : {}),
        ...(isRepeat(r.repeat) ? { repeat: r.repeat } : {})
      }
    ]
  })
}

export const TAG_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const
export type TagColor = (typeof TAG_COLORS)[number]

export const TAG_COLORS_KEY = 'tagColors'

export const isTagColor = (v: unknown): v is TagColor => TAG_COLORS.some((c) => c === v)

/** The picked colour, else a stable non-gray one from the name. */
export function tagColor(tag: string, picked: Readonly<Record<string, TagColor>>): TagColor {
  // Own properties only: `picked['constructor']` is a function, and a tag is user text.
  const chosen = Object.hasOwn(picked, tag) ? picked[tag] : undefined
  if (chosen && isTagColor(chosen)) return chosen
  let hash = 0
  for (const ch of tag) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return TAG_COLORS[1 + (hash % (TAG_COLORS.length - 1))]
}

export function parseTagColors(value: unknown): Record<string, TagColor> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([tag, color]): [string, TagColor][] => (tag && isTagColor(color) ? [[tag, color]] : []))
  )
}
