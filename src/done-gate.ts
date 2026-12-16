import { CHECK_LINE, fencedLines, NEEDS_YOU_LINE, type Todo } from './model'

/** The setting that holds an agent's done report while its checklist has unchecked items; off by default, and only with Agent reports and `reports.tick` on. */
export const GATE_SETTING = 'reports.gate'

/** At most this many open items are named in the Needs you line; the rest are counted. */
export const GATE_LIST_MAX = 5
/** An item longer than this is cut in the Needs you line. */
const ITEM_SHOW_MAX = 80

/** Who made the done: only an agent's is held; a person's own tick never is. */
export type DoneSource = 'agent' | 'person'

export type GateVerdict = { hold: false } | { hold: true; open: number; items: string[]; line: string }

/** The unchecked items of the checklist in `description`, in order; lines in fenced code are not boxes. */
export function openItems(description: string): string[] {
  const lines = description.split(/\r?\n/)
  const fenced = fencedLines(lines)
  const open: string[] = []
  for (const [i, line] of lines.entries()) {
    const match = fenced[i] ? null : CHECK_LINE.exec(line)
    if (match && match[2] === ' ') open.push(line.slice(match[0].length).trim())
  }
  return open
}

/** `item` as the Needs you line names it: at most ITEM_SHOW_MAX characters (not UTF-16 units, so an emoji is never cut in half). */
const show = (item: string): string => {
  const chars = [...(item || '(no text)')]
  return chars.length > ITEM_SHOW_MAX ? `${chars.slice(0, ITEM_SHOW_MAX - 1).join('')}…` : chars.join('')
}

/**
 * Whether a done report of `todo` is held: `on` (the setting, with Agent reports and ticks on), the done is `source`'s
 * agent, and the to-do's own checklist (its description; sub-issues are not part of it) has an unchecked item. A to-do
 * with no checklist, or with every item checked, is never held. `line` is the text after `Needs you:`.
 */
export function doneGate(todo: Pick<Todo, 'description'>, on: boolean, source: DoneSource): GateVerdict {
  if (!on || source !== 'agent') return { hold: false }
  const all = openItems(todo.description)
  if (!all.length) return { hold: false }
  const items = all.slice(0, GATE_LIST_MAX).map(show)
  const more = all.length - items.length
  const line = `${all.length} checklist item${all.length === 1 ? '' : 's'} still open: ${items.join('; ')}${more > 0 ? `; and ${more} more` : ''}`
  return { hold: true, open: all.length, items, line }
}

/** How many items the newest Needs you line of `notes` says the done gate left open; 0 when it is not a gate line. */
export function heldCount(notes: string): number {
  const lines = notes.split(/\r?\n/).filter((l) => l.startsWith(NEEDS_YOU_LINE))
  const match = /^Needs you: (\d+) checklist items? still open:/.exec(lines[lines.length - 1] ?? '')
  return match ? Number(match[1]) : 0
}
