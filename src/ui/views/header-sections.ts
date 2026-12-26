// Header, progress bar, filter/sort menus, footer, and fleet sections (Queue, Agents now, Done today).
import {
  agentNeedsYou,
  agentRunning,
  counts,
  FILTERS,
  isDone,
  isSnoozed,
  matchesDue,
  matchesStatus,
  NEEDS_YOU_LINE,
  priorityCounts,
  sessionKey,
  SORTS,
  STATUS_NAME,
  STATUSES,
  todoById,
  type AgentState,
  type DueFilter,
  type Filter,
  type Priority,
  type PriorityFilter,
  type Session,
  type Sort,
  type Status,
  type Todo
} from '../../model'
import type { Agent } from '../../agent-choice'
import type { CodeFolder } from '../../codefolder'
import { foldText } from '../../fold'
import { dueInput } from '../../due'
import { LIMIT_WHY, QUEUE_PARALLEL, QUEUE_STARTS_MAX, RESUME_LATE_MS, type Queue } from '../../queue-state'
import { isConnected, type Project } from '../../projects'
import { brandFooterHtml } from '../brand'
import { chevronDownIcon, icon16, MARK } from '../icons'
import { esc } from '../markdown'
import type { LooseAgent } from '../loose'
import { NO_READING, WORKING_LONG_MS, workingFor, workingLine, type WorkingReading } from '../working'
import {
  CHECK_ICON,
  DUE_ICON,
  OVERDUE_MARK,
  PRIORITY_COLOR,
  PRIORITY_NAME,
  agentName,
  ago,
  hasCaps,
  menuHtml,
  refHtml,
  statusMark,
  whereOf,
  type MenuItem,
  type OpenMenu
} from './primitives'
import { DOTS_ICON } from './details'
import { PLAY_ICON } from './agent-panel'
import type { Group } from './list-board'

export type Layout = 'list' | 'board'

const LIST_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/></svg>'
export const BOARD_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="3.5" height="11" rx="1"/><rect x="6.25" y="2.5" width="3.5" height="7" rx="1"/><rect x="10.5" y="2.5" width="3.5" height="9" rx="1"/></svg>'
export const EXPAND_ICON = icon16('<path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/>')

/** Reload from files, in the More menu: absent unless a project is connected to a folder; `busy` turns the menu's dots while it reads them. */
export type Refresh = 'off' | 'idle' | 'busy'

/** Refresh shows only when some project is connected to a folder. */
export const refreshOf = (projects: readonly Project[], busy: boolean): Refresh =>
  projects.some(isConnected) ? (busy ? 'busy' : 'idle') : 'off'

/** Bar and legend order. */
const SUMMARY_ORDER = ['done', 'review', 'doing', 'ready', 'backlog'] as const


/** Progress: a compact bar split by status, `n of m done`, and a human-readable legend of the non-empty statuses. */
export function summaryHtml(todos: readonly Todo[]): string {
  const n = counts(todos)
  const present = SUMMARY_ORDER.filter((s) => n[s] > 0)
  const segments = present.map((s) => `<span class="seg" data-status="${s}" data-n="${n[s]}" title="${n[s]} ${esc(STATUS_NAME[s].toLowerCase())}"></span>`).join('')
  const percent = n.all ? Math.floor((n.done / n.all) * 100) : 0
  const text = n.all ? `${n.done} of ${n.all} done · ${percent}%` : 'Nothing to do yet'
  const breakdown = present.filter((s) => s !== 'done').map((s) => `${n[s]} ${STATUS_NAME[s].toLowerCase()}`).join(', ')
  const valueText = `${n.done} of ${n.all} done${breakdown ? ` (${breakdown})` : ''}`
  const legend = present
    .map(
      (s) =>
        `<span class="legend-item" data-status="${s}" title="${n[s]} ${STATUS_NAME[s].toLowerCase()}"><span class="legend-dot" aria-hidden="true"></span>${n[s]}<span class="legend-name"> ${esc(STATUS_NAME[s].toLowerCase())}</span></span>`
    )
    .join('')
  return `<div class="summary">
  <div class="summary-top">
    <div class="bar" role="progressbar" aria-label="Done" aria-valuemin="0" aria-valuemax="${n.all}" aria-valuenow="${n.done}" aria-valuetext="${esc(valueText)}">${segments}</div>
    <span class="summary-count">${text}</span>
  </div>
  ${legend ? `<p class="summary-line"><span class="legend">${legend}</span></p>` : ''}
</div>`
}

/** The header's More menu: what has no button of its own, with Guide, Shortcuts, Settings and About links. */
export const HEAD_MENU = 'more'
export const headItems = (appearance: 'light' | 'auto', refresh: Refresh = 'off'): MenuItem[] => [
  { value: 'palette', label: 'Command palette', mark: MARK.search, title: 'Jump to a to-do, view, project, or action (Ctrl+K / ⌘K)' },
  ...(refresh === 'off' ? [] : [{ value: 'refresh', label: refresh === 'busy' ? 'Reloading…' : 'Reload from files', mark: MARK.reload, title: 'Reload the to-dos from connected folders' }]),
  { value: 'report', label: 'Standup report', mark: MARK.report },
  { value: 'calendar', label: 'Calendar', mark: MARK.week, title: 'Due dates by month' },
  { value: 'connect', label: 'Connect a folder', mark: MARK.folderPlus, divider: true },
  { value: 'theme', label: appearance === 'light' ? 'Match Orca theme' : 'Use light theme', mark: appearance === 'light' ? MARK.contrast : MARK.sun },
  { value: 'shortcuts', label: 'Keyboard shortcuts', hint: '?', mark: MARK.keys, divider: true },
  { value: 'guide', label: 'Guide', mark: MARK.book },
  { value: 'settings', label: 'Settings', mark: MARK.sliders }
]

/** `expand`: the panel's button that opens the large view, a tab of its own; `page`: the open page whose button shows on. */
export function headerHtml(
  todos: readonly Todo[],
  appearance: 'light' | 'auto',
  searching: boolean,
  title = '<h1>To-dos</h1>',
  layout: Layout | null = null,
  refresh: Refresh = 'off',
  page: 'settings' | 'guide' | 'connect' | 'report' | 'calendar' | null = null,
  expand = false,
  menu: OpenMenu = null
): string {
  const open = menu?.name === HEAD_MENU
  const more = menuHtml(HEAD_MENU, DOTS_ICON, headItems(appearance, refresh), '', open, open ? menu.active : -1, `head-more${page === null ? '' : ' is-on'}${refresh === 'busy' ? ' is-busy' : ''}`, 'More', '', 'More', brandFooterHtml(), 'menu')
  const next = layout === 'list' ? 'board' : 'list'
  const toggleLabel = next === 'board' ? 'Board view' : 'List view'
  const toggle =
    layout === null
      ? ''
      : `\n  <button class="icon-btn head-toggle" type="button" data-action="layout" data-value="${next}" aria-label="${toggleLabel}" title="${toggleLabel}">${next === 'board' ? BOARD_ICON : LIST_ICON}<span class="head-btn-label">${next === 'board' ? 'Board' : 'List'}</span></button>`
  const large = expand
    ? `\n  <button class="icon-btn expand-btn" type="button" data-action="expand" aria-label="Open large" title="Open large">${EXPAND_ICON}</button>`
    : ''
  const help = `\n  <button class="icon-btn help-btn${page === 'guide' ? ' is-on' : ''}" type="button" data-action="shortcuts" aria-label="Keyboard shortcuts and guide" title="Shortcuts (?)">${MARK.help}</button>`
  return `<div class="head-text">${title}</div>
<div class="head-actions">${toggle}${large}
  <button class="icon-btn head-search${searching ? ' is-on' : ''}" type="button" data-action="search" aria-label="Search" title="Search (/)">${MARK.search}<span class="head-btn-label">Search</span></button>${help}
  ${more}
</div>
${summaryHtml(todos)}`
}

/** Counts ignore the priority filter. One tab is in the tab order (the chosen one); the arrow keys move along the rest (app.ts). */
export function tabsHtml(todos: readonly Todo[], current: Filter, stale: ReadonlySet<string> = new Set()): string {
  const n = counts(withoutStale(todos, stale))
  // Needs you and On hold show only when non-empty (or selected), keeping narrow tab rows scannable without clipping.
  const tabs: Filter[] = [
    'active',
    ...(n.needs > 0 || current === 'needs' ? (['needs'] as const) : []),
    ...(n.waiting > 0 || current === 'waiting' ? (['waiting'] as const) : []),
    'backlog',
    'done',
    'all'
  ]
  return tabs
    .map(
      (f) =>
        `<button class="tab${f === 'needs' ? ' tab-needs' : ''}" type="button" role="tab" id="tab-${f}" aria-controls="list" tabindex="${f === current ? 0 : -1}" aria-selected="${f === current}" data-action="filter" data-value="${f}">${FILTER_NAME[f]}<span class="n">${n[f]}</span></button>`
    )
    .join('')
}

export const FILTER_NAME: Record<Filter, string> = { active: 'Active', needs: 'Needs you', waiting: 'On hold', backlog: 'Backlog', done: 'Done', all: 'All' }

/** Rows a pinned section shows; the rest is a "+N more" line, so a section never scrolls. */
export const SECTION_ROWS = 3

const CARET = MARK.chevronDown

/**
 * A section pinned under the panel's list (sections.ts folds it); `rows`: trusted HTML, one per item; empty without rows.
 * `more`: what the "+N more" line does, with words after it (`in Done`); without it the line is quiet text.
 */
export function sectionHtml(
  key: string,
  title: string,
  rows: readonly string[],
  shut: boolean,
  more: { action: string; value?: string; label?: string } | null = null
): string {
  if (rows.length === 0) return ''
  const k = esc(key)
  const rest = rows.length - SECTION_ROWS
  const words = `+${rest} more${more?.label ? ` ${more.label}` : ''}`
  const line =
    rest <= 0
      ? ''
      : more
        ? `<button class="sec-more" type="button" data-action="${esc(more.action)}"${more.value ? ` data-value="${esc(more.value)}"` : ''}>${esc(words)}</button>`
        : `<p class="sec-more">${esc(words)}</p>`
  return `<section class="sec${shut ? ' is-shut' : ''}" data-key="${k}" aria-label="${esc(title)}"><button class="sec-head" type="button" data-action="section-fold" data-key="${k}" aria-expanded="${!shut}" aria-controls="sec-${k}">${esc(title)}<span class="n">${rows.length}</span>${CARET}</button><div class="sec-body" id="sec-${k}"${shut ? ' inert' : ''}><div class="sec-in">${rows.slice(0, SECTION_ROWS).join('')}${line}</div></div></section>`
}

/** The queue: what agents are on, what waits, and Start or Pause. Empty with nothing in it. */
export function queueHtml(
  queue: Queue,
  todos: readonly Todo[],
  isShut: (key: string) => boolean = () => false,
  resumeAt: number | null = null,
  busy: 'start' | 'pause' | boolean | null = null
): string {
  if (!queue.items.length && !queue.active.length) return ''
  const named = (id: string): string => {
    const todo = todos.find((t) => t.id === id)
    return todo ? `${todo.ref} ${todo.title}`.trim() : 'A deleted to-do'
  }
  const nameHtml = (id: string): string => {
    const todo = todos.find((t) => t.id === id)
    if (!todo) return 'A deleted to-do'
    return `${todo.ref ? `<span class="dn-ref">${esc(todo.ref)}</span>${todo.title ? ' ' : ''}` : ''}${esc(todo.title)}`
  }
  const remove = (id: string, more = ''): string =>
    `<button class="text-btn" type="button" data-action="queue-remove" data-id="${esc(id)}" aria-label="${esc(`Remove ${named(id)} from the queue`)}"${more}>Remove</button>`
  const row = (id: string, agent: string, end: string): string =>
    `<div class="queue-row"><span class="queue-name" title="${esc(named(id))}">${nameHtml(id)}</span><span class="queue-agent">${esc(agentName(agent as Agent))}</span>${end}</div>`
  const rows = [
    ...queue.active.map((a) =>
      row(a.id, a.agent, `<span class="queue-on">${a.terminalId ? 'working' : 'starting'}</span>${remove(a.id, ' title="Frees its place; the agent is not stopped"')}`)
    ),
    ...queue.items.map((i) => row(i.id, i.agent, remove(i.id)))
  ]
  // A time long past is a resume that never ran (the worker was stopped): say nothing.
  const resumes = !queue.on && queue.why === LIMIT_WHY && queue.items.length && resumeAt !== null && resumeAt > Date.now() - RESUME_LATE_MS ? resumeAt : null
  const then = resumes === null ? '' : `. Resumes at ${new Date(resumes).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  const cancel = resumes === null ? '' : '<button class="text-btn" type="button" data-action="queue-pause">Don’t resume</button>'
  const state = queue.on ? `${queue.active.length} working · ${queue.items.length} waiting` : queue.why ? `Paused: ${queue.why}${then}` : 'Not started'
  const off = Boolean(busy)
  const pausing = busy === 'pause' || (busy === true && queue.on)
  const starting = busy === 'start' || (busy === true && !queue.on)
  const button = queue.on
    ? `<button class="text-btn" type="button" data-action="queue-pause"${off ? ' disabled aria-disabled="true"' : ''}>${MARK.pause}${pausing ? 'Pausing…' : 'Pause'}</button>`
    : queue.items.length
      ? `<button class="text-btn" type="button" data-action="queue-start" title="Starts at most ${QUEUE_STARTS_MAX} agents, ${QUEUE_PARALLEL} at once, each in a new worktree"${off ? ' disabled aria-disabled="true"' : ''}>${PLAY_ICON}${starting ? 'Starting…' : 'Start'}</button>`
      : ''
  const shut = isShut('queue')
  const paused = !queue.on && queue.why ? ' is-paused' : ''
  return `<section class="sec queue${shut ? ' is-shut' : ''}" data-key="queue" aria-label="Queue"><div class="queue-head${cancel ? ' is-resuming' : ''}"><button class="sec-head" type="button" data-action="section-fold" data-key="queue" aria-expanded="${!shut}" aria-controls="sec-queue">Queue${CARET}</button><p class="queue-state${paused}" role="status">${esc(state)}</p>${cancel}${button}</div><div class="sec-body" id="sec-queue"${shut ? ' inert' : ''}><div class="sec-in">${rows.join('')}</div></div></section>`
}

/** To-dos done on the local calendar day of `now`, newest first. */
export function doneToday(todos: readonly Todo[], now: number): Todo[] {
  const d = new Date(now)
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
  // Sorted again, not reversed: to-dos done in the same millisecond keep their stored order.
  return doneBetween(todos, start, end).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
}

/** To-dos done from `start` up to, not including, `end`, oldest first. */
export function doneBetween(todos: readonly Todo[], start: number, end: number): Todo[] {
  return todos
    .filter((t) => isDone(t) && t.doneAt !== null && t.doneAt >= start && t.doneAt < end)
    .sort((a, b) => (a.doneAt ?? 0) - (b.doneAt ?? 0))
}

const hhmm = (ms: number): string => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** The panel's Done today section: ref, title, the time it was done and who, when recorded; a row opens the to-do. Empty when none today. */
export function doneTodayHtml(todos: readonly Todo[], now: number, shut: boolean): string {
  const rows = doneToday(todos, now).map((t) => {
    const when = `${hhmm(t.doneAt ?? now)}${t.doneBy ? ` · ${t.doneBy}` : ''}`
    return `<button class="dn-row" type="button" data-action="open" data-id="${esc(t.id)}"><span class="dn-mark">${CHECK_ICON}</span><span class="dn-title">${refHtml(t, 'dn-ref')}${t.ref ? ' ' : ''}${esc(t.title)}</span><span class="dn-when">${esc(when)}</span></button>`
  })
  return sectionHtml('today', 'Done today', rows, shut, { action: 'filter', value: 'done', label: 'in Done' })
}

/** One live agent on a to-do; `tool`: its newest tool call still open, null between tools. */
export type AgentRow = { todo: Todo; session: Session; needsYou: boolean; tool: string | null }

/** What Agents now needs besides the to-dos: the worker's tools by terminal, and terminals agents.list no longer shows. */
export type AgentsNowState = {
  tools: Readonly<Record<string, string>>
  stale: ReadonlySet<string>
  working?: WorkingReading
  /** The agents on no to-do, already filtered (ui/loose.ts). */
  loose?: readonly LooseAgent[]
}

const LIVE: readonly (AgentState | null)[] = ['working', 'blocked', 'waiting']

/** Working, blocked or waiting sessions on open to-dos, minus stale terminals; the ones that need you first, then the newest change. */
export function agentsNow(todos: readonly Todo[], tools: Readonly<Record<string, string>>, stale: ReadonlySet<string>): AgentRow[] {
  return todos
    .filter((t) => !isDone(t))
    .flatMap((todo) =>
      todo.sessions
        .filter((s) => LIVE.includes(s.state) && !(s.terminalId && stale.has(s.terminalId)))
        .map((session) => ({
          todo,
          session,
          needsYou: session.state !== 'working',
          tool: (session.terminalId && tools[session.terminalId]) || null
        }))
    )
    .sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || b.session.at - a.session.at)
}

/** Whether a new tools map changes Agents now: a row it shows (not one under "+N more") gets another tool, or none. */
export function toolChangeShows(
  todos: readonly Todo[],
  stale: ReadonlySet<string>,
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
  /** The board shows every card, but a tool only for an agent that needs you: the others' tools change nothing there. */
  board = false
): boolean {
  return agentsNow(todos, after, stale)
    .slice(0, board ? Infinity : SECTION_ROWS)
    .some(({ needsYou, session: { terminalId: t } }) => t !== null && (!board || needsYou) && (before[t] ?? null) !== (after[t] ?? null))
}

/** The worker's `agents.live`: terminal ids of every agent Orca lists, and the workspaces whose `agents.list` failed. */
export type LiveAgents = { terminals: readonly string[]; failed: readonly string[] }

/**
 * Reconcile on opening: terminals of live sessions that `agents.list` no longer shows. A session in a workspace whose list failed
 * is never stale: a failed list drops nothing.
 */
export function staleTerminals(todos: readonly Todo[], live: LiveAgents): Set<string> {
  const alive = new Set(live.terminals)
  const unknown = new Set(live.failed)
  const stale = new Set<string>()
  for (const t of todos) {
    if (isDone(t)) continue
    for (const s of t.sessions) {
      if (s.terminalId && LIVE.includes(s.state) && !alive.has(s.terminalId) && !unknown.has(s.workspaceId)) stale.add(s.terminalId)
    }
  }
  return stale
}

/** `todos` without the needs-you sessions on a stale terminal: an agent that died while it waited needs no one. */
export function withoutStale(todos: readonly Todo[], stale: ReadonlySet<string>): Todo[] {
  const gone = (s: Session): boolean => agentNeedsYou(s) && s.terminalId !== null && stale.has(s.terminalId)
  return todos.map((t) => (t.sessions.some(gone) ? { ...t, sessions: t.sessions.filter((s) => !gone(s)) } : t))
}

/** `stale` minus terminals with a session changed after the reconcile (`since`): an agent relaunched there. Unchanged: the same set. */
export function stillStale(stale: ReadonlySet<string>, todos: readonly Todo[], since: number): ReadonlySet<string> {
  if (stale.size === 0) return stale
  const back = new Set<string>()
  for (const t of todos) for (const s of t.sessions) if (s.terminalId && s.at > since && stale.has(s.terminalId)) back.add(s.terminalId)
  return back.size ? new Set([...stale].filter((terminal) => !back.has(terminal))) : stale
}

/** The gone terminals, and for each one the answer that first missed it (`asked`): it is gone only when a second answer misses it too. */
export type StaleState = { stale: ReadonlySet<string>; missed: ReadonlyMap<string, number> }
export const NO_STALE: StaleState = { stale: new Set(), missed: new Map() }

/**
 * The gone terminals after an `agents.live` answer asked at `asked`. A terminal that `staleTerminals` finds missing is gone when an answer before this one
 * (asked after its session last changed) missed it too; `first`, the first answer after the panel opened, takes one miss (the record predates the panel).
 * A session changed after `asked` may be newer than the answer, so it counts as no miss. A terminal listed again, or no longer a live session, is back.
 */
export function nextStale(prev: StaleState, todos: readonly Todo[], live: LiveAgents, asked: number, first: boolean): StaleState {
  const missing = staleTerminals(todos, live)
  const changedAt = new Map<string, number>()
  for (const t of todos) {
    if (isDone(t)) continue
    for (const s of t.sessions) if (s.terminalId && missing.has(s.terminalId)) changedAt.set(s.terminalId, Math.max(changedAt.get(s.terminalId) ?? 0, s.at))
  }
  const stale = new Set<string>()
  const missed = new Map<string, number>()
  for (const terminal of missing) {
    const at = changedAt.get(terminal) ?? 0
    if (asked <= at) continue
    if (first || prev.stale.has(terminal) || (prev.missed.get(terminal) ?? -1) > at) stale.add(terminal)
    else missed.set(terminal, asked)
  }
  return { stale, missed }
}

/** A tool's name for display: an MCP tool `mcp__server__tool` reads `server · tool`; anything else as given. */
export function toolLabel(name: string): string {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  return mcp ? `${mcp[1]} · ${mcp[2]}` : name
}

/** A time on task longer than this is no live run (a record kept from long ago): it shows no time. */
export const ON_TASK_MAX_MS = 7 * 24 * 60 * 60_000

/** The time on task to show, or null: no start (a stored record without one) or a start more than ON_TASK_MAX_MS ago. */
export function onTaskOf(startedAt: number, now: number): string | null {
  if (!Number.isFinite(startedAt) || startedAt <= 0 || now - startedAt > ON_TASK_MAX_MS) return null
  return onTask(now - startedAt)
}

/** Time on task: `<1m`, `12m`, `1h`, `2h 5m`. */
export function onTask(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)}h${rest ? ` ${rest}m` : ''}`
}

export const WARN_ICON = icon16('<path d="M8 2.5 14 13H2zM8 6.5v3M8 11.3v.2"/>')

/** The panel's Agents now section: state chip, ref and title, time on task, time working without a stop, the tool it runs (none between tools); a row opens the agent's terminal. */
export function agentsNowHtml(
  todos: readonly Todo[],
  tools: Readonly<Record<string, string>>,
  stale: ReadonlySet<string>,
  now: number,
  shut: boolean,
  working: WorkingReading = NO_READING
): string {
  const rows = agentsNow(todos, tools, stale).map(({ todo, session, needsYou, tool }) => {
    const ms = workingFor(session, working, now)
    const line = ms === null ? null : workingLine(ms)
    const time = onTaskOf(session.startedAt, now)
    // `working 2m` beside a time of `2m` says nothing new; "too long" always shows, with a mark that is not colour.
    const said = ms !== null && line !== null && (line.long || onTask(ms) !== time)
    const workText = said ? `<span class="ag-work${line.long ? ' is-long' : ''}">${line.long ? WARN_ICON : ''}${esc(line.text)}</span>` : ''
    const key = sessionKey(session)
    const chip = needsYou ? '<span class="ag-chip is-needs">Needs you</span>' : '<span class="ag-chip is-working">Working</span>'
    const toolText = tool === null ? '' : `<span class="ag-tool">${esc(needsYou ? `asks to run ${toolLabel(tool)}` : toolLabel(tool))}</span>`
    const title = `${agentName(session.agent)} in ${whereOf(session)}. Click to open its terminal.`
    const timeText = time === null ? '' : `<span class="ag-time">${esc(time)}</span>`
    return `<button class="ag-row" type="button" data-action="session-open" data-id="${esc(todo.id)}" data-key="${esc(key)}" data-row="${esc(`${todo.id} ${key}`)}" title="${esc(title)}">${chip}<span class="ag-title">${refHtml(todo, 'ag-ref')}${todo.ref ? ' ' : ''}${esc(todo.title)}</span>${timeText}${workText}${toolText}</button>`
  })
  return sectionHtml('agents', 'Agents now', rows, shut)
}

/** "Not on a to-do": each agent's row opens its terminal, and its button makes a to-do linked to it. */
export function looseHtml(agents: readonly LooseAgent[], shut: boolean): string {
  const rows = agents.map((a) => {
    const key = esc(a.terminalId)
    const where = a.branch && a.branch !== a.workspace ? `${a.workspace} · ${a.branch}` : a.workspace
    const who = `${agentName(a.agent)} in ${where}`
    const chip = a.state === 'working' ? '<span class="ag-chip is-working">Working</span>' : '<span class="ag-chip is-needs">Needs you</span>'
    const open = `<button class="ag-row" type="button" data-action="agent-open" data-key="${key}" data-row="${key}" title="${esc(`${who}. Click to open its terminal.`)}">${chip}<span class="ag-title">${esc(a.title)}</span><span class="ag-tool">${esc(who)}</span></button>`
    const make = `<button class="lo-make" type="button" data-action="agent-todo" data-key="${key}" aria-label="${esc(`Make a to-do from ${who}: ${a.title}`)}" title="Make a to-do from this agent">Make to-do</button>`
    return `<div class="lo-row">${open}${make}</div>`
  })
  return sectionHtml('loose', 'Not on a to-do', rows, shut)
}

/**
 * The sections pinned under the panel's list, top to bottom: Agents now, Not on a to-do, then Done today; empty when neither has a row.
 * `isShut` is asked only for a section that shows (sections.ts folds a section the first time it is asked while Notes is open).
 */
export function pinnedSectionsHtml(todos: readonly Todo[], agents: AgentsNowState, now: number, isShut: (key: string) => boolean): string {
  const live = agentsNow(todos, agents.tools, agents.stale).length ? agentsNowHtml(todos, agents.tools, agents.stale, now, isShut('agents'), agents.working) : ''
  const today = doneToday(todos, now).length ? doneTodayHtml(todos, now, isShut('today')) : ''
  const loose = agents.loose?.length ? looseHtml(agents.loose, isShut('loose')) : ''
  return live + loose + today
}

/**
 * Everything under the panel's list behind one bar, so the to-dos keep the height: it says what is there (an agent that needs
 * you or has worked too long first), and opens to the Queue and the pinned sections. Empty when they are.
 */
export function drawerHtml(
  queue: Queue,
  all: readonly Todo[],
  resumeAt: number | null,
  inScope: readonly Todo[],
  agents: AgentsNowState,
  now: number,
  isShut: (key: string) => boolean,
  open: boolean,
  queueBusy: 'start' | 'pause' | boolean | null = null
): string {
  const sections = queueHtml(queue, all, isShut, resumeAt, queueBusy) + pinnedSectionsHtml(inScope, agents, now, isShut)
  if (!sections) return ''
  const rows = agentsNow(inScope, agents.tools, agents.stale)
  const loose = agents.loose ?? []
  const linkedNeeds = rows.filter((r) => r.needsYou).length
  const looseNeeds = loose.filter((a) => a.state !== 'working').length
  const needs = linkedNeeds + looseNeeds
  const stuck = rows.filter((r) => !r.needsYou && (workingFor(r.session, agents.working ?? NO_READING, now) ?? 0) >= WORKING_LONG_MS).length
  const linkedWorking = rows.filter((r) => !r.needsYou).length - stuck
  const looseWorking = loose.filter((a) => a.state === 'working').length
  const working = linkedWorking + looseWorking
  const unlinkedOnly = rows.length === 0
  const part = (count: number, word: string, className = '', icon = ''): string => (count ? `<span${className && ` class="${className}"`}>${icon}${count} ${word}</span>` : '')
  const needsWord = unlinkedOnly ? (needs === 1 ? 'Orca agent needs you' : 'Orca agents need you') : needs === 1 ? 'needs you' : 'need you'
  const workingWord = unlinkedOnly ? (working === 1 ? 'Orca agent working' : 'Orca agents working') : 'working'
  const said = [
    part(needs, needsWord, 'sum-needs'),
    part(stuck, 'stuck', 'sum-needs is-stuck', WARN_ICON),
    part(working, workingWord),
    part(queue.items.length, 'queued'),
    !queue.on && queue.why ? '<span>queue paused</span>' : '',
    part(doneToday(inScope, now).length, 'done today')
  ].filter(Boolean)
  return `<div class="below"><button class="sum-bar${needs || stuck ? ' has-alert' : ''}" type="button" data-action="drawer" aria-expanded="${open}" aria-controls="sum-body"><span class="sum-said">${said.join(' · ') || 'Queue'}</span><span class="sum-cue">${open ? 'Hide' : 'Show'}</span>${CARET}</button><div class="sum-body" id="sum-body"${open ? '' : ' hidden'}>${sections}</div></div>`
}

const DUE_NAME: Record<DueFilter, string> = { any: 'Any due date', overdue: 'Overdue', today: 'Due today', week: 'Next 7 days' }

/** Empty when neither filter is on. */
export function filterNoteHtml(shown: number, total: number, priority: PriorityFilter, due: DueFilter = 'any'): string {
  const on = [priority === 'any' ? '' : PRIORITY_NAME[priority], due === 'any' ? '' : DUE_NAME[due]].filter(Boolean)
  if (!on.length) return ''
  return `<span>Only ${on.map((name) => `<strong>${esc(name)}</strong>`).join(' · ')} · ${shown} of ${total}</span><button class="text-btn" type="button" data-action="clear-priority">Clear filter</button>`
}

export function priorityItems(todos: readonly Todo[], current: Filter): MenuItem[] {
  const inTab = priorityCounts(todos.filter((t) => matchesStatus(t, current)))
  return [
    { value: 'any', label: 'Any priority' },
    ...(['high', 'med', 'low', 'none'] as const).map((p) => ({
      value: p,
      label: PRIORITY_NAME[p],
      hint: String(inTab[p]),
      mark: `<span class="menu-dot" data-color="${esc(p === 'none' ? 'gray' : PRIORITY_COLOR[p])}"></span>`
    }))
  ]
}

/** Counts follow the current tab; a chosen level shows as its pill. */
export function priorityMenuHtml(
  todos: readonly Todo[],
  current: Filter,
  priority: PriorityFilter,
  open: boolean,
  active: number
): string {
  const label =
    priority === 'any'
      ? 'Priority'
      : `<span class="chip" data-color="${esc(priority === 'none' ? 'gray' : PRIORITY_COLOR[priority])}">${esc(PRIORITY_NAME[priority])}</span>`
  const ariaLabel = priority === 'any' ? 'Priority filter' : `Priority filter: ${PRIORITY_NAME[priority]}`
  return menuHtml('priority', label, open ? priorityItems(todos, current) : [], priority, open, active, `priority${priority === 'any' ? '' : ' is-on'}`, ariaLabel)
}

/** Counts follow the current tab; a chosen filter shows as its pill. */
export function dueItems(todos: readonly Todo[], current: Filter, now: number = Date.now()): MenuItem[] {
  const inTab = todos.filter((t) => matchesStatus(t, current))
  return (['any', 'overdue', 'today', 'week'] as const).map((value) => ({
    value,
    label: DUE_NAME[value],
    mark: { any: DUE_ICON.later, overdue: OVERDUE_MARK, today: DUE_ICON.today, week: MARK.week }[value],
    ...(value === 'any' ? {} : { hint: String(inTab.filter((t) => matchesDue(t, value, now)).length) })
  }))
}

export function dueMenuHtml(todos: readonly Todo[], current: Filter, due: DueFilter, open: boolean, active: number, now: number = Date.now()): string {
  const label = due === 'any' ? 'Due' : `<span class="chip" data-color="${due === 'overdue' ? 'red' : 'gray'}">${esc(DUE_NAME[due])}</span>`
  return menuHtml('due-filter', label, open ? dueItems(todos, current, now) : [], due, open, active, `priority due-menu${due === 'any' ? '' : ' is-on'}`, `Due date filter: ${DUE_NAME[due]}`)
}

/** `query` with the search word `term` taken out when it is in it (any case), else added at the end. */
export function toggleTerm(query: string, term: string): string {
  const words = query.split(/\s+/).filter(Boolean)
  const kept = words.filter((w) => w.toLowerCase() !== term.toLowerCase())
  return (kept.length === words.length ? [...kept, term] : kept).join(' ')
}

/** The agents and labels of the to-dos in the current tab, most used first, as `@agent` and `#label` search words; counts follow the tab. */
export function termItems(todos: readonly Todo[], current: Filter, query = ''): MenuItem[] {
  const inTab = todos.filter((t) => matchesStatus(t, current))
  const agents = new Map<string, number>()
  const labels = new Map<string, number>()
  const bump = (map: Map<string, number>, key: string): void => {
    if (key) map.set(key, (map.get(key) ?? 0) + 1)
  }
  // By label of the tab, the labels it holds: picking one shows every to-do with a label holding it, as search does.
  const all = [...new Set(inTab.flatMap((t) => t.tags))].map((tag) => [tag, foldText(tag)] as const)
  const holds = new Map(all.map(([tag, folded]) => [tag, all.filter(([, part]) => folded.includes(part)).map(([held]) => held)]))
  for (const t of inTab) {
    const who = new Set([...t.sessions.map((s) => s.agent ?? ''), t.doneBy ?? ''].map((a) => a.trim().toLowerCase().split(/\s+/)[0] ?? '').filter(Boolean))
    for (const a of who) bump(agents, a)
    // `#2fa` would search for issue 2 in the text, so a label that starts with a digit is not offered.
    for (const tag of new Set(t.tags.flatMap((own) => holds.get(own) ?? []))) if (!/^\d/.test(tag)) bump(labels, tag)
  }
  const on = new Set(query.toLowerCase().split(/\s+/).filter(Boolean))
  const sorted = (map: Map<string, number>): [string, number][] => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return [
    ...sorted(agents).map(([a, n]) => ({ value: `@${a}`, label: agentName(a), hint: String(n), group: 'Agents', on: on.has(`@${a}`) })),
    ...sorted(labels).map(([tag, n]) => ({ value: `#${tag}`, label: `#${tag}`, hint: String(n), group: 'Labels', on: on.has(`#${tag}`) }))
  ]
}

/** Agent and label: each pick adds its search word, or takes it out again; on while the search holds one. */
export function termMenuHtml(todos: readonly Todo[], current: Filter, query: string, open: boolean, active: number): string {
  const items = open ? termItems(todos, current, query) : []
  const words = query.toLowerCase().split(/\s+/).filter((w) => /^[@#]\D/.test(w))
  const text = words.length ? (words.length === 1 ? words[0] : `${words.length} picked`) : ''
  const label = text ? `<span class="${hasCaps(words.length === 1 ? words[0] : '0') ? 'chip has-caps' : 'chip'}" data-color="gray">${esc(text)}</span>` : 'Agent · Label'
  const ariaLabel = text ? `Agent and label filter: ${text}` : 'Agent · Label filter'
  return menuHtml('terms', label, items, '', open, active, `priority terms-menu${words.length ? ' is-on' : ''}`, ariaLabel, 'No agents or labels here yet')
}

export const SORT_NAME: Record<Sort, string> = { manual: 'Manual order', due: 'Due date', priority: 'Priority', newest: 'Newest', oldest: 'Oldest' }

const sortMark = (sort: Sort): string => ({ manual: MARK.sortManual, due: DUE_ICON.later, priority: MARK.sortPriority, newest: MARK.sortNewest, oldest: MARK.sortOldest })[sort]

/** `group`: the list's grouping, offered under the sorts; left out for the board, whose columns are the statuses. */
export function sortItems(group?: Group): MenuItem[] {
  const sorts: MenuItem[] = SORTS.map((value) => ({ value, label: SORT_NAME[value], mark: sortMark(value), ...(value === 'manual' && group !== 'project' ? { hint: 'drag to reorder' } : {}) }))
  if (!group) return sorts
  const by = (value: Group, label: string, mark: string): MenuItem => ({ value: `group:${value}`, label, mark, group: 'Group by', on: group === value })
  return [...sorts.map((i) => ({ ...i, group: 'Sort by' })), by('status', 'Status', statusMark('doing')), by('project', 'Project', '<span class="menu-dot" data-color="blue"></span>')]
}

export function sortMenuHtml(sort: Sort, open: boolean, active: number, group?: Group): string {
  const picked = [...(sort === 'manual' ? [] : [SORT_NAME[sort]]), ...(group === 'project' ? [sort === 'manual' ? 'By project' : 'by project'] : [])].join(' · ')
  const label = picked ? `<span class="chip" data-color="gray">${esc(picked)}</span>` : 'Sort'
  return menuHtml('sort', label, sortItems(group), sort, open, active, `priority${picked ? ' is-on' : ''}`, picked ? `Sort: ${picked}` : 'Sort')
}


export function filterTriggerHtml(priority: PriorityFilter, due: DueFilter, query: string, expanded: boolean): string {
  const terms = query.toLowerCase().split(/\s+/).filter((w) => /^[@#]\D/.test(w)).length
  const count = (priority !== 'any' ? 1 : 0) + (due !== 'any' ? 1 : 0) + terms
  return `<button class="menu-button filter-toggle${count ? ' is-on' : ''}" type="button" data-action="filters-toggle" aria-expanded="${expanded}" aria-label="${count ? `Filters (${count} active)` : 'Filters'}">${MARK.filter}<span>Filter</span>${count ? `<span class="filter-count">${count}</span>` : ''}</button>`
}

export type FootView = {
  done: number
  clearing: boolean
  /** To-dos in the No project scope, where Delete all shows. */
  none?: number
  confirmingNone?: boolean
  /** Connected repo .md files included in Clear done or Delete all, so the confirm line warns honestly. */
  doneFiles?: number
  noneFiles?: number
  /** Snoozed to-dos out of sight (`hiddenBySnooze`): they come back by themselves, and Show opens the Waiting tab. */
  snoozed?: number
}

export function footHtml(v: FootView): string {
  const none = v.none ?? 0
  const fileNote = (n: number | undefined): string => (n ? ` (including ${n} connected .md ${n === 1 ? 'file' : 'files'})` : '')
  if (v.clearing && v.done > 0) {
    return `<span class="confirm-text">Delete ${v.done} done ${v.done === 1 ? 'to-do' : 'to-dos'}${fileNote(v.doneFiles)}? You can undo it.</span>
<span class="confirm-actions"><button class="text-btn" type="button" data-action="clear-cancel">Cancel</button><button class="text-btn danger" type="button" data-action="clear-confirm">Delete</button></span>`
  }
  if (v.confirmingNone && none > 0) {
    return `<span class="confirm-text">Delete all ${none} ${none === 1 ? 'to-do' : 'to-dos'}${fileNote(v.noneFiles)}? You can undo it.</span>
<span class="confirm-actions"><button class="text-btn" type="button" data-action="delete-none-cancel">Cancel</button><button class="text-btn danger" type="button" data-action="delete-none-confirm">Delete</button></span>`
  }
  const counts: string[] = []
  const actions: string[] = []
  const snoozed = v.snoozed ?? 0
  if (v.done > 0) {
    counts.push(`${v.done} done`)
    actions.push(`<button class="text-btn" type="button" data-action="clear">Clear done</button>`)
  }
  if (none > 0) {
    counts.push(`${none} in No project`)
    actions.push(`<button class="text-btn" type="button" data-action="delete-none">Delete all</button>`)
  }
  if (snoozed > 0) {
    counts.push(`${snoozed} snoozed`)
    actions.push(`<button class="text-btn" type="button" data-action="show-snoozed">Show</button>`)
  }
  const text = counts.join(' · ')
  return counts.length ? `<span class="muted" title="${esc(text)}">${esc(text)}</span><span class="foot-actions">${actions.join('')}</span>` : ''
}

export const FOLDER_FROM: Record<CodeFolder['from'], string> = {
  todo: '',
  parent: 'From its parent',
  project: 'From its project',
  repo: 'From its project’s repository'
}

export const isNonWindowsBrowser = (): boolean => typeof navigator !== 'undefined' && /Mac|Linux|X11/i.test(navigator.platform || '') && !/Win/i.test(navigator.platform || '')

