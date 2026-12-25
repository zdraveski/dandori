// Time and token usage on a to-do: an estimate typed by hand, agent time added up as runs finish,
// and cumulative token deltas snapshotted from Orca's session history.
// Kept in Orca under its own key, never in a to-do's file; an older version ignores the key.
import type { Session, Todo } from './model'

export const EFFORT_KEY = 'effort'
/** An estimate is at most this many minutes: 40 working days of 8 hours. */
export const ESTIMATE_MAX = 60 * 8 * 40
/** One run adds at most this much: a run left open for weeks is not weeks of work. */
export const RUN_MAX_MS = 24 * 60 * 60 * 1000
/** Maximum per-to-do session token snapshots retained (currently linked sessions are always kept). */
export const SESSION_TOKENS_MAX = 20

/** `estimate`: minutes; `spent`: milliseconds of finished agent runs; `tokens`: estimated cumulative tokens; `sessionTokens`: last seen cumulative tokens per sessionId. */
export type Effort = { estimate?: number; spent?: number; tokens?: number; sessionTokens?: Record<string, number> }
export type EffortState = Record<string, Effort>
export type EffortSummary = Record<string, { spent?: number; tokens?: number }>
export type FinishedSession = { sessionId: string; workspaceId: string | null }
export type TokenSample = { sessionId: string; totalTokens: number }

const isCount = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max

const parseSessionTokens = (raw: unknown): Record<string, number> | undefined => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const out = Object.create(null) as Record<string, number>
  let count = 0
  for (const [key, value] of Object.entries(raw)) {
    if (!key || !isCount(value, Number.MAX_SAFE_INTEGER)) continue
    out[key] = Math.round(value)
    count++
  }
  return count ? out : undefined
}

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
    if (isCount(v.tokens, Number.MAX_SAFE_INTEGER)) entry.tokens = Math.round(v.tokens)
    const sessionTokens = parseSessionTokens(v.sessionTokens)
    if (sessionTokens) entry.sessionTokens = sessionTokens
    if (entry.estimate !== undefined || entry.spent !== undefined || entry.tokens !== undefined || entry.sessionTokens !== undefined) out[id] = entry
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

/** `under 1m`, `45m`, `1h 20m`: duration from milliseconds without ever formatting a positive duration as `0m`. */
export const durationText = (ms: number): string => {
  const minutes = Math.round(ms / 60_000)
  return minutes < 1 ? 'under 1m' : minutesText(minutes)
}

/** `~850 tokens`, `~12k tokens`, `~12.4k tokens`, `~1.2M tokens`: estimated token count with clean rounding boundaries. */
export const tokensText = (tokens: number): string => {
  if (!(tokens > 0) || !Number.isFinite(tokens)) return ''
  const n = Math.round(tokens)
  if (n < 1_000) return `~${n} tokens`
  if (n < 99_950) return `~${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k tokens`
  if (n < 999_500) return `~${Math.round(n / 1_000)}k tokens`
  return `~${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M tokens`
}

/** Matches a prior session on the same terminal or sessionId (matching `applyAgentEvent` rules). */
const sameSession = (a: Session, b: Session): boolean =>
  Boolean((a.terminalId && b.terminalId && a.terminalId === b.terminalId) || (a.sessionId && b.sessionId && a.sessionId === b.sessionId))

/** The time of agent runs that finished in the change from `before` to `after`: each from its start to its last change, a run counted once. */
export const finishedRunMs = (before: Todo, after: Todo): number => {
  let total = 0
  for (const s of after.sessions) {
    if (s.state !== 'done' || !(s.startedAt > 0)) continue
    const was = before.sessions.find((b) => sameSession(b, s))
    if (!was || was.state === 'done' || was.state === null) continue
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

/** Sessions that just transitioned into `done` with a known `sessionId` (unconditional: covers <1ms runs and newly linked terminal/session pairs). */
export const finishedRunSessions = (before: readonly Todo[], after: readonly Todo[]): Map<string, FinishedSession[]> => {
  const old = new Map(before.map((t) => [t.id, t]))
  const out = new Map<string, FinishedSession[]>()
  for (const t of after) {
    const prev = old.get(t.id)
    if (!prev || prev === t) continue
    const found: FinishedSession[] = []
    for (const s of t.sessions) {
      if (s.state !== 'done' || !s.sessionId) continue
      const was = prev.sessions.find((b) => sameSession(b, s))
      if (!was || was.state === 'done' || was.state === null) continue
      if (!found.some((f) => f.sessionId === s.sessionId)) found.push({ sessionId: s.sessionId, workspaceId: s.workspaceId || null })
    }
    if (found.length) out.set(t.id, found)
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

/**
 * Applies cumulative `totalTokens` samples per `sessionId`, adding only positive deltas so multi-turn sessions
 * never double-count. Retains every currently linked session id in `linkedSessions` when pruning old keys.
 * Returns `state` unchanged (same reference) when no delta is added and no key is pruned.
 */
export const addTokens = (
  state: EffortState,
  samples: ReadonlyMap<string, readonly TokenSample[]>,
  live: ReadonlySet<string>,
  linkedSessions: ReadonlyMap<string, ReadonlySet<string>> = new Map()
): EffortState => {
  let changed = false
  const next: EffortState = Object.create(null) as EffortState
  for (const [id, e] of Object.entries(state)) {
    if (live.has(id)) next[id] = e
    else changed = true
  }
  for (const [id, list] of samples) {
    if (!live.has(id) || !list.length) continue
    const prevEntry = next[id]
    const seen = Object.create(null) as Record<string, number>
    if (prevEntry?.sessionTokens) {
      for (const [k, v] of Object.entries(prevEntry.sessionTokens)) seen[k] = v
    }
    let added = 0
    let entryChanged = false
    for (const { sessionId, totalTokens } of list) {
      if (!sessionId || !isCount(totalTokens, Number.MAX_SAFE_INTEGER)) continue
      const rounded = Math.round(totalTokens)
      const prev = seen[sessionId] ?? 0
      if (rounded > prev) {
        added += rounded - prev
        delete seen[sessionId]
        seen[sessionId] = rounded
        entryChanged = true
      } else if (prev > 0) {
        // Refresh recency for active sessions.
        delete seen[sessionId]
        seen[sessionId] = prev
      }
    }
    const keys = Object.keys(seen)
    if (keys.length > SESSION_TOKENS_MAX) {
      const keep = linkedSessions.get(id)
      let excess = keys.length - SESSION_TOKENS_MAX
      for (const k of keys) {
        if (excess <= 0) break
        if (keep?.has(k)) continue
        delete seen[k]
        excess--
        entryChanged = true
      }
    }
    if (!entryChanged) continue
    changed = true
    next[id] = {
      ...prevEntry,
      tokens: (prevEntry?.tokens ?? 0) + added,
      sessionTokens: seen
    }
  }
  return changed ? next : state
}

/** `state` with one to-do's estimate set, or cleared with null; its time spent and tokens stay. */
export const withEstimate = (state: EffortState, id: string, minutes: number | null): EffortState => {
  const next: EffortState = { ...state }
  const prev = state[id]
  const rest: Effort = {}
  if (prev?.spent) rest.spent = prev.spent
  if (prev?.tokens) rest.tokens = prev.tokens
  if (prev?.sessionTokens) rest.sessionTokens = prev.sessionTokens
  if (minutes !== null) next[id] = { estimate: minutes, ...rest }
  else if (Object.keys(rest).length) next[id] = rest
  else delete next[id]
  return next
}

/** Slim panel summary for the Standup report: only entries with recorded agent time or tokens. */
export const effortSummary = (state: EffortState): EffortSummary => {
  const out: EffortSummary = {}
  for (const [id, e] of Object.entries(state)) {
    if (!(e.spent && e.spent > 0) && !(e.tokens && e.tokens > 0)) continue
    out[id] = { ...(e.spent && e.spent > 0 ? { spent: e.spent } : {}), ...(e.tokens && e.tokens > 0 ? { tokens: e.tokens } : {}) }
  }
  return out
}
