// Global keyboard shortcuts, row/card arrow & Alt+Up/Down reordering, radio/tab keys, and board modal Tab trap.
import { isStatus, moveTodo, type Status, type Todo } from '../../model'
import { focusSelector, type FocusMark } from '../focus'
import type { Page } from '../history'
import { letterKey, slashSearch } from '../keys'
import type { NotesNav } from '../notes'
import { navPane, type Pane } from '../panes'
import { keyMove } from '../reorder'
import { parseUi, rowPriorityMenu, type Ui } from '../view'
import type { CommandPaletteController } from './command-palette'
import { fieldMenu, isMac, isTyping, type Mode } from './parsers'
import type { NavTarget } from './swipe-nav'

export type KeyboardDeps = {
  mode: Mode
  notes?: NotesNav
  orca: typeof globalThis.orca
  detailsView: HTMLElement
  addInput: HTMLInputElement
  board: HTMLElement
  list: HTMLElement | null
  tabs: HTMLElement | null
  undoBar: HTMLElement
  errorBar: HTMLElement
  confirmDialog: HTMLDialogElement | null
  keysDialog: HTMLDialogElement | null
  commandPalette: CommandPaletteController
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  findTodo: (id: string | null | undefined) => Todo | undefined
  getUi: () => Ui
  getSelectedId: () => string | null
  getMenu: () => { name: string; active: number } | null
  clearMenu: () => void
  getPicked: () => Set<string> | null
  getPage: () => Page | null
  byProject: () => boolean
  sortedSaid: () => string
  itemOf: (id: string) => HTMLElement | null
  markOf: (el: Element | null) => FocusMark | null
  groupSlots: (zone: HTMLElement, status: string) => { id: string; child: boolean; leaving: boolean }[] | null
  release: (id: string) => void
  tickDone: (id: string, opts: { beforeId: string | null }, said?: string) => void
  dropTick: (id: string) => void
  uncap: (id: string) => boolean
  render: () => void
  announce: (text: string) => void
  retriable: (send: () => Promise<unknown>) => void
  own: (req: Promise<unknown>) => Promise<unknown>
  saveUi: (next: Partial<Ui>) => void
  toggleMenu: (name: string) => void
  openDetails: (id: string) => void
  menuKey: (event: KeyboardEvent) => boolean
  openRowActions: (from: EventTarget | null) => boolean
  pickAll: () => void
  pick: (id: string, range: boolean) => void
  startPicking: (id: string | null) => void
  leavePicking: () => void
  paneOf: (target: EventTarget | null) => Pane | null
  getLastPane: () => Pane
  navFor: (pane: Pane) => NavTarget
  isProjectBusy: () => boolean
  searchCovered: () => boolean
  closeDetails: () => void
  openKeysDialog: () => void
  showSearch: () => void
  isConfirmingClear: () => boolean
  cancelClear: () => void
  isConfirmingDeleteAll: () => boolean
  clearDeleteAll: () => void
  getConfirmingStop: () => { id: string; key: string } | null
  clearConfirmingStop: () => void
  focusStop: (button: 'stop-ask' | 'stop-cancel', key: string | undefined) => void
  retryWarned: () => Todo | null
  retryClick: (todo: Todo, action: 'cancel') => void
  getConfirmingRun: () => { id: string } | null
  clearConfirmingRun: () => void
  focusTrigger: (name: string) => void
  closeProjectAsk: () => void
  hasPaletteTag: () => boolean
  closePalette: () => void
  leavePage: () => void
  leaveDetails: () => void
  deletion: { id: () => string | null }
  undoDelete: (byKey: boolean) => Promise<void>
}

export type KeyboardController = {
  rowMoveOf: (id: string) => { up: boolean; down: boolean } | undefined
  moveRowStep: (id: string, step: -1 | 1, item?: HTMLElement | null) => boolean
}

export function createKeyboardController(deps: KeyboardDeps): KeyboardController {
  const {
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
    getTodos,
    setTodos,
    findTodo,
    getUi,
    getSelectedId,
    getMenu,
    clearMenu,
    getPicked,
    getPage,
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
    getLastPane,
    navFor,
    isProjectBusy,
    searchCovered,
    closeDetails,
    openKeysDialog,
    showSearch,
    isConfirmingClear,
    cancelClear,
    isConfirmingDeleteAll,
    clearDeleteAll,
    getConfirmingStop,
    clearConfirmingStop,
    focusStop,
    retryWarned,
    retryClick,
    getConfirmingRun,
    clearConfirmingRun,
    focusTrigger,
    closeProjectAsk,
    hasPaletteTag,
    closePalette,
    leavePage,
    leaveDetails,
    deletion,
    undoDelete
  } = deps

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
    if (getUi().sort !== 'manual') return undefined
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
    if (getUi().sort !== 'manual') {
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
      const moved = moveTodo(getTodos(), id, move.status, move.beforeId, Date.now(), { answer: true })
      if (moved) {
        setTodos(moved.todos)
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
    const selectedId = getSelectedId()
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
    const menu = getMenu()
    const picked = getPicked()
    const selectedId = getSelectedId()
    // Mod+K (Cmd+K on Mac, Ctrl+K elsewhere) opens or closes the Command Palette from anywhere except a destructive confirmation dialog.
    const modCmd = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    if (modCmd && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k' && !confirmDialog?.open) {
      event.preventDefault()
      if (keysDialog?.open) keysDialog.close()
      const prevMenu = menu?.name ?? null
      if (menu) clearMenu()
      commandPalette.open(prevMenu)
      return
    }
    // Open native modal dialogs own Escape, Tab, and keyboard input; never leak keys to the page behind them.
    if (confirmDialog?.open || keysDialog?.open || commandPalette.isOpen()) {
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
    const keyPane = navPane('key', { pointer: null, focus: paneOf(document.activeElement), last: getLastPane() })
    const busy =
      typing ||
      menu !== null ||
      (event.target instanceof Element && event.target.closest('.menu-list, [role="listbox"], .palette') !== null) ||
      isProjectBusy() ||
      getPage() !== null ||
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
    if (!typing && !menu && !getPage() && detailsView.hidden && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !confirmDialog?.open && !keysDialog?.open && keyPane !== 'notes') {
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
      const confirmingStop = getConfirmingStop()
      const confirmingRun = getConfirmingRun()
      if (picked) leavePicking()
      else if (isConfirmingClear()) cancelClear()
      else if (isConfirmingDeleteAll()) {
        clearDeleteAll()
        render()
        document.querySelector<HTMLElement>('[data-action="delete-none"]')?.focus()
      } else if (confirmingStop && confirmingStop.id === selectedId) {
        const { key } = confirmingStop
        clearConfirmingStop()
        render()
        focusStop('stop-ask', key)
      } else if (retryWarned()) {
        // Only a warning that is shown takes the press.
        retryClick(retryWarned()!, 'cancel')
      } else if (confirmingRun && confirmingRun.id === selectedId) {
        clearConfirmingRun()
        render()
        focusTrigger('agent-actions')
      } else if (isProjectBusy()) {
        closeProjectAsk()
      } else if (hasPaletteTag()) closePalette()
      else if (getPage()) leavePage()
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

  return { rowMoveOf, moveRowStep }
}
