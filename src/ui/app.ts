// Controller for the panel and the board tab: renders view.ts and sends changes to the worker.
import { EFFORT_KEY } from '../effort'
import {
  hiddenBySnooze,
  type BulkChange,
  childrenOf,
  handoffText,
  STATUS_NAME,
  isDone,
  linkedSessions,
  followScope,
  parsePatch,
  parseTagColors,
  parseTodos,
  STORAGE_KEY,
  TAG_COLORS_KEY,
  toggledStatus,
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
  type Todo,
  agentPrompt
} from '../model'
import { localDay } from '../due'
import { NOTES_SETTING } from '../notes'
import { shownAgents } from '../agent-choice'
import { continuationText, type RetryAction } from '../retry'
import { NOTIFICATIONS_SETTING } from '../notify'
import { parseTriage, TRIAGE_KEY, type Suggestions } from '../triage'
import { REPORTS_SETTING } from '../reports'
import { GATE_SETTING } from '../done-gate'
import { AUTO_REVIEW_SETTING } from '../auto-review'
import { agentContext, sendContext } from './agent-context'
import { parseRuns, RUNS_KEY, type Runs } from '../run-state'
import { parseTemplates, TEMPLATES_KEY, type Template } from '../templates'
import { VIEWS_KEY } from '../views'
import { emptyQueue, parseQueue, QUEUE_KEY, QUEUE_RESUME_KEY, QUEUE_RESUME_SETTING, type Queue } from '../queue-state'
import { CLI_SETTING } from '../cli-setting'
import { DEFAULT_FOLDER_KEY } from '../offers'
import { isConnected, parseProjects, PROJECTS_KEY, type Project } from '../projects'
import { parseRefState, REFS_KEY } from '../refs'
import { CONFLICTS_KEY, FOLDER_STATUS_KEY, parseConflicts, parseFolderStatuses, type Conflict, type FolderStatuses } from '../todofile'
import { coalesceReload, readChunked } from '../store'
import { copyText } from './clipboard'
import type { Span } from './report'
import { looseAgents, NO_LISTED, parseLoose, type Listed } from './loose'
import { createAgentRetryController } from './app/agent-retry'
import { createCommandPalette } from './app/command-palette'
import { createClickRouter } from './app/click-router'
import { attachDetailsEvents } from './app/details-events'
import { createDetailsFieldsController } from './app/details-fields'
import { createDetailsLoadersController } from './app/details-loaders'
import { createDetailsViewController } from './app/details-view'
import { createDragController } from './app/drag-drop'
import { createKeyboardController } from './app/keyboard'
import { createMediaController } from './app/media'
import { createMenusController } from './app/menus-ctrl'
import { createRenderMemo } from './app/memo'
import { createNavigationController } from './app/navigation'
import { createProjectsSettingsController } from './app/projects-settings'
import { createSwipeNavController } from './app/swipe-nav'
import { createUndoBulkController } from './app/undo-bulk'
import { createViewsController } from './app/views-ctrl'
import {
  BLOCKS,
  blockKey,
  element,
  fieldsOf,
  filterDeleteTargets,
  focusedRow,
  isMac,
  itemKey,
  ITEMS,
  parseLive,
  parseRunning,
  parseToolsNow,
  parseWorkspaces,
  sendingAfter,
  setFieldError,
  TICK_SETTING,
  UI_KEY,
  type FileRef,
  type Mode
} from './app/parsers'
export { filterDeleteTargets, setFieldError, type Mode }
import {
  agentItems,
  reviewerItems,
  boardGroups,
  boardHintHtml,
  boardHtml,
  agentActionItems,
  type AgentPanel,
  bareScope,
  footHtml,
  drawerHtml,
  stillStale,
  nextStale,
  withoutStale,
  toolChangeShows,
  headerHtml,
  CONVERT_MENU,
  problemsBarHtml,
  refreshOf,
  listHtml,
  type LiveChips,
  listGroups,
  capLimit,
  parentItems,
  filterNoteHtml,
  filterTriggerHtml,
  menuId,
  menuOptionId,
  priorityItems,
  priorityMenuHtml,
  dueMenuHtml,
  dueItems,
  sortItems,
  sortMenuHtml,
  rowActionItems,
  termItems,
  termMenuHtml,
  SORT_NAME,
  addedNoteHtml,
  reveal,
  rowPriorityItems,
  type Viewing,
  HEAD_MENU,
  scopeLabel,
  headItems,
  scopeItems,
  scopePickerHtml,
  FOLLOW_WORKSPACE,
  parseUi,
  pickScope,
  recentItems,
  runningItems,
  offersBarHtml,
  tabsHtml,
  workspaceItems,
  type Layout,
  type MenuItem,
  type ProblemEntry,
  type Ui,
  type Group
} from './view'
import { prune, type History, type Page } from './history'
import { holdFocus, refocusOr, showView, type FocusMark } from './focus'
import { blockerItems, type WaitChange } from './wait-edit'
import { errorBannerHtml, failureHtml } from './failure'
import { esc } from './markdown'
import type { NotesNav } from './notes'
import { startPress, waitWhileOver } from './hold'
import { morphTo, repaint } from './paint'
import type { Pane } from './panes'
import { createAnnouncer } from './announcer'
import { bulkItems, clearable } from './bulk'
import { removedScope, renamedScope, viewSettings } from './view-settings'
import { startSections } from './sections'
import { CLOCK_MS, showsTime, startClock } from './clock'
import { readEach, together } from './startup'
import { startLiveTools } from './livetools'
import { controlsOf, needsRead, NO_READING, parseSince, WORKING_LONG_MS, workingFor, type WorkingReading } from './working'
import { enteredRows, freedIds, keepEntering, waitingIds, type Entering } from './motion'
import { arrive, barShot, calm, dotStates, exitGhost, measure, play, popChangedDots, prepareGrowBar, preparePlay, tokens, type PlayOptions, type Shot } from './flip'
import type { Direction } from './swipe'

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
  const paletteDialog = document.querySelector<HTMLDialogElement>('#palette-dialog')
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
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const announcer = createAnnouncer(document.querySelector<HTMLElement>('#announce'), { set: (run, ms) => setTimeout(run, ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) })
  /** Says `text` in the polite status region; emptied first, so the same words twice are said twice. */
  function announce(text: string): void {
    announcer.say(text)
  }

  let todos: Todo[] = []
  let colors: Record<string, TagColor> = {}
  let ui: Ui = parseUi(null)
  let query = ''
  /** Not persisted; resets on a new focus. */
  let priority: PriorityFilter = 'any'
  /** Not persisted either. */
  let due: DueFilter = 'any'
  const memo = createRenderMemo()
  const narrow = (): Narrow => ({ priority, due, sort: ui.sort })
  const sortedSaid = (): string => `Sorted by ${SORT_NAME[ui.sort].toLowerCase()}. Choose Manual order under Sort to reorder.`
  /** A new to-do that landed out of view, until it shows. */
  let landed: Todo | null = null
  /** The Standup report's day or week, and how many before the current one it shows (0 or less). */
  let report: { span: Span; offset: number } = { span: 'day', offset: 0 }
  /** The Calendar page: the month on show (`YYYY-MM`) and the day picked in it. */
  const monthOf = (at: number): string => localDay(at).slice(0, 7)
  let calendar: { month: string; day: string | null } = { month: monthOf(Date.now()), day: null }
  /** The open menu and its keyboard-highlighted item. */
  let menu: { name: string; active: number } | null = null
  let confirmingClear = false
  let confirmingDeleteAll = false
  /** In-flight writes; storage echoes wait for them. */
  let pending = 0
  let staleWhilePending = false
  /** The focused workspace (see `workspaceKey`), undefined until Orca names it; `followed` is its row once listed, while following. */
  let focusKey: string | null | undefined
  let followed: { key: string | null; row: { project: string | null } | null } | null = null
  /** Replies written and not sent yet, by to-do id: another to-do opened in between does not lose them. */
  const replyDrafts = new Map<string, string>()
  // The Notes pane asks which agent and workspace Start would use; none while Agent reports are off.
  const noteWorkspace = (): string | null => {
    const known = loaders.getKnownList()
    const ids = known?.workspaces.map((w) => w.id) ?? []
    return startWorkspace() ?? (known?.focused && ids.includes(known.focused) ? known.focused : (ids[0] ?? null))
  }
  agentContext.get = () => {
    const workspaceId = noteWorkspace()
    return projSettings.isReportsEnabled() && workspaceId ? { agent: ui.agent, workspaceId } : null
  }
  sendContext.get = () => {
    const id = noteWorkspace()
    const found = loaders.getKnownList()?.workspaces.find((w) => w.id === id)
    return {
      agents: shownAgents(ui.agents),
      workspace: found ? { id: found.id, name: found.name } : null,
      running: () => orca.plugin.request('agents.running').then(parseRunning)
    }
  }
  /** What Triage with agent suggested, by to-do id, as the worker stored it. */
  let triaged: Suggestions = {}
  /** Each parent's latest run of steps, as the worker stored it. */
  let runs: Runs = {}
  /** The queue as the worker stored it. */
  let queue: Queue = emptyQueue()
  /** When the paused queue resumes by itself, as the worker stored it. */
  let resumeAt: number | null = null
  /** Your saved prompt templates. */
  let templates: Template[] = []
  /** Each connected folder's last read, by lower-case project. */
  let statuses: FolderStatuses = {}
  /** Dandori edits the write pass skipped because their file changed outside, by to-do id. */
  let conflicts: Record<string, Conflict> = {}
  /** The problems bar lists its lines. */
  let problemsShown = false
  /** Project records: colours, linked repos, and the projects without to-dos. */
  let projects: Project[] = []
  /** Until then, an empty `projects` says nothing about what was removed. */
  let projectsRead = false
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
  let liveAsked = 0
  let liveBusy = false
  let reconciled = false
  /** The Agents now rows of the last draw; null before the first, so opening the panel animates none. */
  let agentRowsBefore: Set<string> | null = null
  const entering: Entering = new Map()
  const leaveTimers = new Map<string, ReturnType<typeof setTimeout>>()

  const findTodo = (id: string | null | undefined): Todo | undefined => memo.find(todos, id)
  const selected = (): Todo | undefined => findTodo(nav.getSelectedId())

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
  const scoped = (scope = scopeNow()): Todo[] => memo.scoped(todos, projects, scope)
  const page = (): Page | null => nav.page()

  const layoutNow = (): Layout => (mode === 'panel' ? ui.layout : ui.tabLayout)
  const listFilter = (): Filter => (layoutNow() === 'board' ? 'all' : ui.filter)
  /** The list's grouping, for the Sort menu; none on the board, whose columns are the statuses. */
  const listGrouping = (): Group | undefined => (layoutNow() === 'board' || listFilter() === 'waiting' ? undefined : (ui.group ?? 'status'))
  const byProject = (): boolean => listGrouping() === 'project'
  const projectInput = (): HTMLInputElement | null => detailsView.querySelector<HTMLInputElement>('#d-project')

  /** What to change so `todo` shows in the list or board; null when it shows. */
  const hiddenBy = (todo: Todo): Partial<Viewing> | null => reveal(todo, { scope: scopeNow(), filter: listFilter(), query, priority, due }, memo.repos(projects))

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
    if (name === 'views') return viewsCtrl.menuItems()
    if (name === HEAD_MENU) return { items: headItems(ui.appearance, refreshOf(projects, projSettings.isRefreshing())), current: '' }
    if (name.startsWith('row:')) {
      const id = name.slice('row:'.length)
      return { items: rowActionItems(findTodo(id), undefined, rowMoveOf(id)), current: '' }
    }
    if (name.startsWith('prio:')) return { items: rowPriorityItems(), current: findTodo(name.slice('prio:'.length))?.priority ?? 'none' }
    if (name === 'link-session') {
      const todo = selected()
      return { items: todo ? recentItems(todo, loaders.getRecent() ?? [], Date.now()) : [], current: '' }
    }
    if (name === 'send-session') return { items: runningItems(loaders.getRunning() ?? []), current: '' }
    if (name === 'parent') {
      const todo = selected()
      const typed = detailsView.querySelector<HTMLInputElement>('#d-parent-find')?.value ?? ''
      return { items: todo ? parentItems(todos, todo, typed) : [], current: '' }
    }
    const projectMenuEntry = projSettings.menuFor(name)
    if (projectMenuEntry) return projectMenuEntry
    if (name === 'wait-by') {
      const todo = selected()
      const typed = detailsView.querySelector<HTMLInputElement>('#d-wait-find')?.value ?? ''
      return { items: todo ? blockerItems(todos, todo.id, typed) : [], current: '' }
    }
    if (name === 'agent') return { items: agentItems(ui.agents), current: ui.agent }
    if (name === 'workspace') return { items: workspaceItems(folderPending() ? [] : (loaders.getWorkspaceList()?.workspaces ?? [])), current: startWorkspace() ?? '' }
    if (name === CONVERT_MENU) return { items: runningItems(loaders.getRunning() ?? []), current: '' }
    if (name === 'project') {
      // Project suggestions, narrowed by what is typed.
      const typed = (projectInput()?.value ?? '').trim().toLowerCase()
      const items = memo.scopes(todos, projects)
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
    busy: () => drag.isDragging(),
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
    busy: () => drag.isDragging(),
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
    const leavingView = nav.isLeavingView()
    if (leavingView) return
    if (typingRenderFrame) {
      cancelAnimationFrame(typingRenderFrame)
      typingRenderFrame = 0
    }
    // Deleted to-dos leave the history; an open one goes back to the view before it.
    const history = nav.getHistory()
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
    const picked = undoBulk.getPicked()
    const scope = scopeNow()
    const inScope = scoped(scope)
    const showProject = !scope.startsWith('project:')
    const asBoard = layoutNow() === 'board'
    const scopeActive = menu?.name === 'scope' ? menu.active : null
    const refresh = refreshOf(projects, projSettings.isRefreshing())
    const shownPage = page()
    const scopeHtml = `<h1 class="sr-only">${esc(scopeLabel(todos, scope, projects))}</h1>${scopePickerHtml(todos, scope, scopeActive !== null, scopeActive ?? -1, projects, ui.follow)}`
    const lit = shownPage === 'guide' || shownPage === 'connect' || shownPage === 'report' || shownPage === 'calendar' ? shownPage : shownPage ? 'settings' : null
    const searching = nav.getSearching()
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
    const marks = memo.colors(projects)
    const filter = listFilter()
    const priorityActive = menu?.name === 'priority' ? menu.active : null
    const dueActive = menu?.name === 'due-filter' ? menu.active : null
    const filterMenus = bareScope(inScope, priority, due)
      ? ''
      : `${filterTriggerHtml(priority, due, query, filtersOpen)}<span class="filter-tray${filtersOpen ? ' is-open' : ''}">${dueMenuHtml(inMenus(inScope), filter, due, dueActive !== null, dueActive ?? -1)}${priorityMenuHtml(inMenus(inScope), filter, priority, priorityActive !== null, priorityActive ?? -1)}${termMenuHtml(inTab(inScope), filter, query, menu?.name === 'terms', menu?.name === 'terms' ? menu.active : -1)}</span>${sortMenuHtml(ui.sort, menu?.name === 'sort', menu?.name === 'sort' ? menu.active : -1, listGrouping())}`
    const toolbar = listView?.querySelector<HTMLElement>('.toolbar') ?? null
    const emptyCanvas = todos.length === 0 && !query.trim() && priority === 'any' && due === 'any' && !picked
    if (toolbar) toolbar.hidden = emptyCanvas
    paint(priorityMenu, emptyCanvas ? '' : filterMenus + viewsCtrl.menuHtml(asBoard, menu?.name === 'views', menu?.name === 'views' ? menu.active : -1))
    const said = viewsCtrl.noteHtml()
    paint(viewNoteBox, said)
    viewNoteBox.hidden = said === ''
    const note = filterNoteHtml(
      memo.visible(inTab(inScope), filter, query, narrow()).length,
      memo.visible(inTab(inScope), filter, query, 'any').length,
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
      paintHeld(list, (l) => problemsBarHtml(scopedProblems(scope), problemsShown) + listHtml(inScope, ui.filter, query, narrow(), colors, showProject, l, marks, ui.subs === 'parent', todos, offer, undefined, menu, limits, picked, chips(), byProject()) + offersBarHtml(projSettings.getOffers(), projSettings.isOffersBusy()))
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
        snoozed: filter === 'waiting' || filter === 'done' || query.trim() ? 0 : memo.countsOf(inScope).snoozed
      })
      paint(foot, footer)
      foot.hidden = footer === ''
      drawSections(inScope)
    }
    markHeld()
    followDrag()
    placeMenu()
  }

  const pickRoot = (): HTMLElement | null => undoBulk.pickRoot()
  const drawPicks = (): void => undoBulk.drawPicks()
  const endPicks = (): void => undoBulk.endPicks()
  const focusPick = (id: string): void => undoBulk.focusPick(id)
  const startPicking = (id: string | null = null): void => undoBulk.startPicking(id)
  const leavePicking = (): void => undoBulk.leavePicking()
  const pick = (id: string, range: boolean): void => undoBulk.pick(id, range)
  const pickAll = (): void => undoBulk.pickAll()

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
    const queueBusy = clickRouter.getQueueBusy()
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
          } else if (!drag.isDragging()) {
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

  const nav = createNavigationController({
    mode,
    notes,
    orca,
    detailsView,
    listView,
    scrim,
    searchRow,
    searchInput,
    reducedMotion,
    getDetailsFields: () => detailsFields,
    getLoaders: () => loaders,
    getProjSettings: () => projSettings,
    getDetailsView: () => detailsViewCtrl,
    getAgentRetry: () => agentRetry,
    getClickRouter: () => clickRouter,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    findTodo,
    setQuery: (q) => { query = q },
    clearMenu: () => { menu = null },
    clearConfirms: () => {
      confirmingClear = false
      confirmingDeleteAll = false
    },
    isOpenFailed: () => openFailed,
    showError: (m) => showError(m),
    cancelSwipe: () => cancelSwipe(),
    endDrag: () => endDrag(),
    clearDefaultFolderSaved: () => clearDefaultFolderSaved(),
    loadWorkspaces: () => loadWorkspaces(),
    loadRepos: () => loadRepos(),
    itemOf: (id) => itemOf(id),
    uncap,
    monthOf,
    getReport: () => report,
    setReport: (next) => { report = next },
    setCalendar: (next) => { calendar = next },
    render,
    run: (req, then, onFail, fallback) => run(req, then, onFail, fallback),
    announce
  })
  const openSearch = (open: boolean): void => nav.openSearch(open)
  const searchCovered = (): boolean => nav.searchCovered()
  const showSearch = (): void => nav.showSearch()
  const markOf = (el: Element | null): FocusMark | null => nav.markOf(el)
  const shownAll = (selector: string): HTMLElement[] => nav.shownAll(selector)
  const keepFocus = (target: HTMLElement, act: () => void, fallback?: string): void => nav.keepFocus(target, act, fallback)
  const navigate = (next: History, direction?: Direction): void => nav.navigate(next, direction)
  const ghost = (el: HTMLElement): HTMLElement => nav.ghost(el)
  const openDetails = (id: string): void => nav.openDetails(id)
  const duplicate = (id: string, open: boolean): void => nav.duplicate(id, open)
  const stepTo = (id: string, direction: Direction): void => nav.stepTo(id, direction)
  const closeDetails = (): void => nav.closeDetails()
  const leaveDetails = (): void => nav.leaveDetails()
  const openPage = (kind: Page, arg?: string): void => nav.openPage(kind, arg)
  const leavePage = (): void => nav.leavePage()
  const go = (direction: Direction): void => nav.go(direction)
  const closePalette = (): void => nav.closePalette()

  const detailsFields = createDetailsFieldsController({
    orca,
    detailsView,
    drawn,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    getSelected: () => selected(),
    getSelectedId: () => nav.getSelectedId(),
    getMenu: () => menu,
    menuOf,
    pointTo,
    paint,
    render,
    update,
    run,
    own: (req) => own(req),
    showError,
    showThumbnails: () => showThumbnails()
  })
  const clearDueError = (): void => detailsFields.clearDueError()
  const clearRepeatError = (clearField = false): void => detailsFields.clearRepeatError(clearField)
  const saveWait = (change: WaitChange | null): void => detailsFields.saveWait(change)
  const dropWait = (change: WaitChange | null): void => detailsFields.dropWait(change)
  const saveProject = (field: HTMLInputElement): void => detailsFields.saveProject(field)
  const openField = (field: string | undefined, line: number | null): void => detailsFields.openField(field, line)
  const waitWordTick = (clicked: HTMLElement): void => detailsFields.waitWordTick(clicked)

  const loaders = createDetailsLoadersController({
    orca,
    getTodos: () => todos,
    getProjects: () => projects,
    getSelected: () => selected(),
    getSelectedId: () => nav.getSelectedId(),
    render,
    revealMenu: () => revealMenu(),
    own: (request) => own(request),
    run: (request, then, onFail, fallback) => run(request, then, onFail, fallback),
    showError: (message) => showError(message),
    showFailure: (error, fallback, again) => showFailure(error, fallback, again),
    announce: (text) => announce(text)
  })
  const folderPending = (): boolean => loaders.folderPending()
  const startWorkspace = (): string | null => loaders.startWorkspace()
  const loadWorkspaces = (): void => loaders.loadWorkspaces()
  const loadRecent = (): void => loaders.loadRecent()
  const loadRunning = (): void => loaders.loadRunning()
  const send = (todo: Todo, terminalId: string): void => loaders.send(todo, terminalId)
  const say = (text: string, error: boolean): void => loaders.say(text, error)
  const flashCopied = (what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report', ok: boolean): void => loaders.flashCopied(what, ok)
  const fileFor = (todo: Todo): Promise<FileRef | null> => loaders.fileFor(todo)

  const projSettings = createProjectsSettingsController({
    mode,
    orca,
    detailsView,
    addInput,
    list,
    listView,
    drawn,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    getProjects: () => projects,
    setProjects: (next) => { projects = next },
    getSelected: () => selected(),
    getUi: () => ui,
    scopeNow,
    page,
    getMenu: () => menu,
    setMenu: (next) => { menu = next },
    menuOf,
    settings: { read: () => settings.read(), save: (next) => settings.save(next) },
    saveUi,
    render,
    paint,
    run,
    retriable,
    update,
    announce,
    showError,
    showFailure,
    getFailed: () => failed,
    reloadTodos: () => reloadTodos(),
    focusTrigger: (name) => focusTrigger(name),
    openPage,
    getAgentLoads: () => loaders.getAgentLoads(),
    getRunning: () => loaders.getRunning(),
    getRunningError: () => loaders.getRunningError(),
    getSendNote: () => loaders.getSendNote(),
    getCopied: () => loaders.getCopied(),
    say,
    flashCopied,
    makingFor: (name) => detailsViewCtrl.makingFor(name),
    getStatuses: () => statuses,
    scopedProblems: (scope) => detailsViewCtrl.scopedProblems(scope),
    beginPending: () => { pending++ },
    endPending: () => {
      pending--
      if (pending === 0 && staleWhilePending) {
        staleWhilePending = false
        reloadTodos()
      }
    }
  })

  const detailsViewCtrl = createDetailsViewController({
    mode,
    detailsView,
    reducedMotion,
    drawn,
    press,
    memo,
    replyDrafts,
    duplicatingIds: nav.duplicatingIds,
    detailsFields,
    loaders,
    projSettings,
    getAgentRetry: () => agentRetry,
    getClickRouter: () => clickRouter,
    getTodos: () => todos,
    getProjects: () => projects,
    getUi: () => ui,
    getColors: () => colors,
    getStatuses: () => statuses,
    getConflicts: () => conflicts,
    getTriaged: () => triaged,
    getQueue: () => queue,
    getMenu: () => menu,
    getHistory: () => nav.getHistory(),
    getSelectedId: () => nav.getSelectedId(),
    getPaletteTag: () => nav.getPaletteTag(),
    clearPaletteTag: () => nav.setPaletteTag(null),
    getReport: () => report,
    setReport: (next) => { report = next },
    getCalendar: () => calendar,
    scopeNow,
    scoped,
    groupsNow,
    findTodo,
    stale,
    menuOf,
    pointTo,
    paint,
    render,
    announce,
    syncAttachStatus: (id) => syncAttachStatus(id),
    renderPrompt: (todo) => renderPrompt(todo),
    retryPanelOf: (todo) => retryPanelOf(todo),
    runPanelOf: (todo) => runPanelOf(todo)
  })
  const scopedProblems = (scope: Scope): ProblemEntry[] => detailsViewCtrl.scopedProblems(scope)
  const reportView = (now?: number) => detailsViewCtrl.reportView(now)
  const showPeriod = (span: Span, offset: number): void => detailsViewCtrl.showPeriod(span, offset)
  const renderPage = (kind: Page): void => detailsViewCtrl.renderPage(kind)
  const agentPanelOf = (todo: Todo): AgentPanel => detailsViewCtrl.agentPanelOf(todo)
  const renderDetails = (todo: Todo): void => detailsViewCtrl.renderDetails(todo)
  const loadOffers = (): void => projSettings.loadOffers()
  const connectOffers = (): void => projSettings.connectOffers()
  const dismissOffers = (): void => projSettings.dismissOffers()
  const loadDefaultFolder = (): Promise<void> => projSettings.loadDefaultFolder()
  const clearDefaultFolderSaved = (): void => projSettings.clearDefaultFolderSaved()
  const readSettings = (): Promise<void> => projSettings.readSettings()
  const setSetting = projSettings.setSetting
  const exportData = (): void => projSettings.exportData()
  const departing = (selector: string, change: () => void): void => projSettings.departing(selector, change)
  const toggleRestore = (): void => projSettings.toggleRestore()
  const restoreData = (): void => projSettings.restoreData()
  const pickConnect = (name: string, value: string): void => projSettings.pickConnect(name, value)
  const connectGo = (): void => projSettings.connectGo()
  const sendConvert = (terminalId: string): void => projSettings.sendConvert(terminalId)
  const importTodoTxt = (name: string, file: string): void => projSettings.importTodoTxt(name, file)
  const copyConvert = (): void => projSettings.copyConvert()
  const loadRepos = (): void => projSettings.loadRepos()
  const deleteProject = (name: string): void => projSettings.deleteProject(name)
  const pickProject = (name: string, value: string): void => projSettings.pickProject(name, value)
  const closeProjectAsk = (): void => projSettings.closeProjectAsk()
  const refresh = (): void => projSettings.refresh()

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
    media.syncAttachStatus(id)
  }
  function flashSaved(): void {
    const el = detailsView.querySelector<HTMLElement>('#d-saved')
    if (!el || detailsView.hidden || page() !== null) return
    if (media.isAttaching(nav.getSelectedId())) return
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
      if (nav.getSelectedId() === id) flashSaved()
      onOk?.()
    }, onFail)
  }

  const BEAT_MS = 600
  const FOLD_MS = 240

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
    if (drag.isDragging()) {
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
      viewsCtrl.clearFollowSay()
      loadFollow()
    }
    render()
  }

  const undoBulk = createUndoBulkController({
    orca,
    board,
    list,
    detailsView,
    addInput,
    undoBar,
    undoButton,
    confirmDialog,
    keysDialog,
    pickStart,
    pickBox,
    pickBar,
    pickDateRow,
    pickDate,
    announcer,
    leaving,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    getProjects: () => projects,
    getMenu: () => menu,
    setMenu: (next) => { menu = next },
    getHistory: () => nav.getHistory(),
    getSelectedId: () => nav.getSelectedId(),
    layoutNow,
    findTodo,
    stale,
    itemOf,
    release,
    uncap,
    ghost: (el) => ghost(el),
    shownAll: (sel) => shownAll(sel),
    paint,
    render,
    run,
    retriable,
    own,
    showError,
    showFailure,
    announce,
    focusTrigger: (name) => focusTrigger(name),
    openPage: (kind, arg) => openPage(kind, arg),
    navigate: (next, dir) => navigate(next, dir),
    loadTodos: () => loadTodos(),
    reloadTodos: () => reloadTodos(),
    markStaleWhilePending: () => { staleWhilePending = true }
  })
  const { deletion } = undoBulk
  settle = () => deletion.settle()
  const hideUndo = (): void => undoBulk.hideUndo()
  const confirmDeleteModal = undoBulk.confirmDeleteModal
  const riskyDeleteCopy = undoBulk.riskyDeleteCopy
  const openKeysDialog = (fromMenu: string | null = null): void => undoBulk.openKeysDialog(fromMenu)
  const deleteTodo = (todo: Todo, byKey: boolean): void => undoBulk.deleteTodo(todo, byKey)
  const tickDone = (id: string, place: { beforeId: string | null } | null = null, said?: string): void => undoBulk.tickDone(id, place, said)
  const dropTick = (id: string): void => undoBulk.dropTick(id)
  const undoDelete = (byKey: boolean, onBox = false): Promise<void> => undoBulk.undoDelete(byKey, onBox)
  const actOnPicked = (change: BulkChange, byKey: boolean): void => undoBulk.actOnPicked(change, byKey)
  const holdMany = (ids: string[], change: BulkChange, byKey: boolean, preMissing = 0, preChanged = 0): void => undoBulk.holdMany(ids, change, byKey, preMissing, preChanged)
  const pickBulk = (name: string, value: string, byKey: boolean): void => undoBulk.pickBulk(name, value, byKey)
  const setPickedDate = (byKey: boolean): void => undoBulk.setPickedDate(byKey)

  const agentRetry = createAgentRetryController({
    orca,
    detailsView,
    addInput,
    sectionsBox,
    loaders,
    projSettings,
    getClickRouter: () => clickRouter,
    getTodos: () => todos,
    getProjects: () => projects,
    getUi: () => ui,
    getRuns: () => runs,
    selected,
    stale,
    startWorkspace,
    openSteps: (id) => openSteps(id),
    render,
    run,
    openIt,
    say,
    showFailure,
    announce,
    loadTodos: () => loadTodos(),
    markLiveDirty: () => { liveDirty = true },
    drawSections
  })
  const reviewerOf = (todo: Todo) => agentRetry.reviewerOf(todo)
  const retryOf = (todo: Todo) => agentRetry.retryOf(todo)
  const pruneReviewPicks = (): void => agentRetry.pruneReviewPicks()
  const retryPanelOf = (todo: Todo) => agentRetry.retryPanelOf(todo)
  const retryWarned = (): Todo | null => agentRetry.retryWarned()
  const focusStop = (button: 'stop-ask' | 'stop-cancel', key: string | undefined): void => agentRetry.focusStop(button, key)
  const retryClick = (todo: Todo, action: RetryAction): void => agentRetry.retryClick(todo, action)
  const runPanelOf = (todo: Todo) => agentRetry.runPanelOf(todo)
  const makeFromAgent = (terminalId: string, byKey: boolean): Promise<void> => agentRetry.makeFromAgent(terminalId, byKey)

  const closeOverlay = (): void => {
    if (page() || !detailsView.hidden) closeDetails()
  }

  const commandPalette = createCommandPalette(
    paletteDialog,
    () => ({
      isMac,
      mode,
      layout: layoutNow(),
      appearance: ui.appearance,
      notesEnabled: projSettings.isNotesEnabled(),
      hasConnected: projects.some(isConnected),
      queueOn: queue.on,
      queueHasItems: queue.items.length > 0 || queue.active.length > 0,
      hasActiveFilters: priority !== 'any' || due !== 'any' || query.trim() !== '',
      currentSort: ui.sort,
      selectedTodo: page() === null && !detailsView.hidden ? selected() ?? null : null,
      todos,
      projects,
      views: viewsCtrl.getViews(),
      actions: {
        newTodo: () => {
          closeOverlay()
          addInput.focus()
        },
        createTodo: (text) => {
          closeOverlay()
          const scope = scopeNow()
          const project = scope.startsWith('project:') ? scope.slice('project:'.length) : null
          const status = layoutNow() === 'list' && ui.filter === 'backlog' ? 'backlog' : 'ready'
          run(orca.plugin.request('todos.add', { text, project, status }).then(noteLanded))
        },
        search: () => {
          closeOverlay()
          showSearch()
        },
        toggleLayout: () => {
          closeOverlay()
          const next: Layout = layoutNow() === 'board' ? 'list' : 'board'
          saveUi(mode === 'panel' ? { layout: next } : { tabLayout: next })
        },
        openPage: (kind) => openPage(kind),
        openKeys: () => openKeysDialog(),
        toggleTheme: () => saveUi({ appearance: ui.appearance === 'light' ? 'auto' : 'light' }),
        refreshFiles: () => refresh(),
        toggleQueue: () => clickRouter.toggleQueue(queue.on),
        openTodo: (id) => {
          if (findTodo(id)) openDetails(id)
        },
        applyView: (view) => {
          closeOverlay()
          applyView(view)
        },
        pickScope: (scope) => {
          closeOverlay()
          const next = scope === 'follow' ? FOLLOW_WORKSPACE : scope
          if (next === FOLLOW_WORKSPACE ? !ui.follow : ui.follow || next !== ui.scope) {
            confirmingClear = false
            confirmingDeleteAll = false
            priority = 'any'
            due = 'any'
            viewsCtrl.clearFollowSay()
            saveUi(pickScope(next))
            loadFollow()
            loadOffers()
          }
        },
        setFilter: (filter) => {
          closeOverlay()
          if (layoutNow() === 'board') saveUi(mode === 'panel' ? { layout: 'list', filter } : { tabLayout: 'list', filter })
          else saveUi({ filter })
        },
        setPriorityFilter: (next) => {
          closeOverlay()
          priority = next
          render()
        },
        setDueFilter: (next) => {
          closeOverlay()
          due = next
          render()
        },
        clearFilters: () => {
          closeOverlay()
          priority = 'any'
          due = 'any'
          if (nav.getSearching()) openSearch(false)
          else {
            query = ''
            render()
          }
        },
        setSort: (sort) => {
          closeOverlay()
          saveUi({ sort })
        },
        toggleScratchpad: () => {
          document.querySelector<HTMLButtonElement>('[data-note-action="collapse"]')?.click()
        },
        toggleTodo: (todo) => {
          const live = findTodo(todo.id)
          if (!live) return
          if (deletion.ticked(live.id)) return void undoDelete(false, true)
          if (live.status === 'done') update(live.id, { status: 'ready' })
          else tickDone(live.id)
        },
        setTodoStatus: (todo, status) => {
          const live = findTodo(todo.id)
          if (!live) return
          if (status === 'done') tickDone(live.id)
          else update(live.id, { status })
        },
        setTodoPriority: (todo, next) => {
          const live = findTodo(todo.id)
          if (live) update(live.id, { priority: next })
        },
        copyTodoRef: (todo) => {
          const live = findTodo(todo.id)
          if (!live?.ref) return
          void copyText(live.ref).then((ok) => {
            flashCopied('ref', ok)
            announce(ok ? 'Address copied.' : 'Could not copy the address.')
          })
        },
        copyTodoHandoff: (todo) => {
          const live = findTodo(todo.id)
          if (!live) return
          void fileFor(live)
            .then((file) => copyText(handoffText(live, file?.path ?? null, todos, continuationText(live, { workspaceId: null }, Date.now()))))
            .then((ok) => {
              flashCopied('handoff', ok)
              announce(ok ? 'Copied for agent.' : 'Could not copy for the agent.')
            })
        },
        duplicateTodo: (todo) => {
          if (findTodo(todo.id)) duplicate(todo.id, true)
        },
        deleteTodo: (todo) => {
          const live = findTodo(todo.id)
          if (live) deleteTodo(live, true)
        }
      }
    }),
    (name) => focusTrigger(name)
  )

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
    projSettings.setRefState(parseRefState(refs))
    loaders.clearTodoFile()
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

  async function loadColors(): Promise<void> {
    colors = parseTagColors(await orca.storage.get(TAG_COLORS_KEY))
    render()
  }

  /** Esc or Cancel on the Clear done question: focus goes back to Clear done. */
  function cancelClear(): void {
    confirmingClear = false
    render()
    shownAll('[data-action="clear"]')[0]?.focus()
  }

  const clickRouter = createClickRouter({
    mode,
    orca,
    head,
    board,
    detailsView,
    addInput,
    keysDialog,
    reducedMotion,
    projSettings,
    detailsFields,
    loaders,
    sections,
    deletion,
    boardShut,
    limits,
    replyDrafts,
    getConflicts: () => conflicts,
    getMenu: () => menu,
    setMenu: (next) => { menu = next },
    getPicked: () => undoBulk.getPicked(),
    getUi: () => ui,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    getProjects: () => projects,
    getQuery: () => query,
    getRetry: () => retry,
    getColors: () => colors,
    setColors: (next) => { colors = next },
    getPaletteTag: () => nav.getPaletteTag(),
    setPaletteTag: (tag) => nav.setPaletteTag(tag),
    getSearching: () => nav.getSearching(),
    getFiltersOpen: () => filtersOpen,
    setFiltersOpen: (open) => { filtersOpen = open },
    setPriority: (next) => { priority = next },
    setDue: (next) => { due = next },
    setConfirmingClear: (on) => { confirmingClear = on },
    setConfirmingDeleteAll: (on) => { confirmingDeleteAll = on },
    setUndoHovered: (on) => undoBulk.setUndoHovered(on),
    setUndoFocused: (on) => undoBulk.setUndoFocused(on),
    getTriaged: () => triaged,
    setTriaged: (next) => { triaged = next },
    getTemplates: () => templates,
    getProblemsShown: () => problemsShown,
    setProblemsShown: (on) => { problemsShown = on },
    getCalendar: () => calendar,
    setCalendar: (next) => { calendar = next },
    getReport: () => report,
    getReportDrawn: () => detailsViewCtrl.getReportDrawn(),
    getHistory: () => nav.getHistory(),
    getSelectedId: () => nav.getSelectedId(),
    findTodo,
    selected,
    scoped,
    narrow,
    layoutNow,
    groupsNow,
    page,
    reviewerOf,
    openSteps,
    searchCovered,
    monthOf,
    render,
    drawSections,
    saveUi,
    update,
    run,
    retriable,
    own,
    openIt,
    showError,
    announce,
    keepFocus,
    shownAll,
    focusTrigger: (name) => focusTrigger(name),
    focusStop,
    departing,
    startPicking,
    pick,
    pickAll,
    leavePicking,
    actOnPicked,
    holdMany,
    setPickedDate,
    toggle,
    dropWait,
    duplicate,
    stepTo,
    setParent: (id, parent) => setParent(id, parent),
    deleteTodo,
    hideUndo,
    confirmDeleteModal,
    riskyDeleteCopy,
    cancelClear,
    clearDueError,
    clearRepeatError,
    openField,
    waitWordTick,
    openKeysDialog,
    showAdded,
    openDetails,
    closeDetails,
    openPage,
    leavePage,
    go,
    openSearch,
    showSearch,
    closePalette,
    loadColors,
    refresh,
    saveViewName: () => saveViewName(),
    closeViewNote: () => closeViewNote(),
    undoViewDelete: () => undoViewDelete(),
    toggleMenu: (name) => toggleMenu(name),
    pickMenu: (name, value, byKey) => pickMenu(name, value, byKey),
    makeFromAgent,
    retryClick,
    saveTemplates,
    showPeriod,
    reportView,
    connectGo,
    connectOffers,
    dismissOffers,
    setSetting,
    exportData,
    toggleRestore,
    restoreData,
    importTodoTxt,
    copyConvert,
    deleteProject,
    closeProjectAsk,
    openSafeExternal: (href) => openSafeExternal(href)
  })

  const menusCtrl = createMenusController({
    orca,
    detailsView,
    board,
    addInput,
    searchInput,
    commandPalette,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    findTodo,
    getSelected: () => selected(),
    getUi: () => ui,
    getMenu: () => menu,
    setMenu: (next) => { menu = next },
    getPicked: () => undoBulk.getPicked(),
    menuOf,
    shownAll,
    clearRepoMenu: () => projSettings.clearRepoMenu(),
    loadRecent,
    loadRunning,
    render,
    openPage,
    pickView: (value) => pickView(value),
    pickBulk,
    pickProject,
    sendConvert,
    openKeysDialog,
    refresh,
    saveUi,
    pickConnect,
    setParent: (id, parent) => setParent(id, parent),
    saveWait,
    projectInput,
    saveProject,
    clearConfirms: () => {
      confirmingClear = false
      confirmingDeleteAll = false
    },
    setPriority: (p) => { priority = p },
    setDue: (d) => { due = d },
    clearFollowSay: () => viewsCtrl.clearFollowSay(),
    loadFollow,
    loadOffers,
    getQuery: () => query,
    setQuery: (q) => { query = q },
    setSearching: (s) => nav.setSearching(s),
    setReviewPick: (todoId, agent) => agentRetry.setReviewPick(todoId, agent),
    setRetryPick: (todoId, agent) => agentRetry.setRetryPick(todoId, agent),
    startWorkspace,
    setStartIn: (ws) => loaders.setStartIn(ws),
    clearRecent: () => loaders.clearRecent(),
    send,
    update,
    announce,
    moveRowStep: (id, step) => moveRowStep(id, step),
    duplicate,
    deleteTodo,
    retriable,
    own,
    run,
    showError,
    showFailure,
    startingIds: clickRouter.startingIds
  })
  const focusTrigger = (name: string): void => menusCtrl.focusTrigger(name)
  const toggleMenu = (name: string): void => menusCtrl.toggleMenu(name)
  const placeMenu = (): void => menusCtrl.placeMenu()
  const revealMenu = (): void => menusCtrl.revealMenu()
  const pickMenu = (name: string, value: string, byKey = false): void => menusCtrl.pickMenu(name, value, byKey)
  const menuKey = (event: KeyboardEvent): boolean => menusCtrl.menuKey(event)
  const openRowActions = (from: EventTarget | null, at?: { x: number; y: number }): boolean => menusCtrl.openRowActions(from, at)

  const viewsCtrl = createViewsController({
    orca,
    viewNoteBox,
    searchInput,
    getTodos: () => todos,
    getProjects: () => projects,
    getUi: () => ui,
    getFilter: () => listFilter(),
    getPriority: () => priority,
    setPriority: (p) => { priority = p },
    getDue: () => due,
    setDue: (d) => { due = d },
    getQuery: () => query,
    setQuery: (q) => { query = q },
    getSearching: () => nav.getSearching(),
    setSearching: (s) => nav.setSearching(s),
    openSearch,
    isBoard: () => layoutNow() === 'board',
    narrow,
    scoped,
    inTab,
    clearConfirms: () => {
      confirmingClear = false
      confirmingDeleteAll = false
    },
    saveUi,
    getFocusKey: () => focusKey,
    getFollowedKey: () => followed?.key,
    loadFollow,
    loadOffers,
    focusTrigger,
    announce,
    render,
    run
  })
  const pickView = (value: string): void => viewsCtrl.pickView(value)
  const applyView = (saved: Parameters<typeof viewsCtrl.applyView>[0]): void => viewsCtrl.applyView(saved)
  const saveViewName = (): void => viewsCtrl.saveViewName()
  const closeViewNote = (): void => viewsCtrl.closeViewNote()
  const undoViewDelete = (): void => viewsCtrl.undoViewDelete()
  const loadViews = (): Promise<void> => viewsCtrl.loadViews()

  attachDetailsEvents({
    orca,
    head,
    detailsView,
    addInput,
    searchInput,
    drawn,
    projSettings,
    detailsFields,
    getProjects: () => projects,
    getSelected: () => selected(),
    getTemplates: () => templates,
    getMenu: () => menu,
    setMenu: (next) => { menu = next },
    getActivityLog: () => loaders.getActivityLog(),
    updateActivityEstimate: (id, estimate) => loaders.updateActivityEstimate(id, estimate),
    estimateErrors: loaders.estimateErrors,
    replyDrafts,
    scopeNow,
    isBacklogList: () => layoutNow() === 'list' && ui.filter === 'backlog',
    setQuery: (q) => { query = q },
    scheduleSearchRender: () => nav.scheduleSearchRender(),
    scheduleTypingRender,
    openSearch,
    noteLanded,
    run,
    render,
    focusTrigger,
    menuKey
  })
  const media = createMediaController({
    orca,
    detailsView,
    getSelected: () => selected(),
    getSelectedId: () => nav.getSelectedId(),
    findTodo,
    getEditing: () => detailsFields.getEditing(),
    getPage: () => page(),
    clearSavedTimer: () => clearTimeout(savedTimer),
    announce,
    run,
    update,
    showFailure
  })
  const openSafeExternal = (href: string | undefined): void => media.openSafeExternal(href)
  const showThumbnails = (): void => media.showThumbnails()

  // Back and forward per pane: the to-dos, and in the panel the notes below them (see panes.ts).
  type Nav = { canGo: (direction: Direction) => boolean; go: (direction: Direction) => void }
  const todosNav: Nav = { canGo: (direction) => nav.canGo(direction), go }
  const navFor = (pane: Pane): Nav => (pane === 'notes' && notes ? notes : todosNav)
  /** The pane an element is in; null for the page itself. */
  const paneOf = (target: EventTarget | null): Pane | null =>
    !(target instanceof Element) || target === document.body || target === document.documentElement ? null : notes?.pane.contains(target) ? 'notes' : 'todos'
  let lastPane: Pane = 'todos'
  for (const type of ['pointerdown', 'focusin'] as const) {
    document.addEventListener(type, (event) => (lastPane = paneOf(event.target) ?? lastPane), true)
  }

  const keyboard = createKeyboardController({
    mode,
    notes,
    orca,
    detailsView,
    addInput,
    board,
    list,
    tabs,
    undoBar,
    errorBar,
    confirmDialog,
    keysDialog,
    commandPalette,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    findTodo,
    getUi: () => ui,
    getSelectedId: () => nav.getSelectedId(),
    getMenu: () => menu,
    clearMenu: () => {
      menu = null
      render()
    },
    getPicked: () => undoBulk.getPicked(),
    getPage: page,
    byProject,
    sortedSaid,
    itemOf,
    markOf,
    groupSlots,
    release,
    tickDone,
    dropTick,
    uncap,
    render,
    announce,
    retriable,
    own,
    saveUi,
    toggleMenu,
    openDetails,
    menuKey,
    openRowActions,
    pickAll,
    pick,
    startPicking,
    leavePicking,
    paneOf,
    getLastPane: () => lastPane,
    navFor,
    isProjectBusy: () => projSettings.isProjectBusy(),
    searchCovered,
    closeDetails,
    openKeysDialog,
    showSearch,
    isConfirmingClear: () => confirmingClear,
    cancelClear,
    isConfirmingDeleteAll: () => confirmingDeleteAll,
    clearDeleteAll: () => { confirmingDeleteAll = false },
    getConfirmingStop: () => clickRouter.getConfirmingStop(),
    clearConfirmingStop: () => clickRouter.clearConfirmingStop(),
    focusStop,
    retryWarned,
    retryClick,
    getConfirmingRun: () => clickRouter.getConfirmingRun(),
    clearConfirmingRun: () => clickRouter.clearConfirmingRun(),
    focusTrigger,
    closeProjectAsk,
    hasPaletteTag: () => nav.getPaletteTag() !== null,
    closePalette,
    leavePage,
    leaveDetails,
    deletion,
    undoDelete
  })
  const rowMoveOf = (id: string) => keyboard.rowMoveOf(id)
  const moveRowStep = (id: string, step: -1 | 1, item?: HTMLElement | null) => keyboard.moveRowStep(id, step, item)

  const swipeNav = createSwipeNavController({
    confirmDialog,
    keysDialog,
    paletteDialog,
    todosNav,
    notesPane: () => notes?.pane,
    paneOf,
    getLastPane: () => lastPane,
    navFor
  })
  const cancelSwipe = (): void => swipeNav.cancelSwipe()

  /** Optimistic like `update`; the worker checks the rules. */
  function setParent(id: string, parent: string | null): void {
    todos = todos.map((t) => (t.id === id ? { ...t, parentId: parent, updatedAt: Date.now() } : t))
    render()
    retriable(() => own(orca.plugin.request('todos.update', { id, parent })))
  }

  const drag = createDragController({
    reducedMotion,
    getTodos: () => todos,
    setTodos: (next) => { todos = next },
    findTodo,
    getUi: () => ui,
    itemOf,
    groupSlots,
    setParent,
    announce,
    sortedSaid,
    release,
    setLanding: (next) => { landing = next },
    addSettling: (key) => { settling.add(key) },
    uncap,
    render,
    tickDone,
    dropTick,
    moveRemote: (id, status, beforeId) => retriable(() => own(orca.plugin.request('todos.move', { id, status, beforeId }))),
    onIdle: () => liveTools.idle()
  })
  const endDrag = drag.endDrag
  const followDrag = drag.followDrag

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
      loaders.invalidateEffort()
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
        const say = viewsCtrl.takeFollowSay()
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
      if (!drag.isDragging()) drawSections()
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
    projSettings.applyPrefs({ notes, notify, reports, cli, resume, tick, gate, review })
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
        projSettings.setCliCommand(typeof command === 'string' ? command : null)
        render()
      },
      () => undefined
    )
    void loadRuns().catch(() => undefined)
    // Read once at the start, so an open note can offer its agent buttons before any to-do is opened.
    void orca.plugin.request('workspaces.list').then(
      (result) => {
        loaders.setKnownList(parseWorkspaces(result))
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
