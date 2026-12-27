// Pure UI response parsers, DOM utilities, and host bridge wrapper extracted from app.ts.
import type { CodeFolder } from '../../codefolder'
import { isAgentState, normalizeLink, type PriorityFilter, type TextField, type Todo } from '../../model'
import type { RefreshSummary } from '../../todofile'
import { sendInParts } from '../bulk'
import type { KeyOf } from '../flip'
import { patiently } from '../startup'
import type { LiveAgents, Offer, PastSession, RunningAgent, StartWorktree, WorkspaceOption } from '../view'

export type Mode = 'panel' | 'board'

/** A to-do's file: its path, and whether it is an item of a list file. */
export type FileRef = { path: string; list: boolean }

export type FolderInfo = { folder: (CodeFolder & { found?: boolean }) | null; workspaceId: string | null; worktree: StartWorktree | null }

/** Menus that float under a typed field, which keeps focus and handles its own keys. */
export const fieldMenu = (name: string | undefined): boolean => name === 'project' || name === 'parent' || name === 'wait-by'
/** The details' pickers that list to-dos, by their field's id. */
export const TODO_PICKERS: Record<string, string> = { 'd-parent-find': 'parent', 'd-wait-find': 'wait-by' }
export const UI_KEY = 'ui'
/** `reports.tick`: the worker reads it by this name. */
export const TICK_SETTING = 'reports.tick'
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Links in typed text, and the first word that is not one. */
export function linksFrom(text: string): { urls: string[]; bad: string | null } {
  const words = text.split(/\s+/).filter(Boolean)
  const urls = words.flatMap((word) => normalizeLink(word) ?? [])
  return { urls, bad: words.find((word) => !normalizeLink(word)) ?? null }
}

/** Toggles `aria-invalid="true"` and keeps `errorId` synced in `aria-describedby` without clobbering other describedby ids. */
export function setFieldError(field: Pick<Element, 'getAttribute' | 'setAttribute' | 'removeAttribute'> | null, errorId: string, invalid: boolean): void {
  if (!field) return
  if (invalid) field.setAttribute('aria-invalid', 'true')
  else field.removeAttribute('aria-invalid')
  const ids = (field.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id && id !== errorId)
  if (invalid) ids.push(errorId)
  if (ids.length) field.setAttribute('aria-describedby', ids.join(' '))
  else field.removeAttribute('aria-describedby')
}

/** Filters pre-dialog delete targets against current state; drops any missing, modified, or no longer eligible. */
export function filterDeleteTargets(
  snapshot: ReadonlyMap<string, number>,
  current: readonly Pick<Todo, 'id' | 'updatedAt'>[],
  eligibleIds?: ReadonlySet<string>
): { kept: string[]; missing: number; changed: number } {
  const byId = new Map(current.map((t) => [t.id, t.updatedAt]))
  const kept: string[] = []
  let missing = 0
  let changed = 0
  for (const [id, updatedAt] of snapshot) {
    const now = byId.get(id)
    if (now === undefined) missing++
    else if (now !== updatedAt || (eligibleIds && !eligibleIds.has(id))) changed++
    else kept.push(id)
  }
  return { kept, missing, changed }
}

export const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** `folders.offers`' answer, keeping only well-formed offers. */
export function parseOffers(value: unknown): Offer[] {
  const list = fieldsOf(value).offers
  if (!Array.isArray(list)) return []
  return list.flatMap((item): Offer[] => {
    const o = fieldsOf(item)
    if (typeof o.repo !== 'string' || typeof o.folder !== 'string') return []
    return [{ repo: o.repo, folder: o.folder, project: typeof o.project === 'string' ? o.project : o.repo, source: o.source === 'default' ? 'default' : 'config' }]
  })
}

export function parseWorkspaces(value: unknown): { workspaces: WorkspaceOption[]; focused: string | null } {
  const r = fieldsOf(value)
  const workspaces = (Array.isArray(r.workspaces) ? r.workspaces : []).flatMap((item: unknown): WorkspaceOption[] => {
    const w = fieldsOf(item)
    return typeof w.id === 'string' && typeof w.name === 'string'
      ? [{ id: w.id, name: w.name, branch: typeof w.branch === 'string' ? w.branch : null }]
      : []
  })
  return { workspaces, focused: typeof r.focused === 'string' ? r.focused : null }
}

/** The focused row of `workspaces.list`, with its repo (`project`). */
export function focusedRow(value: unknown): { project: string | null } | null {
  const { workspaces, focused } = fieldsOf(value)
  const row = Array.isArray(workspaces) ? workspaces.map(fieldsOf).find((w) => typeof focused === 'string' && w.id === focused) : undefined
  return row ? { project: typeof row.project === 'string' && row.project ? row.project : null } : null
}

export function parseRecent(value: unknown): PastSession[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown): PastSession[] => {
    const r = fieldsOf(item)
    if (typeof r.sessionId !== 'string') return []
    return [
      {
        sessionId: r.sessionId,
        agent: typeof r.agent === 'string' ? r.agent : '',
        title: typeof r.title === 'string' ? r.title : '',
        updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : 0,
        running: r.running === true
      }
    ]
  })
}

const FOLDER_FROM = ['todo', 'parent', 'project', 'repo'] as const
const textOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

/** The `todos.folder` answer. */
export function parseFolder(value: unknown): FolderInfo {
  const r = fieldsOf(value)
  const from = FOLDER_FROM.find((f) => f === r.from)
  const w = r.worktree === null || typeof r.worktree !== 'object' ? null : fieldsOf(r.worktree)
  return {
    folder: typeof r.folder === 'string' && from ? { path: r.folder, from, ...(r.found === false ? { found: false } : {}) } : null,
    workspaceId: typeof r.workspaceId === 'string' ? r.workspaceId : null,
    worktree: w ? { projectId: textOrNull(w.projectId), project: textOrNull(w.project), reason: textOrNull(w.reason), on: w.on === true } : null
  }
}

/** Lower-case project → whether the worker finds its code folder, from `projects.list`. */
export function parseFound(value: unknown): Record<string, boolean> {
  return Object.fromEntries(
    (Array.isArray(value) ? value : []).flatMap((item: unknown): [string, boolean][] => {
      const p = fieldsOf(item)
      return typeof p.name === 'string' && typeof p.codeFolderFound === 'boolean' ? [[p.name.toLowerCase(), p.codeFolderFound]] : []
    })
  )
}

/** The repos open in Orca, as `workspaces.list` names them (`project`), each once. */
export function parseRepos(value: unknown): string[] {
  const list = fieldsOf(value).workspaces
  const names = (Array.isArray(list) ? list : []).flatMap((item: unknown): string[] => {
    const project = fieldsOf(item).project
    return typeof project === 'string' && project ? [project] : []
  })
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}

/** What a connect read, from its reply; missing counts are 0. */
export function parseSummary(value: unknown): RefreshSummary {
  const s = fieldsOf(value)
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const errors = (Array.isArray(s.errors) ? s.errors : []).flatMap((e: unknown) => {
    const f = fieldsOf(e)
    return typeof f.file === 'string' && typeof f.error === 'string' ? [{ file: f.file, error: f.error }] : []
  })
  return { added: num(s.added), updated: num(s.updated), removed: num(s.removed), errors }
}

/** The worker's `agents.tools`: terminal id to a tool name; anything else is dropped. */
export function parseToolsNow(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''))
}

/** The worker's `agents.live`; null when malformed, which drops nothing (as a failed list). */
export function parseLive(value: unknown): LiveAgents | null {
  const r = fieldsOf(value)
  if (!Array.isArray(r.terminals) || !Array.isArray(r.failed)) return null
  const strings = (v: unknown[]): string[] => v.filter((s): s is string => typeof s === 'string')
  return { terminals: strings(r.terminals), failed: strings(r.failed) }
}

export function parseRunning(value: unknown): RunningAgent[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown): RunningAgent[] => {
    const r = fieldsOf(item)
    if (typeof r.terminalId !== 'string' || !isAgentState(r.state)) return []
    return [
      {
        terminalId: r.terminalId,
        agent: typeof r.agent === 'string' ? r.agent : null,
        title: typeof r.title === 'string' ? r.title : null,
        state: r.state,
        workspace: typeof r.workspace === 'string' ? r.workspace : '',
        branch: typeof r.branch === 'string' ? r.branch : null
      }
    ]
  })
}

export const parsePriority = (v: unknown): PriorityFilter =>
  v === 'high' || v === 'med' || v === 'low' || v === 'none' ? v : 'any'

/** What layout motion follows in the list and the board: rows and cards by to-do, group headers and columns by status. */
export const ITEMS = '[data-drag-id], .group, .column'
export const itemKey: KeyOf = (el) => {
  if (el.dataset.dragId) return `id:${el.dataset.dragId}`
  if (el.matches('.column')) return `col:${el.querySelector('.column-head')?.id ?? ''}`
  if (el.matches('.group')) {
    const items = el.nextElementSibling
    const status = items instanceof HTMLElement ? items.dataset.dropStatus : undefined
    return `group:${status ?? el.dataset.kind ?? el.textContent ?? ''}`
  }
  return null
}

/** The blocks under the header, which glide when something above them opens or closes (search, the error bar, a filter note). */
export const BLOCKS = '.composer, .toolbar, .board-bar, #add-note, #filter-note, #view-note, #list, #board, #foot, #sections'
export const blockKey: KeyOf = (el) => el.id || ['composer', 'toolbar', 'board-bar'].find((c) => el.classList.contains(c)) || null

export function element<T extends HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error(`page markup is missing ${selector}`)
  return found
}

export const isTextField = (v: unknown): v is TextField => v === 'description' || v === 'notes'

/** Typing goes to inputs, textareas and the markdown editor. */
export const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)

/**
 * Requests that change no to-do: they read, or say what is held. Any other one is sent after a held bulk edit or tick, or
 * that would land on top of what was done next.
 */
const NO_SETTLE: ReadonlySet<string> = new Set([
  'data.exports',
  'effort.all',
  'notify.test',
  'todos.evidence',
  'todos.image',
  'todos.openImage',
  'agents.live',
  'agents.running',
  'agents.tools',
  'folders.default',
  'folders.offers',
  'projects.folders',
  'projects.list',
  'runs.deleting',
  'runs.kept',
  'runs.ticking',
  'runs.unticked',
  'sessions.recent',
  'todos.activity',
  'todos.folder',
  'todos.get',
  'workspaces.list'
])

/** The requests that list to-do ids: thousands of them do not fit one message, so they go in parts, answered as one. */
const PARTED: ReadonlySet<string> = new Set(['todos.bulk', 'runs.deleting', 'runs.kept', 'runs.ticking', 'runs.unticked'])

/** Orca's bridge as the app uses it, running `first` before every request that is not one of `NO_SETTLE`, and asking a refused read again. */
export function sendingAfter(first: () => void): typeof globalThis.orca {
  const host = globalThis.orca
  const send = host.plugin.request.bind(host.plugin) as (...args: unknown[]) => Promise<unknown>
  const request = (...args: unknown[]): Promise<unknown> => {
    const type = String(args[0])
    if (!NO_SETTLE.has(type)) first()
    return PARTED.has(type) ? sendInParts(args[1] as { ids: string[]; seen?: Record<string, unknown> }, (part) => send(type, part)) : send(...args)
  }
  return {
    ...host,
    plugin: { on: host.plugin.on.bind(host.plugin), request: request as typeof host.plugin.request },
    storage: { ...host.storage, get: (key: string) => patiently(() => host.storage.get(key)) },
    settings: { ...host.settings, get: ((...args: [string]) => patiently(() => host.settings.get(...args))) as typeof host.settings.get },
    shell: host.shell
  }
}

/** No wheel events for this long: the fingers rest or have lifted without momentum (see the swipe handler). */
export const SWIPE_IDLE_MS = 300

/** `Mon 7 Dec` for a `YYYY-MM-DD` date, used by row due announcements without eagerly loading calendar.ts. */
export function shortDayName(date: string): string {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const at = new Date(y, m - 1, d)
  return `${days[(at.getDay() + 6) % 7]} ${d} ${months[m - 1]}`
}

/** Whether something under the pointer can still scroll horizontally that way; then the swipe is its. */
export function scrollsAlong(target: EventTarget | null, sign: number): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue
    const overflow = getComputedStyle(el).overflowX
    const scrollable = el === document.scrollingElement ? overflow !== 'hidden' && overflow !== 'clip' : overflow === 'auto' || overflow === 'scroll'
    if (scrollable && (sign < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1)) return true
  }
  return false
}
