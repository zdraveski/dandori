// Bulk selection, pending delete/tick Undo window, destructive delete modal, and shortcuts dialog.
import {
  agentRunning,
  bulkChanges,
  childrenOf,
  STATUS_NAME,
  type BulkChange,
  type Todo
} from '../../model'
import { isConnected, type Project } from '../../projects'
import type { createAnnouncer } from '../announcer'
import { bulkPatchOf, bulkText, leftText, pickBarHtml, rangeOf } from '../bulk'
import { calm, tokens } from '../flip'
import { FOCUS_FALLBACKS, VIEW_FALLBACKS } from '../focus'
import type { History, Page } from '../history'
import { esc } from '../markdown'
import { pendingDelete } from '../pending-delete'
import type { Direction } from '../swipe'
import type { Layout } from '../view'
import { cachedGuide, loadGuide } from './lazy-pages'
import { filterDeleteTargets, isMac } from './parsers'

export type UndoBulkDeps = {
  orca: typeof globalThis.orca
  board: HTMLElement
  list: HTMLElement | null
  detailsView: HTMLElement
  addInput: HTMLInputElement
  undoBar: HTMLElement
  undoButton: HTMLButtonElement | null
  confirmDialog: HTMLDialogElement | null
  keysDialog: HTMLDialogElement | null
  pickStart: HTMLElement | null
  pickBox: HTMLElement | null
  pickBar: HTMLElement | null
  pickDateRow: HTMLElement | null
  pickDate: HTMLInputElement | null
  announcer: ReturnType<typeof createAnnouncer>
  leaving: Map<string, unknown>
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  getProjects: () => Project[]
  getMenu: () => { name: string; active: number } | null
  setMenu: (next: { name: string; active: number } | null) => void
  getHistory: () => History
  getSelectedId: () => string | null
  layoutNow: () => Layout
  findTodo: (id: string | null | undefined) => Todo | undefined
  stale: () => ReadonlySet<string>
  itemOf: (id: string) => HTMLElement | null
  release: (id: string) => void
  uncap: (id: string) => boolean
  ghost: (el: HTMLElement) => HTMLElement
  shownAll: (selector: string) => HTMLElement[]
  paint: (el: HTMLElement, html: string) => void
  render: () => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  retriable: (send: () => Promise<unknown>, then?: () => void, undo?: () => void, fallback?: string) => void
  own: (request: Promise<unknown>) => Promise<unknown>
  showError: (message: string | null) => void
  showFailure: (error: unknown, fallback: string, again?: (() => void) | null) => void
  announce: (text: string) => void
  focusTrigger: (name: string) => void
  openPage: (kind: Page, arg?: string) => void
  navigate: (next: History, direction?: Direction) => void
  loadTodos: () => Promise<void>
  reloadTodos: () => void
  markStaleWhilePending: () => void
}

const KEPT = 'The to-do was not deleted: it changed after you chose this.'

export function createUndoBulkController(deps: UndoBulkDeps) {
  const {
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
    getTodos,
    setTodos,
    getProjects,
    getMenu,
    setMenu,
    getHistory,
    getSelectedId,
    layoutNow,
    findTodo,
    stale,
    itemOf,
    release,
    uncap,
    ghost,
    shownAll,
    paint,
    render,
    run,
    retriable,
    own,
    showError,
    showFailure,
    announce,
    focusTrigger,
    openPage,
    navigate,
    loadTodos,
    reloadTodos,
    markStaleWhilePending
  } = deps

  /** The selected to-dos; null outside selection. Never one whose row is not drawn (`drawPicks`). */
  let picked: Set<string> | null = null
  /** The row a Shift+click or Shift+Space range starts from. */
  let anchor: string | null = null
  /** Said after the count when a pick changed nothing. */
  let pickNote = ''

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
        if (getMenu()?.name.startsWith('pick:')) setMenu(null)
        if (pickDateRow) pickDateRow.hidden = true
      }
    }
    const root = pickRoot()
    if (pickStart) pickStart.hidden = picked !== null || !root?.querySelector('[data-drag-id]')
    if (pickBox) pickBox.hidden = picked === null
    if (pickBar) paint(pickBar, picked ? pickBarHtml(picked.size, shown.size, getMenu(), getTodos(), getProjects(), pickNote) : '')
  }

  /** Forgets the selection; the next draw shows it gone. */
  function endPicks(): void {
    picked = null
    anchor = null
    pickNote = ''
    if (getMenu()?.name.startsWith('pick:')) setMenu(null)
    if (pickDateRow) pickDateRow.hidden = true
  }

  const focusPick = (id: string): void => pickRoot()?.querySelector<HTMLElement>(`[data-action="pick"][data-id="${CSS.escape(id)}"]`)?.focus()

  /** Enters selection, with `id` picked when it was asked for on a row or card. */
  function startPicking(id: string | null = null): void {
    for (const held of [...leaving.keys()]) release(held)
    setMenu(null)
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

  /** Tells the queue and Run steps which to-dos a held delete or tick names. Only a failure shows: a success clears no message. */
  const tellRunner = (type: 'runs.deleting' | 'runs.kept' | 'runs.ticking' | 'runs.unticked', ids: string[]): void => {
    const what = type === 'runs.deleting' || type === 'runs.kept' ? 'delete' : 'tick'
    void orca.plugin.request(type, { ids }).catch((error: unknown) => showFailure(error, `Run steps could not be told of the ${what}.`))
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
        markStaleWhilePending()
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
        const chosen = confirmDialog.returnValue
        confirmDialog.returnValue = ''
        if (chosen === 'delete') onConfirm()
        else if (opener?.isConnected) opener.focus()
        else if (openerMenu) focusTrigger(openerMenu)
      },
      { once: true }
    )
    confirmDialog.showModal()
  }

  /** Explains irreversible or high-impact delete consequences before holding a delete; null for a simple single to-do. */
  function riskyDeleteCopy(listItems: readonly Todo[]): { title: string; body: string; label: string } | null {
    const gone = stale()
    const todos = getTodos()
    const projects = getProjects()
    const activeAgents = listItems.reduce(
      (n, t) => n + t.sessions.filter((s) => !s.stopped && agentRunning(s) && !(s.terminalId && gone.has(s.terminalId))).length,
      0
    )
    const subCount = listItems.reduce((n, t) => n + childrenOf(todos, t.id).length, 0)
    const fileCount = listItems.filter((t) => {
      const p = t.project ? projects.find((r) => r.name.toLowerCase() === t.project?.toLowerCase()) : undefined
      return Boolean(p && isConnected(p))
    }).length
    if (listItems.length <= 1 && activeAgents === 0 && subCount === 0 && fileCount === 0) return null
    const reasons: string[] = []
    if (activeAgents > 0) reasons.push(`${activeAgents} running ${activeAgents === 1 ? 'agent is' : 'agents are'} linked`)
    if (subCount > 0) reasons.push(`${subCount} ${subCount === 1 ? 'sub-issue' : 'sub-issues'} will become top-level`)
    if (fileCount > 0) reasons.push(`${fileCount === 1 ? 'its .md file' : `${fileCount} .md files`} in the connected repo will be removed`)
    const title = listItems.length === 1 ? `Delete “${listItems[0].title}”?` : `Delete ${listItems.length} to-dos?`
    const detail = reasons.length ? `${reasons.join('; ')}. ` : ''
    return { title, body: `${detail}You can still undo for 8 seconds after confirming.`, label: listItems.length === 1 ? 'Delete to-do' : `Delete ${listItems.length}` }
  }

  let keysReq = 0
  function openKeysDialog(fromMenu: string | null = null): void {
    if (!keysDialog || typeof keysDialog.showModal !== 'function') return openPage('guide', 'keys')
    if (keysDialog.open) return keysDialog.close()
    const req = ++keysReq
    const active = document.activeElement
    const opener = active instanceof HTMLElement && active !== document.body && active !== document.documentElement ? active : null
    const openerMenu = fromMenu ?? opener?.closest<HTMLElement>('.menu[data-menu]')?.dataset.menu ?? null
    const show = (g: typeof import('../guide')): void => {
      if (req !== keysReq || keysDialog.open || confirmDialog?.open || document.querySelector<HTMLDialogElement>('#palette-dialog')?.open) return
      keysDialog.innerHTML = g.shortcutsDialogHtml(isMac)
      keysDialog.returnValue = ''
      keysDialog.addEventListener(
        'close',
        () => {
          const chosen = keysDialog.returnValue
          keysDialog.returnValue = ''
          if (chosen === 'guide') return
          if (opener?.isConnected) opener.focus()
          else if (openerMenu) focusTrigger(openerMenu)
        },
        { once: true }
      )
      keysDialog.showModal()
    }
    const mod = cachedGuide()
    if (mod) show(mod)
    else void loadGuide(true).then(show, () => announcer.say('Could not load shortcuts.'))
  }

  function commitDeleteTodo(todo: Todo, byKey: boolean): void {
    release(todo.id)
    const before = getHistory()
    setTodos(deletion.hold(getTodos(), todo.id, () => showError(KEPT)))
    render()
    deletedFrom = { before, after: getHistory() }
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
    setTodos(deletion.holdTick(getTodos(), id, place, send, () => showError(`${todo.title} was not marked done: its status changed after you ticked it.`)))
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
      const inDetails = detailsView.hidden ? null : detailsView.querySelector<HTMLElement>(getSelectedId() === id ? '#d-status [aria-checked="true"]' : `.sub-row .status-icon[data-id="${CSS.escape(id)}"]`)
      if (refocus) focusOr(inDetails ?? itemOf(id)?.querySelector<HTMLElement>('.status-icon'))
      announce(undone)
      return
    }
    // Back to where it was deleted from, unless the view has changed since.
    const history = getHistory()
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
          const { kept, missing, changed } = filterDeleteTargets(snapshot, getTodos())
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
    setTodos(
      deletion.holdBulk(
        getTodos(),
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
            if (answered?.skipped?.length) markStaleWhilePending()
          })
          return sent
        },
        (count, remaining) => {
          left = count
          showError(leftText(change, preMissing, preChanged + count, 0))
          if (remaining && undoText) undoText.textContent = bulkText(change, remaining)
        }
      )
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

  return {
    deletion,
    pickRoot,
    drawPicks,
    endPicks,
    focusPick,
    startPicking,
    leavePicking,
    pick,
    pickAll,
    getPicked: () => picked,
    hideUndo,
    setUndoHovered: (on: boolean) => { undoHovered = on },
    setUndoFocused: (on: boolean) => { undoFocused = on },
    confirmDeleteModal,
    riskyDeleteCopy,
    openKeysDialog,
    deleteTodo,
    tickDone,
    dropTick,
    undoDelete,
    actOnPicked,
    holdMany,
    pickBulk,
    setPickedDate
  }
}
