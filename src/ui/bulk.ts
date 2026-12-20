// Bulk edit: what the selection bar offers, what a pick changes, and the words for it. app.ts holds the selection.
import { dueInput, dueText } from '../due'
import { scopesOf, STATUSES, STATUS_NAME, visibleTodos, type BulkChange, type BulkPatch, type Narrow, type Todo } from '../model'
import { projectColors, type Project } from '../projects'
import { esc } from './html'
import { CHECK_BOX_ON, DUE_ICON, menuHtml, PRIORITY_NAME, projectMark, rowPriorityItems, statusMark, TRASH_ICON, type MenuItem, type OpenMenu } from './view'
import { MARK } from './icons'

/** The done to-dos Clear done counts and deletes: only those the search and the priority filter leave in view. */
export const clearable = (todos: readonly Todo[], query: string, narrow: Narrow): Todo[] =>
  visibleTodos(todos, 'all', query, narrow).filter((t) => t.status === 'done')

/** Orca refuses a panel message over 65,536 bytes: a part's ids and their stamps stay under this, which leaves room for the rest. */
const PART_BYTES = 48_000

/**
 * Sends `request` whole when it is small, else in parts of its ids (and their `seen` stamps), all at once and the last part first, so a
 * new status leaves them in the order given. The answers are added up.
 */
export async function sendInParts<R extends { ids: readonly string[]; seen?: Record<string, unknown> }>(request: R, send: (part: R) => Promise<unknown>): Promise<unknown> {
  const parts: string[][] = [[]]
  let bytes = 0
  for (const id of request.ids) {
    const key = JSON.stringify(id).length + 1
    const cost = request.seen ? 2 * key + JSON.stringify(request.seen[id] ?? []).length : key
    if (bytes > 0 && bytes + cost > PART_BYTES) {
      parts.push([])
      bytes = 0
    }
    parts[parts.length - 1].push(id)
    bytes += cost
  }
  if (parts.length === 1) return send(request)
  const answers = await Promise.all(
    parts.reverse().map((ids) => send({ ...request, ids, ...(request.seen ? { seen: Object.fromEntries(ids.map((id) => [id, request.seen?.[id]])) } : {}) }))
  )
  const all = answers as ({ changed?: number; missing?: unknown[]; skipped?: unknown[] } | null)[]
  return { changed: all.reduce((n, a) => n + (a?.changed ?? 0), 0), missing: all.flatMap((a) => a?.missing ?? []), skipped: all.flatMap((a) => a?.skipped ?? []) }
}

const MENUS = [
  ['pick:status', 'Status'],
  ['pick:priority', 'Priority'],
  ['pick:project', 'Project'],
  ['pick:due', 'Due']
] as const

/** The choices of one of the bar's menus; `clear` choices are `none`. */
export function bulkItems(name: string, todos: readonly Todo[], projects: readonly Project[]): MenuItem[] {
  if (name === 'pick:status') return STATUSES.map((s) => ({ value: s, label: STATUS_NAME[s], mark: statusMark(s) }))
  if (name === 'pick:priority') return rowPriorityItems()
  if (name === 'pick:project') {
    const colors = projectColors(projects)
    return [
      ...scopesOf(todos, projects).projects.map((p) => ({ value: `project:${p.name}`, label: p.name, mark: projectMark(p.name, colors) })),
      { value: 'none', label: 'No project', mark: '<span class="project is-none"><span class="dot"></span></span>' }
    ]
  }
  return [
    { value: 'today', label: 'Today', mark: DUE_ICON.today },
    { value: 'tomorrow', label: 'Tomorrow', mark: MARK.tomorrow },
    { value: 'date', label: 'Pick a date…', mark: MARK.pickDate },
    { value: 'none', label: 'No due date', mark: MARK.noDue }
  ]
}

/** What picking `value` sets; a date is also taken as typed. Null when it sets nothing (the date field opens first, or no real date). */
export function bulkPatchOf(name: string, value: string, now: number): BulkPatch | null {
  if (name === 'pick:status') return { status: STATUSES.find((s) => s === value) }
  if (name === 'pick:priority') return { priority: value === 'high' || value === 'med' || value === 'low' ? value : null }
  if (name === 'pick:project') return { project: value === 'none' ? null : value.slice('project:'.length) }
  if (value === 'none') return { due: null }
  const due = dueInput(value, now)
  return due ? { due } : null
}

/** What the Undo bar says was done to `n` to-dos. */
export function bulkText(change: BulkChange, n: number, now: number = Date.now()): string {
  const many = `${n} to-do${n === 1 ? '' : 's'}`
  if ('delete' in change) return `${many} deleted`
  const { status, priority, project, due } = change.patch
  if (status) return `${many} set to ${STATUS_NAME[status]}`
  if (priority !== undefined) return priority ? `${many}: priority ${PRIORITY_NAME[priority]}` : `${many}: priority cleared`
  if (project !== undefined) return project ? `${many} moved to ${project}` : `${many}: project cleared`
  return due ? `${many}: due ${dueText(due, now)}` : `${many}: due date cleared`
}

/** What the panel says when a bulk change could not reach every to-do: `missing` were gone, `left` changed after it was chosen, `done` took it. */
export function leftText(change: BulkChange, missing: number, left: number, done: number): string {
  const of = (n: number): string => `${n} of the selected to-dos`
  return [
    left ? `${of(left)} ${left === 1 ? 'was left as it is: it' : 'were left as they are: they'} changed after you chose this.` : '',
    missing ? `${left ? missing : of(missing)} ${missing === 1 ? 'was' : 'were'} already gone.` : '',
    done ? `The rest were ${'delete' in change ? 'deleted' : 'changed'}.` : ''
  ]
    .filter(Boolean)
    .join(' ')
}

/** The ids from `from` to `to` in `order`, either way round; only `to` when `from` is not shown. */
export function rangeOf(order: readonly string[], from: string | null, to: string): string[] {
  const a = from === null ? -1 : order.indexOf(from)
  const b = order.indexOf(to)
  return a < 0 || b < 0 ? [to] : order.slice(Math.min(a, b), Math.max(a, b) + 1)
}

/** The bar over the list while selecting: the count, select all shown, leave, then the actions (off with nothing picked). */
export function pickBarHtml(count: number, shown: number, menu: OpenMenu, todos: readonly Todo[], projects: readonly Project[], note = ''): string {
  const menus = MENUS.map(([name, label]) => {
    const open = menu?.name === name && count > 0
    return menuHtml(name, esc(label), bulkItems(name, todos, projects), '', open, open && menu ? menu.active : -1, '', `Set ${label.toLowerCase()} of the selected`)
  }).join('')
  return `<div class="pick-head">
<p class="pick-count">${count} selected${note ? `. ${esc(note)}` : ''}</p>
<button class="text-btn" type="button" data-action="pick-all"${count >= shown ? ' disabled' : ''}>${CHECK_BOX_ON}Select all shown</button>
<button class="text-btn" type="button" data-action="pick-done" title="Leave selection (Esc)">Cancel</button>
</div>
<fieldset class="pick-actions" aria-label="Change the selected"${count === 0 ? ' disabled' : ''}>${menus}<button class="text-btn danger" type="button" data-action="pick-delete">${TRASH_ICON}Delete</button></fieldset>`
}
