// Time on a to-do: an estimate typed by hand, and the agent time added up as runs finish.
// Kept in Orca under its own key, never in a to-do's file; an older version ignores the key.
import { sessionKey, type Todo } from './model'

export const EFFORT_KEY = 'effort'
/** An estimate is at most this many minutes: 40 working days of 8 hours. */
export const ESTIMATE_MAX = 60 * 8 * 40
/** One run adds at most this much: a run left open for weeks is not weeks of work. */
export const RUN_MAX_MS = 24 * 60 * 60 * 1000

/** `estimate`: minutes; `spent`: milliseconds of finished agent runs. */
export type Effort = { estimate?: number; spent?: number }
export type EffortState = Record<string, Effort>

const isCount = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max

/** The stored state; an entry that is not a count is dropped. */
export const parseEffort = (raw: unknown): EffortState => {
  const out: EffortState = Object.create(null) as EffortState
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out
  for (const [id, value] of Object.entries(raw)) {
    if (typeof value !== 'object' || value === null) continue
    const v = value as Record<string, unknown>
    const entry: Effort = {}
    if (isCount(v.estimate, ESTIMATE_MAX)) entry.estimate = Math.round(v.estimate)
    if (isCount(v.spent, Number.MAX_SAFE_INTEGER)) entry.spent = Math.round(v.spent)
    if (entry.estimate !== undefined || entry.spent !== undefined) out[id] = entry
  }
  return out
}

/**
 * Minutes from what a person types: `90`, `45m`, `2h`, `1h30m`, `1h 30`, `1d, 2h` (a day is 8 hours); empty clears (null);
 * undefined when it is not a time or is over the limit.
 */
export const parseEstimate = (text: string): number | null | undefined => {
  const t = text.trim().toLowerCase()
  if (t === '') return null
  const m = /^(?:(\d+(?:\.\d+)?)\s*d)?[\s,]*(?:(\d+(?:\.\d+)?)\s*h)?[\s,]*(?:(\d+)\s*m?)?$/.exec(t)
  if (!m || (m[1] === undefined && m[2] === undefined && m[3] === undefined)) return undefined
  const minutes = Math.round(Number(m[1] ?? 0) * 8 * 60 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0))
  return minutes >= 1 && minutes <= ESTIMATE_MAX ? minutes : undefined
}

/** `45m`, `2h`, `1h 30m`: how a count of minutes reads back. */
export const minutesText = (minutes: number): string => {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`
}

/** The time of agent runs that finished in the change from `before` to `after`: each from its start to its last change, a run counted once. */
export const finishedRunMs = (before: Todo, after: Todo): number => {
  let total = 0
  for (const s of after.sessions) {
    if (s.state !== 'done' || !(s.startedAt > 0)) continue
    const was = before.sessions.find((b) => sessionKey(b) === sessionKey(s))
    if (!was || was.state === 'done') continue
    const ms = s.at - s.startedAt
    if (ms > 0) total += Math.min(ms, RUN_MAX_MS)
  }
  return total
}

/** The to-dos the change from `before` to `after` finished runs of, and for how long. Empty for most saves. */
export const finishedRuns = (before: readonly Todo[], after: readonly Todo[]): Map<string, number> => {
  const old = new Map(before.map((t) => [t.id, t]))
  const out = new Map<string, number>()
  for (const t of after) {
    const prev = old.get(t.id)
    if (!prev || prev === t) continue
    const ms = finishedRunMs(prev, t)
    if (ms > 0) out.set(t.id, ms)
  }
  return out
}

/** `state` with `runs` added to each to-do's time, and only the to-dos in `live` kept. */
export const addSpent = (state: EffortState, runs: ReadonlyMap<string, number>, live: ReadonlySet<string>): EffortState => {
  const next: EffortState = {}
  for (const [id, e] of Object.entries(state)) if (live.has(id)) next[id] = e
  for (const [id, ms] of runs) {
    if (live.has(id)) next[id] = { ...next[id], spent: (next[id]?.spent ?? 0) + ms }
  }
  return next
}

/** `state` with one to-do's estimate set, or cleared with null; its time spent stays. */
export const withEstimate = (state: EffortState, id: string, minutes: number | null): EffortState => {
  const next: EffortState = { ...state }
  const spent = state[id]?.spent
  if (minutes !== null) next[id] = { estimate: minutes, ...(spent ? { spent } : {}) }
  else if (spent) next[id] = { spent }
  else delete next[id]
  return next
}
