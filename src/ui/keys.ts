/** The single-letter keys: n for a new to-do, s for its status, p for its priority, x to select a row. */
export type LetterAction = 'new' | 'status' | 'priority' | 'select'

type Press = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat' | 'isComposing'>

const LETTERS: Record<string, LetterAction> = { n: 'new', s: 'status', p: 'priority', x: 'select' }

/** What a key press asks for; null while `busy` (typing, or in a menu or page), with a modifier, held down or composing. */
export function letterKey(event: Press, busy: boolean): LetterAction | null {
  if (busy || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || event.isComposing) return null
  return Object.hasOwn(LETTERS, event.key) ? LETTERS[event.key] : null
}

/**
 * `/`: the notes' search when the keys are in the notes and it has one to show, else the to-dos' search, unless `covered`
 * (details or a page over it). Whether the press was used.
 */
export function slashSearch(inNotes: boolean, searchNotes: () => boolean, covered: boolean, searchTodos: () => void): boolean {
  if (inNotes && searchNotes()) return true
  if (covered) return false
  searchTodos()
  return true
}
