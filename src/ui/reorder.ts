// Moving a to-do with the keyboard (Alt+Up, Alt+Down): the drag's move, one place at a time, said aloud.
import type { Status, Todo } from '../model'

export type Step = -1 | 1

/** A row or card in a drop zone, in the order drawn, as the keyboard move reads it. */
export type Slot = { id: string; child: boolean; leaving: boolean }

/**
 * Alt+Up or Alt+Down on `id` among the `slots` of its drop zone, whose status is `zone`: what to send to `todos.move` (null at either
 * end) and what to say. Null when `id` is not drawn there or not found.
 */
export function keyMove(
  slots: readonly Slot[],
  id: string,
  zone: Status,
  step: Step,
  find: (id: string) => Pick<Todo, 'title' | 'parentId' | 'status'> | undefined
): { move: { status: Status; beforeId: string | null } | null; said: string } | null {
  const me = slots.find((s) => s.id === id)
  const todo = find(id)
  if (!me || !todo) return null
  // Top rows move among the top rows of their zone, in its status. A sub-issue drawn under its parent (the nested list puts it in the
  // parent's zone) moves among that parent's sub-issues of its own status and keeps it: todos.move orders one status at a time.
  const near = (s: Slot): boolean => {
    if (s.leaving || s.child !== me.child) return false
    if (!me.child) return true
    const other = find(s.id)
    return other?.parentId === todo.parentId && other.status === todo.status
  }
  const at = stepMove(
    slots.filter(near).map((s) => s.id),
    id,
    step
  )
  if (!at) return { move: null, said: endText(todo.title, step) }
  return { move: { status: me.child ? todo.status : zone, beforeId: at.beforeId }, said: movedText(todo.title, at.position, at.total) }
}

/**
 * What a drag takes from `item`, the row or card the pointer took hold of at dragstart: its id and whether it is drawn nested (a
 * sub-issue row under its parent). Read from that item alone: the same to-do is drawn more than once (the board tab also paints the
 * nested list, hidden), so a search of the page by id may find another copy, nested where the card is not. Null with no id.
 */
export function grabbed(item: { dataset: { dragId?: string }; classList: { contains(name: string): boolean } }): { id: string; child: boolean } | null {
  const id = item.dataset.dragId
  return id ? { id, child: item.classList.contains('is-child') } : null
}

/**
 * What a top row or card dropped above `over` lands before. A nested sub-issue is ordered by its own (late) `order`, so landing before it
 * would put the row at the end of the zone: dropped on a sub-issue the pointer is below its parent's middle, so the row lands after the
 * parent's last sub-issue, before the next top row (null: the end).
 */
function besideGroup(slots: readonly Slot[], id: string, over: string | null): string | null {
  const at = over === null ? -1 : slots.findIndex((s) => s.id === over)
  if (at < 0 || !slots[at].child) return over
  return slots.slice(at + 1).find((s) => !s.child && !s.leaving && s.id !== id)?.id ?? null
}

/**
 * A drop of `id` in the zone `slots` (status `zone`), the pointer above the row `over` (null: below them all): what to send to
 * `todos.move`, or null when nothing would change. A top row or card goes where the zone and `over` say. A sub-issue drawn nested
 * (`child`) sits in its parent's zone, so the zone's status is not its own: it keeps its status and lands before the first of its
 * parent's sub-issues of that status at or after `over` (the end of them when there is none), as todos.move orders one status at a time.
 * Dropped in a zone that is not its parent's it is not among `slots`, and nothing changes.
 */
export function dragMove(
  slots: readonly Slot[],
  id: string,
  child: boolean,
  over: string | null,
  zone: Status,
  find: (id: string) => Pick<Todo, 'parentId' | 'status'> | undefined
): { status: Status; beforeId: string | null } | null {
  if (child && !slots.some((s) => s.id === id)) return null
  const todo = find(id)
  if (!todo) return null
  if (!child || !todo.parentId) return { status: zone, beforeId: besideGroup(slots, id, over) }
  const kin = slots.filter((s) => {
    if (s.leaving || !s.child) return false
    const other = find(s.id)
    return other?.parentId === todo.parentId && other.status === todo.status
  })
  const from = over === null ? slots.length : slots.findIndex((s) => s.id === over)
  const beforeId = kin.find((s) => s.id !== id && slots.indexOf(s) >= from)?.id ?? null
  const at = kin.findIndex((s) => s.id === id)
  // Already there: the sibling it would land before is the one after it now.
  if (at >= 0 && (kin[at + 1]?.id ?? null) === beforeId) return null
  return { status: todo.status, beforeId }
}

/**
 * Where `id` goes one `step` along `ids`, its neighbours in view order: the to-do it lands before for `todos.move`
 * (null: the end), its new place counted from 1, and how many there are. Null at either end or when `id` is not there.
 */
export function stepMove(ids: readonly string[], id: string, step: Step): { beforeId: string | null; position: number; total: number } | null {
  const at = ids.indexOf(id)
  const to = at + step
  if (at < 0 || to < 0 || to >= ids.length) return null
  // Down passes the next one: it lands before the one after that.
  const beforeId = step < 0 ? ids[to] : (ids[to + 1] ?? null)
  return { beforeId, position: to + 1, total: ids.length }
}

export const movedText = (title: string, position: number, total: number): string => `Moved ${title} to position ${position} of ${total}`

export const endText = (title: string, step: Step): string => `${title} is already ${step < 0 ? 'first' : 'last'}`
