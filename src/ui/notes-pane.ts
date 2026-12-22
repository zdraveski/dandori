// What the Notes pane decides, as pure functions: notes.ts reads the page into plain data, asks here, and acts on the answer.
import { setPinned, type Note } from '../notes'

/** Where focus was in the pane before a repaint replaced its buttons: a button found again by its action and note, or the search box with its caret. */
export type FocusMark =
  | { kind: 'action'; action: 'pin' | 'open'; id: string }
  /** `start` and `end` null: the caret goes to the end. */
  | { kind: 'search'; start: number | null; end: number | null; direction: 'forward' | 'backward' | 'none' }

const END: FocusMark = { kind: 'search', start: null, end: null, direction: 'none' }

/**
 * The spot to come back to, from facts about the focused element. Only a button that can be found again counts: the pin
 * and the open button of a note (the row's, or the toolbar's pin in an open note), and the search box. null: focus was not
 * on one of them, so the page is left as it is.
 */
export function focusMarkOf(at: {
  inSearch: boolean
  inBody: boolean
  action: string | null
  id: string | null
  selection: { start: number; end: number; direction: 'forward' | 'backward' | 'none' } | null
}): FocusMark | null {
  if (at.inSearch) return at.selection ? { kind: 'search', ...at.selection } : END
  if (at.inBody && at.id && (at.action === 'pin' || at.action === 'open')) return { kind: 'action', action: at.action, id: at.id }
  return null
}

/**
 * The selector that finds a focused control of an open note again after a repaint, from its data attributes: a button by
 * its action, a row of the Send list or a suggestion also by what it is for, or a checklist box.
 */
export function heldSelector(data: { noteAction?: string; terminal?: string; agent?: string; kind?: string; text?: string; action?: string; index?: string }, escape: (value: string) => string): string {
  if (data.action === 'check-item') return `[data-action="check-item"][data-index="${data.index}"]`
  const { noteAction, terminal, agent, kind, text } = data
  return `[data-note-action="${noteAction}"]${terminal ? `[data-terminal="${escape(terminal)}"]` : ''}${agent ? `[data-agent="${escape(agent)}"]` : ''}${kind && text ? `[data-kind="${kind}"][data-text="${escape(text)}"]` : ''}`
}

/** Where focus goes when the page changes under it: an opened note's Back button, else (on the bars) the row of the note just left. */
export function pageFocus(opened: string | null, left: string | null, escape: (value: string) => string): string | null {
  if (opened) return '[data-note-action="back"]'
  return left ? `[data-note-action="open"][data-id="${escape(left)}"]` : null
}

/** The note buttons on the page after a repaint (those with an action and a note), and whether the search box shows. */
export type Present = { rows: readonly { action: string; id: string }[]; search: boolean }

/**
 * Where focus goes after the repaint: the same button or the search box when it is still there. A pin that is gone falls back
 * to the open button of the same row, then to the search box; an open button that is gone, to the search box. With none of
 * those (a note was opened, the pane is empty), null: the page keeps what it did.
 */
export function refocusPlan(mark: FocusMark | null, present: Present): FocusMark | null {
  if (!mark) return null
  if (mark.kind === 'search') return present.search ? mark : null
  const has = (action: string): boolean => present.rows.some((row) => row.action === action && row.id === mark.id)
  if (has(mark.action)) return mark
  if (mark.action === 'pin' && has('open')) return { kind: 'action', action: 'open', id: mark.id }
  return present.search ? END : null
}

/** The search box is hidden when notes are off, folded, empty, not loaded, being written, or a note is open: it belongs to the bars. */
export const searchHidden = (at: { enabled: boolean; collapsed: boolean; empty: boolean; loaded: boolean; count: number; editing: boolean; noteOpen: boolean }): boolean =>
  !at.enabled || at.collapsed || at.empty || !at.loaded || at.count === 0 || at.editing || at.noteOpen

/** No notes left to search (once they have loaded): the box is emptied for the next one. */
export const searchOutdated = (at: { loaded: boolean; count: number; query: string }): boolean => at.loaded && at.count === 0 && at.query !== ''

/** Esc in the box clears a box with text, outside an input-method composition; an empty box leaves Esc to its usual job. */
export const escClearsSearch = (at: { key: string; composing: boolean; value: string }): boolean => at.key === 'Escape' && !at.composing && at.value !== ''

/**
 * The notes as stored, with the pins still being saved shown as asked (`pending`: note id → pinned): a read that lands
 * while the request runs does not flip the pin back and forth. A note with nothing pending is the same object.
 */
export function overlayPins(notes: readonly Note[], pending: ReadonlyMap<string, boolean>): Note[] {
  if (!pending.size) return [...notes]
  return notes.map((n) => {
    const asked = pending.get(n.id)
    return asked === undefined || (n.pinned === true) === asked ? n : setPinned(n, asked)
  })
}

/**
 * The pins a read must still show as asked. `answered` holds, for a pin whose request has answered, the number of reads
 * started by then: a read that started after that saw the store with the write, so its pin is released; an older read
 * may have read before the write and lands late, so the pin is held. A pin not yet answered is always held.
 */
export function heldPins(pending: ReadonlyMap<string, boolean>, answered: ReadonlyMap<string, number>, started: number): Map<string, boolean> {
  const held = new Map<string, boolean>()
  for (const [id, pinned] of pending) {
    const at = answered.get(id)
    if (at === undefined || started <= at) held.set(id, pinned)
  }
  return held
}

/** What takes a press in the note pane. A disabled button does not, and the note's scroll box (focusable, `tabindex="-1"`) does not. */
export const PRESSABLE = 'button:not(:disabled):not([aria-disabled="true"]), a[href], input, textarea, select, label, summary'

/** Whether a press at `target` keeps focus in the note editor: empty space would take it, and a note left empty is then removed. */
export const holdsEditor = (target: { closest(selector: string): unknown }): boolean => !target.closest(PRESSABLE)

/** Whether the toast that shows a refusal is read out: not when the status line has said it already (once is enough). */
export const toastHiddenFromReaders = (alsoAnnounced: boolean): boolean => alsoAnnounced

/** What a screen reader is told once a pin request has answered: the result, or the reason when it was refused. */
export const pinStatus = (pinned: boolean, title: string, failure: string | null): string =>
  failure === null ? `${pinned ? 'Pinned' : 'Unpinned'}: ${title}` : `Could not ${pinned ? 'pin' : 'unpin'} ${title}: ${failure}`
