// Saved views: a name plus the list's filters, under their own storage key. The panel reads them; only the worker
// writes them, one at a time, so two panels do not lose each other's.
import { parseScope, repoKey, SORTS, type DueFilter, type Filter, type PriorityFilter, type Scope, type Sort, type Todo } from './model'

export const VIEWS_KEY = 'views'
export const VIEWS_MAX = 20
export const VIEW_NAME_MAX = 40
export const VIEW_QUERY_MAX = 200

/** `follow`: the view follows the open workspace, as the focus menu's Follow workspace does. */
export type ViewScope = Scope | 'follow'
export type ViewFilters = { filter: Filter; scope: ViewScope; priority: PriorityFilter; due: DueFilter; sort: Sort; query: string }
export type SavedView = ViewFilters & { id: string; name: string }

/** Built in, never stored: every open to-do due today or overdue (what the Due filter's Due today shows). */
export const TODAY_VIEW: SavedView = { id: 'today', name: 'Today', filter: 'all', scope: 'all', priority: 'any', due: 'today', sort: 'due', query: '' }

const pick = <T extends string>(value: unknown, of: readonly T[], fallback: T): T => of.find((v) => v === value) ?? fallback

/** The filters in `value`, each falling back to the unfiltered list's. */
export function parseFilters(value: unknown): ViewFilters {
  const r = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return {
    filter: pick<Filter>(r.filter, ['active', 'backlog', 'done', 'all', 'waiting'], 'active'),
    scope: r.scope === 'follow' ? 'follow' : parseScope(r.scope),
    priority: pick<PriorityFilter>(r.priority, ['any', 'high', 'med', 'low', 'none'], 'any'),
    due: pick<DueFilter>(r.due, ['any', 'overdue', 'today', 'week'], 'any'),
    sort: pick<Sort>(r.sort, SORTS, 'manual'),
    query: typeof r.query === 'string' ? r.query.slice(0, VIEW_QUERY_MAX) : ''
  }
}

/** The stored views; anything that is not one is dropped. */
export function parseViews(value: unknown): SavedView[] {
  const seen = new Set([TODAY_VIEW.id])
  const views: SavedView[] = []
  for (const item of Array.isArray(value) ? value : []) {
    if (typeof item?.id !== 'string' || !item.id || typeof item.name !== 'string' || !item.name.trim() || seen.has(item.id)) continue
    seen.add(item.id)
    views.push({ id: item.id, name: item.name.trim().slice(0, VIEW_NAME_MAX), ...parseFilters(item) })
  }
  return views.slice(0, VIEWS_MAX)
}

/** `views` after a project is renamed, matched ignoring case as its to-dos are; null when none names it. */
export function renameViewProject(views: readonly SavedView[], from: string, to: string): SavedView[] | null {
  const old = `project:${from.toLowerCase()}`
  const names = (v: SavedView): boolean => v.scope.toLowerCase() === old
  return views.some(names) ? views.map((v) => (names(v) ? { ...v, scope: `project:${to}` } : v)) : null
}

const words = (query: string): string => query.trim().toLowerCase().replace(/\s+/g, ' ')

/** Whether the list shows what `view` saved; `noTab`: the board, which has no status tab. */
export const sameFilters = (view: ViewFilters, now: ViewFilters, noTab = false): boolean =>
  (noTab || view.filter === now.filter) &&
  view.scope === now.scope &&
  view.priority === now.priority &&
  view.due === now.due &&
  view.sort === now.sort &&
  words(view.query) === words(now.query)

/** What `view` names that is no longer there, worded for a message. */
export function goneParts(view: ViewFilters, todos: readonly Todo[], projects: readonly { name: string; repo: string | null }[]): string[] {
  const gone: string[] = []
  const at = view.scope.indexOf(':')
  const kind = view.scope.slice(0, at)
  const name = view.scope.slice(at + 1)
  if (kind === 'project') {
    const lower = name.toLowerCase()
    if (![...projects.map((p) => p.name), ...todos.map((t) => t.project)].some((p) => p?.toLowerCase() === lower)) gone.push(`project ${name}`)
  } else if (kind === 'repo') {
    const key = repoKey(name)
    const linked = projects.some((p) => p.repo && repoKey(p.repo) === key)
    if (!linked && !todos.some((t) => t.links.some((l) => l.toLowerCase().includes(name.toLowerCase())))) gone.push(`repo ${name}`)
  } else if (kind === 'workspace' && !todos.some((t) => t.sessions.some((s) => s.workspaceId === name))) gone.push('that workspace')
  // `#12` is an issue number, not a label (see the search).
  for (const term of words(view.query).split(' ').filter((w) => /^#\D/.test(w)))
    if (!todos.some((t) => t.tags.some((tag) => tag.includes(term.slice(1))))) gone.push(`label ${term}`)
  return gone
}

/** `view` as it can still be applied: a gone project, repo or workspace shows all projects; a gone label stays in the search box. */
export const withoutGone = <V extends ViewFilters>(view: V, gone: readonly string[]): V => (gone.some((g) => !g.startsWith('label ')) ? { ...view, scope: 'all' } : view)
