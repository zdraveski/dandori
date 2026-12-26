// View navigation, history transitions, focus restoration, search toggle, and to-do duplication.
import { localDay } from '../../due'
import type { Todo } from '../../model'
import { exitGhost, tokens } from '../flip'
import { focusClass, holdFocus, leaveField, refocusOr, viewFocus, type FocusMark } from '../focus'
import { back, canBack, canForward, current, currentId, forward, LIST, previous, prune, push, replace, startHistory, type Entry, type History, type Page } from '../history'
import type { NotesNav } from '../notes'
import type { Span } from '../report'
import type { Direction } from '../swipe'
import type { createAgentRetryController } from './agent-retry'
import type { createClickRouter } from './click-router'
import type { createDetailsFieldsController } from './details-fields'
import type { createDetailsLoadersController } from './details-loaders'
import type { createDetailsViewController } from './details-view'
import type { Mode } from './parsers'
import type { createProjectsSettingsController } from './projects-settings'

export type NavigationDeps = {
  mode: Mode
  notes?: NotesNav
  orca: typeof globalThis.orca
  detailsView: HTMLElement
  listView: HTMLElement | null
  scrim: HTMLElement | null
  searchRow: HTMLElement
  searchInput: HTMLInputElement
  reducedMotion: MediaQueryList
  getDetailsFields: () => ReturnType<typeof createDetailsFieldsController>
  getLoaders: () => ReturnType<typeof createDetailsLoadersController>
  getProjSettings: () => ReturnType<typeof createProjectsSettingsController>
  getDetailsView: () => ReturnType<typeof createDetailsViewController>
  getAgentRetry: () => ReturnType<typeof createAgentRetryController>
  getClickRouter: () => ReturnType<typeof createClickRouter>
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  findTodo: (id: string | null | undefined) => Todo | undefined
  setQuery: (q: string) => void
  clearMenu: () => void
  clearConfirms: () => void
  isOpenFailed: () => boolean
  showError: (message: string | null) => void
  cancelSwipe: () => void
  endDrag: () => void
  clearDefaultFolderSaved: () => void
  loadWorkspaces: () => void
  loadRepos: () => void
  itemOf: (id: string) => HTMLElement | null
  uncap: (id: string) => boolean
  monthOf: (at: number) => string
  getReport: () => { span: Span; offset: number }
  setReport: (next: { span: Span; offset: number }) => void
  setCalendar: (next: { month: string; day: string | null }) => void
  render: (typing?: boolean) => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  announce: (text: string) => void
}

export function createNavigationController(deps: NavigationDeps) {
  const {
    mode,
    notes,
    orca,
    detailsView,
    listView,
    scrim,
    searchRow,
    searchInput,
    reducedMotion,
    getDetailsFields,
    getLoaders,
    getProjSettings,
    getDetailsView,
    getAgentRetry,
    getClickRouter,
    getTodos,
    setTodos,
    findTodo,
    setQuery,
    clearMenu,
    clearConfirms,
    isOpenFailed,
    showError,
    cancelSwipe,
    endDrag,
    clearDefaultFolderSaved,
    loadWorkspaces,
    loadRepos,
    itemOf,
    uncap,
    monthOf,
    getReport,
    setReport,
    setCalendar,
    render,
    run,
    announce
  } = deps

  let history: History = startHistory()
  /** The open to-do, mirrored from `history` when a view changes. */
  let selectedId: string | null = null
  /** True while `showNext` flushes the focused field before changing views; its blur must not redraw the view it is leaving. */
  let leavingView = false
  /** The row opened from the list, so Back shows it even if the list grew past its cap. */
  let backRow: string | null = null
  let searching = false
  let searchFrame = 0
  /** The label whose colour palette is open in the details. */
  let paletteTag: string | null = null
  const duplicatingIds = new Set<string>()
  /** Where the list was scrolled when another view took its place. */
  let listScroll: number[] = []

  /** The page on show, or null when showing the list or a to-do. */
  const page = (): Page | null => {
    const here = current(history)
    return here.kind === 'list' || here.kind === 'details' ? null : here.kind
  }

  function openSearch(open: boolean): void {
    if (!open && searching) exitGhost(searchRow, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(0.98)' }])
    searching = open
    if (!open) {
      setQuery('')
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

  /** Shows the current view of `next`; `direction` animates the change. */
  function navigate(next: History, direction?: Direction): void {
    const from = viewKey(current(history))
    const to = viewKey(current(next))
    // Focus in the Notes pane stays there: only the to-dos pane's focus moves with its views.
    const inNotes = notes?.pane.contains(document.activeElement) === true
    if (to !== from && !inNotes) moveFocus(from, to, getDetailsView().getGuideSection(), () => showNext(next, from, to, direction), direction === 'back')
    else showNext(next, from, to, direction)
  }

  /** `navigate` without the focus: takes `next` as the history and draws its view, `from` and `to` its view keys before and after. */
  function showNext(next: History, from: string, to: string, direction?: Direction): void {
    const openFailed = isOpenFailed()
    const detailsFields = getDetailsFields()
    const loaders = getLoaders()
    const projSettings = getProjSettings()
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
      if (detailsFields.getEditing()) detailsFields.saveEditor()
      loaders.resetOnNavigate(to)
      selectedId = id
      clearMenu()
      paletteTag = null
      detailsFields.clearEditing()
      clearConfirms()
      getAgentRetry().clearConfirmingRetry()
      projSettings.resetOnNavigate(to)
      getDetailsView().clearShownFile()
      getClickRouter().clearConfirmingStop()
      if (to !== 'settings') {
        clearDefaultFolderSaved()
        projSettings.leaveSettings()
      }
      if (id) loadWorkspaces()
      if (to === 'projects' || to === 'connect') loadRepos()
    }
    // The closing drawer and scrim are hidden by `render`; copies of them slide away.
    const closing = from !== 'list' && to === 'list'
    const ghosts = mode === 'board' && direction && closing ? [detailsView, scrim].flatMap((el) => (el ? [ghost(el)] : [])) : []
    // The Guide opened on a section goes to that section.
    const toSection = getDetailsView().getGuideSection() !== null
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
    const loaders = getLoaders()
    const detailsFields = getDetailsFields()
    const load = loaders.getAgentLoads()
    if (open && detailsFields.getEditing()) detailsFields.saveEditor()
    render()
    run(
      orca.plugin
        .request('todos.duplicate', { id })
        .then((answer) => {
          const copy = answer as Todo | null
          if (!copy?.id) return
          if (!findTodo(copy.id)) setTodos([...getTodos(), copy])
          announce(`Duplicated: ${copy.title}`)
          if (open && load === loaders.getAgentLoads() && selectedId === id && page() === null) openDetails(copy.id)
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
    const detailsFields = getDetailsFields()
    if (detailsFields.getEditing()) detailsFields.saveEditor()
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
    if (kind === 'connect') getProjSettings().openConnect(arg ?? null)
    if (kind === 'guide') getDetailsView().setGuideSection(arg ?? null)
    if (kind === 'report') setReport({ ...getReport(), offset: 0 })
    if (kind === 'calendar') setCalendar({ month: monthOf(Date.now()), day: localDay(Date.now()) })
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

  /** A label's colour palette closed by a swatch or Esc: focus goes back to its label, not to the page. */
  function closePalette(): void {
    const tag = paletteTag
    paletteTag = null
    render()
    if (tag) detailsView.querySelector<HTMLElement>(`#d-labels [data-action="tag-palette"][data-tag="${CSS.escape(tag)}"]`)?.focus()
  }

  function scheduleSearchRender(): void {
    if (searchFrame) return
    searchFrame = requestAnimationFrame(() => {
      searchFrame = 0
      render(true)
    })
  }

  function pruneDeleted(): void {
    const pruned = prune(history, (id) => Boolean(findTodo(id)))
    if (pruned === history) return
    // The open to-do was deleted (or undone): navigate to what `prune` kept, so the view closes.
    if (currentId(pruned) !== selectedId) {
      navigate(pruned)
      return
    }
    history = pruned
  }

  return {
    page,
    openSearch,
    searchCovered,
    showSearch,
    markOf,
    shownAll,
    keepFocus,
    navigate,
    ghost,
    openDetails,
    duplicate,
    stepTo,
    closeDetails,
    leaveDetails,
    openPage,
    leavePage,
    go,
    closePalette,
    scheduleSearchRender,
    pruneDeleted,
    duplicatingIds,
    getHistory: () => history,
    getSelectedId: () => selectedId,
    isLeavingView: () => leavingView,
    getSearching: () => searching,
    setSearching: (s: boolean) => { searching = s },
    getPaletteTag: () => paletteTag,
    setPaletteTag: (tag: string | null) => { paletteTag = tag },
    canGo: (direction: Direction) => (direction === 'back' ? canBack(history) : canForward(history))
  }
}
