// What happened to each to-do, newest last: written by the worker when a save changes one, read for the details' Activity fold.
// Kept in Orca under its own key, never in a to-do's file; an older version ignores the key.
import { cutText, sessionKey, STATUS_NAME, type Todo } from './model'

export const ACTIVITY_KEY = 'activity'
/** The newest entries kept per to-do. */
export const ACTIVITY_MAX = 40
/** To-dos whose log is kept, the most recently changed first; a removed to-do's log goes at the next write. */
export const ACTIVITY_TODOS_MAX = 400
const WORD_MAX = 60

/** `at`: when; `what`: one short line; `by`: the agent or person, when known. */
export type Entry = { at: number; what: string; by?: string }
export type ActivityState = Record<string, Entry[]>

const PRIORITY_WORD = { high: 'High', med: 'Medium', low: 'Low' } as const
const priorityWord = (p: Todo['priority']): string => (p ? PRIORITY_WORD[p] : 'none')
const clip = (text: string): string => (text.length > WORD_MAX ? `${cutText(text, WORD_MAX - 1)}…` : text)

const isEntry = (v: unknown): v is Entry => {
  if (typeof v !== 'object' || v === null) return false
  const e = v as Record<string, unknown>
  return typeof e.at === 'number' && Number.isFinite(e.at) && typeof e.what === 'string' && e.what !== '' && (e.by === undefined || typeof e.by === 'string')
}

/** The stored state; anything that is not a list of entries per id reads as empty. */
export const parseActivity = (raw: unknown): ActivityState => {
  const out: ActivityState = Object.create(null) as ActivityState
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out
  for (const [id, list] of Object.entries(raw)) {
    if (Array.isArray(list)) out[id] = list.filter(isEntry).slice(-ACTIVITY_MAX)
  }
  return out
}

/**
 * The lines a to-do's change from `before` to `after` is worth, in the order they are read. Their time is the edit's; `now` when the
 * change left that alone: a wait that ran out, a project renamed or removed.
 */
export const changesOf = (before: Todo, after: Todo, now: number): Entry[] => {
  const at = after.updatedAt === before.updatedAt ? now : after.updatedAt
  const lines: Entry[] = []
  const add = (what: string, by?: string): void => void lines.push(by ? { at, what, by } : { at, what })
  if (before.title !== after.title) add(`Renamed to “${clip(after.title)}”`)
  if (before.status !== after.status) {
    if (after.status === 'done') add('Done', after.doneBy)
    else if (before.status === 'done') add(`Reopened as ${STATUS_NAME[after.status]}`)
    else add(`${STATUS_NAME[before.status]} → ${STATUS_NAME[after.status]}`)
  }
  if (before.priority !== after.priority) add(`Priority: ${priorityWord(before.priority)} → ${priorityWord(after.priority)}`)
  if ((before.due ?? '') !== (after.due ?? '')) add(after.due ? `Due ${after.due}` : 'Due date cleared')
  const added = after.tags.filter((t) => !before.tags.includes(t))
  const removed = before.tags.filter((t) => !after.tags.includes(t))
  if (added.length) add(`Label ${added.map(clip).join(', ')} added`)
  if (removed.length) add(`Label ${removed.map(clip).join(', ')} removed`)
  if ((before.project ?? '') !== (after.project ?? '')) add(after.project ? `Project: ${clip(after.project)}` : 'Project cleared')
  const was = before.wait ? JSON.stringify(before.wait) : ''
  const is = after.wait ? JSON.stringify(after.wait) : ''
  if (was !== is) add(after.wait ? (after.wait.for ? `Waiting for ${clip(after.wait.for)}` : 'Waiting') : 'No longer waiting')
  const known = new Set(before.sessions.map(sessionKey))
  for (const s of after.sessions) {
    if (!known.has(sessionKey(s))) add(`Agent linked in ${clip(s.workspace)}`, s.agent ?? undefined)
  }
  return lines
}

/**
 * `state` with what the change from `before` to `after` adds: a to-do not in `before` is “Created”, unless it has a log: then it is
 * back with its file. When the change removes a to-do, only those in `live` (by default the ones in `after`) keep a log. `now`: see changesOf.
 * The same object back when nothing changed.
 */
export const recordChanges = (state: ActivityState, before: readonly Todo[], after: readonly Todo[], now: number, live: ReadonlySet<string> = new Set(after.map((t) => t.id))): ActivityState => {
  const old = new Map(before.map((t) => [t.id, t]))
  let next: ActivityState | null = null
  const grown = (): ActivityState => (next ??= Object.assign(Object.create(null) as ActivityState, state))
  for (const t of after) {
    const prev = old.get(t.id)
    const own = Object.hasOwn(state, t.id) ? state[t.id] : undefined
    const lines = prev ? (prev === t ? [] : changesOf(prev, t, now)) : own?.length ? [] : [{ at: t.createdAt, what: 'Created', ...(t.createdBy ? { by: t.createdBy } : {}) }]
    if (lines.length) grown()[t.id] = [...(own ?? []), ...lines].slice(-ACTIVITY_MAX)
  }
  const ids = new Set(after.map((t) => t.id))
  if (before.some((t) => !ids.has(t.id))) for (const id of Object.keys(state)) if (!live.has(id)) delete grown()[id]
  if (next) {
    const kept: [string, Entry[]][] = Object.entries(next)
    if (kept.length > ACTIVITY_TODOS_MAX) {
      kept.sort((a, b) => (b[1].at(-1)?.at ?? 0) - (a[1].at(-1)?.at ?? 0))
      const trimmed: ActivityState = Object.create(null) as ActivityState
      for (const [id, entries] of kept.slice(0, ACTIVITY_TODOS_MAX)) trimmed[id] = entries
      return trimmed
    }
  }
  return next ?? state
}
