// Controller for the panel and the board tab: renders view.ts and sends changes to the worker.
import type { Entry as ActivityEntry } from '../activity'
import { EFFORT_KEY, minutesText, type EffortSummary } from '../effort'
import { parseEvidence, type Evidence } from '../evidence'
import {
  hiddenBySnooze,
  IMAGE_PART_CHARS,
  IMAGE_PARTS,
  bulkChanges,
  type BulkChange,
  agentRunning,
  childrenOf,
  handoffText,
  todoMarkdown,
  STATUS_NAME,
  isAgentState,
  isDone,
  linkedSessions,
  isStatus,
  isTagColor,
  followScope,
  matchesScope,
  moveTodo,
  normalizeLink,
  parsePatch,
  parseTagColors,
  parseTodos,
  scopesOf,
  STORAGE_KEY,
  TAG_COLORS_KEY,
  tagColor,
  parentOf,
  removeChecklistItem,
  toggleChecklistItem,
  toggledStatus,
  unlinkSession,
  updateTodo,
  visibleTodos,
  workspaceKey,
  type Filter,
  type PriorityFilter,
  type DueFilter,
  type Narrow,
  type Scope,
  type Status,
  type TagColor,
  type TextField,
  type Todo,
  counts,
  needsYou,
  sessionKey,
  agentPrompt
} from '../model'
import { cleanCodeFolder, type CodeFolder } from '../codefolder'
import { dueInput, isDate, localDay, snoozeTimes } from '../due'
import { repeatInput } from '../repeat'
import { NOTES_SETTING } from '../notes'
import { AGENTS, builderOf, chosenReviewer, isSeen, reachedAgent, reviewerLine, seenAgents, shownAgents, startAgent, suggestReviewer, type AgentChoice, type Sighting } from '../agent-choice'
import { askStands, continuationText, retryPlan, retryStep, type RetryAction, type RetryPlan } from '../retry'
import { fillReply } from '../reply-chips'
import { NOTIFICATIONS_SETTING } from '../notify'
import { parseTriage, TRIAGE_KEY, withoutSuggestion, type Suggestion, type Suggestions } from '../triage'
import { REPORTS_SETTING } from '../reports'
import { GATE_SETTING } from '../done-gate'
import { AUTO_REVIEW_SETTING } from '../auto-review'
import { agentContext, sendContext } from './agent-context'
import { applyFormat, enterInList, formatBar, formatKey, moveInBar, removeItemWithText } from './md-format'
import { parseRuns, runLimit, RUNS_KEY, type Runs } from '../run-state'
import { fillTemplate, parseTemplates, TEMPLATES_KEY, TEMPLATES_MAX, type Template } from '../templates'
import { goneParts, parseViews, TODAY_VIEW, VIEWS_KEY, VIEWS_MAX, withoutGone, type SavedView, type ViewFilters } from '../views'
import { oneAtATime, updatedFilters, viewInEffect, viewItems, viewNoteHtml, viewsMenuHtml, type ViewNote } from './views-view'
import { emptyQueue, parseQueue, QUEUE_KEY, QUEUE_RESUME_KEY, QUEUE_RESUME_SETTING, type Queue } from '../queue-state'
import { CLI_SETTING } from '../cli-setting'
import { DEFAULT_FOLDER_KEY, isConfigFile } from '../offers'
import { briefFiles, convertBrief, setupBrief } from '../convert'
import type { FolderSuggestion } from '../folders'
import {
  checkProjectName,
  cleanProjectName,
  folderOwner,
  isConnected,
  parseProjects,
  projectColors,
  projectInfos,
  projectRepos,
  PROJECTS_KEY,
  randomProjectColor,
  removeProject,
  renameTodos,
  repoOwner,
  type Project,
  type ProjectInfo
} from '../projects'
import { parseRefState, REFS_KEY, type RefState } from '../refs'
import { CONFLICTS_KEY, FOLDER_STATUS_KEY, parseConflicts, parseFolderStatuses, TODO_DIR, type Conflict, type FolderStatuses, type RefreshSummary } from '../todofile'
import { coalesceReload, readChunked } from '../store'
import { copyText } from './clipboard'
import { periodLabel, periodOf, reportHtml, reportMarkdown, type ReportEffort, type Span } from './report'
import { calendarHtml, dayName, monthName, monthOf, shiftMonth } from './calendar'
import { focusAfterMake, looseAgents, madeNote, NO_LISTED, parseLoose, type Listed } from './loose'
import { agentBrief, guideHtml, guideJump, shortcutsDialogHtml } from './guide'
import { lineBox, lineEndOffset } from './markdown'
import {
  agentItems,
  reviewerItems,
  agentName,
  clockOf,
  boardGroups,
  boardHintHtml,
  boardHtml,
  agentActionItems,
  detailsSessionsHtml,
  type FolderError,
  type AgentPanel,
  detailsStartHtml,
  detailsDatesHtml,
  detailsChecklistHtml,
  neighbours,
  stepperHtml,
  canNest,
  detailsBackHtml,
  detailsHtml,
  detailsLabelsHtml,
  detailsLinksHtml,
  detailsPriorityHtml,
  canStop, canWorktree, detailsRepeatHtml, repeatNote, waitNote,
  bareScope,
  detailsStatusHtml,
  dueTip,
  footHtml,
  drawerHtml,
  queueHtml,
  stillStale,
  nextStale,
  withoutStale,
  waitWhen,
  toolChangeShows,
  headerHtml,
  CONVERT_MENU,
  CONNECT_AGENT,
  CONNECT_FOLDER,
  CONNECT_PROJECT,
  CONNECT_REPO,
  COPY_PROMPT,
  NEW_PROJECT,
  OTHER_FOLDER,
  connectAgentItems,
  connectFolderFor,
  connectFolderItems,
  connectPageHtml,
  connectProjectFor,
  connectNewName,
  connectProjectItems,
  connectProjectPick,
  connectRepoFor,
  connectRepoItems,
  detailsFileHtml,
  detailsProblemHtml,
  conflictNoticeHtml,
  problemsBarHtml,
  refreshOf,
  listHtml,
  type LiveChips,
  listGroups,
  capLimit,
  PAGE_ROWS,
  parentItems,
  parentLinkHtml,
  markdownViewHtml,
  MANAGE_PROJECTS,
  newProjectHtml,
  pageNavHtml,
  paletteHtml,
  parseTagInput,
  filterNoteHtml,
  filterTriggerHtml,
  menuId,
  menuListHtml,
  menuOptionId,
  PRIORITY_NAME,
  priorityItems,
  priorityMenuHtml,
  dueMenuHtml,
  dueItems,
  sortItems,
  sortMenuHtml,
  rowActionItems,
  rowActionsMenu,
  termItems,
  termMenuHtml,
  toggleTerm,
  SORT_NAME,
  addedNoteHtml,
  reveal,
  rowPriorityItems,
  rowPriorityMenu,
  type Viewing,
  HEAD_MENU,
  doneBetween,
  scopeLabel,
  headItems,
  projectActions,
  projectMark,
  projectMenu,
  projectRowsHtml,
  projectsPageHtml,
  repoItems,
  scopeItems,
  scopePickerHtml,
  FOLLOW_WORKSPACE,
  parseUi,
  pickScope,
  recentItems,
  refChipHtml,
  runningItems,
  offersBarHtml,
  parseSuggestions,
  settingsHtml,
  type DataState,
  type NotifyTestState,
  keptText,
  refreshProblemText,
  subIssuesHtml,
  activityHtml,
  evidenceHtml,
  spentHtml,
  blocksHtml,
  tabsHtml,
  workspaceItems,
  codeFolderPlaceholder,
  type Agent,
  type Copied,
  type Layout,
  type MenuItem,
  type Offer,
  type PastSession,
  type ProblemEntry,
  type RunningAgent,
  type LiveAgents,
  type SendNote,
  type Ui,
  type Group,
  type WorkspaceOption,
  type StartWorktree,
  type RetryPanel,
  type RunPanel,
  startsWorktree
} from './view'
import { back, canBack, canForward, current, currentId, forward, LIST, previous, prune, push, replace, startHistory, type Entry, type History, type Page } from './history'
import { letterKey, slashSearch } from './keys'
import { FOCUS_FALLBACKS, focusClass, focusSelector, holdFocus, inMenu, leaveField, refocusOr, showView, VIEW_FALLBACKS, viewFocus, type FocusMark } from './focus'
import { holdRefused, openEdit, syncEditor, typedEdit, type EditState } from './editsync'
import { blockerItems, editWait, localInput, waitByHtml, waitRefusal, type WaitChange } from './wait-edit'
import { errorBannerHtml, failureHtml } from './failure'
import { esc } from './markdown'
import { dragMove, grabbed, keyMove } from './reorder'
import type { NotesNav } from './notes'
import { startPress, waitWhileOver } from './hold'
import { morphTo, repaint } from './paint'
import { navPane, type Pane } from './panes'
import { pendingDelete } from './pending-delete'
import { createAnnouncer } from './announcer'
import { commitFolder, escapeField, folderToConnect, openFolderField, typeFolder } from './connect-folder'
import { bulkItems, bulkPatchOf, bulkText, clearable, leftText, pickBarHtml, rangeOf, sendInParts } from './bulk'
import { removedScope, renamedScope, viewSettings } from './view-settings'
import { startSections } from './sections'
import { CLOCK_MS, showsTime, startClock } from './clock'
import { patiently, readEach, together } from './startup'
import { startLiveTools } from './livetools'
import { controlsOf, needsRead, NO_READING, parseSince, WORKING_LONG_MS, workingFor, type WorkingReading } from './working'
import { enteredRows, freedIds, keepEntering, waitingIds, type Entering } from './motion'
import { arrive, barShot, calm, depart, dotStates, exitGhost, measure, play, popChangedDots, prepareGrowBar, preparePlay, tokens, type KeyOf, type PlayOptions, type Shot } from './flip'
import { startSwipe, swipeArmed, swipeDirection, swipeProgress, swipeWheel, type Direction } from './swipe'

/** Links in typed text, and the first word that is not one. */
function linksFrom(text: string): { urls: string[]; bad: string | null } {
  const words = text.split(/\s+/).filter(Boolean)
  const urls = words.flatMap((word) => normalizeLink(word) ?? [])
  return { urls, bad: words.find((word) => !normalizeLink(word)) ?? null }
}

export type Mode = 'panel' | 'board'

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

/** Menus that float under a typed field, which keeps focus and handles its own keys. */
const fieldMenu = (name: string | undefined): boolean => name === 'project' || name === 'parent' || name === 'wait-by'
/** The details' pickers that list to-dos, by their field's id. */
const TODO_PICKERS: Record<string, string> = { 'd-parent-find': 'parent', 'd-wait-find': 'wait-by' }
const UI_KEY = 'ui'
/** `reports.tick`: the worker reads it by this name. */
const TICK_SETTING = 'reports.tick'

const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** `folders.offers`' answer, keeping only well-formed offers. */
function parseOffers(value: unknown): Offer[] {
  const list = fieldsOf(value).offers
  if (!Array.isArray(list)) return []
  return list.flatMap((item): Offer[] => {
    const o = fieldsOf(item)
    if (typeof o.repo !== 'string' || typeof o.folder !== 'string') return []
    return [{ repo: o.repo, folder: o.folder, project: typeof o.project === 'string' ? o.project : o.repo, source: o.source === 'default' ? 'default' : 'config' }]
  })
}

/** A to-do's file: its path, and whether it is an item of a list file. */
type FileRef = { path: string; list: boolean }

function parseWorkspaces(value: unknown): { workspaces: WorkspaceOption[]; focused: string | null } {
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
function focusedRow(value: unknown): { project: string | null } | null {
  const { workspaces, focused } = fieldsOf(value)
  const row = Array.isArray(workspaces) ? workspaces.map(fieldsOf).find((w) => typeof focused === 'string' && w.id === focused) : undefined
  return row ? { project: typeof row.project === 'string' && row.project ? row.project : null } : null
}

function parseRecent(value: unknown): PastSession[] {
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

type FolderInfo = { folder: (CodeFolder & { found?: boolean }) | null; workspaceId: string | null; worktree: StartWorktree | null }

const FOLDER_FROM = ['todo', 'parent', 'project', 'repo'] as const
const textOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

/** The `todos.folder` answer. */
function parseFolder(value: unknown): FolderInfo {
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
function parseFound(value: unknown): Record<string, boolean> {
  return Object.fromEntries(
    (Array.isArray(value) ? value : []).flatMap((item: unknown): [string, boolean][] => {
      const p = fieldsOf(item)
      return typeof p.name === 'string' && typeof p.codeFolderFound === 'boolean' ? [[p.name.toLowerCase(), p.codeFolderFound]] : []
    })
  )
}

/** The repos open in Orca, as `workspaces.list` names them (`project`), each once. */
function parseRepos(value: unknown): string[] {
  const list = fieldsOf(value).workspaces
  const names = (Array.isArray(list) ? list : []).flatMap((item: unknown): string[] => {
    const project = fieldsOf(item).project
    return typeof project === 'string' && project ? [project] : []
  })
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}

/** What a connect read, from its reply; missing counts are 0. */
function parseSummary(value: unknown): RefreshSummary {
  const s = fieldsOf(value)
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const errors = (Array.isArray(s.errors) ? s.errors : []).flatMap((e: unknown) => {
    const f = fieldsOf(e)
    return typeof f.file === 'string' && typeof f.error === 'string' ? [{ file: f.file, error: f.error }] : []
  })
  return { added: num(s.added), updated: num(s.updated), removed: num(s.removed), errors }
}

/** The worker's `agents.tools`: terminal id to a tool name; anything else is dropped. */
function parseToolsNow(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''))
}

/** The worker's `agents.live`; null when malformed, which drops nothing (as a failed list). */
function parseLive(value: unknown): LiveAgents | null {
  const r = fieldsOf(value)
  if (!Array.isArray(r.terminals) || !Array.isArray(r.failed)) return null
  const strings = (v: unknown[]): string[] => v.filter((s): s is string => typeof s === 'string')
  return { terminals: strings(r.terminals), failed: strings(r.failed) }
}

function parseRunning(value: unknown): RunningAgent[] {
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

const parsePriority = (v: unknown): PriorityFilter =>
  v === 'high' || v === 'med' || v === 'low' || v === 'none' ? v : 'any'

/** What layout motion follows in the list and the board: rows and cards by to-do, group headers and columns by status. */
const ITEMS = '[data-drag-id], .group, .column'
const itemKey: KeyOf = (el) => {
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
const BLOCKS = '.composer, .toolbar, .board-bar, #add-note, #filter-note, #view-note, #list, #board, #foot, #sections'
const blockKey: KeyOf = (el) => el.id || ['composer', 'toolbar', 'board-bar'].find((c) => el.classList.contains(c)) || null

function element<T extends HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error(`page markup is missing ${selector}`)
  return found
}

const isTextField = (v: unknown): v is TextField => v === 'description' || v === 'notes'

/** Typing goes to inputs, textareas and the markdown editor. */
const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)

/**
 * Requests that change no to-do: they read, or say what is held. Any other one is sent after a held bulk edit or tick, or
 * that would land on top of what was done next.
 */
const NO_SETTLE: ReadonlySet<string> = new Set(['data.exports', 'effort.all', 'notify.test', 'todos.evidence', 'todos.image', 'todos.openImage', 'agents.live','agents.running', 'agents.tools', 'folders.default', 'folders.offers', 'projects.folders', 'projects.list', 'runs.deleting', 'runs.kept', 'runs.ticking', 'runs.unticked', 'sessions.recent', 'todos.activity', 'todos.folder', 'todos.get', 'workspaces.list'])

/** The requests that list to-do ids: thousands of them do not fit one message, so they go in parts, answered as one. */
const PARTED: ReadonlySet<string> = new Set(['todos.bulk', 'runs.deleting', 'runs.kept', 'runs.ticking', 'runs.unticked'])

/** Orca's bridge as the app uses it, running `first` before every request that is not one of `NO_SETTLE`, and asking a refused read again. */
function sendingAfter(first: () => void): typeof globalThis.orca {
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
    // With no key it reads every setting, so the arguments go through as they came.
    settings: { ...host.settings, get: ((...args: [string]) => patiently(() => host.settings.get(...args))) as typeof host.settings.get },
    shell: host.shell
  }
}

/** No wheel events for this long: the fingers rest or have lifted without momentum (see the swipe handler). */
const SWIPE_IDLE_MS = 300
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Whether something under the pointer can still scroll horizontally that way; then the swipe is its. */
function scrollsAlong(target: EventTarget | null, sign: number): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue
    const overflow = getComputedStyle(el).overflowX
    const scrollable = el === document.scrollingElement ? overflow !== 'hidden' && overflow !== 'clip' : overflow === 'auto' || overflow === 'scroll'
    if (scrollable && (sign < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1)) return true
  }
  return false
}

/** `notes`: the panel's Notes pane, whose own back and forward get the swipes, keys and mouse buttons aimed at it. */
export function startApp(mode: Mode, notes?: NotesNav): void {
  /** Sends a held bulk edit now; set once the holding starts. */
  let settle = (): void => {}
  const orca = sendingAfter(() => settle())
  const head = element('#head')
  const errorBar = element('#error')
  /** The failure the bar shows, and what its Retry button sends again. */
  let failed: { error: unknown; fallback: string } | null = null
  let retry: (() => void) | null = null
  const detailsView = element('#details-view')
  const addInput = element<HTMLInputElement>('#add')
  const searchRow = element('#search-row')
  const searchInput = element<HTMLInputElement>('#search')
  const priorityMenu = element('#priority-menu')
  const viewNoteBox = element('#view-note')
  const filterNote = element('#filter-note')
  const addNote = element('#add-note')
  const board = element('#board')
  const boardHint = element('#board-hint')
  const boardProblems = document.querySelector<HTMLElement>('#board-problems')
  const undoBar = element('#todo-undo')
  const undoButton = undoBar.querySelector<HTMLButtonElement>('[data-undo-delete]')
  const confirmDialog = document.querySelector<HTMLDialogElement>('#confirm-dialog')
  const keysDialog = document.querySelector<HTMLDialogElement>('#keys-dialog')
  /** Whether the narrow-screen collapsible filter tray is open. */
  let filtersOpen = false
  // Light-dismiss fallback for browsers without native <dialog closedby="any">.
  if (keysDialog && !('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e: PointerEvent, d: HTMLDialogElement): boolean => {
      const r = d.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    let pressedPointer: number | null = null
    keysDialog.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.isPrimary === false) return
      pressedPointer = outside(e, keysDialog) ? e.pointerId : null
    })
    keysDialog.addEventListener('pointerup', (e) => {
      const matched = pressedPointer !== null && e.pointerId === pressedPointer
      if (matched) pressedPointer = null
      if (matched && outside(e, keysDialog)) keysDialog.close()
    })
    keysDialog.addEventListener('pointercancel', (e) => {
      if (e.pointerId === pressedPointer) pressedPointer = null
    })
    keysDialog.addEventListener('close', () => {
      pressedPointer = null
    })
    window.addEventListener('blur', () => {
      pressedPointer = null
    })
  }
  // Panel only.
  const listView = document.querySelector<HTMLElement>('#list-view')
  const tabs = document.querySelector<HTMLElement>('#tabs')
  const list = document.querySelector<HTMLElement>('#list')
  const foot = document.querySelector<HTMLElement>('#foot')
  // Board tab only.
  const scrim = document.querySelector<HTMLElement>('#scrim')
  // Panel only: the sections pinned under the list.
  const sectionsBox = document.querySelector<HTMLElement>('#sections')
  const top = document.querySelector<HTMLElement>('#top')
  const app = document.querySelector<HTMLElement>('main.app')
  // Panel only: bulk edit.
  const pickStart = document.querySelector<HTMLElement>('#pick-start')
  const pickBox = document.querySelector<HTMLElement>('#pick')
  const pickBar = document.querySelector<HTMLElement>('#pick-bar')
  const pickDateRow = document.querySelector<HTMLElement>('#pick-date-row')
  const pickDate = document.querySelector<HTMLInputElement>('#pick-date')
  const sections = sectionsBox && list && top ? startSections(sectionsBox, list, top, document.querySelector<HTMLElement>('#notes'), () => render()) : null

  let todos: Todo[] = []
  let colors: Record<string, TagColor> = {}
  let ui: Ui = parseUi(null)
  let query = ''
  /** Not persisted; resets on a new focus. */
  let priority: PriorityFilter = 'any'
  /** Not persisted either. */
  let due: DueFilter = 'any'
  let views: SavedView[] = []
  /** The id of the view last applied or saved here: what Update, Rename and Delete act on. */
  let appliedView = ''
  let viewNote: ViewNote | null = null
  /** What a view applied before the followed workspace was listed still has to say; its filters stay until then. */
  let followSay: (() => void) | null = null
  const sendName = oneAtATime()
  const sendUndo = oneAtATime()
  const sendViewRemove = oneAtATime()
  const narrow = (): Narrow => ({ priority, due, sort: ui.sort })
  const sortedSaid = (): string => `Sorted by ${SORT_NAME[ui.sort].toLowerCase()}. Choose Manual order under Sort to reorder.`
  /** A new to-do that landed out of view, until it shows. */
  let landed: Todo | null = null
  /** The Standup report's day or week, and how many before the current one it shows (0 or less). */
  let report: { span: Span; offset: number } = { span: 'day', offset: 0 }
  /** The Calendar page: the month on show (`YYYY-MM`) and the day picked in it. */
  let calendar: { month: string; day: string | null } = { month: monthOf(Date.now()), day: null }
  /** The open menu and its keyboard-highlighted item. */
  let menu: { name: string; active: number } | null = null
  let searching = false
  /** The animation frame waiting to draw the search results (0: none). */
  let searchFrame = 0
  /** Follows the current view of `history`. */
  let selectedId: string | null = null
  /** Back/forward through the list and details views. */
  let history: History = startHistory()
  let confirmingClear = false
  let confirmingDeleteAll = false
  let paletteTag: string | null = null
  let editing: TextField | null = null
  let caretLine: number | null = null
  /** The text the open description or notes editor started from, or was last synced or saved to; only text typed past it is sent (editsync.ts). */
  let editBase = ''
  /** Description and notes texts the save refused, by to-do and field, until one saves. */
  const refusedEdits = new Map<string, EditState>()
  /** The same for the title field: what it last matched in storage. */
  let titleBase = ''
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  /** In-flight writes; storage echoes wait for them. */
  let pending = 0
  let staleWhilePending = false
  /** The Agent section's lists, loaded per details opening; null while loading. */
  let workspaceList: { workspaces: WorkspaceOption[]; focused: string | null } | null = null
  let recent: PastSession[] | null = null
  /** The focused workspace (see `workspaceKey`), undefined until Orca names it; `followed` is its row once listed, while following. */
  let focusKey: string | null | undefined
  let followed: { key: string | null; row: { project: string | null } | null } | null = null
  /** The picked Start workspace; the one holding the code folder, else the focused one, until then. */
  let startIn: string | null = null
  /** Where Start's agent works, for the to-do as `folderFor` stamps it; null while loading. */
  let folderInfo: FolderInfo | null = null
  let folderFor: string | null = null
  /** The stamp `folderInfo` answers: until it is the open to-do's, the workspace to start in is not known. */
  let folderAnswered: string | null = null
  /** Rises with each New worktree click, so a `todos.folder` answer asked before it does not undo it. */
  let worktreeClicks = 0
  /** Lower-case project → whether its code folder is found on this computer. */
  let codeFound: Record<string, boolean> = {}
  /** The to-dos whose agent is being started: each holds back its own Start only. */
  const startingIds = new Set<string>()
/** The to-dos whose reply, and the checklist lines whose sub-issue, are being sent. */
const replying = new Set<string>()
/** Replies written and not sent yet, by to-do id: another to-do opened in between does not lose them. */
const replyDrafts = new Map<string, string>()
const promotions = new Set<string>()
/** Where the right-click was that opened the menu `name`. */
let menuAt: { name: string; x: number; y: number } | null = null
  /** Drops answers meant for an earlier details opening. */
  let agentLoads = 0
  /** The Send menu's agents, loaded each time it opens; null while loading. */
  let running: RunningAgent[] | null = null
  let runningError: string | null = null
  /** The to-dos being sent to a running agent. */
  const sendingIds = new Set<string>()
  const duplicatingIds = new Set<string>()
  const movingFileIds = new Set<string>()
  const stoppingKeys = new Set<string>()
  const stoppingRuns = new Set<string>()
  const makingList = new Set<string>()
  const attachingCounts = new Map<string, number>()
  let queueBusy: 'start' | 'pause' | null = null
  let splittingId: string | null = null
  let reviewingId: string | null = null
  /** The reviewer the user picked, by to-do id, in memory only (gone when the panel reloads); a to-do without one: the suggestion. */
  /** Settings: whether the list of agents to show is open. */
  let agentsOpen = false
  let agentFilter = ''
  const reviewPicks = new Map<string, string>()
  /** The agent the user picked to retry a to-do with, by to-do id, in memory only; none: the plan's default. */
  const retryPicks = new Map<string, string>()
  /** The to-dos a retry is starting for, and the retry whose warning is up (the session it was asked for and the agent). */
  const retryingIds = new Set<string>()
  let confirmingRetry: { id: string; key: string; agent: string } | null = null
  /** The session whose Stop asks first: closing its terminal cannot be taken back. */
  let confirmingStop: { id: string; key: string } | null = null
  /** A typed folder that cannot be used, by its field: it stays there with why under it, until it is fixed or Escape. */
  const badFolders = new Map<string, FolderError>()
  /** A project check command whose save was refused, by project name, kept across reload rollback. */
  const badChecks = new Map<string, string>()
  let fleshingId: string | null = null
  let triagingId: string | null = null
  /** The workspaces as last read, kept when a details opening clears `workspaceList`, so the Notes pane can always ask. */
  let knownList: { workspaces: WorkspaceOption[]; focused: string | null } | null = null
  // The Notes pane asks which agent and workspace Start would use; none while Agent reports are off.
  const noteWorkspace = (): string | null => {
    const ids = knownList?.workspaces.map((w) => w.id) ?? []
    return startWorkspace() ?? (knownList?.focused && ids.includes(knownList.focused) ? knownList.focused : (ids[0] ?? null))
  }
  agentContext.get = () => {
    const workspaceId = noteWorkspace()
    return reportsEnabled && workspaceId ? { agent: ui.agent, workspaceId } : null
  }
  sendContext.get = () => {
    const id = noteWorkspace()
    const found = knownList?.workspaces.find((w) => w.id === id)
    return {
      agents: shownAgents(ui.agents),
      workspace: found ? { id: found.id, name: found.name } : null,
      running: () => orca.plugin.request('agents.running').then(parseRunning)
    }
  }
  /** What Triage with agent suggested, by to-do id, as the worker stored it. */
  let triaged: Suggestions = {}
  /** The last send's outcome, a quiet line that fades. */
  let sendNote: SendNote | null = null
  /** Each parent's latest run of steps, as the worker stored it. */
  let runs: Runs = {}
  /** The queue as the worker stored it. */
  let queue: Queue = emptyQueue()
  /** When the paused queue resumes by itself, as the worker stored it. */
  let resumeAt: number | null = null
  let resumeEnabled = false
  /** Your saved prompt templates. */
  let templates: Template[] = []
  /** What the Run steps confirm line asks for; it goes when what it names changes. */
  let confirmingRun: { id: string; agent: string; workspaceId: string; limit: number } | null = null
  let runningAsk: string | null = null
  let noteTimer: ReturnType<typeof setTimeout> | undefined
  /** The project (lower-case) whose todo.txt import runs or just finished; `importFile` while running. */
  let importFor: string | null = null
  let importFile: string | null = null
  /** Copy feedback in the details. */
  let copied: { what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report'; result: Copied } | null = null
  let copiedTimer: ReturnType<typeof setTimeout> | undefined
  /** Each connected folder's last read, by lower-case project. */
  let statuses: FolderStatuses = {}
  /** Dandori edits the write pass skipped because their file changed outside, by to-do id. */
  let conflicts: Record<string, Conflict> = {}
  /** The problems bar lists its lines. */
  let problemsShown = false
  let refreshing = false
  /** The open to-do's file, asked once per id and ref (which name the file). */
  let todoFile: { id: string; ref: string; file: Promise<FileRef | null> } | null = null
  /** `notes.enabled`, shown on the Settings page. */
  let notesEnabled = true
  /** `notifications.enabled`, shown on the Settings page. */
  let notifyEnabled = true
  let notifyTest: NotifyTestState = 'idle'
  let notifyTestRun = 0
  /** `reports.enabled`, shown on the Settings page; as the worker reads it, a missing value is off. */
  let reportsEnabled = true
  /** `cli.enabled`, shown on the Settings page: off by default, so a missing value is off. */
  let cliEnabled = false
  let tickEnabled = true
  let gateEnabled = false
  let reviewEnabled = false
  let dataView: DataState = {}
  /** The command that runs this install's CLI, from the worker. */
  let cliCommand: string | null = null
  /** Project records: colours, linked repos, and the projects without to-dos. */
  let projects: Project[] = []
  /** Until then, an empty `projects` says nothing about what was removed. */
  let projectsRead = false
  /** Stored per-project prefixes and their next numbers, for the Prefix rows. */
  let refState: RefState = { prefixes: {}, next: {} }
  /** Why a Prefix row's last save was refused, by lower-case project. */
  let prefixErrors: Record<string, string> = {}
  /** What the open Prefix field holds: typed or refused, so a redraw does not put the stored one back. */
  let prefixDraft: string | null = null
  /** True while Enter's blur saves the field: a refusal then gives the focus back. */
  let prefixEntered = false
  /** The repos open in Orca, for a project's Repository menu; null until loaded. */
  let repos: string[] | null = null
  let reposError: string | null = null
  /** Manage projects: the open row menu shows its Repository list. */
  let repoMenu = false
  /** The Connect page: the picks (null for the prefill), its inline fields, the request running and what Connect read. */
  let connectPage: {
    /** The project the page was opened for (or the focused one). */
    opened: string | null
    project: string | null
    naming: boolean
    repo: string | null
    folder: string | null
    otherField: boolean
    /** The pick before Other folder… opened, which Escape puts back. */
    folderBefore?: string | null
    busy: 'connect' | 'setup' | null
    /** Which opening of the page this is: a slow reply for an earlier one leaves this one alone. */
    token: number
    result: { read: RefreshSummary; written: number } | null
  } | null = null
  let connectToken = 0
  /** The folder scan of one repo (for one project); `list` null while scanning, `error` once it failed. */
  let folderScan: { key: string; list: FolderSuggestion[] | null; error: string | null } | null = null
  /** The Guide section to scroll to once it shows. */
  let guideSection: string | null = null
  /** The open to-do's file, once known; null for one kept only in Dandori. */
  let shownFile: { id: string; file: FileRef | null } | null = null
  /** Repos whose declared or default folder can be connected; the panel's offers bar. */
  let offers: Offer[] = []
  let offersBusy = false
  /** Drops offers answers older than the last ask. */
  let offerLoads = 0
  /** `folders.default`, shown on the Settings page. */
  let defaultFolder: string | null = null
  let defaultFolderSaved = false
  let defaultFolderSavedRun = 0
  let defaultFolderSavedTimer: ReturnType<typeof setTimeout> | undefined
  /** The lower-case project showing its files to convert. */
  let problemsOpen: string | null = null
  let convertSending = false
  /** Lower-case names of the project being renamed, showing its prefix editor, palette, or asking to be deleted. */
  let renaming: string | null = null
  let prefixing: string | null = null
  let projectPalette: string | null = null
  let confirmingProject: string | null = null
  /** The colour of the new project being named, or null when + New project shows. */
  let adding: TagColor | null = null
  /** To-dos just ticked done, still shown under the status and at the place they had (see `toggle`). */
  const leaving = new Map<string, { status: Status; order: number; held?: boolean; gone?: boolean }>()
  /** Agents now: terminals agents.list no longer showed when the panel opened, at `staleSince` (the worker's open tools are `liveTools`). */
  let staleAgents: ReadonlySet<string> = new Set()
  /** The terminals one answer missed, and which answer (see `nextStale`). */
  let staleMissed: ReadonlyMap<string, number> = new Map()
  let staleSince = 0
  /** The stale terminals, less those a session has changed on since the reconcile (an agent relaunched there). */
  const stale = (): ReadonlySet<string> => (staleAgents = stillStale(staleAgents, todos, staleSince))
  /** Since when the working agents have worked, as last read (`readLive`); never stored. */
  let working: WorkingReading = NO_READING
  /** What the rows' and cards' agent chips say their state from. */
  const chips = (): LiveChips => ({ working, stale: stale(), tools: liveTools.now() })
  /** The terminals whose chip says stuck: a change in these redraws the rows and cards, not the sections alone. */
  const stuckNow = (): string =>
    linkedSessions(todos)
      .filter((s) => (workingFor(s, working, Date.now()) ?? 0) >= WORKING_LONG_MS)
      .map((s) => s.terminalId)
      .join()
  const boardWorking = (): boolean => !!board && !board.hidden && board.querySelector('.session-chip[data-working]') !== null
  /** The agents Orca listed at the last read, for "Not on a to-do"; never stored. */
  let listed: Listed = NO_LISTED
  /** An agent on no to-do changed since the last read was asked: read at the next draw of the sections. */
  let liveDirty = false
  /** The terminals an open to-do held at the last draw: one freed (unlinked, deleted, ticked) may need a new read. */
  let held: readonly string[] = []
  /** Terminals whose to-do is being made, so a second click sends nothing. */
  const making = new Set<string>()
  let liveAsked = 0
  let liveBusy = false
  let reconciled = false
  /** The Agents now rows of the last draw; null before the first, so opening the panel animates none. */
  let agentRowsBefore: Set<string> | null = null
  const entering: Entering = new Map()
  const leaveTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** The selected to-dos; null outside selection. Never one whose row is not drawn (`drawPicks`). */
  let picked: Set<string> | null = null
  /** The row a Shift+click or Shift+Space range starts from. */
  let anchor: string | null = null
  /** Said after the count when a pick changed nothing. */
  let pickNote = ''

  const findTodo = (id: string | null | undefined): Todo | undefined => todos.find((t) => t.id === id)
  const selected = (): Todo | undefined => findTodo(selectedId)

  /** Last HTML per region, so unchanged regions are left alone. */
  const drawn = new WeakMap<HTMLElement, string>()
  /**
   * While render records (motion on), where the list's and board's rows and cards stood just before each was redrawn, for those
   * shown when render began. A region whose HTML did not change is neither redrawn nor measured.
   */
  let shots: { from: ReadonlySet<HTMLElement>; taken: Map<HTMLElement, Shot | null> } | null = null
  /** A region pressed on is redrawn once the pointer lets go: replaced under it, the press would be no click. */
  const press = startPress(document, () => render())
  // Window blur only: a capture listener on the document would also hear the blur a press itself causes.
  window.addEventListener('blur', () => press.release())
  window.addEventListener('blur', () => {
    cancelSwipe()
    endDrag()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      cancelSwipe()
      endDrag()
    }
  })
  function paint(el: HTMLElement, html: string): void {
    if (drawn.get(el) === html || press.holds(el)) return
    if (shots?.from.has(el)) shots.taken.set(el, measure(el, ITEMS, itemKey))
    // The redraw replaces the focused control: its copy takes the focus, which would else fall to the page (WCAG 2.4.3).
    const active = document.activeElement
    const held = active instanceof HTMLElement && el.contains(active) ? holdFocus(markOf(active), active, shownAll) : null
    repaint(el, html)
    drawn.set(el, html)
    if (held && document.hasFocus() && (!document.activeElement || document.activeElement === document.body)) refocusOr(held, shownAll)?.focus({ preventScroll: true })
  }

  /** The scope in effect: the one the open workspace gives while following, else the one picked. */
  const scopeNow = (): Scope => (ui.follow ? followScope(followed?.row, projects, todos) : ui.scope)
  const scoped = (scope = scopeNow()): Todo[] => {
    const repoOf = projectRepos(projects)
    return todos.filter((t) => matchesScope(t, scope, repoOf))
  }
  const page = (): Page | null => {
    const { kind } = current(history)
    return kind === 'settings' || kind === 'projects' || kind === 'guide' || kind === 'connect' || kind === 'report' || kind === 'calendar' ? kind : null
  }

  const layoutNow = (): Layout => (mode === 'panel' ? ui.layout : ui.tabLayout)
  const listFilter = (): Filter => (layoutNow() === 'board' ? 'all' : ui.filter)
  /** The list's grouping, for the Sort menu; none on the board, whose columns are the statuses. */
  const listGrouping = (): Group | undefined => (layoutNow() === 'board' || listFilter() === 'waiting' ? undefined : (ui.group ?? 'status'))
  const byProject = (): boolean => listGrouping() === 'project'
  const projectInput = (): HTMLInputElement | null => detailsView.querySelector<HTMLInputElement>('#d-project')

  /** What to change so `todo` shows in the list or board; null when it shows. */
  const hiddenBy = (todo: Todo): Partial<Viewing> | null => reveal(todo, { scope: scopeNow(), filter: listFilter(), query, priority, due }, projectRepos(projects))

  /** A to-do just added that this view does not show gets the note above the list. */
  function noteLanded(result: unknown): void {
    const [todo] = parseTodos([result])
    landed = todo && (hiddenBy(todo) || capped(todo)) ? todo : null
    if (!landed) return
    announce(`Added ${landed.ref || landed.title} to ${STATUS_NAME[landed.status]}, not in this view.`)
    render()
  }

  /** The note's Show: changes only what hides the new to-do, then focuses it. */
  function showAdded(): void {
    const todo = landed && (findTodo(landed.id) ?? landed)
    const change = todo && hiddenBy(todo)
    landed = null
    if (change?.priority) priority = change.priority
    if (change?.due) due = change.due
    if (change?.query !== undefined) openSearch(false)
    const next: Partial<Ui> = {}
    // Another scope than the followed workspace's is picked by hand: following stops.
    if (change?.scope) Object.assign(next, { scope: change.scope, follow: false })
    if (change?.filter) next.filter = change.filter
    saveUi(next)
    if (todo && uncap(todo.id)) render()
    const item = todo ? itemOf(todo.id) : null
    ;(item?.querySelector<HTMLElement>('.title') ?? item ?? addInput).focus()
  }

  /** The agent to review `todo`: the user's pick, else another agent than its builder (or another seen/enabled agent when no builder is recorded). */
  function reviewerOf(todo: Todo): { choice: AgentChoice; chosen: boolean } {
    const builder = builderOf(todo.sessions)
    const pick = reviewPicks.get(todo.id)
    if (pick) return { choice: chosenReviewer(builder, pick), chosen: true }
    const seen = agentsSeen()
    const suggested = suggestReviewer({ builder, picked: ui.agentPicked ? ui.agent : null, seen })
    if (!builder && suggested.agent === ui.agent) {
      const alt = seen.find((a) => a !== ui.agent) ?? (ui.agents ?? AGENTS).find((a) => a !== ui.agent)
      if (alt) return { choice: { agent: alt, builder: null, differs: false, source: seen.includes(alt) ? 'seen' : 'picker' }, chosen: false }
    }
    return { choice: suggested, chosen: false }
  }

  /** What Retry with another agent would do on `todo`: null unless its newest session is stopped and it is not Done (or the workspace list has not loaded). */
  function retryOf(todo: Todo): RetryPlan | null {
    if (!workspaceList) return null
    return retryPlan({
      sessions: todo.sessions,
      seen: agentsSeen(),
      workspaceIds: workspaceList.workspaces.map((w) => w.id),
      picked: retryPicks.get(todo.id),
      fallback: ui.agent,
      done: isDone(todo),
      gone: stale(),
      now: Date.now(),
      name: agentName,
      clock: clockOf
    })
  }

  /** The agents on every to-do's linked sessions, and on the past sessions the Link menu has listed (`recent`, once it was opened). */
  function agentsSeen(): string[] {
    const sightings: Sighting[] = [...todos.flatMap((t) => t.sessions).filter(reachedAgent), ...(recent ?? []).map((r) => ({ agent: r.agent, at: r.updatedAt }))]
    return seenAgents(sightings)
  }

  /** A pick is dropped when its to-do is gone or its agent is neither a built-in agent nor seen any more. */
  function pruneReviewPicks(): void {
    // The retry picks go the same way.
    if (retryPicks.size) {
      const kept = new Set(todos.map((t) => t.id))
      const known = agentsSeen()
      for (const [id, agent] of retryPicks) if (!kept.has(id) || !((ui.agents ?? AGENTS).some((a) => a === agent) || isSeen(known, agent))) retryPicks.delete(id)
    }
    if (reviewPicks.size === 0) return
    const ids = new Set(todos.map((t) => t.id))
    const seen = agentsSeen()
    for (const [id, agent] of reviewPicks) if (!ids.has(id) || !((ui.agents ?? AGENTS).some((a) => a === agent) || isSeen(seen, agent))) reviewPicks.delete(id)
  }

  function menuOf(name: string): { items: MenuItem[]; current: string; empty?: string } {
    if (name === 'agent-actions') {
      const todo = selected()
      return { items: todo ? agentActionItems(todo, agentPanelOf(todo)) : [], current: '' }
    }
    if (name === 'reviewer') {
      const todo = selected()
      const agent = todo ? reviewerOf(todo).choice.agent : null
      return { items: reviewerItems(agent, ui.agents), current: agent ?? '' }
    }
    if (name === 'retry-agent') {
      const todo = selected()
      const agent = (todo ? retryOf(todo)?.agent : null) ?? null
      return { items: reviewerItems(agent, ui.agents), current: agent ?? '' }
    }
    if (name.startsWith('pick:')) return { items: bulkItems(name, todos, projects), current: '' }
    if (name === 'scope') return { items: scopeItems(todos, scopeNow(), projects), current: ui.follow ? FOLLOW_WORKSPACE : ui.scope }
    // The same items the menu draws, so the arrow keys walk them.
    if (name === 'priority') return { items: priorityItems(inMenus(), listFilter()), current: priority }
    if (name === 'due-filter') return { items: dueItems(inMenus(), listFilter()), current: due }
    if (name === 'sort') return { items: sortItems(listGrouping()), current: ui.sort }
    if (name === 'terms') return { items: termItems(inTab(), listFilter(), query), current: '' }
    if (name === 'views') return { items: viewItems(views, viewNow(), appliedView, layoutNow() === 'board'), current: viewInEffectNow() }
    if (name === HEAD_MENU) return { items: headItems(ui.appearance, refreshOf(projects, refreshing)), current: '' }
    if (name.startsWith('row:')) {
      const id = name.slice('row:'.length)
      return { items: rowActionItems(findTodo(id), undefined, rowMoveOf(id)), current: '' }
    }
    if (name.startsWith('prio:')) return { items: rowPriorityItems(), current: findTodo(name.slice('prio:'.length))?.priority ?? 'none' }
    if (name === 'link-session') {
      const todo = selected()
      return { items: todo ? recentItems(todo, recent ?? [], Date.now()) : [], current: '' }
    }
    if (name === 'send-session') return { items: runningItems(running ?? []), current: '' }
    if (name === 'parent') {
      const todo = selected()
      const typed = detailsView.querySelector<HTMLInputElement>('#d-parent-find')?.value ?? ''
      return { items: todo ? parentItems(todos, todo, typed) : [], current: '' }
    }
    if (name === CONNECT_PROJECT) return { items: connectProjectItems(projects), current: connectPicks().p?.name ?? '' }
    if (name === CONNECT_REPO) {
      const { p, repo } = connectPicks()
      return { items: connectRepoItems(repos ?? [], p, projects), current: repo ?? '' }
    }
    if (name === CONNECT_FOLDER) {
      const { p, repo, folder, list } = connectPicks()
      return { items: connectFolderItems(list, folder, p, repo, projects), current: folder ?? '' }
    }
    if (name === CONNECT_AGENT) return { items: connectAgentItems(running ?? []), current: '' }
    if (name.startsWith('proj:')) {
      const p = projects.find((r) => projectMenu(r.name) === name)
      if (!p) return { items: [], current: '' }
      return repoMenu ? { items: repoItems(p, repos, projects), current: `repo:${p.repo ?? ''}` } : { items: projectActions(p), current: '' }
    }
    if (name === 'wait-by') {
      const todo = selected()
      const typed = detailsView.querySelector<HTMLInputElement>('#d-wait-find')?.value ?? ''
      return { items: todo ? blockerItems(todos, todo.id, typed) : [], current: '' }
    }
    if (name === 'agent') return { items: agentItems(ui.agents), current: ui.agent }
    if (name === 'workspace') return { items: workspaceItems(folderPending() ? [] : (workspaceList?.workspaces ?? [])), current: startWorkspace() ?? '' }
    if (name === CONVERT_MENU) return { items: runningItems(running ?? []), current: '' }
    if (name === 'project') {
      // Project suggestions, narrowed by what is typed.
      const typed = (projectInput()?.value ?? '').trim().toLowerCase()
      const items = scopesOf(todos, projects)
        .projects.filter((p) => p.name.toLowerCase().includes(typed))
        .map((p) => ({ value: p.name, label: p.name }))
      return { items, current: selected()?.project ?? '' }
    }
    return { items: [], current: '' }
  }

  /**
   * One per-minute redraw keeps the countdowns on timed waits true, Agents now's time on task current, and rolls Done today over at
   * local midnight; it runs only while the page is visible and the list shows a countdown or a due date, a pinned section shows a row, or a page that names today is open.
   * The board and the open to-do count the same as the list.
   */
  const clock = startClock({
    page: document,
    wanted: () =>
      boardWorking() ||
      page() === 'calendar' ||
      page() === 'report' ||
      showsTime(list, board, detailsView) ||
      (!!listView && !listView.hidden && !!sectionsBox && !sectionsBox.hidden && sectionsBox.querySelector('.dn-row, .ag-row') !== null),
    // A redraw mid-drag would strip the drag's marks.
    busy: () => dragId !== null,
    tick: () => {
      // Asked before the redraw, which drops rows from a reading that grew old while the panel was hidden.
      const agents = !!sectionsBox?.querySelector('.ag-chip.is-working, .lo-row') || boardWorking()
      render()
      // Time working and the agents on no to-do are read again each minute, so one that is gone or has stopped shows none.
      if (agents) readLive()
    }
  })

  /** The worker's open tool by terminal (agents.tools): a post repaints Agents now alone, or the board's cards, only for one it shows, never mid-drag. */
  const liveTools = startLiveTools({
    shows: (before, after) => toolChangeShows(scoped(), stale(), before, after, !board.hidden),
    busy: () => dragId !== null,
    paint: () => (board.hidden ? drawSections() : render())
  })

  /** The to-dos waiting at the last render; a row whose wait has cleared since glows once. */
  let waitedBefore = new Set<string>()

  /** Set by a drop: the card glides from under the pointer into its slot on the next render. */
  let landing: PlayOptions['landing'] = null
  /** Rows and cards (by item key) that arrive with a settle on the next render: a done one reaching Done, a dropped one. */
  const settling = new Set<string>()

  /** The scope, filters and layout last drawn; null before the first draw. */
  let viewingDrawn: string | null = null
  /** Suppresses re-entrant renders from synchronous focusout handlers while showNext() leaves a view. */
  let leavingView = false
  /** Pending rAF handle for batched keystroke renders (`render(true)`). */
  let typingRenderFrame = 0

  function scheduleTypingRender(): void {
    if (typingRenderFrame) return
    typingRenderFrame = requestAnimationFrame(() => {
      typingRenderFrame = 0
      render(true)
    })
  }

  /**
   * Draws, then plays what changed: rows and cards glide to their new places, the blocks under an opening search row or error bar
   * glide down, the progress bar grows and a changed agent dot pops. Positions are read before and after the draw; only a region
   * under a pressed pointer is held back (`paint`).
   */
  function render(typing = false): void {
    pruneReviewPicks()
    if (leavingView) return
    if (typingRenderFrame) {
      cancelAnimationFrame(typingRenderFrame)
      typingRenderFrame = 0
    }
    // Deleted to-dos leave the history; an open one goes back to the view before it.
    const live = prune(history, (id) => Boolean(findTodo(id)))
    if (live !== history) return navigate(live)
    const viewing = `${scopeNow()}|${listFilter()}|${priority}|${due}|${layoutNow()}`
    // Another scope, filter or layout is another view of the same to-dos, not a change to them: it shows at once, nothing moves.
    const switched = viewingDrawn !== null && viewingDrawn !== viewing
    viewingDrawn = viewing
    if (switched) {
      agentRowsBefore = null
      landing = null
      settling.clear()
    }
    if ((typing || switched) && !calm()) {
      // Typing in the search box: the rows change on every key, so nothing glides (a drop point or settle asked for stays queued).
      draw()
      clock.sync()
      glowFreed()
      return
    }
    if (calm()) {
      // Nothing plays, so a drop point or a settle asked for now must not wait for motion to come back on.
      landing = null
      settling.clear()
      draw()
      clock.sync()
      glowFreed()
      return
    }
    const blocks = measure(app, BLOCKS, blockKey)
    const regions = [list, board].filter((el): el is HTMLElement => el !== null && !el.hidden && el.getClientRects().length > 0)
    // Nothing was drawn yet (the panel just opened and its to-dos were still loading): the first view appears in place.
    const first = !regions.some((el) => el.querySelector(ITEMS) !== null)
    const bar = barShot(head.querySelector<HTMLElement>('.bar'))
    const dots = dotStates(document)
    shots = { from: new Set(regions), taken: new Map() }
    const { taken } = shots
    try {
      draw()
    } finally {
      shots = null
    }
    clock.sync()
    const options: PlayOptions = { landing, settle: new Set(settling) }
    landing = null
    settling.clear()
    if (first) {
      glowFreed()
      return
    }
    // Batch all after-rect reads before any FLIP ghost appends, .is-landing writes, or animation starts.
    const commits: Array<() => void> = []
    const commitBlocks = preparePlay(blocks, app, BLOCKS, blockKey)
    if (commitBlocks) commits.push(commitBlocks)
    for (const [el, shot] of taken) {
      const commitRegion = preparePlay(shot, el, ITEMS, itemKey, options)
      if (commitRegion) commits.push(commitRegion)
    }
    const commitBar = prepareGrowBar(bar, head.querySelector<HTMLElement>('.bar'))
    if (commitBar) commits.push(commitBar)
    for (const commit of commits) commit()
    popChangedDots(dots, document)
    glowFreed()
  }

  /** Rows shown per list group or board column (`col-` keys) past the first PAGE_ROWS; kept while the panel is open, never saved. */
  const limits = new Map<string, number>()
  /** The to-do whose row was drawn when its details opened, so Back still draws it. */
  let backRow: string | null = null
  /** `list` as the chosen tab holds it: under Needs you, an agent whose terminal is gone needs no one. */
  const inTab = (list: readonly Todo[] = scoped()): readonly Todo[] => (listFilter() === 'needs' ? withoutStale(list, stale()) : list)
  /** What the Priority and Due menus count, as the list shows it: a snoozed to-do only under Waiting and in a search. */
  const inMenus = (list: readonly Todo[] = scoped()): readonly Todo[] => {
    const now = Date.now()
    const searched = query.split(/\s+/).some((w) => !/^[#+@]?$/.test(w))
    return listFilter() === 'waiting' || searched ? inTab(list) : inTab(list).filter((t) => !hiddenBySnooze(t, now))
  }
  const groupsNow = (all: readonly Todo[] = scoped()) =>
    layoutNow() === 'board' ? boardGroups(all, query, narrow(), leaving) : listGroups(inTab(all), listFilter(), query, narrow(), leaving, ui.subs === 'parent', byProject())
  /** Whether the list or board holds `todo` behind a "Show more" (it may not be loaded yet). */
  const capped = (todo: Todo): boolean => capLimit(groupsNow(findTodo(todo.id) ? scoped() : [...scoped(), todo]), limits, todo.id) !== null
  /** Raises its group's limit so the list or board draws `id`; true when the next render has to. */
  function uncap(id: string): boolean {
    const more = capLimit(groupsNow(), limits, id)
    if (more) limits.set(more.key, more.limit)
    return more !== null
  }
  /** Every row or card of the list group or board column a zone draws, hidden ones too, for a move; null outside both. */
  function groupSlots(zone: HTMLElement, status: string): { id: string; child: boolean; leaving: boolean }[] | null {
    const name = zone.closest('#board') ? `col-${status}` : zone.closest('#list') ? status : null
    const group = name === null ? undefined : groupsNow().find((g) => g.key === name)
    return group ? group.items.map((i) => ({ id: i.t.id, child: i.child, leaving: leaving.has(i.t.id) })) : null
  }

  /** New Agents now rows slide in once (CSS under prefers-reduced-motion: no-preference). */
  function enterAgentRows(box: HTMLElement): void {
    const rows = [...box.querySelectorAll<HTMLElement>('.ag-row')]
    const keys = rows.map((r) => r.dataset.row ?? '')
    const fresh = new Set(enteredRows(agentRowsBefore, keys))
    agentRowsBefore = new Set(keys)
    const marked = keepEntering(entering, rows.map((row) => [row.dataset.row ?? '', row] as const), fresh, Date.now(), tokens().d3)
    for (const row of marked) {
      row.addEventListener(
        'animationend',
        () => {
          row.classList.remove('is-entering')
          entering.delete(row.dataset.row ?? '')
        },
        { once: true }
      )
    }
  }

  function glowFreed(): void {
    // A held redraw still shows the old rows: the glow waits for the one that shows them freed.
    if (press.pending) return
    const freed = freedIds(waitedBefore, todos)
    waitedBefore = waitingIds(todos)
    // The glow is CSS under prefers-reduced-motion: no-preference; without motion the class does nothing.
    for (const id of freed) {
      const row = itemOf(id)
      if (!row) continue
      row.classList.add('is-freed')
      row.addEventListener('animationend', () => row.classList.remove('is-freed'), { once: true })
    }
  }

  function draw(): void {
    document.documentElement.dataset.appearance = ui.appearance
    // Reopened, moved or deleted meanwhile: no longer held.
    for (const id of leaving.keys()) {
      const held = findTodo(id)
      if (!held || !isDone(held)) release(id)
    }
    const scope = scopeNow()
    const inScope = scoped(scope)
    const showProject = !scope.startsWith('project:')
    const asBoard = layoutNow() === 'board'
    const scopeActive = menu?.name === 'scope' ? menu.active : null
    const refresh = refreshOf(projects, refreshing)
    const shownPage = page()
    const scopeHtml = `<h1 class="sr-only">${esc(scopeLabel(todos, scope, projects))}</h1>${scopePickerHtml(todos, scope, scopeActive !== null, scopeActive ?? -1, projects, ui.follow)}`
    const lit = shownPage === 'guide' || shownPage === 'connect' || shownPage === 'report' || shownPage === 'calendar' ? shownPage : shownPage ? 'settings' : null
    paint(head, headerHtml(inScope, ui.appearance, searching, scopeHtml, layoutNow(), refresh, lit, mode === 'panel', menu))
    searchRow.hidden = !searching
    const todo = selected()
    const baseTitle = mode === 'board' ? 'Dandori — To-dos Board' : 'Dandori — Mission Control'
    const pageTitles: Record<Page, string> = {
      settings: 'Settings — Dandori',
      projects: 'Projects — Dandori',
      guide: 'Guide — Dandori',
      connect: 'Connect a folder — Dandori',
      report: 'Standup report — Dandori',
      calendar: 'Calendar — Dandori'
    }
    const nextTitle = shownPage ? pageTitles[shownPage] : todo ? `${todo.ref ? `${todo.ref}: ` : ''}${todo.title} — Dandori` : baseTitle
    if (document.title !== nextTitle) document.title = nextTitle
    // The board's drawer is a modal dialog: the board under it takes no focus, clicks or screen reader reading while it is open.
    showView({ view: detailsView, scrim, under: app }, shownPage ?? (todo ? 'details' : null), mode === 'board')
    // Selection works in both list and board views; opening a page or details ends it.
    if (picked && (shownPage || todo)) endPicks()
    if (shownPage) renderPage(shownPage)
    else if (todo) renderDetails(todo)
    const marks = projectColors(projects)
    const filter = listFilter()
    const priorityActive = menu?.name === 'priority' ? menu.active : null
    const dueActive = menu?.name === 'due-filter' ? menu.active : null
    const filterMenus = bareScope(inScope, priority, due)
      ? ''
      : `${filterTriggerHtml(priority, due, query, filtersOpen)}<span class="filter-tray${filtersOpen ? ' is-open' : ''}">${dueMenuHtml(inMenus(inScope), filter, due, dueActive !== null, dueActive ?? -1)}${priorityMenuHtml(inMenus(inScope), filter, priority, priorityActive !== null, priorityActive ?? -1)}${termMenuHtml(inTab(inScope), filter, query, menu?.name === 'terms', menu?.name === 'terms' ? menu.active : -1)}</span>${sortMenuHtml(ui.sort, menu?.name === 'sort', menu?.name === 'sort' ? menu.active : -1, listGrouping())}`
    const toolbar = listView?.querySelector<HTMLElement>('.toolbar') ?? null
    const emptyCanvas = todos.length === 0 && !query.trim() && priority === 'any' && due === 'any' && !picked
    if (toolbar) toolbar.hidden = emptyCanvas
    paint(priorityMenu, emptyCanvas ? '' : filterMenus + viewsMenuHtml(views, viewNow(), appliedView, asBoard, menu?.name === 'views', menu?.name === 'views' ? menu.active : -1))
    const said = viewNoteHtml(viewNote)
    paint(viewNoteBox, said)
    viewNoteBox.hidden = said === ''
    const note = filterNoteHtml(
      visibleTodos(inTab(inScope), filter, query, narrow()).length,
      visibleTodos(inTab(inScope), filter, query, 'any').length,
      priority,
      due
    )
    paint(filterNote, note)
    filterNote.hidden = note === ''
    // Gone once the new to-do shows, however it got there.
    // As the to-do is now: it may have come into view since it was added.
    const landedNow = landed && (findTodo(landed.id) ?? landed)
    if (landedNow && !hiddenBy(landedNow) && !capped(landedNow)) landed = null
    const added = landed ? addedNoteHtml(findTodo(landed.id) ?? landed) : ''
    paint(addNote, added)
    addNote.hidden = added === ''
    board.hidden = !asBoard
    const hint = asBoard ? boardHintHtml(inScope, query, narrow(), todos.length) : ''
    paint(boardHint, hint)
    boardHint.hidden = hint === ''
    if (asBoard) {
      if (boardProblems) {
        const problems = problemsBarHtml(scopedProblems(scope), problemsShown)
        paint(boardProblems, problems)
        boardProblems.hidden = problems === ''
      }
      // A focused card an edit or a sync pushed past its column's limit stays drawn.
      const focusedCard = document.activeElement?.closest<HTMLElement>('#board [data-drag-id]:not(.is-leaving)')?.dataset.dragId
      if (focusedCard) uncap(focusedCard)
      const focusedPick = document.activeElement?.closest<HTMLElement>('#board [data-action="pick"]')?.dataset.id
      paintHeld(board, (l) => boardHtml(inScope, query, narrow(), colors, showProject, l, marks, todos, Date.now(), limits, chips(), menu, picked, confirmingClear))
      if (focusedPick && picked && document.activeElement === document.body) focusPick(focusedPick)
      // Keep the Board's live agents & queue summary current.
      if (document.visibilityState === 'visible' && boardWorking() && (needsRead(inScope.flatMap((t) => (isDone(t) ? [] : t.sessions)), liveAsked, Date.now()) || Date.now() - liveAsked > CLOCK_MS)) readLive()
      drawPicks()
      drawSections(inScope)
    } else if (boardProblems) {
      boardProblems.hidden = true
    }
    if (listView && tabs && list && foot) {
      // The panel swaps the list for the details; the board tab's details are a drawer over it.
      listView.hidden = mode === 'panel' ? !detailsView.hidden : asBoard
      tabs.hidden = asBoard
      list.hidden = asBoard
      if (asBoard) {
        foot.hidden = true
        // Clear stale list/tabs DOM once on transition into board mode so duplicate [data-drag-id] nodes do not remain.
        if (list.childElementCount > 0 || tabs.childElementCount > 0 || foot.childElementCount > 0) {
          paint(tabs, '')
          paint(list, '')
          paint(foot, '')
        }
        markHeld()
        followDrag()
        placeMenu()
        return
      }
      if (mode === 'panel' && !detailsView.hidden) return placeMenu()
      paint(tabs, tabsHtml(inScope, ui.filter, stale()))
      list.setAttribute('aria-labelledby', `tab-${ui.filter}`)
      // A focused project not yet connected offers a folder when it has no to-dos.
      const focused = scope.startsWith('project:') ? projects.find((p) => `project:${p.name}`.toLowerCase() === scope.toLowerCase()) : undefined
      const offer = focused && !isConnected(focused) ? focused.name : null
      // A focused row an edit or a sync pushed past its group's limit stays drawn.
      const focusedRow = document.activeElement?.closest<HTMLElement>('#list [data-drag-id]:not(.is-leaving)')?.dataset.dragId
      if (focusedRow) uncap(focusedRow)
      // A list change from elsewhere redraws the rows: the one being selected keeps the focus.
      const focusedPick = document.activeElement?.closest<HTMLElement>('#list [data-action="pick"]')?.dataset.id
      // The offers bar arrives late: after the rows, and stuck to the list's foot, so it moves none of them.
      // The offers line arrives when it is new to a list already on show, not with the first drawing.
      const unoffered = list.childElementCount > 0 && !list.querySelector('.offers')
      paintHeld(list, (l) => problemsBarHtml(scopedProblems(scope), problemsShown) + listHtml(inScope, ui.filter, query, narrow(), colors, showProject, l, marks, ui.subs === 'parent', todos, offer, undefined, menu, limits, picked, chips(), byProject()) + offersBarHtml(offers, offersBusy))
      if (unoffered) arrive(list.querySelector('.offers'))
      if (focusedPick && picked && document.activeElement === document.body) focusPick(focusedPick)
      drawPicks()
      const doneRows = filter === 'done' || filter === 'all' ? clearable(inScope, query, narrow()) : []
      const connectedCount = (list: readonly Todo[]): number =>
        list.filter((t) => Boolean(t.project && projects.some((p) => p.name.toLowerCase() === t.project!.toLowerCase() && isConnected(p)))).length
      const noneRows = scope === 'none' ? inScope : []
      const footer = footHtml({
        done: doneRows.length,
        doneFiles: connectedCount(doneRows),
        clearing: confirmingClear,
        none: noneRows.length,
        noneFiles: connectedCount(noneRows),
        confirmingNone: confirmingDeleteAll,
        snoozed: filter === 'waiting' || filter === 'done' || query.trim() ? 0 : counts(inScope).snoozed
      })
      paint(foot, footer)
      foot.hidden = footer === ''
      drawSections(inScope)
    }
    markHeld()
    followDrag()
    placeMenu()
  }

  /** The ids of the rows or cards currently drawn while selecting, top to bottom: all a selection can hold. */
  const pickRoot = (): HTMLElement | null => (layoutNow() === 'board' ? board : list)
  const shownPicks = (): string[] =>
    [...(pickRoot()?.querySelectorAll<HTMLElement>('[data-action="pick"]') ?? [])].flatMap((el) => (el.closest('[inert], [aria-hidden="true"]') ? [] : (el.dataset.id ?? [])))

  /** Drops what is no longer drawn (filtered or searched away, past "Show more", deleted), then draws the Select button and the bar. */
  function drawPicks(): void {
    const shown = new Set(picked ? shownPicks() : [])
    if (picked) {
      const before = picked.size
      for (const id of picked) if (!shown.has(id)) picked.delete(id)
      if (picked.size !== before) announce(`${picked.size} selected.`)
      if (picked.size === 0) {
        if (menu?.name.startsWith('pick:')) menu = null
        if (pickDateRow) pickDateRow.hidden = true
      }
    }
    const root = pickRoot()
    if (pickStart) pickStart.hidden = picked !== null || !root?.querySelector('[data-drag-id]')
    if (pickBox) pickBox.hidden = picked === null
    if (pickBar) paint(pickBar, picked ? pickBarHtml(picked.size, shown.size, menu, todos, projects, pickNote) : '')
  }

  /** Forgets the selection; the next draw shows it gone. */
  function endPicks(): void {
    picked = null
    anchor = null
    pickNote = ''
    if (menu?.name.startsWith('pick:')) menu = null
    if (pickDateRow) pickDateRow.hidden = true
  }

  const focusPick = (id: string): void => pickRoot()?.querySelector<HTMLElement>(`[data-action="pick"][data-id="${CSS.escape(id)}"]`)?.focus()

  /** Enters selection, with `id` picked when it was asked for on a row or card. */
  function startPicking(id: string | null = null): void {
    for (const held of [...leaving.keys()]) release(held)
    menu = null
    pickNote = ''
    picked = new Set(id ? [id] : [])
    anchor = id
    render()
    const first = id ?? shownPicks()[0]
    if (first) focusPick(first)
    announce(`Selecting to-dos. ${picked?.size ?? 0} selected. Press Escape to leave.`)
  }

  function leavePicking(): void {
    const at = document.activeElement?.closest<HTMLElement>('#list [data-drag-id], #board [data-drag-id]')?.dataset.dragId
    endPicks()
    render()
    ;((at ? itemOf(at)?.querySelector<HTMLElement>('.title, .card-open') : null) ?? pickStart)?.focus()
    announce('Selection ended.')
  }

  /** Toggles one row, or with `range` picks every row from the last one toggled to this one. */
  function pick(id: string, range: boolean): void {
    if (!picked) return
    if (range) for (const each of rangeOf(shownPicks(), anchor, id)) picked.add(each)
    else if (!picked.delete(id)) picked.add(id)
    if (!range || !anchor) anchor = id
    pickNote = ''
    render()
    focusPick(id)
    if (picked) announce(`${picked.size} selected.`)
  }

  function pickAll(): void {
    if (!picked) return
    const at = document.activeElement?.closest<HTMLElement>('#list [data-drag-id]')?.dataset.dragId
    picked = new Set(shownPicks())
    pickNote = ''
    render()
    // The redraw replaces the row, and the button turns off: focus must not fall to the page.
    const to = at ?? shownPicks()[0]
    if (to) focusPick(to)
    announce(`${picked?.size ?? 0} selected.`)
  }

  /** A leaving to-do drawn once has played its done moment; redrawn in the beat, it holds the end state (view.ts `Leaving`). */
  function markHeld(): void {
    for (const entry of leaving.values()) entry.held = true
  }

  /**
   * Paints a region that may show leaving to-dos. Held ones are drawn held only when the region changes for another reason: a
   * redraw that would change nothing else (a storage echo of the tick) leaves their done moment playing.
   */
  function paintHeld(el: HTMLElement, html: (l: typeof leaving) => string): void {
    if (leaving.size > 0 && drawn.get(el) === html(new Map([...leaving].map(([id, e]) => [id, { ...e, held: false, gone: false }])))) return
    paint(el, html(leaving))
  }

  /** The pinned sections (Agents now, Not on a to-do, Queue, Done today), rendered on both panel and board views. */
  const boardShut = new Set<string>()
  const isSectionShut = (key: string): boolean => (sections ? sections.isShut(key) : boardShut.has(key))
  function drawSections(inScope: readonly Todo[] = scoped()): void {
    if (!sectionsBox) return
    if (mode === 'panel' && (!listView || listView.hidden)) return
    const html = drawerHtml(queue, todos, resumeAt, inScope, { tools: liveTools.now(), stale: stale(), working, loose: looseAgents(listed, todos, scopeNow(), projects, Date.now()) }, Date.now(), isSectionShut, ui.drawer === true, queueBusy)
    // The same controls, new times: morphed in place, so a focused row is not rebuilt under the keyboard.
    const before = drawn.get(sectionsBox)
    if (before !== undefined && before !== html && controlsOf(before) === controlsOf(html)) {
      morphTo(sectionsBox, html)
      drawn.set(sectionsBox, html)
    } else paint(sectionsBox, html)
    sectionsBox.hidden = html === ''
    enterAgentRows(sectionsBox)
    // An agent went to work after the last read, or a working row is drawn after the clock stood still: read now.
    const behind = sectionsBox.querySelector('.ag-chip.is-working') !== null && Date.now() - liveAsked > CLOCK_MS
    // A freed agent that only waits sends no event, and an old reading shows no row.
    const holding = linkedSessions(todos).flatMap((s) => s.terminalId ?? [])
    if (held.some((id) => !holding.includes(id))) liveDirty = true
    held = holding
    if (document.visibilityState === 'visible' && (liveDirty || behind || needsRead(inScope.flatMap((t) => (isDone(t) ? [] : t.sessions)), liveAsked, Date.now()))) readLive()
  }

  /** An answer that arrives while the pointer is over the sections or footer waits: its rows would move what is under it. */
  const canHover = (): boolean => typeof matchMedia !== 'function' || matchMedia('(hover: hover)').matches
  const underSections = waitWhileOver(() => [sectionsBox, foot].some((el) => el?.matches(':hover')))
  for (const el of [sectionsBox, foot]) {
    el?.addEventListener('pointerleave', () => underSections.left())
    el?.addEventListener('pointermove', () => underSections.moved())
  }

  /** Reads which agents Orca lists and since when each working one has worked. The first answer also drops the gone ones. */
  function readLive(): void {
    if (liveBusy) return
    liveBusy = true
    liveDirty = false
    const asked = (liveAsked = Date.now())
    orca.plugin.request('agents.live').then(
      (result) => {
        liveBusy = false
        const live = parseLive(result)
        if (!live) return
        const apply = (): void => {
          const stuck = stuckNow()
          working = { asked, since: parseSince(result) }
          listed = { asked, agents: parseLoose(result) }
          // A session whose terminal no agent list shows has no row: at once in the first answer after opening, after two misses in a row in every later one.
          // A failed list drops nothing.
          const before = staleAgents
          const next = nextStale({ stale: stillStale(staleAgents, todos, staleSince), missed: staleMissed }, todos, live, asked, !reconciled)
          staleAgents = next.stale
          staleMissed = next.missed
          // From when it was asked: an agent started since is not in the answer.
          staleSince = asked
          const goneChanged = before.size !== next.stale.size || [...next.stale].some((terminal) => !before.has(terminal))
          if (!reconciled) {
            reconciled = true
            render()
          } else if (dragId === null) {
            if (stuck !== stuckNow() || goneChanged) render()
            else drawSections()
          }
        }
        if (canHover()) underSections.run(apply)
        else apply()
      },
      () => {
        liveBusy = false
      }
    )
  }

  /** A field that keeps focus while arrows move its list's highlight names the list and the highlighted option, as menuHtml does for a trigger. */
  function pointTo(field: HTMLElement, name: string, open: boolean, active: number): void {
    if (open) field.setAttribute('aria-controls', `${menuId(name)}-list`)
    else field.removeAttribute('aria-controls')
    if (open && active >= 0) field.setAttribute('aria-activedescendant', menuOptionId(name, active))
    else field.removeAttribute('aria-activedescendant')
  }

  /** Problems of the connected projects in scope: all of them, the focused project, or those linked to the focused repo. */
  function scopedProblems(scope: Scope): ProblemEntry[] {
    const [kind, ...rest] = scope.split(':')
    const name = rest.join(':').toLowerCase()
    return projects
      .filter((p) => isConnected(p) && (scope === 'all' || (kind === 'project' && p.name.toLowerCase() === name) || (kind === 'repo' && p.repo?.toLowerCase() === name)))
      // A config problem is reported under the project, not in the list's bar: its file is not in the to-do folder.
      .flatMap((p) => (statuses[p.name.toLowerCase()]?.problems ?? []).filter((q) => !isConfigFile(q.file)).map((q) => ({ ...q, project: p.name })))
  }

  /** The time the report page was last drawn at: Copy takes the same day as the page shows. */
  let reportDrawn = 0

  /** What the Standup report shows: its day or week, within the focus in effect. */
  function reportView(now = Date.now()) {
    const scope = scopeNow()
    return { todos: scoped(scope), span: report.span, offset: report.offset, now, scope: scopeLabel(todos, scope, projects) }
  }

  /** Another day or week on the report, or the other of the two (from the current one); says where it went. */
  function showPeriod(span: Span, offset: number): void {
    report = { span, offset }
    render()
    const view = reportView()
    const { start, end } = periodOf(span, offset, view.now)
    announce(`${periodLabel(span, offset, view.now)}: ${doneBetween(view.todos, start, end).length} done.`)
  }

  /** Settings, the Guide, Connect and the report change in place, so a switch slides and Copy crossfades; Manage projects and Connect keep a name being typed. */
  function renderPage(kind: Page): void {
    const before = previous(history)?.kind
    const from = kind !== 'settings' && before === 'settings' ? 'Settings' : kind === 'connect' && before === 'projects' ? 'Projects' : null
    const nav = pageNavHtml(mode, from)
    const key = `page:${kind}:${from}`
    const fresh = detailsView.dataset.id !== key
    if (fresh) detailsView.dataset.id = key
    if (kind === 'settings' || kind === 'guide' || kind === 'connect' || kind === 'report' || kind === 'calendar') {
      const typing = detailsView.querySelector('#c-new, #c-folder, #s-folder, #s-restore')
      if (!fresh && typing && document.activeElement === typing) return
      const html =
        kind === 'guide'
          ? guideHtml(nav, copied?.what === 'brief' ? copied.result : null, cliEnabled ? cliCommand : null, todos.length === 0, isMac)
          : kind === 'calendar'
            ? calendarHtml({ ...calendar, todos: scoped(scopeNow()), now: Date.now(), scope: scopeLabel(todos, scopeNow(), projects) }, nav)
          : kind === 'report'
            ? (() => {
                const stamp = `${todos.length}:${todos.reduce((max, t) => Math.max(max, t.doneAt ?? 0, t.updatedAt), 0)}`
                if (stamp !== reportEffortFor) loadReportEffort(stamp)
                return reportHtml({ ...reportView((reportDrawn = Date.now())), copied: copied?.what === 'report' ? copied.result : null, effort: reportEffort }, nav)
              })()
            : kind === 'connect'
            ? connectHtml(nav)
            : settingsHtml({ notes: notesEnabled, notify: notifyEnabled, notifyTest, reports: reportsEnabled, resume: resumeEnabled, tick: tickEnabled, gate: gateEnabled, review: reviewEnabled, data: dataView, cli: cliEnabled, cliCommand, projects: projects.length, subs: ui.subs, appearance: ui.appearance, folder: defaultFolder, folderError: badFolders.get('default'), folderSaved: defaultFolderSaved, agents: ui.agents, agentsOpen, agentFilter }, nav)
      if (fresh) {
        detailsView.innerHTML = html
      } else if (drawn.get(detailsView) !== html) {
        // Pressed on: left as drawn, so the release redraws it.
        if (press.holds(detailsView)) return
        // A to-do done elsewhere can move the report's rows: focus stays with the to-do it was on.
        const row = (kind === 'report' || kind === 'calendar') && document.activeElement instanceof HTMLElement && document.activeElement.matches('.report .dn-row') ? document.activeElement.dataset.id : undefined
        morphTo(detailsView, html)
        if (row) (detailsView.querySelector<HTMLElement>(`.report [data-id="${CSS.escape(row)}"]`) ?? detailsView.querySelector<HTMLElement>('.page-title'))?.focus({ preventScroll: true })
      }
      drawn.set(detailsView, html)
      if (kind === 'guide' && guideSection) {
        detailsView.querySelector(`#g-${CSS.escape(guideSection)}`)?.scrollIntoView({ block: 'start', behavior: fresh || reducedMotion.matches ? 'auto' : 'smooth' })
        guideSection = null
      }
      return
    }
    if (fresh) detailsView.innerHTML = projectsPageHtml(nav)
    const rows = element('#p-rows', detailsView)
    const field = rows.querySelector('#p-rename')
    // A code folder being typed is never redrawn.
    const typingPath = document.activeElement instanceof HTMLInputElement && document.activeElement.classList.contains('proj-path') && rows.contains(document.activeElement)
    const prefixField = rows.querySelector('.proj-prefix-input')
    if (!((renaming && field && document.activeElement === field) || (prefixField && document.activeElement === prefixField)) && !typingPath) {
      const open = menu?.name.startsWith('proj:') ? { ...menu, ...menuOf(menu.name) } : null
      const convert = {
        open: true,
        running,
        runningError,
        active: menu?.name === CONVERT_MENU ? menu.active : null,
        sending: convertSending,
        makingList: makingFor(problemsOpen),
        copied: copied?.what === 'convert' ? copied.result : null,
        note: sendNote
      }
      paint(
        rows,
        projectRowsHtml({
          projects: infos().map((p) => (badChecks.has(p.name) ? { ...p, check: badChecks.get(p.name) } : p)),
          menu: open,
          renaming,
          palette: projectPalette,
          confirming: confirmingProject,
          problems: problemsOpen,
          convert,
          importing: importFor ? { name: importFor, view: { busy: importFile, note: sendNote } } : null,
          prefixing,
          prefixes: prefixViews(),
          prefixErrors,
          folderErrors: Object.fromEntries([...badFolders].flatMap(([field, bad]) => (field.startsWith('project:') ? [[field.slice(8), bad]] : []))),
          prefixDraft
        })
      )
    }
    paint(element('#p-add', detailsView), newProjectHtml(adding))
  }

  const makingFor = (projectName: string | null): string | null => {
    if (!projectName) return null
    const prefix = `${projectName.toLowerCase()}:`
    for (const entry of makingList) if (entry.toLowerCase().startsWith(prefix)) return entry.slice(prefix.length)
    return null
  }

  /** The Connect page's repo, folder and project: the picks, else the prefill; `list` is the folder scan, null while scanning; `name` is the new project Connect creates when `p` is null. */
  function connectPicks(): { p: Project | null; name: string | null; repo: string | null; folder: string | null; list: FolderSuggestion[] | null; error: string | null } {
    const c = connectPage
    const byName = (name: string | null | undefined): Project | null => (name ? (projects.find((r) => r.name.toLowerCase() === name.toLowerCase()) ?? null) : null)
    const opened = byName(c?.opened)
    const repo = c?.repo ?? connectRepoFor(opened)
    const p = byName(c?.project) ?? connectProjectPick(projects, repo, opened)
    const scan = repo && folderScan?.key === scanKey(repo, p) ? folderScan : null
    const list = scan?.list ?? null
    return { p, name: !p && repo ? connectNewName(repo) : null, repo, folder: c?.folder ?? connectFolderFor(p, repo, list), list, error: scan?.error ?? null }
  }

  const scanKey = (repo: string, p: Project | null): string => `${p?.name.toLowerCase() ?? ''}\n${repo}`

  function connectHtml(nav: string): string {
    const c = connectPage
    const { p, name, repo, folder, list, error } = connectPicks()
    if (repo && list === null && !error) scanFolders(p, repo)
    const key = p?.name.toLowerCase() ?? null
    const convert =
      key && problemsOpen === key
        ? { open: true, running, runningError, active: menu?.name === CONVERT_MENU ? menu.active : null, sending: convertSending, makingList: makingFor(problemsOpen), copied: copied?.what === 'convert' ? copied.result : null, note: null }
        : null
    return connectPageHtml(
      {
        projects,
        project: p ? (infos().find((i) => i.name === p.name) ?? null) : null,
        naming: c?.naming ?? false,
        repo,
        repos,
        reposError,
        folder,
        suggestions: list,
        scanError: error,
        newProject: name,
        otherField: c?.otherField ?? false,
        menu: menu?.name.startsWith('connect-') ? menu : null,
        running,
        busy: c?.busy ?? null,
        result: c?.result ?? null,
        convert,
        note: sendNote
      },
      nav
    )
  }

  /** The page as opened for `project`, else for the focused one. */
  const freshConnect = (project: string | null): NonNullable<typeof connectPage> => ({
    opened: connectProjectFor(projects, project, scopeNow())?.name ?? null,
    project: null,
    naming: false,
    repo: null,
    folder: null,
    otherField: false,
    busy: null,
    token: ++connectToken,
    result: null
  })

  /** Its own agent: the newest session whose terminal Orca still lists. */
  function replyTarget(todo: Todo): Todo['sessions'][number] | undefined {
    const gone = stale()
    return [...todo.sessions].sort((a, b) => b.at - a.at).find((s) => s.terminalId && !gone.has(s.terminalId))
  }

  /** What the Agent section and its Actions menu are drawn from. */
  function agentPanelOf(todo: Todo): AgentPanel {
    const gone = stale()
    // A warning whose agent finished is not drawn: dropped, so it takes no Escape and does not come back.
    if (confirmingStop?.id === todo.id && !todo.sessions.some((s) => sessionKey(s) === confirmingStop!.key && canStop(todo, s, gone))) confirmingStop = null
    const intro = !todos.some((t) => t.sessions.length > 0)
    const target = replyTarget(todo)
    return {
      stale: gone,
      stopAsked: confirmingStop?.id === todo.id ? confirmingStop.key : null,
      stopping: todo.sessions.map(sessionKey).find((k) => stoppingKeys.has(`${todo.id}:${k}`)) ?? null,
      replying: !!target && (target.state === 'waiting' || target.state === 'blocked' || needsYou(todo)),
      intro,
      hasHistory: activityLog?.id === todo.id && ((activityLog.spent ?? 0) > 0 || (activityLog.tokens ?? 0) > 0),
      // As while the list loads: Start waits until the to-do's folder says where.
      workspaces: folderPending() ? null : workspaceList?.workspaces ?? null,
      workspaceId: startWorkspace(),
      agent: ui.agent,
      agents: ui.agents,
      starting: startingIds.has(todo.id),
      recent,
      menu,
      running,
      runningError,
      sending: sendingIds.has(todo.id),
      split: todo.parentId ? undefined : { reports: reportsEnabled, busy: splittingId === todo.id },
      review: {
        reports: reportsEnabled,
        busy: reviewingId === todo.id,
        reviewer: (() => {
          const { choice, chosen } = reviewerOf(todo)
          return choice.agent ? { agent: choice.agent, line: reviewerLine(choice, chosen, agentName) } : undefined
        })()
      },
      flesh: { reports: reportsEnabled, busy: fleshingId === todo.id },
      triage: isDone(todo) ? undefined : { reports: reportsEnabled, busy: triagingId === todo.id, suggestions: triaged[todo.id] ?? [] },
      retry: retryPanelOf(todo),
      run: runPanelOf(todo),
      after:
        folderInfo?.worktree && !folderInfo.worktree.reason && todo.wait?.by
          ? { ref: findTodo(todo.wait.by)?.ref ?? 'its blocker', on: queue.after.some((i) => i.id === todo.id && i.by === todo.wait?.by), reports: reportsEnabled }
          : undefined,
      queue:
        folderInfo?.worktree && !folderInfo.worktree.reason ? { reports: reportsEnabled, queued: queue.items.some((i) => i.id === todo.id) || queue.active.some((a) => a.id === todo.id) } : undefined,
      note: sendNote,
      copied: copied?.what === 'handoff' ? copied.result : null,
      folder: folderInfo?.folder ?? null,
      worktree: folderInfo?.worktree ?? null
    }
  }

  function renderDetails(todo: Todo): void {
    const before = previous(history)?.kind
    const fromReport = before === 'report' ? 'Standup report' : before === 'calendar' ? 'Calendar' : null
    const rebuilt = detailsView.dataset.id !== todo.id
    if (rebuilt) {
      detailsView.dataset.id = todo.id
      detailsView.innerHTML = detailsHtml(todo, mode, fromReport, duplicatingIds.has(todo.id))
      editing = null
    } else if (mode === 'panel' && (detailsView.querySelector('.d-nav [data-action="page-back"]') !== null) !== (fromReport !== null)) {
      // The same to-do reached another way: only its way out changes, what is being typed stays.
      const back = detailsView.querySelector('.d-nav .back')
      if (back) back.outerHTML = detailsBackHtml(fromReport)
    }
    const dupBtn = detailsView.querySelector<HTMLButtonElement>('[data-action="duplicate"]')
    if (dupBtn) {
      const dupBusy = duplicatingIds.has(todo.id)
      dupBtn.disabled = dupBusy
      if (dupBusy) dupBtn.setAttribute('aria-disabled', 'true')
      else dupBtn.removeAttribute('aria-disabled')
      const dupLabel = dupBusy ? 'Duplicating…' : 'Duplicate'
      if (dupBtn.lastChild && dupBtn.lastChild.textContent !== dupLabel) dupBtn.lastChild.textContent = dupLabel
    }
    syncAttachStatus(todo.id)
    const title = element<HTMLTextAreaElement>('#d-title', detailsView)
    const heading = detailsView.querySelector<HTMLElement>('#d-heading')
    if (heading && heading.textContent !== (todo.title || 'To-do details')) heading.textContent = todo.title || 'To-do details'
    paint(element('#d-ref', detailsView), refChipHtml(todo.ref, copied?.what === 'ref' ? copied.result : null))
    // Ready before a click on Copy for agent; the File row shows once it is known.
    void fileFor(todo).then((file) => {
      if (selectedId !== todo.id || (shownFile?.id === todo.id && shownFile.file?.path === file?.path && shownFile.file?.list === file?.list)) return
      shownFile = { id: todo.id, file }
      render()
    })
    const record = todo.project ? projects.find((r) => r.name.toLowerCase() === todo.project?.toLowerCase()) : undefined
    const shown = shownFile?.id === todo.id ? shownFile.file : null
    const file = detailsFileHtml(todo, record, shown?.path ?? null, shown?.list ?? false)
    paint(element('#d-file', detailsView), file)
    const moveBtn = detailsView.querySelector<HTMLButtonElement>('#d-file [data-action="file-move"]')
    if (moveBtn) {
      const moving = movingFileIds.has(todo.id)
      moveBtn.disabled = moving
      if (moving) moveBtn.setAttribute('aria-disabled', 'true')
      else moveBtn.removeAttribute('aria-disabled')
      const moveLabel = moving ? 'Moving…' : 'Move to its own file'
      if (moveBtn.textContent !== moveLabel) moveBtn.textContent = moveLabel
    }
    element('#d-file-row', detailsView).hidden = file === ''
    const problems = record && isConnected(record) ? (statuses[record.name.toLowerCase()]?.problems ?? []) : []
    paint(element('#d-sync', detailsView), conflictNoticeHtml(todo.id, conflicts[todo.id] ?? null) + detailsProblemHtml(todo, problems))
    const refusedTitle = refusedEdits.get(`${todo.id}:title`)
    if (document.activeElement !== title) {
      if (refusedTitle) {
        if (title.value !== refusedTitle.typed) title.value = refusedTitle.typed
        titleBase = refusedTitle.base
      } else {
        if (title.value !== todo.title) title.value = todo.title
        titleBase = todo.title
      }
    } else {
      // Focused: kept as typed, but untouched it follows a rename made elsewhere.
      const synced = syncEditor({ typed: title.value, base: titleBase }, todo.title)
      if (title.value !== synced.typed) title.value = synced.typed
      titleBase = synced.base
    }
    const sized = sizedTextareas.get(title)
    const widthNow = hasResizeObserver ? detailsWidth : title.clientWidth
    if (!sized || sized.value !== title.value || sized.width !== widthNow) autosize(title)
    paint(element('#d-status', detailsView), detailsStatusHtml(todo))
    paint(element('#d-priority', detailsView), detailsPriorityHtml(todo))
    if (paletteTag && !todo.tags.includes(paletteTag)) paletteTag = null
    paint(element('#d-labels', detailsView), detailsLabelsHtml(todo, colors, paletteTag))
    paint(element('#d-links', detailsView), detailsLinksHtml(todo))
    // Text left in the link field as no link stays with its to-do, not the one shown next.
    const linkField = element<HTMLInputElement>('#d-link-add', detailsView)
    if (linkField.dataset.todo !== todo.id) {
      linkField.value = ''
      sayLink(null)
      linkField.dataset.todo = todo.id
    }
    const project = element<HTMLInputElement>('#d-project', detailsView)
    if (document.activeElement !== project) project.value = todo.project ?? ''
    paint(element('#d-project-dot', detailsView), todo.project ? projectMark(todo.project, projectColors(projects)) : '')
    const suggesting = menu?.name === 'project' ? menu.active : null
    const suggestions = suggesting === null ? [] : menuOf('project').items
    paint(
      element('#d-project-menu', detailsView),
      suggestions.length ? menuListHtml('project', suggestions, todo.project ?? '', suggesting ?? -1) : ''
    )
    project.setAttribute('aria-expanded', String(suggestions.length > 0))
    pointTo(project, 'project', suggestions.length > 0, suggesting !== null && suggesting < suggestions.length ? suggesting : -1)
    paint(element('#d-palette', detailsView), paletteTag ? paletteHtml(paletteTag, tagColor(paletteTag, colors)) : '')
    paint(element('#d-dates', detailsView), detailsDatesHtml(todo, Date.now()))
    paint(element('#d-progress', detailsView), detailsChecklistHtml(todo))
    paint(element('#d-step', detailsView), stepperHtml(neighbours(groupsNow(), todo.id), isMac))
    renderPrompt(todo)
    element('#d-prompt', detailsView).hidden = isDone(todo)
    // To its own agent, once that one has something to answer or to change.
    const target = replyTarget(todo)
    element('#d-reply', detailsView).hidden = !(target && (todo.status === 'review' || todo.status === 'done' || needsYou(todo)))
    const draft = rebuilt ? replyDrafts.get(todo.id) : undefined
    if (draft !== undefined) {
      const box = element<HTMLTextAreaElement>('#d-reply-text', detailsView)
      box.value = draft
      autosize(box)
    }
    // Named, so you see where the text goes: any program of yours can link a terminal to a to-do through the CLI.
    const send = element('#d-reply [data-action="reply-send"]', detailsView)
    send.dataset.terminal = target?.terminalId ?? ''
    const posting = replying.has(todo.id)
    element('span', send).textContent = posting ? 'Sending…' : target ? `Send to ${agentName(target.agent)} in ${target.workspace}` : 'Send to its agent'
    send.setAttribute('aria-disabled', String(posting))
    // Send is the primary button while its agent waits, and the ready-made answers show once it waits or is done.
    send.className = !!target && (target.state === 'waiting' || target.state === 'blocked' || needsYou(todo)) ? 'start-btn' : 'text-btn'
    element('#d-reply .d-reply-chips', detailsView).hidden = target?.state === 'working'
    const panel = agentPanelOf(todo)
    const latestWs = todo.status === 'review' ? [...todo.sessions].filter((s) => s.workspaceId).sort((a, b) => b.at - a.at)[0] : undefined
    if (latestWs) {
      const evStamp = `${todo.id}:${todo.status}:${latestWs.workspaceId}:${latestWs.branch ?? ''}:${latestWs.at}`
      if (evStamp !== evidenceFor) loadEvidence(todo.id, evStamp)
    } else if (evidenceFor || evidenceState) {
      evidenceFor = ''
      evidenceState = null
    }
    const ev = evidenceState?.id === todo.id ? evidenceState : null
    paint(element('#d-evidence', detailsView), ev ? evidenceHtml(todo.id, ev.data, ev.busy === true) : '')
    paint(element('#d-sessions', detailsView), detailsSessionsHtml(todo, panel, Date.now()))
    paint(element('#d-agent', detailsView), detailsStartHtml(todo, panel, Date.now()))
    const codeField = element<HTMLInputElement>('#d-code-folder', detailsView)
    const badCode = badFolders.get(`todo:${todo.id}`)
    if (document.activeElement !== codeField) codeField.value = badCode?.typed ?? todo.codeFolder ?? ''
    const codeError = element('#d-code-folder-error', detailsView)
    codeError.textContent = badCode?.why ?? ''
    codeError.hidden = !badCode
    setFieldError(codeField, 'd-code-folder-error', Boolean(badCode))
    codeField.placeholder = codeFolderPlaceholder(folderInfo?.folder ?? null)
    const stamp = folderStamp(todo)
    if (workspaceList && stamp !== folderFor) loadFolder(todo, stamp)
    // The log, estimate and agent time are read each time a to-do opens, and again when it or they change.
    // A wait that ends and a project renamed are logged but leave `updatedAt` alone.
    const activityStamp = `${todo.id}:${todo.updatedAt}:${JSON.stringify([todo.wait ?? null, todo.project])}`
    if (activityStamp !== activityFor) loadActivity(todo.id, activityStamp)
    const effort = activityLog?.id === todo.id ? activityLog : null
    paint(element('#d-activity-list', detailsView), activityHtml(effort ? effort.entries : null, Date.now(), effort?.failed))
    const estimateField = element<HTMLInputElement>('#d-estimate', detailsView)
    const badEstimate = estimateErrors.get(todo.id)
    if (document.activeElement !== estimateField) estimateField.value = badEstimate?.typed ?? (effort?.estimate ? minutesText(effort.estimate) : '')
    const estimateError = element('#d-estimate-error', detailsView)
    estimateError.textContent = badEstimate?.why ?? ''
    estimateError.hidden = !badEstimate
    setFieldError(estimateField, 'd-estimate-error', Boolean(badEstimate))
    paint(element('#d-spent', detailsView), effort?.failed ? esc('The estimate and agent time could not be read.') : spentHtml(effort?.spent ?? 0, effort?.estimate ?? null, todo.sessions.length > 0, effort?.tokens ?? 0))
    const parent = parentOf(todos, todo)
    const children = childrenOf(todos, todo.id)
    const blocks = blocksHtml(todo, todos)
    element('#d-blocks-row', detailsView).hidden = blocks === ''
    paint(element('#d-blocks', detailsView), blocks)
    element('#d-subs-wrap', detailsView).hidden = parent !== null
    paint(element('#d-subs', detailsView), parent ? '' : subIssuesHtml(todo, children))
    element('#d-parent-row', detailsView).hidden = !parent && children.length > 0
    paint(element('#d-parent', detailsView), parent ? parentLinkHtml(parent) : '')
    const find = element<HTMLInputElement>('#d-parent-find', detailsView)
    find.hidden = parent !== null
    const picking = menu?.name === 'parent' ? menu.active : null
    paint(element('#d-parent-menu', detailsView), picking === null ? '' : menuListHtml('parent', menuOf('parent').items, '', picking, 'No to-dos to pick'))
    find.setAttribute('aria-expanded', String(picking !== null))
    pointTo(find, 'parent', picking !== null, picking !== null && picking < menuOf('parent').items.length ? picking : -1)
    renderDue(todo)
    renderRepeat(todo)
    renderWait(todo)
    renderMore(todo)
    for (const field of ['description', 'notes'] as const) renderField(todo, field)
    markPromoting(todo)
  }

  /** Dims a checklist line while its sub-issue is being made, and marks its button as off. */
  function markPromoting(todo: Todo): void {
    for (const button of detailsView.querySelectorAll<HTMLElement>('[data-action="promote-item"]')) {
      const { field, index } = button.dataset
      if (!isTextField(field)) continue
      const pending = promotions.has(`${todo.id}:${field}:${removeChecklistItem(todo[field], Number(index)).text}`)
      button.setAttribute('aria-disabled', String(pending))
      button.closest('.md-task')?.classList.toggle('is-promoting', pending)
    }
  }

  function clearDueError(): void {
    const err = detailsView.querySelector<HTMLElement>('#d-due-error')
    if (err) {
      err.textContent = ''
      err.hidden = true
    }
    setFieldError(detailsView.querySelector<HTMLElement>('#d-due'), 'd-due-error', false)
  }

  function clearRepeatError(clearField = false): void {
    const err = detailsView.querySelector<HTMLElement>('#d-repeat-error')
    if (err) {
      err.textContent = ''
      err.hidden = true
    }
    const field = detailsView.querySelector<HTMLInputElement>('#d-repeat-custom')
    if (clearField && field) field.value = ''
    setFieldError(field, 'd-repeat-error', false)
  }

  function renderDue(todo: Todo): void {
    const row = element('#d-due-row', detailsView)
    const field = element<HTMLInputElement>('#d-due', detailsView)
    if (row.dataset.todo !== todo.id) {
      element('#d-due-error', detailsView).hidden = true
      setFieldError(field, 'd-due-error', false)
    }
    row.dataset.todo = todo.id
    if (document.activeElement !== field) showStored(field, todo.due ?? '')
    field.classList.toggle('is-empty', !field.value)
    element('#d-due-clear', detailsView).hidden = !todo.due
    const now = Date.now()
    for (const pick of row.querySelectorAll<HTMLButtonElement>('.due-pick')) {
      const value = pick.dataset.value ?? ''
      pick.title = dueTip(value, now)
      pick.setAttribute('aria-pressed', String(Boolean(todo.due && dueInput(value, now) === todo.due)))
    }
  }

  /** On leaving the field or Enter, not on each change: a half-typed year is a change too. */
  function saveDue(field: HTMLInputElement): void {
    const todo = selected()
    if (!todo || field.closest<HTMLElement>('#d-due-row')?.dataset.todo !== todo.id) return
    const bad = field.validity.badInput || (field.value !== '' && !isDate(field.value))
    const error = element('#d-due-error', detailsView)
    error.textContent = bad ? 'Fill in a whole date.' : ''
    error.hidden = !bad
    setFieldError(field, 'd-due-error', bad)
    if (bad) field.value = todo.due ?? ''
    // Untouched: a date set elsewhere while the field had focus is not overwritten by the old one still in it, and shows.
    else if (field.value === field.dataset.shown) showStored(field, todo.due ?? '')
    else if (field.value !== (todo.due ?? '')) {
      field.dataset.shown = field.value
      update(todo.id, { due: field.value || null })
    }
  }

  /** Repeat and Waiting on stay folded while unset. Opens for a to-do that has one, or when one arrives; else stays as left. */
  function renderMore(todo: Todo): void {
    const box = element<HTMLDetailsElement>('#d-more', detailsView)
    const set = [todo.repeat && 'repeat', todo.wait && 'wait'].filter((name): name is string => Boolean(name))
    const had = (box.dataset.set ?? '').split(' ')
    if (box.dataset.todo !== todo.id) box.open = set.length > 0
    else if (set.some((name) => !had.includes(name))) box.open = true
    box.dataset.todo = todo.id
    box.dataset.set = set.join(' ')
    box.hidden = isDone(todo)
  }

  /** A done to-do has passed its rule on, so it has no Repeat row. */
  function renderRepeat(todo: Todo): void {
    const row = element('#d-repeat-row', detailsView)
    const field = element<HTMLInputElement>('#d-repeat-custom', detailsView)
    if (row.dataset.todo !== todo.id) {
      field.value = ''
      element('#d-repeat-error', detailsView).hidden = true
      setFieldError(field, 'd-repeat-error', false)
    }
    row.hidden = isDone(todo)
    row.dataset.todo = todo.id
    paint(element('#d-repeat', detailsView), detailsRepeatHtml(todo))
    const note = element('#d-repeat-note', detailsView)
    note.textContent = repeatNote(todo, Date.now())
    note.hidden = !todo.repeat
  }

  /** A typed rule, on leaving the field or Enter; one that is not a rule stays in the field to be fixed. */
  function saveRepeat(field: HTMLInputElement): void {
    const todo = selected()
    if (!todo || field.closest<HTMLElement>('#d-repeat-row')?.dataset.todo !== todo.id) return
    const typed = field.value.trim()
    const rule = typed ? repeatInput(typed) : null
    const error = element('#d-repeat-error', detailsView)
    const bad = Boolean(typed && !rule)
    error.textContent = bad ? 'Use a count and d, w, m or y, such as 2w.' : ''
    error.hidden = !bad
    setFieldError(field, 'd-repeat-error', bad)
    if (!rule) return
    field.value = ''
    update(todo.id, { repeat: rule })
  }

  /** A done to-do never waits, so it has no Waiting on row. */
  function renderWait(todo: Todo): void {
    const row = element('#d-wait-row', detailsView)
    row.hidden = isDone(todo)
    row.dataset.todo = todo.id
    const what = element<HTMLInputElement>('#d-wait-for', detailsView)
    if (document.activeElement !== what) showStored(what, todo.wait?.for ?? '')
    const until = element<HTMLInputElement>('#d-wait-until', detailsView)
    if (document.activeElement !== until) showStored(until, localInput(todo.wait?.until))
    const blocker = waitByHtml(todo, todos)
    paint(element('#d-wait-by', detailsView), blocker)
    const find = element<HTMLInputElement>('#d-wait-find', detailsView)
    find.hidden = blocker !== ''
    const picking = menu?.name === 'wait-by' ? menu.active : null
    const items = picking === null ? [] : menuOf('wait-by').items
    paint(element('#d-wait-menu', detailsView), picking === null ? '' : menuListHtml('wait-by', items, '', picking, 'No to-dos to pick'))
    find.setAttribute('aria-expanded', String(picking !== null))
    pointTo(find, 'wait-by', picking !== null, picking !== null && picking < items.length ? picking : -1)
    element('#d-wait-clear', detailsView).hidden = !todo.wait
    const note = element('#d-wait-note', detailsView)
    note.textContent = waitNote(todo)
    note.hidden = !todo.wait
  }

  /** A refusal shows in the row itself: the error bar at the top may be scrolled out of view. */
  function sayWait(message: string | null): void {
    const line = element('#d-wait-error', detailsView)
    line.textContent = message ?? ''
    line.hidden = message === null
    const invalid = message !== null
    for (const selector of ['#d-wait-for', '#d-wait-until', '#d-wait-find']) {
      setFieldError(detailsView.querySelector<HTMLElement>(selector), 'd-wait-error', invalid)
    }
  }

  /** Puts a stored value in a "Waiting on" field, and keeps what was put there: a field left as it was saves nothing. */
  function showStored(field: HTMLInputElement, value: string): void {
    field.value = field.dataset.shown = value
    field.toggleAttribute('data-empty', !value)
  }

  /** Changes one part of the selected to-do's wait (null: all of it); a refusal shows and the fields go back. */
  function saveWait(change: WaitChange | null): void {
    const todo = selected()
    if (!todo) return
    const edit = editWait(todos, todo.id, change, Date.now())
    if (!edit) return
    sayWait('error' in edit ? edit.error : null)
    if (!('error' in edit)) {
      const next = updateTodo(todos, todo.id, { wait: edit.wait }, Date.now(), { answer: true })
      if (next) todos = next.todos
      run(
        own(orca.plugin.request('todos.update', { id: todo.id, wait: edit.wait, ...(change ? { waitBase: todo.wait ?? {} } : {}) })).catch((error: unknown) => {
          const code = (error as { code?: unknown } | null)?.code
          throw Object.assign(new Error(waitRefusal(error instanceof Error ? error.message : 'The change could not be saved.')), { code })
        })
      )
    }
    // A field still focused is not redrawn, so it is put back here.
    const stored = selected()?.wait
    const field = document.activeElement
    if (field instanceof HTMLInputElement && field.id === 'd-wait-for') showStored(field, stored?.for ?? '')
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') showStored(field, localInput(stored?.until))
    render()
  }

  /** False for a field of a to-do no longer shown: a redraw that removes the focused field still fires its events. */
  const ofShown = (field: HTMLElement): boolean => field.closest<HTMLElement>('#d-wait-row')?.dataset.todo === selected()?.id

  /** On leaving the field or Enter, not on each change: a half-typed year is a change too. */
  function saveWaitUntil(field: HTMLInputElement): void {
    if (!ofShown(field)) return
    if (field.validity.badInput) {
      sayWait('Fill in both the date and the time.')
      showStored(field, localInput(selected()?.wait?.until))
      return
    }
    // A time set elsewhere while the field had focus is not overwritten by the old one still in it, and shows.
    if (field.value === field.dataset.shown) return showStored(field, localInput(selected()?.wait?.until))
    saveWait({ until: field.value })
  }

  /** Removing the blocker or the wait hides its own button: focus goes to the first field. */
  function dropWait(change: WaitChange | null): void {
    saveWait(change)
    detailsView.querySelector<HTMLInputElement>('#d-wait-for')?.focus()
  }

  /** Never redrawn while being edited. */
  function renderField(todo: Todo, field: TextField): void {
    const box = element(`#d-${field}`, detailsView)
    if (editing !== field) {
      paint(box, markdownViewHtml(field, todo[field], todo.parentId === null))
      showThumbnails()
      return
    }
    const open = box.querySelector('textarea')
    if (open) {
      // An edit made elsewhere reaches an editor nothing was typed in; typed text is kept (and sent on save).
      const synced = syncEditor({ typed: open.value, base: editBase }, todo[field])
      if (open.value !== synced.typed) {
        const { selectionStart, selectionEnd } = open
        open.value = synced.typed
        open.setSelectionRange(Math.min(selectionStart, synced.typed.length), Math.min(selectionEnd, synced.typed.length))
        autosize(open)
      }
      editBase = synced.base
      return
    }
    editBase = todo[field]
    // A text the save refused (too long) comes back to be trimmed.
    const draft = openEdit(refusedEdits, `${todo.id}:${field}`, todo[field])
    editBase = draft.base
    drawn.delete(box)
    const area = document.createElement('textarea')
    area.className = 'md-editor'
    area.value = draft.typed
    area.placeholder = field === 'description' ? 'Write a description… Markdown and - [ ] checklists work.' : 'Notes…'
    area.setAttribute('aria-label', field === 'description' ? 'Description' : 'Notes')
    // The toolbar over the text, as in Notes; focus moving into it keeps the editor open (focusout below).
    const bar = formatBar(() => box.querySelector('textarea'))
    if (isMac) {
      for (const [format, label] of [
        ['bold', 'Bold (⌘B)'],
        ['italic', 'Italic (⌘I)']
      ] as const) {
        const btn = bar.querySelector<HTMLElement>(`[data-format="${format}"]`)
        if (btn) {
          btn.title = label
          btn.setAttribute('aria-label', label)
        }
      }
    }
    box.replaceChildren(bar, area)
    autosize(area)
    area.focus()
    const at = caretLine === null ? area.value.length : lineEndOffset(area.value, caretLine)
    area.setSelectionRange(at, at)
  }

  /** Last value & container width measured by `autosize`, so steady-state redraws avoid forced synchronous reflow. */
  const sizedTextareas = new WeakMap<HTMLTextAreaElement, { value: string; width: number }>()
  const hasResizeObserver = typeof ResizeObserver === 'function'
  let detailsWidth = 0
  if (hasResizeObserver) {
    new ResizeObserver((entries) => {
      const width = Math.round(entries[0]?.contentRect.width ?? 0)
      if (!width || width === detailsWidth) return
      detailsWidth = width
      const title = detailsView.querySelector<HTMLTextAreaElement>('#d-title')
      if (title && !detailsView.hidden) autosize(title)
    }).observe(detailsView)
  }

  /** Fits a textarea to its text. Measuring folds it for a moment, which would scroll a long one back: what scrolls around it stays put. */
  function autosize(area: HTMLTextAreaElement): void {
    const scrolled: [Element, number][] = []
    for (let el = area.parentElement; el; el = el.parentElement) if (el.scrollTop) scrolled.push([el, el.scrollTop])
    area.style.height = 'auto'
    area.style.height = `${area.scrollHeight}px`
    for (const [el, top] of scrolled) el.scrollTop = top
    sizedTextareas.set(area, { value: area.value, width: hasResizeObserver ? detailsWidth : area.clientWidth })
  }

  /** The open to-do's folder is still being looked up, so where its agent starts is not known. */
  function folderPending(): boolean {
    const todo = selected()
    return !!todo && !!workspaceList && folderAnswered !== folderStamp(todo)
  }

  function startWorkspace(): string | null {
    if (!workspaceList || folderPending()) return null
    const ids = workspaceList.workspaces.map((w) => w.id)
    return [startIn, folderInfo?.workspaceId ?? null, workspaceList.focused].find((id) => id !== null && ids.includes(id)) ?? ids[0] ?? null
  }

  /** What the code folder depends on, so a change asks again. */
  const folderStamp = (todo: Todo): string => {
    const parent = parentOf(todos, todo)
    const project = projects.find((p) => p.name.toLowerCase() === (todo.project ?? parent?.project ?? '').toLowerCase())
    return JSON.stringify([todo.id, todo.codeFolder ?? '', parent?.codeFolder ?? '', project?.name ?? '', project?.codeFolder ?? '', project?.repo ?? ''])
  }

  /** Where Start's agent will work and the workspace that holds it; the answer for an older stamp is dropped. */
  /** The log of the open to-do, as last read; `activityFor` names the read it came from (the to-do's id, change time, wait and project). */
  let activityLog: { id: string; entries: ActivityEntry[]; estimate?: number; spent?: number; tokens?: number; failed?: boolean } | null = null
  /** An estimate the worker refused, by to-do id: what was typed and why, kept until it is fixed or cleared. */
  const estimateErrors = new Map<string, { typed: string; why: string }>()
  let activityFor = ''
  function loadActivity(id: string, stamp: string): void {
    activityFor = stamp
    patiently(() => orca.plugin.request('todos.activity', { id })).then(
      (result) => {
        if (activityFor !== stamp) return
        const got = result as { entries?: unknown; estimate?: unknown; spent?: unknown; tokens?: unknown }
        activityLog = {
          id,
          entries: Array.isArray(got?.entries) ? (got.entries as ActivityEntry[]) : [],
          ...(typeof got?.estimate === 'number' ? { estimate: got.estimate } : {}),
          ...(typeof got?.spent === 'number' ? { spent: got.spent } : {}),
          ...(typeof got?.tokens === 'number' ? { tokens: got.tokens } : {})
        }
        render()
      },
      () => {
        if (activityFor !== stamp) return
        // What was read of this to-do before stays; without any, the log and the estimate say they are unknown, not empty.
        if (activityLog?.id !== id) activityLog = { id, entries: [], failed: true }
        render()
      }
    )
  }

  /** Lazy Review evidence for the open In review to-do. */
  let evidenceState: { id: string; data: Evidence | null; busy?: boolean } | null = null
  let evidenceFor = ''
  let evidenceRun = 0
  function loadEvidence(id: string, stamp: string, opts: { refresh?: boolean; includePr?: boolean; redraw?: boolean } = {}): void {
    evidenceFor = stamp
    const run = ++evidenceRun
    if (evidenceState?.id === id) {
      evidenceState = { ...evidenceState, busy: true }
      if (opts.redraw) render()
    }
    orca.plugin
      .request('todos.evidence', { id, ...(opts.refresh ? { refresh: true } : {}), ...(opts.includePr ? { includePr: true } : {}) })
      .then(
        (result) => {
          if (run !== evidenceRun || evidenceFor !== stamp) return
          evidenceState = { id, data: parseEvidence(result), busy: false }
          if (opts.refresh || opts.includePr) showError(null)
          render()
        },
        (error: unknown) => {
          if (run !== evidenceRun || evidenceFor !== stamp) return
          if (evidenceState?.id === id) evidenceState = { ...evidenceState, busy: false }
          if (opts.refresh || opts.includePr) {
            showFailure(error, opts.includePr ? 'Could not check PR status.' : 'Could not refresh review evidence.', () => {
              if (selectedId === id && evidenceFor === stamp) loadEvidence(id, stamp, opts)
            })
          }
          render()
        }
      )
  }

  /** Lazy effort summary for the Standup report; invalidated on EFFORT_KEY change or leaving/re-entering report. */
  let reportEffort: ReportEffort = undefined
  let reportEffortFor = ''
  function loadReportEffort(stamp: string): void {
    reportEffortFor = stamp
    patiently(() => orca.plugin.request('effort.all')).then(
      (result) => {
        if (reportEffortFor !== stamp) return
        reportEffort = typeof result === 'object' && result !== null && !Array.isArray(result) ? (result as EffortSummary) : {}
        render()
      },
      () => {
        if (reportEffortFor !== stamp) return
        if (!reportEffort) reportEffort = 'failed'
        render()
      }
    )
  }

  function loadFolder(todo: Todo, stamp: string): void {
    const load = agentLoads
    const clicks = worktreeClicks
    folderFor = stamp
    orca.plugin.request('todos.folder', { id: todo.id }).then(
      (result) => {
        if (load !== agentLoads || folderFor !== stamp) return
        const next = parseFolder(result)
        const mine = folderInfo?.worktree
        // A click since this was asked wins over the stored choice the answer carries.
        if (clicks !== worktreeClicks && next.worktree && mine && mine.projectId === next.worktree.projectId) {
          next.worktree = { ...next.worktree, on: mine.on }
        }
        folderInfo = next
        folderAnswered = stamp
        render()
      },
      () => {
        if (load !== agentLoads || folderFor !== stamp) return
        folderInfo = { folder: null, workspaceId: null, worktree: null }
        folderAnswered = stamp
        render()
      }
    )
  }

  /** Once per details opening, for the Start menu. */
  function loadWorkspaces(): void {
    const load = ++agentLoads
    workspaceList = null
    recent = null
    startIn = null
    folderInfo = null
    folderFor = null
    folderAnswered = null
    orca.plugin.request('workspaces.list').then(
      (result) => {
        if (load !== agentLoads) return
        workspaceList = parseWorkspaces(result)
        knownList = workspaceList
        agentContext.changed()
        render()
      },
      (error: unknown) => {
        if (load !== agentLoads) return
        workspaceList = { workspaces: [], focused: null }
        showFailure(error, 'Could not list the workspaces.', loadWorkspaces)
        render()
      }
    )
  }

  /** Each time the Link menu opens, for the Start workspace. */
  function loadRecent(): void {
    const load = agentLoads
    const workspaceId = startWorkspace()
    recent = null
    orca.plugin.request('sessions.recent', workspaceId ? { workspaceId } : {}).then(
      (result) => {
        // One asked before the folder said where (no workspace) is kept: dropped, the list would say Loading for good.
        if (load !== agentLoads || (workspaceId !== null && workspaceId !== startWorkspace())) return
        recent = parseRecent(result)
        render()
        revealMenu()
      },
      (error: unknown) => {
        if (load !== agentLoads) return
        recent = []
        showFailure(error, 'Could not list the past sessions.', loadRecent)
        render()
      }
    )
  }

  /** Each time the Send menu opens. */
  function loadRunning(): void {
    const load = agentLoads
    running = null
    runningError = null
    orca.plugin.request('agents.running').then(
      (result) => {
        if (load !== agentLoads) return
        running = parseRunning(result)
        runningError = null
        render()
        revealMenu()
      },
      (error: unknown) => {
        if (load !== agentLoads) return
        running = null
        runningError = error instanceof Error && error.message ? error.message : 'Could not list the running agents.'
        render()
        revealMenu()
      }
    )
  }

  /** Pastes the hand-off into a running agent; the worker links the session. */
  function send(todo: Todo, terminalId: string): void {
    // A second press before the answer would paste it twice.
    if (sendingIds.has(todo.id)) return render()
    const load = agentLoads
    const name = agentName(running?.find((a) => a.terminalId === terminalId)?.agent ?? null)
    sendingIds.add(todo.id)
    render()
    own(orca.plugin
      .request('todos.send', { id: todo.id, terminalId }))
      .then(
        () => load === agentLoads && say(`Sent to ${name}`, false),
        (error: unknown) => load === agentLoads && say(error instanceof Error ? error.message : `Could not send to ${name}.`, true)
      )
      .finally(() => {
        sendingIds.delete(todo.id)
        render()
      })
  }

  const NOTE_MS = 3000
  const NOTE_FADE_MS = 200
  /** A quiet line under Send that fades out after a while; errors stay longer. */
  function say(text: string, error: boolean): void {
    clearTimeout(noteTimer)
    sendNote = { text, error, leaving: false }
    render()
    // The line is inserted already filled, which a live region of its own may not say.
    announce(text)
    noteTimer = setTimeout(
      () => {
        if (sendNote) sendNote = { ...sendNote, leaving: true }
        render()
        noteTimer = setTimeout(() => {
          sendNote = null
          render()
        }, NOTE_FADE_MS)
      },
      error ? NOTE_MS * 2 : NOTE_MS
    )
  }

  const COPIED_MS = 1500
  function flashCopied(what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report', ok: boolean): void {
    clearTimeout(copiedTimer)
    copied = { what, result: ok ? 'ok' : 'failed' }
    render()
    copiedTimer = setTimeout(() => {
      copied = null
      render()
    }, COPIED_MS)
  }

  /** The to-do's .md path (a list item's is its list file) when its project is connected to a folder, else null. */
  function fileFor(todo: Todo): Promise<FileRef | null> {
    const p = todo.project ? projects.find((r) => r.name.toLowerCase() === todo.project?.toLowerCase()) : undefined
    if (!p || !isConnected(p)) return Promise.resolve(null)
    if (todoFile?.id !== todo.id || todoFile.ref !== todo.ref) {
      const file = orca.plugin.request('todos.get', { id: todo.id }).then(
        (result) => {
          const r = fieldsOf(result)
          return typeof r.file === 'string' ? { path: r.file, list: r.list === true } : null
        },
        () => null
      )
      todoFile = { id: todo.id, ref: todo.ref, file }
    }
    return todoFile.file
  }

  /** Takes a list item out of its list into `<REF>.md`; the storage echo reloads the File row. */
  function moveToFile(todo: Todo): void {
    if (movingFileIds.has(todo.id)) return
    movingFileIds.add(todo.id)
    render()
    run(
      orca.plugin
        .request('todos.moveToFile', { id: todo.id })
        .then(() => {
          announce('Moved to its own file.')
        })
        .finally(() => {
          todoFile = null
          movingFileIds.delete(todo.id)
          render()
        }),
      undefined,
      undefined,
      'Could not move the to-do to its own file.'
    )
  }

  /** Asks which repos can be connected from their declared or default folder; the panel only. */
  function loadOffers(): void {
    if (mode !== 'panel') return
    const ask = ++offerLoads
    orca.plugin.request('folders.offers').then(
      (result) => {
        if (ask !== offerLoads) return
        offers = parseOffers(result)
        render()
      },
      () => undefined
    )
  }

  /** Connects every offered repo; the bar asks again once they are in. */
  function connectOffers(): void {
    if (offersBusy || offers.length === 0) return
    offersBusy = true
    render()
    const request = orca.plugin.request('folders.connectOffers', { repos: offers.map((o) => o.repo) }).finally(() => {
      offersBusy = false
      render()
      loadOffers()
    })
    run(request)
  }

  /** Dismisses every offered repo; they are not offered again. */
  function dismissOffers(): void {
    const repos = offers.map((o) => o.repo)
    if (offersBusy || repos.length === 0) return
    const bar = list?.querySelector<HTMLElement>('.offers')
    const box = bar?.getBoundingClientRect()
    offers = []
    render()
    if (bar && box && !bar.isConnected) depart(bar, box)
    addInput.focus()
    run(Promise.all(repos.map((repo) => orca.plugin.request('folders.dismissOffer', { repo }))), loadOffers)
  }

  async function loadDefaultFolder(): Promise<void> {
    const folder = fieldsOf(await orca.plugin.request('folders.default').catch(() => null)).folder
    defaultFolder = typeof folder === 'string' ? folder : null
    render()
  }

  const FOLDER_SAVED_MS = 2000
  function clearDefaultFolderSaved(): void {
    clearTimeout(defaultFolderSavedTimer)
    defaultFolderSavedTimer = undefined
    defaultFolderSaved = false
    defaultFolderSavedRun++
  }

  /** Saves the Default folder field (empty clears it); the field shows the folder as the worker kept it. */
  function saveDefaultFolder(field: HTMLInputElement): void {
    const folder = field.value.trim() || null
    if (folder === defaultFolder) {
      if (badFolders.delete('default')) render()
      return
    }
    clearDefaultFolderSaved()
    const run = defaultFolderSavedRun
    orca.plugin.request('folders.setDefault', { folder }).then(
      (result) => {
        if (run !== defaultFolderSavedRun) return
        const saved = fieldsOf(result).folder
        defaultFolder = typeof saved === 'string' ? saved : null
        badFolders.delete('default')
        if (document.activeElement !== field) field.value = defaultFolder ?? ''
        showError(null)
        defaultFolderSaved = true
        announce('Default folder saved.')
        render()
        defaultFolderSavedTimer = setTimeout(() => {
          if (run !== defaultFolderSavedRun) return
          defaultFolderSaved = false
          defaultFolderSavedTimer = undefined
          const status = detailsView.querySelector('#s-folder-status')
          if (status) status.textContent = ''
          drawn.delete(detailsView)
          render()
        }, FOLDER_SAVED_MS)
        loadOffers()
      },
      (error: unknown) => {
        if (run !== defaultFolderSavedRun) return
        clearDefaultFolderSaved()
        badFolders.set('default', { typed: field.value, why: error instanceof Error ? error.message : 'The default folder could not be saved.' })
        render()
      }
    )
  }

  /** Saves a project's prefix on Enter or leaving the field; a refusal shows under its row. */
  function savePrefix(field: HTMLInputElement): void {
    const project = projects.find((p) => p.name === field.dataset.tag)
    if (!project) return
    const key = project.name.toLowerCase()
    const prefix = field.value.trim().toUpperCase()
    field.value = prefix
    if (prefix === (refState.prefixes[key] ?? '')) {
      if (prefixing === key) prefixing = null
      render()
      return
    }
    const entered = prefixEntered
    if (!prefix) {
      refusePrefix(key, prefix, 'Prefix must be 2 to 6 letters or digits, starting with a letter.', entered)
      return
    }
    pending++
    orca.plugin
      .request('projects.setPrefix', { name: project.name, prefix })
      .then(
        (result) => {
          const reply = fieldsOf(result)
          const saved = typeof reply.prefix === 'string' ? reply.prefix : prefix
          const next = typeof reply.next === 'number' ? reply.next : 1
          refState = { ...refState, prefixes: { ...refState.prefixes, [key]: saved }, next: { ...refState.next, [saved]: next } }
          delete prefixErrors[key]
          if (prefixing === key) prefixing = null
          render()
        },
        (error: unknown) => refusePrefix(key, prefix, error instanceof Error ? error.message : 'The prefix could not be saved.', entered)
      )
      .finally(() => {
        pending--
        if (pending === 0 && staleWhilePending) {
          staleWhilePending = false
          reloadTodos()
        }
      })
  }

  /** Shows why under the row and keeps what was typed; after Enter the field takes the focus back. */
  function refusePrefix(key: string, typed: string, why: string, entered: boolean): void {
    prefixErrors[key] = why
    if (prefixing !== key) return render()
    prefixDraft = typed
    render()
    if (entered && document.activeElement === document.body) detailsView.querySelector<HTMLInputElement>('.proj-prefix-input')?.focus()
  }

  async function readSettings(): Promise<void> {
    notesEnabled = (await orca.settings.get(NOTES_SETTING)) !== false
    notifyEnabled = (await orca.settings.get(NOTIFICATIONS_SETTING)) !== false
    if (!notifyEnabled) {
      notifyTest = 'idle'
      notifyTestRun++
    }
    reportsEnabled = (await orca.settings.get(REPORTS_SETTING)) === true
    cliEnabled = (await orca.settings.get(CLI_SETTING)) === true
    resumeEnabled = (await orca.settings.get(QUEUE_RESUME_SETTING)) === true
    tickEnabled = (await orca.settings.get(TICK_SETTING)) !== false
    gateEnabled = (await orca.settings.get(GATE_SETTING)) === true
    reviewEnabled = (await orca.settings.get(AUTO_REVIEW_SETTING)) === true
    agentContext.changed()
    render()
  }

  /** Optimistic; Orca's Settings and the Notes pane hear it through `onDidChange`. */
  function setSetting(key: typeof NOTES_SETTING | typeof NOTIFICATIONS_SETTING | typeof REPORTS_SETTING | typeof CLI_SETTING | typeof QUEUE_RESUME_SETTING | typeof TICK_SETTING | typeof GATE_SETTING | typeof AUTO_REVIEW_SETTING, value: boolean): void {
    if (key === NOTES_SETTING) notesEnabled = value
    else if (key === REPORTS_SETTING) {
      reportsEnabled = value
      agentContext.changed()
    } else if (key === CLI_SETTING) cliEnabled = value
    else if (key === QUEUE_RESUME_SETTING) resumeEnabled = value
    else if (key === TICK_SETTING) tickEnabled = value
    else if (key === GATE_SETTING) gateEnabled = value
    else if (key === AUTO_REVIEW_SETTING) reviewEnabled = value
    else notifyEnabled = value
    render()
    orca.settings.set(key, value).catch((error: unknown) => {
      showFailure(error, 'The setting could not be saved.')
      void readSettings()
    })
  }

  const reasonOf = (error: unknown, fallback: string): string => {
    const { message } = fieldsOf(error)
    return typeof message === 'string' && message ? message : fallback
  }

  function exportData(): void {
    if (dataView.exporting) return
    dataView = { ...dataView, exporting: true, exportError: undefined }
    render()
    orca.plugin.request('data.export').then(
      (result) => {
        dataView = { ...dataView, exporting: false, exported: result as unknown as DataState['exported'] }
        render()
      },
      (error: unknown) => {
        dataView = { ...dataView, exporting: false, exported: undefined, exportError: reasonOf(error, 'The export could not be saved.') }
        render()
      }
    )
  }

  /** Runs `change`, which redraws, and sends off a copy of the `selector` element if that took it away. */
  function departing(selector: string, change: () => void): void {
    const el = detailsView.querySelector<HTMLElement>(selector)
    const box = el?.getBoundingClientRect()
    const copy = el?.cloneNode(true) as HTMLElement | undefined
    change()
    if (!box || !copy || detailsView.querySelector(selector)) return
    for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id')
    depart(copy, box)
  }

  /** Opens the Restore field with the newest export in it, unless a path was typed. */
  function toggleRestore(): void {
    departing('.setting-restore', () => {
      const nextOpen = !dataView.open
      dataView = { ...dataView, open: nextOpen, ...(nextOpen ? {} : { error: undefined }) }
      render()
    })
    if (dataView.open) arrive(detailsView.querySelector('.setting-restore'))
    if (!dataView.open || dataView.path) return
    orca.plugin.request('data.exports').then(
      (result) => {
        const { latest } = fieldsOf(result)
        if (typeof latest !== 'string' || dataView.path) return
        dataView = { ...dataView, path: latest }
        render()
      },
      () => undefined
    )
  }

  function restoreData(): void {
    if (dataView.restoring) return
    dataView = { ...dataView, restoring: true, error: undefined, report: undefined }
    render()
    orca.plugin.request('data.restore', { path: dataView.path ?? '' }).then(
      (result) => {
        dataView = { ...dataView, restoring: false, report: result as unknown as DataState['report'] }
        render()
      },
      (error: unknown) => {
        dataView = { ...dataView, restoring: false, error: reasonOf(error, 'The file could not be restored.') }
        render()
      }
    )
  }

  /** Project records with their folder status. */
  const infos = (): ProjectInfo[] =>
    projectInfos(projects, todos).map((p) => {
      // Own keys only: a project named constructor or __proto__ must not read an inherited member.
      const key = p.name.toLowerCase()
      const found = p.codeFolder && Object.hasOwn(codeFound, key) ? codeFound[key] : undefined
      return { ...p, sync: Object.hasOwn(statuses, key) ? (statuses[key] ?? null) : null, ...(found === undefined ? {} : { codeFolderFound: found }) }
    })

  /** Each project's stored prefix and the next number a new to-do gets, by lower-case name. */
  const prefixViews = (): Record<string, { prefix: string; next: number }> =>
    Object.fromEntries(
      projects.map((p): [string, { prefix: string; next: number }] => {
        const prefix = refState.prefixes[p.name.toLowerCase()] ?? ''
        return [p.name.toLowerCase(), { prefix, next: prefix ? (refState.next[prefix] ?? 1) : 1 }]
      })
    )

  /** Scans the repo for folders that hold to-dos, once per repo and project; it always ends in suggestions or an error (15 s at most). */
  function scanFolders(p: Project | null, repo: string): void {
    const key = scanKey(repo, p)
    if (folderScan?.key === key) return
    folderScan = { key, list: null, error: null }
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Scanning the repo took too long.')), 15_000)
    })
    Promise.race([orca.plugin.request('projects.folders', { repo, ...(p ? { name: p.name } : {}) }), timeout])
      .then(
        (result) => {
          if (folderScan?.key !== key) return
          folderScan = { key, list: parseSuggestions(fieldsOf(result).suggestions), error: null }
        },
        (error: unknown) => {
          if (folderScan?.key !== key) return
          folderScan = { key, list: null, error: error instanceof Error && error.message ? error.message : 'Could not scan the repo.' }
        }
      )
      .finally(() => {
        clearTimeout(timer)
        render()
      })
  }


  /** A pick on the Connect page; New project… and Other folder… open their field. */
  function pickConnect(name: string, value: string): void {
    const c = connectPage
    if (!c) return render()
    if (name === CONNECT_AGENT) return value === COPY_PROMPT ? copySetup() : setup(value)
    if (value === NEW_PROJECT || value === OTHER_FOLDER) {
      connectPage = value === NEW_PROJECT ? { ...c, naming: true } : openFolderField(c)
      render()
      const field = detailsView.querySelector<HTMLInputElement>(value === NEW_PROJECT ? '#c-new' : '#c-folder')
      field?.focus()
      field?.select()
      return
    }
    if (name === CONNECT_PROJECT) connectPage = { ...c, project: value }
    else if (name === CONNECT_REPO) connectPage = { ...c, repo: value, folder: null, otherField: false }
    else connectPage = { ...c, folder: value }
    showError(null)
    render()
    focusTrigger(name)
  }

  /** Enter in New project…: creates it and picks it. */
  function commitConnectProject(field: HTMLInputElement): void {
    const name = createProject(field.value, randomProjectColor())
    if (!name || !connectPage) return
    connectPage = { ...connectPage, naming: false, project: name }
    render()
    focusTrigger(CONNECT_PROJECT)
  }

  /** Enter in Other folder…: a folder inside the repo. */
  function commitConnectFolder(field: HTMLInputElement): void {
    if (!connectPage) return
    const done = commitFolder(connectPage, field.value)
    if ('error' in done) return showError(done.error)
    connectPage = done.page
    showError(null)
    render()
    focusTrigger(CONNECT_FOLDER)
  }

  /** The folder to connect: one still in Other folder… is checked first; an empty or unusable one says why, and nothing connects. */
  function typedFolder(folder: string): string | null {
    if (!connectPage?.otherField) return folder
    const done = folderToConnect(connectPage, folder)
    if ('error' in done) {
      showError(done.error)
      return null
    }
    connectPage = done.page
    showError(null)
    return done.folder
  }

  /** Connect: links the repo, then reads and writes the folder; the page then shows what it read. */
  function connectGo(): void {
    const { p, name, repo, folder: picked } = connectPicks()
    if (!connectPage || connectPage.busy || !repo || picked === null || !(p || name)) return
    const folder = typedFolder(picked)
    if (!folder) return
    const owner = folderOwner(projects, repo, folder, p ?? undefined)
    if (owner) return showError(`${folder} is already connected to ${owner.name}.`)
    connectPage = { ...connectPage, busy: 'connect' }
    const { token } = connectPage
    render()
    connectProject(token, p, name, repo)
      .then((target) => orca.plugin.request('projects.connect', { name: target.name, repo, folder }).then((result) => connected(token, target, result)))
      .catch((error: unknown) => connectFailed(token, error, 'Could not connect the folder.'))
  }

  /** The picked project, else the new one named after the repo, created with it first; `token`: the page that asked. */
  async function connectProject(token: number, p: Project | null, name: string | null, repo: string): Promise<Project> {
    if (p) return p
    const checked = checkProjectName(projects, name ?? '')
    if (typeof checked === 'string') throw new Error(`${checked[0].toUpperCase()}${checked.slice(1)}.`)
    const color = randomProjectColor()
    await orca.plugin.request('projects.add', { name: checked.name, repo, color })
    const made: Project = { name: checked.name, color, repo, folder: null, createdAt: Date.now() }
    projects = [...projects, made]
    if (connectPage?.token === token) connectPage = { ...connectPage, project: made.name }
    return made
  }

  /** Let an agent set it up: connects like Connect, then pastes the setup prompt into the agent. */
  function setup(terminalId: string): void {
    const { p, name, repo, folder: picked } = connectPicks()
    if (!connectPage || connectPage.busy) return render()
    if (!repo || picked === null || !(p || name)) {
      showError('Choose a repo and a folder first.')
      return render()
    }
    const folder = typedFolder(picked)
    if (!folder) return render()
    const agent = agentName(running?.find((a) => a.terminalId === terminalId)?.agent ?? null)
    connectPage = { ...connectPage, busy: 'setup' }
    const { token } = connectPage
    render()
    connectProject(token, p, name, repo)
      .then((target) =>
        orca.plugin.request('projects.setup', { name: target.name, repo, folder, terminalId }).then((result) => {
          connected(token, target, result)
          if (connectPage?.token === token) say(`Sent to ${agent}`, false)
        })
      )
      .catch((error: unknown) => connectFailed(token, error, `Could not send to ${agent}.`))
  }

  function connected(token: number, p: Project, result: unknown): void {
    const reply = fieldsOf(result)
    const read = parseSummary(reply.read)
    if (connectPage?.token === token) {
      connectPage = { ...connectPage, busy: null, result: { read, written: typeof reply.written === 'number' ? reply.written : 0 } }
      problemsOpen = read.errors.length ? p.name.toLowerCase() : null
    }
    showError(keptText(reply.read) || null)
    reloadTodos()
  }

  function connectFailed(token: number, error: unknown, fallback: string): void {
    if (connectPage?.token === token) connectPage = { ...connectPage, busy: null }
    showFailure(error, fallback)
    render()
  }

  /** Copy prompt: the setup prompt the agent would get. */
  function copySetup(): void {
    const { p, name, repo, folder } = connectPicks()
    const project = p?.name ?? name
    if (!project || !repo) {
      showError('Choose a repo first.')
      return render()
    }
    if (folder === null) return showError('Choose a folder first.')
    const checked = typedFolder(folder)
    if (!checked) return render()
    render()
    void copyText(setupBrief({ repo, folder: checked, project })).then((ok) => say(ok ? 'Prompt copied' : 'Could not copy the prompt.', !ok))
  }

  /** Back to In Dandori; no files are deleted. */
  function disconnect(p: Project): void {
    projects = projects.map((r) => (r === p ? { ...r, folder: null } : r))
    render()
    retriable(() => orca.plugin.request('projects.disconnect', { name: p.name }))
  }

  /** Pastes the conversion brief into a running agent. */
  function sendConvert(terminalId: string): void {
    if (convertSending) return render()
    const p = projects.find((r) => r.name.toLowerCase() === problemsOpen)
    if (!p) return render()
    const load = agentLoads
    const name = agentName(running?.find((a) => a.terminalId === terminalId)?.agent ?? null)
    convertSending = true
    importFor = null
    render()
    orca.plugin
      .request('projects.convert', { name: p.name, terminalId })
      .then(
        () => {
          if (load === agentLoads && (page() === 'projects' || page() === 'connect')) say(`Sent to ${name}`, false)
        },
        (error: unknown) => {
          if (load === agentLoads && (page() === 'projects' || page() === 'connect')) say(error instanceof Error ? error.message : `Could not send to ${name}.`, true)
        }
      )
      .finally(() => {
        convertSending = false
        render()
      })
  }

  /** Imports a todo.txt into the project's folder; the status reloads without it. */
  function importTodoTxt(name: string, file: string): void {
    if (importFile) return
    const load = agentLoads
    importFor = name.toLowerCase()
    importFile = file
    render()
    orca.plugin
      .request('projects.importTodoTxt', { name, file })
      .then(
        (result) => {
          const n = fieldsOf(result).written
          const written = typeof n === 'number' ? n : 0
          showError(keptText(fieldsOf(result).read) || null)
          if (load === agentLoads && (page() === 'projects' || page() === 'connect')) say(`Imported ${written} to-do${written === 1 ? '' : 's'}`, false)
        },
        (error: unknown) => {
          importFor = null
          showFailure(error, `Could not import ${file}.`)
        }
      )
      .finally(() => {
        importFile = null
        render()
      })
  }

  /** Copy brief: the same brief Send to agent pastes. */
  function copyConvert(): void {
    const p = projects.find((r) => r.name.toLowerCase() === problemsOpen)
    const problems = p ? (statuses[p.name.toLowerCase()]?.problems ?? []) : []
    if (!p || !isConnected(p) || problems.length === 0) return
    // Only the files that fail, as Send to agent lists them: a warned file reads already.
    const files = briefFiles(problems)
    if (files.length === 0) return showError(`${p.folder} has no files that need converting.`)
    const brief = convertBrief({ repo: p.repo, folder: p.folder, project: p.name, files })
    void copyText(brief).then((ok) => {
      flashCopied('convert', ok)
      announce(ok ? 'Brief copied.' : 'Could not copy the brief.')
    })
  }

  /** Once per Manage projects opening, for the Repository menus. */
  function loadRepos(): void {
    const load = agentLoads
    repos = null
    reposError = null
    orca.plugin.request('projects.list').then(
      (result) => {
        if (load !== agentLoads) return
        codeFound = parseFound(result)
        render()
      },
      () => undefined
    )
    orca.plugin.request('workspaces.list').then(
      (result) => {
        if (load !== agentLoads) return
        repos = parseRepos(result)
        reposError = null
        render()
      },
      (error: unknown) => {
        if (load !== agentLoads) return
        repos = []
        reposError = error instanceof Error && error.message ? error.message : 'Could not list the open repositories.'
        if (page() === 'projects' || page() === 'connect') showFailure(error, 'Could not list the open repositories.', loadRepos)
        render()
      }
    )
  }

  /** Moves the focus on a renamed project: this view's, else the one the other view stored since this one last read the settings. */
  function followRename(was: string, to: string): void {
    const old = `project:${was.toLowerCase()}`
    if (ui.scope.toLowerCase() === old) return saveUi({ scope: `project:${to}` })
    void settings
      .read()
      .then((stored) => (stored?.scope.toLowerCase() === old ? settings.save({ scope: `project:${to}` }) : undefined))
      .catch(() => undefined)
  }

  /** Optimistic: shows the change (a rename moves its to-dos and the focus on it), then sends it. */
  function changeProject(name: string, patch: { rename?: string; color?: TagColor; repo?: string | null }): void {
    const p = projects.find((r) => r.name === name)
    if (!p) return
    const next: Project = { ...p, name: patch.rename ?? p.name, color: patch.color ?? p.color, repo: patch.repo === undefined ? p.repo : patch.repo }
    projects = projects.map((r) => (r === p ? next : r))
    if (patch.rename) {
      todos = renameTodos(todos, p.name, patch.rename)
      if (ui.scope.toLowerCase() === `project:${p.name.toLowerCase()}`) saveUi({ scope: `project:${patch.rename}` })
    }
    render()
    // A Retry that succeeds follows the rename again: the failure below took the view back to the old name.
    const follow = (): void => {
      if (patch.rename) followRename(p.name, patch.rename)
    }
    retriable(() => orca.plugin.request('projects.update', { name, ...patch }), follow, () => {
      // Refused rename: the project keeps its old name, so the focus goes back to it.
      if (patch.rename && ui.scope === `project:${patch.rename}`) saveUi({ scope: `project:${p.name}` })
    })
  }

  /** Enter keeps the field open on a taken name; leaving it gives the rename up. */
  function commitRename(field: HTMLInputElement, keepOnError: boolean): void {
    const p = projects.find((r) => r.name === field.dataset.tag)
    const name = cleanProjectName(field.value)
    const checked = p && name ? checkProjectName(projects, name, p) : null
    if (typeof checked === 'string') {
      showError(`${checked[0].toUpperCase()}${checked.slice(1)}.`)
      if (keepOnError) return
    }
    renaming = null
    if (p && checked && typeof checked === 'object' && checked.name !== p.name) changeProject(p.name, { rename: checked.name })
    else render()
    if (keepOnError) focusTrigger(projectMenu(typeof checked === 'object' && checked ? checked.name : (p?.name ?? '')))
  }

  /** Adds a project with `color`; null (and why, in the error bar) when the name is empty or taken. */
  function createProject(typed: string, color: TagColor): string | null {
    const name = cleanProjectName(typed)
    if (!name) return null
    const checked = checkProjectName(projects, name)
    if (typeof checked === 'string') {
      showError(`${checked[0].toUpperCase()}${checked.slice(1)}.`)
      return null
    }
    projects = [...projects, { name: checked.name, color, repo: null, folder: null, createdAt: Date.now() }]
    run(orca.plugin.request('projects.add', { name: checked.name, color }))
    return checked.name
  }

  /** Creates the project with the colour its mark shows; a taken name keeps the field open. */
  function commitNew(field: HTMLInputElement): void {
    if (!adding || !createProject(field.value, adding)) return
    adding = null
    render()
    detailsView.querySelector<HTMLElement>('.proj-add')?.focus()
  }

  function deleteProject(name: string): void {
    const p = projects.find((r) => r.name === name)
    confirmingProject = null
    if (!p) return render()
    const removed = removeProject(todos, projects, p)
    todos = removed.todos
    projects = removed.projects
    if (ui.scope.toLowerCase() === `project:${p.name.toLowerCase()}`) saveUi({ scope: 'all' })
    render()
    retriable(() => orca.plugin.request('projects.remove', { name }))
  }

  /** A pick in a project's ⋯ menu; Repository and Folder turn the same menu into their lists. */
  function pickProject(name: string, value: string): void {
    const p = projects.find((r) => projectMenu(r.name) === name)
    if (!p) return render()
    const key = p.name.toLowerCase()
    if (value === 'rename') {
      prefixing = null
      renaming = key
      render()
      const field = detailsView.querySelector<HTMLInputElement>('#p-rename')
      field?.focus()
      field?.select()
    } else if (value === 'prefix') {
      delete prefixErrors[key]
      renaming = null
      prefixing = key
      prefixDraft = null
      render()
      const field = detailsView.querySelector<HTMLInputElement>('#p-prefix')
      field?.focus()
      field?.select()
    } else if (value === 'color') {
      projectPalette = projectPalette === key ? null : key
      render()
      detailsView.querySelector<HTMLElement>('.proj-list .swatch.is-on')?.focus()
    } else if (value === 'delete') {
      confirmingProject = key
      render()
      detailsView.querySelector<HTMLElement>('.proj-row.is-confirm .text-btn')?.focus()
    } else if (value === 'repo') {
      repoMenu = true
      const { items, current } = menuOf(name)
      menu = { name, active: items.findIndex((i) => i.value === current) }
      if (repos === null) loadRepos()
      render()
      focusTrigger(name)
    } else if (value.startsWith('repo:')) {
      const repo = value.slice('repo:'.length) || null
      const owner = repo ? repoOwner(projects, repo, p) : undefined
      if (owner) {
        showError(`${repo} is already linked to ${owner.name}.`)
        render()
      } else changeProject(p.name, { repo })
      focusTrigger(name)
    } else if (value === 'folder') {
      openPage('connect', p.name)
    } else if (value === 'disconnect') {
      disconnect(p)
      focusTrigger(name)
    }
  }

  const SPIN_MS = 700
  /** Reads the connected folders; the icon turns until they are in, ending on a whole turn. */
  function refresh(): void {
    if (refreshing) return
    refreshing = true
    const began = performance.now()
    render()
    let answer: unknown
    const read = orca.plugin.request('todos.refresh').then((summary) => void (answer = summary))
    const unread = (): string => {
      const { errors } = fieldsOf(answer)
      const connected = projects.filter(isConnected)
      const where = connected.length === 1 ? ` in ${connected[0].folder}` : ''
      // The list of all work shows every folder's problems bar (its status may not be reloaded yet); a narrower one, only what it has.
      const barShows = !!list && !list.hidden && !listView?.hidden && (scopeNow() === 'all' || scopedProblems(scopeNow()).length > 0)
      const bad = Array.isArray(errors) ? refreshProblemText(errors, where, barShows) : ''
      // A file that stayed after its to-do was deleted or moved: said here, as nothing else would show why.
      return [bad, keptText(answer)].filter(Boolean).join('. ')
    }
    const settled = read.finally(
      () => new Promise<void>((resolve) => setTimeout(resolve, SPIN_MS - ((performance.now() - began) % SPIN_MS)))
    )
    run(
      settled.finally(() => {
        refreshing = false
        render()
      }),
      () => {
        const said = unread()
        if (said) showError(said)
      },
      () => {
        if (failed) showFailure(failed.error, failed.fallback, () => refresh())
      },
      'Could not refresh the folders.'
    )
  }

  /** The bar drops in (CSS) or fades out where it stood; what is under it glides to make or give back the room. */
  function showError(message: string | null): void {
    openFailed = false
    failed = null
    retry = null
    paintError(message === null ? null : errorBannerHtml(message))
  }

  /** A failed request: a plain sentence (failure.ts), with Retry when `again` is safe to send. */
  function showFailure(error: unknown, fallback: string, again: (() => void) | null = null): void {
    openFailed = false
    failed = { error, fallback }
    retry = again
    paintError(failureHtml(error, fallback, again !== null))
  }

  /** The error bar holds a failed Open, which going elsewhere clears. */
  let openFailed = false

  /** Opens something: a failure says what did not open, as nothing was being saved. */
  function openIt(what: string, request: Promise<unknown>): void {
    request.then(
      () => {
        if (openFailed) showError(null)
      },
      (error: unknown) => {
        showFailure(error, `Could not open ${what}.`)
        openFailed = true
      }
    )
  }

  function paintError(html: string | null): void {
    const toggles = errorBar.hidden !== (html === null)
    const blocks = toggles ? measure(app, BLOCKS, blockKey) : null
    // It leaves the way it came: up in the panel, down on the board.
    if (html === null && !errorBar.hidden) exitGhost(errorBar, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${mode === 'board' ? 6 : -4}px)` }])
    errorBar.innerHTML = html ?? ''
    errorBar.hidden = html === null
    play(blocks, app, BLOCKS, blockKey)
  }

  /** `run` for a change that does no harm when sent twice: its failure offers Retry. */
  function retriable(send: () => Promise<unknown>, then?: () => void, undo?: () => void, fallback = 'The change could not be saved.'): void {
    run(
      send(),
      then,
      () => {
        undo?.()
        if (failed) showFailure(failed.error, failed.fallback, () => retriable(send, then, undo, fallback))
      },
      fallback
    )
  }

  /** On refusal, shows the error and reloads; storage echoes wait for the last write. */
  function run(request: Promise<unknown>, then?: () => void, failed?: () => void): void
  function run(request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string): void
  function run(request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback = 'The change could not be saved.'): void {
    pending++
    request
      .then(
        () => {
          showError(null)
          then?.()
        },
        (error: unknown) => {
          showFailure(error, fallback)
          staleWhilePending = true
          onFail?.()
        }
      )
      .finally(() => {
        pending--
        if (pending === 0 && staleWhilePending) {
          staleWhilePending = false
          reloadTodos()
        }
      })
  }

  /** A change the panel made to one to-do: a delete right after it counts it as seen. */
  const own = (request: Promise<unknown>): Promise<unknown> =>
    request.then((answer) => {
      deletion.wrote(answer)
      return answer
    })

  /** Brief quiet autosave whisper in Details `.d-nav` after a successful field save. */
  let savedTimer: ReturnType<typeof setTimeout> | undefined
  function syncAttachStatus(id: string): void {
    const el = detailsView.querySelector<HTMLElement>('#d-saved')
    if (!el || detailsView.hidden || page() !== null || selectedId !== id) return
    if ((attachingCounts.get(id) ?? 0) > 0) {
      clearTimeout(savedTimer)
      el.textContent = 'Uploading image…'
      el.classList.add('is-shown')
    } else if (el.textContent === 'Uploading image…') {
      el.classList.remove('is-shown')
      el.textContent = ''
    }
  }
  function flashSaved(): void {
    const el = detailsView.querySelector<HTMLElement>('#d-saved')
    if (!el || detailsView.hidden || page() !== null) return
    if (selectedId && (attachingCounts.get(selectedId) ?? 0) > 0) return
    clearTimeout(savedTimer)
    el.textContent = 'Saved'
    el.classList.add('is-shown')
    savedTimer = setTimeout(() => {
      el.classList.remove('is-shown')
      savedTimer = setTimeout(() => {
        if (!el.classList.contains('is-shown')) el.textContent = ''
      }, 200)
    }, 1500)
  }

  /** Optimistic: shows the change, then sends it. */
  function update(id: string, patch: Record<string, string | null | string[]>, onFail?: () => void, onOk?: () => void): void {
    const parsed = parsePatch(patch)
    if (typeof parsed === 'string') {
      showError(parsed)
      return
    }
    // Another status answers a held tick: it is dropped, not sent first, or a repeating to-do would make its next one.
    if (patch.status && patch.status !== 'done') dropTick(id)
    // A tick is held for Undo, as a delete is.
    if (patch.status === 'done' && Object.keys(patch).length === 1 && findTodo(id)?.status !== 'done') return tickDone(id)
    const next = updateTodo(todos, id, parsed, Date.now(), { answer: true })
    if (next) {
      todos = next.todos
      render()
    }
    retriable(() => own(orca.plugin.request('todos.update', { id, ...patch })), () => {
      if (selectedId === id) flashSaved()
      onOk?.()
    }, onFail)
  }

  const BEAT_MS = 600
  const FOLD_MS = 240
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  /** The shown row or card of a to-do. */
  function itemOf(id: string): HTMLElement | null {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-drag-id="${CSS.escape(id)}"]`)) {
      if (el.offsetParent) return el
    }
    return null
  }

  function release(id: string): void {
    clearTimeout(leaveTimers.get(id))
    leaveTimers.delete(id)
    leaving.delete(id)
  }

  /** Ticking done shows the tick where the to-do is for a beat, then it leaves (`leave`); ticking again in the beat restores its status. Unticking is immediate. */
  function toggle(todo: Todo, box: HTMLElement): void {
    const focused = document.activeElement === box
    // Still held: unticking is its Undo, so the old status comes back, not Ready.
    if (deletion.ticked(todo.id)) return void undoDelete(false, true)
    const status = leaving.get(todo.id)?.status ?? toggledStatus(todo)
    release(todo.id)
    if (status === 'done') {
      leaving.set(todo.id, { status: todo.status, order: todo.order })
      leaveTimers.set(
        todo.id,
        setTimeout(() => leave(todo.id), BEAT_MS)
      )
    }
    update(todo.id, { status })
    const icon = itemOf(todo.id)?.querySelector<HTMLElement>('.status-icon')
    if (status !== 'done' && !reducedMotion.matches) {
      const t = tokens()
      icon?.firstElementChild?.animate([{ transform: 'scale(0.6)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: t.d3, easing: t.spring })
    }
    if (focused) icon?.focus()
  }

  /** Clones exiting elements at their fixed viewport rects and fades/slides them out on compositor-only properties while FLIP glides siblings up. */
  function slideExit(exiting: readonly HTMLElement[]): void {
    const t = tokens()
    // Read phase: capture all rects before any DOM mutations.
    const boxes = exiting.map((el) => ({ el, rect: el.getBoundingClientRect() }))
    // Write phase: append inert fixed ghosts and animate opacity + transform only.
    for (const { el, rect } of boxes) {
      if (!rect.width && !rect.height) continue
      const copy = el.cloneNode(true) as HTMLElement
      for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
        node.removeAttribute('id')
        node.removeAttribute('role')
        for (const name of node.getAttributeNames()) if (name.startsWith('data-') && name !== 'data-color' && name !== 'data-status') node.removeAttribute(name)
      }
      copy.classList.add('flip-ghost')
      copy.inert = true
      copy.setAttribute('aria-hidden', 'true')
      copy.style.animation = 'none'
      Object.assign(copy.style, {
        position: 'fixed',
        boxSizing: 'border-box',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: '0',
        pointerEvents: 'none',
        zIndex: '4'
      })
      document.body.append(copy)
      const out = copy.animate(
        [
          { opacity: 1, transform: 'none' },
          { opacity: 0, transform: 'translateX(14px)' }
        ],
        { duration: FOLD_MS, easing: t.out, fill: 'forwards' }
      )
      out.finished.then(
        () => copy.remove(),
        () => copy.remove()
      )
      // Mark the live node as a ghost so FLIP's measure() skips it (no duplicate ghost) while gliding remaining siblings up.
      el.classList.add('flip-ghost')
    }
  }

  /** After the beat the row or card slides out (its group header too when it was the last) while FLIP glides what is below up; then it is drawn where done to-dos go, if this view shows them. */
  function leave(id: string): void {
    leaveTimers.delete(id)
    // Mid-drag, a removal and redraw would pull rows from under the pointer (and the dragged row from its dragend): wait it out.
    if (dragId !== null) {
      leaveTimers.set(
        id,
        setTimeout(() => leave(id), BEAT_MS)
      )
      return
    }
    const item = itemOf(id)
    const zone = item?.parentElement
    const hadFocus = Boolean(item?.contains(document.activeElement))
    // Focus moves on to the next status icon in the view, else the one before.
    const icons = [...document.querySelectorAll<HTMLElement>('.status-icon')].filter((b) => b.offsetParent && !b.closest('.flip-ghost'))
    const at = icons.findIndex((b) => b.dataset.id === id)
    const nextId = at < 0 ? undefined : (icons[at + 1] ?? icons[at - 1])?.dataset.id
    // `fadeIn`: it exited and reappears among the done ones; a row that stayed glides there in view instead (render).
    const finish = (fadeIn = true): void => {
      if (!leaving.delete(id)) return
      render()
      const back = itemOf(id)
      // The last row has left: what stands in its place arrives.
      if (fadeIn && item && !back) arrive(list?.querySelector('.empty'), undefined, tokens().d3)
      if (fadeIn && back && !reducedMotion.matches) back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokens().d2, easing: tokens().out })
      if (hadFocus && nextId) itemOf(nextId)?.querySelector<HTMLElement>('.status-icon')?.focus()
    }
    if (!item || !zone) return finish()
    // This view shows done to-dos (the board's Done column, the list's All or Done): the row glides there and settles, by
    // render's layout motion, instead of exiting. Without motion it just shows there.
    const stays = visibleTodos(scoped(), listFilter(), query, narrow()).some((t) => t.id === id)
    if (stays) {
      settling.add(`id:${id}`)
      return finish(false)
    }
    // Focus moves on now, and the leaving row takes no clicks, keys or drags, nor counts as a drop target, while it goes.
    if (hadFocus && nextId) itemOf(nextId)?.querySelector<HTMLElement>('.status-icon')?.focus()
    item.inert = true
    item.removeAttribute('draggable')
    delete item.dataset.dragId
    // Any redraw from here on leaves the row out, so it cannot reappear mid-exit.
    const entry = leaving.get(id)
    if (entry) entry.gone = true
    if (reducedMotion.matches) {
      item.animate([{ opacity: 0 }], { duration: 120, fill: 'forwards' }).finished.then(() => finish(), () => finish())
      return
    }
    const header = zone.childElementCount === 1 ? zone.previousElementSibling : null
    slideExit(header instanceof HTMLElement && header.matches('.group') ? [header, item] : [item])
    finish()
  }

  function saveUi(next: Partial<Ui>): void {
    ui = { ...ui, ...next }
    render()
    // Host calls are rate-limited: a refused save is shown, never left as an uncaught rejection.
    settings.save(next).catch((error: unknown) => showFailure(error, 'That setting could not be saved.'))
  }

  const settings = viewSettings(orca.storage, UI_KEY, parseUi)

  /**
   * Theme, grouping and Follow workspace picked or left in the other view apply here at once; filter and scope stay
   * as this one was left, except that a change of Follow workspace brings its fixed scope along.
   */
  async function followSettings(): Promise<void> {
    const stored = await settings.read()
    if (!stored) return
    const { appearance, subs, agents, agent, agentPicked } = stored
    const { follow } = stored
    const moved = follow !== ui.follow
    if (appearance === ui.appearance && subs === ui.subs && (stored.group ?? 'status') === (ui.group ?? 'status') && !moved && String(agents) === String(ui.agents) && agent === ui.agent && agentPicked === ui.agentPicked) return
    ui = { ...ui, appearance, subs, group: stored.group, agents, agent, agentPicked, ...(moved ? { follow, scope: stored.scope } : {}) }
    if (moved) {
      followSay = null
      loadFollow()
    }
    render()
  }

  const KEPT = 'The to-do was not deleted: it changed after you chose this.'
  /** Tells the queue and Run steps which to-dos a held delete or tick names. Only a failure shows: a success clears no message. */
  const tellRunner = (type: 'runs.deleting' | 'runs.kept' | 'runs.ticking' | 'runs.unticked', ids: string[]): void => {
    const what = type === 'runs.deleting' || type === 'runs.kept' ? 'delete' : 'tick'
    void orca.plugin.request(type, { ids }).catch((error: unknown) => showFailure(error, `Run steps could not be told of the ${what}.`))
  }
  async function makeFromAgent(terminalId: string, byKey: boolean): Promise<void> {
    if (making.has(terminalId)) return
    making.add(terminalId)
    // Its place among the section's rows, read before a redraw takes it away.
    const at = [...(sectionsBox?.querySelectorAll<HTMLElement>('.sec[data-key="loose"] .ag-row') ?? [])].findIndex((row) => row.dataset.key === terminalId)
    try {
      const { todo, created } = (await orca.plugin.request('agents.toTodo', { terminalId })) as { todo: Todo; created: boolean }
      await loadTodos()
      // Its button is gone: the keyboard must not fall to the page.
      if (byKey && sectionsBox) (focusAfterMake(sectionsBox, todo.id, at) ?? addInput).focus()
      announce(madeNote(todo, created))
    } catch (error) {
      showFailure(error, 'Could not make the to-do.')
      // The agent may be gone: its row must not stay.
      liveDirty = true
      drawSections()
    } finally {
      making.delete(terminalId)
    }
  }

  /** A deleted to-do leaves the view at once; the worker is told only when its Undo window ends. */
  const deletion = pendingDelete(
    (id, stamps) => {
      let skipped = 0
      const removed = orca.plugin.request('todos.bulk', { ids: [id], delete: true, ...stamps }).then((answer) => {
        skipped = (answer as { skipped?: unknown[] } | null)?.skipped?.length ?? 0
      })
      run(removed, () => {
        if (!skipped) return
        showError(KEPT)
        // It is still drawn as deleted.
        staleWhilePending = true
      })
      return removed
    },
    () => {
      if (undoBar.contains(document.activeElement)) addInput.focus()
      hideUndo()
      // Not left behind for a screen reader to find once there is no Undo.
      announcer.unsay('Undo is available.')
    },
    undefined,
    // No agent starts on a to-do whose delete or tick is held.
    {
      held: (ids, tick) => tellRunner(tick ? 'runs.ticking' : 'runs.deleting', ids),
      freed: (ids, tick) => tellRunner(tick ? 'runs.unticked' : 'runs.kept', ids)
    }
  )
  settle = () => deletion.settle()
  /** The view the last delete was made in, and the one it left, so Undo can go back. */
  let deletedFrom: { before: History; after: History } | null = null
  const undoText = undoBar.querySelector<HTMLElement>('.notes-undo-text')
  /** What Undo says once it has undone the held action. */
  let undone = 'Delete undone.'
  // Time to reach Undo: the window waits while focus or the pointer is on the bar.
  let undoFocused = false
  let undoHovered = false

  /** The to-do toast sinks and fades as it goes, as the notes one does. It is fixed, which `exitGhost` cannot place. */
  function hideUndo(): void {
    undoFocused = false
    undoHovered = false
    if (undoBar.hidden) return
    if (!calm()) {
      const t = tokens()
      const copy = ghost(undoBar)
      const out = copy.animate(
        [
          { opacity: 1, transform: 'none' },
          { opacity: 0, transform: 'translateY(8px) scale(0.98)' }
        ],
        { duration: t.d2, easing: t.in, fill: 'forwards' }
      )
      out.finished.then(() => copy.remove(), () => copy.remove())
    }
    undoBar.hidden = true
  }

  /** Opens the native confirmation `<dialog>` for destructive deletes; safe Cancel receives `autofocus`. */
  function confirmDeleteModal(title: string, body: string, confirmLabel: string, onConfirm: () => void): void {
    if (!confirmDialog || typeof confirmDialog.showModal !== 'function') return onConfirm()
    if (confirmDialog.open) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const openerMenu = opener?.closest<HTMLElement>('.menu[data-menu]')?.dataset.menu ?? null
    confirmDialog.innerHTML = `<div class="modal-head"><h1 id="confirm-title">${esc(title)}</h1></div><p id="confirm-body" class="modal-body">${esc(body)}</p><form method="dialog" class="modal-foot"><button class="text-btn" value="cancel" autofocus>Cancel</button><button class="text-btn danger" value="delete">${esc(confirmLabel)}</button></form>`
    confirmDialog.returnValue = ''
    confirmDialog.addEventListener(
      'close',
      () => {
        const picked = confirmDialog.returnValue
        confirmDialog.returnValue = ''
        if (picked === 'delete') onConfirm()
        else if (opener?.isConnected) opener.focus()
        else if (openerMenu) focusTrigger(openerMenu)
      },
      { once: true }
    )
    confirmDialog.showModal()
  }

  /** Explains irreversible or high-impact delete consequences before holding a delete; null for a simple single to-do. */
  function riskyDeleteCopy(list: readonly Todo[]): { title: string; body: string; label: string } | null {
    const gone = stale()
    const activeAgents = list.reduce(
      (n, t) => n + t.sessions.filter((s) => !s.stopped && agentRunning(s) && !(s.terminalId && gone.has(s.terminalId))).length,
      0
    )
    const subCount = list.reduce((n, t) => n + childrenOf(todos, t.id).length, 0)
    const fileCount = list.filter((t) => {
      const p = t.project ? projects.find((r) => r.name.toLowerCase() === t.project?.toLowerCase()) : undefined
      return Boolean(p && isConnected(p))
    }).length
    if (list.length <= 1 && activeAgents === 0 && subCount === 0 && fileCount === 0) return null
    const reasons: string[] = []
    if (activeAgents > 0) reasons.push(`${activeAgents} running ${activeAgents === 1 ? 'agent is' : 'agents are'} linked`)
    if (subCount > 0) reasons.push(`${subCount} ${subCount === 1 ? 'sub-issue' : 'sub-issues'} will become top-level`)
    if (fileCount > 0) reasons.push(`${fileCount === 1 ? 'its .md file' : `${fileCount} .md files`} in the connected repo will be removed`)
    const title = list.length === 1 ? `Delete “${list[0].title}”?` : `Delete ${list.length} to-dos?`
    const detail = reasons.length ? `${reasons.join('; ')}. ` : ''
    return { title, body: `${detail}You can still undo for 8 seconds after confirming.`, label: list.length === 1 ? 'Delete to-do' : `Delete ${list.length}` }
  }

  function openKeysDialog(fromMenu: string | null = null): void {
    if (!keysDialog || typeof keysDialog.showModal !== 'function') return openPage('guide', 'keys')
    if (keysDialog.open) return keysDialog.close()
    const active = document.activeElement
    const opener = active instanceof HTMLElement && active !== document.body && active !== document.documentElement ? active : null
    const openerMenu = fromMenu ?? opener?.closest<HTMLElement>('.menu[data-menu]')?.dataset.menu ?? null
    keysDialog.innerHTML = shortcutsDialogHtml(isMac)
    keysDialog.returnValue = ''
    keysDialog.addEventListener(
      'close',
      () => {
        const picked = keysDialog.returnValue
        keysDialog.returnValue = ''
        if (picked === 'guide') return
        if (opener?.isConnected) opener.focus()
        else if (openerMenu) focusTrigger(openerMenu)
      },
      { once: true }
    )
    keysDialog.showModal()
  }

  function commitDeleteTodo(todo: Todo, byKey: boolean): void {
    release(todo.id)
    const before = history
    todos = deletion.hold(todos, todo.id, () => showError(KEPT))
    render()
    deletedFrom = { before, after: history }
    undone = 'Delete undone.'
    if (undoText) undoText.textContent = `Deleted ${todo.ref || todo.title}`
    undoBar.hidden = false
    if (byKey) undoButton?.focus()
    announce(`Deleted ${todo.title}. Undo is available.`)
  }

  function deleteTodo(todo: Todo, byKey: boolean): void {
    const risk = riskyDeleteCopy([todo])
    if (risk) {
      const seenAt = todo.updatedAt
      return confirmDeleteModal(risk.title, risk.body, risk.label, () => {
        const current = findTodo(todo.id)
        if (!current) return
        if (current.updatedAt !== seenAt) {
          showError(KEPT)
          return
        }
        commitDeleteTodo(current, byKey)
      })
    }
    commitDeleteTodo(todo, byKey)
  }

  /** Marks one to-do done on screen and tells the worker when the Undo window ends; `place`: where a move put it. */
  function tickDone(id: string, place: { beforeId: string | null } | null = null, said?: string): void {
    const todo = findTodo(id)
    if (!todo) return
    const send = (): Promise<unknown> | void => {
      let sent: Promise<unknown> | undefined
      // The first try ends the hold in the worker; a Retry must not, or it would end another panel's.
      let end: { ticked?: true } = { ticked: true }
      retriable(() => {
        const flag = end
        end = {}
        return (sent = place
          ? own(orca.plugin.request('todos.move', { id, status: 'done', beforeId: place.beforeId, ...flag }))
          : own(orca.plugin.request('todos.update', { id, status: 'done', ...flag })))
      })
      return sent
    }
    todos = deletion.holdTick(todos, id, place, send, () => showError(`${todo.title} was not marked done: its status changed after you ticked it.`))
    if (place) uncap(id)
    render()
    deletedFrom = null
    undone = `Undone. ${todo.title} is ${STATUS_NAME[todo.status]} again.`
    if (undoText) undoText.textContent = `Marked ${todo.ref || todo.title} done`
    undoBar.hidden = false
    // Focus is not taken: ticking down a list by keyboard goes on. Ctrl/Cmd+Z reaches the Undo.
    announce(said ? `${said} Undo is available.` : `Marked ${todo.title} done. Undo is available.`)
  }

  /** Takes back a held tick of `id` without a word: what the person does to it next says what it is to be. */
  function dropTick(id: string): void {
    if (!deletion.ticked(id)) return
    deletion.undo()
    release(id)
    hideUndo()
    announcer.unsay('Undo is available.')
  }

  /** `onBox`: asked by unticking, so focus stays on the to-do's status button if it was there. */
  async function undoDelete(byKey: boolean, onBox = false): Promise<void> {
    const held = deletion.id()
    const tick = held !== null && deletion.ticked(held)
    const id = deletion.undo()
    if (id === null) return
    hideUndo()
    const refocus = byKey || (onBox && !!itemOf(id)?.contains(document.activeElement))
    if (tick) release(id)
    const retryReload = (): void => {
      void loadTodos().then(
        () => showError(null),
        (err: unknown) => showFailure(err, 'Could not restore the view.', retryReload)
      )
    }
    try {
      await loadTodos()
    } catch (error: unknown) {
      showFailure(error, 'Could not restore the view.', retryReload)
      return
    }
    if (tick) {
      if (uncap(id)) render()
      // With a to-do open the row is under it: its own status, or that of the sub-issue, takes the focus.
      const inDetails = detailsView.hidden ? null : detailsView.querySelector<HTMLElement>(selectedId === id ? '#d-status [aria-checked="true"]' : `.sub-row .status-icon[data-id="${CSS.escape(id)}"]`)
      if (refocus) focusOr(inDetails ?? itemOf(id)?.querySelector<HTMLElement>('.status-icon'))
      announce(undone)
      return
    }
    // Back to where it was deleted from, unless the view has changed since.
    if (deletedFrom && history === deletedFrom.after && deletedFrom.before !== history) navigate(deletedFrom.before, 'forward')
    if (uncap(id)) render()
    // A closed details view keeps its old markup: its button cannot take the focus.
    const again = detailsView.hidden ? null : detailsView.querySelector<HTMLElement>('[data-action="delete"]')
    if (byKey) focusOr(again ?? itemOf(id)?.querySelector<HTMLElement>('.title') ?? itemOf(id))
    announce(undone)
  }

  /**
   * Focuses `el`; when that leaves focus on nothing shown (the to-do has no row in this tab or filter, or its row is under the details),
   * the open view, else the first to-do, the search box or the add box.
   */
  function focusOr(el: HTMLElement | null | undefined): void {
    el?.focus()
    const now = document.activeElement
    if (now instanceof HTMLElement && now !== document.body && now.getClientRects().length > 0) return
    ;[...VIEW_FALLBACKS, ...FOCUS_FALLBACKS].flatMap(shownAll)[0]?.focus({ preventScroll: true })
  }

  /** Does one thing to every selected to-do still shown, as one held action that one Undo drops, then leaves selection. */
  function actOnPicked(change: BulkChange, byKey: boolean): void {
    // What was typed or changed since the last draw leaves the selection before it is used.
    render()
    const chosen = picked
    if (!chosen) return
    const ids = shownPicks().filter((id) => {
      const todo = findTodo(id)
      return chosen.has(id) && todo !== undefined && bulkChanges(todo, change)
    })
    if (ids.length === 0) {
      pickNote = chosen.size ? 'Nothing to change.' : ''
      render()
      announce('Nothing to change.')
      return
    }
    if ('delete' in change) {
      const targets = ids.map((id) => findTodo(id)).filter((t): t is Todo => Boolean(t))
      const risk = riskyDeleteCopy(targets)
      if (risk) {
        const snapshot = new Map(targets.map((t) => [t.id, t.updatedAt]))
        return confirmDeleteModal(risk.title, risk.body, risk.label, () => {
          const { kept, missing, changed } = filterDeleteTargets(snapshot, todos)
          if (kept.length) {
            holdMany(kept, change, byKey, missing, changed)
          } else {
            if (picked) endPicks()
            render()
            if (missing || changed) showError(leftText(change, missing, changed, 0))
          }
        })
      }
    }
    holdMany(ids, change, byKey)
  }

  /** Holds `change` to `ids` as one action that one Undo drops: a bulk change, or Delete all. */
  function holdMany(ids: string[], change: BulkChange, byKey: boolean, preMissing = 0, preChanged = 0): void {
    /** How many the panel saw change elsewhere and left out of the request. */
    let left = 0
    // Another status answers a held tick: dropped, not sent first, or a repeating to-do would make its next one.
    const ticked = 'patch' in change && change.patch.status && change.patch.status !== 'done' ? ids.filter((id) => deletion.ticked(id)) : []
    ticked.forEach(dropTick)
    todos = deletion.holdBulk(
      todos,
      ids,
      change,
      (held, stamps) => {
        let answered: { changed?: number; missing?: unknown[]; skipped?: unknown[] } | null = null
        // A bulk Done ends its hold with this save, as a tick does (see `overTick` in worker.ts).
        const request = { ids: [...held], ...('delete' in change ? { delete: true } : change.patch), ...stamps }
        const done = !('delete' in change) && change.patch.status === 'done'
        const sent = orca.plugin.request('todos.bulk', done ? { ...request, ticked: true } : request).then((answer) => {
          answered = answer as typeof answered
        })
        run(sent, () => {
          const missing = preMissing + (answered?.missing?.length ?? 0)
          const skipped = preChanged + left + (answered?.skipped?.length ?? 0)
          if (missing || skipped) showError(leftText(change, missing, skipped, answered?.changed ?? 0))
          // Those the worker skipped are still drawn with the held value.
          if (answered?.skipped?.length) staleWhilePending = true
        })
        return sent
      },
      (count, remaining) => {
        left = count
        showError(leftText(change, preMissing, preChanged + count, 0))
        if (remaining && undoText) undoText.textContent = bulkText(change, remaining)
      }
    )
    if (picked) endPicks()
    render()
    if (preMissing || preChanged) showError(leftText(change, preMissing, preChanged, ids.length))
    // The next occurrence a dropped tick drew goes with it.
    if (ticked.length) reloadTodos()
    deletedFrom = null
    undone = 'Undone.'
    const said = bulkText(change, ids.length)
    if (undoText) undoText.textContent = said
    undoBar.hidden = false
    if (byKey) undoButton?.focus()
    announce(`${said}. Undo is available.`)
  }

  function pickBulk(name: string, value: string, byKey: boolean): void {
    if (name === 'pick:due' && value === 'date') {
      if (pickDateRow) pickDateRow.hidden = false
      render()
      pickDate?.focus()
      return
    }
    const patch = bulkPatchOf(name, value, Date.now())
    if (patch) actOnPicked({ patch }, byKey)
    else render()
    // Nothing changed: still selecting, and focus stays on the menu's button.
    if (picked) focusTrigger(name)
  }

  function setPickedDate(byKey: boolean): void {
    const patch = pickDate ? bulkPatchOf('pick:due', pickDate.value, Date.now()) : null
    if (!patch?.due) return pickDate?.focus()
    actOnPicked({ patch }, byKey)
  }

  pickDate?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      setPickedDate(true)
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      if (pickDateRow) pickDateRow.hidden = true
      focusTrigger('pick:due')
    }
  })

  undoButton?.addEventListener('click', (event) => void undoDelete(event.detail === 0))
  const syncUndoPause = (): void => (undoFocused || undoHovered ? deletion.pause() : deletion.resume())
  undoBar.addEventListener('focusin', () => {
    undoFocused = true
    syncUndoPause()
  })
  undoBar.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node && undoBar.contains(event.relatedTarget))) {
      undoFocused = false
      syncUndoPause()
    }
  })
  undoBar.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return
    undoHovered = true
    syncUndoPause()
  })
  undoBar.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return
    undoHovered = false
    syncUndoPause()
  })
  const resetUndoHover = (): void => {
    if (!undoHovered) return
    undoHovered = false
    syncUndoPause()
  }
  undoBar.addEventListener('pointercancel', resetUndoHover)
  window.addEventListener('blur', resetUndoHover)
  // The panel or tab is closing: the delete that was asked for is sent now.
  addEventListener('pagehide', () => deletion.commit())

  /** One read at a time, in order: a list in parts takes several, and an older one must not land last. */
  let loading: Promise<void> = Promise.resolve()
  /** Settles once the preferences are read (`start`): a draw before that would show the default layout and colours. */
  let prefsIn: Promise<unknown> = Promise.resolve()
  function loadTodos(): Promise<void> {
    loading = loading.then(readTodos, readTodos)
    return loading
  }

  /** The to-dos, the project records, their folder status and skipped edits, which change together. */
  async function readTodos(): Promise<void> {
    const readSeq = deletion.beginRead()
    const [stored, records, status, skipped, refs] = await Promise.all([
      readChunked(orca.storage, STORAGE_KEY),
      orca.storage.get(PROJECTS_KEY),
      orca.storage.get(FOLDER_STATUS_KEY),
      orca.storage.get(CONFLICTS_KEY),
      orca.storage.get(REFS_KEY)
    ])
    await prefsIn
    todos = deletion.hide(parseTodos(stored), readSeq)
    const before = projects
    projects = parseProjects(records)
    statuses = parseFolderStatuses(status)
    conflicts = parseConflicts(skipped)
    refState = parseRefState(refs)
    todoFile = null
    // A project renamed in the other view or by the CLI keeps the focus, and a removed one gives it up: an add would bring the old name back.
    const renamed = renamedScope(ui.scope, before, projects)
    if (renamed) saveUi({ scope: renamed })
    else if (removedScope(ui.scope, projectsRead ? before : null, projects, todos)) saveUi({ scope: 'all' })
    projectsRead = true
    render()
  }

  /** One reload at a time: a save's burst of storage changes queues just one more, and none rejects uncaught. */
  const reloadTodos = coalesceReload(loadTodos)

  async function loadQueue(): Promise<void> {
    const [stored, at] = await Promise.all([orca.storage.get(QUEUE_KEY), orca.storage.get(QUEUE_RESUME_KEY)])
    queue = parseQueue(stored)
    resumeAt = typeof at === 'number' ? at : null
    render()
  }

  async function loadTemplates(): Promise<void> {
    templates = parseTemplates(await orca.storage.get(TEMPLATES_KEY))
    render()
  }

  function saveTemplates(next: Template[]): void {
    templates = next
    render()
    run(orca.storage.set(TEMPLATES_KEY, next), undefined, () => void loadTemplates().catch(() => undefined))
  }

  /** The prompt box follows the to-do until you type in it; your text goes with the next Start only. */
  function renderPrompt(todo: Todo): void {
    const box = element<HTMLTextAreaElement>('#d-prompt-text', detailsView)
    if (!box.dataset.edited) box.value = agentPrompt(todo)
    element('#d-prompt summary', detailsView).textContent = box.dataset.edited ? 'Prompt (edited: Start sends this)' : 'Prompt'
    const select = element<HTMLSelectElement>('#d-template', detailsView)
    const names = JSON.stringify(templates.map((t) => t.name))
    if (select.dataset.names !== names) {
      select.dataset.names = names
      select.replaceChildren(new Option(templates.length ? 'Use a template…' : 'No templates yet', ''), ...templates.map((t) => new Option(t.name, t.name)))
    }
  }

  async function loadTriage(): Promise<void> {
    triaged = parseTriage(await orca.storage.get(TRIAGE_KEY))
    render()
  }


  async function loadRuns(): Promise<void> {
    runs = parseRuns(await orca.storage.get(RUNS_KEY))
    render()
  }

  const openSteps = (id: string): number => childrenOf(todos, id).filter((t) => t.status !== 'done').length

  /**
   * Retry with another agent in `todo`'s details; absent unless its newest session is stopped (and the to-do is not Done). A warning
   * that no longer fits what the panel would do (another to-do, session, agent, a closed workspace, an agent active there) is
   * dropped here, so no warning is held that is not shown.
   */
  function retryPanelOf(todo: Todo): RetryPanel | undefined {
    const plan = retryOf(todo)
    if (confirmingRetry && (confirmingRetry.id !== todo.id || !askStands(plan, confirmingRetry))) confirmingRetry = null
    if (!plan || (!plan.agent && !plan.blocked)) return undefined
    return {
      agent: plan.agent ?? '',
      line: plan.line,
      key: plan.key,
      stoppedAgent: plan.stoppedAgent,
      busy: retryingIds.has(todo.id),
      gone: plan.workspaceOpen ? null : plan.session.workspace,
      canResume: plan.canResume,
      blocked: plan.blocked,
      confirming: !!confirmingRetry
    }
  }

  /** The selected to-do, when its Retry warning is up. */
  function retryWarned(): Todo | null {
    const todo = selected()
    return todo && retryPanelOf(todo)?.confirming ? todo : null
  }

  /** Puts the focus back on Retry (or on the warning's Cancel), else on the details, so a click that changes the panel does not drop it. */
  function focusRetry(button: 'session-retry' | 'retry-cancel'): void {
    const found = detailsView.querySelector<HTMLElement>(`[data-action="${button}"]`) ?? detailsView.querySelector<HTMLElement>('[data-action="session-retry"]')
    ;(found ?? detailsView).focus()
  }

  /** As `focusRetry`, for Stop: its Cancel, else the Stop that asked, else the details. */
  function focusStop(button: 'stop-ask' | 'stop-cancel', key: string | undefined): void {
    const found = [...detailsView.querySelectorAll<HTMLElement>(`[data-action="${button}"]`)].find((b) => button === 'stop-cancel' || b.dataset.key === key)
    ;(found ?? detailsView).focus()
  }

  /** A click in Retry with another agent: `retryStep` says what happens, this does it. */
  function retryClick(todo: Todo, action: RetryAction): void {
    const asked = confirmingRetry && confirmingRetry.id === todo.id ? confirmingRetry : null
    const step = retryStep({ plan: retryOf(todo), asked, action, busy: retryingIds.has(todo.id) })
    confirmingRetry = step.ask ? { id: todo.id, ...step.ask } : null
    if (step.launch) retryNow(todo, step.launch.key, step.launch.agent)
    else render()
    if (step.resume) openIt('the session', orca.plugin.request('sessions.open', { id: todo.id, key: step.resume }))
    focusRetry(step.ask ? 'retry-cancel' : 'session-retry')
  }

  /** Starts `agent` on `todo` in its stopped session's workspace (the worker checks the session `key` is still the newest). */
  function retryNow(todo: Todo, key: string, agent: string): void {
    if (retryingIds.has(todo.id)) return
    const load = agentLoads
    const name = todo.ref || todo.title
    retryingIds.add(todo.id)
    render()
    run(
      orca.plugin.request('todos.retry', { id: todo.id, key, agent }).finally(() => {
        retryingIds.delete(todo.id)
        render()
        // Retry is gone once the new agent is the newest session: the focus it had goes to the details, not to nothing.
        if (!detailsView.hidden && (!document.activeElement || document.activeElement === document.body)) focusRetry('session-retry')
      }),
      () => load === agentLoads && say(`${agentName(agent)} is retrying ${name}`, false),
      undefined,
      'Could not retry with that agent.'
    )
  }

  /** Run steps in `todo`'s details; absent for a to-do with no sub-issues. */
  function runPanelOf(todo: Todo): RunPanel | undefined {
    if (todo.parentId || isDone(todo) || !childrenOf(todos, todo.id).length) return undefined
    const c = confirmingRun
    const same = c?.id === todo.id && c.agent === ui.agent && c.workspaceId === startWorkspace() && c.limit === runLimit(openSteps(todo.id))
    const check = projects.find((p) => p.name.toLowerCase() === todo.project?.toLowerCase())?.check
    return { reports: reportsEnabled, busy: runningAsk === todo.id, stopping: stoppingRuns.has(todo.id), open: openSteps(todo.id), view: runs[todo.id] ?? null, check, confirming: same ? c : null }
  }

  async function loadColors(): Promise<void> {
    colors = parseTagColors(await orca.storage.get(TAG_COLORS_KEY))
    render()
  }

  function openSearch(open: boolean): void {
    // Closing: a copy of the row fades up and away while the list glides up under it (render's layout motion).
    if (!open && searching) exitGhost(searchRow, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(0.98)' }])
    searching = open
    if (!open) {
      query = ''
      searchInput.value = ''
      cancelAnimationFrame(searchFrame)
      searchFrame = 0
    }
    render()
    if (open) searchInput.focus()
  }

  /** The panel's search box is under a to-do and under a page: the list comes back first, so the box can be seen. */
  const searchCovered = (): boolean => mode === 'panel' && Boolean(selectedId || page())
  function showSearch(): void {
    if (searchCovered()) closeDetails()
    openSearch(true)
  }

  const viewKey = (entry: Entry): string => (entry.kind === 'details' ? `details:${entry.id}` : entry.kind)

  function markOf(el: Element | null): FocusMark | null {
    if (!(el instanceof HTMLElement) || el === document.body) return null
    const { action, id: dataId, value } = el.dataset
    const cls = focusClass(el.classList)
    return { tag: el.tagName.toLowerCase(), ...(el.id ? { id: el.id } : {}), ...(action !== undefined ? { action } : {}), ...(dataId !== undefined ? { dataId } : {}), ...(value !== undefined ? { value } : {}), ...(cls !== undefined ? { cls } : {}) }
  }

  /** Every control `selector` finds that is shown: not hidden, not inert, not a sliding copy. */
  function shownAll(selector: string): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.closest('[hidden], [inert], [aria-hidden="true"]') && el.getClientRects().length > 0)
  }

  /**
   * Runs `act` (a click's work, which redraws the region the control is in) and, when `target` had focus, gives it back to the redrawn
   * control: focus would fall to the page otherwise (WCAG 2.4.3). `fallback`: where it goes when none of its kind is left (a label's last remove button);
   * else the first to-do, the search box or the add box (a cycled priority takes the row out of a filtered list).
   */
  function keepFocus(target: HTMLElement, act: () => void, fallback?: string): void {
    const held = document.activeElement === target ? holdFocus(markOf(target), target, shownAll) : null
    act()
    if (!held) return
    const now = document.activeElement
    if (now && now !== document.body && now.isConnected) return
    const next = refocusOr(held, shownAll, fallback ? [fallback] : [])
    next?.focus({ preventScroll: true })
  }

  /** Focus across view changes: back to where it was, else into the view that opened (see viewFocus). */
  const moveFocus = viewFocus<HTMLElement>({
    active: () => {
      const el = document.activeElement
      return el instanceof HTMLElement && el !== document.body ? el : null
    },
    mark: markOf,
    // Not hidden, not inert, not a sliding copy.
    shown: (selector) => shownAll(selector)[0] ?? null,
    hidden: (el) => el.closest('[hidden]') !== null,
    opened: (section) => (section ? detailsView.querySelector<HTMLElement>(`#g-${CSS.escape(section)}-h`) : null) ?? detailsView.querySelector<HTMLElement>('.page-title') ?? detailsView
  })

  /** What scrolls a page or the details: the board's drawer itself, else the panel. */
  const scrollers = (): (Element | null)[] => (mode === 'board' ? [detailsView] : [document.scrollingElement, document.getElementById('top')])
  /** Where the list was scrolled when another view took its place. */
  let listScroll: number[] = []

  /** Shows the current view of `next`; `direction` animates the change. */
  function navigate(next: History, direction?: Direction): void {
    const from = viewKey(current(history))
    const to = viewKey(current(next))
    // Focus in the Notes pane stays there: only the to-dos pane's focus moves with its views.
    const inNotes = notes?.pane.contains(document.activeElement) === true
    if (to !== from && !inNotes) moveFocus(from, to, guideSection, () => showNext(next, from, to, direction), direction === 'back')
    else showNext(next, from, to, direction)
  }

  /** `navigate` without the focus: takes `next` as the history and draws its view, `from` and `to` its view keys before and after. */
  function showNext(next: History, from: string, to: string, direction?: Direction): void {
    // A title still being typed is saved now, while its to-do is the open one.
    // So is any other field of the view (Project, Code folder): its change would else be read for the to-do shown next.
    if (to !== from) {
      leavingView = true
      try {
        leaveField(document.activeElement as HTMLElement | null, detailsView)
      } finally {
        leavingView = false
      }
    }
    // Read while the list still shows.
    if (from === viewKey(LIST) && to !== from) {
      const opened = currentId(next)
      backRow = opened && itemOf(opened) ? opened : null
      listScroll = scrollers().map((el) => el?.scrollTop ?? 0)
    }
    history = next
    const id = currentId(next)
    if (to === viewKey(LIST) && to !== from && backRow) uncap(backRow)
    if (to !== from) {
      if (openFailed) showError(null)
      cancelSwipe()
      endDrag()
      if (editing) saveEditor()
      agentLoads++
      selectedId = id
      menu = null
      running = null
      runningError = null
      clearTimeout(noteTimer)
      sendNote = null
      copied = null
      paletteTag = null
      editing = null
      confirmingClear = false
      confirmingDeleteAll = false
      confirmingRetry = null
      repoMenu = false
      if (to !== 'connect') connectPage = null
      else if (!connectPage) connectPage = freshConnect(null)
      shownFile = null
      if (activityLog?.failed) activityLog = null
      activityFor = ''
      evidenceFor = ''
      evidenceState = null
      evidenceRun++
      if (to === 'report') {
        if (reportEffort === 'failed') reportEffort = undefined
        reportEffortFor = ''
      }
      confirmingStop = null
      badFolders.clear()
      badChecks.clear()
      problemsOpen = null
      renaming = null
      prefixing = null
      projectPalette = null
      confirmingProject = null
      adding = null
      if (to !== 'settings') {
        notifyTest = 'idle'
        notifyTestRun++
        clearDefaultFolderSaved()
        dataView = { ...dataView, exportError: undefined, error: undefined, exported: undefined, report: undefined }
      }
      if (id) loadWorkspaces()
      if (to === 'projects' || to === 'connect') loadRepos()
    }
    // The closing drawer and scrim are hidden by `render`; copies of them slide away.
    const closing = from !== 'list' && to === 'list'
    const ghosts = mode === 'board' && direction && closing ? [detailsView, scrim].flatMap((el) => (el ? [ghost(el)] : [])) : []
    // The Guide opened on a section goes to that section.
    const toSection = guideSection !== null
    render()
    // Every view starts at its top, wherever the one before was scrolled; the list where it was left.
    if (to !== from && !toSection) scrollers().forEach((el, i) => el?.scrollTo(0, to === viewKey(LIST) ? (listScroll[i] ?? 0) : 0))
    if (direction && to !== from) travel(direction, from === 'list', ghosts)
  }

  /** An inert copy of a shown element, just after it. */
  function ghost(el: HTMLElement): HTMLElement {
    const copy = el.cloneNode(true)
    if (!(copy instanceof HTMLElement)) return el
    copy.inert = true
    copy.removeAttribute('id')
    copy.setAttribute('aria-hidden', 'true')
    copy.style.animation = 'none'
    // Typed values are not part of a copy.
    const fields = el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
    copy.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea').forEach((field, i) => {
      field.value = fields[i]?.value ?? ''
    })
    el.after(copy)
    copy.scrollTop = el.scrollTop
    return copy
  }

  /** Panel, and the board's drawer between its views: the new view comes in from the side it lies on. Board: the drawer slides in, or its `ghosts` slide out. Reduced motion only fades. */
  function travel(direction: Direction, opened: boolean, ghosts: HTMLElement[]): void {
    const reduce = reducedMotion.matches
    const t = tokens()
    const shift = (px: number): string => (reduce ? 'none' : `translateX(${px}px)`)
    if (mode === 'panel' || (!opened && ghosts.length === 0)) {
      const view = detailsView.hidden ? listView : detailsView
      view?.animate([{ opacity: 0, transform: shift(direction === 'back' ? -16 : 16) }, { opacity: 1, transform: 'none' }], { duration: reduce ? 150 : t.d2, easing: t.out })
      return
    }
    // The drawer leaves faster than it came: exits are short, so the board is back under the pointer at once.
    const exit: KeyframeAnimationOptions = { duration: reduce ? 120 : t.d2, easing: t.in, fill: 'forwards' }
    for (const copy of ghosts) {
      const out = copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: copy.classList.contains('drawer') ? shift(40) : 'none' }], exit)
      out.finished.then(() => copy.remove(), () => copy.remove())
    }
    if (!opened) return
    const enter: KeyframeAnimationOptions = { duration: reduce ? 150 : t.d3, easing: t.out }
    detailsView.animate([{ opacity: 0, transform: shift(40) }, { opacity: 1, transform: 'none' }], enter)
    scrim?.animate([{ opacity: 0 }, { opacity: 1 }], { ...enter, duration: reduce ? 150 : t.d3 })
  }

  function openDetails(id: string): void {
    navigate(push(history, { kind: 'details', id }), 'forward')
  }

  /** A copy right after the original (worker `todos.duplicate`); `open`: its details open, in place of the original's. */
  function duplicate(id: string, open: boolean): void {
    if (duplicatingIds.has(id)) return
    duplicatingIds.add(id)
    const load = agentLoads
    if (open && editing) saveEditor()
    render()
    run(
      orca.plugin
        .request('todos.duplicate', { id })
        .then((answer) => {
          const copy = answer as Todo | null
          if (!copy?.id) return
          if (!findTodo(copy.id)) todos = [...todos, copy]
          announce(`Duplicated: ${copy.title}`)
          if (open && load === agentLoads && selectedId === id && page() === null) openDetails(copy.id)
          else render()
        })
        .finally(() => {
          duplicatingIds.delete(id)
          render()
        }),
      undefined,
      undefined,
      'Could not duplicate the to-do.'
    )
  }

  /** The to-do before or after in the list, in place of this one: Back still goes where it went before. */
  function stepTo(id: string, direction: Direction): void {
    if (editing) saveEditor()
    navigate(replace(history, { kind: 'details', id }), direction)
    // The button pressed is redrawn: focus goes to the same one on the new to-do, or the other when this end has none.
    const dir = direction === 'back' ? 'prev' : 'next'
    const again = detailsView.querySelector<HTMLButtonElement>(`.d-step-btn[data-value="${dir}"]:not([disabled])`) ?? detailsView.querySelector<HTMLButtonElement>('.d-step-btn:not([disabled])')
    again?.focus()
  }

  /** A back when the list is the view before. */
  function closeDetails(): void {
    navigate(previous(history)?.kind === 'list' ? back(history) : push(history, LIST), 'back')
  }

  /** Esc on a to-do: back to the Standup report it was opened from, else to the list. */
  function leaveDetails(): void {
    if (previous(history)?.kind === 'report' || previous(history)?.kind === 'calendar') go('back')
    else closeDetails()
  }

  /** `arg`: the project Connect opens for, or the Guide section to show. */
  function openPage(kind: Page, arg?: string): void {
    if (kind === 'connect') connectPage = freshConnect(arg ?? null)
    if (kind === 'guide') guideSection = arg ?? null
    if (kind === 'report') report = { ...report, offset: 0 }
    if (kind === 'calendar') calendar = { month: monthOf(Date.now()), day: localDay(Date.now()) }
    navigate(push(history, { kind }), 'forward')
  }

  /** A page opened from Settings goes back there, Connect from Projects too; any other page closes. */
  function leavePage(): void {
    const before = previous(history)?.kind
    if ((page() !== 'settings' && before === 'settings') || (page() === 'connect' && before === 'projects')) go('back')
    else closeDetails()
  }

  function go(direction: Direction): void {
    navigate(direction === 'back' ? back(history) : forward(history), direction)
  }

  function saveEditor(): void {
    clearTimeout(saveTimer)
    const field = editing
    const todo = selected()
    if (!field || !todo) return
    const area = element(`#d-${field}`, detailsView).querySelector('textarea')
    const typed = area ? typedEdit({ typed: area.value, base: editBase }) : null
    const key = `${todo.id}:${field}`
    if (area) holdRefused(refusedEdits, key, null)
    if (typed === null) return
    // Refused before it counts as saved: the text is kept for the next editor, not lost with this one.
    const refused = parsePatch({ [field]: typed })
    if (typeof refused === 'string') {
      holdRefused(refusedEdits, key, { typed, base: editBase })
      showError(`${refused}. Your text is kept: open the editor again to trim it.`)
      return
    }
    const base = editBase
    editBase = typed
    update(todo.id, { [field]: typed, [`${field}Base`]: base }, () => {
      // Worker rejected the edit: keep typed text so the reload does not wipe the open editor.
      if (editing === field && selectedId === todo.id) editBase = base
      holdRefused(refusedEdits, key, { typed, base })
    }, () => {
      // Retry succeeded: drop this attempt's refused draft so reopening later does not load stale text.
      const saved = refusedEdits.get(key)
      if (saved && saved.typed === typed && saved.base === base) holdRefused(refusedEdits, key, null)
    })
  }

  function closeEditor(): void {
    saveEditor()
    editing = null
    caretLine = null
    render()
  }

  /** A label's colour palette closed by a swatch or Esc: focus goes back to its label, not to the page. */
  function closePalette(): void {
    const tag = paletteTag
    paletteTag = null
    render()
    if (tag) detailsView.querySelector<HTMLElement>(`#d-labels [data-action="tag-palette"][data-tag="${CSS.escape(tag)}"]`)?.focus()
  }

  /** Esc or Cancel on a project's delete question, or Esc in its colours: focus goes back to that project's menu. */
  function closeProjectAsk(): void {
    const key = confirmingProject ?? projectPalette
    projectPalette = null
    confirmingProject = null
    render()
    const p = projects.find((r) => r.name.toLowerCase() === key)
    if (p) focusTrigger(projectMenu(p.name))
  }

  /** Esc or Cancel on the Clear done question: focus goes back to Clear done. */
  function cancelClear(): void {
    confirmingClear = false
    render()
    shownAll('[data-action="clear"]')[0]?.focus()
  }

  /** Closed by keyboard, focus goes to the field's pencil, not to the page. */
  function closeEditorByKey(): void {
    const field = editing
    closeEditor()
    // An emptied field has its prompt button in the pencil's place.
    detailsView.querySelector<HTMLElement>(`#d-${field} .md-edit, #d-${field} .md-empty`)?.focus()
  }

  function saveTitle(area: HTMLTextAreaElement): void {
    const todo = selected()
    if (!todo) return
    const key = `${todo.id}:title`
    // Nothing typed since the field matched storage: a rename made elsewhere stays.
    if (typedEdit({ typed: area.value, base: titleBase }) === null) return
    const title = area.value.replace(/\s+/g, ' ').trim()
    if (!title) {
      holdRefused(refusedEdits, key, null)
      area.value = todo.title
      titleBase = todo.title
    } else {
      const typed = area.value
      const base = titleBase
      titleBase = typed
      holdRefused(refusedEdits, key, null)
      if (title !== todo.title) {
        update(
          todo.id,
          { title },
          () => {
            if (selectedId === todo.id && document.activeElement === area) titleBase = base
            holdRefused(refusedEdits, key, { typed, base })
          },
          () => {
            const saved = refusedEdits.get(key)
            if (saved && saved.typed === typed && saved.base === base) holdRefused(refusedEdits, key, null)
          }
        )
      }
    }
  }

  /** Under the link field, where it is seen: the top bar is off screen this far down a to-do. */
  function sayLink(message: string | null): void {
    const error = element('#d-link-error', detailsView)
    error.textContent = message ?? ''
    error.hidden = message === null
    setFieldError(detailsView.querySelector<HTMLElement>('#d-link-add'), 'd-link-error', message !== null)
  }

  /** Non-links stay in the field and say so under it. */
  function addLinks(todo: Todo, field: HTMLInputElement): void {
    const raw = field.value
    const { urls, bad } = linksFrom(raw)
    sayLink(bad ? `Not a link: ${bad}. Paste a URL, or write owner/repo#123.` : null)
    if (bad) return
    field.value = ''
    const added = urls.filter((url) => !todo.links.includes(url))
    if (added.length) {
      update(todo.id, { links: [...todo.links, ...added] }, () => {
        if (field.isConnected && !field.value) field.value = raw
      })
    }
  }

  function saveProject(field: HTMLInputElement): void {
    const todo = selected()
    if (!todo) return
    const name = field.value.replace(/\s+/g, ' ').trim()
    if (name !== (todo.project ?? '')) update(todo.id, { project: name || null })
    field.value = selected()?.project ?? ''
  }

  /* A label, sub-issue or link is added on Enter or on leaving its field: typed text is not left behind. */
  function addLabels(field: HTMLInputElement): void {
    const todo = selected()
    if (!todo) return
    const raw = field.value
    const added = parseTagInput(raw).filter((t) => !todo.tags.includes(t))
    field.value = ''
    if (added.length) {
      update(todo.id, { tags: [...todo.tags, ...added] }, () => {
        if (field.isConnected && !field.value) field.value = raw
      })
    }
  }

  function addSubIssue(field: HTMLInputElement): void {
    const todo = selected()
    const text = field.value
    if (!todo || !text.trim()) return
    run(orca.plugin.request('todos.add', { text, parent: todo.id }), undefined, () => {
      if (field.isConnected && !field.value) field.value = text
    })
    field.value = ''
  }

  /** A bad path stays in the field, with why under it: the error bar at the top is scrolled out of view this far down. */
  function saveCodeFolder(field: HTMLInputElement): void {
    const todo = selected()
    if (!todo) return
    const raw = field.value
    const path = raw.trim()
    const cleaned = cleanCodeFolder(path)
    if (cleaned !== null && typeof cleaned === 'object') {
      badFolders.set(`todo:${todo.id}`, { typed: raw, why: cleaned.error.replace(/^codeFolder/, 'The code folder') })
      render()
      return
    }
    badFolders.delete(`todo:${todo.id}`)
    if (path !== (todo.codeFolder ?? '')) {
      update(
        todo.id,
        { codeFolder: path || null },
        () => {
          const why = failed ? reasonOf(failed.error, 'The code folder could not be saved.') : 'The code folder could not be saved.'
          badFolders.set(`todo:${todo.id}`, { typed: raw, why })
          render()
        },
        () => {
          if (badFolders.get(`todo:${todo.id}`)?.typed === raw) {
            badFolders.delete(`todo:${todo.id}`)
            render()
          }
        }
      )
    } else render()
    field.value = selected()?.codeFolder ?? ''
  }

  function saveProjectCheck(input: HTMLInputElement): void {
    const p = projects.find((r) => r.name === input.dataset.tag)
    const raw = input.value
    const check = raw.trim()
    if (!p || check === (p.check ?? '')) {
      if (p) badChecks.delete(p.name)
      return
    }
    badChecks.delete(p.name)
    const { check: _old, ...rest } = p
    projects = projects.map((r) => (r === p ? { ...rest, ...(check ? { check } : {}) } : r))
    render()
    run(
      orca.plugin.request('projects.update', { name: p.name, check }),
      undefined,
      () => {
        badChecks.set(p.name, raw)
        render()
      }
    )
  }

  /** Writes or clears the reason under a project's folder field by hand: the rows are not redrawn while the Check field beside it is typed in. */
  function sayProjectFolder(field: HTMLInputElement, why: string | null): void {
    const row = field.closest('.proj-code')
    const shown = row?.nextElementSibling?.classList.contains('proj-code-error') ? row.nextElementSibling : null
    const errId = `proj-path-error-${menuId((field.dataset.tag ?? '').toLowerCase())}`
    if (why === null) {
      shown?.remove()
      setFieldError(field, errId, false)
      return
    }
    const line = shown ?? Object.assign(document.createElement('p'), { className: 'error proj-code-error' })
    line.id = errId
    line.setAttribute('role', 'alert')
    line.textContent = why
    if (!shown) row?.after(line)
    setFieldError(field, errId, true)
  }

  /** A project's code folder from the Projects page; the worker says whether it finds it. */
  function saveProjectFolder(field: HTMLInputElement): void {
    const p = projects.find((r) => r.name === field.dataset.tag)
    if (!p) return
    const raw = field.value
    const cleaned = cleanCodeFolder(raw)
    if (cleaned !== null && typeof cleaned === 'object') {
      const why = cleaned.error.replace(/^codeFolder/, 'The code folder')
      badFolders.set(`project:${p.name}`, { typed: raw, why })
      sayProjectFolder(field, why)
      return
    }
    badFolders.delete(`project:${p.name}`)
    sayProjectFolder(field, null)
    if ((cleaned ?? '') === (p.codeFolder ?? '')) {
      field.value = p.codeFolder ?? ''
      return
    }
    const { codeFolder: _old, ...rest } = p
    projects = projects.map((r) => (r === p ? { ...rest, ...(cleaned ? { codeFolder: cleaned } : {}) } : r))
    const key = p.name.toLowerCase()
    delete codeFound[key]
    render()
    run(
      orca.plugin.request('projects.update', { name: p.name, codeFolder: cleaned }).then((info) => {
        const found = parseFound([info])
        if (Object.hasOwn(found, key)) codeFound = { ...codeFound, [key]: found[key] }
        render()
      }),
      undefined,
      () => {
        const why = failed ? reasonOf(failed.error, 'The code folder could not be saved.') : 'The code folder could not be saved.'
        badFolders.set(`project:${p.name}`, { typed: raw, why })
        render()
      }
    )
  }

  /**
   * An Agent actions item presses the button its action had, so each keeps its own checks and words. The two that pick from a
   * list open that list under the menu.
   */
  function pickAgentAction(value: string): void {
    if (value === 'send-session' || value === 'link-session') return toggleMenu(value)
    const todo = selected()
    if (!todo) return render()
    render()
    if (value === 'settings') return openPage(value)
    focusTrigger('agent-actions')
    const button = document.createElement('button')
    button.dataset.action = value
    button.dataset.id = todo.id
    detailsView.append(button)
    button.click()
    button.remove()
  }

  /** Repainting the header drops focus, so it goes back to the trigger. */
  function focusTrigger(name: string): void {
    const trigger = (of: string): HTMLElement | null => shownAll(`.menu[data-menu="${CSS.escape(of)}"] > .menu-button`)[0] ?? null
    // The send and link lists are drawn only while open: closed, the focus goes back to the menu that opened them.
    ;(trigger(name) ?? (name === 'send-session' || name === 'link-session' ? trigger('agent-actions') : null))?.focus()
  }

  function toggleMenu(name: string): void {
    if (menu?.name === name) {
      menu = null
    } else {
      repoMenu = false
      const { items, current } = menuOf(name)
      menu = { name, active: items.findIndex((i) => i.value === current) }
      if (name === 'link-session') loadRecent()
      if (name === 'send-session' || name === CONVERT_MENU || name === CONNECT_AGENT) loadRunning()
    }
    render()
    focusTrigger(name)
    revealMenu()
  }

  /**
   * After a draw: a right-click's menu goes to the pointer, turned back from an edge it would cross, and a card's menu that
   * had to open above its button grows from its bottom corner. A redraw drops these styles, so this runs after each one.
   */
  function placeMenu(): void {
    if (menuAt && menu?.name !== menuAt.name) menuAt = null
    if (!menu) return
    // Read phase: gather all geometry before any inline style writes.
    // A menu lined up with its button's right edge starts off the frame when the button is at the left: it opens to the right.
    const opened = shownAll('.menu-list:not(.is-closing)')[0] ?? null
    const flipOpened = Boolean(!menuAt && opened?.offsetParent && opened.offsetParent.getBoundingClientRect().left + opened.offsetLeft < 0)
    // The list view stays drawn, hidden, under the board, with a copy of the same row: the menu is in the drawn one.
    const host = [...document.querySelectorAll<HTMLElement>(`.row-actions[data-menu="${CSS.escape(menu.name)}"]`)].find((h) => h.querySelector(':scope > .menu-list:not(.is-closing)'))
    const list = host?.querySelector<HTMLElement>(':scope > .menu-list:not(.is-closing)') ?? null
    let boardOrigin: string | null = null
    let listMaxHeight: number | null = null
    let fixedBox: { left: number; top: number; maxHeight: number; origin: string } | null = null
    if (host && list) {
      if (!menuAt) {
        if (host.closest('.board')) boardOrigin = list.offsetTop < host.getBoundingClientRect().top ? 'bottom right' : ''
        // A list row's menu takes what the list has room for, so no action hides below a scroll of its own.
        const scroller = host.closest('.row') && host.closest('#list')
        if (scroller) listMaxHeight = Math.max(120, scroller.clientHeight - 12)
      } else {
        const { x, y } = menuAt
        const maxHeight = innerHeight - 8
        const width = list.offsetWidth
        const borderY = list.offsetHeight - list.clientHeight
        const height = Math.min(Math.max(list.offsetHeight, list.scrollHeight + borderY), maxHeight)
        const leftward = x + width > innerWidth - 4
        const upward = y + height > innerHeight - 4
        fixedBox = {
          left: Math.max(4, Math.min(leftward ? x - width : x, innerWidth - width - 4)),
          top: Math.max(4, Math.min(upward ? y - height : y, innerHeight - height - 4)),
          maxHeight,
          origin: `${upward ? 'bottom' : 'top'} ${leftward ? 'right' : 'left'}`
        }
      }
    }
    // Write phase: apply all style mutations without interleaved reads.
    if (flipOpened && opened) Object.assign(opened.style, { left: '0', right: 'auto', transformOrigin: 'top left' })
    if (!list) return
    if (fixedBox) {
      Object.assign(list.style, {
        position: 'fixed',
        positionTryFallbacks: 'none',
        margin: '0',
        right: 'auto',
        bottom: 'auto',
        maxHeight: `${fixedBox.maxHeight}px`,
        left: `${fixedBox.left}px`,
        top: `${fixedBox.top}px`,
        transformOrigin: fixedBox.origin
      })
      return
    }
    if (boardOrigin !== null) list.style.transformOrigin = boardOrigin
    if (listMaxHeight !== null) list.style.maxHeight = `${listMaxHeight}px`
  }

  /** Under a last row the menu starts below the fold; its rows may arrive later. */
  function revealMenu(): void {
    const list = menu ? shownAll('.menu-list:not(.is-closing)')[0] ?? null : null
    if (!list) return
    list.scrollIntoView({ block: 'nearest' })
    // The entrance starts raised and small, so that scroll can stop short of the end: again once it has landed.
    void Promise.allSettled(list.getAnimations().map((a) => a.finished)).then(() => {
      if (list.isConnected && !list.classList.contains('is-closing')) list.scrollIntoView({ block: 'nearest' })
    })
  }

  function pickMenu(name: string, value: string, byKey = false): void {
    menu = null
    if (name === 'views') return pickView(value)
    if (name.startsWith('pick:')) return pickBulk(name, value, byKey)
    if (name.startsWith('proj:')) return pickProject(name, value)
    if (name === CONVERT_MENU) return sendConvert(value)
    if (name === 'agent-actions') return pickAgentAction(value)
    if (name === HEAD_MENU && value === 'shortcuts') {
      render()
      return openKeysDialog(HEAD_MENU)
    }
    if (name === HEAD_MENU && (value === 'guide' || value === 'connect' || value === 'report' || value === 'calendar' || value === 'settings')) return openPage(value)
    if (name === HEAD_MENU && value === 'refresh') {
      refresh()
      render()
      return focusTrigger(name)
    }
    if (name === HEAD_MENU) {
      saveUi({ appearance: ui.appearance === 'light' ? 'auto' : 'light' })
      render()
      return focusTrigger(name)
    }
    if (name.startsWith('prio:')) return pickRowPriority(name.slice('prio:'.length), value)
    if (name.startsWith('row:')) return pickRowAction(name.slice('row:'.length), value, byKey)
    if (name === CONNECT_PROJECT || name === CONNECT_REPO || name === CONNECT_FOLDER || name === CONNECT_AGENT) return pickConnect(name, value)
    if (name === 'scope' && value === MANAGE_PROJECTS) return openPage('projects')
    if (name === 'parent') {
      const field = detailsView.querySelector<HTMLInputElement>('#d-parent-find')
      if (field) {
        field.value = ''
        field.blur()
      }
      const todo = selected()
      if (todo) setParent(todo.id, value)
      return render()
    }
    if (name === 'wait-by') {
      const field = detailsView.querySelector<HTMLInputElement>('#d-wait-find')
      if (field) {
        field.value = ''
        field.blur()
      }
      saveWait({ by: value })
      render()
      // The picked to-do's link takes the field's place; a refused pick leaves the field.
      detailsView.querySelector<HTMLElement>(selected()?.wait?.by === value ? '#d-wait-by .parent-link' : '#d-wait-for')?.focus()
      return
    }
    if (name === 'project') {
      const field = projectInput()
      if (field) {
        field.value = value
        saveProject(field)
        // Picked by keyboard, focus stays in the field: leaving it would drop focus to the page.
        if (!byKey) field.blur()
      }
    } else if (name === 'scope' && (value === FOLLOW_WORKSPACE ? !ui.follow : ui.follow || value !== ui.scope)) {
      confirmingClear = false
      confirmingDeleteAll = false
      // A new focus starts unfiltered.
      priority = 'any'
      due = 'any'
      followSay = null
      saveUi(pickScope(value))
      loadFollow()
      loadOffers()
    } else if (name === 'priority') {
      priority = parsePriority(value)
    } else if (name === 'sort' && value?.startsWith('group:')) {
      saveUi({ group: value === 'group:project' ? 'project' : 'status' })
    } else if (name === 'sort') {
      saveUi({ sort: parseUi({ sort: value }).sort })
    } else if (name === 'due-filter') {
      due = value === 'overdue' || value === 'today' || value === 'week' ? value : 'any'
    } else if (name === 'terms' && value) {
      // A search word: the search row shows it, and the same pick takes it out.
      query = toggleTerm(query, value)
      searchInput.value = query
      if (query) searching = true
    } else if (name === 'reviewer') {
      const todo = selected()
      if (todo && value) reviewPicks.set(todo.id, value)
    } else if (name === 'retry-agent') {
      const todo = selected()
      if (todo && value) retryPicks.set(todo.id, value)
    } else if (name === 'agent') {
      saveUi({ agent: parseUi({ agents: ui.agents, agent: value, agentPicked: true }).agent, agentPicked: true })
    } else if (name === 'workspace' && value !== startWorkspace()) {
      startIn = value
      recent = null
    } else if (name === 'link-session') {
      const todo = selected()
      if (todo) run(own(orca.plugin.request('todos.linkSession', { id: todo.id, sessionId: value })))
    } else if (name === 'send-session') {
      const todo = selected()
      if (todo) send(todo, value)
    }
    render()
    if (name !== 'project') focusTrigger(name)
  }

  /** The filters in effect, as a view keeps them. */
  const viewNow = (): ViewFilters => ({ filter: listFilter(), scope: ui.follow ? 'follow' : ui.scope, priority, due, sort: ui.sort, query })
  const viewInEffectNow = (): string => {
    const on = viewInEffect(views, viewNow(), appliedView, layoutNow() === 'board')
    return on ? `view:${on.id}` : ''
  }

  function showViewNote(note: ViewNote | null, focus = ''): void {
    viewNote = note
    render()
    if (focus) viewNoteBox.querySelector<HTMLElement>(focus)?.focus()
  }
  function closeViewNote(): void {
    showViewNote(null)
    focusTrigger('views')
  }

  function pickView(value: string): void {
    const mine = views.find((v) => v.id === appliedView)
    if (value.startsWith('view:')) {
      const view = [TODAY_VIEW, ...views].find((v) => v.id === value.slice('view:'.length))
      if (view) return applyView(view)
    }
    if (value === 'save') {
      if (views.length < VIEWS_MAX) return showViewNote({ kind: 'name', id: '', name: '' }, '#view-name')
      const full = `You have ${VIEWS_MAX} views, the most there can be. Delete one first.`
      showViewNote({ kind: 'text', text: full })
      announce(full)
    } else if (mine && value === 'rename') {
      return showViewNote({ kind: 'name', id: mine.id, name: mine.name }, '#view-name')
    } else if (mine && value === 'update') {
      run(orca.plugin.request('views.save', { id: mine.id, ...updatedFilters(mine, viewNow(), layoutNow() === 'board') }), () => announce(`Updated view ${mine.name}.`))
    } else if (mine && value === 'delete') {
      const request = sendViewRemove(() => orca.plugin.request('views.remove', { id: mine.id }))
      if (request) {
        run(
          request.then((answer) => {
            const { view, index } = answer as { view: SavedView; index: number }
            if (appliedView === mine.id) appliedView = ''
            showViewNote({ kind: 'deleted', view, index }, '[data-action="view-undo"]')
            announce(`Deleted view ${view.name}. Undo is below the filters.`)
          }),
          undefined,
          undefined,
          'Could not delete the view.'
        )
      }
    }
    render()
    focusTrigger('views')
  }

  function applyView(saved: SavedView): void {
    const gone = goneParts(saved, todos, projects)
    const view = withoutGone(saved, gone)
    const missing = gone.length ? `${saved.name}: ${gone.join(', ')} not found.${view === saved ? '' : ' Showing all projects.'}` : ''
    appliedView = saved.id
    viewNote = missing ? { kind: 'text', text: missing } : null
    confirmingClear = false
    confirmingDeleteAll = false
    priority = view.priority
    due = view.due
    if (view.query) {
      searching = true
      query = view.query
      searchInput.value = view.query
    } else if (searching) openSearch(false)
    saveUi({ ...pickScope(view.scope), filter: view.filter, sort: view.sort })
    const say = (): void => {
      const count = visibleTodos(scoped(), listFilter(), query, narrow()).length
      // Needs you leaves out an agent whose terminal is gone, as the list does.
      const shown = listFilter() === 'needs' ? visibleTodos(inTab(), 'needs', query, narrow()).length : count
      announce(`${missing ? `${missing} ` : ''}View ${saved.name}, ${shown} ${shown === 1 ? 'to-do' : 'to-dos'}.`)
    }
    // Following, but the open workspace is not listed yet: the count waits for its scope.
    followSay = ui.follow && (focusKey === undefined || followed?.key !== focusKey) ? say : null
    loadFollow()
    loadOffers()
    focusTrigger('views')
    if (!followSay) say()
  }

  function saveViewName(): void {
    const field = viewNoteBox.querySelector<HTMLInputElement>('#view-name')
    const asked = viewNote
    if (!field || asked?.kind !== 'name') return
    const name = field.value.trim()
    if (!name) return field.focus()
    const request = sendName(() => (asked.id ? orca.plugin.request('views.rename', { id: asked.id, name }) : orca.plugin.request('views.save', { name, ...viewNow() })))
    if (!request) return
    // A refused name keeps the box with what was typed; the error bar says why.
    run(
      request.then((answer) => {
        appliedView = (answer as SavedView).id
        closeViewNote()
        announce(`${asked.id ? 'Renamed the view to' : 'Saved view'} ${name}.`)
      })
    )
  }

  function undoViewDelete(): void {
    const asked = viewNote
    if (asked?.kind !== 'deleted') return
    // A second click before the answer is dropped: the worker would refuse it, after the success.
    const request = sendUndo(() => orca.plugin.request('views.restore', { view: asked.view, index: asked.index }))
    if (!request) return
    run(
      request.then(() => {
        appliedView = asked.view.id
        closeViewNote()
        announce(`Restored view ${asked.view.name}.`)
      })
    )
  }

  async function loadViews(): Promise<void> {
    views = parseViews(await orca.storage.get(VIEWS_KEY))
    render()
  }

  viewNoteBox.addEventListener('keydown', (event) => {
    // The page's own keys (Esc closes what is open behind) stay out of the name box and its buttons.
    if (event.key === 'Enter' && !event.isComposing && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      saveViewName()
    }
    if (event.key === 'Escape' && !event.isComposing) closeViewNote()
    if (event.key === 'Escape') event.stopPropagation()
  })
  /** A pick in a row's or card's actions menu (view.ts rowActionItems); focus stays on its ⋯, else goes to the first to-do or the add box. */
  function pickRowAction(id: string, value: string, byKey: boolean): void {
    const todo = findTodo(id)
    if (!todo) return render()
    const [kind, arg = ''] = value.split(':')
    if (kind === 'status' && isStatus(arg) && arg !== todo.status) {
      update(id, { status: arg })
      // Done says so itself, with its Undo.
      if (arg !== 'done') announce(`Moved ${todo.title} to ${STATUS_NAME[arg]}.`)
    } else if (kind === 'prio') setRowPriority(id, arg)
    else if (kind === 'due') {
      const day = arg === 'none' ? null : dueInput(arg, Date.now())
      if ((day ?? undefined) !== todo.due) {
        update(id, { due: day })
        announce(day === null ? 'Due date removed.' : `Due ${arg === 'today' || arg === 'tomorrow' ? arg : dayName(day)}.`)
      }
    } else if (kind === 'snooze') snoozeRow(todo, arg)
    else if (kind === 'start') void startFromRow(id)
    else if (kind === 'move' && (arg === 'up' || arg === 'down')) moveRowStep(id, arg === 'up' ? -1 : 1)
    else if (kind === 'duplicate') duplicate(id, false)
    else if (kind === 'markdown') void copyText(todoMarkdown(todo, todos)).then((ok) => announce(ok ? 'Copied as Markdown.' : 'Could not copy the to-do.'))
    else if (kind === 'delete') {
      render()
      focusTrigger(rowActionsMenu(id))
      return deleteTodo(todo, byKey)
    }
    render()
    focusTrigger(rowActionsMenu(id))
    if (!document.activeElement || document.activeElement === document.body) (document.querySelector<HTMLElement>(board.hidden ? '#list .title' : '#board .card .card-open, #board .card') ?? addInput).focus()
  }

  /**
   * Snooze (or unsnooze) from a row's menu: the wait the details' "Waiting on" would send for that time, nothing else changed. A wait for a person
   * or another to-do is left as it is.
   */
  function snoozeRow(todo: Todo, mode: string): void {
    if (todo.wait?.for !== undefined || todo.wait?.by !== undefined) return
    const now = Date.now()
    const times = snoozeTimes(now)
    const at = mode === 'hour' ? times.hour : mode === 'tomorrow' ? times.tomorrow : mode === 'monday' ? times.monday : null
    if (mode !== 'none' && at === null) return
    const wait = at === null ? null : { until: new Date(at).toISOString() }
    const next = updateTodo(todos, todo.id, { wait }, now, { answer: true })
    if (next) todos = next.todos
    retriable(() => own(orca.plugin.request('todos.update', { id: todo.id, wait, waitBase: todo.wait ?? {} })))
    announce(
      wait === null
        ? 'Unsnoozed.'
        : `Snoozed until ${waitWhen(wait.until, now)}.${needsYou(todo) ? ' Its agent needs you, so it stays in the list.' : ''}`
    )
  }

  /**
   * Start from a row, without opening it: the agent picked in Start menus, in the to-do's own workspace (its code folder's), else the
   * focused one; in a new worktree when its project starts there. What the details' Start would do, without its prompt edits.
   */
  async function startFromRow(id: string): Promise<void> {
    const todo = findTodo(id)
    if (!todo || startingIds.has(id)) return
    startingIds.add(id)
    render()
    try {
      const [list, folder] = await Promise.all([
        orca.plugin.request('workspaces.list').then(parseWorkspaces),
        orca.plugin.request('todos.folder', { id }).then(parseFolder, () => null)
      ])
      const ids = list.workspaces.map((w) => w.id)
      const fresh = startsWorktree(folder?.worktree)
      const workspaceId = [folder?.workspaceId ?? null, list.focused].find((w): w is string => w !== null && ids.includes(w)) ?? ids[0] ?? null
      if (!fresh && !workspaceId) {
        showError(`No workspace is open in Orca. Open one to start an agent${canWorktree(folder?.worktree) ? ', or open the to-do and tick New worktree' : ''}.`)
        return
      }
      const name = todo.ref || todo.title
      await new Promise<void>((resolve) => {
        run(
          orca.plugin.request('todos.start', fresh ? { id, agent: ui.agent, newWorktree: true } : { id, workspaceId, agent: ui.agent }),
          () => {
            announce(`Started ${agentName(ui.agent)} on ${name}.`)
            resolve()
          },
          resolve,
          'Could not start the agent.'
        )
      })
    } catch (error: unknown) {
      showFailure(error, 'Could not start the agent.')
    } finally {
      startingIds.delete(id)
      render()
    }
  }

  /** A priority picked in a row's menu, said aloud when it changed: the button focus goes back to names the to-do, not its priority. */
  function setRowPriority(id: string, value: string): void {
    const level = value === 'high' || value === 'med' || value === 'low' ? value : null
    if (findTodo(id)?.priority === level) return
    update(id, { priority: level })
    announce(level ? `Priority ${PRIORITY_NAME[level]}.` : 'Priority removed.')
  }

  function pickRowPriority(id: string, value: string): void {
    setRowPriority(id, value)
    render()
    const name = rowPriorityMenu(id)
    focusTrigger(name)
    const active = document.activeElement
    if (!(active instanceof Element && inMenu(active, name))) {
      const fallback = board.hidden
        ? document.querySelector<HTMLElement>(`#list .row[data-drag-id="${CSS.escape(id)}"] .title`) ?? document.querySelector<HTMLElement>('#list .title')
        : document.querySelector<HTMLElement>(`#board .card[data-drag-id="${CSS.escape(id)}"] .card-open`) ?? document.querySelector<HTMLElement>('#board .card .card-open')
      ;(fallback ?? addInput).focus()
    }
  }

  /** Arrows move the highlight, Enter picks, Escape closes; true when the key was used. */
  function menuKey(event: KeyboardEvent): boolean {
    const m = menu
    if (!m || event.isComposing) return false
    const { items } = menuOf(m.name)
    const last = items.length - 1
    // Home and End stay with the text in the project field.
    const inField = fieldMenu(m.name)
    let active = m.active
    if (event.key === 'ArrowDown') active = active >= last ? 0 : active + 1
    else if (event.key === 'ArrowUp') active = active <= 0 ? last : active - 1
    else if (event.key === 'Home' && !inField) active = 0
    else if (event.key === 'End' && !inField) active = last
    // Space as Enter, as on any button; a text field keeps it for typing, and footer links keep their own activation.
    else if ((event.key === 'Enter' || (event.key === ' ' && !inField)) && items[active]) {
      if (event.target instanceof Element && event.target.closest('.menu-foot, a[href]')) return false
      event.preventDefault()
      pickMenu(m.name, items[active].value, true)
      return true
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      menu = null
      render()
      if (!inField) focusTrigger(m.name)
      return true
    } else return false
    event.preventDefault()
    menu = { name: m.name, active }
    render()
    const list = shownAll('.menu-list:not(.is-closing)')[0] ?? null
    const item = list?.querySelector<HTMLElement>('.menu-item.is-active')
    if (item?.getAttribute('role')?.startsWith('menuitem')) item.focus({ preventScroll: true })
    item?.scrollIntoView({ block: 'nearest' })
    return true
  }

  // Pressing an item must not take focus from the field or the trigger.
  document.addEventListener('mousedown', (event) => {
    if (event.target instanceof Element && event.target.closest('.menu-list')) event.preventDefault()
    // Shift+click picks a range of rows or cards; it must not mark their text.
    if (event.shiftKey && event.target instanceof Element && event.target.closest('#list [data-drag-id], #board [data-drag-id]')) event.preventDefault()
  })
  // Focus leaving a header menu closes it.
  document.addEventListener('focusin', (event) => {
    if (!menu || fieldMenu(menu.name)) return
    // Another menu's trigger is outside this one: left open, Enter there would pick this one's item.
    if (event.target instanceof Element && inMenu(event.target, menu.name)) return
    // A right-click's own focus can land on the row after its menu opened: the row keeps its menu. Focus moved by Tab (it shows its ring) closes it.
    if (menu.name.startsWith('row:') && event.target instanceof Element && !event.target.matches(':focus-visible') && event.target.closest<HTMLElement>('#list .row[data-drag-id], #board .card[data-drag-id]')?.dataset.dragId === menu.name.slice('row:'.length)) return
    menu = null
    render()
  })

  /** Opens a to-do's description or notes editor; `line` puts the caret on that markdown line, null at the end. */
  function openField(field: string | undefined, line: number | null): void {
    if (!isTextField(field) || editing === field) return
    if (editing) closeEditor()
    editing = field
    caretLine = line
    render()
  }

  /** How long a click on a checklist line's words waits for a second click before it ticks the box; about the system double-click time. */
  const WORD_TICK_MS = 250
  /** The checklist line whose words were clicked and whose tick waits out the double-click time (its box, and the timer). */
  let wordTick: { box: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null

  const sameLine = (a: HTMLElement, b: HTMLElement): boolean => a.dataset.field === b.dataset.field && a.dataset.index === b.dataset.index

  /** Ends the waiting word tick: ticks its box now (`tick`), or drops it because a double-click on its line edits the line instead. */
  function endWordTick(tick: boolean): void {
    if (!wordTick) return
    const { box, timer } = wordTick
    wordTick = null
    clearTimeout(timer)
    if (tick && box.isConnected) box.click()
  }

  /**
   * A click on the words of a checklist line: its tick waits for a second click on the same line. A tick still waiting for another
   * line is not a double-click's first half, so it ticks now; its redraw replaces this line's box too, so this one is found again.
   */
  function waitWordTick(clicked: HTMLElement): void {
    let box = clicked
    if (wordTick && !sameLine(wordTick.box, clicked)) {
      endWordTick(true)
      if (!box.isConnected) box = detailsView.querySelector<HTMLElement>(`[data-action="check-item"][data-field="${CSS.escape(clicked.dataset.field ?? '')}"][data-index="${CSS.escape(clicked.dataset.index ?? '')}"]`) ?? box
    } else endWordTick(false)
    wordTick = { box, timer: setTimeout(() => endWordTick(true), WORD_TICK_MS) }
  }

  // A double-click opens the editor on the line clicked; a single click on the text opens nothing.
  // A right-click on a row opens its actions menu; on text being selected, in a field or a link, the browser's own menu stays.
  document.addEventListener('contextmenu', (event) => {
    if (picked || isTyping(event.target) || window.getSelection()?.toString()) return
    if (event.target instanceof Element && event.target.closest('a[href], .menu-list')) return
    // The Menu key has no pointer: its menu opens at the ⋯.
    if (openRowActions(event.target, event.button === 2 ? { x: event.clientX, y: event.clientY } : undefined)) event.preventDefault()
  })

  /** Opens the actions menu of the row or card `from` is in, at `at` when given; false when it is in none. */
  function openRowActions(from: EventTarget | null, at?: { x: number; y: number }): boolean {
    const id = from instanceof Element ? from.closest<HTMLElement>('#list .row[data-drag-id], #board .card[data-drag-id]')?.dataset.dragId : undefined
    if (!id || !findTodo(id)) return false
    const name = rowActionsMenu(id)
    menuAt = at ? { name, ...at } : null
    if (menu?.name !== name) toggleMenu(name)
    else render()
    return true
  }

  document.addEventListener('dblclick', (event) => {
    const words = event.target instanceof Element ? lineBox(event.target) : null
    if (wordTick && words && sameLine(wordTick.box, words)) endWordTick(false)
    const md = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-dblclick="edit-field"]') : null
    if (!md || !selected() || !(event.target instanceof Element) || event.target.closest('a, button')) return
    // The double-click selected a word; the editor takes over from here.
    window.getSelection()?.removeAllRanges()
    const line = event.target.closest<HTMLElement>('[data-line]')?.dataset.line
    openField(md.dataset.field, line === undefined ? null : Number(line))
  })

  document.addEventListener('click', (event) => {
    // A second click on the line whose tick waits is a double-click: it edits, it does not tick. A click on another line leaves that tick be.
    const line = event.target instanceof Element ? lineBox(event.target) : null
    if (event.detail >= 2 && wordTick && line && sameLine(wordTick.box, line)) endWordTick(false)
    // A click outside an open header menu closes it.
    const inMenu = event.target instanceof Element && event.target.closest('.menu, .menu-list')
    if (menu && !fieldMenu(menu.name) && !inMenu) {
      menu = null
      render()
    }
    // Ctrl, Cmd or Shift+click on a row or card (not on its status, priority or links) starts selecting with it.
    if (!picked && (event.shiftKey || (isMac ? event.metaKey : event.ctrlKey)) && event.target instanceof Element) {
      const id = event.target.closest<HTMLElement>('#list [data-drag-id], #board [data-drag-id]')?.dataset.dragId
      const control = event.target.closest('[data-action], a, .menu')
      if (id && (!control || control.getAttribute('data-action') === 'open')) {
        event.preventDefault()
        startPicking(id)
        return
      }
    }
    let target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-action]') : null
    // The words of a checklist line in a to-do's description or notes tick it, as its box does; selecting them does not.
    if (!target && event.target instanceof Element && event.target.closest('.md-field') && !window.getSelection()?.toString()) {
      const box = lineBox(event.target)
      if (box) {
        // The words are also what a double-click edits (its first click lands here too): the tick waits out the double-click time, and the
        // second click (or the dblclick) on the same line cancels it. The box itself ticks at once.
        if (event.detail < 2) waitWordTick(box)
        return
      }
      // Single-click on non-link, non-checklist rendered markdown text opens the editor directly, matching Notes.
      const md = event.target.closest<HTMLElement>('[data-click-edit="edit-field"]')
      if (md && selected() && !event.target.closest('a, button, pre, code')) {
        const lineAt = event.target.closest<HTMLElement>('[data-line]')?.dataset.line
        openField(md.dataset.field, lineAt === undefined ? null : Number(lineAt))
        return
      }
    }
    // A row's project, labels and checklist count rise above the title button's stretch (for their tooltips), so a click on one has no action
    // of its own: it opens the row as the title button would. Selecting text by drag does not.
    if (!target && event.target instanceof Element && !window.getSelection()?.toString()) {
      const box = event.target.closest('.title-box')
      if (box && !event.target.closest('a, button')) {
        target = box.querySelector<HTMLElement>('button.title[data-action="open"]')
        target?.focus({ preventScroll: true }) // a span takes no focus, and a click on the title button would have: Back returns here
      }
    }
    if (!target) return
    const todo = findTodo(target.dataset.id)
    const current = selected()
    const value = target.dataset.value
    switch (target.dataset.action) {
      case 'toggle':
        if (todo) toggle(todo, target)
        break
      case 'wait-clear':
        dropWait(null)
        break
      case 'duplicate': {
        const id = target.dataset.id
        if (id) duplicate(id, !!current && current.id === id)
        break
      }
      case 'step-todo': {
        const id = target.dataset.id
        if (id) stepTo(id, value === 'prev' ? 'back' : 'forward')
        break
      }
      case 'due-pick': {
        clearDueError()
        const day = current && value ? dueInput(value, Date.now()) : null
        if (current && day && day !== current.due) update(current.id, { due: day })
        break
      }
      case 'due-clear':
        clearDueError()
        if (current) {
          update(current.id, { due: null })
          // The button hides itself: focus goes to the date.
          element('#d-due', detailsView).focus()
        }
        break
      case 'wait-unblock':
        dropWait({ by: '' })
        break
      case 'parent-detach':
        if (current) setParent(current.id, null)
        break
      case 'promote-item': {
        const field = target.dataset.field
        const index = Number(target.dataset.index)
        if (!current || !isTextField(field) || !Number.isInteger(index)) break
        const { text } = removeChecklistItem(current[field], index)
        const { id } = current
        const promoting = `${id}:${field}:${text}`
        if (!text.trim() || promotions.has(promoting)) break
        promotions.add(promoting)
        render()
        // The line goes only once the sub-issue is there: a refused one loses nothing.
        run(
          orca.plugin
            .request('todos.add', { text, parent: id, literal: true })
            .then(() => {
              const now = findTodo(id)
              // By its text: a line promoted just before it has moved it up.
              const markdown = now && removeItemWithText(now[field], index, text)
              if (typeof markdown === 'string') update(id, { [field]: markdown, [`${field}Base`]: now![field] })
            })
            .finally(() => {
              promotions.delete(promoting)
              render()
            })
        )
        break
      }
      case 'agents-fold':
        keepFocus(target, () => {
          departing('.agent-picks', () => {
            agentsOpen = !agentsOpen
            if (!agentsOpen) agentFilter = ''
            render()
          })
          if (agentsOpen) arrive(detailsView.querySelector('.agent-picks'))
        })
        break
      case 'toggle-agent': {
        const value = target.dataset.value
        const shown = ui.agents ?? AGENTS
        const left = shown.some((a) => a === value) ? shown.filter((a) => a !== value) : [...shown, value]
        if (!left.length) break
        const agents = shownAgents(left)
        // A picked agent that is unticked gives way; it is not picked any more.
        keepFocus(target, () => saveUi({ agents, agent: startAgent(ui.agentPicked ? ui.agent : null, agents), agentPicked: ui.agentPicked && agents.includes(ui.agent) }))
        break
      }
      case 'set-theme':
        keepFocus(target, () => saveUi({ appearance: value === 'light' ? 'light' : 'auto' }))
        break
      case 'set-subs':
        keepFocus(target, () => saveUi({ subs: value === 'parent' ? 'parent' : 'status' }))
        break
      case 'retry': {
        const again = retry
        showError(null)
        ;(detailsView.hidden ? addInput : detailsView).focus()
        again?.()
        break
      }
      case 'more-rows': {
        const key = value ?? ''
        const region = key.startsWith('col-') ? '#board' : '#list'
        const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`${region} [data-drag-id]`)]
        const before = new Set(rows().map((r) => r.dataset.dragId))
        const inGroup = new Set(groupsNow().find((g) => g.key === key)?.items.map((i) => i.t.id))
        limits.set(key, (limits.get(key) ?? PAGE_ROWS) + PAGE_ROWS)
        render()
        // On to the first row or card that appeared: the button moved down, or is gone.
        const first = rows().find((r) => inGroup.has(r.dataset.dragId ?? '') && !before.has(r.dataset.dragId))
        ;(first?.querySelector<HTMLElement>('.title, .card-open') ?? first)?.focus()
        break
      }
      case 'error-dismiss':
        showError(null)
        break
      case 'undo-dismiss': {
        // Hide the visual banner without cutting short the 8s Undo window (Ctrl/Cmd+Z still works until the timer finishes).
        undoHovered = false
        undoFocused = false
        deletion.resume()
        hideUndo()
        const targetEl = !detailsView.hidden
          ? detailsView.querySelector<HTMLElement>('#d-title, [data-action="close"]') ?? detailsView
          : document.querySelector<HTMLElement>(!board.hidden ? '#board .card .card-open' : '#list .row .title') ?? addInput
        targetEl.focus()
        break
      }
      case 'filters-toggle':
        filtersOpen = !filtersOpen
        render()
        break
      case 'shortcuts':
        openKeysDialog()
        break
      case 'keys-open-guide':
        keysDialog?.close('guide')
        openPage('guide')
        break
      case 'starter-sample': {
        if (!value) break
        addInput.value = value
        addInput.focus()
        addInput.setSelectionRange(value.length, value.length)
        announce(`Filled composer with ${value}. Press Enter to add.`)
        break
      }
      case 'show-added':
        showAdded()
        break
      case 'open':
        if (todo) openDetails(todo.id)
        break
      case 'close':
        closeDetails()
        break
      case 'set-status':
        if (current && isStatus(value)) keepFocus(target, () => update(current.id, { status: value }))
        break
      case 'set-priority':
        if (current) keepFocus(target, () => update(current.id, { priority: value === 'high' || value === 'med' || value === 'low' ? value : null }))
        break
      case 'clear-search':
        openSearch(false)
        break
      case 'activity-retry': {
        if (!current) break
        activityLog = null
        activityFor = ''
        render()
        break
      }
      case 'report-effort-retry': {
        if (page() !== 'report') break
        reportEffort = undefined
        reportEffortFor = ''
        render()
        break
      }
      case 'send-retry':
        loadRunning()
        render()
        break
      case 'set-repeat':
        clearRepeatError(true)
        if (current) keepFocus(target, () => update(current.id, { repeat: value && value !== 'none' ? value : null }))
        break
      case 'edit-field':
        // The pencil, or the empty field's prompt: the caret goes to the end.
        if (current) openField(target.dataset.field, null)
        break
      case 'check-item': {
        const field = target.dataset.field
        const index = Number(target.dataset.index)
        if (current && isTextField(field) && Number.isInteger(index)) {
          keepFocus(target, () => update(current.id, { [field]: toggleChecklistItem(current[field], index), [`${field}Base`]: current[field] }))
        }
        break
      }
      case 'link':
        event.preventDefault()
        if (menu && target.closest('.menu-foot')) {
          menu = null
          render()
        }
        openSafeExternal(target.dataset.href)
        break
      case 'tag-palette':
        paletteTag = paletteTag === target.dataset.tag ? null : (target.dataset.tag ?? null)
        render()
        break
      case 'tag-color': {
        const tag = target.dataset.tag
        if (tag && isTagColor(value)) {
          colors = { ...colors, [tag]: value }
          retriable(() => orca.plugin.request('tags.setColor', { tag, color: value }), undefined, () => void loadColors()) // refused: show the saved colours again
        } else if (tag && value === '') {
          // Clear colour: the label goes back to the colour its name gives it.
          colors = Object.fromEntries(Object.entries(colors).filter(([name]) => name !== tag))
          retriable(() => orca.plugin.request('tags.setColor', { tag, color: null }), undefined, () => void loadColors())
        }
        closePalette()
        break
      }
      case 'tag-remove': {
        const tag = target.dataset.tag
        if (paletteTag === tag) paletteTag = null
        if (current && tag) keepFocus(target, () => update(current.id, { tags: current.tags.filter((t) => t !== tag) }), '#d-tag-add')
        break
      }
      case 'link-remove': {
        const href = target.dataset.href
        if (current && href) keepFocus(target, () => update(current.id, { links: current.links.filter((l) => l !== href) }), '#d-link-add')
        break
      }
      case 'delete':
        // `detail` 0: pressed from the keyboard or a screen reader, not with a pointer.
        if (todo) deleteTodo(todo, event.detail === 0)
        break
      case 'filter':
        saveUi({ filter: parseUi({ filter: value }).filter })
        break
      case 'section-fold': {
        const key = target.dataset.key ?? ''
        if (sections) sections.toggle(key)
        else if (key) {
          if (boardShut.has(key)) boardShut.delete(key)
          else boardShut.add(key)
          drawSections()
        }
        break
      }
      case 'drawer':
        saveUi({ drawer: ui.drawer !== true })
        break
      case 'show-snoozed':
        // It counts every snoozed to-do, so it shows every one.
        priority = 'any'
        due = 'any'
        saveUi({ filter: 'waiting' })
        document.querySelector<HTMLElement>('#tab-waiting')?.focus()
        break
      case 'clear': {
        const doneList = clearable(scoped(), query, narrow())
        const hasConnected = doneList.some((t) => Boolean(t.project && projects.some((p) => p.name.toLowerCase() === t.project!.toLowerCase() && isConnected(p))))
        if (layoutNow() === 'board' && hasConnected) {
          const risk = riskyDeleteCopy(doneList)
          if (risk) {
            const snapshot = new Map(doneList.map((t) => [t.id, t.updatedAt]))
            const byKey = event.detail === 0
            confirmDeleteModal(risk.title, risk.body, risk.label, () => {
              const eligible = new Set(clearable(scoped(), query, narrow()).map((t) => t.id))
              const { kept, missing, changed } = filterDeleteTargets(snapshot, todos, eligible)
              if (kept.length) holdMany(kept, { delete: true }, byKey, missing, changed)
              else if (missing || changed) showError(leftText({ delete: true }, missing, changed, 0))
            })
            break
          }
        }
        confirmingDeleteAll = false
        confirmingClear = true
        render()
        // The question takes focus on Cancel: else it falls to the first to-do and Esc does nothing.
        shownAll('[data-action="clear-cancel"]')[0]?.focus()
        break
      }
      case 'clear-cancel':
        cancelClear()
        break
      case 'clear-confirm': {
        // Only the ones in view.
        const ids = clearable(scoped(), query, narrow()).map((t) => t.id)
        confirmingClear = false
        if (ids.length) holdMany(ids, { delete: true }, event.detail === 0)
        else render()
        break
      }
      case 'delete-none':
        confirmingClear = false
        confirmingDeleteAll = true
        render()
        // As Clear done: the question takes focus on Cancel, and Cancel gives it back.
        document.querySelector<HTMLElement>('[data-action="delete-none-cancel"]')?.focus()
        break
      case 'delete-none-cancel':
        confirmingDeleteAll = false
        render()
        document.querySelector<HTMLElement>('[data-action="delete-none"]')?.focus()
        break
      case 'delete-none-confirm': {
        const ids = todos.filter((t) => !t.project).map((t) => t.id)
        confirmingDeleteAll = false
        if (ids.length) holdMany(ids, { delete: true }, event.detail === 0)
        else render()
        break
      }
      case 'search':
        // A search left open behind a to-do is shown, not closed.
        if (searchCovered()) showSearch()
        else openSearch(!searching)
        break
      case 'clear-priority':
        priority = 'any'
        due = 'any'
        render()
        break
      case 'view-name-save':
        saveViewName()
        break
      case 'view-note-close':
        closeViewNote()
        break
      case 'view-undo':
        undoViewDelete()
        break
      case 'menu':
        if (value) toggleMenu(value)
        break
      case 'menu-pick':
        if (target.dataset.menu && value !== undefined) pickMenu(target.dataset.menu, value, event.detail === 0)
        break
      case 'pick-start':
        startPicking()
        break
      case 'pick':
        if (target.dataset.id) pick(target.dataset.id, event.shiftKey)
        break
      case 'pick-all':
        pickAll()
        break
      case 'pick-done':
        leavePicking()
        break
      case 'pick-delete':
        actOnPicked({ delete: true }, event.detail === 0)
        break
      case 'pick-date-set':
        setPickedDate(event.detail === 0)
        break
      case 'session-open': {
        const key = target.dataset.key
        if (todo && key) openIt('the session', orca.plugin.request('sessions.open', { id: todo.id, key }))
        break
      }
      case 'session-checks': {
        const key = target.dataset.key
        if (todo && key) openIt('Orca’s Checks panel', orca.plugin.request('sessions.checks', { id: todo.id, key }))
        break
      }
      case 'agent-open': {
        const terminalId = target.dataset.key
        if (terminalId) openIt('the agent', orca.plugin.request('agents.open', { terminalId }))
        break
      }
      case 'agent-todo': {
        const terminalId = target.dataset.key
        if (terminalId) void makeFromAgent(terminalId, event.detail === 0)
        break
      }
      case 'session-unlink': {
        const key = target.dataset.key
        if (!todo || !key) break
        const next = unlinkSession(todos, todo.id, key, Date.now())
        if (next) {
          todos = next.todos
          render()
        }
        retriable(() => own(orca.plugin.request('todos.unlinkSession', { id: todo.id, key })))
        break
      }
      case 'stop-ask':
      case 'stop-cancel': {
        if (!todo) break
        const asking = target.dataset.action === 'stop-ask'
        const key = asking ? target.dataset.key : confirmingStop?.key
        confirmingStop = asking && key ? { id: todo.id, key } : null
        render()
        focusStop(asking ? 'stop-cancel' : 'stop-ask', key)
        break
      }
      case 'stop-confirm': {
        const key = target.dataset.key
        if (!todo || !key) break
        const guard = `${todo.id}:${key}`
        if (stoppingKeys.has(guard)) break
        stoppingKeys.add(guard)
        confirmingStop = null
        render()
        detailsView.focus()
        run(
          orca.plugin.request('todos.stopSession', { id: todo.id, key }).finally(() => {
            stoppingKeys.delete(guard)
            render()
          }),
          () => announce('Stopped the agent.'),
          undefined,
          'Could not stop the agent.'
        )
        break
      }
      case 'worktree-toggle': {
        const worktree = folderInfo?.worktree
        if (!folderInfo || !worktree?.projectId || worktree.reason) break
        const on = !worktree.on
        const projectId = worktree.projectId
        const click = ++worktreeClicks
        folderInfo = { ...folderInfo, worktree: { ...worktree, on } }
        render()
        // Not saved: back to how it was, unless another click came since.
        const saved = orca.plugin.request('start.worktree', { projectId, on }).catch((error: unknown) => {
          const now = folderInfo?.worktree
          if (click === worktreeClicks && folderInfo && now?.projectId === projectId && now.on === on) {
            folderInfo = { ...folderInfo, worktree: { ...now, on: !on } }
            render()
          }
          throw error
        })
        run(saved)
        break
      }
      case 'session-start': {
        const workspaceId = startWorkspace()
        const fresh = startsWorktree(folderInfo?.worktree)
        if (!todo || (!workspaceId && !fresh) || startingIds.has(todo.id)) break
        startingIds.add(todo.id)
        render()
        const box = detailsView.querySelector<HTMLTextAreaElement>('#d-prompt-text')
        const prompt: Record<string, string> = box?.dataset.edited && box.value.trim() ? { prompt: box.value } : {}
        const asked = box?.value
        const started = orca.plugin
          .request('todos.start', fresh ? { id: todo.id, agent: ui.agent, newWorktree: true, ...prompt } : { id: todo.id, workspaceId, agent: ui.agent, ...prompt })
          .then(() => {
            // Text typed while it started is kept.
            if (box && box.value === asked) delete box.dataset.edited
          })
        run(
          started.finally(() => {
            startingIds.delete(todo.id)
            render()
          }),
          undefined,
          undefined,
          'Could not start the agent.'
        )
        break
      }
      case 'session-split': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !reportsEnabled || startsWorktree(folderInfo?.worktree) || splittingId) break
        const load = agentLoads
        const name = todo.ref || todo.title
        splittingId = todo.id
        render()
        run(
          orca.plugin.request('todos.split', { id: todo.id, workspaceId, agent: ui.agent }).finally(() => {
            splittingId = null
            render()
          }),
          () => load === agentLoads && say(`Agent is splitting ${name}`, false),
          undefined,
          'Could not split the to-do.'
        )
        break
      }
      case 'session-review': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !reportsEnabled || startsWorktree(folderInfo?.worktree) || reviewingId) break
        const load = agentLoads
        const name = todo.ref || todo.title
        reviewingId = todo.id
        render()
        run(
          orca.plugin.request('todos.review', { id: todo.id, workspaceId, agent: reviewerOf(todo).choice.agent ?? ui.agent }).finally(() => {
            reviewingId = null
            render()
          }),
          () => load === agentLoads && say(`Agent is reviewing ${name}`, false),
          undefined,
          'Could not start the review.'
        )
        break
      }
      case 'session-triage': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !reportsEnabled || startsWorktree(folderInfo?.worktree) || triagingId) break
        const load = agentLoads
        const name = todo.ref || todo.title
        triagingId = todo.id
        render()
        run(
          orca.plugin.request('todos.triage', { id: todo.id, workspaceId, agent: ui.agent }).finally(() => {
            triagingId = null
            render()
          }),
          () => load === agentLoads && say(`Agent is triaging ${name}`, false),
          undefined,
          'Could not triage the to-do.'
        )
        break
      }
      // Accept applies one suggestion as you would by hand, then drops it; Dismiss only drops it.
      case 'suggest-accept':
      case 'suggest-dismiss': {
        const { field, value } = target.dataset
        const current = todo ?? findTodo(target.dataset.id ?? '')
        if (!current || (field !== 'priority' && field !== 'tag' && field !== 'project') || !value) break
        if (target.dataset.action === 'suggest-accept') {
          const patch: Record<string, string | string[]> = field === 'priority' ? { priority: value } : field === 'project' ? { project: value } : { tags: [...current.tags, value] }
          // A change the panel would refuse leaves the suggestion where it is, with the error shown.
          const refused = parsePatch(patch)
          if (typeof refused === 'string') {
            showError(refused)
            break
          }
          if (field !== 'tag' || !current.tags.includes(value)) update(current.id, patch)
        }
        triaged = withoutSuggestion(triaged, current.id, { field, value } as Suggestion)
        render()
        run(orca.plugin.request('triage.dismiss', { id: current.id, field, value }))
        break
      }
      case 'session-flesh': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !reportsEnabled || startsWorktree(folderInfo?.worktree) || fleshingId) break
        const load = agentLoads
        const name = todo.ref || todo.title
        fleshingId = todo.id
        render()
        run(
          orca.plugin.request('todos.flesh', { id: todo.id, workspaceId, agent: ui.agent }).finally(() => {
            fleshingId = null
            render()
          }),
          () => load === agentLoads && say(`Agent is fleshing out ${name}`, false),
          undefined,
          'Could not flesh out the to-do.'
        )
        break
      }
      // Retry with another agent: `retryStep` decides (a resumable old session means the warning first, nothing starts before Confirm).
      // The workspace is the old session's own, not the picker's.
      case 'session-retry':
        if (todo) retryClick(todo, 'retry')
        break
      case 'retry-cancel':
        if (todo) retryClick(todo, 'cancel')
        break
      case 'retry-confirm':
        if (todo) retryClick(todo, 'confirm')
        break
      case 'retry-resume':
        if (todo) retryClick(todo, 'resume')
        break
      case 'run-ask': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !reportsEnabled || startsWorktree(folderInfo?.worktree) || runningAsk) break
        confirmingRun = { id: todo.id, agent: ui.agent, workspaceId, limit: runLimit(openSteps(todo.id)) }
        render()
        detailsView.querySelector<HTMLElement>('[data-action="run-confirm"]')?.focus()
        break
      }
      case 'run-cancel':
        confirmingRun = null
        render()
        focusTrigger('agent-actions')
        break
      case 'run-confirm': {
        const asked = confirmingRun
        if (!todo || asked?.id !== todo.id || runningAsk) break
        confirmingRun = null
        runningAsk = todo.id
        render()
        run(
          orca.plugin.request('runs.start', { ...asked }).finally(() => {
            runningAsk = null
            render()
          }),
          undefined,
          undefined,
          'Could not start the run.'
        )
        break
      }
      case 'prompt-reset': {
        const box = detailsView.querySelector<HTMLTextAreaElement>('#d-prompt-text')
        if (box) delete box.dataset.edited
        render()
        break
      }
      case 'template-save': {
        const nameField = detailsView.querySelector<HTMLInputElement>('#d-template-name')
        const name = nameField?.value.trim()
        const text = detailsView.querySelector<HTMLTextAreaElement>('#d-prompt-text')?.value.trim()
        if (!name) {
          nameField?.focus()
          showError('Name the template first.')
          break
        }
        const others = templates.filter((t) => t.name !== name)
        if (!text) showError('Write the prompt first.')
        else if (others.length >= TEMPLATES_MAX) showError(`You have ${TEMPLATES_MAX} templates, the most there can be. Delete one first.`)
        else saveTemplates([...others, { name, text }])
        break
      }
      case 'template-delete': {
        const name = detailsView.querySelector<HTMLInputElement>('#d-template-name')?.value.trim() || detailsView.querySelector<HTMLSelectElement>('#d-template')?.value
        if (name) saveTemplates(templates.filter((t) => t.name !== name))
        break
      }
      case 'reply-chip': {
        // Fills the box and leaves the sending to the user.
        const box = detailsView.querySelector<HTMLTextAreaElement>('#d-reply-text')
        if (!box || !value) break
        box.value = fillReply(box.value, value, box.maxLength > 0 ? box.maxLength : undefined)
        if (selectedId) replyDrafts.set(selectedId, box.value)
        box.focus()
        box.setSelectionRange(box.value.length, box.value.length)
        break
      }
      case 'reply-send': {
        const box = detailsView.querySelector<HTMLTextAreaElement>('#d-reply-text')
        const text = box?.value.trim()
        // A second press before the answer would paste it twice.
        if (!todo || !box || !text || replying.has(todo.id)) break
        const { id } = todo
        replying.add(id)
        render()
        run(
          orca.plugin
            .request('todos.reply', { id, text, terminalId: detailsView.querySelector<HTMLElement>('#d-reply [data-action="reply-send"]')?.dataset.terminal ?? '' })
            .then(() => {
              if (replyDrafts.get(id)?.trim() === text) replyDrafts.delete(id)
              // The box may be a new one by now, or another to-do's.
              const shown = detailsView.dataset.id === id ? detailsView.querySelector<HTMLTextAreaElement>('#d-reply-text') : null
              if (shown?.value.trim() === text) shown.value = ''
            })
            .finally(() => {
              replying.delete(id)
              render()
            }),
          undefined,
          undefined,
          'Could not send the reply.'
        )
        break
      }
      case 'queue-add':
        if (todo) run(orca.plugin.request('queue.add', { id: todo.id, agent: ui.agent }))
        break
      case 'queue-remove':
        if (target.dataset.id) run(orca.plugin.request('queue.remove', { id: target.dataset.id }))
        break
      case 'queue-after':
        if (todo) run(orca.plugin.request('queue.after', { id: todo.id, agent: value === 'off' ? null : ui.agent }))
        break
      case 'queue-start': {
        if (queueBusy) break
        queueBusy = 'start'
        render()
        run(
          orca.plugin.request('queue.start', {}).finally(() => {
            queueBusy = null
            render()
          }),
          undefined,
          undefined,
          'Could not start the queue.'
        )
        break
      }
      case 'queue-pause': {
        if (queueBusy) break
        queueBusy = 'pause'
        render()
        run(
          orca.plugin.request('queue.pause', {}).finally(() => {
            queueBusy = null
            render()
          }),
          undefined,
          undefined,
          'Could not pause the queue.'
        )
        break
      }
      case 'run-stop': {
        if (!todo || stoppingRuns.has(todo.id)) break
        const id = todo.id
        stoppingRuns.add(id)
        render()
        run(
          orca.plugin.request('runs.stop', { id }).finally(() => {
            stoppingRuns.delete(id)
            render()
          }),
          undefined,
          undefined,
          'Could not stop the run.'
        )
        break
      }
      case 'layout': {
        const next: Layout = value === 'board' ? 'board' : 'list'
        const focused = document.activeElement === target
        saveUi(mode === 'panel' ? { layout: next } : { tabLayout: next })
        // The button now names the other layout, so the redraw does not know it as the same one.
        if (focused) head.querySelector<HTMLElement>('[data-action="layout"]')?.focus()
        break
      }
      case 'expand':
        openIt('the large view', orca.plugin.request('board.open'))
        break
      case 'refresh':
        refresh()
        break
      case 'guide':
        if (page() !== 'guide') openPage('guide')
        else {
          // A second press goes back to where the Guide was opened from, a to-do included.
          if (previous(history)) go('back')
          else leavePage()
          if (document.activeElement === document.body) focusTrigger(HEAD_MENU)
        }
        break
      case 'first-add':
        closeDetails()
        addInput.focus()
        break
      case 'settings':
        openPage('settings')
        break
      case 'open-projects':
        openPage('projects')
        break
      case 'connect':
        openPage('connect', target.dataset.tag)
        break
      case 'guide-jump':
        if (value) guideJump((selector) => detailsView.querySelector<HTMLElement>(selector), value, reducedMotion.matches)
        break
      case 'guide-files':
        openPage('guide', 'files')
        break
      case 'connect-go':
        connectGo()
        break
      case 'connect-retry':
        folderScan = null
        render()
        break
      case 'connect-done':
        closeDetails()
        break
      case 'file-open':
        if (todo) openIt('the to-do’s file', orca.plugin.request('todos.openFile', { id: todo.id }))
        break
      case 'open-image':
        if (todo) openIt('the image', orca.plugin.request('todos.openImage', { id: todo.id, name: target.dataset.value ?? '' }))
        break
      case 'problems-show':
        problemsShown = !problemsShown
        render()
        break
      case 'problem-open':
        if (target.dataset.tag && value) openIt(value, orca.plugin.request('files.open', { project: target.dataset.tag, file: value }))
        break
      case 'conflict-mine':
      case 'conflict-file':
        if (!todo) break
        // Gone at once; the storage echo brings the to-do as resolved.
        delete conflicts[todo.id]
        render()
        // The notice and its buttons are gone: focus goes to the to-do itself, as on opening it, which no redraw replaces.
        detailsView.focus()
        run(orca.plugin.request('todos.resolveConflict', { id: todo.id, use: target.dataset.action === 'conflict-mine' ? 'mine' : 'file' }))
        break
      case 'file-move':
        if (todo) moveToFile(todo)
        break
      case 'offers-connect':
        connectOffers()
        break
      case 'offers-dismiss':
        dismissOffers()
        break
      case 'page-back':
        go('back')
        break
      case 'evidence-refresh': {
        const todo = selected()
        if (!todo || todo.status !== 'review' || !evidenceFor || evidenceState?.busy) break
        loadEvidence(todo.id, evidenceFor, { refresh: true, includePr: evidenceState?.data?.prChecked === true, redraw: true })
        break
      }
      case 'evidence-pr': {
        const todo = selected()
        if (!todo || todo.status !== 'review' || !evidenceFor || evidenceState?.busy) break
        loadEvidence(todo.id, evidenceFor, { refresh: true, includePr: true, redraw: true })
        break
      }
      case 'set-notes':
        setSetting(NOTES_SETTING, !notesEnabled)
        break
      case 'set-notify':
        if (notifyEnabled) {
          notifyTest = 'idle'
          notifyTestRun++
        }
        setSetting(NOTIFICATIONS_SETTING, !notifyEnabled)
        break
      case 'test-notify': {
        if (notifyTest === 'sending' || !notifyEnabled) break
        const run = ++notifyTestRun
        notifyTest = 'sending'
        render()
        void orca.plugin
          .request('notify.test')
          .then((res) => {
            if (run !== notifyTestRun) return
            const r = fieldsOf(res)
            notifyTest = r.delivered === true ? 'sent' : r.supported === true ? 'blocked' : 'error'
            announce(
              notifyTest === 'sent'
                ? 'Test notification sent.'
                : notifyTest === 'blocked'
                  ? 'Test notification not delivered; check your OS notification settings.'
                  : 'Could not send a test notification.'
            )
            render()
          })
          .catch(() => {
            if (run !== notifyTestRun) return
            notifyTest = 'error'
            announce('Could not send a test notification.')
            render()
          })
        break
      }
      case 'set-reports':
        setSetting(REPORTS_SETTING, !reportsEnabled)
        break
      case 'set-resume':
        setSetting(QUEUE_RESUME_SETTING, !resumeEnabled)
        break
      case 'set-cli':
        setSetting(CLI_SETTING, !cliEnabled)
        break
      // An unavailable switch turns nothing.
      case 'set-tick':
        if (target.getAttribute('aria-disabled') !== 'true') setSetting(TICK_SETTING, !tickEnabled)
        break
      case 'set-gate':
        if (target.getAttribute('aria-disabled') !== 'true') setSetting(GATE_SETTING, !gateEnabled)
        break
      case 'set-review':
        if (target.getAttribute('aria-disabled') !== 'true') setSetting(AUTO_REVIEW_SETTING, !reviewEnabled)
        break
      case 'data-export':
        exportData()
        break
      case 'restore-fold':
        keepFocus(target, toggleRestore)
        break
      case 'data-restore':
        restoreData()
        break
      case 'project-reconnect':
        openPage('connect', target.dataset.tag)
        break
      case 'project-problems': {
        const key = target.dataset.tag?.toLowerCase() ?? null
        problemsOpen = problemsOpen === key ? null : key
        render()
        break
      }
      case 'project-import':
        if (target.dataset.tag && target.dataset.value) importTodoTxt(target.dataset.tag, target.dataset.value)
        break
      case 'make-list': {
        const name = target.dataset.tag
        const file = target.dataset.value
        if (!name || !file) break
        const key = `${name}:${file}`
        if (makingList.has(key)) break
        makingList.add(key)
        render()
        run(
          orca.plugin.request('projects.makeList', { name, file }).finally(() => {
            makingList.delete(key)
            render()
          }),
          undefined,
          undefined,
          'Could not convert the file to a list.'
        )
        break
      }
      case 'copy-convert':
        copyConvert()
        break
      case 'project-new':
        adding = randomProjectColor()
        render()
        detailsView.querySelector<HTMLInputElement>('#p-new')?.focus()
        break
      case 'project-color': {
        const name = target.dataset.tag
        projectPalette = null
        if (name && isTagColor(value)) changeProject(name, { color: value })
        else render()
        if (name) focusTrigger(projectMenu(name))
        break
      }
      case 'project-delete':
        if (target.dataset.tag) deleteProject(target.dataset.tag)
        break
      case 'project-delete-cancel':
        closeProjectAsk()
        break
      case 'calendar-step': {
        const month = shiftMonth(calendar.month, Number(value) < 0 ? -1 : 1)
        calendar = { month, day: null }
        render()
        announce(`${monthName(month)}.`)
        break
      }
      case 'calendar-day': {
        const day = typeof value === 'string' && isDate(value) ? value : null
        const before = calendar.month
        // A day of the month next to this one moves the page to that month.
        calendar = { month: day ? day.slice(0, 7) : calendar.month, day: day === calendar.day ? null : day }
        render()
        if (calendar.month !== before) {
          // The button pressed keeps its place in the grid and now stands for another date: focus goes with the day picked.
          detailsView.querySelector<HTMLElement>(`[data-action="calendar-day"][data-value="${day}"]`)?.focus({ preventScroll: true })
          announce(`${monthName(calendar.month)}.`)
        }
        break
      }
      case 'calendar-today': {
        const today = localDay(Date.now())
        calendar = { month: monthOf(Date.now()), day: today }
        render()
        announce(`${monthName(calendar.month)}, ${dayName(today)}.`)
        break
      }
      case 'report-span':
        if (value !== report.span) showPeriod(value === 'week' ? 'week' : 'day', 0)
        break
      case 'report-step': {
        const offset = report.offset + Number(value)
        if (offset <= 0) showPeriod(report.span, offset)
        break
      }
      case 'report-copy': {
        const v = reportView(reportDrawn)
        void copyText(reportMarkdown(v.todos, v.span, v.offset, v.now, v.scope, reportEffort)).then((ok) => {
          flashCopied('report', ok)
          announce(ok ? 'Report copied.' : 'Could not copy the report.')
        })
        break
      }
      case 'copy-ref':
        if (current?.ref)
          void copyText(current.ref).then((ok) => {
            flashCopied('ref', ok)
            announce(ok ? 'Address copied.' : 'Could not copy the address.')
          })
        break
      case 'copy-brief':
        void copyText(agentBrief(cliEnabled ? cliCommand : null)).then((ok) => {
          flashCopied('brief', ok)
          announce(ok ? 'Instructions copied.' : 'Could not copy the instructions.')
        })
        break
      case 'copy-markdown':
        if (current) void copyText(todoMarkdown(current, todos)).then((ok) => say(ok ? 'Copied as Markdown' : 'Could not copy the to-do.', !ok))
        break
      case 'copy-handoff':
        if (current) {
          void fileFor(current)
            .then((file) => copyText(handoffText(current, file?.path ?? null, todos, continuationText(current, { workspaceId: null }, Date.now()))))
            .then((ok) => {
              flashCopied('handoff', ok)
              announce(ok ? 'Copied for agent.' : 'Could not copy for the agent.')
            })
        }
        break
    }
  })

  addInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) addInput.value = ''
    if (event.key !== 'Enter' || event.isComposing) return
    const text = addInput.value
    if (!text.trim()) return
    addInput.value = ''
    // A focused project applies unless the text has its own `+project`.
    const scope = scopeNow()
    const project = scope.startsWith('project:') ? scope.slice('project:'.length) : null
    // The Backlog tab adds to the backlog.
    const status = layoutNow() === 'list' && ui.filter === 'backlog' ? 'backlog' : 'ready'
    run(orca.plugin.request('todos.add', { text, project, status }).then(noteLanded), undefined, () => {
      if (!addInput.value) addInput.value = text // refused: give the text back, unless typing began again
    })
  })

  // Keys typed in the same frame (fast typing, a paste) draw once, with the latest text.
  searchInput.addEventListener('input', () => {
    query = searchInput.value
    if (searchFrame) return
    searchFrame = requestAnimationFrame(() => {
      searchFrame = 0
      render(true)
    })
  })
  searchInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return
    openSearch(false)
    // The box that had focus is hidden now.
    head.querySelector<HTMLElement>('[data-action="search"]')?.focus()
  })

  // The estimate is saved on leaving the field or Enter; a refused one stays in the field with the reason under it.
  detailsView.addEventListener('change', (event) => {
    const field = event.target as HTMLInputElement
    const id = selected()?.id
    if (field.id !== 'd-estimate' || !id) return
    const typed = field.value
    orca.plugin.request('todos.estimate', { id, estimate: typed }).then(
      (result) => {
        estimateErrors.delete(id)
        const estimate = (result as { estimate?: unknown })?.estimate
        if (activityLog?.id === id) {
          const { estimate: _old, ...rest } = activityLog
          activityLog = typeof estimate === 'number' ? { ...rest, estimate } : rest
        }
        render()
      },
      (error: unknown) => {
        estimateErrors.set(id, { typed, why: error instanceof Error ? error.message : 'That is not a time' })
        render()
      }
    )
  })
  detailsView.addEventListener('change', (event) => {
    if (event.target instanceof HTMLSelectElement && event.target.id === 'd-template') {
      const name = event.target.value
      const template = templates.find((t) => t.name === name)
      const todo = selected()
      const box = detailsView.querySelector<HTMLTextAreaElement>('#d-prompt-text')
      if (!template || !todo || !box) return
      box.value = fillTemplate(template.text, todo)
      box.dataset.edited = '1'
      const field = detailsView.querySelector<HTMLInputElement>('#d-template-name')
      if (field) field.value = template.name
      render()
      return
    }
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-project') saveProject(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-code-folder') saveCodeFolder(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-tag-add') addLabels(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-sub-add') addSubIssue(event.target)
    const shown = selected()
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-link-add' && shown && event.target.value.trim()) addLinks(shown, event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-wait-for' && ofShown(event.target)) saveWait({ for: event.target.value })
    if (event.target instanceof HTMLInputElement && event.target.classList.contains('proj-path')) event.target.classList.contains('proj-check') ? saveProjectCheck(event.target) : saveProjectFolder(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 's-folder') saveDefaultFolder(event.target)
    if (event.target instanceof HTMLInputElement && event.target.classList.contains('proj-prefix-input')) savePrefix(event.target)
  })
  detailsView.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLInputElement && (event.target.id === 'd-project' || Object.hasOwn(TODO_PICKERS, event.target.id))) {
      menu = { name: TODO_PICKERS[event.target.id] ?? 'project', active: -1 }
      render()
    }
  })

  detailsView.addEventListener('keydown', (event) => {
    // Escape or Enter that ends an input method's composition is not the panel's.
    if (event.isComposing) return
    const field = event.target
    // Enter saves a prefix, through its change on blur.
    if (field instanceof HTMLInputElement && field.id === 's-agent-filter') {
      if (event.key === 'Escape' && field.value) {
        event.preventDefault()
        event.stopPropagation()
        agentFilter = ''
        field.value = ''
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.classList.contains('proj-prefix-input')) {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        prefixEntered = true
        field.blur()
        prefixEntered = false
      } else if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        const name = field.dataset.tag
        prefixing = null
        // The saved prefix goes back before the field loses focus, so leaving it saves nothing.
        if (name) field.value = refState.prefixes[name.toLowerCase()] ?? ''
        field.blur()
        render()
        if (name) focusTrigger(projectMenu(name))
      }
      return
    }
    // Enter saves the Default folder, through its change on blur. Esc in it or in a Code folder puts the saved one back.
    if (field instanceof HTMLInputElement && field.id === 's-restore') {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        // A focused field holds off redraws.
        field.blur()
        restoreData()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-folder') {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        badFolders.delete('default')
        clearDefaultFolderSaved()
        field.value = defaultFolder ?? ''
        field.blur()
        render()
      } else if (event.key === 'Enter') field.blur()
      return
    }
    if (field instanceof HTMLInputElement && field.classList.contains('proj-path')) {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!field.classList.contains('proj-check')) {
          badFolders.delete(`project:${field.dataset.tag}`)
          sayProjectFolder(field, null)
        } else if (field.dataset.tag) {
          badChecks.delete(field.dataset.tag)
        }
        field.value = projects.find((p) => p.name === field.dataset.tag)?.[field.classList.contains('proj-check') ? 'check' : 'codeFolder'] ?? ''
        field.blur()
        // The rows are not redrawn while a path is typed.
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'c-new' || field.id === 'c-folder')) {
      if (event.isComposing) return
      if (event.key === 'Enter') {
        event.preventDefault()
        if (field.id === 'c-new') commitConnectProject(field)
        else commitConnectFolder(field)
      } else if (event.key === 'Escape' && connectPage) {
        event.preventDefault()
        event.stopPropagation()
        // Escape in the name field leaves an open folder field open, so its text is still checked at Connect.
        if (field.id === 'c-folder') showError(null)
        connectPage =
          escapeField(connectPage, field.id === 'c-folder' ? 'c-folder' : 'c-new')
        render()
        focusTrigger(field.id === 'c-new' ? CONNECT_PROJECT : CONNECT_FOLDER)
      }
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'p-rename' || field.id === 'p-new')) {
      if (event.isComposing) return
      if (event.key === 'Enter') {
        event.preventDefault()
        if (field.id === 'p-rename') commitRename(field, true)
        else commitNew(field)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        const name = field.dataset.tag
        renaming = null
        adding = null
        render()
        if (name) focusTrigger(projectMenu(name))
        else detailsView.querySelector<HTMLElement>('.proj-add')?.focus()
      }
      return
    }
    const todo = selected()
    if (!todo) return
    if (field instanceof HTMLInputElement && field.id === 'd-code-folder') {
      if (event.key === 'Escape') {
        badFolders.delete(`todo:${todo.id}`)
        field.value = todo.codeFolder ?? ''
        field.blur()
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-estimate') {
      if (event.key === 'Escape' && !event.isComposing) {
        estimateErrors.delete(todo.id)
        // The stored estimate goes back first: leaving the field then has nothing typed to save.
        const stored = activityLog?.id === todo.id ? activityLog.estimate : undefined
        field.value = stored ? minutesText(stored) : ''
        field.blur()
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-wait-for') {
      if (event.key === 'Escape' && !event.isComposing) {
        sayWait(null)
        showStored(field, todo.wait?.for ?? '')
        field.blur()
        // A text set elsewhere while the field had focus is not overwritten by the old one still in it.
      } else if (event.key === 'Enter' && !event.isComposing && field.value !== field.dataset.shown) saveWait({ for: field.value })
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-repeat-custom') {
      if (event.key === 'Escape') {
        clearRepeatError(true)
        field.blur()
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        saveRepeat(field)
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-due') {
      if (event.key === 'Escape') {
        clearDueError()
        field.value = todo.due ?? ''
        field.blur()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        saveDue(field)
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') {
      if (event.key === 'Escape') {
        sayWait(null)
        showStored(field, localInput(todo.wait?.until))
        field.blur()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        saveWaitUntil(field)
      }
      return
    }
    if (field instanceof HTMLInputElement && Object.hasOwn(TODO_PICKERS, field.id)) {
      const name = TODO_PICKERS[field.id]
      if (menu?.name === name && menuKey(event)) return
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        menu = { name, active: 0 }
        render()
      } else if (event.key === 'Escape') {
        field.value = ''
        field.blur()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-sub-add') {
      if (event.key === 'Escape') {
        field.value = ''
        field.blur()
      } else if (event.key === 'Enter' && !event.isComposing) addSubIssue(field)
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-project') {
      if (menu?.name === 'project' && menuKey(event)) return
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        menu = { name: 'project', active: 0 }
        render()
      } else if (event.key === 'Enter' && !event.isComposing) {
        // The change event saves what was typed.
        menu = null
        render()
      } else if (event.key === 'Escape') {
        field.value = todo.project ?? ''
        field.blur()
      }
      return
    }
    if (field instanceof HTMLTextAreaElement && field.id === 'd-title') {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        // Leaving saves; focus comes back, as Enter is not a way out of the field.
        field.blur()
        field.focus()
      }
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopPropagation()
        holdRefused(refusedEdits, `${todo.id}:title`, null)
        field.value = todo.title
        titleBase = todo.title
        field.blur()
      }
      return
    }
    const barButton = field instanceof Element ? field.closest<HTMLElement>('.md-field .format-bar [data-format]') : null
    if (barButton) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeEditorByKey()
      } else moveInBar(event, barButton)
      return
    }
    const format = field instanceof HTMLTextAreaElement && field.classList.contains('md-editor') && !event.isComposing ? formatKey(event) : null
    if (format && field instanceof HTMLTextAreaElement) {
      event.preventDefault()
      event.stopPropagation()
      applyFormat(field, format)
      return
    }
    if (field instanceof HTMLTextAreaElement) {
      if ((event.key === 'Escape' && !event.isComposing) || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault()
        event.stopPropagation()
        // Only a markdown editor has a view to go back to.
        if (field.classList.contains('md-editor')) closeEditorByKey()
        else field.blur()
      } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        if (enterInList(field)) event.preventDefault()
      }
      return
    }
    if (!(field instanceof HTMLInputElement) || (field.id !== 'd-tag-add' && field.id !== 'd-link-add')) return
    if (event.key === 'Escape') {
      field.value = ''
      if (field.id === 'd-link-add') sayLink(null)
      field.blur()
    }
    if (event.key !== 'Enter' || event.isComposing) return
    if (field.id === 'd-link-add') {
      addLinks(todo, field)
      return
    }
    addLabels(field)
  })
  // A pasted screenshot is saved by the worker in the repo, next to the to-do files, and the to-do gets a link to it.
  document.addEventListener('paste', (event) => {
    const todo = selected()
    const target = event.target
    const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
    // Text that comes with a picture (a copied table or passage) pastes as text.
    if (!todo || !file || event.clipboardData!.getData('text/plain')) return
    if (!(target === document.body || (target instanceof Node && detailsView.contains(target)))) return
    event.preventDefault()
    announce('Saving the image')
    run(attachImage(todo.id, file), undefined, undefined, 'Could not attach the image.')
  })

  /** Sends the image in parts (see `IMAGE_PART_CHARS`), then links it where you type, else at the end of the description. */
  async function attachImage(id: string, file: File): Promise<void> {
    attachingCounts.set(id, (attachingCounts.get(id) ?? 0) + 1)
    syncAttachStatus(id)
    try {
      const { type, data } = await imageData(file)
      const upload = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const parts = Math.ceil(data.length / IMAGE_PART_CHARS)
      let path = ''
      for (let part = 0; part < parts; part++) {
        await partSlot()
        const reply = await orca.plugin.request('todos.attach', { id, upload, part, parts, type, data: data.slice(part * IMAGE_PART_CHARS, (part + 1) * IMAGE_PART_CHARS) })
        path = (reply as { path?: string }).path ?? path
      }
      // Its thumbnail is drawn from what was just sent, not fetched back.
      const key = `${findTodo(id)?.project}/${path.slice(path.lastIndexOf('/') + 1)}`
      await thumbnailUrl(type, data).then((url) => thumbnails.set(key, url), () => {})
      const link = `![screenshot](${path})`
      const area = editing && selected()?.id === id ? element(`#d-${editing}`, detailsView).querySelector('textarea') : null
      if (area) {
        area.setRangeText(link, area.selectionStart, area.selectionEnd, 'end')
        area.dispatchEvent(new Event('input', { bubbles: true }))
      } else {
        const todo = findTodo(id)
        if (todo) {
          const kept = todo.description.replace(/\s+$/, '')
          update(id, { description: kept ? `${kept}\n\n${link}` : link, descriptionBase: todo.description })
        }
      }
      announce('Image saved')
    } finally {
      const left = (attachingCounts.get(id) ?? 1) - 1
      if (left > 0) attachingCounts.set(id, left)
      else attachingCounts.delete(id)
      syncAttachStatus(id)
    }
  }

  /** Orca takes 120 messages in 10 seconds: image parts keep under that, leaving room for the rest of the panel. */
  const partTimes: number[] = []
  async function partSlot(): Promise<void> {
    while (partTimes.length >= 100) {
      const left = partTimes[0]! + 10_000 - Date.now()
      if (left > 0) await new Promise<void>((resolve) => setTimeout(resolve, left))
      else partTimes.shift()
    }
    partTimes.push(Date.now())
  }

  /** Opens an external URL only when its scheme is http, https, or mailto. */
  function openSafeExternal(href: string | undefined): void {
    if (!href) return
    let url: URL
    try {
      url = new URL(href)
    } catch {
      return
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:' && url.protocol !== 'mailto:') return
    void orca.shell?.openExternal(href)?.catch((error: unknown) => showFailure(error, 'That link could not be opened.'))
  }
  document.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return
    const link = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-action="link"]') : null
    if (!link) return
    event.preventDefault()
    openSafeExternal(link.dataset.href)
  })

  // A pasted image named in the open to-do becomes a button that opens it in a tab, with a thumbnail once it has come.
  // Called from renderField whenever markdown renders (and again once each thumbnail loads).
  const thumbnails = new Map<string, string>() // `project/name` -> data URL, '' while in flight
  const thumbnailFailedUntil = new Map<string, number>() // cooldown after failure to avoid mutation-driven IPC storms
  const THUMBNAILS_MAX = 100
  const THUMBNAIL_RETRY_MS = 30_000
  function showThumbnails(): void {
    const todo = selected()
    if (!todo) return
    const now = Date.now()
    for (const box of detailsView.querySelectorAll<HTMLElement>('.md-image')) {
      const name = box.title.slice(box.title.lastIndexOf('/') + 1)
      const key = `${todo.project}/${name}`
      const url = thumbnails.get(key)
      const retryAt = thumbnailFailedUntil.get(key) ?? 0
      if (url === undefined && now >= retryAt) {
        if (retryAt) thumbnailFailedUntil.delete(key)
        if (thumbnails.size >= THUMBNAILS_MAX) thumbnails.delete(thumbnails.keys().next().value!)
        thumbnails.set(key, '') // in flight
        loadThumbnail(todo.id, key, name).catch(() => {
          if (thumbnails.get(key) === '') thumbnails.delete(key)
          if (thumbnailFailedUntil.size >= THUMBNAILS_MAX) thumbnailFailedUntil.delete(thumbnailFailedUntil.keys().next().value!)
          thumbnailFailedUntil.set(key, Date.now() + THUMBNAIL_RETRY_MS)
        })
      }
      let button = box.querySelector('button')
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        Object.assign(button.dataset, { action: 'open-image', id: todo.id, value: name })
        button.setAttribute('aria-label', `Open image ${name}`)
        button.textContent = box.textContent
        box.replaceChildren(button)
      }
      if (url && !button.querySelector('img')) {
        const image = new Image()
        image.src = url
        image.alt = ''
        button.replaceChildren(image)
      }
    }
  }

  async function loadThumbnail(id: string, key: string, name: string): Promise<void> {
    let data = ''
    let type = ''
    for (let part = 0, parts = 1; part < parts; part++) {
      await partSlot()
      const reply = (await orca.plugin.request('todos.image', { id, name, part })) as { type: string; parts: number; data: string }
      type = reply.type
      parts = reply.parts
      data += reply.data
    }
    if (!data) return
    thumbnails.set(key, await thumbnailUrl(type, data))
    showThumbnails()
  }

  const base64Of = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })

  /** The picture drawn again at `scale` of its size, as the base64 of a `type` file. */
  async function redrawn(bitmap: ImageBitmap, scale: number, type: 'image/jpeg' | 'image/webp'): Promise<string> {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    const draw = canvas.getContext('2d')!
    if (type === 'image/jpeg') {
      // JPEG has no see-through: what is clear becomes white, not black.
      draw.fillStyle = '#fff'
      draw.fillRect(0, 0, canvas.width, canvas.height)
    }
    draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return base64Of(await canvas.convertToBlob({ type, quality: 0.85 }))
  }

  /** What a thumbnail keeps: a small image as it is, else a small copy, never a whole screenshot. */
  async function thumbnailUrl(type: string, data: string): Promise<string> {
    const safeType = /^image\/(png|jpeg|gif|webp)$/.test(type) ? type : 'image/png'
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: safeType }))
    try {
      // Twice the height a thumbnail is drawn at (app.css), for a sharp screen.
      const scale = Math.min(1, 360 / bitmap.height, 1200 / bitmap.width)
      if (scale === 1 && data.length <= 200_000 && safeType === type) return `data:${safeType};base64,${data}`
      return `data:image/webp;base64,${await redrawn(bitmap, scale, 'image/webp')}`
    } finally {
      bitmap.close()
    }
  }

  /** Its base64. One too big to send, or of a kind the worker refuses, is drawn again as a JPEG, smaller until it fits. */
  async function imageData(file: File): Promise<{ type: string; data: string }> {
    const data = await base64Of(file)
    if (data.length <= IMAGE_PART_CHARS * IMAGE_PARTS && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) return { type: file.type, data }
    const bitmap = await createImageBitmap(file)
    try {
      let scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height))
      let jpeg = await redrawn(bitmap, scale, 'image/jpeg')
      while (jpeg.length > IMAGE_PART_CHARS * IMAGE_PARTS) jpeg = await redrawn(bitmap, (scale *= 0.75), 'image/jpeg')
      return { type: 'image/jpeg', data: jpeg }
    } finally {
      bitmap.close()
    }
  }

  // Pasting links into the empty field adds them at once.
  detailsView.addEventListener('paste', (event) => {
    const field = event.target
    const todo = selected()
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!todo || !(field instanceof HTMLInputElement) || field.id !== 'd-link-add' || field.value.trim()) return
    const { urls, bad } = linksFrom(text)
    if (bad || urls.length === 0) return
    event.preventDefault()
    field.value = text
    addLinks(todo, field)
  })
  detailsView.addEventListener('input', (event) => {
    const field = event.target
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') field.toggleAttribute('data-empty', !field.value)
    if (field instanceof HTMLInputElement && field.id === 'd-link-add') sayLink(null)
    if (field instanceof HTMLInputElement && field.id === 'd-repeat-custom') clearRepeatError(false)
    if (field instanceof HTMLInputElement && field.id === 's-folder') {
      const wasSaved = defaultFolderSaved
      clearDefaultFolderSaved()
      if (wasSaved) {
        const status = detailsView.querySelector('#s-folder-status')
        if (status) status.textContent = ''
        drawn.delete(detailsView)
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-restore') {
      const hadError = dataView.error !== undefined
      dataView = { ...dataView, path: field.value, error: undefined }
      if (hadError) {
        detailsView.querySelector('#s-restore-error')?.remove()
        setFieldError(field, 's-restore-error', false)
        drawn.delete(detailsView)
      }
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'd-project' || Object.hasOwn(TODO_PICKERS, field.id))) {
      menu = { name: TODO_PICKERS[field.id] ?? 'project', active: -1 }
      scheduleTypingRender()
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-agent-filter') {
      agentFilter = field.value
      scheduleTypingRender()
      return
    }
    if (field instanceof HTMLInputElement && field.classList.contains('proj-prefix-input')) {
      const upper = field.value.toUpperCase()
      if (field.value !== upper) field.value = upper
      prefixDraft = upper
      const key = (field.dataset.tag ?? '').toLowerCase()
      const stored = refState.prefixes[key]
      const next = field.parentElement?.querySelector('.proj-prefix-next')
      if (next) next.textContent = upper ? `Next: ${upper}-${upper === stored ? (refState.next[upper] ?? 1) : 1}` : ''
      return
    }
    // Kept as typed, so leaving the field or a redraw loses nothing; checked on Enter, Connect or setup.
    if (field instanceof HTMLInputElement && field.id === 'c-folder') {
      if (connectPage) connectPage = typeFolder(connectPage, field.value)
      return
    }
    if (!(field instanceof HTMLTextAreaElement)) return
    const replyTo = field.id === 'd-reply-text' ? selected() : undefined
    if (replyTo) {
      if (field.value) replyDrafts.set(replyTo.id, field.value)
      else replyDrafts.delete(replyTo.id)
    }
    if (field.id === 'd-prompt-text') {
      field.dataset.edited = '1'
      element('#d-prompt summary', detailsView).textContent = 'Prompt (edited: Start sends this)'
      return
    }
    autosize(field)
    if (field.classList.contains('md-editor')) {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(saveEditor, 600)
    }
  })
  detailsView.addEventListener('focusout', (event) => {
    const field = event.target
    // Leaving the app keeps a rename or a new name open.
    // The folder field stays open with what was typed; a redraw here would also swallow the click on Connect.
    if (field instanceof HTMLInputElement && field.id === 'c-new') {
      if (!document.hasFocus() || !connectPage) return
      connectPage = { ...connectPage, naming: false }
      render()
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'p-rename' || field.id === 'p-new')) {
      if (!document.hasFocus()) return
      if (field.id === 'p-rename' && renaming) commitRename(field, false)
      else if (field.id === 'p-new' && adding && !field.value.trim()) {
        adding = null
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-repeat-custom') {
      if (document.hasFocus()) saveRepeat(field)
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-due') {
      if (document.hasFocus()) saveDue(field)
      return
    }
    // Its `change` saves what was typed; left untouched, it takes a text set elsewhere while it had focus.
    if (field instanceof HTMLInputElement && field.id === 'd-wait-for' && document.hasFocus() && ofShown(field) && field.value === field.dataset.shown) {
      showStored(field, selected()?.wait?.for ?? '')
    }
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') {
      // The window losing focus (another app, a screenshot) is not leaving the field: a half-typed time stays.
      if (document.hasFocus()) saveWaitUntil(field)
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-agent-filter') return
    if (field instanceof HTMLInputElement && field.classList.contains('proj-prefix-input')) {
      if (!document.hasFocus() || !prefixing) return
      const p = projects.find((r) => r.name === field.dataset.tag)
      if (field.value.trim().toUpperCase() === (p ? (refState.prefixes[p.name.toLowerCase()] ?? '') : '')) {
        prefixing = null
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'd-project' || Object.hasOwn(TODO_PICKERS, field.id)) && fieldMenu(menu?.name)) {
      menu = null
      render()
      return
    }
    // The editor's toolbar: focus moving between it and its text stays in the editor; anywhere else closes it.
    const inField = (el: EventTarget | null): boolean => el instanceof Element && editing !== null && el.closest(`#d-${editing}`) !== null
    if (field instanceof HTMLElement && field.closest('.md-field .format-bar')) {
      if (!editing || inField(event.relatedTarget)) return
      if (document.hasFocus()) closeEditor()
      else saveEditor()
      return
    }
    if (!(field instanceof HTMLTextAreaElement)) return
    if (field.id === 'd-title') {
      saveTitle(field)
      return
    }
    if (!editing) return
    if (inField(event.relatedTarget)) return
    // Leaving the app keeps the editor open.
    if (document.hasFocus()) closeEditor()
    else saveEditor()
  })

  // Back and forward per pane: the to-dos, and in the panel the notes below them (see panes.ts).
  type Nav = { canGo: (direction: Direction) => boolean; go: (direction: Direction) => void }
  const todosNav: Nav = { canGo: (direction) => (direction === 'back' ? canBack(history) : canForward(history)), go }
  const navFor = (pane: Pane): Nav => (pane === 'notes' && notes ? notes : todosNav)
  /** The pane an element is in; null for the page itself. */
  const paneOf = (target: EventTarget | null): Pane | null =>
    !(target instanceof Element) || target === document.body || target === document.documentElement ? null : notes?.pane.contains(target) ? 'notes' : 'todos'
  let lastPane: Pane = 'todos'
  for (const type of ['pointerdown', 'focusin'] as const) {
    document.addEventListener(type, (event) => (lastPane = paneOf(event.target) ?? lastPane), true)
  }

  const announcer = createAnnouncer(document.querySelector<HTMLElement>('#announce'), { set: (run, ms) => setTimeout(run, ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) })

  /** Says `text` in the polite status region; emptied first, so the same words twice are said twice. */
  function announce(text: string): void {
    announcer.say(text)
  }

  /** Alt+Up and Alt+Down on a focused row or card: the drag's move, one place among its neighbours; focus stays on it. True when the key was used. */
  function reorderKey(event: KeyboardEvent): boolean {
    const target = event.target instanceof HTMLElement ? event.target : null
    const item = target?.closest<HTMLElement>('#list .row[data-drag-id], #board [data-drag-id]')
    const id = item?.dataset.dragId
    if (!target || !item || !id) return false
    const mark = target === item ? null : markOf(target)
    // Taken before the redraw, which may replace the item.
    const region = item.closest('#board') ? '#board' : '#list'
    if (!moveRowStep(id, event.key === 'ArrowUp' ? -1 : 1, item)) return false
    event.preventDefault()
    const again = document.querySelector<HTMLElement>(`${region} [data-drag-id="${CSS.escape(id)}"]`)
    const focus = mark ? (again?.querySelector<HTMLElement>(focusSelector(mark) ?? '.title, .card-open') ?? again?.querySelector<HTMLElement>('.title, .card-open')) : (again?.querySelector<HTMLElement>('.card-open') ?? again)
    if (focus && document.activeElement !== focus) focus.focus()
    return true
  }

  /** Drop zone status and ordered slots for a drawn row or card; null outside a status drop zone. */
  function zoneSlotsOf(item: HTMLElement | null): { status: Status; slots: { id: string; child: boolean; leaving: boolean }[] } | null {
    const zone = item?.parentElement
    const status = zone?.dataset.dropStatus
    if (!zone || !isStatus(status)) return null
    const slots =
      groupSlots(zone, status) ??
      [...zone.children]
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.dragId !== undefined)
        .map((el) => ({ id: el.dataset.dragId ?? '', child: el.classList.contains('is-child'), leaving: el.classList.contains('is-leaving') }))
    return { status, slots }
  }

  /** Whether `id` can move up or down in its active manual status zone, matching rowActionsHtml(). */
  function rowMoveOf(id: string): { up: boolean; down: boolean } | undefined {
    if (ui.sort !== 'manual') return undefined
    const item = itemOf(id)
    if (!item || (item.closest('#list') && byProject())) return undefined
    const zoneSlots = zoneSlotsOf(item)
    if (!zoneSlots) return undefined
    const up = Boolean(keyMove(zoneSlots.slots, id, zoneSlots.status, -1, findTodo)?.move)
    const down = Boolean(keyMove(zoneSlots.slots, id, zoneSlots.status, 1, findTodo)?.move)
    return up || down ? { up, down } : undefined
  }

  /** Moves a row or card one step up or down in its manual status zone; returns true when handled. */
  function moveRowStep(id: string, step: -1 | 1, item: HTMLElement | null = itemOf(id)): boolean {
    if (!item) return false
    const status = item.parentElement?.dataset.dropStatus
    // A project group takes no reorder: its rows are not one status's manual order.
    if (!status && byProject() && item.closest('#list')) {
      announce('Grouped by project. Group by status under Sort to reorder.')
      return true
    }
    const zoneSlots = zoneSlotsOf(item)
    const key = zoneSlots ? keyMove(zoneSlots.slots, id, zoneSlots.status, step, findTodo) : null
    if (!key) return false
    if (ui.sort !== 'manual') {
      announce(sortedSaid())
      return true
    }
    const { move } = key
    if (!move) {
      announce(key.said)
      return true
    }
    release(id)
    const ticks = move.status === 'done' && findTodo(id)?.status !== 'done'
    if (ticks) tickDone(id, { beforeId: move.beforeId }, key.said)
    else {
      if (move.status !== 'done') dropTick(id)
      const moved = moveTodo(todos, id, move.status, move.beforeId, Date.now(), { answer: true })
      if (moved) {
        todos = moved.todos
        uncap(id)
        render()
      }
      retriable(() => own(orca.plugin.request('todos.move', { id, status: move.status, beforeId: move.beforeId })))
    }
    // A tick has said it already, with the word about Undo.
    if (!ticks) announce(key.said)
    return true
  }

  /** Arrows, Home and End in a radio group move to another choice and make it, as native radios do; true when the key was used. */
  function radioKey(event: KeyboardEvent): boolean {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[role="radio"]') : null
    const group = target?.closest('[role="radiogroup"]')
    if (!target || !group || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
    const all = [...group.querySelectorAll<HTMLElement>('[role="radio"]')]
    const at = all.indexOf(target)
    const pressed = event.key
    const to = pressed === 'ArrowRight' || pressed === 'ArrowDown' ? at + 1 : pressed === 'ArrowLeft' || pressed === 'ArrowUp' ? at - 1 : pressed === 'Home' ? 0 : pressed === 'End' ? all.length - 1 : null
    if (to === null) return false
    event.preventDefault()
    const next = all[(to + all.length) % all.length]
    next.focus()
    // A status is saved as soon as it is chosen, and going back does not restore waits or answers: Space or Enter chooses it.
    if (next.dataset.action !== 'set-status') next.click()
    return true
  }

  /** Left and Right (and Home, End) on a focused status tab choose its neighbour and keep the focus there; true when the key was used. */
  function tabKey(event: KeyboardEvent): boolean {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.tab') : null
    if (!target || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
    const all = [...(tabs?.querySelectorAll<HTMLElement>('.tab') ?? [])]
    const at = all.indexOf(target)
    const pressed = event.key
    const to = pressed === 'ArrowRight' ? (at + 1) % all.length : pressed === 'ArrowLeft' ? (at - 1 + all.length) % all.length : pressed === 'Home' ? 0 : pressed === 'End' ? all.length - 1 : -1
    const value = all[to]?.dataset.value
    if (at < 0 || !value) return false
    event.preventDefault()
    saveUi({ filter: parseUi({ filter: value }).filter })
    tabs?.querySelector<HTMLElement>(`[data-value="${value}"]`)?.focus()
    return true
  }

  /** s and p, for the focused row or card, else the open to-do: its priority menu, else its details with the chosen status or priority focused. */
  function fieldKey(field: 'status' | 'priority', target: EventTarget | null): boolean {
    const item = target instanceof Element ? target.closest<HTMLElement>('#list .row[data-drag-id], #board [data-drag-id]') : null
    const id = item?.dataset.dragId ?? selectedId
    if (!id || !findTodo(id)) return false
    if (field === 'priority' && id !== selectedId && item?.querySelector('.menu.prio > .menu-button:not([disabled])')) {
      toggleMenu(rowPriorityMenu(id))
      return true
    }
    if (id !== selectedId) openDetails(id)
    detailsView.querySelector<HTMLElement>(`[data-action="set-${field}"][aria-checked="true"]`)?.focus()
    return true
  }

  document.addEventListener('keydown', (event) => {
    // Open native modal dialogs own Escape, Tab, and keyboard input; never leak keys to the page behind them.
    if (confirmDialog?.open || keysDialog?.open) {
      if (keysDialog?.open && event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
        keysDialog.close()
      }
      return
    }
    // A dropdown's keys are its own (Alt+Down opens it); Escape still closes what is open.
    if (event.target instanceof HTMLSelectElement && event.key !== 'Escape') return
    if (menu && !fieldMenu(menu.name) && menuKey(event)) return
    const typing = isTyping(event.target)
    if (radioKey(event)) return
    if (tabKey(event)) return
    // Shift+F10 or the Menu key on a row: its actions menu, as a right-click opens it.
    if (!typing && !picked && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && openRowActions(event.target)) {
      event.preventDefault()
      return
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && !typing && !picked && reorderKey(event)) return
    // Ctrl+A (Cmd+A on a Mac) while selecting: all that is shown.
    if (picked && !typing && (isMac ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a' && paneOf(document.activeElement) !== 'notes') {
      event.preventDefault()
      return pickAll()
    }
    const keyPane = navPane('key', { pointer: null, focus: paneOf(document.activeElement), last: lastPane })
    const busy =
      typing ||
      menu !== null ||
      (event.target instanceof Element && event.target.closest('.menu-list, [role="listbox"], .palette') !== null) ||
      projectPalette !== null ||
      confirmingProject !== null ||
      page() !== null ||
      keyPane === 'notes'
    const letter = letterKey(event, busy)
    if (letter === 'new') {
      // The board's open drawer is modal: the add box under it waits until it closes.
      if (mode === 'board' && !detailsView.hidden) return
      // Without this the n lands in the box.
      event.preventDefault()
      // The panel's add box is under an open to-do, as its search is: the list comes back first.
      if (searchCovered()) closeDetails()
      addInput.focus()
      return
    }
    // `?` toggles the keyboard shortcut reference modal when not typing or confirming a destructive action.
    if (event.key === '?' && !typing && !menu && !confirmDialog?.open && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      openKeysDialog()
      return
    }
    // ArrowUp / ArrowDown (and j / k) move focus between visible rows or board cards; ArrowLeft / ArrowRight switch board columns.
    if (!typing && !menu && !page() && detailsView.hidden && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !confirmDialog?.open && !keysDialog?.open && keyPane !== 'notes') {
      const k = event.key
      const dir = k === 'ArrowDown' || k === 'j' ? 1 : k === 'ArrowUp' || k === 'k' ? -1 : 0
      if (dir !== 0) {
        const inBoard = !board.hidden
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const inItems = Boolean(active?.closest(inBoard ? '#board' : '#list'))
        // Arrow keys navigate once inside the list/board (or from body/add); j/k also jump straight into the list/board.
        if (inItems || k === 'j' || k === 'k') {
          const itemSel = inBoard ? (picked ? '#board .pick-card' : '#board .card .card-open') : (picked ? '#list .pick-row' : '#list .row .title')
          const scopeRoot = inBoard && active?.closest('.column-items') ? active.closest('.column-items')! : (inBoard ? board : list)
          const items = [...(scopeRoot?.querySelectorAll<HTMLElement>(itemSel) ?? [])].filter((el) => el.offsetParent !== null)
          if (items.length) {
            event.preventDefault()
            const cur = active ? items.findIndex((el) => el === active || el.closest('[data-drag-id]') === active.closest('[data-drag-id]')) : -1
            const next = cur < 0 ? (dir > 0 ? 0 : items.length - 1) : (cur + dir + items.length) % items.length
            items[next]?.focus()
            return
          }
        }
      } else if (!board.hidden && (k === 'ArrowLeft' || k === 'ArrowRight')) {
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const col = active?.closest<HTMLElement>('#board .column')
        if (col) {
          const cols = [...board.querySelectorAll<HTMLElement>('.column')].filter((c) => c.querySelector('.card-open, .pick-card'))
          const at = cols.indexOf(col)
          if (at >= 0 && cols.length > 1) {
            event.preventDefault()
            const nextCol = cols[(at + (k === 'ArrowRight' ? 1 : -1) + cols.length) % cols.length]
            nextCol?.querySelector<HTMLElement>(picked ? '.pick-card' : '.card .card-open')?.focus()
            return
          }
        }
      }
    }
    if (letter === 'select') {
      const id = event.target instanceof Element ? event.target.closest<HTMLElement>('#list [data-drag-id], #board [data-drag-id]')?.dataset.dragId : undefined
      if (id) {
        event.preventDefault()
        if (picked) pick(id, false)
        else startPicking(id)
      }
      return
    }
    // s and p are for one to-do: not while selecting.
    if (letter && !picked && fieldKey(letter, event.target)) return event.preventDefault()
    // The board's open drawer is modal: the search under it waits until it closes.
    if (event.key === '/' && !typing) {
      const covered = mode === 'board' && !detailsView.hidden
      if (slashSearch(keyPane === 'notes', () => notes?.search() ?? false, covered, showSearch)) event.preventDefault()
    }
    // Esc: an open note goes back when the notes have focus; else open to-do details close.
    if (event.key === 'Escape' && !typing && !(keyPane === 'notes' && notes?.close())) {
      if (picked) leavePicking()
      else if (confirmingClear) cancelClear()
      else if (confirmingDeleteAll) {
        confirmingDeleteAll = false
        render()
        document.querySelector<HTMLElement>('[data-action="delete-none"]')?.focus()
      } else if (confirmingStop && confirmingStop.id === selectedId) {
        const { key } = confirmingStop
        confirmingStop = null
        render()
        focusStop('stop-ask', key)
      } else if (retryWarned()) {
        // Only a warning that is shown takes the press.
        retryClick(retryWarned()!, 'cancel')
      } else if (confirmingRun && confirmingRun.id === selectedId) {
        confirmingRun = null
        render()
        focusTrigger('agent-actions')
      } else if (projectPalette || confirmingProject) {
        closeProjectAsk()
      } else if (paletteTag) closePalette()
      else if (page()) leavePage()
      else if (selectedId) leaveDetails()
    }
    // Alt+Up and Alt+Down on an open to-do: the one before or after it in the list (its step buttons).
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !typing && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && keyPane !== 'notes' && !detailsView.hidden) {
      const step = detailsView.querySelector<HTMLButtonElement>(`.d-step-btn[data-value="${event.key === 'ArrowUp' ? 'prev' : 'next'}"]:not([disabled])`)
      if (step) {
        event.preventDefault()
        step.click()
      }
      return
    }
    // Keep Tab focus inside the board's modal details drawer (plus its sibling error/undo banners outside main.app).
    if (event.key === 'Tab' && mode === 'board' && !detailsView.hidden) {
      const selector = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
      const roots = [detailsView, undoBar, errorBar].filter((r) => !r.hidden)
      const tabbables = roots
        .flatMap((root) => [...root.querySelectorAll<HTMLElement>(selector)])
        .filter((el) => el.tabIndex >= 0 && el.offsetParent !== null && !el.closest('[hidden], [inert], .is-closing'))
      if (tabbables.length) {
        const first = tabbables[0]
        const last = tabbables[tabbables.length - 1]
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const inside = active !== null && roots.some((r) => r.contains(active))
        if (event.shiftKey && (!inside || active === first || active === detailsView)) {
          event.preventDefault()
          last.focus()
          return
        }
        if (!event.shiftKey && (!inside || active === last)) {
          event.preventDefault()
          first.focus()
          return
        }
      }
    }
    // Cmd+[ and Cmd+] (Ctrl elsewhere), as in the browser.
    const command = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    if (!command || event.altKey || event.shiftKey || typing) return
    // The keyboard's way to Undo while a deletion is held (even after dismissing the visual banner): its button is a long way off by Tab.
    if (event.key.toLowerCase() === 'z' && deletion.id() !== null && !busy) {
      event.preventDefault()
      return void undoDelete(true)
    }
    if (event.key.toLowerCase() === 'z' && keyPane === 'notes' && notes?.undo()) {
      event.preventDefault()
      return
    }
    const direction = event.key === '[' || event.code === 'BracketLeft' ? 'back' : event.key === ']' || event.code === 'BracketRight' ? 'forward' : null
    if (!direction) return
    event.preventDefault()
    navFor(keyPane).go(direction)
  })

  // Mouse back and forward buttons.
  document.addEventListener('mouseup', (event) => {
    if (event.button !== 3 && event.button !== 4) return
    if (confirmDialog?.open || keysDialog?.open) return
    event.preventDefault()
    const pane = navPane('button', { pointer: paneOf(event.target), focus: paneOf(document.activeElement), last: lastPane })
    navFor(pane).go(event.button === 3 ? 'back' : 'forward')
  })

  // Two-finger horizontal swipes: the hint follows the fingers, and the gesture is decided once they lift (see swipe.ts).
  const swipeHint = document.createElement('div')
  swipeHint.className = 'swipe'
  swipeHint.setAttribute('aria-hidden', 'true')
  swipeHint.innerHTML = '<span class="swipe-dot"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"/></svg></span>'
  document.body.append(swipeHint)
  let swipe = startSwipe()
  /** The pane a swipe drives, fixed when it starts. */
  let swipeNav: Nav = todosNav
  let swipeTimer: ReturnType<typeof setTimeout> | undefined
  let snapTimer: ReturnType<typeof setTimeout> | undefined

  function hideSwipeHint(): void {
    clearTimeout(snapTimer)
    swipeHint.classList.remove('is-tracking', 'is-armed', 'is-snap')
    swipeHint.style.setProperty('--p', '0')
  }

  /** Cancels an in-flight trackpad swipe (e.g. when the window loses focus). */
  function cancelSwipe(): void {
    clearTimeout(swipeTimer)
    hideSwipeHint()
    swipe = startSwipe()
  }

  /** The fingers lifted: an armed swipe goes, anything else eases out. */
  function endSwipe(): void {
    if (confirmDialog?.open || keysDialog?.open || isTyping(document.activeElement)) return cancelSwipe()
    const direction = swipeArmed(swipe)
    if (!direction || !swipeNav.canGo(direction)) return hideSwipeHint()
    swipeHint.classList.remove('is-tracking', 'is-armed')
    swipeHint.classList.add('is-snap')
    snapTimer = setTimeout(hideSwipeHint, 180)
    swipeNav.go(direction)
  }

  document.addEventListener(
    'wheel',
    (event) => {
      clearTimeout(swipeTimer)
      // Fingers at rest send nothing, so a pause this long ends the gesture; a lift with momentum ends it sooner.
      swipeTimer = setTimeout(() => {
        if (swipe.phase === 'track') endSwipe()
        swipe = startSwipe()
      }, SWIPE_IDLE_MS)
      if (swipe.phase === 'ignore' || swipe.phase === 'lifted') return
      // Shift turns a mouse wheel sideways, which is no swipe; open modal dialogs block navigation behind them.
      if (event.ctrlKey || event.shiftKey || isTyping(document.activeElement) || confirmDialog?.open || keysDialog?.open) {
        if (swipe.phase === 'track') hideSwipeHint()
        swipe = { ...swipe, phase: 'ignore' }
        return
      }
      // A new gesture drives the pane under the pointer; its hint sits at that pane's middle.
      if (swipe.phase === 'open' && swipe.x === 0 && swipe.y === 0) {
        const pane = navPane('swipe', { pointer: paneOf(event.target), focus: paneOf(document.activeElement), last: lastPane })
        swipeNav = navFor(pane)
        const box = (pane === 'notes' ? notes?.pane : document.getElementById('top'))?.getBoundingClientRect()
        swipeHint.style.top = box ? `${box.top + box.height / 2}px` : ''
      }
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? innerWidth : 1
      swipe = swipeWheel(swipe, event.deltaX * unit, event.deltaY * unit, (sign) => scrollsAlong(event.target, sign))
      if (swipe.phase === 'lifted') return endSwipe()
      if (swipe.phase !== 'track') return
      const direction = swipeDirection(swipe)
      const able = swipeNav.canGo(direction)
      clearTimeout(snapTimer)
      swipeHint.classList.remove('is-snap')
      swipeHint.dataset.side = direction
      swipeHint.classList.add('is-tracking')
      swipeHint.classList.toggle('is-off', !able)
      swipeHint.classList.toggle('is-armed', able && swipeArmed(swipe) !== null)
      swipeHint.style.setProperty('--p', String(swipeProgress(swipe)))
    },
    { passive: true }
  )

  // Drag and drop.
  let dragId: string | null = null
  /** Whether the dragged item is a nested sub-issue row, read from that item at dragstart (the board tab draws the same to-do again, hidden, in the list). */
  let dragChild = false
  /** The dragged item as the page draws it now: a redraw replaces it (`followDrag`), and the browser sends the `dragend` to the one it removed. */
  let dragNode: HTMLElement | null = null
  /** Armed when a redraw replaced the dragged item: its `dragend` is never heard then, so the first mouse or key event ends the drag (`followDrag`). */
  let dragWatch: AbortController | null = null
  /** Where the pointer took hold of the dragged item, from its top left; a drop lands the item under the pointer by the same offset. */
  let grab = { x: 0, y: 0 }

  /** Hovering a to-do's body this long while dragging makes the drop nest under it. */
  const NEST_MS = 300
  let nestHover: string | null = null
  let nestId: string | null = null
  let nestTimer: ReturnType<typeof setTimeout> | undefined
  /** Cached item midpoints for the active drop zone; invalidated on scroll, resize, redraw, or drag end. */
  type DragItemRect = { el: HTMLElement; id: string; top: number; height: number; mid: number }
  let dragCacheZone: HTMLElement | null = null
  let dragCacheItems: DragItemRect[] = []
  let dragOverFrame = 0
  let pendingDragOver: { over: HTMLElement | null; zone: HTMLElement | null; clientY: number } | null = null
  let dragScrollWatch: AbortController | null = null

  function invalidateDragCache(): void {
    dragCacheZone = null
    dragCacheItems = []
  }

  function cancelDragOverFrame(): void {
    if (dragOverFrame) {
      cancelAnimationFrame(dragOverFrame)
      dragOverFrame = 0
    }
    pendingDragOver = null
  }

  function zoneItems(zone: HTMLElement): readonly DragItemRect[] {
    if (dragCacheZone === zone) return dragCacheItems
    const items: DragItemRect[] = []
    for (const el of zone.querySelectorAll<HTMLElement>('[data-drag-id]')) {
      const id = el.dataset.dragId ?? ''
      if (!id || id === dragId) continue
      const r = el.getBoundingClientRect()
      items.push({ el, id, top: r.top, height: r.height, mid: r.top + r.height / 2 })
    }
    dragCacheZone = zone
    dragCacheItems = items
    return items
  }

  function clearDropMarks(): void {
    for (const el of document.querySelectorAll('.drop-before, .drop-end, .is-drop-zone')) el.classList.remove('drop-before', 'drop-end', 'is-drop-zone')
  }

  /**
   * The picture that follows the pointer: a copy of the item, lifted (shadow, a touch larger, tilted on the board). Chromium takes
   * the picture as the drag starts, so the copy only lives for that frame.
   */
  function liftImage(item: HTMLElement, data: DataTransfer): void {
    if (reducedMotion.matches) return
    const box = item.getBoundingClientRect()
    const copy = item.cloneNode(true) as HTMLElement
    for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
      node.removeAttribute('id')
      // Keys and actions go, so nothing finds or clicks the copy; data-color stays, it paints the dots.
      for (const name of node.getAttributeNames()) if (name.startsWith('data-') && name !== 'data-color') node.removeAttribute(name)
    }
    copy.classList.add('drag-lift', 'flip-ghost')
    copy.setAttribute('aria-hidden', 'true')
    copy.style.width = `${box.width}px`
    item.parentElement?.append(copy)
    data.setDragImage(copy, grab.x, grab.y)
    requestAnimationFrame(() => copy.remove())
  }

  function clearNest(): void {
    clearTimeout(nestTimer)
    nestHover = null
    nestId = null
    for (const el of document.querySelectorAll('.is-nest-target')) el.classList.remove('is-nest-target')
  }

  /** Optimistic like `update`; the worker checks the rules. */
  function setParent(id: string, parent: string | null): void {
    todos = todos.map((t) => (t.id === id ? { ...t, parentId: parent, updatedAt: Date.now() } : t))
    render()
    retriable(() => own(orca.plugin.request('todos.update', { id, parent })))
  }

  /** The item a drop at `y` lands before; null for the end. */
  function dropTarget(zone: HTMLElement, y: number): HTMLElement | null {
    for (const item of zoneItems(zone)) {
      if (y < item.mid) return item.el
    }
    return null
  }

  const zoneOf = (event: Event): HTMLElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drop-status]') : null

  document.addEventListener('dragstart', (event) => {
    if (dragId !== null) endDrag()
    const item = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag-id]') : null
    if (!item || !event.dataTransfer) return
    const held = grabbed(item)
    dragId = held?.id ?? null
    dragChild = held?.child ?? false
    dragNode = item
    dragWatch?.abort()
    dragWatch = null
    dragScrollWatch?.abort()
    dragScrollWatch = new AbortController()
    document.addEventListener('scroll', invalidateDragCache, { capture: true, passive: true, signal: dragScrollWatch.signal })
    window.addEventListener('resize', invalidateDragCache, { passive: true, signal: dragScrollWatch.signal })
    invalidateDragCache()
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', dragId ?? '')
    const box = item.getBoundingClientRect()
    const startZone = item.closest<HTMLElement>('[data-drop-status]')
    if (startZone) zoneItems(startZone)
    grab = { x: event.clientX - box.left, y: event.clientY - box.top }
    liftImage(item, event.dataTransfer)
    item.classList.add('is-dragging')
  })
  document.addEventListener('dragover', (event) => {
    if (!dragId) return
    // The middle half of another to-do, held for a beat, nests; its edges reorder as before.
    const over = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag-id]') : null
    const zone = zoneOf(event)
    const overId = over?.dataset.dragId ?? null
    if (nestId || zone || (overId && canNest(todos, dragId, overId))) event.preventDefault()
    pendingDragOver = { over, zone, clientY: event.clientY }
    if (!dragOverFrame) dragOverFrame = requestAnimationFrame(flushDragOver)
  })
  function flushDragOver(): void {
    dragOverFrame = 0
    const state = pendingDragOver
    pendingDragOver = null
    if (!state || !dragId) return
    const { over, zone, clientY } = state
    // Read phase: resolve all geometry before mutating nest or drop-mark classes.
    const items = zone ? zoneItems(zone) : null
    const overId = over?.dataset.dragId ?? null
    const overRect =
      over && overId && overId !== dragId
        ? (items?.find((item) => item.el === over) ?? (() => {
            const r = over.getBoundingClientRect()
            return { top: r.top, height: r.height, mid: r.top + r.height / 2 }
          })())
        : null
    const body =
      overId && overRect && Math.abs(clientY - overRect.mid) < overRect.height / 4 && canNest(todos, dragId, overId) ? overId : null
    const before = zone && items ? (items.find((item) => clientY < item.mid)?.el ?? null) : null
    // Write phase: apply nest timer and drop-zone classes with zero further layout reads.
    if (body !== nestHover) {
      clearNest()
      nestHover = body
      if (body) {
        nestTimer = setTimeout(() => {
          if (dragId === null || nestHover !== body || !canNest(todos, dragId, body)) return
          const live = itemOf(body)
          if (!live) return
          nestId = body
          clearDropMarks()
          live.classList.add('is-nest-target')
        }, NEST_MS)
      }
    }
    if (nestId || !zone) return
    // Dragover fires all the time: marks rewritten unchanged would restyle the whole list each time.
    if (zone.classList.contains('is-drop-zone') && (before ? before.classList.contains('drop-before') : zone.classList.contains('drop-end'))) return
    clearDropMarks()
    zone.classList.add('is-drop-zone')
    if (before) before.classList.add('drop-before')
    else zone.classList.add('drop-end')
  }
  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget !== null) return
    cancelDragOverFrame()
    clearTimeout(nestTimer)
    clearNest()
    clearDropMarks()
  })
  /** The drag is over, however it ended (a drop, the browser's `dragend`, or the first mouse or key event after a redraw replaced the dragged item). */
  function endDrag(): void {
    cancelDragOverFrame()
    dragId = null
    dragChild = false
    dragNode = null
    dragWatch?.abort()
    dragWatch = null
    dragScrollWatch?.abort()
    dragScrollWatch = null
    invalidateDragCache()
    clearNest()
    clearDropMarks()
    for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging')
    liveTools.idle()
  }

  /**
   * A redraw replaced the dragged item (an agent's write is enough). Chromium keeps the drag going after its source is removed, so the drop
   * must still land: the drag follows the redrawn item (or none, when the to-do is not drawn any more). The browser sends the `dragend` to
   * the removed node, which the document never hears, so a cancelled drag would stay held for good; it sends no mouse or key event while a
   * drag is on, so the first one (`mousemove`, `pointerdown`, `keydown`) means the drag is over.
   */
  function followDrag(): void {
    invalidateDragCache()
    if (dragId === null || dragNode?.isConnected) return
    dragNode = itemOf(dragId)
    dragNode?.classList.add('is-dragging')
    if (dragWatch) return
    const watch = new AbortController()
    dragWatch = watch
    for (const type of ['mousemove', 'pointerdown', 'keydown']) document.addEventListener(type, endDrag, { signal: watch.signal })
  }

  /** Verifies the drop event still lands inside the live middle half of the armed nest target. */
  function canNestDrop(event: DragEvent): boolean {
    if (!nestId || !dragId) return false
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag-id]') : null
    if (target?.dataset.dragId !== nestId) return false
    const rect = target.getBoundingClientRect()
    return Math.abs(event.clientY - (rect.top + rect.height / 2)) < rect.height / 4 && canNest(todos, dragId, nestId)
  }

  /** The drop's work; the listener ends the drag after it, since the redraw it causes removes the dragged item and with it the `dragend`. */
  function dropped(event: DragEvent): void {
    cancelDragOverFrame()
    invalidateDragCache()
    if (nestId && dragId) {
      if (canNestDrop(event)) {
        event.preventDefault()
        const child = dragId
        const parent = nestId
        clearNest()
        setParent(child, parent)
        return
      }
      clearNest()
    }
    const zone = zoneOf(event)
    const id = dragId
    const status: Status | undefined = isStatus(zone?.dataset.dropStatus) ? zone?.dataset.dropStatus : undefined
    if (!zone || !id || !status || !findTodo(id)) return
    event.preventDefault()
    const drawnSlots = [...zone.querySelectorAll<HTMLElement>('[data-drag-id]')].map((el) => ({
      id: el.dataset.dragId ?? '',
      child: el.classList.contains('is-child'),
      leaving: el.classList.contains('is-leaving')
    }))
    const slots = groupSlots(zone, status) ?? drawnSlots
    // Below the last drawn row is above the first hidden one, not after all of them.
    const drawnIds = new Set(drawnSlots.map((s) => s.id))
    const hidden = slots.find((s) => !drawnIds.has(s.id) && !s.leaving && s.id !== id)
    const over = dropTarget(zone, event.clientY)?.dataset.dragId ?? hidden?.id ?? null
    // A nested sub-issue keeps its own status, whatever its parent's group says, and dropped in another group it stays put.
    const drop = dragMove(slots, id, dragChild, over, status, (key) => todos.find((t) => t.id === key))
    clearDropMarks()
    if (!drop) return
    // A sorted view draws its own order: a drop changes the status only, and leaves the manual order alone.
    if (ui.sort !== 'manual' && drop.status === todos.find((t) => t.id === id)?.status) {
      announce(sortedSaid())
      return
    }
    release(id)
    const beforeId = ui.sort === 'manual' ? drop.beforeId : null
    const ticks = drop.status === 'done' && findTodo(id)?.status !== 'done'
    const moved = moveTodo(todos, id, drop.status, beforeId, Date.now(), { answer: true })
    if (moved) {
      // It lands where it was let go and glides into its slot, rather than jumping back to where the drag began.
      landing = { key: `id:${id}`, left: event.clientX - grab.x, top: event.clientY - grab.y }
      settling.add(`id:${id}`)
      if (!ticks) {
        todos = moved.todos
        uncap(id)
        render()
      }
    }
    if (ticks) return tickDone(id, { beforeId })
    if (drop.status !== 'done') dropTick(id)
    retriable(() => own(orca.plugin.request('todos.move', { id, status: drop.status, beforeId })))
  }
  document.addEventListener('drop', (event) => {
    try {
      dropped(event)
    } finally {
      endDrag()
    }
  })
  document.addEventListener('dragend', endDrag)

  // External changes wait for our in-flight writes (see `run`), so nothing flips back.
  orca.storage.onDidChange(({ key }) => {
    // Only the to-dos' index key; a part's write or delete is not watched.
    if (key === STORAGE_KEY || key === PROJECTS_KEY || key === FOLDER_STATUS_KEY || key === CONFLICTS_KEY || key === REFS_KEY) {
      if (pending > 0) staleWhilePending = true
      else reloadTodos()
    }
    // A project connected elsewhere is no longer offered.
    if (key === PROJECTS_KEY) loadOffers()
    if (key === TAG_COLORS_KEY) void loadColors().catch(() => undefined)
    // An estimate set in the other view, or a run that ended: neither changes the to-do itself.
    if (key === EFFORT_KEY) {
      if (activityLog?.failed) activityLog = null
      activityFor = ''
      if (reportEffort === 'failed') reportEffort = undefined
      reportEffortFor = ''
      render()
    }
    if (key === RUNS_KEY) void loadRuns().catch(() => undefined)
    if (key === TRIAGE_KEY) void loadTriage().catch(() => undefined)
    if (key === QUEUE_KEY || key === QUEUE_RESUME_KEY) void loadQueue().catch(() => undefined)
    if (key === TEMPLATES_KEY) void loadTemplates().catch(() => undefined)
    // Restore and the other view change the Default folder too.
    if (key === DEFAULT_FOLDER_KEY) void loadDefaultFolder().catch(() => undefined)
    if (key === VIEWS_KEY) void loadViews().catch(() => undefined)
    if (key === UI_KEY) void followSettings().catch(() => undefined)
  })
  orca.settings.onDidChange(({ key }) => {
    if (key === NOTES_SETTING || key === NOTIFICATIONS_SETTING || key === REPORTS_SETTING || key === CLI_SETTING || key === QUEUE_RESUME_SETTING || key === TICK_SETTING || key === GATE_SETTING || key === AUTO_REVIEW_SETTING) void readSettings().catch(() => undefined)
  })
  // Switching workspaces moves a following list; terminals opened, closed or renamed in the same one do not.
  orca.on('workspace.changed', ({ context }) => {
    const key = workspaceKey(context)
    if (key === focusKey) return
    focusKey = key
    loadFollow()
  })

  /** While following, lists the workspaces once per focused workspace for its repo. */
  function loadFollow(): void {
    const key = focusKey
    if (!ui.follow || key === undefined || followed?.key === key) return
    orca.plugin
      .request('workspaces.list')
      .catch(() => null)
      .then((result) => {
        if (key !== focusKey) return
        const before = scopeNow()
        followed = { key, row: focusedRow(result) }
        const say = followSay
        followSay = null
        // A new focus starts unfiltered; a view applied before the workspace was listed keeps its own filters.
        if (!say && scopeNow() !== before) {
          priority = 'any'
          due = 'any'
          confirmingClear = false
          confirmingDeleteAll = false
        }
        render()
        say?.()
      })
  }

  /** Agents now: the tools open right now, then live posts; and the agents that are gone since their last status. */
  let agentsWatched = false
  function watchAgents(): void {
    if (agentsWatched) {
      readLive()
      return
    }
    agentsWatched = true
    // Read now when the list shows, else when it next does.
    orca.plugin.on('agents.changed', () => {
      liveDirty = true
      if (dragId === null) drawSections()
    })
    watchTools()
    readLive()
  }

  /** The tools open right now, then live posts: Agents now and the board's cards say what an agent asks from them. */
  function watchTools(): void {
    orca.plugin.on('agents.tools', (payload) => liveTools.post(parseToolsNow(payload)))
    orca.plugin.request('agents.tools').then(
      (result) => liveTools.reply(parseToolsNow(result)),
      () => undefined
    )
  }

  let prefsLost = false

  /** What the first draw reads besides the to-dos (the layout, tag colours and settings), all at once. */
  async function readPrefs(): Promise<void> {
    const { values, error } = await readEach([
      orca.storage.get(UI_KEY),
      orca.storage.get(TAG_COLORS_KEY),
      orca.settings.get(NOTES_SETTING),
      orca.settings.get(NOTIFICATIONS_SETTING),
      orca.settings.get(REPORTS_SETTING),
      orca.settings.get(CLI_SETTING),
      orca.settings.get(QUEUE_RESUME_SETTING),
      orca.settings.get(TICK_SETTING),
      orca.settings.get(GATE_SETTING),
      orca.settings.get(AUTO_REVIEW_SETTING)
    ])
    const [stored, tags, notes, notify, reports, cli, resume, tick, gate, review] = values
    ui = parseUi(stored)
    colors = parseTagColors(tags)
    notesEnabled = notes !== false
    notifyEnabled = notify !== false
    reportsEnabled = reports === true
    cliEnabled = cli === true
    resumeEnabled = resume === true
    tickEnabled = tick !== false
    gateEnabled = gate === true
    reviewEnabled = review === true
    loadFollow()
    if (error !== undefined) {
      prefsLost = true
      throw error
    }
  }

  async function start(): Promise<void> {
    // The to-dos load meanwhile; no draw of them comes before the preferences (readTodos waits for `prefsIn`).
    const started = together(readPrefs, (ready) => {
      prefsIn = ready
      return loadTodos()
    })
    await started
    void orca.plugin.request('cli.info').then(
      (result) => {
        const { command } = fieldsOf(result)
        cliCommand = typeof command === 'string' ? command : null
        render()
      },
      () => undefined
    )
    void loadRuns().catch(() => undefined)
    // Read once at the start, so an open note can offer its agent buttons before any to-do is opened.
    void orca.plugin.request('workspaces.list').then(
      (result) => {
        knownList = parseWorkspaces(result)
        agentContext.changed()
      },
      () => undefined
    )
    void loadTriage().catch(() => undefined)
    void loadQueue().catch(() => undefined)
    void loadTemplates().catch(() => undefined)
    void loadViews().catch(() => undefined)
    watchAgents()
    loadOffers()
    void loadDefaultFolder()
    // Land directly on the composer + inline starter card instead of hijacking the panel with the full Guide.
    if (mode === 'panel') void orca.plugin.request('guide.firstRun').catch(() => null)
  }

  const runStart = (): Promise<void> => {
    prefsLost = false
    return start().catch((error: unknown) =>
      showFailure(error, prefsLost ? 'Could not load the settings.' : 'Could not load the to-dos.', () => {
        showError(null)
        void runStart()
      })
    )
  }

  void runStart()
}
