// Shared UI view primitives: marks, chips, dates, menus, rows, and scope pickers.
import {
  agentNeedsYou,
  agentRunning,
  checklistItems,
  counts,
  FILTERS,
  isDone,
  isSnoozed,
  isWaiting,
  matchesDue,
  matchesScope,
  matchesStatus,
  childrenOf,
  parentOf,
  parseScope,
  sessionKey,
  STATUS_NAME,
  STATUSES,
  subProgress,
  TAG_COLORS,
  repoLabel,
  repoKey,
  scopesOf,
  tagColor,
  todoById,
  todoChecklist,
  visibleTodos,
  NEEDS_YOU_LINE,
  SORTS,
  type Sort,
  type AgentState,
  type Filter,
  type Priority,
  type PriorityFilter,
  type DueFilter,
  type Narrow,
  type Scope,
  type Session,
  type Status,
  type TagColor,
  type Todo,
  cleanTag
} from '../../model'
import { dueInput, dueText, dueTone, snoozeTimes } from '../../due'
import { AGENT_NAMES, AGENTS, ALL_AGENTS, canonicalAgent, shownAgents, startAgent, type Agent } from '../../agent-choice'
import { projectColors, type Project } from '../../projects'
import { describeLink, linkIcon, linkChip } from '../links'
import { chevronDownIcon, icon16, MARK } from '../icons'
import { esc } from '../markdown'
import { NO_READING, WORKING_LONG_MS, workingFor, workingLine, type WorkingReading } from '../working'
import { onTask, WARN_ICON, type Layout } from './header-sections'
import type { Group } from './list-board'
import { TRASH_ICON, type SubsMode } from './pages'
import { DOTS_ICON, DUE_PICKS } from './details'
import { PLAY_ICON } from './agent-panel'
import { waitWhen } from './list-board'

export { esc }

export type Colors = Readonly<Record<string, TagColor>>

export const PRIORITY_NAME: Record<Priority | 'none', string> = {
  high: 'High',
  med: 'Medium',
  low: 'Low',
  none: 'No priority'
}

export const PRIORITY_COLOR: Record<Priority, TagColor> = { high: 'red', med: 'orange', low: 'blue' }
export const STATUS_COLOR: Record<Status, TagColor> = {
  backlog: 'gray',
  ready: 'blue',
  doing: 'yellow',
  review: 'purple',
  done: 'green'
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Day-first short date: `20 Dec` in the same year as `now` (or when `now` is omitted), `20 Dec 2025` when years differ. */
export function shortDate(ms: number, now?: number): string {
  const d = new Date(ms)
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return now !== undefined && d.getFullYear() !== new Date(now).getFullYear() ? `${day} ${d.getFullYear()}` : day
}

export function ago(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return shortDate(at, now)
}

/** `#a #b` or `a, b` → lower-cased tags, each once. */
export const parseTagInput = (text: string): string[] => [
  ...new Set(text.split(/[\s,\u060c\u3001\uff0c]+/u).map((t) => cleanTag(t.replace(/^#+/, ''))).filter(Boolean))
]

export const CHECK_ICON ='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.3 5 8.6l4.4-5"/></svg>'
export const X_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 3.5l5 5m0-5-5 5"/></svg>'
export const COPY = MARK.copy
/** The check a copy button shows once it has copied. */
export const COPIED = MARK.check

/** A copy's outcome while its feedback shows. */
export type Copied = 'ok' | 'failed' | null

/** Its idle label and its "Copied" share one place and crossfade; `label` is trusted HTML. */
export function copyButton(action: string, className: string, title: string, label: string, copied: Copied): string {
  const state = copied === 'ok' ? ' is-copied' : copied === 'failed' ? ' is-failed' : ''
  const done = copied === 'failed' ? 'Copy failed' : `${COPIED}Copied`
  return `<button class="${className} copy-btn${state}" type="button" data-action="${action}" title="${esc(title)}" aria-label="${esc(title)}"><span class="copy-idle">${label}</span><span class="copy-done" aria-hidden="true">${done}</span></button>`
}

/** The to-do's address in the details; a click copies it. */
export const refChipHtml = (ref: string, copied: Copied): string =>
  ref ? copyButton('copy-ref', 'ref-chip', `Copy ${ref}`, esc(ref), copied) : ''

export const refHtml = (todo: Todo, className: string): string => (todo.ref ? `<span class="${className}">${esc(todo.ref)}</span>` : '')

/** A status's mark in a menu: the row's own drawing, coloured as there. */
export const statusMark = (status: Status): string => `<span class="status-mark" data-status="${status}">${STATUS_ICON}</span>`

/** One drawing for every status; app.css shows its ring, pie, fill and tick per data-status. */
const STATUS_ICON =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><circle class="s-ring" cx="7" cy="7" r="6" pathLength="24"/><circle class="s-pie" cx="7" cy="7" r="1.75" pathLength="100" transform="rotate(-90 7 7)"/><circle class="s-fill" cx="7" cy="7" r="6.6"/><path class="s-tick" d="M4.5 7.2 6.2 8.8 9.6 5.3" pathLength="1"/></svg>'

/** The only control on a row or card that changes status. */
export function statusIcon(todo: Todo): string {
  const state = isDone(todo) ? 'true' : todo.status === 'doing' || todo.status === 'review' ? 'mixed' : 'false'
  // A waiting to-do keeps its status; its ring turns dashed (app.css) and its tooltip says it waits.
  const waiting = isWaiting(todo)
  const name = `${waiting ? 'Waiting · ' : ''}${STATUS_NAME[todo.status]}`
  return `<button class="status-icon" type="button" role="checkbox" aria-checked="${state}" data-status="${esc(todo.status)}"${waiting ? ' data-wait="true"' : ''} aria-label="${esc(`${todo.title}, ${name}`)}" title="${esc(name)}: click to mark ${isDone(todo) ? 'ready' : 'done'}" data-action="toggle" data-id="${esc(todo.id)}">${STATUS_ICON}</button>`
}

// A word with a capital, digit, or non-ASCII character is as tall as a capital: its pill centres on the capitals, not on Latin small letters.
export const hasCaps = (word: string): boolean => /[A-Z0-9]|[^\x00-\x7f]/.test(word)

export const labelHtml = (tag: string, colors: Colors): string =>
  `<span class="${hasCaps(tag) ? 'label has-caps' : 'label'}" data-color="${esc(tagColor(tag, colors))}" title="${esc(tag)}">${esc(tag)}</span>`

export const priorityChip = (priority: Priority | null): string =>
  priority
    ? `<span class="chip" data-color="${esc(PRIORITY_COLOR[priority])}">${esc(PRIORITY_NAME[priority])}</span>`
    : '<span class="chip-none">—</span>'

export function progressHtml(todo: Todo): string {
  const { done, total } = todoChecklist(todo)
  if (total === 0) return ''
  return `<span class="progress${done === total ? ' is-complete' : ''}" title="${done} of ${total} checklist items done">${CHECK_ICON}${done}/${total}</span>`
}

/** Days without a change after which a Doing to-do is marked quiet. */
export const QUIET_DAYS = 3

/** `quiet 5d` on a Doing to-do nothing has happened to: no change, no session since, no agent on it and no wait that explains it. */
export function quietHtml(todo: Todo, now: number, stale: ReadonlySet<string> = new Set()): string {
  if (todo.status !== 'doing' || todo.wait) return ''
  if (todo.sessions.some((s) => !s.stopped && agentRunning(s) && !(s.terminalId && stale.has(s.terminalId)))) return ''
  const days = Math.floor((now - Math.max(todo.updatedAt, ...todo.sessions.map((s) => s.at))) / 86_400_000)
  if (days < QUIET_DAYS) return ''
  return `<span class="quiet-mark" title="Nothing has happened on this to-do for ${days} days">quiet ${days}d</span>`
}

/** The checklist under the description: a bar and `n of m done`; empty without a checklist. */
export function detailsChecklistHtml(todo: Todo): string {
  const { done, total } = todoChecklist(todo)
  if (total === 0) return ''
  const left = total - done
  return `<div class="d-progress${done === total ? ' is-complete' : ''}"><progress class="d-progress-bar" max="${total}" value="${done}" aria-label="Checklist" aria-valuetext="${done} of ${total} done"></progress><span class="d-progress-text">${done} of ${total} done${left ? `, ${left} left` : ''}</span></div>`
}

/** Sub-issues done of all, after a small branch mark (the checklist count has a tick); empty without sub-issues. */
export function subChipHtml(progress: { done: number; total: number }): string {
  const { done, total } = progress
  if (total === 0) return ''
  return `<span class="sub-chip${done === total ? ' is-complete' : ''}" title="${done} of ${total} sub-issues done">${SUB_MARK}${done}/${total}</span>`
}

/** The overdue chip's triangle, red in the Due filter too. */
export const OVERDUE_MARK = '<svg class="is-overdue" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2zM8 6.5v3M8 11.3v.2"/></svg>'

export const DUE_ICON = {
  later: icon16('<path d="M3 4.5h10v9H3zM3 7.5h10M5.5 3v3M10.5 3v3"/>'),
  today: icon16('<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>'),
  overdue: icon16('<path d="M8 2.5 14 13H2zM8 6.5v3M8 11.3v.2"/>')
}

/**
 * The due date. Today and overdue differ from a later date by their mark, word and border, not only colour; a screen
 * reader hears the whole sentence.
 */
export function dueHtml(todo: Todo, now: number): string {
  const { due } = todo
  if (!due) return ''
  const tone = dueTone(due, isDone(todo), now)
  const date = dueText(due, now)
  const shown = tone === 'today' ? 'Today' : tone === 'overdue' ? `Overdue · ${date}` : date
  const said = tone === 'today' ? 'Due today' : tone === 'overdue' ? `Overdue, was due ${date}` : `Due ${date}`
  return `<span class="due${tone ? ` is-${tone}` : ''}" data-due="${esc(due)}" title="${esc(said)}">${DUE_ICON[tone ?? 'later']}<span aria-hidden="true">${esc(shown)}</span><span class="sr-only">${esc(said)}</span></span>`
}

/** A list tree: a parent line and two indented children off its spine. */
const SUB_MARK = icon16('<path d="M3 3.5h10M5.5 3.5v9M5.5 8H13M5.5 12.5H13"/>')

/** Sub-issue parent badge on a row or card, with the parent's title as its tooltip. */
export const parentLabelHtml = (parent: Todo | null): string =>
  parent ? `<span class="parent-label" title="Sub-issue of ${esc(parent.title)}">${MARK.subIssue}${esc(parent.ref || parent.title)}</span>` : ''

/** The name of a row's parent or sub-issue chip, which opens the row's own details: it says which chip it is. */
const kinName = (todo: Todo, family: Family): string => {
  const { parent, subs } = family
  const facts = [parent ? `sub-issue of ${parent.ref || parent.title}` : '', subs.total ? `${subs.done} of ${subs.total} sub-issues done` : ''].filter(Boolean).join(', ')
  return `Open ${todo.title}, ${facts}`
}

/** What a row or card shows of its parent and sub-issues. */
export type Family = { parent: Todo | null; subs: { done: number; total: number } }
export const familyOf = (all: readonly Todo[], todo: Todo): Family => ({ parent: parentOf(all, todo), subs: subProgress(all, todo.id) })

/** Whether `id` can become a sub-issue of `parentId`: one level deep, never itself. */
export function canNest(todos: readonly Todo[], id: string, parentId: string): boolean {
  const child = todoById(todos, id)
  const parent = todoById(todos, parentId)
  if (!child || !parent || id === parentId) return false
  return parent.parentId === null && child.parentId !== parentId && childrenOf(todos, id).length === 0
}

export const labelsHtml = (todo: Todo, colors: Colors, max = Infinity): string => {
  if (!todo.tags.length) return ''
  const shown = todo.tags.slice(0, max)
  const rest = todo.tags.slice(max)
  return `<span class="labels">${shown.map((t) => labelHtml(t, colors)).join('')}${rest.length ? `<span class="label-more" title="${esc(rest.join(', '))}">+${rest.length}</span>` : ''}</span>`
}

export function linksHtml(todo: Todo, max: number): string {
  if (todo.links.length === 0) return ''
  const shown = todo.links.slice(0, max).map((href) => linkChip(href, 'short')).join('')
  const more = todo.links.length - max
  return `<span class="links">${shown}${more > 0 ? `<span class="more" title="${more} more in the details">+${more}</span>` : ''}</span>`
}

/** A small rounded square, so a project never reads as a label; `colors`: lower-case project → its colour. */
export const projectMark = (name: string, colors: Colors = {}): string =>
  `<span class="project" data-color="${esc(tagColor(name.toLowerCase(), colors))}"><span class="dot"></span></span>`

export const projectChip = (name: string, colors: Colors = {}): string =>
  `<span class="project" data-color="${esc(tagColor(name.toLowerCase(), colors))}" title="Project: ${esc(name)}"><span class="dot"></span><span class="project-name">${esc(name)}</span></span>`

export { AGENTS, type Agent }
export function agentName(agent: string | null): string {
  const id = canonicalAgent(agent)
  const known = ALL_AGENTS.find((a) => a === id)
  return known ? AGENT_NAMES[known] : id || 'Agent'
}

type SessionState = AgentState | 'idle'
export const STATE_NAME: Record<SessionState, string> = {
  working: 'Working',
  blocked: 'Blocked',
  waiting: 'Needs you',
  done: 'Done',
  idle: 'Not running'
}
const stateOf = (s: Session): SessionState => s.state ?? 'idle'

export const whereOf = (w: { workspace: string; branch: string | null }): string =>
  w.branch && w.branch !== w.workspace ? `${w.workspace} · ${w.branch}` : w.workspace

export const agentDot = (s: Session): string => `<span class="agent-dot is-${s.stopped ? 'stopped' : esc(stateOf(s))}" aria-hidden="true"></span>`

/** The state in words; a failed turn says why, and when its limit resets. */
export function sessionStateName(s: Session, now: number = Date.now()): string {
  if (!s.stopped) return STATE_NAME[stateOf(s)]
  if (!s.stopped.limit) return 'Stopped with an error'
  const { resetsAt } = s.stopped
  if (resetsAt === undefined) return 'Stopped at the usage limit'
  if (resetsAt <= now) return 'Usage limit reset'
  return `Usage limit, resets ${clockOf(resetsAt, now)}`
}

/** `15:00`, or with the day when that is not today. */
export const clockOf = (at: number, now: number): string => {
  const d = new Date(at)
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.getDate()} ${MONTHS[d.getMonth()]}, ${time}`
}

/** The newest session, as a button: beside a row's title button in its chip box (never inside it: a button cannot hold a button), and on cards. */
/** What a row's or card's chip needs besides the to-do: how long agents have worked, and the terminals Orca no longer lists. */
/** `tools`: the tool each terminal waits on or runs, for a card to say what its agent asks. */
export type LiveChips = { working: WorkingReading; stale: ReadonlySet<string>; tools?: Readonly<Record<string, string>> }
export const NO_CHIPS: LiveChips = { working: NO_READING, stale: new Set() }

/** The agent's state in a word, for a chip: the workspace stands in its place once there is nothing to watch. */
function chipWord(s: Session, live: LiveChips, now: number): string | null {
  if (s.terminalId && live.stale.has(s.terminalId)) return 'agent gone'
  if (s.state === 'blocked' || s.state === 'waiting') return 'needs you'
  if (s.state !== 'working') return null
  const ms = workingFor(s, live.working, now)
  return ms !== null && ms >= WORKING_LONG_MS ? `stuck ${onTask(ms)}` : 'working'
}

/** A session last seen in a terminal that Orca no longer lists: neither its state nor its dot says anything then. */
export const isGone = (s: Session, stale: ReadonlySet<string> | undefined): boolean => !s.stopped && !!s.terminalId && !!stale?.has(s.terminalId)

export function sessionChip(todo: Todo, live: LiveChips = NO_CHIPS, now: number = Date.now()): string {
  const s = todo.sessions[0]
  if (!s) return ''
  // A terminal that is gone says nothing: neither the state it had nor its dot.
  const gone = isGone(s, live.stale)
  const state = gone ? '' : sessionStateName(s)
  const word = s.stopped ? null : chipWord(s, live, now)
  const stuck = word?.startsWith('stuck') ?? false
  const title = gone
    ? `${agentName(s.agent)}'s terminal in ${whereOf(s)} is gone: it was closed, or Orca restarted. Start an agent again from the details.`
    : `${agentName(s.agent)}: ${stuck ? `${state}, ${word}` : state} in ${whereOf(s)}. Click to open.`
  const mark = stuck ? `<span class="stuck-icon" aria-hidden="true">${WARN_ICON}</span>` : agentDot(gone ? { ...s, state: null } : s)
  return `<button class="session-chip${stuck ? ' is-stuck' : ''}" type="button" data-action="session-open" data-id="${esc(todo.id)}" data-key="${esc(sessionKey(s))}" title="${esc(title)}" aria-label="${esc(`Open ${agentName(s.agent)} session in ${whereOf(s)}${gone ? ', agent gone' : `, ${state}`}${stuck ? `, ${word}` : ''}`)}"${s.state === 'working' && !s.stopped && !gone && !stuck ? ' data-working' : ''}>${mark}<span class="session-agent">${esc(agentName(s.agent))}</span><span class="session-where${stuck ? ' is-long' : gone ? ' is-gone' : word || s.stopped ? '' : ' is-name'}">· ${esc(s.stopped ? state : word ?? s.workspace)}</span></button>`
}

/**
 * `leaving`: ticked done a moment ago, still shown where it was (its classes, see `leaveClass`); `child`: indented under its parent, which the indent names, so no parent label.
 * The title's chips share one box on its first line, so a two-line title never pushes them down; the parent label and sub-issue chip sit
 * outside the title, so they stay while its chips wrap away. The title button holds its text only and stretches over the whole title box
 * (app.css `.title::after`), so a click anywhere in it opens the details while the session chip, a real button beside it, rises above.
 * The project, labels and checklist count sit in one `.title-meta` (no box of its own), which the title button's `aria-describedby` names: its name stays the title.
 */
export function rowHtml(todo: Todo, colors: Colors, showProject: boolean, leaving: string, projectColors: Colors, family: Family, child = false, wait = '', menu: OpenMenu = null, now: number = Date.now(), live?: LiveChips, move?: { up?: boolean; down?: boolean }): string {
  const id = esc(todo.id)
  const project = showProject && todo.project ? projectChip(todo.project, projectColors) : ''
  // A parent is worked on through its sub-issues, so only a to-do without them can be quiet.
  const quiet = family.subs.total ? '' : quietHtml(todo, now, live?.stale)
  const from =
    todo.createdBy && (todo.status === 'backlog' || todo.status === 'ready')
      ? `<span class="from-agent" title="Added via CLI (--by label, self-reported)">from ${esc(agentName(todo.createdBy))}</span>`
      : ''
  const meta = quiet + dueHtml(todo, now) + project + from + labelsHtml(todo, colors, 2) + progressHtml(todo)
  const metaId = `meta-${id}`
  // The parent goes on the meta line, so the right column holds this to-do's ref alone.
  const up = child || !family.parent ? '' : `<span class="sr-only">Sub-issue of </span>${parentLabelHtml(family.parent)}`
  const line = up + meta
  const inChips = sessionChip(todo, live, now) + (line ? `<span class="title-meta" id="${metaId}">${line}</span>` : '')
  // A narrow row shows the ref on its second line (app.css); a row with nothing else there has the line only then.
  const ref = todo.ref ? `<span class="meta-ref" aria-hidden="true">${esc(todo.ref)}</span>` : ''
  const chips = inChips + ref
  const kin = subChipHtml(family.subs)
  return `<div class="row${wait ? ' is-waiting' : ''}${isDone(todo) ? ' is-done' : ''}${leaving}${child ? ' is-child' : ''}" draggable="true" data-drag-id="${id}">
  ${statusIcon(todo)}
  <div class="title-box"><button class="title" type="button" data-action="open" data-id="${id}" title="Open details"${line ? ` aria-describedby="${metaId}"` : ''}><span class="title-text">${esc(todo.title)}</span></button>${chips ? `<span class="title-chips${inChips ? '' : ' is-ref-only'}">${chips}</span>` : ''}</div>${kin ? `<button class="row-kin" type="button" data-action="open" data-id="${id}" aria-label="${esc(kinName(todo, { ...family, parent: null }))}">${kin}</button>` : ''}${linksHtml(todo, 1)}${refHtml(todo, 'row-ref')}
  ${rowPriorityHtml(todo, menu)}${rowActionsHtml(todo, menu, move)}${wait}
</div>`
}

/** The open menu of the page: its name and highlighted item. */
export type OpenMenu = { name: string; active: number } | null

/**
 * A row while selecting: one checkbox and no other control, so a click anywhere in it toggles it and nothing opens or ticks. Its
 * name is the title; status, priority, due, project and labels are its description.
 */
export function pickRowHtml(todo: Todo, colors: Colors, showProject: boolean, projectColors: Colors, child: boolean, picked: boolean, now: number): string {
  const id = esc(todo.id)
  const meta =
    (todo.priority ? priorityChip(todo.priority) : '') +
    dueHtml(todo, now) +
    (showProject && todo.project ? projectChip(todo.project, projectColors) : '') +
    labelsHtml(todo, colors) +
    refHtml(todo, 'row-ref')
  return `<div class="row is-picking${picked ? ' is-picked' : ''}${isDone(todo) ? ' is-done' : ''}${child ? ' is-child' : ''}" data-drag-id="${id}">
  <button class="pick-row" type="button" role="checkbox" aria-checked="${picked}" data-action="pick" data-id="${id}" aria-labelledby="pick-title-${id}" aria-describedby="pick-meta-${id}"><span class="pick-box" aria-hidden="true">${PICK_TICK}</span><span class="pick-body"><span class="title-text" id="pick-title-${id}">${esc(todo.title)}</span><span class="title-meta" id="pick-meta-${id}"><span class="sr-only">${esc(STATUS_NAME[todo.status])}</span>${meta}</span></span></button>
</div>`
}

export const PICK_TICK = MARK.check

/** The menu name of a row's priority pill. */
export const rowPriorityMenu = (id: string): string => `prio:${id}`

/** The levels a row's priority menu offers. */
export const rowPriorityItems = (): MenuItem[] =>
  (['high', 'med', 'low', 'none'] as const).map((p) => ({
    value: p,
    label: PRIORITY_NAME[p],
    mark: `<span class="menu-dot" data-color="${p === 'none' ? 'gray' : PRIORITY_COLOR[p]}"></span>`
  }))

/** A row's priority pill: a trigger like menuHtml's, without the chevron, that a done to-do keeps disabled. */
export function rowPriorityHtml(todo: Todo, menu: OpenMenu): string {
  const name = rowPriorityMenu(todo.id)
  const open = menu?.name === name && !isDone(todo)
  const active = open && menu ? menu.active : -1
  const level = esc(PRIORITY_NAME[todo.priority ?? 'none'])
  const n = esc(name)
  return `<span class="menu prio${open ? ' is-open' : ''}" data-menu="${n}"><button class="menu-button" type="button" role="combobox" aria-haspopup="listbox" aria-expanded="${open}" data-action="menu" data-value="${n}" data-id="${esc(todo.id)}"${menuPointers(name, open, active)} aria-label="Priority ${level}, change" title="Priority: ${level} (click to change)"${isDone(todo) ? ' disabled' : ''}>${priorityChip(todo.priority)}</button>${open ? menuListHtml(name, rowPriorityItems(), todo.priority ?? 'none', active) : ''}</span>`
}

/** The menu name of a row's or card's actions menu (the ⋯ button, a right-click, Shift+F10 or the Menu key). */
export const rowActionsMenu = (id: string): string => `row:${id}`

/**
 * What a row's actions menu offers, by value: `start` (an open to-do), `status:`, `prio:` and `due:` with a value, optional
 * `move:up` / `move:down` when manually reorderable, `duplicate`, `markdown` and `delete`. What the to-do already is, is left out.
 */
export function rowActionItems(todo: Todo | undefined, now: number = Date.now(), move?: { up?: boolean; down?: boolean }): MenuItem[] {
  if (!todo) return []
  const open = !isDone(todo)
  // A wait for a person or another to-do is not one to snooze past.
  const snooze = open && !todo.wait?.for && !todo.wait?.by ? snoozeTimes(now) : null
  const later = (label: string, value: string, at: number): MenuItem => ({ value: `snooze:${value}`, label, group: 'Snooze', hint: waitWhen(new Date(at).toISOString(), now), mark: MARK.waitUntil })
  return [
    ...(open ? [{ value: 'start', label: 'Start agent', mark: PLAY_ICON, title: 'Start an agent on it in a new session, as Start in its details does' }] : []),
    ...STATUSES.filter((s) => s !== todo.status).map((s) => ({ value: `status:${s}`, label: STATUS_NAME[s], group: 'Move to', mark: statusMark(s) })),
    ...(open
      ? (['high', 'med', 'low', 'none'] as const)
          .filter((p) => (todo.priority ?? 'none') !== p)
          .map((p) => ({ value: `prio:${p}`, label: PRIORITY_NAME[p], group: 'Priority', mark: `<span class="menu-dot" data-color="${p === 'none' ? 'gray' : PRIORITY_COLOR[p]}"></span>` }))
      : []),
    ...(open ? [...DUE_PICKS.map(([word, label]) => ({ value: `due:${word}`, label, group: 'Due', mark: { today: DUE_ICON.today, tomorrow: MARK.tomorrow, 'in-a-week': MARK.week }[word] })), ...(todo.due ? [{ value: 'due:none', label: 'No due date', group: 'Due', mark: MARK.noDue }] : [])] : []),
    ...(snooze
      ? [
          later('1 hour', 'hour', snooze.hour),
          later('Tomorrow 9:00', 'tomorrow', snooze.tomorrow),
          later('Monday 9:00', 'monday', snooze.monday),
          ...(isSnoozed(todo, now) ? [{ value: 'snooze:none', label: 'Unsnooze', group: 'Snooze', mark: MARK.waitUntil }] : [])
        ]
      : []),
    ...(move?.up ? [{ value: 'move:up', label: 'Move up', group: 'Reorder', mark: MARK.sortNewest }] : []),
    ...(move?.down ? [{ value: 'move:down', label: 'Move down', group: 'Reorder', mark: MARK.sortOldest }] : []),
    { value: 'duplicate', label: 'Duplicate', mark: MARK.duplicate, divider: true },
    { value: 'markdown', label: 'Copy as Markdown', mark: COPY },
    { value: 'delete', label: 'Delete', mark: TRASH_ICON, danger: true }
  ]
}

/** A row's ⋯ button and, when open, its actions menu; shown on hover and focus (app.css). */
export function rowActionsHtml(todo: Todo, menu: OpenMenu, move?: { up?: boolean; down?: boolean }): string {
  const name = rowActionsMenu(todo.id)
  const open = menu?.name === name
  const active = open && menu ? menu.active : -1
  const n = esc(name)
  const items = open ? rowActionItems(todo, undefined, move) : []
  return `<span class="menu row-actions${open ? ' is-open' : ''}" data-menu="${n}"><button class="menu-button row-more" type="button" aria-haspopup="menu" aria-expanded="${open}" data-action="menu" data-value="${n}" data-id="${esc(todo.id)}"${open ? ` aria-controls="${menuId(name)}-list"` : ''} aria-label="${esc(`Actions for ${todo.title}`)}" title="Actions (right-click, Shift+F10)">${DOTS_ICON}</button>${open ? menuListHtml(name, items, '', active, '', 'To-do actions', '', 'menu') : ''}</span>`
}

/** What the list shows now, for telling whether a new to-do is in it. */
export type Viewing = { scope: Scope; filter: Filter; query: string; priority: PriorityFilter; due?: DueFilter }

/** The parts of the view to change so `todo` shows; null when it shows already. */
export function reveal(todo: Todo, v: Viewing, repos: ReadonlyMap<string, string> = new Map()): Partial<Viewing> | null {
  const change: Partial<Viewing> = {}
  if (!matchesScope(todo, v.scope, repos)) change.scope = todo.project ? `project:${todo.project}` : 'all'
  if (!matchesStatus(todo, v.filter)) change.filter = todo.status === 'backlog' ? 'backlog' : 'active'
  if (visibleTodos([todo], 'all', '', v.priority, true).length === 0) change.priority = 'any'
  if (v.due && !matchesDue(todo, v.due, Date.now())) change.due = 'any'
  if (visibleTodos([todo], 'all', v.query, 'any', true).length === 0) change.query = ''
  return Object.keys(change).length ? change : null
}

/** The line after an add that landed out of view. */
export const addedNoteHtml = (todo: Todo): string =>
  `<span>Added <strong>${esc(todo.ref || todo.title)}</strong> to ${esc(STATUS_NAME[todo.status])}</span><button class="text-btn" type="button" data-action="show-added">Show</button>`

/**
 * To-dos ticked done a moment ago (id → the status they had, and with it the order they had) stay in place until app.ts lets
 * them go. The order matters because done moves a to-do to the top of Done: without it the row would jump within its old group.
 * `held`: already drawn once as leaving, so a redraw in the beat keeps the done moment's end state instead of playing it again.
 */
export type Leaving = ReadonlyMap<string, Status | { status: Status; order: number; held?: boolean; gone?: boolean }>

/** The classes of a leaving to-do's row or card (none when it is not leaving). */
export const leaveClass = (leaving: Leaving, id: string, isLeaving: boolean): string => {
  if (!isLeaving) return ''
  const from = leaving.get(id)
  return typeof from === 'object' && from.held ? ' is-leaving is-held' : ' is-leaving'
}

/** Places leaving to-dos under the status they had, at the order they had; the others are returned as they are. One whose fold has begun (`gone`) is left out. */
export const placed = (todos: readonly Todo[], leaving: Leaving): Todo[] =>
  todos.flatMap((t) => {
    const from = leaving.get(t.id)
    if (!from || !isDone(t)) return [t]
    if (typeof from === 'string') return [{ ...t, status: from, doneAt: null }]
    return from.gone ? [] : [{ ...t, status: from.status, order: from.order, doneAt: null }]
  })


const WORKSPACE_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2"/><path d="m5 6.5 1.75 1.5L5 9.5M8.5 10H11"/></svg>'
const NO_PROJECT_MARK = '<span class="project is-none"><span class="dot"></span></span>'

/** The focus menu's last item, which opens the Manage projects page. */
export const MANAGE_PROJECTS = 'manage-projects'
/** The focus menu's item that follows the workspace open in Orca. */
export const FOLLOW_WORKSPACE = 'follow'
const FOLLOW_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4"/><circle cx="8" cy="8" r="1"/><path d="M8 1.5V4M8 12v2.5M1.5 8H4M12 8h2.5"/></svg>'

/** A focus menu pick: Follow workspace keeps the fixed scope underneath; any other pick is the new fixed scope. */
export const pickScope = (value: string): { follow: true } | { follow: false; scope: Scope } =>
  value === FOLLOW_WORKSPACE ? { follow: true } : { follow: false, scope: parseScope(value) }

/** Each item leads with its mark and shows its open count; `records` adds projects without to-dos and their colours. */
export function scopeItems(todos: readonly Todo[], scope: Scope, records: readonly Project[] = []): MenuItem[] {
  const { projects, repos, workspaces, noProject } = scopesOf(todos, records)
  const colors = projectColors(records)
  const projectItems: MenuItem[] = projects.map((p) => ({
    value: `project:${p.name}`,
    label: p.name,
    group: 'Projects',
    hint: `${p.open} open`,
    mark: projectMark(p.name, colors)
  }))
  // Keep the focused scope listed after its last to-do is gone.
  if (scope.startsWith('project:') && !projectItems.some((i) => i.value === scope)) {
    const name = scope.slice('project:'.length)
    projectItems.push({ value: scope, label: name, group: 'Projects', hint: '0 open', mark: projectMark(name, colors) })
  }
  if (projectItems.length) projectItems.push({ value: 'none', label: 'No project', group: 'Projects', hint: `${noProject} open`, mark: NO_PROJECT_MARK })
  const repoMark = linkIcon('repo')
  const linkedRepos = new Set(records.flatMap((p) => (p.repo ? [repoKey(p.repo)] : [])))
  // The focused spelling stays the value, so its row is the checked one.
  const focused = scope.startsWith('repo:') ? scope.slice('repo:'.length) : null
  const inFocus = (name: string): boolean => focused !== null && repoKey(focused) === repoKey(name)
  const repoItem = (name: string, open: number): MenuItem => ({
    value: inFocus(name) ? scope : `repo:${name}`,
    label: repoLabel(name),
    group: 'Repositories',
    hint: `${open} open`,
    mark: repoMark,
    ...(repoLabel(name) !== name ? { title: name } : {})
  })
  // A repo that only done to-dos link to drops out, unless a project links it or it is in focus.
  const repoItems: MenuItem[] = repos
    .filter((r) => r.open > 0 || linkedRepos.has(repoKey(r.name)) || inFocus(r.name))
    .map((r) => repoItem(r.name, r.open))
  if (focused !== null && !repoItems.some((i) => i.value === scope)) repoItems.push(repoItem(focused, 0))
  // Two repositories of one name show their parent folder too.
  const named = (label: string): number => repoItems.filter((i) => i.label.toLowerCase() === label.toLowerCase()).length
  const twins = new Set(repoItems.filter((i) => named(i.label) > 1))
  for (const item of twins) item.label = (item.title ?? item.label).split(/[\\/]/).filter(Boolean).slice(-2).join('/')
  const workspaceItems: MenuItem[] = workspaces.map((w) => ({
    value: `workspace:${w.id}`,
    label: w.name,
    group: 'Workspaces',
    hint: `${w.open} open`,
    mark: WORKSPACE_ICON
  }))
  if (scope.startsWith('workspace:') && !workspaceItems.some((i) => i.value === scope)) {
    workspaceItems.push({ value: scope, label: 'Workspace', group: 'Workspaces', hint: '0 open', mark: WORKSPACE_ICON })
  }
  const open = todos.filter((t) => !isDone(t)).length
  return [
    { value: 'all', label: 'All work', hint: `${open} open`, mark: MARK.allWork },
    { value: FOLLOW_WORKSPACE, label: 'Follow workspace', hint: 'the open repo', mark: FOLLOW_ICON },
    ...projectItems,
    ...repoItems,
    ...workspaceItems,
    { value: MANAGE_PROJECTS, label: 'Manage projects…', mark: MARK.manage, divider: true }
  ]
}

/** `follow`: `scope` is the one the open workspace gives, shown with the follow mark. */
const scopeName = (items: readonly MenuItem[], scope: Scope): string =>
  items.find((i) => i.value === scope)?.label ?? (scope === 'none' ? 'No project' : 'All work')

/** The focus as the picker words it. */
export const scopeLabel = (todos: readonly Todo[], scope: Scope, records: readonly Project[] = []): string => scopeName(scopeItems(todos, scope, records), scope)

export function scopePickerHtml(todos: readonly Todo[], scope: Scope, open = false, active = -1, records: readonly Project[] = [], follow = false): string {
  const items = scopeItems(todos, scope, records)
  const name = scopeName(items, scope)
  const label = esc(name)
  const ariaLabel = `Focus: ${name}`
  if (!follow) return menuHtml('scope', label, items, scope, open, active, 'scope', ariaLabel, '', name)
  const labelHtml = `<span class="scope-name">${label}</span><span class="follow-mark">${FOLLOW_ICON}</span>`
  return menuHtml('scope', labelHtml, items, FOLLOW_WORKSPACE, open, active, 'scope is-following', ariaLabel, '', `${name} — Follows the open workspace`)
}

/** Persisted view preferences; `tabLayout` is the large view's own, so switching it leaves the panel alone; `follow`: the focus follows the open workspace over `scope`. */
export type Ui = { filter: Filter; appearance: 'light' | 'auto'; scope: Scope; follow: boolean; layout: Layout; tabLayout: Layout; agent: Agent; agentPicked: boolean; subs: SubsMode; sort: Sort; group?: Group; drawer?: boolean; agents?: readonly Agent[] }

export function parseUi(value: unknown): Ui {
  const r = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return {
    filter: FILTERS.find((f) => f === r.filter) ?? 'active',
    // Our version follows Orca's theme by default (upstream starts light); the sun button still picks light.
    appearance: r.appearance === 'light' ? 'light' : 'auto',
    scope: parseScope(r.scope),
    follow: r.follow === true,
    layout: r.layout === 'board' ? 'board' : 'list',
    tabLayout: r.tabLayout === 'list' ? 'list' : 'board',
    // Before 38d9133 the whole Ui was saved with upstream's default `omp` in it, so a stored agent counts only
    // when it was picked in the Start menu (`agentPicked`); otherwise Claude.
    agent: startAgent(r.agentPicked === true ? r.agent : null, shownAgents(r.agents)),
    agentPicked: r.agentPicked === true,
    subs: r.subs === 'parent' ? 'parent' : 'status',
    sort: SORTS.find((s) => s === r.sort) ?? 'manual',
    // By status unless picked under Sort.
    ...(r.group === 'project' ? { group: 'project' as const } : {}),
    // Ticked in Settings; kept only when it is not the first five.
    ...(shownAgents(r.agents) !== AGENTS ? { agents: shownAgents(r.agents) } : {}),
    // The bar under the list: closed unless left open.
    ...(r.drawer === true ? { drawer: true } : {})
  }
}

/** `on`: shown ticked and selected whatever `current` is (a menu of several picks); `mark`: trusted HTML before the label, a dot or an icon; `divider`: a hairline above it; `danger`: a destructive action. */
export type MenuItem = { value: string; label: string; on?: boolean; group?: string; hint?: string; mark?: string; title?: string; divider?: boolean; danger?: boolean }

export const CHEVRON_ICON = chevronDownIcon('menu-chevron')
const TICK_ICON = MARK.check

/** The id of a menu's list, and the start of its options' ids: the name with anything but letters, digits and - spelled out, so every name gives a valid, distinct id. */
export const menuId = (name: string): string => `menu-${name.replace(/[^A-Za-z0-9-]/g, (c) => `_${c.charCodeAt(0).toString(16)}_`)}`

/** An option's id: the menu and its place in the list, the same on every redraw. */
export const menuOptionId = (name: string, index: number): string => `${menuId(name)}-${index}`

/** The list's id and the highlighted option's, for the trigger or field that keeps focus while arrows move the highlight. */
export function menuPointers(name: string, open: boolean, active: number): string {
  if (!open) return ''
  return ` aria-controls="${menuId(name)}-list"${active >= 0 ? ` aria-activedescendant="${menuOptionId(name, active)}"` : ''}`
}

/** A list's spoken name when its trigger gives none: the menu's name in words, such as `Due filter` or `Priority`. */
const listName = (name: string): string => {
  const word = name.startsWith('prio:') ? 'priority' : name === 'wait-by' ? 'after' : name.split(':')[0].replace(/-/g, ' ')
  return word.charAt(0).toUpperCase() + word.slice(1)
}

/** A floating listbox or command menu; `active` is the keyboard-highlighted index, -1 for none; `empty` shows when there are no items. `footer`: optional non-option footer HTML (e.g. version & GitHub link in More). */
export function menuListHtml(name: string, items: readonly MenuItem[], current: string, active: number, empty = '', label = listName(name), footer = '', kind: 'listbox' | 'menu' = 'listbox'): string {
  let group: string | undefined
  const marked = items.some((i) => i.mark)
  const isMenu = kind === 'menu'
  const multi = !isMenu && items.some((i) => i.on !== undefined)
  const rows = items.map((item, i) => {
    const heading = item.group && item.group !== group ? `<div class="menu-group" role="presentation">${esc(item.group)}</div>` : ''
    group = item.group
    const on = item.on ?? item.value === current
    const mark = marked ? `<span class="menu-mark" aria-hidden="true">${item.mark ?? ''}</span>` : ''
    const hint = item.hint ? `<span class="menu-hint">${esc(item.hint)}</span>` : ''
    const divider = item.divider && i > 0 ? '<div class="menu-sep" role="presentation"></div>' : ''
    const title = item.title ? ` title="${esc(item.title)}"` : ''
    const role = isMenu ? (item.on !== undefined ? 'menuitemcheckbox' : 'menuitem') : 'option'
    const state = isMenu ? (item.on !== undefined ? ` aria-checked="${item.on}"` : '') : ` aria-selected="${on}"`
    return `${heading}${divider}<button class="menu-item${i === active ? ' is-active' : ''}${item.danger ? ' is-danger' : ''}" type="button" role="${role}" id="${menuOptionId(name, i)}" tabindex="-1"${state} data-action="menu-pick" data-menu="${esc(name)}" data-value="${esc(item.value)}"${title}><span class="menu-tick">${on ? TICK_ICON : ''}</span>${mark}<span class="menu-label">${esc(item.label)}</span>${hint}</button>`
  })
  // tabindex -1: Chrome lets Tab stop on a list that scrolls, where the arrows would be silent.
  const foot = footer ? `<div class="menu-foot" role="presentation">${footer}</div>` : ''
  if (isMenu && footer) {
    const inner = `id="${menuId(name)}-list" role="menu" aria-label="${esc(label)}" tabindex="-1"`
    if (rows.length === 0 && empty) return `<div class="menu-list"><div ${inner}><div class="menu-empty">${esc(empty)}</div></div>${foot}</div>`
    return `<div class="menu-list"><div ${inner}>${rows.join('')}</div>${foot}</div>`
  }
  const list = `class="menu-list" id="${menuId(name)}-list" role="${isMenu ? 'menu' : 'listbox'}"${multi ? ' aria-multiselectable="true"' : ''} aria-label="${esc(label)}" tabindex="-1"`
  if (rows.length === 0 && empty) return `<div ${list}><div class="menu-empty">${esc(empty)}</div>${foot}</div>`
  return `<div ${list}>${rows.join('')}${foot}</div>`
}

/** A trigger button and, when open, its list. Clicks: `menu` (toggle, value = name) and `menu-pick` (data-menu, data-value). */
export function menuHtml(
  name: string,
  labelHtml: string,
  items: readonly MenuItem[],
  current: string,
  open: boolean,
  active: number,
  className = '',
  ariaLabel = '',
  empty = '',
  title = '',
  footer = '',
  kind: 'listbox' | 'menu' = 'listbox'
): string {
  const n = esc(name)
  const aria = `${ariaLabel ? ` aria-label="${esc(ariaLabel)}"` : ''}${title ? ` title="${esc(title)}"` : ''}`
  const isMenu = kind === 'menu'
  const triggerAria = isMenu
    ? `aria-haspopup="menu" aria-expanded="${open}"${open ? ` aria-controls="${menuId(name)}-list"` : ''}`
    : `aria-haspopup="listbox" aria-expanded="${open}" role="combobox"${menuPointers(name, open, active < items.length ? active : -1)}`
  return `<div class="menu${className ? ` ${className}` : ''}" data-menu="${n}"><button class="menu-button" type="button" data-action="menu" data-value="${n}" ${triggerAria}${aria}><span class="menu-button-label">${labelHtml}</span>${CHEVRON_ICON}</button>${open ? menuListHtml(name, items, current, active, empty, ariaLabel || listName(name), footer, kind) : ''}</div>`
}

/** Compact narrow-screen Filter trigger (replaces 3 separate filter dropdowns below 460px) with active count badge. */

