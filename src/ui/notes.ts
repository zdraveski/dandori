// The Notes pane under the panel's to-dos: reads storage, writes through the worker's notes.* requests.
import { toggleChecklistItem } from '../model'
import { clampSplit, handTitle, isMarkdownFile, NEW_NOTE_KEY, NOTE_BYTES, NOTES_KEY, NOTES_SETTING, NOTES_UI_KEY, parseNotesUi, pinnedFirst, readNotes, setPinned, TITLE_MAX, titleOf, updateNote, type Note, type NotesUi } from '../notes'
import { createAnnouncer } from './announcer'
import { statsLine } from './notes-count'
import { createSearchIndex, foundText } from './notes-search'
import { escClearsSearch, focusMarkOf, heldPins, heldSelector, holdsEditor, overlayPins, pageFocus, pinStatus, refocusPlan, searchHidden, searchOutdated, toastHiddenFromReaders, type FocusMark } from './notes-pane'
import { coalesceReload } from '../store'
import { back, canBack, canForward, currentId, forward, LIST, previous, prune, push, startHistory, type History } from './history'
import { copyText } from './clipboard'
import { flashCopied as flashCopiedButton } from './copyflash'
import { attachDividerDrag } from './divider-drag'
import { esc } from './html'
import { agentContext, sendContext } from './agent-context'
import { agentName, type RunningAgent } from './view'
import { NOTE_IDEAS_KEY, parseNoteIdeas, withoutNoteIdea, withSummary, type NoteAction, type NoteIdea, type NoteIdeas } from '../note-agent'
import { lineBox, lineEndOffset } from './markdown'
import { applyFormat, enterInList, formatBarHtml, formatKey, moveInBar, type Format } from './md-format'
import { AGENT_LABELS, notesFold, notesHeadHtml, notesListHtml, notesToggleTitle, noteViewHtml, splitAria, undoHtml } from './notes-view'
import { COPIED } from './view'
import { arrive, depart, exitGhost } from './flip'
import {
  afterFailure,
  alertFocus,
  alertHtml,
  alertUpdate,
  announcement,
  createDrafts,
  createNoteSender,
  createSentTexts,
  inputStep,
  limitOf,
  retryDraft,
  retryFailedStatus,
  savePlan,
  tooBig,
  type Draft,
  type Level
} from './notes-save'
import type { Direction } from './swipe'
import { patiently } from './startup'

const UNDO_MS = 8000
const SAVE_MS = 400
/** The word count and the title's hint follow typing this long after the last key. */
const STATS_MS = 500
/** A search is shown this long after the last key, so a burst of keys over many notes is one repaint. */
const SEARCH_MS = 100
const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
/** Opening and closing the pane: compositor-only glide and fade durations. */
const FOLD_MS = 220
const FADE_MS = 150
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)

type MoveParent = HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }

/** Key of a `.note-line` element from its open button's `data-id`. */
const noteLineKey = (node: Element): string => node.querySelector('[data-id]')?.getAttribute('data-id') ?? ''

/** Patches `.notes-list` children in place keyed by note id so unchanged `.note-line` DOM nodes survive redraws. */
function patchNotesList(currentList: MoveParent, nextHtml: string): boolean {
  const parsed = document.createElement('template')
  parsed.innerHTML = nextHtml
  const nextList = parsed.content.firstElementChild
  if (!nextList?.matches('.notes-list')) return false
  const have = new Map<string, Element>()
  for (const child of [...currentList.children]) {
    const key = noteLineKey(child)
    if (key) have.set(key, child)
  }
  const kept = new Set<Element>()
  const placed = [...nextList.children].map((want): Element => {
    const old = have.get(noteLineKey(want))
    if (old && old.isEqualNode(want)) {
      kept.add(old)
      return old
    }
    return want
  })
  for (const child of [...currentList.children]) if (!kept.has(child)) child.remove()
  let cursor: ChildNode | null = currentList.firstChild
  for (const put of placed) {
    if (put === cursor) {
      cursor = cursor.nextSibling
      continue
    }
    if (kept.has(put) && currentList.moveBefore) currentList.moveBefore(put, cursor)
    else currentList.insertBefore(put, cursor)
  }
  return true
}

/** The pane's own back and forward (the bars ↔ an open note), driven by app.ts's swipes, keys and mouse buttons. */
export type NotesNav = {
  pane: HTMLElement
  canGo: (direction: Direction) => boolean
  go: (direction: Direction) => void
  /** Esc: from an open note back to the bars; false when none is open. */
  close: () => boolean
  /** `/`: the notes' search box takes the keys; false when it is not shown. */
  search: () => boolean
  /** Ctrl/Cmd+Z: restores a note waiting in the Undo window; false when none is. */
  undo: () => boolean
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (!found) throw new Error(`page markup is missing #${id}`)
  return found as T
}

export function startNotes(): NotesNav {
  const pane = element('notes')
  const head = element('notes-head')
  const body = element('notes-body')
  const bar = element('notes-undo')
  const alert = element('notes-alert')
  const divider = element('notes-divider')
  const fileInput = element<HTMLInputElement>('notes-file')
  const searchRow = element('notes-search-row')
  const searchBox = element<HTMLInputElement>('notes-search')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const announcer = createAnnouncer(document.querySelector<HTMLElement>('#announce'), { set: (run, ms) => setTimeout(run, ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) })

  /** The search text as shown on the bars: panel memory only (a build that does not know it must not find it in storage). The box may hold newer text for up to SEARCH_MS. */
  let query = ''
  /** The folded text of each note, kept between searches: only the first search over a note reads all of it. */
  const searchIndex = createSearchIndex()
  /** The count of notes the bars last listed, for "3 of 12 notes". */
  let listed = 0
  /** The wait before typed words are shown (SEARCH_MS), and the one before a screen reader is told the count. */
  let searchRender: ReturnType<typeof setTimeout> | undefined
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  /** Pins asked for and not yet answered, by note: shown over what a read finds until the request ends. `pinRuns` counts the requests of a note still running. */
  const pendingPins = new Map<string, boolean>()
  const pinRuns = new Map<string, number>()
  const pinSeq = new Map<string, number>()
  /** Reads started so far, and for an answered pin the count when it answered: the pin is held until a read that started after that has landed (`heldPins`), or PIN_HOLD_MS has passed. */
  let loadsStarted = 0
  const pinAnswered = new Map<string, number>()
  const pinTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const PIN_HOLD_MS = 4000
  function dropPin(id: string): void {
    clearTimeout(pinTimers.get(id))
    pinTimers.delete(id)
    pinAnswered.delete(id)
    pendingPins.delete(id)
  }
  let notes: Note[] = []
  /** What Notes with agent returned, by note id; `asking`: the request that is out. */
  let ideas: NoteIdeas = {}
  let asking: { id: string; action: NoteAction } | null = null
  /** Results being added right now, so a second click on one adds nothing twice. */
  const adding = new Set<string>()
  let ui: NotesUi = parseNotesUi(null)
  let enabled = true
  let history: History = startHistory()
  /** The note last left, highlighted among the bars. */
  let last: string | null = null
  /** `limit` is the size line as seen (hidden from screen readers), `live` what they are told of it, only when its level changes. */
  let editing: {
    id: string
    area: HTMLTextAreaElement
    title: HTMLInputElement
    /** The title field's text as last sent (or as it opened): a different one is a change to save. */
    sentTitle: string
    /** The text as it opened or was last sent: an editor nobody typed in saves nothing over a newer one. */
    sentText: string
    stats: HTMLElement
    limit: HTMLElement
    live: HTMLElement
    level: Level
    prev: string
    timer?: ReturnType<typeof setTimeout>
    statsTimer?: ReturnType<typeof setTimeout>
  } | null = null
  /** The text of saves that failed, by note: kept in memory (closing the panel loses it) until a save works or it is discarded, and shown over any older stored text. */
  const drafts = createDrafts()
  /** The texts and titles sent and not yet answered: a read that lands meanwhile shows them, not the older stored ones. */
  const sentTexts = createSentTexts()
  /** The newest save of each note still under way. */
  const saving = new Map<string, Promise<boolean>>()
  /** The banner as painted: its region is only rewritten when it changes, so a screen reader does not read it again. */
  let shownAlert = ''
  /** A deleted note waiting for its Undo; its draft is held in `drafts` meanwhile. */
  let removing: { note: Note; history: History; timer: ReturnType<typeof setTimeout> } | null = null
  let leaving = false
  /** Whether the stored notes have been read once; until then the pane does not count as empty. */
  let loaded = false
  /** Persistent load failure shown with Retry until a load succeeds. */
  let loadError: string | null = null
  let startingLoad: Promise<void> | null = null
  let uiLoaded = false
  let creatingNew = false
  let barTimer: ReturnType<typeof setTimeout> | undefined
  /** The open/close animation running, if any. */
  let folding: Animation[] = []
  /** Last painted `#notes-body` HTML, used to skip no-op redraws. */
  let lastBodyHtml = ''

  // The header is built once and updated in place, so its chevron turns rather than flickers.
  head.innerHTML = notesHeadHtml(0, ui.collapsed)
  const toggle = head.querySelector('.notes-toggle') as HTMLElement
  const count = head.querySelector('.notes-count') as HTMLElement

  const shown = (): Note[] => notes.filter((n) => n.id !== removing?.note.id)
  const exists = (id: string): boolean => shown().some((n) => n.id === id)
  const current = (): Note | null => shown().find((n) => n.id === currentId(history)) ?? null
  /** The note the pane is on: the one being edited, else the one shown. */
  const openId = (): string | null => editing?.id ?? current()?.id ?? null

  function saveUi(patch: Partial<NotesUi>): void {
    ui = { ...ui, ...patch }
    // A view preference: a refused save (host rate limit) is dropped, never left as an uncaught rejection.
    orca.storage.set(NOTES_UI_KEY, ui).catch(() => undefined)
  }

  /** `announced`: the words were spoken elsewhere already, so the toast is seen only (hidden from screen readers). */
  function say(html: string, ms: number, announced = false): void {
    clearTimeout(barTimer)
    bar.innerHTML = html
    if (toastHiddenFromReaders(announced)) bar.setAttribute('aria-hidden', 'true')
    else bar.removeAttribute('aria-hidden')
    bar.hidden = false
    barTimer = setTimeout(hideBar, ms)
  }

  /** The toast sinks and fades as it goes, quicker than it came. */
  function hideBar(): void {
    exitGhost(bar, [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(8px) scale(0.98)' }
    ])
    bar.hidden = true
  }

  const failText = (error: unknown, fallback = 'The note could not be saved.'): string =>
    error instanceof Error && error.message ? error.message : fallback

  const run = <T>(call: Promise<T>, fallback = 'The note could not be saved.'): Promise<T | null> =>
    call.catch((error: unknown) => {
      say(`<span class="notes-undo-text">${esc(failText(error, fallback))}</span>`, 6000)
      reloadNotes()
      return null
    })

  function paintHead(): void {
    const n = shown().length
    toggle.setAttribute('aria-expanded', String(!ui.collapsed))
    toggle.title = notesToggleTitle(ui.collapsed)
    count.textContent = String(n)
    count.hidden = !n
    const addBtn = head.querySelector<HTMLElement>('[data-note-action="new"]')
    if (addBtn) {
      if (creatingNew) addBtn.setAttribute('aria-disabled', 'true')
      else addBtn.removeAttribute('aria-disabled')
    }
  }

  /** The pane open or closed at rest: what render shows, and where a fold lands. */
  function showFold(): void {
    const at = notesFold({ enabled, collapsed: ui.collapsed, count: shown().length, editing: editing !== null, undoPending: removing !== null, loaded })
    divider.hidden = at.dividerHidden
    pane.classList.toggle('is-collapsed', at.collapsed)
    pane.classList.toggle('is-empty', at.empty)
    body.hidden = at.collapsed
    body.inert = at.collapsed
    paintSearch(at)
  }

  /** The search box shows above the bars only: not collapsed, not empty, no note open (the rule is `searchHidden`). */
  function paintSearch(at: { collapsed: boolean; empty: boolean }): void {
    const hide = searchHidden({ enabled, collapsed: at.collapsed, empty: at.empty, loaded, count: shown().length, editing: editing !== null, noteOpen: current() !== null })
    // Focus is not left on a box that goes away.
    if (hide && searchRow.contains(document.activeElement)) body.focus({ preventScroll: true })
    searchRow.hidden = hide
  }

  /** The bars as they show: pinned first, then the search applied (each group keeps its order). */
  const visibleNotes = (): Note[] => searchIndex.search(pinnedFirst(shown()), query)

  function clearSearch(): void {
    // Words typed and still waiting are dropped with the box's text.
    clearTimeout(searchRender)
    searchRender = undefined
    clearTimeout(searchTimer)
    searchTimer = undefined
    query = ''
    searchBox.value = ''
    searchIndex.clear()
  }

  /** What a screen reader is told of the search, a moment after typing stops (not if the box has gone away meanwhile). */
  function announceFound(): void {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => {
      searchTimer = undefined
      if (!searchRow.hidden) announcer.say(foundText(listed, shown().length, query))
    }, 500)
  }

  /** Shows the words in the box: the bars filter and are told. Nothing is said while the box is away (a note opened meanwhile). */
  function applySearch(): void {
    searchRender = undefined
    if (searchBox.value === query) return
    query = searchBox.value
    render()
    if (!searchRow.hidden) announceFound()
  }

  /** Words typed and not yet shown are shown now: before any note action or page change, so the pane never acts on bars that are about to change. */
  function flushSearch(): void {
    if (searchRender === undefined) return
    clearTimeout(searchRender)
    applySearch()
  }

  /** Every write of note text goes through here: a big body in parts, and the texts it was typed from named. */
  const sender = createNoteSender((method, input) => orca.plugin.request(method as 'notes.update', input as never))

  /** Where focus is in the pane, as plain data: a repaint replaces the buttons. null when it is elsewhere. */
  function focusMark(): FocusMark | null {
    const active = document.activeElement
    if (!(active instanceof HTMLElement)) return null
    const inSearch = active === searchBox
    const inBody = body.contains(active)
    const holder = inBody ? active.closest<HTMLElement>('[data-note-action]') : null
    const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = searchBox
    return focusMarkOf({
      inSearch,
      inBody,
      action: holder?.dataset.noteAction ?? null,
      id: holder?.dataset.id ?? null,
      selection: inSearch && start !== null && end !== null ? { start, end, direction: direction ?? 'none' } : null
    })
  }

  /** After a repaint, focus goes back to the same button (or the search box with its caret), else to a sensible neighbour (see `refocusPlan`). */
  function restoreFocus(mark: FocusMark | null): void {
    if (!mark) return
    const rows = [...body.querySelectorAll<HTMLElement>('[data-note-action][data-id]')].map((el) => ({ action: el.dataset.noteAction ?? '', id: el.dataset.id ?? '' }))
    const plan = refocusPlan(mark, { rows, search: !searchRow.hidden })
    if (!plan) return
    if (plan.kind === 'search') {
      if (document.activeElement === searchBox) return
      searchBox.focus({ preventScroll: true })
      const end = searchBox.value.length
      searchBox.setSelectionRange(plan.start ?? end, plan.end ?? end, plan.direction)
      return
    }
    body.querySelector<HTMLElement>(`[data-note-action="${plan.action}"][data-id="${CSS.escape(plan.id)}"]`)?.focus({ preventScroll: true })
  }

  /** Ends a running fold at its destination. */
  function settleFold(): void {
    pane.classList.remove('is-folding')
    if (!folding.length) return
    const running = folding
    folding = []
    for (const animation of running) animation.cancel()
    showFold()
  }

  /**
   * Opens or closes the pane: applies the final flex height once, then glides with compositor-only transform and opacity
   * so the panel does not reflow or trigger ResizeObserver layout reads every frame.
   */
  function fold(collapsed: boolean): void {
    const opacity = (el: HTMLElement): number => (el.hidden ? 0 : Number(getComputedStyle(el).opacity))
    const bodyFrom = opacity(body)
    const dividerFrom = opacity(divider)
    settleFold()
    saveUi({ collapsed })
    showFold()
    paintHead()
    if (!enabled) return
    if (reducedMotion.matches) {
      if (!collapsed) body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' })
      return
    }
    pane.classList.add('is-folding')
    const timing = (duration: number, delay: number): KeyframeAnimationOptions => ({ duration, delay, easing: EASE_OUT, fill: 'both' })
    const glide = collapsed
      ? [{ opacity: 0.92, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }]
      : [{ opacity: 0.92, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }]
    const running = collapsed
      ? [pane.animate(glide, timing(FADE_MS, 0))]
      : [
          pane.animate(glide, timing(FOLD_MS, 0)),
          body.animate([{ opacity: bodyFrom }, { opacity: 1 }], timing(FADE_MS, 30)),
          ...(!divider.hidden ? [divider.animate([{ opacity: dividerFrom }, { opacity: 1 }], timing(FADE_MS, 30))] : [])
        ]
    folding = running
    void Promise.all(running.map((a) => a.finished)).then(
      () => {
        if (folding === running) settleFold()
      },
      () => undefined
    )
  }

  /** The notes' share of the height, and what the divider tells a screen reader about it. */
  const showSplit = (split: number): void => {
    pane.style.setProperty('--notes-split', String(split))
    for (const [name, value] of Object.entries(splitAria(split))) divider.setAttribute(name, value)
  }

  /** Sending a note: the note whose list is open, the notes being sent, and the running agents (null while loading). */
  let sendOpen: string | null = null
  /** The note whose Send list the last draw showed. */
  let sendDrawn: string | null = null
  const sendingIds = new Set<string>()
  let running: RunningAgent[] | null = null
  let runningError: string | null = null

  /** A focused button or box: a selector that finds it after a repaint, its place among those that do the same, and the button to go to when none is left. */
  type Held = { selector: string; alike: string; at: number; near: 'back' | 'send-menu' }

  /** The button (but a pin or a row, which `focusMark` keeps) or checklist box that holds focus. */
  function heldFocus(): Held | null {
    const held = document.activeElement?.closest<HTMLElement>('button[data-note-action]:not([data-note-action="pin"], [data-note-action="open"]), [data-action="check-item"]')
    if (!held || !body.contains(held)) return null
    const { noteAction } = held.dataset
    const alike = noteAction ? `button[data-note-action="${noteAction}"]` : '[data-action="check-item"]'
    return { selector: heldSelector(held.dataset, CSS.escape), alike, at: [...body.querySelectorAll(alike)].indexOf(held), near: noteAction?.startsWith('send-') ? 'send-menu' : 'back' }
  }

  /** Focus after a repaint goes to the button that held it; gone (a suggestion dismissed), to the next of its kind, else to a spot that is always there. */
  function restoreHeld({ selector, alike, at, near }: Held): void {
    const same = [...body.querySelectorAll<HTMLElement>(alike)]
    // Buttons that say the same (Copy code) are told apart by their place.
    const found = same[at]?.matches(selector) ? same[at] : body.querySelector<HTMLElement>(selector)
    ;(found ?? same[Math.min(at, same.length - 1)] ?? restingSpot(near)).focus({ preventScroll: true })
  }

  /** The button of the open note that does `action`; on the bars, the search box, else the pane. */
  const restingSpot = (action: 'back' | 'edit' | 'send-menu'): HTMLElement =>
    body.querySelector<HTMLElement>(`button[data-note-action="${action}"]`) ?? (searchRow.hidden ? body : searchBox)

  /** `leavingPage`: another page comes, and `navigate` says where focus goes. */
  function render(leavingPage = false): void {
    // The repaint replaces the buttons, and focus on one would drop to the page: where it is now is noted, and put back after.
    const mark = focusMark()
    document.body.classList.toggle('has-notes', enabled)
    showSplit(ui.split)
    pane.hidden = !enabled
    if (!enabled) settleFold()
    if (!folding.length) showFold()
    paintHead()
    showAlert()
    if (editing) return
    // No notes left to search: the box is empty again for the next one.
    if (searchOutdated({ loaded, count: shown().length, query })) clearSearch()
    const note = current()
    if (sendOpen !== note?.id) sendOpen = null
    const held = leavingPage ? null : heldFocus()
    const context = sendContext.get()
    const send = note && context ? { open: sendOpen === note.id, busy: sendingIds.has(note.id), running, runningError, agents: context.agents, workspace: context.workspace } : null
    // The Send list closing on the note it was drawn for: a copy leaves from where it stood.
    const sendList = note && !send?.open && sendDrawn === note.id ? body.querySelector<HTMLElement>('.note-send') : null
    const leaving = sendList && { copy: sendList.cloneNode(true) as HTMLElement, box: sendList.getBoundingClientRect() }
    sendDrawn = note && send?.open ? note.id : null
    let nextHtml: string
    if (note) nextHtml = noteViewHtml(note, Date.now(), agentContext.get() ? { busy: asking?.id === note.id ? asking.action : null, waiting: asking !== null, ideas: ideas[note.id] ?? [] } : null, send)
    else if (!loaded && loadError) {
      listed = 0
      nextHtml = ''
    } else {
      const list = visibleNotes()
      listed = list.length
      nextHtml = notesListHtml(list, last, Date.now(), query, loaded)
    }
    if (nextHtml !== lastBodyHtml) {
      lastBodyHtml = nextHtml
      if (note) body.innerHTML = nextHtml
      else {
        const existing = body.firstElementChild?.matches('.notes-list') ? (body.firstElementChild as MoveParent) : null
        if (!existing || !patchNotesList(existing, nextHtml)) body.innerHTML = nextHtml
      }
      if (leaving) depart(leaving.copy, leaving.box)
      restoreFocus(mark)
      if (held) restoreHeld(held)
    } else if (leaving) {
      depart(leaving.copy, leaving.box)
    }
  }

  /** Shows the current page of `next` (deleted notes dropped); `direction` slides the new page in from its side, as the to-dos do. */
  function navigate(next: History, direction?: Direction): void {
    // Focus inside the pane goes with the page; asked before the page changes, as its buttons are replaced.
    const held = body.contains(document.activeElement) || searchRow.contains(document.activeElement)
    flushSearch()
    // A count not yet spoken is dropped: the page changes, so it would be told over the note.
    clearTimeout(searchTimer)
    searchTimer = undefined
    const from = currentId(history)
    // A kept draft does not hold the editor: its note stays reachable, with the banner, until it is saved or discarded.
    if (editing) closeEditor()
    history = prune(next, exists)
    const id = currentId(history)
    if (from && from !== id) last = from
    if (ui.selected !== id) saveUi({ selected: id })
    render(id !== from)
    if (id === from) return
    if (direction) {
      body.scrollTop = 0
      const shift = reducedMotion.matches ? 'none' : `translateX(${direction === 'back' ? -16 : 16}px)`
      body
        .querySelector('.notes-page')
        ?.animate([{ opacity: 0, transform: shift }, { opacity: 1, transform: 'none' }], { duration: reducedMotion.matches ? 150 : 180, easing: EASE_OUT })
    }
    if (!held) return
    const selector = pageFocus(id, from, CSS.escape)
    const target = (selector ? body.querySelector<HTMLElement>(selector) : null) ?? (searchRow.hidden ? body : searchBox)
    target.focus({ preventScroll: true })
    if (target !== body && target !== searchBox) target.scrollIntoView({ block: 'nearest' })
  }

  const openNote = (id: string): void => navigate(push(history, { kind: 'details', id }), 'forward')
  /** A back when the bars are the page before. */
  const closeNote = (): void => navigate(previous(history)?.kind === 'list' ? back(history) : push(history, LIST), 'back')

  /** One read at a time, in order: notes in parts take several, and an older one must not land last. */
  let loading: Promise<void> = Promise.resolve()
  function load(): Promise<void> {
    loading = loading.then(loadNow, loadNow)
    return loading
  }

  async function loadNow(): Promise<void> {
    const started = ++loadsStarted
    const stored = await patiently(() => readNotes(orca.storage))
    drafts.settle(stored)
    // A pin still being saved shows as asked, so a read that lands meanwhile does not flip it back and forth.
    // It is held until a read that started after its answer lands: an older read may have read before the write.
    const held = heldPins(pendingPins, pinAnswered, started)
    for (const id of [...pendingPins.keys()]) if (!held.has(id)) dropPin(id)
    notes = drafts.apply(sentTexts.apply(overlayPins(stored, held), started))
    loadError = null
    loaded = true
    history = prune(history, exists)
    render()
  }

  /** One load at a time; a save's index change and the next one queue just one more, and none rejects uncaught. */
  const reloadNotes = coalesceReload(load)

  async function add(text: string, source: string | null, edit = false, focus = true): Promise<void> {
    const big = tooBig(text)
    if (big) {
      say(`<span class="notes-undo-text">${esc(big)}</span>`, 6000)
      return
    }
    const historyBefore = history
    const collapsedBefore = ui.collapsed
    const note = (await run(sender.send('notes.add', { body: text, source }))) as Note | null
    if (!note) return
    notes = [note, ...notes.filter((n) => n.id !== note.id)]
    if (history === historyBefore && ui.collapsed === collapsedBefore) {
      if (ui.collapsed) fold(false)
      openNote(note.id)
      if (edit) openEditor(note, null, focus)
    } else {
      render()
    }
  }

  /** The New note command: its request is taken once. Typing stays where Orca has it, so the editor is opened and not focused. */
  function takeNewNote(): void {
    void orca.plugin
      .request('notes.new.take')
      .then((asked) => (asked === true && enabled ? add('', null, true, false) : undefined))
      .catch(() => undefined)
  }

  /** Whether the note shows a text whose save failed, which says so: an agent is handed the stored one. */
  function unsaved(note: Note): boolean {
    if (!drafts.get(note.id)) return false
    say('<span class="notes-undo-text">Save the note first: its text is not stored yet.</span>', 6000)
    return true
  }

  /** Hands the note over once the saves still under way have answered: the agent reads the stored text. Null (it says why) when one failed. */
  async function handOver(note: Note, request: () => Promise<unknown>): Promise<unknown> {
    while (saving.has(note.id)) await saving.get(note.id)
    return unsaved(note) ? null : request()
  }

  /** Sends an open note: `start` begins the request once marked busy; `to` is said once it went. */
  function sendNote(id: string, start: () => Promise<unknown>, to: string): void {
    if (sendingIds.has(id)) return
    sendingIds.add(id)
    sendOpen = null
    render()
    void run(start(), `Could not send the note to ${to}.`)
      .then((done) => {
        if (done) say(`<span class="notes-undo-text">Sent the note to ${esc(to)}.</span>`, 4000)
      })
      .finally(() => {
        sendingIds.delete(id)
        render()
        agentButtons()
      })
  }

  function save(): void {
    if (!editing) return
    clearTimeout(editing.timer)
    const { id, area, title, sentTitle } = editing
    const text = area.value
    if (text === editing.sentText && title.value === sentTitle && !drafts.get(id) && notes.some((n) => n.id === id)) return
    const stored = notes.find((n) => n.id === id)
    // One set by hand that the text gives as well right now reads as derived: sent along, it does not follow the text.
    const alike = stored !== undefined && title.value !== '' && stored.title === title.value.trim() && !handTitle(stored)
    // A title nobody changed here is not sent, so one renamed elsewhere stays; one still waiting to be saved goes along.
    const asked = title.value !== sentTitle || alike || drafts.title(id) !== undefined ? title.value : undefined
    const plan = savePlan(stored?.body, text, drafts.get(id)?.text, title.value !== sentTitle)
    if (asked !== undefined && (plan === 'send' || plan === 'gone')) {
      drafts.setTitle(id, asked)
      editing.sentTitle = asked
    }
    switch (plan) {
      case 'send': {
        // A title alone: the worker keeps a text written elsewhere since. Not while a text of ours has yet to be saved.
        const unchanged = text === editing.sentText && !drafts.get(id) && !sentTexts.waits(id)
        editing.sentText = text
        if (unchanged) void send(id, text, true, unchanged)
        else void send(id, text, true)
        break
      }
      case 'gone':
        // A reload dropped the note (it was deleted elsewhere): the text waits behind the banner for Save as new note, with its title.
        if (title.value) drafts.setTitle(id, title.value)
        sentTexts.drop(id)
        drafts.keepGone(id, text)
        showAlert()
        break
      case 'forget':
        sentTexts.drop(id)
        drafts.take(id)
        showAlert()
        break
    }
  }

  /** Saves a note's text: on screen at once, and kept as a draft with the banner if the save fails. `fromEditor`: the editor's text (not a checkbox tick). Resolves to whether it was saved. */
  function send(id: string, text: string, fromEditor: boolean, unchanged = false): Promise<boolean> {
    const attempt = drafts.begin(id)
    const title = drafts.title(id)
    // Not sent when it was not changed here, but a save that finds the note gone still needs it, and the editor may be closed by then.
    const field = fromEditor && editing?.id === id ? editing.title.value : ''
    const body = unchanged ? undefined : text
    notes = notes.map((n) => (n.id === id ? updateNote(n, { body, title }, Date.now()) : n))
    sentTexts.sent(id, { body, title })
    const answer = sender.send('notes.update', { id, body: text, ...(title !== undefined && { title }), ...(unchanged && { unchanged }) }).then(
      () => {
        if (drafts.saved(id, attempt)) {
          sentTexts.answered(id, loadsStarted)
          showAlert()
        }
        return true
      },
      (error: unknown) => {
        keepDraft(drafts.failed(id, attempt, text, error), fromEditor, field)
        return false
      }
    )
    saving.set(id, answer)
    void answer.finally(() => {
      if (saving.get(id) === answer) saving.delete(id)
    })
    return answer
  }

  /** Paints the banner for the open note's draft, else the oldest, else a startup load error; nothing is written when it reads the same as before. */
  function showAlert(): void {
    const banner = drafts.banner(openId())
    const loadBanner = !banner && loadError ? `<span class="notes-undo-text">${esc(loadError)}</span><button type="button" data-note-action="reload">Retry</button>` : ''
    const next = alertUpdate(shownAlert, banner ? alertHtml(banner) : loadBanner)
    if (next !== null) {
      const active = document.activeElement
      const held = active instanceof HTMLElement && alert.contains(active) ? active : null
      shownAlert = next
      alert.innerHTML = next
      alert.hidden = !next
      // The button that held focus is gone: focus goes to the new one with the same action, else stays in the pane (on the editor if one is open).
      if (held) {
        const action = alertFocus(held.dataset.noteAction ?? null, next)
        const button = action ? alert.querySelector<HTMLElement>(`[data-note-action="${action}"]`) : null
        ;(button ?? editing?.area ?? body).focus({ preventScroll: true })
      }
    }
    // While a Retry or Save as new note of the note runs, its buttons do nothing more (set in place: the alert is not read again).
    const button = alert.querySelector<HTMLElement>('[data-note-action="retry"]')
    const discardBtn = alert.querySelector<HTMLElement>('[data-note-action="discard"]')
    if (button && banner) {
      const busy = drafts.busy(banner.draft.id)
      const asNew = banner.draft.gone || banner.draft.conflict === true
      button.setAttribute('aria-disabled', String(busy))
      button.textContent = busy ? (asNew ? 'Saving…' : 'Retrying…') : asNew ? 'Save as new note' : 'Retry'
      discardBtn?.setAttribute('aria-disabled', String(busy))
    }
  }

  /** A save failed: the text stays in memory, the banner says why and a reload cannot replace it. A late failure of the editor's save reopens the editor of the note shown, without taking focus from elsewhere. */
  function keepDraft(draft: Draft | null, fromEditor: boolean, field = ''): void {
    if (!draft) return
    sentTexts.drop(draft.id)
    // A note that is gone gets a new one: it keeps the title in the field (`field`: as it was when the text was sent).
    const title = editing?.id === draft.id ? editing.title.value : field
    if ((draft.gone || draft.conflict) && title) drafts.setTitle(draft.id, title)
    showAlert()
    if (draft.gone) {
      // Nothing stored to show it on: the editor, if open, keeps the text; closed, it waits behind Save as new note.
      reloadNotes()
      return
    }
    notes = drafts.apply(notes)
    // A deleted note waiting for its Undo keeps the draft for it, and its fade is left alone: no repaint, no editor.
    if (drafts.isHeld(draft.id)) return
    render()
    const shownNote = current()
    const { reopen, focus } = afterFailure(draft, shownNote?.id ?? null, editing?.id ?? null, pane.contains(document.activeElement), fromEditor)
    if (reopen && shownNote) openEditor(shownNote, null, focus)
  }

  /** Retry from the banner, one at a time per note: the text as it is now (the editor's, when it is open on that note) again; a note that is gone gets it as a new note. */
  async function retry(): Promise<void> {
    const banner = drafts.banner(openId())
    if (!banner) return
    const kept = banner.draft
    if (drafts.busy(kept.id)) return
    // The pending save would only send older text over this.
    if (editing?.id === kept.id) {
      clearTimeout(editing.timer)
      const value = editing.title.value
      if (value !== editing.sentTitle || ((kept.gone || kept.conflict) && value)) {
        drafts.setTitle(kept.id, value)
        editing.sentTitle = value
      }
    }
    const before = shownAlert
    const running = retryDraft(
      drafts,
      kept,
      () => (editing?.id === kept.id ? editing.area.value : null),
      (method, input) => sender.send(method, input),
      () => (editing?.id === kept.id && editing.title.value !== editing.sentTitle ? editing.title.value : null)
    )
    showAlert()
    const outcome = await running
    switch (outcome.kind) {
      case 'busy':
        return
      case 'failed': {
        keepDraft(outcome.draft, false)
        showAlert()
        // The banner reads as before, so it is not read again: the status line says the Retry failed.
        const status = outcome.draft ? retryFailedStatus(before, shownAlert) : null
        if (status) say(`<span class="notes-undo-text">${esc(status)}</span>`, 4000)
        return
      }
      case 'stale':
        showAlert()
        return
      case 'updated':
        if (editing?.id === outcome.note.id) editing.sentText = outcome.note.body
        notes = notes.map((n) => (n.id === outcome.note.id ? outcome.note : n))
        // A read under way may have missed it, as after any save.
        sentTexts.sent(kept.id, outcome.note)
        sentTexts.answered(kept.id, loadsStarted)
        render()
        return
      case 'added': {
        sentTexts.drop(kept.id)
        // The editor of the deleted note has done its job: its text is the new note now, and text typed meanwhile follows on it.
        const typing = editing?.id === kept.id && document.activeElement === editing.area
        const titling = editing?.id === kept.id && document.activeElement === editing.title
        if (editing?.id === kept.id) {
          clearTimeout(editing.timer)
          clearTimeout(editing.statsTimer)
          editing = null
        }
        notes = [outcome.note, ...notes.filter((n) => n.id !== outcome.note.id)]
        openNote(outcome.note.id)
        if (outcome.follow !== null || outcome.followTitle !== undefined) {
          if (outcome.followTitle !== undefined) drafts.setTitle(outcome.note.id, outcome.followTitle)
          void send(outcome.note.id, outcome.follow ?? outcome.note.body, true)
          render()
        }
        const opened = current()
        if ((typing || titling) && opened) openEditor(opened, null)
        if (titling) editing?.title.focus()
        // The note the text was kept off still shows it here: read it as stored.
        if (kept.conflict) reloadNotes()
        return
      }
    }
  }

  /** Discard on the banner: the draft of that note only is dropped, its editor closes without saving, and the stored text shows again. */
  function discard(id: string): void {
    sentTexts.drop(id)
    drafts.take(id)
    if (editing?.id === id) {
      clearTimeout(editing.timer)
      clearTimeout(editing.statsTimer)
      editing = null
    }
    render()
    reloadNotes()
  }

  function openEditor(note: Note, line: number | null, focus = true): void {
    closeEditor()
    if (sendOpen) {
      sendOpen = null
      render()
    }
    const view = body.querySelector('.note-md')
    if (!view) return
    sender.saw(note.id, note.body)
    const area = document.createElement('textarea')
    area.className = 'md-editor note-editor'
    area.value = note.body
    area.placeholder = 'Write in markdown…'
    area.setAttribute('aria-label', 'Note')
    const title = document.createElement('input')
    title.type = 'text'
    title.className = 'note-title-input'
    title.maxLength = TITLE_MAX
    title.value = handTitle(note)
    title.setAttribute('aria-label', 'Note title')
    title.autocomplete = 'off'
    const stats = document.createElement('p')
    stats.className = 'note-stats'
    // The size line is seen, not read: the live region next to it says it only when the level changes (not at every KB).
    const limit = document.createElement('div')
    limit.className = 'notes-limit'
    limit.setAttribute('aria-hidden', 'true')
    const live = document.createElement('div')
    live.className = 'sr-only'
    live.setAttribute('role', 'status')
    live.setAttribute('aria-live', 'polite')
    const bar = document.createElement('div')
    bar.className = 'format-bar'
    bar.setAttribute('role', 'toolbar')
    bar.setAttribute('aria-label', 'Formatting')
    bar.innerHTML = formatBarHtml()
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
    // A press keeps the caret and the selection in the text.
    bar.addEventListener('mousedown', (event) => event.preventDefault())
    bar.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-format]') : null
      if (button) applyFormat(area, button.dataset.format as Format)
    })
    const { scrollTop } = body
    lastBodyHtml = ''
    view.replaceWith(area)
    // The view's count and hand-set heading give way to the editor's own.
    body.querySelectorAll('.note-view > .note-stats, .note-view > .note-title').forEach((el) => el.remove())
    area.before(title, bar)
    area.after(stats)
    stats.after(limit)
    limit.after(live)
    // A note already near or over the limit says so as it opens.
    const size = limitOf(area.value)
    limit.textContent = size.message
    live.textContent = size.message
    editing = { id: note.id, area, title, sentTitle: title.value, sentText: area.value, stats, limit, live, level: size.level, prev: area.value }
    paintStats()
    fit(area)
    // The line that was clicked stays about where it was.
    body.scrollTop = scrollTop
    if (focus) area.focus({ preventScroll: true })
    const at = line === null ? area.value.length : lineEndOffset(area.value, line)
    area.setSelectionRange(at, at)
  }

  /** The text, its title or a button of its toolbar: focus moving among them stays in the editor. */
  function inEditor(target: EventTarget | null): boolean {
    if (!editing || !(target instanceof Element)) return false
    return target === editing.area || target === editing.title || target.closest('.format-bar') !== null
  }

  /** The text's own height becomes the editor's least: CSS stretches it over the rest of the pane (app.css). */
  function fit(area: HTMLTextAreaElement): void {
    // Measuring folds the text for a moment, which would scroll a long note back to its top.
    const { scrollTop } = body
    area.style.minHeight = ''
    area.style.flex = 'none'
    area.style.height = '0'
    const content = area.scrollHeight
    area.style.flex = ''
    area.style.height = ''
    area.style.minHeight = `${content}px`
    body.scrollTop = scrollTop
  }

  /** The count line and the title field's hint (the title the text gives). Not a live region: it is not read while typing. */
  function paintStats(): void {
    if (!editing) return
    const { area, title, stats } = editing
    stats.textContent = statsLine(area.value)
    title.placeholder = area.value.trim() ? titleOf(area.value) : 'Title'
  }

  function statsSoon(): void {
    if (!editing) return
    clearTimeout(editing.statsTimer)
    editing.statsTimer = setTimeout(paintStats, STATS_MS)
  }

  /** Saves and shows the note again; a note left empty (no text, no title of its own) is removed, and the bars come back. A failed save keeps its draft, not the editor. */
  function closeEditor(): void {
    if (!editing) return
    save()
    const { id, area, title, statsTimer } = editing
    clearTimeout(statsTimer)
    editing = null
    // A text written elsewhere, once read, shows again; one not read yet is for the worker to see, so it is only asked to remove an empty note.
    const known = notes.find((n) => n.id === id)
    if (!area.value.trim() && !title.value.trim() && known && !known.body.trim()) {
      sentTexts.drop(id)
      drafts.take(id)
      notes = notes.filter((n) => n.id !== id)
      history = prune(history, exists)
      if (last === id) last = null
      void run(orca.plugin.request('notes.remove', { id, ifEmpty: true }), 'Could not delete the note.').then((done) => {
        if ((done as { removed?: number } | null)?.removed === 0) reloadNotes()
      })
    }
    render()
  }

  /** Escape: the editor closes, and focus goes to the button that opens it again, else to the bars. */
  function closeEditorByKey(): void {
    closeEditor()
    restingSpot('edit').focus({ preventScroll: true })
  }

  function commitRemoval(): void {
    if (!removing) return
    const { note, timer } = removing
    clearTimeout(timer)
    removing = null
    // Removed for good: its draft goes, and answers still to come are ignored.
    sentTexts.drop(note.id)
    drafts.take(note.id)
    notes = notes.filter((n) => n.id !== note.id)
    void run(orca.plugin.request('notes.remove', { id: note.id }), 'Could not delete the note.')
  }

  const armRemovalTimer = (): void => {
    if (!removing) return
    clearTimeout(removing.timer)
    removing.timer = setTimeout(() => {
      commitRemoval()
      render()
    }, UNDO_MS)
  }

  /** The note folds away, the bars come back, and a toast offers Undo; the note is only removed once that passes. */
  async function remove(note: Note): Promise<void> {
    if (leaving) return
    leaving = true
    // No editor is left open under the fade. The pane's click closed it before this (or this does): its text was sent then,
    // as the newest save of the note, so the draft held for Undo is decided by that answer, never by older text.
    closeEditor()
    drafts.hold(note.id)
    commitRemoval()
    // Register removal before the fade so pagehide never drops the delete and Undo captures the right history.
    const prevHistory = history
    removing = { note, history: prevHistory, timer: 0 }
    const reduce = reducedMotion.matches
    const frames = reduce
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { opacity: 1, transform: 'none', clipPath: 'inset(0 0 0 0)' },
          { opacity: 0, transform: 'translateY(-6px) scale(0.985)', clipPath: 'inset(0 0 55% 0)' }
        ]
    await body
      .querySelector('.note-view')
      ?.animate(frames, { duration: reduce ? 150 : 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' })
      .finished.catch(() => undefined)
    lastBodyHtml = ''
    leaving = false
    if (removing?.note.id !== note.id) return
    armRemovalTimer()
    if (history === prevHistory) {
      const pruned = prune(prevHistory, exists)
      navigate(currentId(pruned) ? push(pruned, LIST) : pruned, 'back')
    }
    say(undoHtml(), UNDO_MS)
  }

  /**
   * Pins or unpins a note: shown at once, saved through notes.update (which leaves its `updatedAt` alone), and said aloud
   * once the request has answered: the result, or the reason it was refused (and then the note goes back as it was). Until
   * it answers, the pin shows as asked over any read of the store. The row moves, so its pin button keeps the focus
   * (every repaint keeps it), and the row is scrolled into view.
   */
  async function pin(id: string): Promise<void> {
    const note = notes.find((n) => n.id === id)
    if (!note) return
    const seq = (pinSeq.get(id) ?? 0) + 1
    pinSeq.set(id, seq)
    const pinned = note.pinned !== true
    notes = notes.map((n) => (n.id === id ? setPinned(n, pinned) : n))
    pendingPins.set(id, pinned)
    // Asked again: it is not answered any more.
    clearTimeout(pinTimers.get(id))
    pinTimers.delete(id)
    pinAnswered.delete(id)
    pinRuns.set(id, (pinRuns.get(id) ?? 0) + 1)
    render()
    const button = body.querySelector<HTMLElement>(`[data-note-action="pin"][data-id="${CSS.escape(id)}"]`)
    if (button && document.activeElement !== button) button.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'nearest' })
    let failure: string | null = null
    try {
      await orca.plugin.request('notes.update', { id, pinned })
    } catch (error) {
      failure = failText(error, 'Could not update the pin.')
    } finally {
      // The pin counts as asked until the last request of the note has answered.
      const left = (pinRuns.get(id) ?? 1) - 1
      if (left > 0) pinRuns.set(id, left)
      else {
        pinRuns.delete(id)
        // Held until a read that starts from now has landed, and for PIN_HOLD_MS at most.
        pinAnswered.set(id, loadsStarted)
        clearTimeout(pinTimers.get(id))
        pinTimers.set(id, setTimeout(() => dropPin(id), PIN_HOLD_MS))
      }
    }
    if (pinSeq.get(id) !== seq) return
    announcer.say(pinStatus(pinned, note.title, failure))
    if (failure === null) return
    // The announcer has said it: the toast is seen, not read out a second time.
    say(`<span class="notes-undo-text">${esc(failure)}</span>`, 6000, true)
    // Nothing was saved: the stored note, as it was, is shown again.
    void load().catch(() => undefined)
  }

  /** Puts the note back, open again with the same history, with the newest text it had: its draft, if a save failed meanwhile. Nothing is written. */
  function undo(): void {
    if (!removing) return
    clearTimeout(removing.timer)
    const { history: restored, note } = removing
    removing = null
    drafts.release(note.id)
    notes = drafts.apply(notes)
    clearTimeout(barTimer)
    hideBar()
    navigate(restored, 'forward')
    // A read drops a draft whose text is already stored.
    reloadNotes()
  }

  function readFiles(files: Iterable<File>): void {
    const all = [...files]
    const markdown = all.filter((f) => isMarkdownFile(f.name, f.type))
    if (markdown.length < all.length) say('<span class="notes-undo-text">Only .md files open as notes.</span>', 3000)
    for (const file of markdown) {
      if (file.size > NOTE_BYTES) {
        say(`<span class="notes-undo-text">${esc(file.name)} is too big for a note (over ${Math.round(NOTE_BYTES / 1024)} KB).</span>`, 6000)
        continue
      }
      const reader = new FileReader()
      reader.onload = () => void add(String(reader.result ?? ''), file.name)
      reader.onerror = () => say(`<span class="notes-undo-text">Could not read ${esc(file.name)}.</span>`, 4000)
      reader.readAsText(file)
    }
  }

  let sendLoads = 0

  function loadSendRunning(targetId: string, redraw: () => void = () => render()): void {
    const context = sendContext.get()
    if (!context) return
    running = null
    runningError = null
    redraw()
    const loadToken = ++sendLoads
    void context.running().then(
      (list) => {
        if (loadToken !== sendLoads || sendOpen !== targetId) return
        running = list
        runningError = null
        redraw()
      },
      (error: unknown) => {
        if (loadToken !== sendLoads || sendOpen !== targetId) return
        running = null
        runningError = failText(error, 'Could not list the running agents.')
        redraw()
      }
    )
  }

  const flashCopied = (button: HTMLElement, ok: boolean): void => flashCopiedButton(button, ok, COPIED)

  pane.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null
    if (!target) return
    const action = target.closest<HTMLElement>('[data-note-action]')
    const name = action?.dataset.noteAction
    // Words typed a moment ago are shown before the action, which then acts on the pane as it will look.
    if (name) flushSearch()
    // Copying keeps the editor open; any other action saves and closes it first.
    if (editing && action && action.getAttribute('aria-disabled') !== 'true' && name !== 'copy' && name !== 'copy-code' && name !== 'retry' && name !== 'discard') closeEditor()
    const note = current()
    // The words of a checklist line tick it, as its box does; selecting them does not.
    const check =
      target.closest<HTMLElement>('[data-action="check-item"][data-field="note"]') ??
      (window.getSelection()?.toString() ? null : lineBox(target))
    if (check && note) {
      sender.saw(note.id, note.body)
      void send(note.id, toggleChecklistItem(note.body, Number(check.dataset.index)), false)
      render()
      return
    }
    switch (name) {
      case 'collapse':
        fold(!ui.collapsed)
        break
      case 'agent-todos':
      case 'agent-summary': {
        const context = agentContext.get()
        if (!note || !context || asking || action?.getAttribute('aria-disabled') === 'true' || unsaved(note)) break
        const kind: NoteAction = name === 'agent-todos' ? 'todos' : 'summary'
        asking = { id: note.id, action: kind }
        render()
        void run(
          handOver(note, () => orca.plugin.request('notes.agent', { id: note.id, action: kind, ...context })),
          'Could not start the agent on this note.'
        )
          .then((started) => {
            if (started) say('<span class="notes-undo-text">An agent is reading the note.</span>', 4000)
          })
          .finally(() => {
            asking = null
            render()
            agentButtons()
          })
        break
      }
      case 'send-menu': {
        const context = sendContext.get()
        if (!note || !context || action?.getAttribute('aria-disabled') === 'true') break
        sendOpen = sendOpen === note.id ? null : note.id
        running = null
        runningError = null
        render()
        body.querySelector<HTMLElement>('.note-send-toggle')?.focus({ preventScroll: true })
        if (!sendOpen) break
        // It drops from the Send button. The agents' answer redraws the note, so an entrance still running carries on.
        const drop = (at?: number): Animation | undefined => arrive(body.querySelector('.note-send'), 'translateY(-6px) scale(0.98)', undefined, at)
        const entering = drop()
        const redraw = (): void => {
          const at = entering?.playState === 'running' ? Number(entering.currentTime) : null
          render()
          if (at !== null) drop(at)
        }
        loadSendRunning(note.id, redraw)
        break
      }
      case 'send-retry': {
        if (!note || sendOpen !== note.id) break
        loadSendRunning(note.id)
        break
      }
      case 'send-running': {
        const terminalId = action?.dataset.terminal
        if (!note || !terminalId || sendingIds.has(note.id) || unsaved(note)) break
        const to = agentName(running?.find((a) => a.terminalId === terminalId)?.agent ?? null)
        sendNote(note.id, () => handOver(note, () => orca.plugin.request('notes.send', { id: note.id, terminalId })), to)
        break
      }
      case 'send-new': {
        const agent = action?.dataset.agent
        const workspaceId = action?.dataset.workspace
        if (!note || !agent || !workspaceId || sendingIds.has(note.id) || unsaved(note)) break
        sendNote(note.id, () => handOver(note, () => orca.plugin.request('notes.send', { id: note.id, agent, workspaceId })), `a new ${agentName(agent)} session`)
        break
      }
      case 'idea-add':
      case 'idea-dismiss': {
        const { id, kind, text } = action?.dataset ?? {}
        const target = notes.find((n) => n.id === id)
        if (!target || !text || (kind !== 'todo' && kind !== 'summary')) break
        const idea: NoteIdea = { kind, text }
        const gone = (): void => {
          ideas = withoutNoteIdea(ideas, target.id, idea)
          render()
          void run(orca.plugin.request('notes.idea.dismiss', { id: target.id, kind, text }), 'Could not dismiss the suggestion.')
        }
        if (name === 'idea-dismiss') gone()
        else {
          const held = `${target.id}\n${kind}\n${text}`
          if (adding.has(held)) break
          adding.add(held)
          if (kind === 'summary') sender.saw(target.id, target.body)
          // The summary goes as any text of the note does: a failed save keeps it with the rest of the text, and Add tries that text again.
          const summed = (): string => (target.body.includes(`> **Summary:** ${text}`) ? target.body : withSummary(target.body, text))
          void (kind === 'todo' ? run(orca.plugin.request('todos.add', { text }), 'Could not add the to-do.') : send(target.id, summed(), false))
            .then((added) => {
              if (added) gone()
            })
            .finally(() => adding.delete(held))
        }
        break
      }
      case 'new':
        if (creatingNew) break
        creatingNew = true
        paintHead()
        void add('', null, true).finally(() => {
          creatingNew = false
          paintHead()
        })
        break
      case 'clear-search':
        clearSearch()
        render()
        announceFound()
        if (!searchRow.hidden) searchBox.focus({ preventScroll: true })
        break
      case 'reload':
        void startLoad()
        break
      case 'open-file':
        fileInput.click()
        break
      case 'open':
        if (action?.dataset.id) openNote(action.dataset.id)
        break
      case 'back':
        closeNote()
        break
      case 'copy':
        if (note && action) {
          void copyText(editing?.area.value ?? note.body).then((ok) => {
            flashCopied(action, ok)
            announcer.say(ok ? 'Note copied.' : 'Could not copy the note.')
          })
          editing?.area.focus({ preventScroll: true })
        }
        break
      case 'copy-code': {
        const code = action?.closest('.md-code')?.querySelector('pre')?.textContent ?? ''
        if (action) {
          void copyText(code).then((ok) => {
            flashCopied(action, ok)
            announcer.say(ok ? 'Code copied.' : 'Could not copy the code.')
          })
        }
        break
      }
      case 'delete':
        if (note) void remove(note)
        break
      case 'pin': {
        const id = action?.dataset.id ?? note?.id
        if (id) void pin(id)
        break
      }
      case 'undo':
        undo()
        break
      case 'undo-dismiss':
        clearTimeout(barTimer)
        hideBar()
        if (removing) armRemovalTimer()
        ;(body.querySelector<HTMLElement>('.note-row, [data-note-action="back"]') ?? toggle).focus()
        break
      case 'retry':
        void retry()
        break
      case 'discard': {
        const banner = drafts.banner(openId())
        if (banner && !drafts.busy(banner.draft.id)) discard(banner.draft.id)
        break
      }
      case 'edit': {
        // Links, other buttons, and selecting text are not a click to edit; a button that says edit always is.
        const button = target.closest('button[data-note-action="edit"]')
        if (!note || (!button && (target.closest('a, button') || window.getSelection()?.toString()))) break
        const line = Number(target.closest<HTMLElement>('[data-line]')?.dataset.line)
        openEditor(note, Number.isInteger(line) ? line : null)
        break
      }
    }
  })

  /** The editor's text changed: cut to the limit (typing, a paste, or an IME composition once it ends), shown, and saved after a pause. */
  function edited(composing: boolean): void {
    if (!editing) return
    const { area } = editing
    const step = inputStep(editing.prev, area.value, composing)
    if (step.patch) {
      // Only the part past the limit is replaced, so the rest of the text and the view stay as they are. A script change
      // of a textarea may drop the browser's undo history (not checked in Orca's webview): undo after a cut may not go back.
      area.setRangeText(step.patch.text, step.patch.start, step.patch.end, 'end')
      if (step.caret !== null) area.setSelectionRange(step.caret, step.caret)
    }
    editing.prev = step.prev
    if (!composing) paintLimit(step.cut)
    fit(area)
    // The agent buttons follow the text as it is typed: an empty note has nothing to hand over.
    agentButtons()
    statsSoon()
    clearTimeout(editing.timer)
    if (step.save) editing.timer = setTimeout(save, SAVE_MS)
  }

  /** While a note is edited there is no repaint, so its agent buttons are set in place. */
  function agentButtons(): void {
    if (!editing || asking || sendingIds.has(editing.id)) return
    const { area } = editing
    body.querySelectorAll<HTMLElement>('.note-agent .agent-actions button').forEach((button) => {
      // Opened while a request was out, the editor still showed it as asked.
      const label = AGENT_LABELS[button.dataset.noteAction ?? '']
      if (label && button.lastChild && button.lastChild.textContent !== label) button.lastChild.textContent = label
      if (area.value.trim()) button.removeAttribute('aria-disabled')
      else button.setAttribute('aria-disabled', 'true')
    })
  }

  /** The size line, and its live region only when the level changed. */
  function paintLimit(cut: boolean): void {
    if (!editing) return
    const size = limitOf(editing.area.value, cut)
    if (editing.limit.textContent !== size.message) editing.limit.textContent = size.message
    const said = announcement(editing.level, size)
    editing.level = size.level
    if (said !== null) editing.live.textContent = said
  }

  /** The title field changed: saved after the same pause as the text (not while an IME composes). */
  function titled(composing: boolean): void {
    if (!editing) return
    clearTimeout(editing.timer)
    if (!composing) editing.timer = setTimeout(save, SAVE_MS)
  }

  body.addEventListener('input', (event) => {
    if (editing && event.target === editing.area) edited((event as InputEvent).isComposing === true)
    else if (editing && event.target === editing.title) titled((event as InputEvent).isComposing === true)
  })
  body.addEventListener('compositionend', (event) => {
    if (editing && event.target === editing.area) edited(false)
    else if (editing && event.target === editing.title) titled(false)
  })
  body.addEventListener('keydown', (event) => {
    if (!editing) return
    const { area, title } = editing
    if (event.target === title) {
      // While an input method composes, Escape cancels the composition: the editor stays.
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        closeEditorByKey()
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        area.focus({ preventScroll: true })
      }
      return
    }
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>('.format-bar [data-format]') : null
    if (button) {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        closeEditorByKey()
      } else moveInBar(event, button)
      return
    }
    if (event.target !== area) return
    const format = event.isComposing ? null : formatKey(event)
    if (format) {
      event.preventDefault()
      event.stopPropagation()
      applyFormat(area, format)
    } else if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      closeEditorByKey()
    } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      if (enterInList(area)) event.preventDefault()
    }
  })
  // A press on empty space in the pane is not clicking away: focus stays in the editor.
  pane.addEventListener('mousedown', (event) => {
    if (editing && event.target instanceof Element && holdsEditor(event.target)) event.preventDefault()
  })
  // Clicking away closes the editor; leaving the app keeps it open. A pane action closes it on click instead, so its button survives.
  body.addEventListener('focusout', (event) => {
    if (!inEditor(event.target)) return
    // Moving between the title, the toolbar and the text stays in the editor.
    if (inEditor(event.relatedTarget)) return
    if (event.relatedTarget instanceof Element && pane.contains(event.relatedTarget) && event.relatedTarget.closest('[data-note-action]')) return
    if (document.hasFocus()) closeEditor()
    else save()
  })
  // If keyboard focus moved from the editor to a header button and then left the Notes pane completely, close and flush.
  pane.addEventListener('focusout', (event) => {
    if (!editing) return
    if (event.relatedTarget instanceof Node && pane.contains(event.relatedTarget)) return
    if (document.hasFocus()) closeEditor()
    else save()
  })

  // Pause the Notes Undo window while focused or hovered so keyboard/SR users do not lose the note mid-interaction.
  const pauseRemoval = (): void => {
    if (!removing) return
    clearTimeout(removing.timer)
    clearTimeout(barTimer)
  }
  const resumeRemoval = (): void => {
    if (!removing || bar.hidden) return
    const hoverCapable = typeof matchMedia !== 'function' || matchMedia('(hover: hover)').matches
    if ((hoverCapable && bar.matches(':hover')) || (document.activeElement && bar.contains(document.activeElement))) return
    armRemovalTimer()
    clearTimeout(barTimer)
    barTimer = setTimeout(hideBar, UNDO_MS)
  }
  bar.addEventListener('focusin', pauseRemoval)
  bar.addEventListener('focusout', resumeRemoval)
  bar.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return
    pauseRemoval()
  })
  bar.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return
    resumeRemoval()
  })

  // Pasting markdown into the pane (not into the editor) makes a note of it.
  pane.addEventListener('paste', (event) => {
    if (editing || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!text.trim()) return
    event.preventDefault()
    void add(text, null)
  })

  // The search: the bars filter as you type; Escape empties the box first (and only then goes on to its usual job).
  // The bars filter SEARCH_MS after the last key (a note action or Esc does not wait for it).
  searchBox.addEventListener('input', () => {
    clearTimeout(searchRender)
    searchRender = setTimeout(applySearch, SEARCH_MS)
  })
  searchBox.addEventListener('keydown', (event) => {
    if (!escClearsSearch({ key: event.key, composing: event.isComposing, value: searchBox.value })) return
    event.preventDefault()
    event.stopPropagation()
    clearSearch()
    render()
    announceFound()
  })

  fileInput.addEventListener('change', () => {
    if (fileInput.files) readFiles(fileInput.files)
    fileInput.value = ''
  })

  const carriesFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false
  const clearDrop = (): void => {
    pane.classList.remove('is-drop')
  }
  pane.addEventListener('dragover', (event) => {
    if (!carriesFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    pane.classList.add('is-drop')
  })
  pane.addEventListener('dragleave', (event) => {
    if (!(event.relatedTarget instanceof Node && pane.contains(event.relatedTarget))) clearDrop()
  })
  pane.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return
    event.preventDefault()
    clearDrop()
    if (event.dataTransfer) readFiles(event.dataTransfer.files)
  })
  document.addEventListener('dragend', clearDrop)
  window.addEventListener('blur', clearDrop)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') clearDrop()
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') clearDrop()
  })
  // A file dropped elsewhere in the panel must not replace the page.
  for (const type of ['dragover', 'drop'] as const) {
    document.addEventListener(type, (event) => {
      if (carriesFiles(event) && !(event.target instanceof Node && pane.contains(event.target))) event.preventDefault()
    })
  }

  // The divider: drag, arrow keys, or a double click to reset to half.
  let splitFrame = 0
  const flushSplit = (): void => {
    if (splitFrame) {
      cancelAnimationFrame(splitFrame)
      splitFrame = 0
    }
  }
  const setSplit = (split: number, persist: boolean): void => {
    settleFold()
    const next = clampSplit(split)
    if (persist) {
      flushSplit()
      saveUi({ split: next })
      showSplit(next)
    } else {
      ui = { ...ui, split: next }
      if (!splitFrame) {
        splitFrame = requestAnimationFrame(() => {
          splitFrame = 0
          pane.style.setProperty('--notes-split', String(ui.split))
        })
      }
    }
  }
  // Every end of a drag (release, cancelled pointer, lost capture, blur, Escape) cleans up the same way; Escape puts the divider back.
  let splitBeforeDrag = ui.split
  let grabY = 0
  attachDividerDrag(divider, { win: window }, {
    start: (clientY) => {
      splitBeforeDrag = ui.split
      grabY = clientY
    },
    // By how far the pointer has moved, so the divider does not jump to it from wherever on the handle it was taken.
    move: (clientY) => setSplit(splitBeforeDrag + (grabY - clientY) / innerHeight, false),
    end: (cancelled) => setSplit(cancelled ? splitBeforeDrag : ui.split, true)
  })
  divider.addEventListener('dblclick', () => setSplit(0.5, true))
  divider.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      setSplit(ui.split + (event.key === 'ArrowUp' ? 0.05 : -0.05), true)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      setSplit(0.5, true)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setSplit(1, true)
    } else if (event.key === 'End') {
      event.preventDefault()
      setSplit(0, true)
    }
  })

  // The page goes: what was typed in the last SAVE_MS is sent now. An editor left empty is only saved, not taken for closed.
  addEventListener('pagehide', () => {
    save()
    commitRemoval()
  })

  const readSetting = (): Promise<void> =>
    patiently(() => orca.settings.get(NOTES_SETTING)).then(
      (value) => {
        enabled = value !== false
        if (!enabled) closeEditor()
        render()
      },
      () => undefined
    )

  agentContext.changed = () => render()
  orca.storage.onDidChange(({ key }) => {
    if (key === NOTES_KEY) reloadNotes()
    if (key === NEW_NOTE_KEY) takeNewNote()
    if (key === NOTE_IDEAS_KEY) void loadIdeas().catch(() => undefined)
  })
  orca.settings.onDidChange(({ key }) => {
    if (key === NOTES_SETTING) void readSetting()
  })

  async function loadIdeas(): Promise<void> {
    ideas = parseNoteIdeas(await patiently(() => orca.storage.get(NOTE_IDEAS_KEY)))
    render()
  }

  function startLoad(): Promise<void> {
    if (startingLoad) return startingLoad
    loadError = null
    if (enabled) render()
    const pendingLoad = (async () => {
      void loadIdeas().catch(() => undefined)
      if (!uiLoaded) {
        try {
          ui = parseNotesUi(await patiently(() => orca.storage.get(NOTES_UI_KEY)))
          uiLoaded = true
          // The note open last time opens again, with the bars one step back.
          if (ui.selected && currentId(history) === null) history = push(history, { kind: 'details', id: ui.selected })
        } catch {
          ui = parseNotesUi(null)
        }
      }
      await readSetting()
      try {
        await load()
        takeNewNote()
      } catch (error: unknown) {
        loadError = failText(error, 'Could not load the scratchpad.')
        render()
      }
    })().finally(() => {
      startingLoad = null
    })
    startingLoad = pendingLoad
    return pendingLoad
  }

  void startLoad()

  return {
    pane,
    canGo: (direction) => enabled && !ui.collapsed && (direction === 'back' ? canBack(history) : canForward(history)),
    go: (direction) => navigate(direction === 'back' ? back(history) : forward(history), direction),
    close: () => {
      if (!enabled || ui.collapsed || !current()) return false
      // Esc takes the Send list first.
      if (sendOpen) {
        sendOpen = null
        render()
        body.querySelector<HTMLElement>('.note-send-toggle')?.focus({ preventScroll: true })
        return true
      }
      closeNote()
      return true
    },
    search: () => {
      if (!enabled || searchRow.hidden) return false
      searchBox.focus()
      return true
    },
    undo: () => {
      if (!removing) return false
      undo()
      return true
    }
  }
}
