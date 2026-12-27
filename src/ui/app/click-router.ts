// Delegated click router and single-flight action guards for the panel and board UI.
import { AGENTS, shownAgents, startAgent, type AgentChoice } from '../../agent-choice'
import { AUTO_REVIEW_SETTING } from '../../auto-review'
import { CLI_SETTING } from '../../cli-setting'
import { GATE_SETTING } from '../../done-gate'
import { dueInput, isDate, localDay } from '../../due'
import {
  handoffText,
  isStatus,
  isTagColor,
  parsePatch,
  removeChecklistItem,
  todoMarkdown,
  toggleChecklistItem,
  unlinkSession,
  type BulkChange,
  type DueFilter,
  type Narrow,
  type PriorityFilter,
  type TagColor,
  type Todo
} from '../../model'
import { NOTES_SETTING } from '../../notes'
import { isConnected, type Project } from '../../projects'
import { QUEUE_RESUME_SETTING } from '../../queue-state'
import { fillReply } from '../../reply-chips'
import { REPORTS_SETTING } from '../../reports'
import { continuationText, type RetryAction } from '../../retry'
import { runLimit } from '../../run-state'
import { TEMPLATES_MAX, type Template } from '../../templates'
import type { Conflict } from '../../todofile'
import { withoutSuggestion, type Suggestion, type Suggestions } from '../../triage'
import { clearable, leftText } from '../bulk'
import { copyText } from '../clipboard'
import { arrive } from '../flip'
import { previous, type History, type Page } from '../history'
import { lineBox } from '../markdown'
import { removeItemWithText } from '../md-format'
import type { pendingDelete } from '../pending-delete'
import type { Span } from '../report'
import type { startSections } from '../sections'
import type { Direction } from '../swipe'
import { HEAD_MENU, PAGE_ROWS, parseUi, startsWorktree, type Layout, type Ui } from '../view'
import type { WaitChange } from '../wait-edit'
import type { createDetailsFieldsController } from './details-fields'
import type { createDetailsLoadersController } from './details-loaders'
import { loadCalendar, loadGuide, loadReport } from './lazy-pages'
import { element, fieldMenu, filterDeleteTargets, isMac, isTextField, TICK_SETTING, type Mode } from './parsers'
import type { createProjectsSettingsController } from './projects-settings'

export type ClickRouterDeps = {
  mode: Mode
  orca: typeof globalThis.orca
  head: HTMLElement
  board: HTMLElement
  detailsView: HTMLElement
  addInput: HTMLInputElement
  keysDialog: HTMLDialogElement | null
  reducedMotion: MediaQueryList
  projSettings: ReturnType<typeof createProjectsSettingsController>
  detailsFields: ReturnType<typeof createDetailsFieldsController>
  loaders: ReturnType<typeof createDetailsLoadersController>
  sections: ReturnType<typeof startSections> | null
  deletion: ReturnType<typeof pendingDelete>
  boardShut: Set<string>
  limits: Map<string, number>
  replyDrafts: Map<string, string>
  getConflicts: () => Record<string, Conflict>
  getMenu: () => { name: string; active: number } | null
  setMenu: (next: { name: string; active: number } | null) => void
  getPicked: () => Set<string> | null
  getUi: () => Ui
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  getProjects: () => Project[]
  getQuery: () => string
  getRetry: () => (() => void) | null
  getColors: () => Record<string, TagColor>
  setColors: (next: Record<string, TagColor>) => void
  getPaletteTag: () => string | null
  setPaletteTag: (tag: string | null) => void
  getSearching: () => boolean
  getFiltersOpen: () => boolean
  setFiltersOpen: (open: boolean) => void
  setPriority: (next: PriorityFilter) => void
  setDue: (next: DueFilter) => void
  setConfirmingClear: (on: boolean) => void
  setConfirmingDeleteAll: (on: boolean) => void
  setUndoHovered: (on: boolean) => void
  setUndoFocused: (on: boolean) => void
  getTriaged: () => Suggestions
  setTriaged: (next: Suggestions) => void
  getTemplates: () => Template[]
  getProblemsShown: () => boolean
  setProblemsShown: (on: boolean) => void
  getCalendar: () => { month: string; day: string | null }
  setCalendar: (next: { month: string; day: string | null }) => void
  getReport: () => { span: Span; offset: number }
  getReportDrawn: () => number
  getHistory: () => History
  getSelectedId: () => string | null
  findTodo: (id: string | null | undefined) => Todo | undefined
  selected: () => Todo | undefined
  scoped: () => Todo[]
  narrow: () => Narrow
  layoutNow: () => Layout
  groupsNow: () => readonly { key: string; items: readonly { t: Todo }[] }[]
  page: () => Page | null
  reviewerOf: (todo: Todo) => { choice: AgentChoice; chosen: boolean }
  openSteps: (id: string) => number
  searchCovered: () => boolean
  monthOf: (at: number) => string
  render: () => void
  drawSections: () => void
  saveUi: (next: Partial<Ui>) => void
  update: (id: string, patch: Record<string, string | null | string[]>, onFail?: () => void, onOk?: () => void) => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  retriable: (send: () => Promise<unknown>, then?: () => void, undo?: () => void, fallback?: string) => void
  own: (request: Promise<unknown>) => Promise<unknown>
  openIt: (what: string, request: Promise<unknown>) => void
  showError: (message: string | null) => void
  announce: (text: string) => void
  keepFocus: (target: HTMLElement, act: () => void, fallback?: string) => void
  shownAll: (selector: string) => HTMLElement[]
  focusTrigger: (name: string) => void
  focusStop: (button: 'stop-ask' | 'stop-cancel', key: string | undefined) => void
  departing: (selector: string, change: () => void) => void
  startPicking: (id?: string | null) => void
  pick: (id: string, range: boolean) => void
  pickAll: () => void
  leavePicking: () => void
  actOnPicked: (change: BulkChange, byKey: boolean) => void
  holdMany: (ids: string[], change: BulkChange, byKey: boolean, preMissing?: number, preChanged?: number) => void
  setPickedDate: (byKey: boolean) => void
  toggle: (todo: Todo, box: HTMLElement) => void
  dropWait: (change: WaitChange | null) => void
  duplicate: (id: string, open: boolean) => void
  stepTo: (id: string, direction: Direction) => void
  setParent: (id: string, parent: string | null) => void
  deleteTodo: (todo: Todo, byKey: boolean) => void
  hideUndo: () => void
  confirmDeleteModal: (title: string, body: string, confirmLabel: string, onConfirm: () => void) => void
  riskyDeleteCopy: (list: readonly Todo[]) => { title: string; body: string; label: string } | null
  cancelClear: () => void
  clearDueError: () => void
  clearRepeatError: (dropDraft: boolean) => void
  openField: (field: string | undefined, line: number | null) => void
  waitWordTick: (clicked: HTMLElement) => void
  openKeysDialog: (fromMenu?: string | null) => void
  showAdded: () => void
  openDetails: (id: string) => void
  closeDetails: () => void
  openPage: (kind: Page, arg?: string) => void
  leavePage: () => void
  go: (direction: Direction) => void
  openSearch: (open: boolean) => void
  showSearch: () => void
  closePalette: () => void
  loadColors: () => Promise<void>
  refresh: () => void
  saveViewName: () => void
  closeViewNote: () => void
  undoViewDelete: () => void
  toggleMenu: (name: string) => void
  pickMenu: (name: string, value: string, byKey?: boolean) => void
  makeFromAgent: (terminalId: string, byKey: boolean) => Promise<void>
  retryClick: (todo: Todo, action: RetryAction) => void
  saveTemplates: (next: Template[]) => void
  showPeriod: (span: Span, offset: number) => void
  reportView: (now?: number) => { todos: Todo[]; span: Span; offset: number; now: number; scope: string }
  connectGo: () => void
  connectOffers: () => void
  dismissOffers: () => void
  setSetting: ReturnType<typeof createProjectsSettingsController>['setSetting']
  exportData: () => void
  toggleRestore: () => void
  restoreData: () => void
  importTodoTxt: (project: string, file: string) => void
  copyConvert: () => void
  deleteProject: (name: string) => void
  closeProjectAsk: () => void
  openSafeExternal: (href: string | undefined) => void
}

export function createClickRouter(deps: ClickRouterDeps) {
  const {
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
    getConflicts,
    getMenu,
    setMenu,
    getPicked,
    getUi,
    getTodos,
    setTodos,
    getProjects,
    getQuery,
    getRetry,
    getColors,
    setColors,
    getPaletteTag,
    setPaletteTag,
    getSearching,
    getFiltersOpen,
    setFiltersOpen,
    setPriority,
    setDue,
    setConfirmingClear,
    setConfirmingDeleteAll,
    setUndoHovered,
    setUndoFocused,
    getTriaged,
    setTriaged,
    getTemplates,
    getProblemsShown,
    setProblemsShown,
    getCalendar,
    setCalendar,
    getReport,
    getReportDrawn,
    getHistory,
    getSelectedId,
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
    focusTrigger,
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
    setParent,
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
    saveViewName,
    closeViewNote,
    undoViewDelete,
    toggleMenu,
    pickMenu,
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
    openSafeExternal
  } = deps

  /** The to-dos whose agent is being started: each holds back its own Start only. */
  const startingIds = new Set<string>()
  /** The to-dos whose reply, and the checklist lines whose sub-issue, are being sent. */
  const replying = new Set<string>()
  const promotions = new Set<string>()
  const stoppingKeys = new Set<string>()
  const stoppingRuns = new Set<string>()
  const makingList = new Set<string>()
  let queueBusy: 'start' | 'pause' | null = null
  let splittingId: string | null = null
  let reviewingId: string | null = null
  /** The session whose Stop asks first: closing its terminal cannot be taken back. */
  let confirmingStop: { id: string; key: string } | null = null
  let fleshingId: string | null = null
  let triagingId: string | null = null
  /** What the Run steps confirm line asks for; it goes when what it names changes. */
  let confirmingRun: { id: string; agent: string; workspaceId: string; limit: number } | null = null
  let runningAsk: string | null = null

  const startWorkspace = (): string | null => loaders.startWorkspace()
  const loadRunning = (): void => loaders.loadRunning()
  const loadEvidence = (id: string, stamp: string, opts?: { refresh?: boolean; includePr?: boolean; redraw?: boolean }): void => loaders.loadEvidence(id, stamp, opts)
  const say = (text: string, error: boolean): void => loaders.say(text, error)
  const flashCopied = (what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report', ok: boolean): void => loaders.flashCopied(what, ok)
  const fileFor = (todo: Todo) => loaders.fileFor(todo)
  const moveToFile = (todo: Todo): void => loaders.moveToFile(todo)

  document.addEventListener('click', (event) => {
    // A second click on the line whose tick waits is a double-click: it edits, it does not tick. A click on another line leaves that tick be.
    detailsFields.cancelWordTickOnDblClick(event)
    // A click outside an open header menu closes it.
    const inMenu = event.target instanceof Element && event.target.closest('.menu, .menu-list')
    const openMenu = getMenu()
    if (openMenu && !fieldMenu(openMenu.name) && !inMenu) {
      setMenu(null)
      render()
    }
    // Ctrl, Cmd or Shift+click on a row or card (not on its status, priority or links) starts selecting with it.
    if (!getPicked() && (event.shiftKey || (isMac ? event.metaKey : event.ctrlKey)) && event.target instanceof Element) {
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
    const ui = getUi()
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
            projSettings.toggleAgentsOpen()
            render()
          })
          if (projSettings.getAgentsOpen()) arrive(detailsView.querySelector('.agent-picks'))
        })
        break
      case 'toggle-agent': {
        const pickedAgent = target.dataset.value
        const shown = ui.agents ?? AGENTS
        const left = shown.some((a) => a === pickedAgent) ? shown.filter((a) => a !== pickedAgent) : [...shown, pickedAgent]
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
        const again = getRetry()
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
        setUndoHovered(false)
        setUndoFocused(false)
        deletion.resume()
        hideUndo()
        const targetEl = !detailsView.hidden
          ? detailsView.querySelector<HTMLElement>('#d-title, [data-action="close"]') ?? detailsView
          : document.querySelector<HTMLElement>(!board.hidden ? '#board .card .card-open' : '#list .row .title') ?? addInput
        targetEl.focus()
        break
      }
      case 'filters-toggle':
        setFiltersOpen(!getFiltersOpen())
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
        loaders.retryActivity()
        break
      }
      case 'report-effort-retry': {
        if (page() !== 'report') break
        loaders.retryReportEffort()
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
        if (getMenu() && target.closest('.menu-foot')) {
          setMenu(null)
          render()
        }
        openSafeExternal(target.dataset.href)
        break
      case 'tag-palette':
        setPaletteTag(getPaletteTag() === target.dataset.tag ? null : (target.dataset.tag ?? null))
        render()
        break
      case 'tag-color': {
        const tag = target.dataset.tag
        if (tag && isTagColor(value)) {
          setColors({ ...getColors(), [tag]: value })
          retriable(() => orca.plugin.request('tags.setColor', { tag, color: value }), undefined, () => void loadColors()) // refused: show the saved colours again
        } else if (tag && value === '') {
          // Clear colour: the label goes back to the colour its name gives it.
          setColors(Object.fromEntries(Object.entries(getColors()).filter(([name]) => name !== tag)))
          retriable(() => orca.plugin.request('tags.setColor', { tag, color: null }), undefined, () => void loadColors())
        }
        closePalette()
        break
      }
      case 'tag-remove': {
        const tag = target.dataset.tag
        if (getPaletteTag() === tag) setPaletteTag(null)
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
        setPriority('any')
        setDue('any')
        saveUi({ filter: 'waiting' })
        document.querySelector<HTMLElement>('#tab-waiting')?.focus()
        break
      case 'clear': {
        const query = getQuery()
        const projects = getProjects()
        const doneList = clearable(scoped(), query, narrow())
        const hasConnected = doneList.some((t) => Boolean(t.project && projects.some((p) => p.name.toLowerCase() === t.project!.toLowerCase() && isConnected(p))))
        if (layoutNow() === 'board' && hasConnected) {
          const risk = riskyDeleteCopy(doneList)
          if (risk) {
            const snapshot = new Map(doneList.map((t) => [t.id, t.updatedAt]))
            const byKey = event.detail === 0
            confirmDeleteModal(risk.title, risk.body, risk.label, () => {
              const eligible = new Set(clearable(scoped(), query, narrow()).map((t) => t.id))
              const { kept, missing, changed } = filterDeleteTargets(snapshot, getTodos(), eligible)
              if (kept.length) holdMany(kept, { delete: true }, byKey, missing, changed)
              else if (missing || changed) showError(leftText({ delete: true }, missing, changed, 0))
            })
            break
          }
        }
        setConfirmingDeleteAll(false)
        setConfirmingClear(true)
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
        const ids = clearable(scoped(), getQuery(), narrow()).map((t) => t.id)
        setConfirmingClear(false)
        if (ids.length) holdMany(ids, { delete: true }, event.detail === 0)
        else render()
        break
      }
      case 'delete-none':
        setConfirmingClear(false)
        setConfirmingDeleteAll(true)
        render()
        // As Clear done: the question takes focus on Cancel, and Cancel gives it back.
        document.querySelector<HTMLElement>('[data-action="delete-none-cancel"]')?.focus()
        break
      case 'delete-none-cancel':
        setConfirmingDeleteAll(false)
        render()
        document.querySelector<HTMLElement>('[data-action="delete-none"]')?.focus()
        break
      case 'delete-none-confirm': {
        const ids = getTodos().filter((t) => !t.project).map((t) => t.id)
        setConfirmingDeleteAll(false)
        if (ids.length) holdMany(ids, { delete: true }, event.detail === 0)
        else render()
        break
      }
      case 'search':
        // A search left open behind a to-do is shown, not closed.
        if (searchCovered()) showSearch()
        else openSearch(!getSearching())
        break
      case 'clear-priority':
        setPriority('any')
        setDue('any')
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
        const next = unlinkSession(getTodos(), todo.id, key, Date.now())
        if (next) {
          setTodos(next.todos)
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
      case 'worktree-toggle':
        loaders.toggleWorktree()
        break
      case 'session-start': {
        const workspaceId = startWorkspace()
        const fresh = startsWorktree(loaders.getFolderInfo()?.worktree)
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
        if (!todo || !workspaceId || !projSettings.isReportsEnabled() || startsWorktree(loaders.getFolderInfo()?.worktree) || splittingId) break
        const load = loaders.getAgentLoads()
        const name = todo.ref || todo.title
        splittingId = todo.id
        render()
        run(
          orca.plugin.request('todos.split', { id: todo.id, workspaceId, agent: ui.agent }).finally(() => {
            splittingId = null
            render()
          }),
          () => load === loaders.getAgentLoads() && say(`Agent is splitting ${name}`, false),
          undefined,
          'Could not split the to-do.'
        )
        break
      }
      case 'session-review': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !projSettings.isReportsEnabled() || startsWorktree(loaders.getFolderInfo()?.worktree) || reviewingId) break
        const load = loaders.getAgentLoads()
        const name = todo.ref || todo.title
        reviewingId = todo.id
        render()
        run(
          orca.plugin.request('todos.review', { id: todo.id, workspaceId, agent: reviewerOf(todo).choice.agent ?? ui.agent }).finally(() => {
            reviewingId = null
            render()
          }),
          () => load === loaders.getAgentLoads() && say(`Agent is reviewing ${name}`, false),
          undefined,
          'Could not start the review.'
        )
        break
      }
      case 'session-triage': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !projSettings.isReportsEnabled() || startsWorktree(loaders.getFolderInfo()?.worktree) || triagingId) break
        const load = loaders.getAgentLoads()
        const name = todo.ref || todo.title
        triagingId = todo.id
        render()
        run(
          orca.plugin.request('todos.triage', { id: todo.id, workspaceId, agent: ui.agent }).finally(() => {
            triagingId = null
            render()
          }),
          () => load === loaders.getAgentLoads() && say(`Agent is triaging ${name}`, false),
          undefined,
          'Could not triage the to-do.'
        )
        break
      }
      // Accept applies one suggestion as you would by hand, then drops it; Dismiss only drops it.
      case 'suggest-accept':
      case 'suggest-dismiss': {
        const { field, value: sugVal } = target.dataset
        const sugTodo = todo ?? findTodo(target.dataset.id ?? '')
        if (!sugTodo || (field !== 'priority' && field !== 'tag' && field !== 'project') || !sugVal) break
        if (target.dataset.action === 'suggest-accept') {
          const patch: Record<string, string | string[]> = field === 'priority' ? { priority: sugVal } : field === 'project' ? { project: sugVal } : { tags: [...sugTodo.tags, sugVal] }
          // A change the panel would refuse leaves the suggestion where it is, with the error shown.
          const refused = parsePatch(patch)
          if (typeof refused === 'string') {
            showError(refused)
            break
          }
          if (field !== 'tag' || !sugTodo.tags.includes(sugVal)) update(sugTodo.id, patch)
        }
        setTriaged(withoutSuggestion(getTriaged(), sugTodo.id, { field, value: sugVal } as Suggestion))
        render()
        run(orca.plugin.request('triage.dismiss', { id: sugTodo.id, field, value: sugVal }))
        break
      }
      case 'session-flesh': {
        const workspaceId = startWorkspace()
        if (!todo || !workspaceId || !projSettings.isReportsEnabled() || startsWorktree(loaders.getFolderInfo()?.worktree) || fleshingId) break
        const load = loaders.getAgentLoads()
        const name = todo.ref || todo.title
        fleshingId = todo.id
        render()
        run(
          orca.plugin.request('todos.flesh', { id: todo.id, workspaceId, agent: ui.agent }).finally(() => {
            fleshingId = null
            render()
          }),
          () => load === loaders.getAgentLoads() && say(`Agent is fleshing out ${name}`, false),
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
        if (!todo || !workspaceId || !projSettings.isReportsEnabled() || startsWorktree(loaders.getFolderInfo()?.worktree) || runningAsk) break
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
        const others = getTemplates().filter((t) => t.name !== name)
        if (!text) showError('Write the prompt first.')
        else if (others.length >= TEMPLATES_MAX) showError(`You have ${TEMPLATES_MAX} templates, the most there can be. Delete one first.`)
        else saveTemplates([...others, { name, text }])
        break
      }
      case 'template-delete': {
        const name = detailsView.querySelector<HTMLInputElement>('#d-template-name')?.value.trim() || detailsView.querySelector<HTMLSelectElement>('#d-template')?.value
        if (name) saveTemplates(getTemplates().filter((t) => t.name !== name))
        break
      }
      case 'reply-chip': {
        // Fills the box and leaves the sending to the user.
        const box = detailsView.querySelector<HTMLTextAreaElement>('#d-reply-text')
        if (!box || !value) break
        box.value = fillReply(box.value, value, box.maxLength > 0 ? box.maxLength : undefined)
        const openId = getSelectedId()
        if (openId) replyDrafts.set(openId, box.value)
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
          if (previous(getHistory())) go('back')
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
        if (value)
          void loadGuide(true).then(
            (g) => g.guideJump((selector) => detailsView.querySelector<HTMLElement>(selector), value, reducedMotion.matches),
            () => announce('Could not load the guide.')
          )
        break
      case 'lazy-retry':
        if (value === 'guide') void loadGuide(true).then(() => render(), () => render())
        else if (value === 'calendar') void loadCalendar(true).then(() => render(), () => render())
        else if (value === 'report') void loadReport(true).then(() => render(), () => render())
        render()
        break
      case 'guide-files':
        openPage('guide', 'files')
        break
      case 'connect-go':
        connectGo()
        break
      case 'connect-retry':
        projSettings.retryFolderScan()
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
        setProblemsShown(!getProblemsShown())
        render()
        break
      case 'problem-open':
        if (target.dataset.tag && value) openIt(value, orca.plugin.request('files.open', { project: target.dataset.tag, file: value }))
        break
      case 'conflict-mine':
      case 'conflict-file':
        if (!todo) break
        // Gone at once; the storage echo brings the to-do as resolved.
        delete getConflicts()[todo.id]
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
        const openTodo = selected()
        const evFor = loaders.getEvidenceFor()
        const evState = loaders.getEvidenceState()
        if (!openTodo || openTodo.status !== 'review' || !evFor || evState?.busy) break
        loadEvidence(openTodo.id, evFor, { refresh: true, includePr: evState?.data?.prChecked === true, redraw: true })
        break
      }
      case 'evidence-pr': {
        const openTodo = selected()
        const evFor = loaders.getEvidenceFor()
        const evState = loaders.getEvidenceState()
        if (!openTodo || openTodo.status !== 'review' || !evFor || evState?.busy) break
        loadEvidence(openTodo.id, evFor, { refresh: true, includePr: true, redraw: true })
        break
      }
      case 'set-notes':
        setSetting(NOTES_SETTING, !projSettings.isNotesEnabled())
        break
      case 'set-notify':
        projSettings.toggleNotify()
        break
      case 'test-notify':
        projSettings.testNotify()
        break
      case 'set-reports':
        setSetting(REPORTS_SETTING, !projSettings.isReportsEnabled())
        break
      case 'set-resume':
        setSetting(QUEUE_RESUME_SETTING, !projSettings.isResumeEnabled())
        break
      case 'set-cli':
        setSetting(CLI_SETTING, !projSettings.isCliEnabled())
        break
      // An unavailable switch turns nothing.
      case 'set-tick':
        if (target.getAttribute('aria-disabled') !== 'true') setSetting(TICK_SETTING, !projSettings.isTickEnabled())
        break
      case 'set-gate':
        if (target.getAttribute('aria-disabled') !== 'true') setSetting(GATE_SETTING, !projSettings.isGateEnabled())
        break
      case 'set-review':
        if (target.getAttribute('aria-disabled') !== 'true') setSetting(AUTO_REVIEW_SETTING, !projSettings.isReviewEnabled())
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
        projSettings.toggleProblems(key)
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
        projSettings.startNewProject()
        break
      case 'project-color':
        projSettings.applyProjectColor(target.dataset.tag, value)
        break
      case 'project-delete':
        if (target.dataset.tag) deleteProject(target.dataset.tag)
        break
      case 'project-delete-cancel':
        closeProjectAsk()
        break
      case 'calendar-step': {
        const step = Number(value) < 0 ? -1 : 1
        void loadCalendar().then(
          (c) => {
            const month = c.shiftMonth(getCalendar().month, step)
            setCalendar({ month, day: null })
            render()
            announce(`${c.monthName(month)}.`)
          },
          () => announce('Could not load the calendar.')
        )
        break
      }
      case 'calendar-day': {
        const day = typeof value === 'string' && isDate(value) ? value : null
        const prev = getCalendar()
        const before = prev.month
        // A day of the month next to this one moves the page to that month.
        const nextCal = { month: day ? day.slice(0, 7) : prev.month, day: day === prev.day ? null : day }
        setCalendar(nextCal)
        render()
        if (nextCal.month !== before) {
          // The button pressed keeps its place in the grid and now stands for another date: focus goes with the day picked.
          detailsView.querySelector<HTMLElement>(`[data-action="calendar-day"][data-value="${day}"]`)?.focus({ preventScroll: true })
          const m = nextCal.month
          void loadCalendar().then(
            (c) => announce(`${c.monthName(m)}.`),
            () => undefined
          )
        }
        break
      }
      case 'calendar-today': {
        const today = localDay(Date.now())
        const nextCal = { month: monthOf(Date.now()), day: today }
        setCalendar(nextCal)
        render()
        const m = nextCal.month
        void loadCalendar().then(
          (c) => announce(`${c.monthName(m)}, ${c.dayName(today)}.`),
          () => undefined
        )
        break
      }
      case 'report-span':
        if (value !== getReport().span) showPeriod(value === 'week' ? 'week' : 'day', 0)
        break
      case 'report-step': {
        const cur = getReport()
        const offset = cur.offset + Number(value)
        if (offset <= 0) showPeriod(cur.span, offset)
        break
      }
      case 'report-copy': {
        const v = reportView(getReportDrawn())
        void loadReport(true)
          .then((r) => copyText(r.reportMarkdown(v.todos, v.span, v.offset, v.now, v.scope, loaders.getReportEffort())))
          .then(
            (ok) => {
              flashCopied('report', ok)
              announce(ok ? 'Report copied.' : 'Could not copy the report.')
            },
            () => {
              flashCopied('report', false)
              announce('Could not copy the report.')
            }
          )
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
        void loadGuide(true)
          .then((g) => copyText(g.agentBrief(projSettings.isCliEnabled() ? projSettings.getCliCommand() : null)))
          .then(
            (ok) => {
              flashCopied('brief', ok)
              announce(ok ? 'Instructions copied.' : 'Could not copy the instructions.')
            },
            () => {
              flashCopied('brief', false)
              announce('Could not copy the instructions.')
            }
          )
        break
      case 'copy-markdown':
        if (current) void copyText(todoMarkdown(current, getTodos())).then((ok) => say(ok ? 'Copied as Markdown' : 'Could not copy the to-do.', !ok))
        break
      case 'copy-handoff':
        if (current) {
          void fileFor(current)
            .then((file) => copyText(handoffText(current, file?.path ?? null, getTodos(), continuationText(current, { workspaceId: null }, Date.now()))))
            .then((ok) => {
              flashCopied('handoff', ok)
              announce(ok ? 'Copied for agent.' : 'Could not copy for the agent.')
            })
        }
        break
    }
  })

  function toggleQueue(running: boolean): void {
    if (queueBusy) return
    const req = running ? 'queue.pause' : 'queue.start'
    queueBusy = running ? 'pause' : 'start'
    render()
    run(
      orca.plugin.request(req, {}).finally(() => {
        queueBusy = null
        render()
      }),
      undefined,
      undefined,
      running ? 'Could not pause the queue.' : 'Could not start the queue.'
    )
  }

  return {
    startingIds,
    replying,
    promotions,
    stoppingKeys,
    stoppingRuns,
    makingList,
    toggleQueue,
    getQueueBusy: () => queueBusy,
    getSplittingId: () => splittingId,
    getReviewingId: () => reviewingId,
    getFleshingId: () => fleshingId,
    getTriagingId: () => triagingId,
    getConfirmingStop: () => confirmingStop,
    clearConfirmingStop: () => { confirmingStop = null },
    getConfirmingRun: () => confirmingRun,
    clearConfirmingRun: () => { confirmingRun = null },
    getRunningAsk: () => runningAsk
  }
}
