// Saved Views controller: state, menu actions, apply/rename/delete/undo, and storage sync.
import { visibleTodos, type DueFilter, type Filter, type Narrow, type PriorityFilter, type Todo } from '../../model'
import type { Project } from '../../projects'
import { goneParts, parseViews, TODAY_VIEW, VIEWS_KEY, VIEWS_MAX, withoutGone, type SavedView, type ViewFilters } from '../../views'
import { oneAtATime, updatedFilters, viewInEffect, viewItems, viewNoteHtml, viewsMenuHtml, type ViewNote } from '../views-view'
import { pickScope, type MenuItem, type Ui } from '../view'

export type ViewsDeps = {
  orca: typeof globalThis.orca
  viewNoteBox: HTMLElement
  searchInput: HTMLInputElement
  getTodos: () => readonly Todo[]
  getProjects: () => readonly Project[]
  getUi: () => Ui
  getFilter: () => Filter
  getPriority: () => PriorityFilter
  setPriority: (p: PriorityFilter) => void
  getDue: () => DueFilter
  setDue: (d: DueFilter) => void
  getQuery: () => string
  setQuery: (q: string) => void
  getSearching: () => boolean
  setSearching: (s: boolean) => void
  openSearch: (open: boolean) => void
  isBoard: () => boolean
  narrow: () => Narrow
  scoped: () => Todo[]
  inTab: () => readonly Todo[]
  clearConfirms: () => void
  saveUi: (next: Partial<Ui>) => void
  getFocusKey: () => string | null | undefined
  getFollowedKey: () => string | null | undefined
  loadFollow: () => void
  loadOffers: () => void
  focusTrigger: (name: string) => void
  announce: (text: string) => void
  render: () => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
}

export type ViewsController = {
  getViews: () => SavedView[]
  getAppliedView: () => string
  getViewNote: () => ViewNote | null
  viewNow: () => ViewFilters
  viewInEffectNow: () => string
  menuItems: () => { items: MenuItem[]; current: string }
  menuHtml: (asBoard: boolean, open: boolean, active: number) => string
  noteHtml: () => string
  clearFollowSay: () => void
  takeFollowSay: () => (() => void) | null
  pickView: (value: string) => void
  applyView: (saved: SavedView) => void
  saveViewName: () => void
  closeViewNote: () => void
  undoViewDelete: () => void
  loadViews: () => Promise<void>
}

export function createViewsController(deps: ViewsDeps): ViewsController {
  const {
    orca,
    viewNoteBox,
    searchInput,
    getTodos,
    getProjects,
    getUi,
    getFilter,
    getPriority,
    setPriority,
    getDue,
    setDue,
    getQuery,
    setQuery,
    getSearching,
    setSearching,
    openSearch,
    isBoard,
    narrow,
    scoped,
    inTab,
    clearConfirms,
    saveUi,
    getFocusKey,
    getFollowedKey,
    loadFollow,
    loadOffers,
    focusTrigger,
    announce,
    render,
    run
  } = deps

  let views: SavedView[] = []
  /** The id of the view last applied or saved here: what Update, Rename and Delete act on. */
  let appliedView = ''
  let viewNote: ViewNote | null = null
  /** What a view applied before the followed workspace was listed still has to say; its filters stay until then. */
  let followSay: (() => void) | null = null
  const sendName = oneAtATime()
  const sendUndo = oneAtATime()
  const sendViewRemove = oneAtATime()

  /** The filters in effect, as a view keeps them. */
  const viewNow = (): ViewFilters => {
    const ui = getUi()
    return { filter: getFilter(), scope: ui.follow ? 'follow' : ui.scope, priority: getPriority(), due: getDue(), sort: ui.sort, query: getQuery() }
  }

  const viewInEffectNow = (): string => {
    const on = viewInEffect(views, viewNow(), appliedView, isBoard())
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
      run(orca.plugin.request('views.save', { id: mine.id, ...updatedFilters(mine, viewNow(), isBoard()) }), () => announce(`Updated view ${mine.name}.`))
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
    const gone = goneParts(saved, getTodos(), getProjects())
    const view = withoutGone(saved, gone)
    const missing = gone.length ? `${saved.name}: ${gone.join(', ')} not found.${view === saved ? '' : ' Showing all projects.'}` : ''
    appliedView = saved.id
    viewNote = missing ? { kind: 'text', text: missing } : null
    clearConfirms()
    setPriority(view.priority)
    setDue(view.due)
    if (view.query) {
      setSearching(true)
      setQuery(view.query)
      searchInput.value = view.query
    } else if (getSearching()) openSearch(false)
    saveUi({ ...pickScope(view.scope), filter: view.filter, sort: view.sort })
    const say = (): void => {
      const count = visibleTodos(scoped(), getFilter(), getQuery(), narrow()).length
      // Needs you leaves out an agent whose terminal is gone, as the list does.
      const shown = getFilter() === 'needs' ? visibleTodos(inTab(), 'needs', getQuery(), narrow()).length : count
      announce(`${missing ? `${missing} ` : ''}View ${saved.name}, ${shown} ${shown === 1 ? 'to-do' : 'to-dos'}.`)
    }
    // Following, but the open workspace is not listed yet: the count waits for its scope.
    const focusKey = getFocusKey()
    followSay = getUi().follow && (focusKey === undefined || getFollowedKey() !== focusKey) ? say : null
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

  return {
    getViews: () => views,
    getAppliedView: () => appliedView,
    getViewNote: () => viewNote,
    viewNow,
    viewInEffectNow,
    menuItems: () => ({ items: viewItems(views, viewNow(), appliedView, isBoard()), current: viewInEffectNow() }),
    menuHtml: (asBoard, open, active) => viewsMenuHtml(views, viewNow(), appliedView, asBoard, open, active),
    noteHtml: () => viewNoteHtml(viewNote),
    clearFollowSay: () => { followSay = null },
    takeFollowSay: () => {
      const say = followSay
      followSay = null
      return say
    },
    pickView,
    applyView,
    saveViewName,
    closeViewNote,
    undoViewDelete,
    loadViews
  }
}
