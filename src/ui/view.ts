// Pure HTML builders for the panel and the board; app.ts wires the events.
import type { Entry } from '../activity'
import { minutesText, tokensText } from '../effort'
import { evidenceSummary, prLabel, type Evidence } from '../evidence'
import { foldText } from '../fold'
import {
  agentNeedsYou,
  agentRunning,
  checklistItems,
  counts,
  FILTERS,
  parseScope,
  isDone,
  isSnoozed,
  isWaiting,
  matchesScope,
  matchesStatus,
  childrenOf,
  parentOf,
  todoById,
  priorityCounts,
  sessionKey,
  STATUS_NAME,
  STATUSES,
  subProgress,
  TAG_COLORS,
  repoLabel,
  repoKey,
  scopesOf,
  tagColor,
  todoChecklist,
  NEEDS_YOU_LINE,
  visibleTodos,
  matchesDue,
  narrowed,
  SORTS,
  type Sort,
  type AgentState,
  type Filter,
  type Priority,
  type PriorityFilter,
  type DueFilter,
  type Narrow,
  type Session,
  type Status,
  type TagColor,
  type TextField,
  type Scope,
  type Todo,
  type Wait,
  WAIT_FOR_MAX,
  cleanTag
} from '../model'
import type { CodeFolder } from '../codefolder'
import type { Suggestion, Suggestions } from '../triage'
import type { RunView } from '../run-state'
import { LIMIT_WHY, QUEUE_PARALLEL, QUEUE_STARTS_MAX, RESUME_LATE_MS, type Queue } from '../queue-state'
import { dueInput, dueText, dueTone, snoozeTimes } from '../due'
import { REPLY_CHIPS } from '../reply-chips'
import { AGENT_NAMES, AGENTS, ALL_AGENTS, canonicalAgent, shownAgents, startAgent, type Agent } from '../agent-choice'
import { nextDue, repeatText } from '../repeat'
import type { FolderSuggestion } from '../folders'
import { isConfigFile } from '../offers'
import { folderOwner, isConnected, projectColors, type Project, type ProjectInfo } from '../projects'
import { TODO_DIR, type FileTodo, type FolderStatus, type RefreshSummary } from '../todofile'
import { describeLink, linkIcon, linkChip } from './links'
import { brandFooterHtml } from './brand'
import { chevronDownIcon, icon16, MARK } from './icons'
import { esc, renderMarkdown } from './markdown'
import { connectReady } from './connect-folder'
import type { LooseAgent } from './loose'
import { NO_READING, WORKING_LONG_MS, workingFor, workingLine, type WorkingReading } from './working'

export { esc }

type Colors = Readonly<Record<string, TagColor>>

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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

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
const X_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 3.5l5 5m0-5-5 5"/></svg>'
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

const refHtml = (todo: Todo, className: string): string => (todo.ref ? `<span class="${className}">${esc(todo.ref)}</span>` : '')

/** A status's mark in a menu: the row's own drawing, coloured as there. */
export const statusMark = (status: Status): string => `<span class="status-mark" data-status="${status}">${STATUS_ICON}</span>`

/** One drawing for every status; app.css shows its ring, pie, fill and tick per data-status. */
const STATUS_ICON =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><circle class="s-ring" cx="7" cy="7" r="6" pathLength="24"/><circle class="s-pie" cx="7" cy="7" r="1.75" pathLength="100" transform="rotate(-90 7 7)"/><circle class="s-fill" cx="7" cy="7" r="6.6"/><path class="s-tick" d="M4.5 7.2 6.2 8.8 9.6 5.3" pathLength="1"/></svg>'

/** The only control on a row or card that changes status. */
function statusIcon(todo: Todo): string {
  const state = isDone(todo) ? 'true' : todo.status === 'doing' || todo.status === 'review' ? 'mixed' : 'false'
  // A waiting to-do keeps its status; its ring turns dashed (app.css) and its tooltip says it waits.
  const waiting = isWaiting(todo)
  const name = `${waiting ? 'Waiting · ' : ''}${STATUS_NAME[todo.status]}`
  return `<button class="status-icon" type="button" role="checkbox" aria-checked="${state}" data-status="${esc(todo.status)}"${waiting ? ' data-wait="true"' : ''} aria-label="${esc(`${todo.title}, ${name}`)}" title="${esc(name)}: click to mark ${isDone(todo) ? 'ready' : 'done'}" data-action="toggle" data-id="${esc(todo.id)}">${STATUS_ICON}</button>`
}

// A word with a capital, digit, or non-ASCII character is as tall as a capital: its pill centres on the capitals, not on Latin small letters.
const hasCaps = (word: string): boolean => /[A-Z0-9]|[^\x00-\x7f]/.test(word)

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
const OVERDUE_MARK = '<svg class="is-overdue" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2zM8 6.5v3M8 11.3v.2"/></svg>'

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
type Family = { parent: Todo | null; subs: { done: number; total: number } }
const familyOf = (all: readonly Todo[], todo: Todo): Family => ({ parent: parentOf(all, todo), subs: subProgress(all, todo.id) })

/** Whether `id` can become a sub-issue of `parentId`: one level deep, never itself. */
export function canNest(todos: readonly Todo[], id: string, parentId: string): boolean {
  const child = todoById(todos, id)
  const parent = todoById(todos, parentId)
  if (!child || !parent || id === parentId) return false
  return parent.parentId === null && child.parentId !== parentId && childrenOf(todos, id).length === 0
}

const labelsHtml = (todo: Todo, colors: Colors, max = Infinity): string => {
  if (!todo.tags.length) return ''
  const shown = todo.tags.slice(0, max)
  const rest = todo.tags.slice(max)
  return `<span class="labels">${shown.map((t) => labelHtml(t, colors)).join('')}${rest.length ? `<span class="label-more" title="${esc(rest.join(', '))}">+${rest.length}</span>` : ''}</span>`
}

function linksHtml(todo: Todo, max: number): string {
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
const STATE_NAME: Record<SessionState, string> = {
  working: 'Working',
  blocked: 'Blocked',
  waiting: 'Needs you',
  done: 'Done',
  idle: 'Not running'
}
const stateOf = (s: Session): SessionState => s.state ?? 'idle'

const whereOf = (w: { workspace: string; branch: string | null }): string =>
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
const NO_CHIPS: LiveChips = { working: NO_READING, stale: new Set() }

/** The agent's state in a word, for a chip: the workspace stands in its place once there is nothing to watch. */
function chipWord(s: Session, live: LiveChips, now: number): string | null {
  if (s.terminalId && live.stale.has(s.terminalId)) return 'agent gone'
  if (s.state === 'blocked' || s.state === 'waiting') return 'needs you'
  if (s.state !== 'working') return null
  const ms = workingFor(s, live.working, now)
  return ms !== null && ms >= WORKING_LONG_MS ? `stuck ${onTask(ms)}` : 'working'
}

/** A session last seen in a terminal that Orca no longer lists: neither its state nor its dot says anything then. */
const isGone = (s: Session, stale: ReadonlySet<string> | undefined): boolean => !s.stopped && !!s.terminalId && !!stale?.has(s.terminalId)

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
function rowHtml(todo: Todo, colors: Colors, showProject: boolean, leaving: string, projectColors: Colors, family: Family, child = false, wait = '', menu: OpenMenu = null, now: number = Date.now(), live?: LiveChips, move?: { up?: boolean; down?: boolean }): string {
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
function pickRowHtml(todo: Todo, colors: Colors, showProject: boolean, projectColors: Colors, child: boolean, picked: boolean, now: number): string {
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

const PICK_TICK = MARK.check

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
function rowPriorityHtml(todo: Todo, menu: OpenMenu): string {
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
const leaveClass = (leaving: Leaving, id: string, isLeaving: boolean): string => {
  if (!isLeaving) return ''
  const from = leaving.get(id)
  return typeof from === 'object' && from.held ? ' is-leaving is-held' : ' is-leaving'
}

/** Places leaving to-dos under the status they had, at the order they had; the others are returned as they are. One whose fold has begun (`gone`) is left out. */
const placed = (todos: readonly Todo[], leaving: Leaving): Todo[] =>
  todos.flatMap((t) => {
    const from = leaving.get(t.id)
    if (!from || !isDone(t)) return [t]
    if (typeof from === 'string') return [{ ...t, status: from, doneAt: null }]
    return from.gone ? [] : [{ ...t, status: from.status, order: from.order, doneAt: null }]
  })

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

const WARN_ICON = icon16('<path d="M8 2.5 14 13H2zM8 6.5v3M8 11.3v.2"/>')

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

const empty = (title: string, hint: string, more = ''): string =>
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
  const row = (t: Todo, child: boolean, chip = showProject, move?: { up?: boolean; down?: boolean }): string => {
    const real = byId.get(t.id) ?? t
    if (picked) return pickRowHtml(real, colors, chip, projectColors, child, picked.has(t.id), now)
    return rowHtml(real, colors, chip, leaveClass(leaving, t.id, real !== t), projectColors, familyOf(all, real), child, waitLineHtml(real, all, now), menu, now, live, move)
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
  return `<article class="card${isDone(todo) ? ' is-done' : ''}${leaving}" draggable="true" data-drag-id="${id}">
  <div class="card-head">${statusIcon(todo)}<button class="card-open" type="button" data-action="open" data-id="${id}" aria-labelledby="card-title-${id} card-status-${id}"${described ? ` aria-describedby="${described}"` : ''}><span class="card-title" id="card-title-${id}"><span>${esc(todo.title)}</span></span></button>${rowActionsHtml(todo, menu, move)}</div>${wait.replace('class="row-wait"', () => `class="row-wait" id="card-wait-${id}"`)}${lines}${meta ? `<div class="card-meta" id="card-meta-${id}">${meta}</div>` : ''}${foot ? `<div class="card-foot" id="card-foot-${id}">${foot}</div>` : ''}<span class="sr-only" id="card-status-${id}">, ${esc(status)}</span>
</article>`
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

const CHEVRON_ICON = chevronDownIcon('menu-chevron')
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

const FOLDER_FROM: Record<CodeFolder['from'], string> = {
  todo: '',
  parent: 'From its parent',
  project: 'From its project',
  repo: 'From its project’s repository'
}

const isNonWindowsBrowser = (): boolean => typeof navigator !== 'undefined' && /Mac|Linux|X11/i.test(navigator.platform || '') && !/Win/i.test(navigator.platform || '')

/** An example absolute code folder path valid under cleanCodeFolder on the current platform. */
export const codeFolderExample = (win = !isNonWindowsBrowser()): string => (win ? 'C:\\Code\\web' : '/home/you/code/web')

/** The details' Code folder field, while empty: where the folder used anyway comes from, then the folder (a narrow field cuts the path, not the source), else a platform-appropriate example. */
export const codeFolderPlaceholder = (inherited: CodeFolder | null, win = !isNonWindowsBrowser()): string =>
  inherited && inherited.from !== 'todo' ? `${FOLDER_FROM[inherited.from]}: ${shortPath(inherited.path)}` : `Where its code is, such as ${codeFolderExample(win)}`

/** A long path as its start, … and its last two folders. */
export function shortPath(path: string): string {
  const sep = path.includes('\\') ? '\\' : '/'
  const parts = path.split(/[\\/]/)
  if (path.length <= 32 || parts.length <= 4) return path
  return [parts[0] || sep, '…', ...parts.slice(-2)].join(sep).replace(/^([\\/])\1/, '$1')
}

/** The panel's way out of a to-do: to the list, or back to the Standup report or Calendar it was opened from. */
export type DetailsFrom = 'Standup report' | 'Calendar' | null
export function detailsBackHtml(from: DetailsFrom): string {
  const [action, to, label] = from ? ['page-back', from, from] : ['close', 'the list', 'To-dos']
  return `<button class="back" type="button" data-action="${action}" title="Back to ${to} (Esc)">${MARK.chevronLeft}${label}</button>`
}

/** The due date's quick picks: a word `dueInput` reads, and its button's label. Next week is 7 days from today. */
export const DUE_PICKS = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['in-a-week', 'Next week']] as const

/** What a quick pick's tooltip says: the day it would set. */
export function dueTip(word: string, now: number): string {
  const day = dueInput(word, now) ?? word
  const [year, month, date] = day.split('-').map(Number)
  return `Due ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(year, month - 1, date).getDay()]} ${dueText(day, now)}`
}

/** app.ts fills in the editable parts. */
export function detailsHtml(todo: Todo, mode: 'panel' | 'board', from: DetailsFrom = null, duplicating = false): string {
  const nav =
    mode === 'panel'
      ? detailsBackHtml(from)
      : `<button class="icon-btn close" type="button" data-action="close" aria-label="Close" title="Close (Esc)">${MARK.close}</button>`
  // Board drawer puts #d-ref left, #d-step next, divider, and Close (×) at the far top-right to prevent stepper misclicks.
  const navBar =
    mode === 'board'
      ? `<div class="d-nav"><span id="d-ref" class="d-ref"></span><span id="d-saved" class="d-saved" aria-live="polite"></span><span id="d-step" class="d-step" role="group" aria-label="Step through the list"></span><span class="d-nav-sep" aria-hidden="true"></span>${nav}</div>`
      : `<div class="d-nav">${nav}<span id="d-saved" class="d-saved" aria-live="polite"></span><span id="d-ref" class="d-ref"></span><span id="d-step" class="d-step" role="group" aria-label="Step through the list"></span></div>`
  return `${navBar}
<h1 id="d-heading" class="sr-only">${esc(todo.title || 'To-do details')}</h1>
<textarea id="d-title" class="d-title" aria-label="Title" maxlength="300" rows="1" spellcheck="false">${esc(todo.title)}</textarea>
<div id="d-sync" class="d-sync"></div>
<div id="d-description" class="md-field" data-field="description"></div>
<div id="d-progress"></div>
<div class="props d-agent-sec">
  <div class="prop prop-top"><span class="prop-name">Agent</span><div class="prop-value agent-edit"><div id="d-evidence"></div><div id="d-sessions"></div><div class="d-reply" id="d-reply" hidden><textarea id="d-reply-text" rows="2" maxlength="4000" aria-label="Reply to the agent" placeholder="Answer it, or ask for a change"></textarea><button class="text-btn" type="button" data-action="reply-send" data-id="${esc(todo.id)}">${SEND_ICON}<span>Send to its agent</span></button><div class="d-reply-chips" role="group" aria-label="Quick replies">${REPLY_CHIPS.map((c) => `<button class="text-btn reply-chip" type="button" data-action="reply-chip" data-value="${esc(c)}">${esc(c)}</button>`).join('')}</div></div><div class="agent-next" id="d-agent"></div></div></div>
  <details class="d-prompt" id="d-prompt"><summary>Prompt</summary><select id="d-template" aria-label="Template"></select><textarea id="d-prompt-text" rows="6" maxlength="20000" aria-label="Prompt for Start" spellcheck="false"></textarea><p>Start adds the code folder line and, with Agent reports on, the report instructions.</p><div class="d-prompt-row"><button class="text-btn" type="button" data-action="prompt-reset">Reset</button><input id="d-template-name" maxlength="60" aria-label="Template name" placeholder="Template name"><button class="text-btn" type="button" data-action="template-save">Save as template</button><button class="text-btn" type="button" data-action="template-delete">Delete template</button></div></details>
</div>
<section id="d-subs-wrap" class="d-subs"><div id="d-subs"></div><label class="sub-add">${PLUS_ICON}<input id="d-sub-add" class="tag-add" placeholder="Add sub-issue" maxlength="300" autocomplete="off" aria-label="Add a sub-issue" /></label></section>
<div class="props">
  <div class="prop"><span class="prop-name">Status</span><span class="prop-value chips" id="d-status" role="radiogroup" aria-label="Status"></span></div>
  <div class="prop"><span class="prop-name">Priority</span><span class="prop-value chips" id="d-priority" role="radiogroup" aria-label="Priority"></span></div>
  <div class="prop prop-top" id="d-due-row"><span class="prop-name">Due</span><div class="prop-value due-edit">
    <input id="d-due" class="tag-add folder-input" type="date" aria-label="Due date" min="1000-01-01" max="9999-12-31" />
    <button id="d-due-clear" class="text-btn" type="button" data-action="due-clear" aria-label="Clear due date" title="Clear due date" hidden>Clear</button>
    <span class="due-picks" role="group" aria-label="Set the due date to">${DUE_PICKS.map(([word, label]) => `<button class="text-btn due-pick" type="button" data-action="due-pick" data-value="${word}">${label}</button>`).join('')}</span>
    <p id="d-due-error" class="error" role="alert" hidden></p>
  </div></div>
  <div class="prop prop-top" id="d-effort-row"><span class="prop-name">Time</span><div class="prop-value due-edit effort-edit">
    <input id="d-estimate" class="tag-add folder-input" autocomplete="off" aria-label="Estimate" placeholder="Estimate, e.g. 2h" maxlength="12" />
    <span id="d-spent" class="effort-spent"></span>
    <p id="d-estimate-error" class="error" role="alert" hidden></p>
  </div></div>
  <details class="d-more" id="d-more"><summary>Repeat and waiting</summary>
  <div class="prop prop-top" id="d-repeat-row"><span class="prop-name">Repeat</span><div class="prop-value due-edit">
    <span class="chips" id="d-repeat" role="radiogroup" aria-label="Repeat"></span>
    <input id="d-repeat-custom" class="tag-add" aria-label="Repeat every: a count and d, w, m or y" placeholder="Or every 2w, 3m…" maxlength="4" />
    <p id="d-repeat-note" class="repeat-note" aria-live="polite" hidden></p>
    <p id="d-repeat-error" class="error" role="alert" hidden></p>
  </div></div>
  <div class="prop prop-top" id="d-wait-row"><span class="prop-name">Waiting on</span><div class="prop-value wait-edit" role="group" aria-label="Waiting on">
    <input id="d-wait-for" class="tag-add folder-input" autocomplete="off" aria-label="Waiting for: who or what" placeholder="Who or what" maxlength="${WAIT_FOR_MAX}" />
    <label class="wait-field"><span class="wait-name" aria-hidden="true">Until</span><input id="d-wait-until" class="tag-add folder-input" type="datetime-local" aria-label="Waiting until" /></label>
    <div class="wait-field parent-edit"><span class="wait-name" aria-hidden="true">After</span><span id="d-wait-by" class="parent-value"></span><input id="d-wait-find" class="tag-add parent-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-label="After another to-do" placeholder="Another to-do…" maxlength="60" /><span id="d-wait-menu" class="project-menu"></span></div>
    <p id="d-wait-note" class="wait-note" aria-live="polite" hidden></p>
    <p id="d-wait-error" class="error" role="alert" hidden></p>
    <button id="d-wait-clear" class="text-btn wait-clear" type="button" data-action="wait-clear" hidden>Clear wait</button>
  </div></div>
  </details>
  <div class="prop prop-top" id="d-blocks-row" hidden><span class="prop-name">Blocks</span><div class="prop-value blocks-list" id="d-blocks"></div></div>
  <div class="prop"><span class="prop-name">Project</span><span class="prop-value project-edit"><span id="d-project-dot"></span><input id="d-project" class="tag-add project-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-label="Project" placeholder="Add to a project" maxlength="60" /><span id="d-project-menu" class="project-menu"></span></span></div>
  <div class="prop" id="d-parent-row"><span class="prop-name">Parent</span><span class="prop-value parent-edit"><span id="d-parent" class="parent-value"></span><input id="d-parent-find" class="tag-add parent-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-label="Make sub-issue of" placeholder="Make sub-issue of…" maxlength="60" /><span id="d-parent-menu" class="project-menu"></span></span></div>
  <div class="prop prop-top"><span class="prop-name">Labels</span><span class="prop-value labels-edit"><span id="d-labels" class="labels"></span><input id="d-tag-add" class="tag-add" aria-label="Add a label" placeholder="Add label" maxlength="40" /></span></div>
  <div id="d-palette"></div>
  <div class="prop prop-top"><span class="prop-name">Links</span><span class="prop-value links-edit"><span id="d-links" class="links"></span><input id="d-link-add" class="tag-add link-add" aria-label="Add a link" placeholder="Paste a link or owner/repo#123" /><p id="d-link-error" class="error" role="alert" hidden></p></span></div>
  <div class="prop"><span class="prop-name">Code folder</span><span class="prop-value folder-edit"><input id="d-code-folder" class="tag-add folder-input" autocomplete="off" spellcheck="false" aria-label="Code folder" placeholder="${esc(codeFolderPlaceholder(null))}" maxlength="400" /><p id="d-code-folder-error" class="error" role="alert" hidden></p></span></div>
  <div class="prop" id="d-file-row" hidden><span class="prop-name">File</span><span class="prop-value file-edit" id="d-file"></span></div>
  <div id="d-dates"></div>
</div>
<section class="d-notes"><h2 class="d-section">Notes</h2><div id="d-notes" class="md-field" data-field="notes"></div></section>
<details class="d-activity" id="d-activity"><summary>Activity</summary><ol class="activity-list" id="d-activity-list"></ol></details>
<div class="d-foot"><button class="text-btn" type="button" data-action="duplicate" data-id="${esc(todo.id)}"${duplicating ? ' disabled aria-disabled="true"' : ''}>${MARK.duplicate}${duplicating ? 'Duplicating…' : 'Duplicate'}</button><button class="text-btn danger" type="button" data-action="delete" data-id="${esc(todo.id)}">${MARK.trash}Delete to-do</button></div>`
}

/** The Activity fold's lines, newest first: what changed, who when known, and when. Null while the log is being read; `failed`: it could not be. */
export function activityHtml(entries: readonly Entry[] | null, now: number, failed = false): string {
  if (failed) return '<li class="activity-empty" role="status">Could not read the activity. <button class="text-btn" type="button" data-action="activity-retry">Retry</button></li>'
  if (!entries) return '<li class="activity-empty">Loading…</li>'
  if (!entries.length) return '<li class="activity-empty">Nothing recorded yet: changes from now on show here.</li>'
  return [...entries]
    .reverse()
    .map((e) => {
      const when = new Date(e.at)
      return `<li><span class="activity-what">${esc(e.what)}${e.by ? ` <span class="activity-by">by ${esc(e.by)}</span>` : ''}</span><time class="activity-at" datetime="${when.toISOString()}" title="${esc(when.toLocaleString())}">${ago(e.at, now)}</time></li>`
    })
    .join('')
}

/** The agent time and estimated tokens of finished runs next to the estimate: `Agent time 1h 20m · ~48k tokens`, and when past the estimate, `over the 1h estimate`. Empty with neither. */
export function spentText(spentMs: number, estimateMinutes: number | null, tokens = 0): string {
  const parts: string[] = []
  if (spentMs > 0) {
    const minutes = Math.round(spentMs / 60_000)
    const time = minutes < 1 ? 'under 1m' : minutesText(minutes)
    parts.push(`Agent time ${time}${estimateMinutes && minutes > estimateMinutes ? `, over the ${minutesText(estimateMinutes)} estimate` : ''}`)
  }
  const tok = tokensText(tokens)
  if (tok) parts.push(tok)
  return parts.join(' · ')
}

/** Rich HTML version of `spentText` with warning styling on overruns and provenance when no session is currently linked. */
export function spentHtml(spentMs: number, estimateMinutes: number | null, hasSession = true, tokens = 0): string {
  const tok = tokensText(tokens)
  if (!(spentMs > 0)) return tok ? `<span class="effort-tokens">${esc(tok)}</span>` : ''
  const minutes = Math.round(spentMs / 60_000)
  const time = minutes < 1 ? 'under 1m' : minutesText(minutes)
  const prefix = hasSession ? 'Agent time' : 'Previous agent time'
  const over = Boolean(estimateMinutes && minutes > estimateMinutes)
  const text = `${prefix} ${time}${over ? `, over the ${minutesText(estimateMinutes!)} estimate` : ''}`
  const timePart = over ? `<span class="effort-over">${WARN_ICON}${esc(text)}</span>` : esc(text)
  return tok ? `${timePart}<span class="effort-tokens"> · ${esc(tok)}</span>` : timePart
}

export function detailsStatusHtml(todo: Todo): string {
  return STATUSES.map((s) => {
    const on = todo.status === s
    return `<button class="chip${on ? '' : ' is-off'}" type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-color="${STATUS_COLOR[s]}" data-action="set-status" data-value="${s}">${STATUS_NAME[s]}</button>`
  }).join('')
}

export function detailsPriorityHtml(todo: Todo): string {
  return (['high', 'med', 'low', 'none'] as const)
    .map((p) => {
      const on = (todo.priority ?? 'none') === p
      const color = p === 'none' ? 'gray' : PRIORITY_COLOR[p]
      return `<button class="chip${on ? '' : ' is-off'}" type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-color="${color}" data-action="set-priority" data-value="${p}">${p === 'none' ? 'None' : PRIORITY_NAME[p]}</button>`
    })
    .join('')
}

export function detailsRepeatHtml(todo: Todo): string {
  const rules = ['none', 'daily', 'weekly', 'monthly', 'yearly']
  // A counted rule, such as 2w, gets a chip of its own while it is set.
  if (todo.repeat && !rules.includes(todo.repeat)) rules.push(todo.repeat)
  return rules
    .map((rule) => {
      const on = (todo.repeat ?? 'none') === rule
      return `<button class="chip${on ? '' : ' is-off'}" type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-color="${rule === 'none' ? 'gray' : 'blue'}" data-action="set-repeat" data-value="${esc(rule)}">${rule === 'none' ? 'None' : esc(repeatText(rule))}</button>`
    })
    .join('')
}

/** Under Repeat: picking a rule changes nothing else until the to-do is done, so this says what happens then. */
export function repeatNote(todo: Pick<Todo, 'repeat' | 'due'>, now: number): string {
  return todo.repeat ? `If done today, a new copy is due ${dueText(nextDue(todo.due, todo.repeat, now), now)}.` : ''
}

/** Under Waiting on: where the to-do is listed now and what ends the wait. A typed name stays until cleared; the rest lets go by itself. */
export function waitNote(todo: Pick<Todo, 'wait'>): string {
  const wait = todo.wait
  if (!wait) return ''
  const end = wait.for ? 'you clear it' : wait.by && wait.until ? 'that to-do is done and the time has passed' : wait.by ? 'that to-do is done' : 'that time'
  return `Listed under On hold until ${end}.`
}

/** `promote`: each checklist item gets a button that turns it into a sub-issue. */
export function markdownViewHtml(field: TextField, markdown: string, promote = false): string {
  const prompt = field === 'description' ? 'Add a description…' : 'Add notes…'
  if (!markdown.trim()) {
    return `<button class="md-empty" type="button" data-action="edit-field" data-field="${field}">${prompt}</button>`
  }
  const html = renderMarkdown(markdown, field)
  const body = promote
    ? html.replace(
        /(<li class="md-task[^>]*>[\s\S]*?data-index="(\d+)"[\s\S]*?)<\/li>/g,
        (_, item: string, index: string) => {
          const plain = (/<\/button><span>([\s\S]*)<\/span>$/.exec(item)?.[1] ?? '').replace(/<[^>]+>/g, '').trim()
          const label = plain ? `Turn into sub-issue: ${plain}` : 'Turn into sub-issue'
          return `${item}<button class="promote" type="button" data-action="promote-item" data-field="${field}" data-index="${index}" aria-label="${label}" title="Turn into sub-issue">${SUB_ICON}</button></li>`
        }
      )
    : html
  // Clicking non-link, non-checklist text opens the editor directly (matching Notes); double-click and the pencil button work too.
  const name = field === 'description' ? 'description' : 'notes'
  return (
    `<div class="md" data-click-edit="edit-field" data-dblclick="edit-field" data-field="${field}" title="Click to edit">${body}</div>` +
    `<button class="md-edit" type="button" data-action="edit-field" data-field="${field}" aria-label="Edit ${name}" title="Edit">${PENCIL_ICON}</button>`
  )
}

const SUB_ICON = MARK.subIssue

/** The Sub-issues section of a parent's details: a count, each child with its status icon, and a quiet note once all are done; empty without sub-issues. */
export function subIssuesHtml(todo: Todo, children: readonly Todo[]): string {
  if (children.length === 0) return ''
  const done = children.filter(isDone).length
  const n = `<span class="n">${done}/${children.length}</span>`
  const allDone = done === children.length && !isDone(todo) ? '<span class="subs-done">All sub-issues done</span>' : ''
  const rows = children
    .map(
      (c) =>
        `<div class="sub-row${isDone(c) ? ' is-done' : ''}">${statusIcon(c)}<button class="sub-title" type="button" data-action="open" data-id="${esc(c.id)}" title="Open ${esc(c.title)}"><span class="title-text">${esc(c.title)}</span></button>${refHtml(c, 'row-ref')}</div>`
    )
    .join('')
  return `<h2 class="d-section subs-head">Sub-issues${n}${allDone}</h2><div class="sub-list">${rows}</div>`
}

/** The Parent property: the parent's address and title, which open it, and × to detach. */
export const parentLinkHtml = (parent: Todo, x = { action: 'parent-detach', verb: 'Detach from', title: 'Detach' }): string =>
  `<button class="parent-link" type="button" data-action="open" data-id="${esc(parent.id)}" title="Open ${esc(parent.title)}">${parent.ref ? `<span class="parent-ref">${esc(parent.ref)}</span>` : ''}<span class="parent-title">${esc(parent.title)}</span></button><button class="label-x" type="button" data-action="${x.action}" aria-label="${x.verb} ${esc(parent.ref || parent.title)}" title="${x.title}">${X_ICON}</button>`

/** Open to-dos `todo` can become a sub-issue of, narrowed by `typed` (title or address). */
export function parentItems(todos: readonly Todo[], todo: Todo, typed: string): MenuItem[] {
  const q = typed.trim().toLowerCase()
  return todos
    .filter((t) => !isDone(t) && canNest(todos, todo.id, t.id) && (!q || t.title.toLowerCase().includes(q) || t.ref.toLowerCase().includes(q)))
    .slice(0, 50)
    .map((t) => ({ value: t.id, label: t.title, ...(t.ref ? { hint: t.ref } : {}) }))
}

export function detailsLinksHtml(todo: Todo): string {
  return todo.links
    .map(
      (href) =>
        `<span class="link-item">${linkChip(href, 'full')}<button class="label-x" type="button" data-action="link-remove" data-href="${esc(href)}" aria-label="${esc(`Remove link ${describeLink(href).label}`)}">${X_ICON}</button></span>`
    )
    .join('')
}

export function detailsLabelsHtml(todo: Todo, colors: Colors, paletteFor: string | null): string {
  return todo.tags
    .map((tag) => {
      const t = esc(tag)
      return `<span class="label${hasCaps(tag) ? ' has-caps' : ''}${paletteFor === tag ? ' is-picking' : ''}" data-color="${esc(tagColor(tag, colors))}"><button class="label-name" type="button" data-action="tag-palette" data-tag="${t}" aria-expanded="${paletteFor === tag}" aria-label="${t}, change colour" title="Change colour">${t}</button><button class="label-x" type="button" data-action="tag-remove" data-tag="${t}" aria-label="Remove label ${t}">${X_ICON}</button></span>`
    })
    .join('')
}

/** Swatches for a label, or for a project with `action` = `project-color`. */
export function paletteHtml(tag: string, current: TagColor, action = 'tag-color'): string {
  const swatches = TAG_COLORS.map(
    (c) =>
      `<button class="swatch${c === current ? ' is-on' : ''}" type="button" data-color="${c}" data-action="${action}" data-tag="${esc(tag)}" data-value="${c}" aria-label="${c}" title="${c}" aria-pressed="${c === current}"></button>`
  ).join('')
  // Only a label's colour can be cleared; a project always has one.
  const clear = action === 'tag-color' ? `<button class="text-btn palette-clear" type="button" data-action="${action}" data-tag="${esc(tag)}" data-value="">Clear colour</button>` : ''
  return `<div class="palette" role="group" aria-label="Colour for ${esc(tag)}">${swatches}${clear}</div>`
}

const BACK_ICON = MARK.chevronLeft
const CLOSE_ICON = MARK.close
const NEXT_ICON = MARK.chevronRight
const DOTS_ICON = '<svg class="dots" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="0.9"/><circle cx="8" cy="8" r="0.9"/><circle cx="12.5" cy="8" r="0.9"/></svg>'
const PLUS_ICON = MARK.plus
export const PENCIL_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 3.4a1.4 1.4 0 0 1 2 2L6 12l-2.5.5L4 10z"/></svg>'
export const TRASH_ICON = MARK.trash

/** A page's way out: back to the list, or to the page it came from (Settings, Projects); the board's drawer also closes. */
export function pageNavHtml(mode: 'panel' | 'board', from: 'Settings' | 'Projects' | null): string {
  const back = from
    ? `<button class="back" type="button" data-action="page-back" title="Back to ${from} (Esc)">${BACK_ICON}${from}</button>`
    : mode === 'panel'
      ? `<button class="back" type="button" data-action="close" title="Back to the list (Esc)">${BACK_ICON}To-dos</button>`
      : ''
  const close = mode === 'board' ? `<button class="icon-btn close" type="button" data-action="close" aria-label="Close" title="Close (Esc)">${CLOSE_ICON}</button>` : ''
  return `<div class="d-nav">${back}${close}</div>`
}

/** Where sub-issues show in the list: their own status group, or under their parent. */
export type SubsMode = 'status' | 'parent'
/** `notify`: desktop notifications, on unless false; `reports`: agent reports, on unless false; `tick`: on unless false; `resume`, `gate`, `review`: off unless true. */
/** A typed folder that was refused, and why. */
export type FolderError = { typed: string; why: string }

/** Result of the Settings test notification button. */
export type NotifyTestState = 'idle' | 'sending' | 'sent' | 'blocked' | 'error'

export type SettingsView = { folderError?: FolderError; folderSaved?: boolean; notes: boolean; notify?: boolean; notifyTest?: NotifyTestState; reports?: boolean; resume?: boolean; tick?: boolean; gate?: boolean; review?: boolean; data?: DataState; cli?: boolean; cliCommand?: string | null; projects: number; subs?: SubsMode; appearance?: 'light' | 'auto'; folder?: string | null; agents?: readonly Agent[]; agentsOpen?: boolean; agentFilter?: string }

/** A switch that depends on others: `needs` says which is off, and it cannot be turned then. */
const dependentRow = (id: string, name: string, hint: string, on: boolean, needs: string | null): string =>
  `  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-${id}">${name}</span><span class="setting-hint" id="s-${id}-hint">${needs ? `Needs ${needs} on. ` : ''}${hint}</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${on}" aria-labelledby="s-${id}" aria-describedby="s-${id}-hint" data-action="set-${id}"${needs ? ' aria-disabled="true"' : ''}><span class="switch-knob"></span></button>
  </div>`

/** Export's and Restore's state on the Settings page. */
export type DataState = {
  exporting?: boolean
  exported?: { path: string; counts: { todos: number; notes: number; projects: number } }
  exportError?: string
  open?: boolean
  path?: string
  restoring?: boolean
  report?: { added: Record<string, number>; already: Record<string, number>; notes: readonly string[] }
  error?: string
}

/** `1 to-do, 2 notes`: what a restore counted, without the kinds it found none of. */
const counted = (counts: Record<string, number>): string =>
  [['todos', 'to-do'], ['notes', 'note'], ['projects', 'project'], ['views', 'view'], ['templates', 'template'], ['colors', 'label colour']]
    .flatMap(([key, one]) => (counts[key] ? [plural(counts[key], one)] : []))
    .join(', ')

function dataRows(d: DataState): string {
  const alert = (text: string | undefined, id = ''): string => (text ? `<p${id ? ` id="${id}"` : ''} class="setting-hint setting-note is-error" role="alert">${esc(text)}</p>` : '')
  const x = d.exported
  const exported = d.exporting
    ? '<p class="setting-hint setting-note" role="status">Saving…</p>'
    : x
      ? `<p class="setting-hint setting-note" role="status">Saved ${plural(x.counts.todos, 'to-do')}, ${plural(x.counts.notes, 'note')}, ${plural(x.counts.projects, 'project')} to <code class="setting-command">${esc(x.path)}</code></p>`
      : ''
  const r = d.report
  const report = r
    ? `<div class="setting-note setting-hint" role="status"><p>${counted(r.added) ? `Added: ${counted(r.added)}.` : 'Nothing to add.'}${counted(r.already) ? ` Already there: ${counted(r.already)}.` : ''}</p>${r.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>`
    : ''
  return `  <button class="setting setting-link" type="button" data-action="data-export"${d.exporting ? ' aria-disabled="true"' : ''}>
    <span class="setting-text"><span class="setting-name">Export</span><span class="setting-hint">To-dos, notes and projects, in one file. Not estimates, agent time or Activity.</span></span>
    <span class="setting-value">${d.exporting ? 'Saving…' : 'Save file'}</span>
  </button>${exported}${alert(d.exportError)}
  <button class="setting setting-link" type="button" data-action="restore-fold" aria-expanded="${d.open === true}">
    <span class="setting-text"><span class="setting-name">Restore</span><span class="setting-hint">Adds what you are missing, deleted things too. Never changes or removes anything.</span></span>
    <span class="setting-value">${NEXT_ICON}</span>
  </button>${d.open ? `
  <div class="setting-restore">
    <input id="s-restore" class="setting-input" value="${esc(d.path ?? '')}" placeholder="Full path of the export file" autocomplete="off" spellcheck="false" aria-label="Export file to restore"${d.error ? ' aria-invalid="true" aria-describedby="s-restore-error"' : ''} />
    <button class="text-btn" type="button" data-action="data-restore"${d.restoring ? ' aria-disabled="true"' : ''}>${d.restoring ? 'Restoring…' : 'Restore'}</button>
  </div>${alert(d.error, 's-restore-error')}${report}` : ''}`
}

/** One row per setting: its name, a one-line hint and its control. */
export function settingsHtml(s: SettingsView, nav: string): string {
  const subs = s.subs ?? 'status'
  const subModes = (['status', 'parent'] as const)
    .map(
      (m) =>
        `<button class="segment" type="button" role="radio" aria-checked="${subs === m}" tabindex="${subs === m ? 0 : -1}" data-action="set-subs" data-value="${m}">${m === 'status' ? 'In their status' : 'Under their parent'}</button>`
    )
    .join('')
  // The same state as the theme item in the header's More menu.
  const appearance = s.appearance ?? 'auto'
  const themes = (['auto', 'light'] as const)
    .map(
      (m) =>
        `<button class="segment" type="button" role="radio" aria-checked="${appearance === m}" tabindex="${appearance === m ? 0 : -1}" data-action="set-theme" data-value="${m}">${m === 'auto' ? 'Match Orca' : 'Light'}</button>`
    )
    .join('')
  const agents = s.agents ?? AGENTS
  const open = s.agentsOpen === true
  const agentFilter = s.agentFilter ?? ''
  const q = agentFilter.trim().toLowerCase()
  const matchesAgent = (a: Agent): boolean => !q || AGENT_NAMES[a].toLowerCase().includes(q) || a.toLowerCase().includes(q)
  const chipOf = (a: Agent): string => {
    const on = agents.includes(a)
    return `<button class="pick-chip" type="button" data-action="toggle-agent" data-value="${a}" aria-pressed="${on}"${on && agents.length === 1 ? ' aria-disabled="true"' : ''}>${on ? CHECK_ICON : ''}${esc(AGENT_NAMES[a])}</button>`
  }
  const commonSet = new Set<Agent>(AGENTS)
  const commonList = ALL_AGENTS.filter((a) => (commonSet.has(a) || agents.includes(a)) && matchesAgent(a))
  const commonPicks = commonList.map(chipOf).join('')
  const otherAgents = ALL_AGENTS.filter((a) => !commonSet.has(a) && !agents.includes(a) && matchesAgent(a))
  const otherPicks = otherAgents.map(chipOf).join('')
  const noAgentMatch = q.length > 0 && commonList.length === 0 && otherAgents.length === 0
  const notifyTest = s.notifyTest ?? 'idle'
  const notifyStatus =
    notifyTest === 'sent'
      ? 'Sent.'
      : notifyTest === 'blocked'
        ? 'Not delivered — check your OS notification settings.'
        : notifyTest === 'error'
          ? 'Could not send a test notification.'
          : ''
  return `${nav}
<h1 class="page-title" tabindex="-1">Settings</h1>
<div class="settings">
  <h2 class="settings-head">General</h2>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-notes">Scratchpad pane</span><span class="setting-hint">Quick markdown scratchpad and .md files under the to-dos.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.notes}" aria-labelledby="s-notes" data-action="set-notes"><span class="switch-knob"></span></button>
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-notify">Notifications</span><span class="setting-hint">When an agent needs you or ticks a to-do done.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.notify !== false}" aria-labelledby="s-notify" data-action="set-notify"><span class="switch-knob"></span></button>${s.notify !== false ? `
    <div class="setting-sub"><button class="text-btn" type="button" data-action="test-notify"${notifyTest === 'sending' ? ' aria-disabled="true"' : ''}>${notifyTest === 'sending' ? 'Sending…' : 'Send test'}</button><span class="setting-status${notifyTest === 'blocked' || notifyTest === 'error' ? ' is-warn' : ''}" role="status">${esc(notifyStatus)}</span></div>` : ''}
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-folder-name">Default folder</span><span class="setting-hint" id="s-folder-hint">Repos with this folder are offered to connect. Saves automatically.</span></span>
    <span class="setting-control"><input id="s-folder" class="setting-input" value="${esc(s.folderError?.typed ?? s.folder ?? '')}" placeholder="agent/todos" maxlength="200" autocomplete="off" spellcheck="false" aria-labelledby="s-folder-name" aria-describedby="${s.folderError ? 's-folder-error s-folder-hint' : 's-folder-hint'}"${s.folderError ? ' aria-invalid="true"' : ''} /><span class="setting-status" id="s-folder-status" role="status">${s.folderSaved ? 'Saved.' : ''}</span></span>
  </div>${s.folderError ? `
  <p id="s-folder-error" class="error" role="alert">${esc(s.folderError.why)}</p>` : ''}
  <button class="setting setting-link" type="button" data-action="open-projects">
    <span class="setting-text"><span class="setting-name">Projects</span><span class="setting-hint">Names, colours, repos and folders.</span></span>
    <span class="setting-value">${s.projects}${NEXT_ICON}</span>
  </button>
  <button class="setting setting-link" type="button" data-action="guide">
    <span class="setting-text"><span class="setting-name">Guide</span><span class="setting-hint">How it works, and instructions for your agent.</span></span>
    <span class="setting-value">${NEXT_ICON}</span>
  </button>

  <h2 class="settings-head">Agents</h2>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-reports">Agent reports</span><span class="setting-hint">Agents you start say when they are done or stuck.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.reports !== false}" aria-labelledby="s-reports" data-action="set-reports"><span class="switch-knob"></span></button>
  </div>
${dependentRow('tick', 'Agents check off items', 'Agents tick checklist items as they finish them.', s.tick !== false, s.reports === false ? 'Agent reports' : null)}
${dependentRow('gate', 'Hold unfinished checklists', 'A done report with unchecked items goes to In review.', s.gate === true, s.reports === false ? 'Agent reports' : s.tick === false ? 'Agents check off items' : null)}
${dependentRow('review', 'Review by another agent', 'Starts a second agent without you to review finished work. Uses its tokens.', s.review === true, s.reports === false ? 'Agent reports' : null)}
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-resume">Resume after a usage limit</span><span class="setting-hint">The queue starts again by itself when the limit resets.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.resume === true}" aria-labelledby="s-resume" data-action="set-resume"><span class="switch-knob"></span></button>
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-cli">Agent CLI</span><span class="setting-hint">Lets agents list and add to-dos themselves. Not needed for Start or reports.</span>${s.cli && s.cliCommand ? `<code class="setting-command">${esc(s.cliCommand)} list</code>` : ''}</span>
    <button class="switch" type="button" role="switch" aria-checked="${s.cli === true}" aria-labelledby="s-cli" data-action="set-cli"><span class="switch-knob"></span></button>
  </div>
  <button class="setting setting-link" type="button" data-action="agents-fold" aria-expanded="${open}">
    <span class="setting-text"><span class="setting-name">Agents to show</span><span class="setting-hint">In the Start, Reviewer and Retry menus.</span></span>
    <span class="setting-value">${agents.length}${NEXT_ICON}</span>
  </button>${open ? `
  <div class="agent-picks" role="group" aria-label="Agents to show"><p class="setting-hint">Tick the ones you have installed. Orca can start all of these.</p><input id="s-agent-filter" class="setting-input agent-filter" type="search" value="${esc(agentFilter)}" placeholder="Filter ${ALL_AGENTS.length} agents…" aria-label="Filter agents" autocomplete="off" />${noAgentMatch ? `<p class="agent-filter-empty" role="status">No agents match “${esc(agentFilter.trim())}”.</p>` : `${commonPicks ? `<div class="agent-picks-common">${commonPicks}</div>` : ''}${otherAgents.length ? `<details class="agents-more" data-keep-open${q ? ' open' : ''}><summary>More agents (${otherAgents.length})</summary><div class="agent-picks-more">${otherPicks}</div></details>` : ''}`}</div>` : ''}
  <h2 class="settings-head">Look</h2>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-theme">Theme</span><span class="setting-hint">Follow Orca, or always light.</span></span>
    <span class="segmented" role="radiogroup" aria-labelledby="s-theme" data-value="${appearance}">${themes}</span>
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-subs">Sub-issues</span><span class="setting-hint">Where sub-issues show in the list.</span></span>
    <span class="segmented is-wide" role="radiogroup" aria-labelledby="s-subs" data-value="${subs}">${subModes}</span>
  </div>
  <h2 class="settings-head">Data</h2>
${dataRows(s.data ?? {})}
</div>
${brandFooterHtml()}`
}

export const projectsPageHtml = (nav: string): string =>
  `${nav}\n<div class="page-head"><h1 class="page-title" tabindex="-1">Projects</h1><button class="text-btn page-action" type="button" data-action="connect">${MARK.folderPlus}Connect folder</button></div>\n<div id="p-rows" class="proj-list"></div>\n<div id="p-add" class="proj-new"></div>\n<p class="page-hint">Code folder: where a project’s code is on this computer. Agents you start on its to-dos work there.</p>`

/** The menu name of a project's row. */
export const projectMenu = (name: string): string => `proj:${name}`

/** A project's ⋯ menu. */
export const projectActions = (p: Project): MenuItem[] => [
  { value: 'rename', label: 'Rename', mark: PENCIL_ICON },
  { value: 'prefix', label: 'Prefix…', mark: MARK.prefix },
  { value: 'color', label: 'Colour', mark: `<span class="menu-dot" data-color="${esc(p.color)}"></span>` },
  { value: 'repo', label: 'Repository', mark: linkIcon('repo'), hint: p.repo ? repoLabel(p.repo) : 'None' },
  { value: 'folder', label: 'Folder', mark: FOLDER_ICON, hint: p.folder ?? 'In Dandori' },
  ...(isConnected(p) ? [{ value: 'disconnect', label: 'Disconnect folder', mark: UNLINK_ICON }] : []),
  { value: 'delete', label: 'Delete', mark: TRASH_ICON, danger: true, divider: true }
]

const FOLDER_ICON = icon16('<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.5H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>')
const UNLINK_ICON = icon16('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-1.4-4.4M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 1.4 4.4M3 3l10 10"/>')

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** What a suggested folder holds: `12 to-dos`, `1 list · 12 to-dos`, `8 files · 3 need converting`, `19 files` when only some were read, or `Empty — new folder`. */
export function folderHint(s: FolderSuggestion): string {
  if (s.files === 0) return 'Empty — new folder'
  if (s.sampled !== undefined) return s.convert > 0 ? `${plural(s.files, 'file')} · some need converting` : plural(s.files, 'file')
  const converting = s.convert > 0 ? `${s.convert} need${s.convert === 1 ? 's' : ''} converting` : ''
  if (s.lists) return [plural(s.lists, 'list'), plural(s.todos, 'to-do'), converting].filter(Boolean).join(' · ')
  if (converting) return `${plural(s.files, 'file')} · ${converting}`
  return plural(s.todos, 'to-do')
}

/** The `projects.folders` suggestions; malformed entries are dropped, missing counts are 0. */
export function parseSuggestions(value: unknown): FolderSuggestion[] {
  if (!Array.isArray(value)) return []
  const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  return value.flatMap((v: unknown): FolderSuggestion[] => {
    const s: Record<string, unknown> = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}
    if (typeof s.path !== 'string') return []
    const [files, todos, own, convert] = [s.files, s.todos, s.own, s.convert].map((n) => (isNum(n) ? n : 0))
    return [{ path: s.path, files, todos, own, convert, ...(isNum(s.lists) ? { lists: s.lists } : {}), ...(isNum(s.sampled) ? { sampled: s.sampled } : {}) }]
  })
}

/** A repo whose declared (or default) folder can be connected in one click. */
export type Offer = { repo: string; folder: string; project: string; source: 'config' | 'default' }

/** One quiet line over the list: `2 repos keep to-dos in agent/todos · Connect · ×`; nothing without offers. */
export function offersBarHtml(offers: readonly Offer[], busy = false): string {
  if (offers.length === 0) return ''
  const folders = new Set(offers.map((o) => o.folder))
  const where = folders.size === 1 ? `to-dos in ${offers[0].folder}` : 'to-do folders'
  const text = offers.length === 1 ? `${repoLabel(offers[0].repo)} keeps ${where}` : `${offers.length} repos keep ${where}`
  const title = offers.map((o) => `${repoLabel(o.repo)}/${o.folder} → ${o.project}`).join('\n')
  return `<div class="offers" role="status"><span class="offers-text" title="${esc(title)}">${esc(text)}</span><span class="offers-actions"><button class="link-btn offers-connect" type="button" data-action="offers-connect"${busy ? ' disabled' : ''}>${busy ? 'Connecting…' : 'Connect'}</button><button class="offers-dismiss" type="button" data-action="offers-dismiss" title="Don't offer ${offers.length === 1 ? 'it' : 'these'} again"${busy ? ' disabled' : ''}>Dismiss</button></span></div>`
}

/** A connected folder's problem, with the project it belongs to. */
export type ProblemEntry = FolderStatus['problems'][number] & { project: string }

const problemWhere = (p: { file: string; line?: number }): string => (p.line ? `${p.file}:${p.line}` : p.file)
const isWarning = (p: { level?: 'error' | 'warning' }): boolean => p.level === 'warning'
const CODE_SPAN = /`([^`\n]+)`/
/** A problem message, escaped, each `…` span as inline code; an unpaired backtick stays as text. */
const messageHtml = (text: string): string =>
  text
    .split(CODE_SPAN)
    .map((part, i) => (i % 2 ? `<code class="msg-code">${esc(part)}</code>` : esc(part)))
    .join('')
/** The same message for a tooltip: plain text, without the backticks. */
const messageText = (text: string): string => text.split(CODE_SPAN).join('')

/** What problems say in a few words: `2 lines not read · 1 file not read · 1 warning`; an error without a line counts its file. */
function problemCounts(problems: readonly { file: string; level?: 'error' | 'warning'; line?: number }[]): string[] {
  const errors = problems.filter((p) => !isWarning(p))
  const lines = errors.filter((p) => p.line).length
  const files = new Set(errors.filter((p) => !p.line).map((p) => p.file)).size
  const warnings = problems.length - errors.length
  return [lines ? `${plural(lines, 'line')} not read` : '', files ? `${plural(files, 'file')} not read` : '', warnings ? plural(warnings, 'warning') : ''].filter(Boolean)
}

/** One quiet line under the offers bar: `todo-list.md: 2 lines not read · 1 warning · Show`; Show lists `file:line — message` with Open. Nothing without problems. */
export function problemsBarHtml(problems: readonly ProblemEntry[], open = false): string {
  if (problems.length === 0) return ''
  const files = new Set(problems.map((p) => `${p.project.toLowerCase()}\n${p.file}`))
  const text = `${files.size === 1 ? `${problems[0].file}: ` : ''}${problemCounts(problems).join(' · ')}`
  const rows = problems.map((p) => `${problemWhere(p)} — ${messageText(p.error)}`)
  const toggle = `<button class="link-btn problems-show" type="button" data-action="problems-show" aria-expanded="${open}">${open ? 'Hide' : 'Show'}</button>`
  const reload = open ? `<span class="offers-sep" aria-hidden="true">·</span><button class="link-btn problems-reload" type="button" data-action="refresh">Reload</button>` : ''
  const projects = open && problems.some((p) => !p.line && !isWarning(p)) ? `<span class="offers-sep" aria-hidden="true">·</span><button class="link-btn problems-projects" type="button" data-action="open-projects">Fix in Projects</button>` : ''
  const head = `<div class="problems-head">${WARN_ICON}<span class="problems-text" title="${esc(rows.join('\n'))}">${esc(text)}</span><span class="offers-sep" aria-hidden="true">·</span>${toggle}${reload}${projects}</div>`
  if (!open) return `<div class="problems" role="status">${head}</div>`
  const list = problems
    .map((p) => {
      const where = problemWhere(p)
      return `<li class="problem-row${isWarning(p) ? ' is-warning' : ''}"><span class="problem-where" title="${esc(`${p.project}: ${where}`)}">${esc(where)}</span><span class="problem-msg" title="${esc(messageText(p.error))}">— ${messageHtml(p.error)}</span><button class="link-btn problem-open" type="button" data-action="problem-open" data-tag="${esc(p.project)}" data-value="${esc(p.file)}">Open</button></li>`
    })
    .join('')
  return `<div class="problems is-open" role="status">${head}<ul class="problem-list">${list}</ul></div>`
}

/** A small line per problem naming the to-do's address: `Line 12 in todo-list.md: parent WEB-99 not found`. */
export function detailsProblemHtml(todo: Todo, problems: readonly FolderStatus['problems'][number][]): string {
  if (!todo.ref) return ''
  const ref = todo.ref.toUpperCase()
  return problems
    .filter((p) => p.ref?.toUpperCase() === ref)
    .map((p) => {
      const where = `${p.line ? `Line ${p.line} in ${p.file}` : `In ${p.file}`}: `
      return `<p class="d-problem${isWarning(p) ? ' is-warning' : ''}" title="${esc(where + messageText(p.error))}">${esc(where)}${messageHtml(p.error)}</p>`
    })
    .join('')
}

/** How the unsaved edit names each field, as the details rows do; text fields only say they changed. */
const EDIT_PART: Partial<Record<keyof FileTodo, (m: FileTodo) => string>> = {
  title: (m) => `title “${m.title}”`,
  status: (m) => `status ${STATUS_NAME[m.status]}`,
  priority: (m) => `priority ${PRIORITY_NAME[m.priority ?? 'none']}`,
  tags: (m) => (m.tags.length ? `labels ${m.tags.join(', ')}` : 'no labels'),
  links: () => 'links changed',
  parent: (m) => (m.parent ? `parent ${m.parent}` : 'no parent'),
  description: () => 'description changed',
  notes: () => 'notes changed',
  due: (m) => (m.due ? `due ${m.due}` : 'no due date'),
  repeat: (m) => (m.repeat ? `repeat ${m.repeat}` : 'no repeat'),
  wait: (m) => (m.wait ? 'waiting changed' : 'no longer waiting'),
  doneBy: (m) => (m.doneBy ? `done by ${m.doneBy}` : 'done by nobody')
}

/** The edit the write pass skipped because the file changed, and what it was (`fields`, from `mine`): Use mine writes it, Keep file drops it. */
export function conflictNoticeHtml(id: string, conflict: { file: string; mine: FileTodo; fields?: readonly (keyof FileTodo)[] } | null): string {
  if (!conflict) return ''
  const i = esc(id)
  const parts = [...new Set(conflict.fields ?? [])].flatMap((f) => {
    const part = EDIT_PART[f]
    return part ? [`<span class="conflict-part${f === 'title' ? ' is-title' : ''}">${esc(part(conflict.mine))}</span>`] : []
  })
  const edit = parts.length ? `<span class="conflict-edit"><span class="conflict-lead">Your edit:</span>${parts.join('<span class="offers-sep" aria-hidden="true">·</span>')}</span>` : ''
  return `<div class="d-conflict" role="alert"><span class="conflict-body"><span class="conflict-text" title="${esc(conflict.file)}">Changed in the file while you were editing; your edit was not saved.</span>${edit}</span><span class="conflict-actions"><button class="link-btn" type="button" data-action="conflict-mine" data-id="${i}">Use mine</button><button class="link-btn" type="button" data-action="conflict-file" data-id="${i}">Keep file</button></span></div>`
}

/** The Connect page's menus, and the picks that are not a project, repo or folder. */
export const CONNECT_PROJECT = 'connect-project'
export const CONNECT_REPO = 'connect-repo'
export const CONNECT_FOLDER = 'connect-folder'
export const CONNECT_AGENT = 'connect-agent'
export const NEW_PROJECT = '+new'
export const OTHER_FOLDER = '+other'
export const COPY_PROMPT = '+copy'

/** The project the page opens on: the one it was opened for, else the focused one. */
export function connectProjectFor(projects: readonly Project[], opened: string | null, scope: string): Project | null {
  const name = (opened ?? (scope.startsWith('project:') ? scope.slice('project:'.length) : '')).toLowerCase()
  return (name && projects.find((p) => p.name.toLowerCase() === name)) || null
}

/** The repo the page opens on: the opened-for or focused project's linked repo, else none. */
export const connectRepoFor = (p: Project | null): string | null => p?.repo ?? null

/** The project for the chosen repo: the one linked to it, else the opened-for one when it has no repo yet; null means a new project named after the repo. */
export function connectProjectPick(projects: readonly Project[], repo: string | null, opened: Project | null): Project | null {
  const linked = repo ? projects.find((p) => p.repo?.toLowerCase() === repo.toLowerCase()) : undefined
  return linked ?? (opened && !opened.repo ? opened : null)
}

/** The name a new project for the repo gets. */
export const connectNewName = (repo: string): string => repoLabel(repo)

/** The project's own folder in that repo, else the best suggestion that is Dandori's or mostly to-dos, else the default; null while scanning. */
export function connectFolderFor(p: Project | null, repo: string | null, suggestions: readonly FolderSuggestion[] | null): string | null {
  if (p?.folder && repo && p.repo?.toLowerCase() === repo.toLowerCase()) return p.folder
  if (suggestions === null) return null
  // A few tagged pages among docs would turn every page into a to-do: that folder is yours to pick.
  return suggestions.find((s) => s.todos > 0 && (s.own > 0 || s.todos * 2 >= (s.sampled ?? s.files)))?.path ?? TODO_DIR
}

export const connectProjectItems = (projects: readonly Project[]): MenuItem[] => [
  ...projects.map((p) => ({ value: p.name, label: p.name, mark: `<span class="menu-dot" data-color="${esc(p.color)}"></span>` })),
  { value: NEW_PROJECT, label: 'New project…', mark: PLUS_ICON, divider: true }
]

/** Let an agent set it up: the running agents, then Copy prompt. */
export const connectAgentItems = (running: readonly RunningAgent[]): MenuItem[] => [
  ...runningItems(running),
  { value: COPY_PROMPT, label: 'Copy prompt', mark: COPY, divider: true }
]

/** The repos open in Orca; one linked to another project names it. */
export function connectRepoItems(repos: readonly string[], p: Project | null, all: readonly Project[]): MenuItem[] {
  const names = [...new Map(repos.map((r) => [r.toLowerCase(), r])).values()]
  return names.map((name) => {
    const owner = all.find((o) => o.name !== p?.name && o.repo?.toLowerCase() === name.toLowerCase())
    return { value: name, label: repoLabel(name), ...(repoLabel(name) !== name ? { title: name } : {}), ...(owner ? { hint: owner.name } : {}) }
  })
}

/** The suggestions with what they hold (one held by another project names it), the picked folder when not suggested, then Other folder…; empty while scanning. */
export function connectFolderItems(suggestions: readonly FolderSuggestion[] | null, picked: string | null, p: Project | null, repo: string | null, all: readonly Project[]): MenuItem[] {
  if (suggestions === null) return []
  const list = picked && !suggestions.some((s) => s.path === picked) ? [{ path: picked, files: 0, todos: 0, own: 0, convert: 0 }, ...suggestions] : suggestions
  const sameRepo = Boolean(repo && p?.repo?.toLowerCase() === repo.toLowerCase())
  return [
    ...list.map((s) => {
      const owner = repo ? folderOwner(all, repo, s.path, p ?? undefined) : undefined
      return { value: s.path, label: s.path, title: s.path, hint: owner ? owner.name : sameRepo && p?.folder === s.path ? 'Connected' : folderHint(s) }
    }),
    { value: OTHER_FOLDER, label: 'Other folder…', divider: true }
  ]
}

/** What Connect read: `Read 12 to-dos · wrote 3 to-dos · 2 files need converting`. */
export function connectResultLine(read: RefreshSummary, written: number): string {
  const n = read.added + read.updated
  const bad = read.errors.length
  return [
    n ? `Read ${plural(n, 'to-do')}` : 'Connected',
    written ? `wrote ${plural(written, 'to-do')}` : '',
    bad ? `${plural(bad, 'file')} need${bad === 1 ? 's' : ''} converting` : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The Connect page's state; null lists are still loading, `project` carries its folder status once connected. */
export type ConnectView = {
  projects: readonly Project[]
  project: ProjectInfo | null
  naming: boolean
  repo: string | null
  repos: readonly string[] | null
  /** Why listing repos failed; shown in the Repo menu empty state and hint. */
  reposError?: string | null
  folder: string | null
  suggestions: readonly FolderSuggestion[] | null
  /** Why the folder scan failed; the row offers Retry. */
  scanError: string | null
  /** The project Connect creates when none is picked: the repo's label. */
  newProject: string | null
  otherField: boolean
  menu: { name: string; active: number } | null
  running: readonly RunningAgent[] | null
  busy: 'connect' | 'setup' | null
  result: { read: RefreshSummary; written: number } | null
  convert: ConvertView | null
  note: SendNote | null
}

const stepHtml = (name: string, hint: string, control: string, error = false): string =>
  `<div class="setting connect-step"><span class="setting-text"><span class="setting-name">${name}</span><span class="setting-hint${error ? ' is-error' : ''}"${error ? ' role="alert"' : ''}>${esc(hint)}</span></span><span class="connect-control">${control}</span></div>`

/** One line on what a connected folder is, then Repo, Folder and Project, then Connect and Let an agent set it up; after Connect, what it read, files to convert and Done. */
export function connectPageHtml(v: ConnectView, nav: string): string {
  const lead = `<p class="connect-lead">Each <code>.md</code> file in the folder is one to-do; Dandori keeps them in sync. <button class="link-btn" type="button" data-action="guide-files">How it works</button></p>`
  const note = v.note ? `<p class="send-note${v.note.error ? ' is-error' : ''}${v.note.leaving ? ' is-leaving' : ''}">${esc(v.note.text)}</p>` : ''
  const head = `${nav}\n<h1 class="page-title" tabindex="-1">Connect a folder</h1>\n${lead}`
  if (v.result) {
    // The block counts what this connect read, like the line above it; read errors are whole files.
    const problems = v.result.read.errors.map((e) => ({ level: 'error' as const, ...e }))
    const read = v.project ? { ...v.project, sync: { state: 'ok' as const, files: 0, problems, at: 0 } } : null
    const status = read ? `<div class="connect-status">${projectStatusHtml(read, v.convert, null, false)}</div>` : ''
    return `${head}\n<p class="connect-result" role="status">${esc(connectResultLine(v.result.read, v.result.written))}</p>${status}${note}\n<div class="connect-actions"><button class="start-btn" type="button" data-action="connect-done">Done</button></div>`
  }
  const open = (name: string): boolean => v.menu?.name === name
  const active = (name: string): number => (v.menu?.name === name ? v.menu.active : -1)
  const p = v.project
  const repoText = v.repo ? repoLabel(v.repo) : 'Choose a repo'
  const repoEmpty = v.reposError ? v.reposError : v.repos === null ? 'Loading…' : 'No repos open in Orca'
  const repo = menuHtml(
    CONNECT_REPO,
    esc(repoText),
    connectRepoItems(v.repos ?? [], p, v.projects),
    v.repo ?? '',
    open(CONNECT_REPO),
    active(CONNECT_REPO),
    'connect-pick',
    `Repo: ${repoText}`,
    repoEmpty
  )
  const scanning = Boolean(v.repo) && v.suggestions === null && !v.scanError
  const folderTextLabel = v.folder ? v.folder : scanning ? 'Scanning…' : 'Choose'
  const retry = '<button class="text-btn connect-retry" type="button" data-action="connect-retry">Retry</button>'
  const other = `<button class="text-btn connect-other" type="button" data-action="menu-pick" data-menu="${CONNECT_FOLDER}" data-value="${OTHER_FOLDER}">Other folder…</button>`
  // No repo: a disabled Folder; a failed scan always offers Retry alongside manual entry.
  const folder = !v.repo
    ? `<div class="menu connect-pick" data-menu="${CONNECT_FOLDER}"><button class="menu-button" type="button" disabled aria-label="Folder: Choose a repo first"><span class="menu-button-label">Choose a repo first</span>${CHEVRON_ICON}</button></div>`
    : v.otherField
      ? `<input id="c-folder" class="proj-input" value="${esc(v.folder ?? TODO_DIR)}" maxlength="200" autocomplete="off" spellcheck="false" aria-label="Folder" />${v.scanError ? retry : ''}`
      : v.scanError && !v.folder
        ? `${retry}${other}`
        : `${menuHtml(
            CONNECT_FOLDER,
            esc(folderTextLabel),
            connectFolderItems(v.suggestions ?? (v.scanError ? [] : null), v.folder, p, v.repo, v.projects),
            v.folder ?? '',
            open(CONNECT_FOLDER),
            active(CONNECT_FOLDER),
            'connect-pick',
            `Folder: ${folderTextLabel}`,
            'Scanning…'
          )}${v.scanError ? `${retry}${other}` : ''}`
  const projectText = p ? p.name : v.newProject ? `New project: ${v.newProject}` : 'Choose a project'
  const project = v.naming
    ? '<input id="c-new" class="proj-input" placeholder="Project name" maxlength="60" autocomplete="off" spellcheck="false" aria-label="New project name" />'
    : menuHtml(
        CONNECT_PROJECT,
        esc(projectText),
        connectProjectItems(v.projects),
        p?.name ?? '',
        open(CONNECT_PROJECT),
        active(CONNECT_PROJECT),
        'connect-pick',
        `Project: ${projectText}`
      )
  const folderText = v.repo && v.scanError ? v.scanError : 'Each .md file here is one to-do.'
  // An open Other folder… field is checked when used, so an empty one says why rather than greying the button.
  const ready = connectReady({ hasProject: Boolean(p || v.newProject), repo: v.repo, folder: v.folder, otherField: v.otherField, busy: v.busy })
  const go = `<button class="start-btn connect-go" type="button" data-action="connect-go"${ready ? '' : ' disabled'}>${v.busy === 'connect' ? 'Connecting…' : 'Connect'}</button>`
  const agents = connectAgentItems(v.running ?? [])
  const agentLabel = v.busy === 'setup' ? 'Sending…' : 'Let an agent set it up'
  const agentFooter = v.running === null ? '<div class="menu-empty">Loading…</div>' : ''
  const agent = ready || v.busy === 'setup'
    ? menuHtml(CONNECT_AGENT, `${SEND_ICON}${agentLabel}`, agents, '', open(CONNECT_AGENT), active(CONNECT_AGENT), 'send-pick connect-agent', agentLabel, '', '', agentFooter)
    : `<div class="menu send-pick connect-agent" data-menu="${CONNECT_AGENT}"><button class="menu-button" type="button" disabled aria-label="Let an agent set it up"><span class="menu-button-label">${SEND_ICON}Let an agent set it up</span>${CHEVRON_ICON}</button></div>`
  return `${head}
<div class="settings connect-steps">${stepHtml('Repo', v.reposError || 'Open in Orca.', repo, Boolean(v.reposError))}${stepHtml('Folder', folderText, folder, Boolean(v.repo && v.scanError))}${stepHtml('Project', 'Where its to-dos show in Dandori.', project)}</div>
<div class="connect-actions">${go}${agent}</div>${note}`
}

/** A connected to-do's file, repo-relative, with Open; a list item names its list and address (`agent/todos/todo-list.md › GEN-4`), with Open and Move to its own file on a line under it; nothing for a to-do kept only in Dandori. */
export function detailsFileHtml(todo: Todo, project: Project | undefined, file: string | null, list = false): string {
  if (!project?.folder || !isConnected(project) || !file) return ''
  const path = `${project.folder}/${file.slice(file.lastIndexOf('/') + 1)}`
  const id = esc(todo.id)
  if (!list) return `<span class="file-path" title="${esc(path)}"><bdi>${esc(path)}</bdi></span><button class="text-btn file-open" type="button" data-action="file-open" data-id="${id}">Open</button>`
  const shown = todo.ref ? `${path} › ${todo.ref}` : path
  return `<span class="file-path" title="${esc(shown)}"><bdi>${esc(shown)}</bdi></span><span class="file-actions"><button class="text-btn file-open" type="button" data-action="file-open" data-id="${id}">Open</button><button class="text-btn file-move" type="button" data-action="file-move" data-id="${id}">Move to its own file</button></span>`
}

/** The convert block's state: whether it is open, the Send menu (running null while loading) and Copy brief. */
export type ConvertView = {
  open: boolean
  running: readonly RunningAgent[] | null
  /** Why listing running agents failed; shown in the Send menu with Retry instead of "No agents running". */
  runningError?: string | null
  active: number | null
  sending: boolean
  /** File whose "Use as list" request is in flight (`projects.makeList`). */
  makingList?: string | null
  /** A session of this to-do waits for your answer: Send is the primary button then, not Start. */
  replying?: boolean
  copied: Copied
  note: SendNote | null
}

export const CONVERT_MENU = 'convert-send'

/** A read's notes on files that stayed after their to-do was deleted or moved, as one line; '' with none. */
export function keptText(summary: unknown): string {
  const kept = (summary as { kept?: unknown } | null | undefined)?.kept
  return Array.isArray(kept) ? kept.map((k) => String((k as { note?: unknown }).note)).join('. ') : ''
}

/**
 * What Refresh says about the errors it was given; '' with nothing to say. Only whole files need converting: bad lines
 * and files that can be a list are named only when `barShows` is false, as the problems bar already says them.
 */
export function refreshProblemText(errors: readonly unknown[], where: string, barShows: boolean): string {
  const read = errors as readonly { file: string; error: string; tasks?: number }[]
  const lines = read.filter((e) => /^line \d+: /.test(e.error))
  // A parent or blocker that cannot be set, led by the item's key in a list: the file itself was read.
  const links = read.filter((e) => /^(?:[^:]+: )?(?:parent|blocked_by) [^:\s]+: /.test(e.error))
  const whole = read.filter((e) => !lines.includes(e) && !links.includes(e))
  // A folder that could not be listed is reported under its own path.
  const files = whole.filter((e) => e.file.endsWith('.md'))
  const count = (of: readonly { file: string }[]): number => new Set(of.map((e) => e.file)).size
  const convert = count(files.filter((e) => !e.tasks))
  const listable = count(files.filter((e) => e.tasks))
  const folders = count(whole.filter((e) => !files.includes(e)))
  const said = [
    convert ? `${plural(convert, 'file')}${where} need${convert === 1 ? 's' : ''} converting` : '',
    folders ? `${plural(folders, 'folder')} not read` : '',
    links.length ? `${links.length === 1 ? '1 parent or blocker' : `${links.length} parents or blockers`} not set` : '',
    !barShows && lines.length ? `${plural(lines.length, 'line')} not read` : '',
    !barShows && listable ? `${plural(listable, 'file')}${where} can be ${listable === 1 ? 'a list' : 'lists'}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  return said && `${said}: see Projects`
}

/** A todo.txt import in Manage projects: the file being imported, and the confirmation after. */
export type ImportView = { busy: string | null; note: SendNote | null }

/** One quiet line per todo.txt not yet imported: `todo.txt · 3 tasks  Import`. */
export function importLinesHtml(p: ProjectInfo, imp: ImportView | null): string {
  const tag = esc(p.name)
  const lines = (p.sync?.imports ?? [])
    .map((i) => {
      const busy = imp?.busy === i.file
      const action = `<button class="link-btn proj-import-btn" type="button" aria-label="${esc(`Import ${i.file}`)}" data-action="project-import" data-tag="${tag}" data-value="${esc(i.file)}"${imp?.busy ? ' disabled' : ''}>${busy ? 'Importing…' : 'Import'}</button>`
      return `<div class="proj-status proj-import"><span class="import-file" title="${esc(i.file)}">${esc(i.file)}</span><span class="import-n">· ${plural(i.tasks, 'task')}</span>${action}</div>`
    })
    .join('')
  const note = imp?.note ? `<p class="proj-status send-note${imp.note.leaving ? ' is-leaving' : ''}">${esc(imp.note.text)}</p>` : ''
  return lines + note
}

/** A connected project's quiet status: todo.txt files to import, then its problems (expanding to the list and its two actions), a missing folder, or a closed repo. */
/** `toggle`: false on the Connect page, whose result line already names the count, so the list shows without its toggle. */
export function projectStatusHtml(p: ProjectInfo, c: ConvertView | null, imp: ImportView | null = null, toggle = true): string {
  const s = p.sync
  if (!isConnected(p) || !s) return ''
  const tag = esc(p.name)
  if (s.state === 'no-repo') return `<div class="proj-status">${esc(repoLabel(p.repo))} is not open in Orca</div>`
  if (s.state === 'no-folder')
    return `<div class="proj-status">Folder not found · <button class="link-btn" type="button" data-action="project-reconnect" data-tag="${tag}">Reconnect</button></div>`
  const unread = s.unread?.length
    ? `<div class="proj-status" title="${esc(s.unread.join(', '))}">${plural(s.unread.length, 'edited file')} not read yet: More › Reload from files</div>`
    : ''
  const imports = unread + importLinesHtml(p, imp)
  if (s.problems.length === 0) return imports
  const open = c?.open ?? false
  // Whole files that could not be read need converting, apart from the repo config and those that only need the list marker; line problems count as lines.
  const listable = new Set(s.problems.filter((f) => f.tasks).map((f) => f.file)).size
  const convert = new Set(s.problems.filter((f) => !isConfigFile(f.file) && !f.tasks && !f.line && !isWarning(f)).map((f) => f.file)).size
  const rest = problemCounts(s.problems.filter((f) => isConfigFile(f.file) || f.line || isWarning(f)))
  const said = [convert ? `${plural(convert, 'file')} need${convert === 1 ? 's' : ''} converting` : '', ...rest, listable ? `${listable} can be ${listable === 1 ? 'a list' : 'lists'}` : '']
    .filter(Boolean)
    .join(' · ')
  const line = `<button class="link-btn proj-problems" type="button" data-action="project-problems" data-tag="${tag}" aria-expanded="${open}">${said}</button>`
  if (!open || !c) return `${imports}<div class="proj-status">${line}</div>`
  // A checklist file read as several tasks can opt in as a list instead.
  const files = s.problems
    .map((f) => {
      const making = c.makingList === f.file
      const list = f.tasks
        ? `<button class="link-btn convert-list" type="button" data-action="make-list" data-tag="${tag}" data-value="${esc(f.file)}" aria-label="${esc(`Use as list: ${f.file}`)}"${c.makingList ? ' disabled aria-disabled="true"' : ''}>${making ? 'Converting…' : 'Use as list'}</button>`
        : ''
      const where = problemWhere(f)
      return `<li class="convert-file"><span class="convert-name" title="${esc(where)}">${esc(where)}</span><span class="convert-error" title="${esc(messageText(f.error))}">${messageHtml(f.error)}</span>${list}</li>`
    })
    .join('')
  const sendLabel = c.sending ? 'Sending…' : 'Send to agent'
  const send = menuHtml(
    CONVERT_MENU,
    `${SEND_ICON}${sendLabel}`,
    c.runningError ? [] : runningItems(c.running ?? []),
    '',
    c.active !== null,
    c.active ?? -1,
    'send-pick',
    `${sendLabel}: conversion brief`,
    c.runningError || (c.running === null ? 'Loading…' : 'No agents running'),
    '',
    c.runningError ? '<button class="text-btn" type="button" data-action="send-retry">Retry</button>' : ''
  )
  const copy = copyButton('copy-convert', 'text-btn copy-handoff', 'Copy brief for an agent', `${COPY}Copy brief`, c.copied)
  const note = c.note ? `<p class="send-note${c.note.error ? ' is-error' : ''}${c.note.leaving ? ' is-leaving' : ''}">${esc(c.note.text)}</p>` : ''
  return `${imports}<div class="proj-status is-open">${toggle ? line : ''}<ul class="convert-files">${files}</ul><div class="agent-handoff">${send}${copy}</div>${note}</div>`
}

/** What Repository opens in the same menu: None, then the repos open in Orca (null while loading); one linked elsewhere names its project. */
export function repoItems(p: Project, repos: readonly string[] | null, all: readonly Project[]): MenuItem[] {
  const names = [...new Map([...(repos ?? []), ...(p.repo ? [p.repo] : [])].map((r) => [r.toLowerCase(), r])).values()]
  return [
    { value: 'repo:', label: 'None', group: 'Repository' },
    ...names.map((name) => {
      const owner = all.find((o) => o.name !== p.name && o.repo?.toLowerCase() === name.toLowerCase())
      return { value: `repo:${name}`, label: repoLabel(name), group: 'Repository', ...(repoLabel(name) !== name ? { title: name } : {}), ...(owner ? { hint: owner.name } : {}) }
    })
  ]
}

/** A project's prefix and the number its next new to-do gets. */
export type PrefixView = { prefix: string; next: number }

/** `menu`: the open row menu with its items; `renaming`, `prefixing`, `palette`, `confirming`, `problems`: lower-case project names. */
export type ProjectsView = {
  /** By project name: a code folder typed there that cannot be used. */
  folderErrors?: Record<string, FolderError>
  projects: readonly ProjectInfo[]
  menu: { name: string; active: number; items: readonly MenuItem[]; current: string; empty?: string } | null
  renaming: string | null
  /** The project whose Prefix editor is open. */
  prefixing?: string | null
  palette: string | null
  confirming: string | null
  problems?: string | null
  convert?: ConvertView | null
  /** The project (lower-case) with an import running or just done, and its state. */
  importing?: { name: string; view: ImportView } | null
  /** Each project's prefix by lower-case name; absent for a list that shows no prefix rows. */
  prefixes?: Record<string, PrefixView>
  /** Why a prefix was refused, by lower-case project. */
  prefixErrors?: Record<string, string>
  /** What the open prefix editor holds, when not the stored prefix: typed, or refused. */
  prefixDraft?: string | null
}

/** A project's Prefix editor: the field, its next address, the hint and a refusal. */
function prefixEditorHtml(p: ProjectInfo, info: PrefixView | undefined, error: string | undefined, draft: string | null | undefined): string {
  const next = `<span class="proj-prefix-next">${info?.prefix ? `Next: ${esc(info.prefix)}-${info.next}` : ''}</span>`
  const problem = error ? `<div class="proj-prefix-error" id="p-prefix-error" role="alert">${esc(error)}</div>` : ''
  return `<div class="proj-prefix"><input id="p-prefix" class="proj-prefix-input" value="${esc(draft ?? info?.prefix ?? '')}" data-tag="${esc(p.name)}" placeholder="Auto" maxlength="6" autocomplete="off" spellcheck="false" autocapitalize="characters" aria-label="Prefix for ${esc(p.name)}" aria-describedby="${error ? 'p-prefix-error p-prefix-hint' : 'p-prefix-hint'}"${error ? ' aria-invalid="true"' : ''} />${next}</div><div class="proj-prefix-hint" id="p-prefix-hint">New to-dos only; existing keep theirs</div>${problem}`
}

/** A row per project: mark, name, repo or folder, open count and its ⋯ menu, then its status line; or the inline rename, palette or confirm. */
export function projectRowsHtml(v: ProjectsView): string {
  if (v.projects.length === 0) return empty('No projects yet', 'Create one below, or add +name to a to-do.')
  return v.projects
    .map((p) => {
      const key = p.name.toLowerCase()
      const mark = projectMark(p.name, { [key]: p.color })
      if (v.confirming === key) {
        // The row counts only open to-dos; all of them move.
        const open = p.open < p.total ? ` (${p.open} open)` : ''
        const moves = p.total ? ` Its ${p.total} to-do${p.total === 1 ? '' : 's'}${open} move${p.total === 1 ? 's' : ''} to No project.` : ''
        return `<div class="proj-row is-confirm">${mark}<span class="confirm-text">Delete ${esc(p.name)}?${moves}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="project-delete-cancel">Cancel</button><button class="text-btn danger" type="button" data-action="project-delete" data-tag="${esc(p.name)}">Delete</button></span></div>`
      }
      const name =
        v.renaming === key
          ? `<input id="p-rename" class="proj-input" value="${esc(p.name)}" data-tag="${esc(p.name)}" maxlength="60" autocomplete="off" spellcheck="false" aria-label="Rename ${esc(p.name)}" />`
          : `<span class="proj-name">${esc(p.name)}</span>`
      const repo = isConnected(p)
        ? `<span class="proj-repo" title="${esc(`${repoLabel(p.repo)}/${p.folder}`)}">${esc(p.folder)}</span>`
        : p.repo
          ? `<span class="proj-repo" title="${esc(p.repo)}">${esc(repoLabel(p.repo))}</span>`
          : '<span class="proj-repo is-none">—</span>'
      const menuName = projectMenu(p.name)
      const m = v.menu?.name === menuName ? v.menu : null
      const more = menuHtml(menuName, DOTS_ICON, m?.items ?? [], m?.current ?? '', m !== null, m?.active ?? -1, 'proj-more', `${p.name}: rename, prefix, colour, repository, folder, delete`, m?.empty ?? '', '', '', 'menu')
      const palette = v.palette === key ? paletteHtml(p.name, p.color, 'project-color') : ''
      const status = projectStatusHtml(p, v.problems === key ? (v.convert ?? null) : null, v.importing?.name === key ? v.importing.view : null)
      const hint = p.repo ? `Code folder: uses ${repoLabel(p.repo)}’s folder` : `Code folder, such as ${codeFolderExample()}`
      const folderErr = v.folderErrors?.[p.name]
      const errId = `proj-path-error-${menuId(key)}`
      const warn = Boolean(p.codeFolder && p.codeFolderFound === false)
      const warnId = `proj-path-warn-${menuId(key)}`
      const pathDescribed = [folderErr ? errId : '', warn ? warnId : ''].filter(Boolean).join(' ')
      const code = `<div class="proj-code"><input class="proj-path" data-tag="${esc(p.name)}" value="${esc(folderErr?.typed ?? p.codeFolder ?? '')}" placeholder="${esc(hint)}" aria-label="${esc(p.name)}: code folder"${folderErr ? ' aria-invalid="true"' : ''}${pathDescribed ? ` aria-describedby="${pathDescribed}"` : ''} autocomplete="off" spellcheck="false" maxlength="400" /></div>${folderErr ? `<p id="${errId}" class="error proj-code-error" role="alert">${esc(folderErr.why)}</p>` : ''}${
        warn ? `<p id="${warnId}" class="proj-warn">This folder is not on this computer. Check the path.</p>` : ''
      }<div class="proj-code"><label class="proj-check-row"><span class="proj-check-label">Check</span><input class="proj-path proj-check" data-tag="${esc(p.name)}" value="${esc(p.check ?? '')}" placeholder="Before done, such as npm test" aria-label="${esc(p.name)}: check command" autocomplete="off" spellcheck="false" maxlength="500" /></label></div>`
      const info = v.prefixes?.[key]
      const tag = v.prefixes && info?.prefix && v.prefixing !== key ? `<span class="proj-prefix-tag" title="Prefix">${esc(info.prefix)}</span>` : ''
      const editor = v.prefixing === key ? prefixEditorHtml(p, info, v.prefixErrors?.[key], v.prefixDraft) : ''
      return `<div class="proj-row${v.palette === key ? ' is-picking' : ''}">${mark}${name}${tag}${repo}<span class="proj-n">${p.open} open</span>${more}</div>${code}${status}${palette}${editor}`
    })
    .join('')
}

/** `adding`: the colour the new project will get, or null for the + New project row. */
export const newProjectHtml = (adding: TagColor | null): string =>
  adding
    ? `<div class="proj-row is-new"><span class="project" data-color="${esc(adding)}"><span class="dot"></span></span><input id="p-new" class="proj-input" placeholder="Project name" maxlength="60" autocomplete="off" spellcheck="false" aria-label="New project name" /></div>`
    : `<button class="proj-add" type="button" data-action="project-new">${PLUS_ICON}New project</button>`

/** Local time as `3 Dec 2026, 00:12`. */
export function exactTime(at: number): string {
  const d = new Date(at)
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${time}`
}

/** `ago`, but from a month on it counts months and years: the date stands beside it already. */
function since(at: number, now: number): string {
  const days = Math.floor((now - at) / 86_400_000)
  if (days < 30) return ago(at, now)
  return days < 365 ? `${Math.floor(days / 30)}mo ago` : `${Math.floor(days / 365)}y ago`
}

/** `by`: who did it, after the time; absent says no one (a tick in Dandori records no one). */
const dateProp = (name: string, at: number, now: number, by?: string, byTitle?: string): string =>
  `<div class="prop"><span class="prop-name">${name}</span><span class="prop-value muted"><time datetime="${new Date(at).toISOString()}">${exactTime(at)} · ${since(at, now)}</time>${by ? ` <span class="done-by"${byTitle ? ` title="${esc(byTitle)}"` : ''}>by ${esc(agentName(by))}</span>` : ''}</span></div>`

/** Updated shows only when it is a minute or more from both created and completed; Created/Completed name who when recorded. */
export function detailsDatesHtml(todo: Todo, now: number): string {
  const apart = (at: number | null): boolean => at === null || Math.abs(todo.updatedAt - at) >= 60_000
  return [
    dateProp('Created', todo.createdAt, now, todo.createdBy, todo.createdBy ? 'Added via CLI (--by label, self-reported)' : undefined),
    apart(todo.createdAt) && apart(todo.doneAt) ? dateProp('Updated', todo.updatedAt, now) : '',
    todo.doneAt === null ? '' : dateProp('Completed', todo.doneAt, now, todo.doneBy)
  ].join('')
}

export type WorkspaceOption = { id: string; name: string; branch: string | null }
export type PastSession = { sessionId: string; agent: string; title: string; updatedAt: number; running: boolean }
/** An agent with a terminal, from `agents.running`. */
export type RunningAgent = { terminalId: string; agent: string | null; title: string | null; state: AgentState; workspace: string; branch: string | null }
/** What the last send said; `leaving` while it fades out. */
export type SendNote = { text: string; error: boolean; leaving: boolean }

/** What the Agent section shows besides the to-do; null lists are still loading. */
export type AgentPanel = {
  /** The terminals Orca no longer lists. */
  stale?: ReadonlySet<string>
  /** The `sessionKey` of the session whose Stop is asking to be confirmed. */
  stopAsked?: string | null
  /** The `sessionKey` of the session currently being stopped (`todos.stopSession` in flight). */
  stopping?: string | null
  workspaces: readonly WorkspaceOption[] | null
  workspaceId: string | null
  agent: Agent
  /** The agents ticked in Settings; absent: the first five. */
  agents?: readonly Agent[]
  starting: boolean
  recent: readonly PastSession[] | null
  menu: { name: string; active: number } | null
  running: readonly RunningAgent[] | null
  /** Why listing running agents failed; shown in the Send menu with Retry instead of "No agents running". */
  runningError?: string | null
  sending: boolean
  /** A session of this to-do waits for your answer: Send is the primary button then, not Start. */
  replying?: boolean
  note: SendNote | null
  copied: Copied
  /** No to-do has had an agent yet: the section says what Start and Copy for agent do. */
  intro?: boolean
  /** Prior agent time is recorded on this to-do even though no session is currently linked. */
  hasHistory?: boolean
  /** Where Start's agent will work; absent or null: no code folder. */
  folder?: (CodeFolder & { found?: boolean }) | null
  /** Start in a new worktree of `project`; absent or null hides it (no `workspace.create`); `reason`: why it is off. */
  worktree?: StartWorktree | null
  /** Split with agent; absent hides it (a sub-issue). Off while agent reports are (`reports`), `busy` while asking. */
  split?: { reports: boolean; busy: boolean }
  /** Review with agent, shown for a to-do In review only; off and `busy` as Split is. */
  review?: { reports: boolean; busy: boolean; reviewer?: { agent: string; line: string } }
  /** Flesh out with agent; off and `busy` as Split is. */
  flesh?: { reports: boolean; busy: boolean }
  /** Triage with agent; off and `busy` as Split is; `suggestions`: what it suggested, waiting for Accept or Dismiss. */
  triage?: { reports: boolean; busy: boolean; suggestions: readonly Suggestion[] }
  /** Retry with another agent; absent unless the newest session is stopped (`retryPlan`). */
  retry?: RetryPanel
  /** Run steps; absent hides it (a sub-issue, or a to-do with none). `open`: the sub-issues not done. */
  run?: RunPanel
  /** Add to queue; absent hides it. `queued`: it is in the queue already; off while agent reports are (`reports`). */
  queue?: { reports: boolean; queued: boolean }
  /** Start when its blocker is done; absent hides it. `ref`: the blocker's; `on`: it is set. */
  after?: { ref: string; on: boolean; reports: boolean }
}

/** Retry with another agent, beside the stopped session. */
export type RetryPanel = {
  /** The agent to start (an id or a seen name), and the line that says why. */
  agent: string
  line: string
  /** The session key the plan was made for; the worker checks it again. */
  key: string
  /** The agent that stopped (an id or a seen name; '' when unknown), named in the warning. */
  stoppedAgent: string
  /** A retry is being started. */
  busy: boolean
  /** The old session's workspace, by name, when it is not open in Orca any more: the button is off and says so. */
  gone: string | null
  /** The old session may still be open (terminal) or resumable: the warning shows before a launch. */
  canResume: boolean
  /** Another agent is still active in that workspace: no button, this is the reason (plain text, a line of its own). */
  blocked: string | null
  /** The warning is up. */
  confirming: boolean
}

export type RunPanel = {
  reports: boolean
  busy: boolean
  /** Stopping the active run is in flight (`runs.stop`). */
  stopping?: boolean
  open: number
  /** This to-do's latest run. */
  view: RunView | null
  /** The project's check command, named before a run. */
  check?: string
  /** What the confirm line asks for, while it is up. */
  confirming: { agent: string; workspaceId: string; limit: number } | null
}

/** The New worktree choice of Start: the Orca project it creates in, or why it cannot, and whether it is chosen. */
export type StartWorktree = { projectId: string | null; project: string | null; reason: string | null; on: boolean }

/** Whether New worktree can be ticked: the box is there, and nothing keeps it off. */
export const canWorktree = (w: StartWorktree | null | undefined): boolean => !!w && w.projectId !== null && w.reason === null
/** Whether Start makes a new worktree: chosen, and possible. */
export const startsWorktree = (w: StartWorktree | null | undefined): boolean => !!w && w.on && canWorktree(w)

/** A workspace in one line, for the hover text of what may be cut short on screen. */
const workspaceWhole = (w: WorkspaceOption): string => (w.branch ? `${w.name} · ${w.branch}` : w.name)

export const workspaceItems = (workspaces: readonly WorkspaceOption[]): MenuItem[] =>
  workspaces.map((w) => ({ value: w.id, label: w.name, title: workspaceWhole(w), ...(w.branch ? { hint: w.branch } : {}) }))

export const agentItems = (shown: readonly Agent[] = AGENTS): MenuItem[] => shown.map((a) => ({ value: a, label: agentName(a) }))
/** The agent menu for the reviewer: every agent of the picker, and `current` too when it is one seen in a past session. */
export const reviewerItems = (current: string | null, shown: readonly Agent[] = AGENTS): MenuItem[] =>
  current && !shown.some((a) => a === canonicalAgent(current)) ? [...agentItems(shown), { value: current.trim(), label: agentName(current) }] : agentItems(shown)

/** Past sessions not linked yet. */
export const recentItems = (todo: Todo, recent: readonly PastSession[], now: number): MenuItem[] =>
  recent
    .filter((r) => !todo.sessions.some((s) => s.sessionId === r.sessionId))
    .map((r) => ({
      value: r.sessionId,
      label: r.title.trim() || 'Untitled session',
      hint: `${agentName(r.agent)} · ${r.running ? 'running' : ago(r.updatedAt, now)}`
    }))

/** Each running agent by name, where it runs and its live state. */
export const runningItems = (running: readonly RunningAgent[]): MenuItem[] =>
  running.map((a) => {
    // The terminal's title first: it is what tells two agents in one workspace apart, and the end is what gets cut.
    const where = a.title && a.title !== agentName(a.agent) ? `${a.title} · ${whereOf(a)}` : whereOf(a)
    return { value: a.terminalId, label: agentName(a.agent), hint: where, title: where, mark: `<span class="agent-dot is-${esc(a.state)}"></span>` }
  })

const PLAY_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.8v8.4L12 8z"/></svg>'
const LINK_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/></svg>'
export const SEND_ICON = icon16('<path d="M2.5 8h8.5M7.5 4.5 11 8l-3.5 3.5M13.5 3.5v9"/>')
const CHECK_BOX_OFF = icon16('<rect x="2.5" y="2.5" width="11" height="11" rx="2"/>')
export const CHECK_BOX_ON = icon16('<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M5 8.2 7 10.2 11 5.8"/>')

/** Run steps: its menu item is in agentActionItems; here are the lines under the actions (the confirm, the run). `id` is escaped. */
function runHtml(id: string, p: AgentPanel, fresh: boolean): string {
  const q = p.run
  if (!q) return ''
  const named = (workspaceId: string): string => p.workspaces?.find((w) => w.id === workspaceId)?.name ?? 'the workspace'
  const view = q.view
  if (view?.state === 'on') {
    const where = `with ${agentName(view.agent)} in ${view.workspace}`
    const at = `Running ${view.step?.ref ?? 'the steps'}, step ${view.started} of at most ${view.limit}, ${where}.`
    const stopping = Boolean(q.stopping)
    return `<div class="agent-run" role="status"><span class="confirm-text">${esc(at)}</span><button class="split-btn" type="button" data-action="run-stop" data-id="${id}"${stopping ? ' disabled aria-disabled="true"' : ''}>${stopping ? 'Stopping…' : 'Stop'}</button></div><p class="agent-split-why">Stop ends the run; it does not stop the agent that is working.</p>`
  }
  const ended = view?.why ? `<p class="agent-split-why" role="status">Run ended: ${esc(view.why)}</p>` : ''
  if (!q.open) return ended
  const off = !q.reports ? 'turn on Agent reports in Settings' : fresh ? 'untick New worktree' : ''
  if (q.confirming && !off) {
    const { agent, workspaceId, limit } = q.confirming
    const ask = `Start ${agentName(agent)} in ${named(workspaceId)} on at most ${limit} ${limit === 1 ? 'step' : 'steps'}, one after another, without asking again?${q.check ? ` Each step is ticked only after \`${q.check}\` passes on this computer.` : ''}`
    return `<div class="agent-run is-confirm"><span class="confirm-text">${esc(ask)}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="run-cancel">Cancel</button><button class="text-btn" type="button" data-action="run-confirm" data-id="${id}">Start</button></span></div>`
  }
  return ended
}

/**
 * Retry with another agent, under the session list: the line (which agent and why), its button and agent menu; with `confirming`,
 * the warning that the old session can still be resumed instead, with its three buttons. `id` is escaped.
 */
function retryHtml(id: string, r: RetryPanel | undefined, open: boolean, active: number, shown?: readonly Agent[]): string {
  if (!r) return ''
  const who = agentName(r.agent)
  if (r.blocked) return `<p class="agent-split-why" id="retry-why">${esc(`Retry with another agent is off: ${r.blocked}. Wait for it, stop it, or unlink its session first.`)}</p>`
  if (r.confirming) {
    const old = r.stoppedAgent ? agentName(r.stoppedAgent) : 'The agent'
    const ask = `${old}'s session here may still be open or can be resumed. A second agent in the same worktree may edit the same files.`
    const resume = r.stoppedAgent ? `Resume ${agentName(r.stoppedAgent)} instead` : 'Resume it instead'
    return `<div class="agent-run is-confirm" role="group" aria-labelledby="retry-warn"><span class="confirm-text" id="retry-warn">${esc(ask)}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="retry-cancel" data-id="${id}">Cancel</button><button class="text-btn" type="button" data-action="retry-resume" data-id="${id}" data-key="${esc(r.key)}">${esc(resume)}</button><button class="text-btn" type="button" data-action="retry-confirm" data-id="${id}" data-key="${esc(r.key)}">${esc(`Retry with ${who} anyway`)}</button></span></div>`
  }
  const button = `<button class="split-btn" type="button" data-action="session-retry" data-id="${id}" data-key="${esc(r.key)}"`
  if (r.gone !== null) {
    return `<div class="agent-retry">${button} aria-disabled="true" aria-describedby="retry-why">${esc(`Retry with ${who}`)}</button></div><p class="agent-split-why" id="retry-why">${esc(`${r.gone} is not open in Orca any more, so the agent cannot be retried there. Start one from Start instead.`)}</p>`
  }
  const menu = menuHtml('retry-agent', esc(who), reviewerItems(r.agent, shown), r.agent, open, active, 'agent-pick', `Retrying agent: ${who}`)
  return `<div class="agent-retry"><span class="agent-reviewer-line" id="retry-line">${esc(r.line)}</span>${button} aria-describedby="retry-line"${r.busy ? ' aria-disabled="true"' : ''}>${esc(r.busy ? 'Retrying…' : `Retry with ${who}`)}</button>${menu}</div>`
}

/** What Triage with agent suggested for a to-do, each with Accept and Dismiss; nothing is applied before you press Accept. */
export function suggestionsHtml(id: string, list: readonly Suggestion[]): string {
  if (!list.length) return ''
  const name = (s: Suggestion): string => (s.field === 'priority' ? `Priority <strong>${esc(PRIORITY_NAME[s.value])}</strong>` : s.field === 'tag' ? `Label <strong>#${esc(s.value)}</strong>` : `Project <strong>${esc(s.value)}</strong>`)
  const plain = (s: Suggestion): string => (s.field === 'priority' ? `priority ${PRIORITY_NAME[s.value]}` : s.field === 'tag' ? `label ${s.value}` : `project ${s.value}`)
  const row = (s: Suggestion): string => {
    const data = `data-id="${esc(id)}" data-field="${s.field}" data-value="${esc(s.value)}"`
    return `<li class="suggest-row"><span class="suggest-text">${name(s)}</span><button class="text-btn" type="button" data-action="suggest-accept" ${data} aria-label="Accept ${esc(plain(s))}">Accept</button><button class="text-btn" type="button" data-action="suggest-dismiss" ${data} aria-label="Dismiss ${esc(plain(s))}">Dismiss</button></li>`
  }
  return `<div class="agent-suggest" role="group" aria-label="Suggested by the agent"><p class="agent-suggest-head">Suggested by the agent</p><ul class="suggest-list">${list.map(row).join('')}</ul></div>`
}

/** What an agent's report wrote into the notes (reports.ts), by the line's first words; `Needs you:` counts only in review, where it is still open. */
export type AgentReport = { kind: 'done' | 'held' | 'needs' | 'review'; who: string | null; text: string }

/**
 * The newest report line in a to-do's notes, or null. Only for a to-do an agent has been on (a session, or done by one), so a
 * line typed by hand into a to-do no agent saw is not read as a report.
 */
export function latestReport(todo: Todo): AgentReport | null {
  if (todo.sessions.length === 0 && !todo.doneBy) return null
  const lines = todo.notes.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    const by = /^(Reported done|Done) by ([^:]{1,80}): (.*)$/.exec(line)
    if (by) return { kind: by[1] === 'Done' ? 'done' : 'held', who: by[2], text: by[3].trim() }
    if (line.startsWith(NEEDS_YOU_LINE)) {
      // Answered lines start `Answered:`, so a `Needs you:` left over out of review is old news: keep looking.
      if (todo.status === 'review') return { kind: 'needs', who: null, text: line.slice(NEEDS_YOU_LINE.length).trim() }
      continue
    }
    if (line.startsWith('Review: ')) return { kind: 'review', who: null, text: line.slice('Review: '.length).trim() }
  }
  return null
}

const REPORT_HEAD: Record<AgentReport['kind'], string> = { done: 'Done', held: 'Reported done', needs: 'Needs you', review: 'Review' }

/** Compact on-demand Review evidence bar (local git diff/untracked + optional PR chip). Empty when unavailable. */
export function evidenceHtml(todoId: string, evidence: Evidence | null, busy = false): string {
  if (!evidence) return ''
  const id = esc(todoId)
  const canCheckPr = Boolean(evidence.branch && evidence.branch !== evidence.base)
  const prPart = evidence.pr
    ? `<button class="link-chip evidence-pr" type="button" data-action="link" data-href="${esc(evidence.pr.url)}" aria-label="${esc(`Open ${prLabel(evidence.pr)}`)}">${esc(prLabel(evidence.pr))}</button>`
    : !evidence.prChecked && canCheckPr
      ? `<button class="text-btn evidence-pr-btn" type="button" data-action="evidence-pr" data-id="${id}"${busy ? ' aria-disabled="true"' : ''}>${busy ? 'Checking…' : 'Check PR'}</button>`
      : evidence.prChecked && canCheckPr
        ? '<span class="evidence-none">No PR</span>'
        : ''
  return `<div class="evidence-bar" role="region" aria-label="Review evidence"><span class="evidence-summary">${esc(evidenceSummary(evidence))}</span>${prPart}<button class="icon-btn evidence-refresh" type="button" data-action="evidence-refresh" data-id="${id}" aria-label="Refresh review evidence" title="Refresh review evidence"${busy ? ' aria-disabled="true"' : ''}>${MARK.reload}</button></div>`
}

/** The newest report at the top of the Agent section; empty without one. */
export function latestReportHtml(todo: Todo): string {
  const r = latestReport(todo)
  if (!r || !r.text) return ''
  const head = r.who ? `${REPORT_HEAD[r.kind]} by ${agentName(r.who)}` : REPORT_HEAD[r.kind]
  return `<div class="agent-report is-${r.kind}" role="note" aria-label="Newest agent report"><span class="agent-report-head">${esc(head)}</span><span class="agent-report-text">${esc(r.text)}</span></div>`
}

/** A turn under way, in a terminal to close (not one of `stale`, which are gone), on a to-do that is not done. */
export const canStop = (todo: Todo, s: Todo['sessions'][number], stale?: ReadonlySet<string>): boolean => !isDone(todo) && !!s.terminalId && agentRunning(s) && !isGone(s, stale)

/** What already ran: the newest report, the linked sessions and Retry. The reply box sits between this and `detailsStartHtml`. */
export function detailsSessionsHtml(todo: Todo, p: AgentPanel, now: number): string {
  const id = esc(todo.id)
  const sessions = todo.sessions.length
    ? `<ul class="sessions">${todo.sessions
        .map((s) => {
          const rawKey = sessionKey(s)
          const key = esc(rawKey)
          const agentRaw = agentName(s.agent)
          const agent = esc(agentRaw)
          const gone = isGone(s, p.stale)
          const isStopping = p.stopping === rawKey
          return `<li class="session">${agentDot(gone ? { ...s, state: null } : s)}<span class="session-text"><span class="session-head"><span class="session-agent">${agent}</span><span class="session-state"${gone ? ' title="Its terminal was closed, or Orca restarted."' : ''}>${gone ? 'Agent gone' : esc(sessionStateName(s, now))}</span></span><span class="session-sub"><span>${esc(s.workspace)}</span>${s.branch && s.branch !== s.workspace ? `<span> · ${esc(s.branch)}</span>` : ''}<span class="session-ago"> · ${ago(s.at, now)}</span></span></span><button class="text-btn session-open" type="button" data-action="session-open" data-id="${id}" data-key="${key}" aria-label="${esc(`Open ${agentRaw} in ${s.workspace}`)}">Open</button>${canStop(todo, s, p.stale) ? `<button class="text-btn session-open" type="button" data-action="stop-ask" data-id="${id}" data-key="${key}" aria-label="${esc(`Stop ${agentRaw} in ${s.workspace}`)}" title="Closes its terminal"${isStopping ? ' disabled aria-disabled="true"' : ''}>${isStopping ? 'Stopping…' : 'Stop'}</button>` : ''}<button class="label-x" type="button" data-action="session-unlink" data-id="${id}" data-key="${key}" aria-label="Unlink the ${agent} session" title="Unlink">${X_ICON}</button></li>`
        })
        .join('')}</ul><button class="text-btn session-checks" type="button" data-action="session-checks" data-id="${id}" data-key="${esc(sessionKey(todo.sessions[0]))}" title="Shows ${esc(whereOf(todo.sessions[0]))}, then toggles Orca’s Checks panel: an open one closes">Show or hide checks</button>`
    : todo.doneBy || isDone(todo)
      ? ''
      : `<p class="agent-empty">${p.hasHistory ? 'No active agent linked.' : 'No agent on this yet.'}${p.intro ? ' Start opens a new agent session with this to-do as its prompt; nothing runs until you press it. Copy for agent, under Actions, puts the to-do on your clipboard instead.' : ''}</p>`
  const asked = todo.sessions.find((s) => sessionKey(s) === p.stopAsked && canStop(todo, s, p.stale))
  const askedStopping = asked ? p.stopping === sessionKey(asked) : false
  const stopAsk = asked
    ? `<div class="agent-run is-confirm" role="group" aria-labelledby="stop-warn"><span class="confirm-text" id="stop-warn">${esc(`Stop ${agentName(asked.agent)}? Its terminal closes. Files it changed stay as they are.`)}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="stop-cancel" data-id="${id}"${askedStopping ? ' disabled aria-disabled="true"' : ''}>Cancel</button><button class="text-btn" type="button" data-action="stop-confirm" data-id="${id}" data-key="${esc(sessionKey(asked))}"${askedStopping ? ' disabled aria-disabled="true"' : ''}>${esc(askedStopping ? 'Stopping…' : `Stop ${agentName(asked.agent)}`)}</button></span></div>`
    : ''
  return `${latestReportHtml(todo)}${sessions}${stopAsk}${retryHtml(id, p.retry, p.menu?.name === 'retry-agent', p.menu?.name === 'retry-agent' ? p.menu.active : -1, p.agents)}`
}

/** Start (agent, workspace) and what else an agent can do; then Send to running agent, Copy for agent and Link a past session. */
export function detailsStartHtml(todo: Todo, p: AgentPanel, now: number): string {
  const id = esc(todo.id)
  const open = (name: string): boolean => p.menu?.name === name
  const active = (name: string): number => (p.menu?.name === name ? p.menu.active : -1)
  const workspace = p.workspaces?.find((w) => w.id === p.workspaceId)
  // Name and branch are cut short on their own, so a long name does not push the branch out of sight.
  const workspaceLabel = workspace
    ? `<span class="workspace-name">${esc(workspace.name)}</span>${workspace.branch ? ` <span class="workspace-branch">· ${esc(workspace.branch)}</span>` : ''}`
    : p.workspaces === null ? 'Loading…' : 'No workspace'
  const items = workspaceItems(p.workspaces ?? [])
  const fresh = startsWorktree(p.worktree)
  const wt = p.worktree
  const worktreeTitle = wt ? (wt.reason ?? `Start in a new branch and worktree of ${wt.project ?? 'the project'}, from its default branch`) : ''
  const worktreeBox = wt
    ? `<button class="text-btn agent-worktree" type="button" role="checkbox" aria-checked="${fresh}" data-action="worktree-toggle" data-id="${id}"${wt.reason ? ' aria-disabled="true" aria-describedby="wt-why"' : ''} title="${esc(worktreeTitle)}">${fresh ? CHECK_BOX_ON : CHECK_BOX_OFF}New worktree</button>${wt.reason ? `<span class="agent-worktree-why" id="wt-why">${esc(wt.reason)}</span>` : ''}`
    : ''
  const wsText = workspace ? workspaceWhole(workspace) : p.workspaces === null ? 'Loading…' : 'No workspace'
  const place = fresh
    ? `<span class="agent-in">in a new worktree of</span><span class="agent-worktree-project">${esc(wt?.project ?? '')}</span>`
    : `<span class="agent-in">in</span>${menuHtml('workspace', workspaceLabel, items, p.workspaceId ?? '', open('workspace'), active('workspace'), 'workspace-pick', `Workspace: ${wsText}`, p.workspaces === null ? 'Loading…' : 'No workspaces open in Orca', workspace ? workspaceWhole(workspace) : '')}`
  const rv = p.review?.reviewer
  // Not read off the menu: a review being started leaves it for a moment, and the line stays.
  const reviewing = todo.status === 'review' && !!p.review?.reports && !fresh && !!workspace
  const agentPicker =
    reviewing && rv
      ? menuHtml('reviewer', esc(agentName(rv.agent)), reviewerItems(rv.agent, p.agents), rv.agent, open('reviewer'), active('reviewer'), 'agent-pick', `Reviewing agent: ${agentName(rv.agent)}`)
      : menuHtml('agent', esc(agentName(p.agent)), agentItems(p.agents), p.agent, open('agent'), active('agent'), 'agent-pick', `Agent: ${agentName(p.agent)}`)
  const start = `<div class="agent-start">${agentPicker}${place}</div>${worktreeBox ? `<div class="agent-worktree-row">${worktreeBox}</div>` : ''}`
  // Listed, and there is none: without a reason Start is just grey.
  const nowhere = !fresh && p.workspaces !== null && p.workspaces.length === 0
  // Listed, some open, none picked: Start is grey for that, and says so.
  const unpicked = !fresh && !workspace && p.workspaces !== null && p.workspaces.length > 0
  const nowhereWhy = nowhere
    ? `<p class="agent-split-why" id="start-why">No workspace is open in Orca. Open one to start an agent here${canWorktree(wt) ? ', tick New worktree,' : ''} or use Copy for agent.</p>`
    : unpicked
      ? `<p class="agent-split-why" id="start-why">Pick a workspace above${canWorktree(wt) ? ', or tick New worktree,' : ''} to start an agent.</p>`
      : ''
  const primaryButton =
    reviewing && rv
      ? `<button class="${p.replying ? 'split-btn' : 'start-btn'} reviewer-go" type="button" data-action="session-review" data-id="${id}"${p.review?.busy ? ' disabled' : ''}>${MARK.review}${p.review?.busy ? 'Reviewing…' : `Review with ${esc(agentName(rv.agent))}`}</button>`
      : `<button class="${p.replying ? 'split-btn' : 'start-btn'}" type="button" data-action="session-start" data-id="${id}"${nowhere || unpicked ? ' aria-describedby="start-why"' : ''}${p.starting || (!workspace && !fresh) ? ' disabled' : ''}>${PLAY_ICON}${p.starting ? 'Starting…' : fresh ? 'Start in new worktree' : 'Start in new session'}</button>`
  // A new worktree takes these out of the menu: say how to get them back.
  const freshWhy = fresh && [p.split, p.flesh, p.triage].some((q) => q?.reports)
    ? '<p class="agent-split-why">Untick New worktree to split, review, flesh out, triage or run steps with an agent.</p>'
    : ''
  const rvLabel = rv
    ? rv.line.replace(new RegExp(`^Reviewer:\\s*${agentName(rv.agent).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\.?\\s*)?`, 'i'), '').trim()
    : ''
  const reviewer =
    reviewing && rv && rvLabel
      ? `<p class="agent-reviewer-line" id="reviewer-line">Reviewer <span class="muted">${esc(rvLabel)}</span></p>`
      : ''
  const suggested = suggestionsHtml(todo.id, p.triage?.suggestions ?? [])
  const runLines = runHtml(id, p, fresh)
  // One primary button; everything else an agent can do is in the menu beside it.
  const more = menuHtml('agent-actions', 'Actions', agentActionItems(todo, p), '', open('agent-actions'), active('agent-actions'), 'agent-more', 'Agent actions', '', '', '', 'menu')
  // The two pickers an action opens show only while open, under the button that led to them.
  const link = open('link-session')
    ? menuHtml('link-session', `${LINK_ICON}Link a past session`, recentItems(todo, p.recent ?? [], now), '', true, active('link-session'), 'link-pick', 'Link a past session', p.recent === null ? 'Loading…' : 'No past sessions here')
    : ''
  const sendLabel = p.sending ? 'Sending…' : 'Send to running agent'
  const send =
    open('send-session') || p.sending
      ? menuHtml(
          'send-session',
          `${SEND_ICON}${sendLabel}`,
          p.runningError ? [] : runningItems(p.running ?? []),
          '',
          open('send-session'),
          active('send-session'),
          'send-pick',
          sendLabel,
          p.runningError || (p.running === null ? 'Loading…' : 'No agents running'),
          '',
          p.runningError ? '<button class="text-btn" type="button" data-action="send-retry">Retry</button>' : ''
        )
      : ''
  // Only while it says how the copy went.
  const copy = p.copied ? copyButton('copy-handoff', 'text-btn copy-handoff', 'Copy for agent: copy this to-do', `${COPY}Copy for agent`, p.copied) : ''
  const handoff = send || copy || link ? `<div class="agent-handoff">${send}${copy}${link}</div>` : ''
  const note = p.note
    ? `<p class="send-note${p.note.error ? ' is-error' : ''}${p.note.leaving ? ' is-leaving' : ''}">${esc(p.note.text)}</p>`
    : ''
  const where = p.folder && !fresh
    ? `<p class="agent-folder" title="${esc(p.folder.path)}"><span class="agent-folder-label">${workspace ? `Opens in ${esc(workspace.name)} · works in` : 'Works in'}</span> <span class="agent-folder-path" dir="rtl"><bdi>${esc(shortPath(p.folder.path))}</bdi></span></p>`
    : ''
  const missing = p.folder?.found === false ? '<p class="proj-warn">This folder is not on this computer. Check the path.</p>' : ''
  const a = p.after
  const afterBox = a
    ? `<button class="text-btn agent-worktree" type="button" role="checkbox" aria-checked="${a.on}" data-action="queue-after" data-id="${id}"${a.on ? ' data-value="off"' : ''} title="${esc(!a.reports ? 'Turn on Agent reports in Settings' : `Ticked by you or an agent’s report, ${a.ref} queues this for an agent in a new worktree`)}"${a.on || a.reports ? '' : ' disabled'}>${a.on ? CHECK_BOX_ON : CHECK_BOX_OFF}Start when ${esc(a.ref)} is done</button>`
    : ''
  // A done to-do is finished: nothing here starts an agent on it.
  if (isDone(todo)) return `<div class="agent-actions">${more}</div>${handoff}${note}`
  return `${start}${afterBox ? `<div class="agent-worktree-row">${afterBox}</div>` : ''}<div class="agent-actions">${primaryButton}${more}</div>${nowhereWhy}${freshWhy}${reviewer}${suggested}${runLines}${where}${missing}${handoff}${note}`
}

/** The Agent actions menu: only what applies to this to-do now. A value is the action its pick presses. */
export function agentActionItems(todo: Todo, p: AgentPanel): MenuItem[] {
  const fresh = startsWorktree(p.worktree)
  const here = !fresh && !!p.workspaces?.some((w) => w.id === p.workspaceId)
  const ask = (value: string, label: string, mark: string, q: { reports: boolean; busy: boolean } | undefined): MenuItem[] => (q && q.reports && !q.busy && here ? [{ value, label, mark }] : [])
  const run = p.run
  // When Review is promoted to the primary CTA, step Start in new session into Actions and omit the duplicate Review item.
  const reviewPrimary = todo.status === 'review' && !!p.review?.reports && !!p.review?.reviewer && here
  const items: MenuItem[] = [
    ...(reviewPrimary && !p.starting ? [{ value: 'session-start', label: 'Start in new session', mark: PLAY_ICON }] : []),
    ...ask('session-split', 'Split with agent', MARK.split, p.split),
    ...ask('session-review', 'Review with agent', MARK.review, todo.status === 'review' && !reviewPrimary ? p.review : undefined),
    ...ask('session-flesh', 'Flesh out with agent', MARK.flesh, p.flesh),
    ...ask('session-triage', 'Triage with agent', MARK.triage, p.triage),
    ...ask('run-ask', 'Run steps', MARK.steps, run && run.open && run.view?.state !== 'on' && !run.confirming ? run : undefined),
    ...(p.queue?.queued ? [{ value: 'queue-remove', label: 'Remove from queue', mark: MARK.queueRemove }] : p.queue?.reports ? [{ value: 'queue-add', label: 'Add to queue', mark: MARK.queueAdd }] : []),
    { value: 'send-session', label: 'Send to running agent…', mark: SEND_ICON, divider: true },
    { value: 'copy-handoff', label: 'Copy for agent', mark: COPY },
    { value: 'copy-markdown', label: 'Copy as Markdown', mark: COPY },
    { value: 'link-session', label: 'Link a past session…', mark: LINK_ICON }
  ]
  // Done: only what copies it or records what was done.
  if (isDone(todo)) return items.filter((i) => ['copy-handoff', 'copy-markdown', 'link-session'].includes(i.value)).map((i) => ({ ...i, divider: false }))
  // With reports off, the actions that need them are absent: say where to turn them on.
  if ([p.split, p.flesh, p.triage, p.queue].some((q) => q && !q.reports)) items.push({ value: 'settings', label: 'Turn on Agent reports…', mark: MARK.power, divider: true })
  return items
}

export const detailsAgentHtml = (todo: Todo, p: AgentPanel, now: number): string => detailsSessionsHtml(todo, p, now) + detailsStartHtml(todo, p, now)
