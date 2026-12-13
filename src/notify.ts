// Desktop notifications: an agent on a to-do needs you (or reported it is stuck), or an agent ticked a to-do done.
// Each event notifies once. The `notified` storage key records the events already seen, so a worker
// restart does not repeat them; an event older than NOTIFY_GRACE_MS (Orca was closed) is recorded
// without a notification, and more than NOTIFY_MAX_SEPARATE at once share one notification.
// The record, the 12-hour grace and the shared notification follow the due reminders of orca-todos
// by uttam-gelot (MIT), src/worker/reminders.ts.
import { agentNeedsYou, isDone, NEEDS_YOU_LINE, sessionKey, type Todo } from './model'

export const NOTIFIED_KEY = 'notified'
export const NOTIFICATIONS_SETTING = 'notifications.enabled'
export const NOTIFY_GRACE_MS = 12 * 60 * 60 * 1000
/** More events than this at once share one notification. */
export const NOTIFY_MAX_SEPARATE = 3
const BODY_MAX = 200
const TITLE = 'Dandori'

/** `need`: the agents (to-do id and session key) that needed you when last seen; `done`: the agent ticks (to-do id and done time) already told. */
export type Notified = { need: string[]; done: string[] }

export type Notice = { title: string; body: string }

/** `id` is the to-do's; `line` marks the need its Needs you line gives; `held`, a line out of review: recorded, never shown. */
type Event = { kind: keyof Notified; key: string; at: number; text: string; id: string; line?: true; held?: true }

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [])

/** The stored record; null when there is none yet (the first run). */
export function parseNotified(value: unknown): Notified | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  return { need: strings(r.need), done: strings(r.done) }
}

const clip = (text: string): string => (text.length > BODY_MAX ? `${text.slice(0, BODY_MAX - 1)}…` : text)

function events(todos: readonly Todo[]): Event[] {
  const out: Event[] = []
  for (const todo of todos) {
    const ref = todo.ref || todo.id
    if (isDone(todo)) {
      if (todo.doneBy && todo.doneAt !== null)
        out.push({ kind: 'done', key: `${todo.id} ${todo.doneAt}`, at: todo.doneAt, text: `${ref} done by ${todo.doneBy}: ${todo.title}`, id: todo.id })
      continue
    }
    for (const s of todo.sessions) {
      if (agentNeedsYou(s)) out.push({ kind: 'need', key: `${todo.id} ${sessionKey(s)}`, at: s.at, text: `${ref} needs you: ${todo.title}`, id: todo.id })
    }
    // An agent reported stuck (or `dandori needs` wrote it): in review with a "Needs you:" line; keyed by that line, so a new one
    // notifies again. Out of review (an agent works on it again) the line is held: it stays recorded, so back in review it is not news.
    const line = todo.notes.split('\n').filter((l) => l.startsWith(NEEDS_YOU_LINE)).pop()
    if (line) {
      const held = todo.status === 'review' ? {} : { held: true as const }
      out.push({ kind: 'need', key: `${todo.id} ${line}`, at: todo.updatedAt, text: `${ref} needs you: ${todo.title}`, id: todo.id, line: true, ...held })
    }
  }
  return out
}

/**
 * The notifications to show for `shown` now, and the record to store; with no record yet (`before` null), none to show.
 * `shown` is `todos` (the stored list) without what should not notify now (agents whose terminal is gone): the record
 * keeps a dropped one already told, so a later check that cannot drop it (the agent list failed) does not take it for
 * new, but not one never shown, which notifies once it is.
 */
export function planNotices(
  todos: readonly Todo[],
  before: Notified | null,
  now: number,
  shown: readonly Todo[] = todos
): { notices: Notice[]; record: Notified } {
  const stored = events(todos)
  const all = shown === todos ? stored : events(shown)
  const recent = (e: Event): boolean => now - e.at <= NOTIFY_GRACE_MS
  // An agent that needs you stays recorded while it does, so it notifies again only after it works again;
  // a tick needs keeping only while it is recent, since an old one never notifies.
  const told = new Set(before?.need ?? [])
  const needs = before === null ? stored : [...all, ...stored.filter((e) => told.has(e.key))]
  const record: Notified = {
    need: [...new Set(needs.filter((e) => e.kind === 'need').map((e) => e.key))],
    done: [...new Set(stored.filter((e) => e.kind === 'done' && recent(e)).map((e) => e.key))]
  }
  // The first run (no record yet) only seeds it: what was there before Dandori could notify is not news.
  if (before === null) return { notices: [], record }
  const seen = { need: told, done: new Set(before.done) }
  // An agent that reports stuck usually stops and waits too: its need and the to-do's Needs you line are one notice,
  // whichever comes first. The line is quiet while an agent on the to-do needs you; an agent is quiet once the line was told.
  const agentNeeds = new Set(all.filter((e) => e.kind === 'need' && !e.line).map((e) => e.id))
  const lineTold = new Set(all.filter((e) => e.line && !e.held && seen.need.has(e.key)).map((e) => e.id))
  const quiet = (e: Event): boolean => (e.line ? agentNeeds.has(e.id) : e.kind === 'need' && lineTold.has(e.id))
  const fresh = all.filter((e) => !e.held && !seen[e.kind].has(e.key) && recent(e) && !quiet(e))
  const notices =
    fresh.length > NOTIFY_MAX_SEPARATE
      ? [{ title: `${TITLE}: ${fresh.length} to-dos changed`, body: clip(fresh.map((e) => e.text).join('\n')) }]
      : fresh.map((e) => ({ title: TITLE, body: clip(e.text) }))
  return { notices, record }
}

/** Whether storing `next` would change nothing; no record and an empty one are the same. */
export const sameNotified = (before: Notified | null, next: Notified): boolean =>
  (before?.need ?? []).join('\n') === next.need.join('\n') && (before?.done ?? []).join('\n') === next.done.join('\n')
