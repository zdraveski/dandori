// List view, kanban board, wait groups, and memoized row/card HTML builders.
import {
  agentNeedsYou,
  checklistItems,
  counts,
  isDone,
  isWaiting,
  narrowed,
  STATUS_NAME,
  STATUSES,
  tagColor,
  visibleTodos,
  type DueFilter,
  type Filter,
  type Narrow,
  type PriorityFilter,
  type Todo,
  type Wait
} from '../../model'
import { icon16, MARK } from '../icons'
import { esc } from '../markdown'
import {
  NO_CHIPS,
  PICK_TICK,
  PRIORITY_NAME,
  STATE_NAME,
  STATUS_COLOR,
  agentName,
  chipWord,
  dueHtml,
  familyOf,
  isGone,
  labelsHtml,
  leaveClass,
  linksHtml,
  parentLabelHtml,
  pickRowHtml,
  placed,
  priorityChip,
  progressHtml,
  projectChip,
  quietHtml,
  refHtml,
  rowActionsHtml,
  rowActionsMenu,
  rowHtml,
  rowPriorityHtml,
  rowPriorityMenu,
  sessionChip,
  sessionStateName,
  shortDate,
  statusIcon,
  subChipHtml,
  type Colors,
  type Family,
  type Leaving,
  type LiveChips,
  type OpenMenu
} from './primitives'
import { toolLabel, WARN_ICON, withoutStale } from './header-sections'
import { latestReport } from './agent-panel'

/** What a wait holds on. */
export type WaitKind = 'until' | 'by' | 'for'

/** Weakest hold first: the Waiting tab's group order. */
const WAIT_KINDS: readonly WaitKind[] = ['until', 'by', 'for']

const WAIT_GROUP_NAME: Record<WaitKind, string> = { until: 'Snoozed', by: 'After another to-do', for: 'Needs a person' }

/** The part that holds a wait longest: a person only clears by hand, another task once it is done, a time by itself. */
export const waitKind = (wait: Wait): WaitKind => (wait.for ? 'for' : wait.by ? 'by' : 'until')

const WAIT_MARK: Record<WaitKind, string> = { until: MARK.waitUntil, by: MARK.waitBy, for: MARK.waitFor }

/** Waiting to-dos (done ones never wait) by the part that holds them longest; timed ones soonest first; empty groups left out. */
export function waitGroups(todos: readonly Todo[]): { kind: WaitKind; name: string; items: Todo[] }[] {
  const waiting = todos.filter(isWaiting)
  const until = (t: Todo): number => Date.parse(t.wait?.until ?? '')
  return WAIT_KINDS.map((kind) => {
    const items = waiting.filter((t) => t.wait && waitKind(t.wait) === kind)
    return { kind, name: WAIT_GROUP_NAME[kind], items: kind === 'until' ? items.sort((a, b) => until(a) - until(b)) : items }
  }).filter((g) => g.items.length > 0)
}

const DAY_NAME = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_MS = 86_400_000
const pad2 = (n: number): string => String(n).padStart(2, '0')

/** A wait's time in local time: `Fri 09:00` within six days either side of today, `20 Dec 09:00` further out. */
export function waitWhen(until: string, now: number): string {
  const d = new Date(until)
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  const midnight = (t: Date): number => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()
  const days = Math.round((midnight(d) - midnight(new Date(now))) / DAY_MS)
  return Math.abs(days) <= 6 ? `${DAY_NAME[d.getDay()]} ${time}` : `${shortDate(d.getTime(), now)} ${time}`
}

/** Time left on a wait, rounded up to the minute (`in 12 m`, `in 5 h 38 m`, `in 2 d 4 h`); `due now` once passed. */
export function waitCountdown(until: string, now: number): string {
  const ms = Date.parse(until) - now
  if (!(ms > 0)) return 'due now'
  const minutes = Math.ceil(ms / 60_000)
  if (minutes < 60) return `in ${minutes} m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `in ${hours} h${minutes % 60 ? ` ${minutes % 60} m` : ''}`
  const days = Math.floor(hours / 24)
  return `in ${days} d${hours % 24 ? ` ${hours % 24} h` : ''}`
}

type TodoIndex = {
  byId: Map<string, Todo>
  byRef: Map<string, Todo>
  byProject: Map<string, { name: string; total: number; done: number }>
}
const indexCache = new WeakMap<readonly Todo[], TodoIndex>()
function indexOf(all: readonly Todo[]): TodoIndex {
  let cached = indexCache.get(all)
  if (cached) return cached
  const byId = new Map<string, Todo>()
  const byRef = new Map<string, Todo>()
  const byProject = new Map<string, { name: string; total: number; done: number }>()
  for (const t of all) {
    byId.set(t.id, t)
    if (t.ref) {
      const ref = t.ref.toLowerCase()
      if (!byRef.has(ref)) byRef.set(ref, t)
    }
    const key = t.project?.toLowerCase() ?? ''
    const entry = byProject.get(key) ?? { name: t.project ?? 'No project', total: 0, done: 0 }
    if (t.project && entry.name === 'No project') entry.name = t.project
    entry.total++
    if (isDone(t)) entry.done++
    byProject.set(key, entry)
  }
  cached = { byId, byRef, byProject }
  indexCache.set(all, cached)
  return cached
}

/** The blocker a wait names: its id, else its address. */
const blockerOf = (all: readonly Todo[], by: string): Todo | undefined => {
  const { byId, byRef } = indexOf(all)
  return byId.get(by) ?? byRef.get(by.toLowerCase())
}

/** The open to-dos waiting on this one, each a link that opens it; empty once it is done. */
export function blocksHtml(todo: Todo, all: readonly Todo[]): string {
  if (isDone(todo)) return ''
  return all
    .filter((t) => !isDone(t) && t.wait?.by && blockerOf(all, t.wait.by)?.id === todo.id)
    .map(
      (t) =>
        `<button class="parent-link" type="button" data-action="open" data-id="${esc(t.id)}" title="Open ${esc(t.title)}">${t.ref ? `<span class="parent-ref">${esc(t.ref)}</span>` : ''}<span class="parent-title">${esc(t.title)}</span></button>`
    )
    .join('')
}

/** The agent on a to-do, when its newest session says one is (`Claude working`, `Codex needs you`). */
function whoOn(todo: Todo): string {
  const s = todo.sessions[0]
  return s?.state === 'working' || s?.state === 'blocked' || s?.state === 'waiting' ? `${agentName(s.agent)} ${STATE_NAME[s.state].toLowerCase()}` : ''
}

/** A waiting to-do's reasons, strongest hold first, as text and as escaped HTML (a timed one's countdown in its own span). */
export function waitParts(todo: Todo, all: readonly Todo[], now: number): { kind: WaitKind; text: string; html: string }[] {
  const wait = isWaiting(todo) ? todo.wait : undefined
  if (!wait) return []
  const parts: { kind: WaitKind; text: string; html: string }[] = []
  if (wait.for) parts.push({ kind: 'for', text: `for ${wait.for}`, html: esc(`for ${wait.for}`) })
  if (wait.by) {
    const blocker = blockerOf(all, wait.by)
    const who = blocker ? whoOn(blocker) : ''
    const text = `after ${blocker ? [blocker.ref, blocker.title].filter(Boolean).join(' ') : wait.by}${who ? ` · ${who}` : ''}`
    parts.push({ kind: 'by', text, html: esc(text) })
  }
  if (wait.until) {
    const when = `${wait.for || wait.by ? 'until' : 'Snoozed until'} ${waitWhen(wait.until, now)} · `
    const left = waitCountdown(wait.until, now)
    parts.push({ kind: 'until', text: when + left, html: `${esc(when)}<span class="wait-left" data-until="${esc(wait.until)}">${esc(left)}</span>` })
  }
  return parts
}

/** The reason line under a waiting row's title; empty when it does not wait. A click opens the details, as the title does. */
function waitLineHtml(todo: Todo, all: readonly Todo[], now: number): string {
  const parts = waitParts(todo, all, now)
  if (parts.length === 0) return ''
  const inner = parts.map((p) => `<span class="wait-part" data-kind="${p.kind}">${p.html}</span>`).join('')
  return `<span class="row-wait" data-action="open" data-id="${esc(todo.id)}">${inner}</span>`
}

const GUIDE_LINK = '<button class="link-btn" type="button" data-action="guide">How Dandori works</button>'

export const empty = (title: string, hint: string, more = ''): string =>
  `<div class="empty"><p class="empty-title">${esc(title)}</p><p class="empty-hint">${esc(hint)}</p>${more}</div>`

/** Rows a list group draws at first, and how many more each "Show more" adds: layout cost grows with the rows drawn. */
export const PAGE_ROWS = 100

export type ListGroup = { key: string; items: { t: Todo; child: boolean }[] }

/** How the list is grouped, but for the Waiting tab, which groups by what each wait holds on. */
export type Group = 'status' | 'project'

/** The status groups' rows, regrouped by project: by name, "no project" last. A nested sub-issue goes where its parent does. */
function projectGroups(groups: readonly ListGroup[]): ListGroup[] {
  const by = new Map<string, ListGroup['items']>()
  let name = ''
  for (const item of groups.flatMap((g) => g.items)) {
    if (!item.child) name = item.t.project?.toLowerCase() ?? ''
    const items = by.get(name)
    if (items) items.push(item)
    else by.set(name, [item])
  }
  return [...by].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b)).map(([project, items]) => ({ key: `proj:${project}`, items }))
}

/** The list's groups with every row, drawn or not, in order: `key` is a status, or `wait-` and a kind on the Waiting tab. */
export function listGroups(todos: readonly Todo[], current: Filter, query: string, priority: Narrow, leaving: Leaving = new Map(), nested = false, byProject = false): ListGroup[] {
  const shown = visibleTodos(placed(todos, leaving), current, query, priority)
  if (current === 'waiting') return waitGroups(shown).map((g) => ({ key: `wait-${g.kind}`, items: g.items.map((t) => ({ t, child: false })) }))
  const shownIds = new Set(shown.map((t) => t.id))
  // One pass, in shown order.
  const kids = new Map<string, Todo[]>()
  if (nested) {
    for (const t of shown) {
      if (t.parentId === null) continue
      const siblings = kids.get(t.parentId)
      if (siblings) siblings.push(t)
      else kids.set(t.parentId, [t])
    }
  }
  // Nested: each top row brings its shown sub-issues along, and the group counts them all.
  const groups = (['review', 'doing', 'ready', 'backlog', 'done'] as const)
    .map((status) => ({
      key: status,
      items: shown
        .filter((t) => t.status === status && !(nested && t.parentId !== null && shownIds.has(t.parentId)))
        .flatMap((t) => [{ t, child: false }, ...(kids.get(t.id) ?? []).map((c) => ({ t: c, child: true }))])
    }))
    .filter((g) => g.items.length > 0)
  return byProject ? projectGroups(groups) : groups
}

/** The to-dos before and after `id` in the list or board as shown (groups in order, rows in order), and its place; null when it is not in it. */
export function neighbours(groups: readonly ListGroup[], id: string): { prev: Todo | null; next: Todo | null; at: number; total: number } | null {
  const all = groups.flatMap((g) => g.items.map((i) => i.t))
  const at = all.findIndex((t) => t.id === id)
  if (at < 0) return null
  return { prev: all[at - 1] ?? null, next: all[at + 1] ?? null, at: at + 1, total: all.length }
}

const UP_ICON = icon16('<path d="m4.5 10 3.5-3.5 3.5 3.5"/>')
const DOWN_ICON = icon16('<path d="m4.5 6 3.5 3.5 3.5-3.5"/>')

/** Previous and next to-do in the list, beside the way back; empty when the to-do is not in the list or is its only row. */
export function stepperHtml(n: ReturnType<typeof neighbours>, mac = false): string {
  if (!n || n.total < 2) return ''
  const button = (to: Todo | null, dir: 'prev' | 'next'): string => {
    const name = dir === 'prev' ? 'Previous to-do' : 'Next to-do'
    const said = to ? `${name}: ${to.ref ? `${to.ref} ` : ''}${to.title}` : name
    return `<button class="icon-btn d-step-btn" type="button" data-action="step-todo" data-value="${dir}"${to ? ` data-id="${esc(to.id)}"` : ' disabled'} aria-label="${esc(said)}" title="${esc(said)} (${mac ? '⌥' : 'Alt+'}${dir === 'prev' ? '↑' : '↓'})">${dir === 'prev' ? UP_ICON : DOWN_ICON}</button>`
  }
  return `<span class="d-step-at" aria-hidden="true">${n.at} / ${n.total}</span>${button(n.prev, 'prev')}${button(n.next, 'next')}`
}

/** How many of a group's rows are drawn: `limit`, then on to the end of the last parent's sub-issues. */
function cutAt(items: ListGroup['items'], limit: number): number {
  let end = Math.min(limit, items.length)
  while (end < items.length && items[end].child) end++
  return end
}

/** The limit that draws `id`, and its group; null when it is drawn already or not in the list. */
export function capLimit(groups: readonly ListGroup[], limits: ReadonlyMap<string, number>, id: string): { key: string; limit: number } | null {
  for (const { key, items } of groups) {
    const at = items.findIndex((i) => i.t.id === id)
    if (at >= 0) return at < cutAt(items, limits.get(key) ?? PAGE_ROWS) ? null : { key, limit: at + 1 }
  }
  return null
}

/** The button under a list group or board column that draws the next `PAGE_ROWS`; `name` is read out with it. */
const moreHtml = (key: string, hidden: number, name: string): string =>
  `<button class="sec-more group-more" type="button" data-action="more-rows" data-value="${esc(key)}">Show more, ${hidden} hidden<span class="sr-only"> in ${esc(name)}</span></button>`

/** Nothing in scope and no filter on: Due, Priority and Sort have nothing to work on. A set filter keeps its menu, to be cleared there. */
export const bareScope = (todos: readonly Todo[], priority: PriorityFilter, due: DueFilter): boolean =>
  todos.length === 0 && priority === 'any' && due === 'any'

/** Whether a row or card can move up or down among its non-leaving peers in a manually ordered status group or board column. */
function rowMoveOf(
  items: ListGroup['items'],
  byId: ReadonlyMap<string, Todo>,
  target: Todo,
  child: boolean
): { up: boolean; down: boolean } | undefined {
  const real = byId.get(target.id) ?? target
  if (real !== target) return undefined
  const peers = items.filter((item) => {
    const itemReal = byId.get(item.t.id) ?? item.t
    if (itemReal !== item.t || item.child !== child) return false
    if (!child) return true
    return itemReal.parentId === real.parentId && itemReal.status === real.status
  })
  const at = peers.findIndex((item) => item.t.id === target.id)
  if (at < 0) return undefined
  return { up: at > 0, down: at < peers.length - 1 }
}

const rowMemo = new WeakMap<Todo, { key: string; html: string }>()
const cardMemo = new WeakMap<Todo, { key: string; html: string }>()
const colorSigCache = new WeakMap<Colors, string>()
function colorSig(colors: Colors): string {
  const hit = colorSigCache.get(colors)
  if (hit !== undefined) return hit
  const sig = Object.entries(colors)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}:${v}`)
    .join(',')
  colorSigCache.set(colors, sig)
  return sig
}

function todoLiveSig(todo: Todo, live: LiveChips | undefined, now: number): string {
  const parts: string[] = []
  if (todo.due) {
    const d = new Date(now)
    parts.push(`d:${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`)
  }
  if (todo.status === 'doing' && !todo.wait) {
    const lastAt = Math.max(todo.updatedAt, ...todo.sessions.map((s) => s.at))
    parts.push(`q:${Math.floor((now - lastAt) / 86_400_000)}`)
  }
  if (todo.sessions.length) {
    const chips = live ?? NO_CHIPS
    const first = todo.sessions[0]!
    const firstGone = isGone(first, chips.stale)
    const firstState = firstGone ? '' : sessionStateName(first, now)
    const firstWord = first.stopped ? '' : (chipWord(first, chips, now) ?? '')
    const sParts = todo.sessions.map((s) => {
      const tid = s.terminalId ?? ''
      const isStale = tid && chips.stale.has(tid) ? '1' : '0'
      const tool = tid ? (chips.tools?.[tid] ?? '') : ''
      return `${tid}:${isStale}:${tool}`
    })
    parts.push(`${firstGone ? 1 : 0}:${firstState}:${firstWord}|${sParts.join(';')}`)
  }
  return parts.join('|')
}

function hasOwnMenuOpen(id: string, menu: OpenMenu): boolean {
  return menu !== null && (menu.name === rowActionsMenu(id) || menu.name === rowPriorityMenu(id))
}

function familySig(f: Family): string {
  return `${f.parent?.id ?? ''}:${f.parent?.ref ?? ''}:${f.parent?.title ?? ''}|${f.subs.done}/${f.subs.total}`
}

/** Grouped by status once there is more than one; each group is a drop zone. `nested`: shown sub-issues sit under their shown parent instead of in their own group; `all`: every to-do, for parents out of scope. */
export function listHtml(
  todos: readonly Todo[],
  current: Filter,
  query: string,
  priority: Narrow,
  colors: Colors,
  showProject = true,
  leaving: Leaving = new Map(),
  projectColors: Colors = {},
  nested = false,
  all: readonly Todo[] = todos,
  connect: string | null = null,
  now: number = Date.now(),
  menu: OpenMenu = null,
  limits: ReadonlyMap<string, number> = new Map(),
  picked: ReadonlySet<string> | null = null,
  live?: LiveChips,
  byProject = false
): string {
  if (current === 'needs' && live) todos = withoutStale(todos, live.stale)
  const shown = visibleTodos(placed(todos, leaving), current, query, priority)
  if (shown.length === 0) {
    const q = query.trim()
    if (q) return empty('No matches', `Nothing matches “${q}”.`, '<p class="empty-actions"><button class="text-btn" type="button" data-action="clear-search">Clear search</button></p>')
    const { priority: level, due } = narrowed(priority)
    if (due !== 'any') return empty(due === 'overdue' ? 'Nothing overdue' : due === 'today' ? 'Nothing due today' : 'Nothing due in the next 7 days', 'Clear the filter to see the rest.')
    if (level !== 'any') {
      const what = level === 'none' ? 'without a priority' : `with ${PRIORITY_NAME[level]} priority`
      return empty(`No to-dos ${what}`, 'Clear the filter to see the rest.')
    }
    // A focused project with no to-dos at all, not yet connected, offers a folder.
    const offer =
      connect && todos.length === 0
        ? `<p class="empty-hint empty-connect">Keep this project's to-dos in a repo? <button class="link-btn" type="button" data-action="connect" data-tag="${esc(connect)}">Connect a folder</button></p>`
        : ''
    if (current === 'done') return empty('Nothing done yet', 'Finished to-dos show up here.', offer)
    if (current === 'backlog') return empty('Backlog is empty', 'Ideas and later work wait here until they are ready.', offer)
    if (current === 'waiting') return empty('Nothing is waiting', 'To-dos that wait on someone, another to-do or a time show up here.', offer)
    if (current === 'needs') return empty('Nothing needs you', 'To-dos whose agent waits for your answer, or that came back to review with a Needs you line, show up here.')
    // Nothing at all yet, as after installing: an interactive inline starter in place of a forced manual takeover.
    if (all.length === 0) {
      const samples = ['Fix login #auth !high', 'Review API docs !med', 'Ship dark mode +web due:friday']
      const pills = samples
        .map((s) => `<button class="starter-pill" type="button" data-action="starter-sample" data-value="${esc(s)}">+ ${esc(s)}</button>`)
        .join('')
      return `<div class="empty starter">
  <p class="empty-title">No to-dos yet</p>
  <ol class="starter-steps"><li><strong>Add a to-do</strong> above, or pick a sample below and press Enter</li><li><strong>Open it</strong> to add context or a checklist</li><li><strong>Start an agent</strong> in any workspace when ready</li></ol>
  <p class="starter-syntax"><code>#label</code> · <code>!priority</code> · <code>+project</code> · <code>due:day</code></p>
  <div class="starter-samples" role="group" aria-label="Sample to-dos">${pills}</div>
  ${offer}<p class="empty-actions"><button class="link-btn" type="button" data-action="copy-brief">Copy agent instructions</button>${GUIDE_LINK}${offer ? '' : '<button class="link-btn" type="button" data-action="connect">Connect a repo folder</button>'}</p>
</div>`
    }
    // A project with nothing in it has not finished anything.
    return empty(todos.length ? 'All clear' : 'No to-dos yet', 'Add one above — try “Fix login #auth !high +project”.', offer)
  }
  const byId = new Map(todos.map((t) => [t.id, t]))
  const projects = byProject && current !== 'waiting'
  const canReorder = (narrowed(priority).sort ?? 'manual') === 'manual' && !projects && current !== 'waiting'
  const groups = listGroups(todos, current, query, priority, leaving, nested, projects)
  const titled = groups.length > 1
  const cSig = colorSig(colors)
  const pSig = colorSig(projectColors)
  const row = (t: Todo, child: boolean, chip = showProject, move?: { up?: boolean; down?: boolean }): string => {
    const real = byId.get(t.id) ?? t
    if (picked) return pickRowHtml(real, colors, chip, projectColors, child, picked.has(t.id), now)
    const leaveCls = leaveClass(leaving, t.id, real !== t)
    const fam = familyOf(all, real)
    const wait = waitLineHtml(real, all, now)
    if (hasOwnMenuOpen(real.id, menu)) return rowHtml(real, colors, chip, leaveCls, projectColors, fam, child, wait, menu, now, live, move)
    const key = `${child ? 1 : 0}|${chip ? 1 : 0}|${leaveCls}|${familySig(fam)}|${wait}|${todoLiveSig(real, live, now)}|${cSig}|${pSig}`
    const cached = rowMemo.get(real)
    if (cached && cached.key === key) return cached.html
    const html = rowHtml(real, colors, chip, leaveCls, projectColors, fam, child, wait, menu, now, live, move)
    rowMemo.set(real, { key, html })
    return html
  }
  // The group's drawn rows, then the button for the rest.
  const cut = ({ key, items }: ListGroup, name: string): { rows: string; more: string } => {
    const end = cutAt(items, limits.get(key) ?? PAGE_ROWS)
    return {
      // Under a project heading a row of that project needs no chip; a nested sub-issue of another one keeps it.
      rows: items
        .slice(0, end)
        .map((i) => {
          const move = canReorder && menu?.name === rowActionsMenu(i.t.id) ? rowMoveOf(items, byId, i.t, i.child) : undefined
          return row(i.t, i.child, projects && `proj:${i.t.project?.toLowerCase() ?? ''}` === key ? false : showProject, move)
        })
        .join(''),
      more: end < items.length ? moreHtml(key, items.length - end, name) : ''
    }
  }
  // The Waiting tab groups by what each wait holds on, flat; a status drop makes no sense there, so no drop zones.
  if (current === 'waiting')
    return groups
      .map((g) => {
        const kind = g.key.slice('wait-'.length) as WaitKind
        const name = WAIT_GROUP_NAME[kind]
        const { rows, more } = cut(g, name)
        return `<h2 class="group wait-group" id="group-wait-${kind}" data-kind="${kind}" aria-label="${esc(name)}, ${countName(g.items.length)}"><span class="wait-mark">${WAIT_MARK[kind]}</span>${esc(name)}<span class="n">${g.items.length}</span></h2><div class="group-items" role="group" aria-labelledby="group-wait-${kind}" data-group="${esc(g.key)}">${rows}</div>${more}`
      })
      .join('')
  // Under the very first to-do only: a second one, or an agent on it, takes the line away.
  const only = all.length === 1 && !isDone(all[0]) && all[0].sessions.length === 0 && !query.trim() && !picked
  const tip = only ? '<p class="first-tip">Open it to add details or hand it to an agent.</p>' : ''
  if (projects) {
    const { byProject } = indexOf(all)
    return (
      groups
        .map((g) => {
          const project = g.key.slice('proj:'.length)
          const stats = byProject.get(project) ?? { name: 'No project', total: 0, done: 0 }
          const { rows, more } = cut(g, stats.name)
          const color = project ? tagColor(project, projectColors) : 'gray'
          const hid = `group-proj-${encodeURIComponent(g.key)}`
          return `<h2 class="group" id="${esc(hid)}" data-kind="${esc(g.key)}" data-color="${esc(color)}" aria-label="${esc(stats.name)}, ${stats.done} of ${stats.total} done"><span class="dot"></span><span class="group-name" title="${esc(stats.name)}">${esc(stats.name)}</span><span class="n">${stats.done}/${stats.total}</span></h2><div class="group-items" role="group" aria-labelledby="${esc(hid)}" data-group="${esc(g.key)}">${rows}</div>${more}`
        })
        .join('') + tip
    )
  }
  const drawn = groups
    .map((g) => {
      const status = g.key as Todo['status']
      const { rows, more } = cut(g, STATUS_NAME[status])
      return `${titled ? `<h2 class="group" id="group-${esc(status)}" data-color="${esc(STATUS_COLOR[status])}" aria-label="${esc(STATUS_NAME[status])}, ${countName(g.items.length)}"><span class="dot"></span>${esc(STATUS_NAME[status])}<span class="n">${g.items.length}</span></h2>` : ''}<div class="group-items"${titled ? ` role="group" aria-labelledby="group-${esc(status)}"` : ''} data-drop-status="${esc(status)}">${rows}</div>${more}`
    })
    .join('')
  return drawn + tip
}

/** The count in a group or column heading's spoken name. */
const countName = (n: number): string => `${n} to-do${n === 1 ? '' : 's'}`

/** What the agent asks: its "Needs you:" report line in review, else the tool a session that needs you waits to run. */
function askText(todo: Todo, live: LiveChips): string {
  if (isDone(todo)) return ''
  const report = latestReport(todo)
  if (report?.kind === 'needs' && report.text) return `Needs you: ${report.text}`
  for (const s of todo.sessions) {
    const tool = agentNeedsYou(s) && s.terminalId && !live.stale.has(s.terminalId) ? live.tools?.[s.terminalId] : undefined
    if (tool) return `Asks to run ${toolLabel(tool)}`
  }
  return ''
}

/** The first unticked checklist line, of the description and then the notes; '' for a done to-do or without one. */
function nextStep(todo: Todo): string {
  if (isDone(todo)) return ''
  return [todo.description, todo.notes].flatMap(checklistItems).find((i) => !i.done && i.text)?.text ?? ''
}

/** Title; then priority (at the same spot on every card), parent, project and labels (capped to 2 + +N); then a quiet footer of ref, progress, sub-issues, links and agent session. */
function cardHtml(todo: Todo, colors: Colors, showProject: boolean, leaving: string, projectColors: Colors, family: Family, wait: string, now: number, live: LiveChips = NO_CHIPS, menu: OpenMenu = null, picked: ReadonlySet<string> | null = null, move?: { up?: boolean; down?: boolean }): string {
  const id = esc(todo.id)
  if (picked) {
    const isPicked = picked.has(todo.id)
    const meta = [
      todo.priority ? priorityChip(todo.priority) : '',
      dueHtml(todo, now),
      showProject && todo.project ? projectChip(todo.project, projectColors) : '',
      labelsHtml(todo, colors, 2),
      refHtml(todo, 'card-ref')
    ].join('')
    return `<article class="card is-picking${isPicked ? ' is-picked' : ''}${isDone(todo) ? ' is-done' : ''}" data-drag-id="${id}"><button class="pick-row pick-card" type="button" role="checkbox" aria-checked="${isPicked}" data-action="pick" data-id="${id}" aria-labelledby="pick-card-title-${id}" aria-describedby="pick-card-meta-${id}"><span class="pick-box" aria-hidden="true">${PICK_TICK}</span><span class="pick-body"><span class="card-title" id="pick-card-title-${id}">${esc(todo.title)}</span><span class="card-meta" id="pick-card-meta-${id}"><span class="sr-only">${esc(STATUS_NAME[todo.status])}</span>${meta}</span></span></button></article>`
  }
  const ownMenuOpen = hasOwnMenuOpen(todo.id, menu)
  const cacheKey = ownMenuOpen ? '' : `${showProject ? 1 : 0}|${leaving}|${familySig(family)}|${wait}|${todoLiveSig(todo, live, now)}|${colorSig(colors)}|${colorSig(projectColors)}`
  if (!ownMenuOpen) {
    const cached = cardMemo.get(todo)
    if (cached && cached.key === cacheKey) return cached.html
  }
  const ask = askText(todo, live)
  const next = nextStep(todo)
  const lines =
    (ask ? `<p class="card-ask" id="card-ask-${id}" title="${esc(ask)}">${WARN_ICON}<span>${esc(ask)}</span></p>` : '') +
    (next ? `<p class="card-next" id="card-next-${id}" title="${esc(next)}">Next: ${esc(next)}</p>` : '')
  const meta = [
    todo.priority ? rowPriorityHtml(todo, menu) : '',
    dueHtml(todo, now),
    parentLabelHtml(family.parent),
    showProject && todo.project ? projectChip(todo.project, projectColors) : '',
    labelsHtml(todo, colors, 2)
  ].join('')
  const quiet = family.subs.total ? '' : quietHtml(todo, now, live.stale)
  const foot = [refHtml(todo, 'card-ref'), quiet, progressHtml(todo), subChipHtml(family.subs), linksHtml(todo, 2), sessionChip(todo, live, now)].join('')
  // The stretched title button holds the card's accessible name & description so no button nests inside an interactive <article>.
  const described = [wait ? `card-wait-${id}` : '', ask ? `card-ask-${id}` : '', next ? `card-next-${id}` : '', meta ? `card-meta-${id}` : '', foot ? `card-foot-${id}` : ''].filter(Boolean).join(' ')
  const status = `${isWaiting(todo) ? 'Waiting, ' : ''}${STATUS_NAME[todo.status]}`
  const html = `<article class="card${isDone(todo) ? ' is-done' : ''}${leaving}" draggable="true" data-drag-id="${id}">
  <div class="card-head">${statusIcon(todo)}<button class="card-open" type="button" data-action="open" data-id="${id}" aria-labelledby="card-title-${id} card-status-${id}"${described ? ` aria-describedby="${described}"` : ''}><span class="card-title" id="card-title-${id}"><span>${esc(todo.title)}</span></span></button>${rowActionsHtml(todo, menu, move, now)}</div>${wait.replace('class="row-wait"', () => `class="row-wait" id="card-wait-${id}"`)}${lines}${meta ? `<div class="card-meta" id="card-meta-${id}">${meta}</div>` : ''}${foot ? `<div class="card-foot" id="card-foot-${id}">${foot}</div>` : ''}<span class="sr-only" id="card-status-${id}">, ${esc(status)}</span>
</article>`
  if (!ownMenuOpen) cardMemo.set(todo, { key: cacheKey, html })
  return html
}

/** The board's columns with every card, drawn or not, in order, empty ones too: `key` is `col-` and the status. */
export function boardGroups(todos: readonly Todo[], query: string, priority: Narrow, leaving: Leaving = new Map()): ListGroup[] {
  const shown = visibleTodos(placed(todos, leaving), 'all', query, priority)
  return STATUSES.map((status) => ({ key: `col-${status}`, items: shown.filter((t) => t.status === status).map((t) => ({ t, child: false })) }))
}

/** One line above a board with no card to show, which says why, as the list's empty state does; empty when a card shows. */
export function boardHintHtml(todos: readonly Todo[], query: string, priority: Narrow, everything = todos.length): string {
  if (boardGroups(todos, query, priority).some((g) => g.items.length)) return ''
  const q = query.trim()
  // A focus with nothing in it, while other to-dos exist: not a first run.
  if (todos.length === 0 && everything > 0) return `<span>Nothing in this focus yet. Add a to-do above, or pick another focus.</span>`
  if (todos.length === 0) return `<span>No to-dos yet. Add one above, then open it to hand it to an agent. ${GUIDE_LINK}</span>`
  if (q) return `<span>${esc(`Nothing matches “${q}”.`)}</span><button class="text-btn" type="button" data-action="clear-search">Clear search</button>`
  const filter = narrowed(priority)
  // No search and no filter: only a snooze hides a to-do from the board.
  const snoozed = filter.priority === 'any' && filter.due === 'any' ? counts(todos).snoozed : 0
  const text =
    snoozed === 1
      ? '1 to-do here is snoozed. It comes back by itself, and a search shows it.'
      : snoozed
        ? `${snoozed} to-dos here are snoozed. They come back by themselves, and a search shows them.`
        : 'No to-dos match this filter. Clear it to see the rest.'
  return `<span>${esc(text)}</span>`
}

export function boardHtml(
  todos: readonly Todo[],
  query: string,
  priority: Narrow,
  colors: Colors,
  showProject = true,
  leaving: Leaving = new Map(),
  projectColors: Colors = {},
  all: readonly Todo[] = todos,
  now: number = Date.now(),
  limits: ReadonlyMap<string, number> = new Map(),
  live?: LiveChips,
  menu: OpenMenu = null,
  picked: ReadonlySet<string> | null = null,
  clearingDone = false
): string {
  const byId = new Map(todos.map((t) => [t.id, t]))
  const manual = (narrowed(priority).sort ?? 'manual') === 'manual'
  return boardGroups(todos, query, priority, leaving).map(({ key, items }) => {
    const status = key.slice('col-'.length) as Todo['status']
    const end = cutAt(items, limits.get(key) ?? PAGE_ROWS)
    const cards = items.slice(0, end).map(({ t }) => {
      const real = byId.get(t.id) ?? t
      const move = manual && menu?.name === rowActionsMenu(t.id) ? rowMoveOf(items, byId, t, false) : undefined
      return cardHtml(real, colors, showProject, leaveClass(leaving, t.id, real !== t), projectColors, familyOf(all, real), waitLineHtml(real, all, now), now, live, menu, picked, move)
    })
    const clearDone =
      status === 'done' && items.length > 0 && !picked
        ? clearingDone
          ? `<span class="column-clear-confirm"><span class="sr-only">Delete ${items.length} done to-dos? You can undo it.</span><button class="text-btn" type="button" data-action="clear-cancel">Cancel</button><button class="text-btn danger" type="button" data-action="clear-confirm">Delete ${items.length}</button></span>`
          : `<button class="text-btn column-clear" type="button" data-action="clear">Clear done</button>`
        : ''
    return `<section class="column" aria-labelledby="column-${esc(status)}">
  <div class="column-top"><h2 class="column-head" id="column-${esc(status)}" data-color="${esc(STATUS_COLOR[status])}" aria-label="${esc(STATUS_NAME[status])}, ${countName(items.length)}"><span class="dot"></span>${esc(STATUS_NAME[status])}<span class="n">${items.length}</span></h2>${clearDone}</div>
  <div class="column-items" data-drop-status="${esc(status)}">${cards.join('') || (all.length ? '<p class="column-empty">Drop here</p>' : '')}</div>${end < items.length ? moreHtml(key, items.length - end, STATUS_NAME[status]) : ''}
</section>`
  }).join('')
}

