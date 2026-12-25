// What the CLI's `note`, `needs`, `wait`, `block`, `unwait` and `unblock` change, worked out on the to-do as it is
// now (todos.amend). The CLI used to read the to-do and write its notes or whole wait back, so an edit made in the
// panel in between was lost.
import { BLOCK, splitHead, WAIT } from '../bin/next.mjs'
import { checklistItems, toggleChecklistItem, type Todo, type Wait } from './model'
import { redactSecrets } from './redact'

/** The old first line of the notes that each part of a wait replaces. */
const HEAD_OF: Record<string, string> = { for: WAIT, by: BLOCK }
const PARTS = ['for', 'by', 'until'] as const

/** Whether the request sets a blocker: only then is it checked, so one since done does not refuse other changes. */
export const asksBlocker = (input: unknown): boolean => typeof (input as { wait?: { by?: unknown } | null }).wait?.by === 'string'

/**
 * A `todos.update` wait typed over `base`, applied to `current`: only the parts the typing changed, so what was set or
 * cleared since (the CLI's `wait`, `block`) stays. null when nothing is left.
 */
export function mergeWait(typed: Wait | null, base: Wait, current: Wait | undefined): Wait | null {
  const next: Wait = { ...current }
  for (const part of PARTS) {
    const value = typed?.[part]
    if (value === base[part]) continue
    if (value === undefined) delete next[part]
    else next[part] = value
  }
  return Object.keys(next).length ? next : null
}

/**
 * The fields of a `todos.update` for what was asked, or a string naming what is wrong. `append` adds an entry to the
 * notes; `status` can only move to review; `wait` sets the parts it names and clears those sent as null; `check`
 * ticks the checklist item of that number (from 1) in the description, and never unticks one; with `text`, only while that
 * item still reads so.
 */
export function amendPatch(todo: Todo, input: unknown): Record<string, unknown> | string {
  const { append, status, wait, check, text } = input as Record<string, unknown>
  if (append !== undefined && (typeof append !== 'string' || !append.trim())) return 'append must be a non-empty string'
  if (status !== undefined && status !== 'review') return 'status must be "review"'
  if (wait !== undefined && (typeof wait !== 'object' || wait === null || Array.isArray(wait))) {
    return 'wait must be { for?, by?, until? }, null clearing a part'
  }
  const items = check === undefined ? [] : checklistItems(todo.description)
  const item = typeof check === 'number' ? items[check - 1] : undefined
  if (check !== undefined && !item) return `no checklist item ${String(check)}: ${todo.ref} has ${items.length}`
  // The number was picked from an earlier read: an item added or removed above since would move another one there.
  if (item && text !== undefined && item.text !== text) return `checklist item ${String(check)} of ${todo.ref} changed: list it again`
  const patch: Record<string, unknown> = {}
  if (item && !item.done) patch.description = toggleChecklistItem(todo.description, item.at)
  let notes = todo.notes
  if (wait) {
    const merged: Record<string, unknown> = { ...todo.wait, ...wait }
    for (const [part, value] of Object.entries(merged)) if (value === null) delete merged[part]
    // Sent when it differs, or names a blocker (checked even when it is the same one). An unknown part is sent on, to be refused.
    const other = Object.keys(merged).some((part) => !(PARTS as readonly string[]).includes(part))
    if (asksBlocker(input) || other || PARTS.some((part) => merged[part] !== todo.wait?.[part])) {
      patch.wait = Object.keys(merged).length ? merged : null
    }
    const drop = Object.keys(wait).flatMap((part) => HEAD_OF[part] ?? [])
    const { head, body } = splitHead(notes)
    const kept = head.filter((line: string) => !drop.some((prefix) => line.startsWith(prefix)))
    // With no head line left, the blank line under it would be the first one: it goes too.
    const rest = kept.length ? body : body.slice(body.findIndex((line: string) => line.trim()) >>> 0)
    if (kept.length !== head.length) notes = [...kept, ...rest].join('\n')
  }
  // A note that would open the notes with a head line's words is not the to-do's wait or blocker: it is marked as a note.
  if (typeof append === 'string') {
    const safeAppend = redactSecrets(append)
    notes = notes.trimEnd() ? `${notes.trimEnd()}\n\n${safeAppend}` : [WAIT, BLOCK].some((head) => safeAppend.trimStart().startsWith(head)) ? `Note: ${safeAppend}` : safeAppend
  }
  if (notes !== todo.notes) patch.notes = notes
  if (status) patch.status = status
  return patch
}
