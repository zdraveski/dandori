// The details' "Waiting on" property: what an edit sends, and the blocker's link and picker.
import { isDone, parseWait, waitProblem, type Todo, type Wait } from '../model'
import { parentLinkHtml, type MenuItem } from './view'

/** One part of a wait as typed; '' drops it. `until` is a datetime-local value, local time. */
export type WaitChange = { for?: string; by?: string; until?: string }

/** A stored time as a datetime-local value; '' without one. */
export function localInput(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}

/** A refusal as a sentence, without the field's name in front. */
export function waitRefusal(message: string): string {
  const said = message.replace(/^wait(\.\w+)?:? /, '')
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}${/[.!?]$/.test(said) ? '' : '.'}`
}

/**
 * The whole wait to send after `change` (null: drop all of it), since `todos.update` replaces it; an error to show instead; or
 * null when nothing changes.
 */
export function editWait(todos: readonly Todo[], id: string, change: WaitChange | null, now: number): { wait: Wait | null } | { error: string } | null {
  const old = todos.find((t) => t.id === id)?.wait
  if (change === null) return old ? { wait: null } : null
  const next: Wait = { ...old }
  if (change.for !== undefined) {
    const text = change.for.replace(/\s+/g, ' ').trim()
    if (text) next.for = text
    else delete next.for
  }
  if (change.by !== undefined) {
    if (change.by) next.by = change.by
    else delete next.by
  }
  // Compared as the field shows it, so a stored time's seconds stay.
  if (change.until !== undefined && change.until !== localInput(old?.until)) {
    if (change.until) next.until = change.until
    else delete next.until
  }
  if (next.for === old?.for && next.by === old?.by && next.until === old?.until) return null
  if (!next.for && !next.by && !next.until) return { wait: null }
  const wait = parseWait(next)
  if (typeof wait === 'string') return { error: waitRefusal(wait) }
  if (!wait) return { wait: null }
  if (wait.by && wait.by !== old?.by) {
    const problem = waitProblem(todos, id, wait.by)
    if (problem) return { error: waitRefusal(problem) }
  }
  if (wait.until && next.until !== old?.until && Date.parse(wait.until) <= now) return { error: 'That time has already passed. Pick a later one.' }
  return { wait }
}

/** Open to-dos `id` could wait for, narrowed by `typed` (title or address). A loop is left in the list and refused on picking, so it says why. */
export function blockerItems(todos: readonly Todo[], id: string, typed: string): MenuItem[] {
  const q = typed.trim().toLowerCase()
  return todos
    .filter((t) => t.id !== id && !isDone(t) && (!q || t.title.toLowerCase().includes(q) || t.ref.toLowerCase().includes(q)))
    .slice(0, 50)
    .map((t) => ({ value: t.id, label: t.title, ...(t.ref ? { hint: t.ref } : {}) }))
}

/** The blocking to-do as the Parent property shows a parent: a link that opens it, and × to stop waiting on it. */
export function waitByHtml(todo: Todo, todos: readonly Todo[]): string {
  const by = todo.wait?.by
  const blocker = by ? todos.find((t) => t.id === by) : undefined
  return blocker ? parentLinkHtml(blocker, { action: 'wait-unblock', verb: 'Stop waiting on', title: 'Remove' }) : ''
}
