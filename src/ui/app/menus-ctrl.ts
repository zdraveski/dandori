// Menu positioning, keyboard navigation, row/card actions, snooze, row-level Start, and right-click context menus.
import { dueInput, snoozeTimes } from '../../due'
import { isStatus, needsYou, STATUS_NAME, todoMarkdown, updateTodo, type DueFilter, type PriorityFilter, type Todo } from '../../model'
import { copyText } from '../clipboard'
import { inMenu } from '../focus'
import type { Page } from '../history'
import {
  agentName,
  canWorktree,
  CONNECT_AGENT,
  CONNECT_FOLDER,
  CONNECT_PROJECT,
  CONNECT_REPO,
  CONVERT_MENU,
  FOLLOW_WORKSPACE,
  HEAD_MENU,
  MANAGE_PROJECTS,
  parseUi,
  pickScope,
  PRIORITY_NAME,
  rowActionsMenu,
  rowPriorityMenu,
  startsWorktree,
  toggleTerm,
  waitWhen,
  type MenuItem,
  type Ui
} from '../view'
import type { WaitChange } from '../wait-edit'
import type { CommandPaletteController } from './command-palette'
import { fieldMenu, isTyping, parseFolder, parsePriority, parseWorkspaces, shortDayName } from './parsers'

export type MenusDeps = {
  orca: typeof globalThis.orca
  detailsView: HTMLElement
  board: HTMLElement
  addInput: HTMLInputElement
  searchInput: HTMLInputElement
  commandPalette: CommandPaletteController
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  findTodo: (id: string | null | undefined) => Todo | undefined
  getSelected: () => Todo | undefined
  getUi: () => Ui
  getMenu: () => { name: string; active: number } | null
  setMenu: (next: { name: string; active: number } | null) => void
  getPicked: () => Set<string> | null
  menuOf: (name: string) => { items: MenuItem[]; current: string }
  shownAll: (selector: string) => HTMLElement[]
  clearRepoMenu: () => void
  loadRecent: () => void
  loadRunning: () => void
  render: () => void
  openPage: (kind: Page, arg?: string) => void
  pickView: (value: string) => void
  pickBulk: (name: string, value: string, byKey: boolean) => void
  pickProject: (name: string, value: string) => void
  sendConvert: (value: string) => void
  openKeysDialog: (fromMenu?: string | null) => void
  refresh: () => void
  saveUi: (next: Partial<Ui>) => void
  pickConnect: (name: string, value: string) => void
  setParent: (id: string, parent: string | null) => void
  saveWait: (change: WaitChange | null) => void
  projectInput: () => HTMLInputElement | null
  saveProject: (field: HTMLInputElement) => void
  clearConfirms: () => void
  setPriority: (p: PriorityFilter) => void
  setDue: (d: DueFilter) => void
  clearFollowSay: () => void
  loadFollow: () => void
  loadOffers: () => void
  getQuery: () => string
  setQuery: (q: string) => void
  setSearching: (s: boolean) => void
  setReviewPick: (todoId: string, agent: string) => void
  setRetryPick: (todoId: string, agent: string) => void
  startWorkspace: () => string | null
  setStartIn: (ws: string) => void
  clearRecent: () => void
  send: (todo: Todo, terminalId: string) => void
  update: (id: string, patch: Record<string, string | null | string[]>) => void
  announce: (text: string) => void
  moveRowStep: (id: string, step: -1 | 1) => boolean
  duplicate: (id: string, open: boolean) => void
  deleteTodo: (todo: Todo, byKey: boolean) => void
  retriable: (send: () => Promise<unknown>) => void
  own: (req: Promise<unknown>) => Promise<unknown>
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  showError: (message: string | null) => void
  showFailure: (error: unknown, fallback: string) => void
  startingIds: Set<string>
}

export function createMenusController(deps: MenusDeps) {
  const {
    orca,
    detailsView,
    board,
    addInput,
    searchInput,
    commandPalette,
    getTodos,
    setTodos,
    findTodo,
    getSelected,
    getUi,
    getMenu,
    setMenu,
    getPicked,
    menuOf,
    shownAll,
    clearRepoMenu,
    loadRecent,
    loadRunning,
    render,
    openPage,
    pickView,
    pickBulk,
    pickProject,
    sendConvert,
    openKeysDialog,
    refresh,
    saveUi,
    pickConnect,
    setParent,
    saveWait,
    projectInput,
    saveProject,
    clearConfirms,
    setPriority,
    setDue,
    clearFollowSay,
    loadFollow,
    loadOffers,
    getQuery,
    setQuery,
    setSearching,
    setReviewPick,
    setRetryPick,
    startWorkspace,
    setStartIn,
    clearRecent,
    send,
    update,
    announce,
    moveRowStep,
    duplicate,
    deleteTodo,
    retriable,
    own,
    run,
    showError,
    showFailure,
    startingIds
  } = deps

  /** Where the right-click was that opened the menu `name`. */
  let menuAt: { name: string; x: number; y: number } | null = null

  /**
   * An Agent actions item presses the button its action had, so each keeps its own checks and words. The two that pick from a
   * list open that list under the menu.
   */
  function pickAgentAction(value: string): void {
    if (value === 'send-session' || value === 'link-session') return toggleMenu(value)
    const todo = getSelected()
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
    if (getMenu()?.name === name) {
      setMenu(null)
    } else {
      clearRepoMenu()
      const { items, current } = menuOf(name)
      setMenu({ name, active: items.findIndex((i) => i.value === current) })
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
    const menu = getMenu()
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
    const list = getMenu() ? shownAll('.menu-list:not(.is-closing)')[0] ?? null : null
    if (!list) return
    list.scrollIntoView({ block: 'nearest' })
    // The entrance starts raised and small, so that scroll can stop short of the end: again once it has landed.
    void Promise.allSettled(list.getAnimations().map((a) => a.finished)).then(() => {
      if (list.isConnected && !list.classList.contains('is-closing')) list.scrollIntoView({ block: 'nearest' })
    })
  }

  function pickMenu(name: string, value: string, byKey = false): void {
    const ui = getUi()
    setMenu(null)
    if (name === 'views') return pickView(value)
    if (name.startsWith('pick:')) return pickBulk(name, value, byKey)
    if (name.startsWith('proj:')) return pickProject(name, value)
    if (name === CONVERT_MENU) return sendConvert(value)
    if (name === 'agent-actions') return pickAgentAction(value)
    if (name === HEAD_MENU && value === 'palette') {
      render()
      return commandPalette.open(HEAD_MENU)
    }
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
      const todo = getSelected()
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
      detailsView.querySelector<HTMLElement>(getSelected()?.wait?.by === value ? '#d-wait-by .parent-link' : '#d-wait-for')?.focus()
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
      clearConfirms()
      // A new focus starts unfiltered.
      setPriority('any')
      setDue('any')
      clearFollowSay()
      saveUi(pickScope(value))
      loadFollow()
      loadOffers()
    } else if (name === 'priority') {
      setPriority(parsePriority(value))
    } else if (name === 'sort' && value?.startsWith('group:')) {
      saveUi({ group: value === 'group:project' ? 'project' : 'status' })
    } else if (name === 'sort') {
      saveUi({ sort: parseUi({ sort: value }).sort })
    } else if (name === 'due-filter') {
      setDue(value === 'overdue' || value === 'today' || value === 'week' ? value : 'any')
    } else if (name === 'terms' && value) {
      // A search word: the search row shows it, and the same pick takes it out.
      const nextQuery = toggleTerm(getQuery(), value)
      setQuery(nextQuery)
      searchInput.value = nextQuery
      if (nextQuery) setSearching(true)
    } else if (name === 'reviewer') {
      const todo = getSelected()
      if (todo && value) setReviewPick(todo.id, value)
    } else if (name === 'retry-agent') {
      const todo = getSelected()
      if (todo && value) setRetryPick(todo.id, value)
    } else if (name === 'agent') {
      saveUi({ agent: parseUi({ agents: ui.agents, agent: value, agentPicked: true }).agent, agentPicked: true })
    } else if (name === 'workspace' && value !== startWorkspace()) {
      setStartIn(value)
      clearRecent()
    } else if (name === 'link-session') {
      const todo = getSelected()
      if (todo) run(own(orca.plugin.request('todos.linkSession', { id: todo.id, sessionId: value })))
    } else if (name === 'send-session') {
      const todo = getSelected()
      if (todo) send(todo, value)
    }
    render()
    if (name !== 'project') focusTrigger(name)
  }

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
        announce(day === null ? 'Due date removed.' : `Due ${arg === 'today' || arg === 'tomorrow' ? arg : shortDayName(day)}.`)
      }
    } else if (kind === 'snooze') snoozeRow(todo, arg)
    else if (kind === 'start') void startFromRow(id)
    else if (kind === 'move' && (arg === 'up' || arg === 'down')) moveRowStep(id, arg === 'up' ? -1 : 1)
    else if (kind === 'duplicate') duplicate(id, false)
    else if (kind === 'markdown') void copyText(todoMarkdown(todo, getTodos())).then((ok) => announce(ok ? 'Copied as Markdown.' : 'Could not copy the to-do.'))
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
    const next = updateTodo(getTodos(), todo.id, { wait }, now, { answer: true })
    if (next) setTodos(next.todos)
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
      const ui = getUi()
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
    const m = getMenu()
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
      setMenu(null)
      render()
      if (!inField) focusTrigger(m.name)
      return true
    } else return false
    event.preventDefault()
    setMenu({ name: m.name, active })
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
    const menu = getMenu()
    if (!menu || fieldMenu(menu.name)) return
    // Another menu's trigger is outside this one: left open, Enter there would pick this one's item.
    if (event.target instanceof Element && inMenu(event.target, menu.name)) return
    // A right-click's own focus can land on the row after its menu opened: the row keeps its menu. Focus moved by Tab (it shows its ring) closes it.
    if (menu.name.startsWith('row:') && event.target instanceof Element && !event.target.matches(':focus-visible') && event.target.closest<HTMLElement>('#list .row[data-drag-id], #board .card[data-drag-id]')?.dataset.dragId === menu.name.slice('row:'.length)) return
    setMenu(null)
    render()
  })

  // A right-click on a row opens its actions menu; on text being selected, in a field or a link, the browser's own menu stays.
  document.addEventListener('contextmenu', (event) => {
    if (getPicked() || isTyping(event.target) || window.getSelection()?.toString()) return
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
    if (getMenu()?.name !== name) toggleMenu(name)
    else render()
    return true
  }

  return {
    focusTrigger,
    toggleMenu,
    placeMenu,
    revealMenu,
    pickMenu,
    menuKey,
    openRowActions,
    clearMenuAt: () => { menuAt = null }
  }
}
