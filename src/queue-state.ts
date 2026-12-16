// What the queue (queue.ts, in the worker) keeps and shows the panel. Pure: the panel reads it from storage.

export const QUEUE_KEY = 'queue'
/** The most agents one press of Start launches, and how many work at once. */
export const QUEUE_STARTS_MAX = 8
export const QUEUE_PARALLEL = 2
export const QUEUE_ITEMS_MAX = 100

/** The pause a usage limit causes: the only one that may end by itself. */
export const LIMIT_WHY = 'an agent hit its usage limit'
/** Off unless switched on: it starts agents with no press. */
export const QUEUE_RESUME_SETTING = 'queue.resume'
/** When the pause ends by itself, or null. A key of its own: an older build rewrites the queue field by field. */
export const QUEUE_RESUME_KEY = 'queue.resume'
/** A reset read further off than this is not trusted: a session window is 5 hours. */
export const RESUME_AHEAD_MS = 6 * 3_600_000
/** Waited past the printed reset, which names no seconds. */
export const RESUME_AFTER_MS = 2 * 60_000
/** Later than this past its time (asleep, clock moved), it does not resume. */
export const RESUME_LATE_MS = 10 * 60_000

/** `base`: the branch its new worktree starts from; absent, the project's default. */
export type QueueItem = { id: string; agent: string; base?: string }
/** `by`: the blocker it was set to start after; another blocker does not start it. */
export type QueueAfter = { id: string; agent: string; by: string }
/** A to-do an agent is on. `terminalId` is null while it starts. */
export type QueueActive = QueueItem & { workspaceId: string; terminalId: string | null; since: number; worked: boolean; quiet: number | null }
export type Queue = {
  on: boolean
  /** Why it stopped starting; null while on, or before its first Start. */
  why: string | null
  limit: number
  /** Agents started since the last Start. */
  started: number
  items: QueueItem[]
  active: QueueActive[]
  /** To-dos you set to start once the one they wait on is done. */
  after: QueueAfter[]
}

export const emptyQueue = (): Queue => ({ on: false, why: null, limit: QUEUE_PARALLEL, started: 0, items: [], active: [], after: [] })

export const queueLimit = (asked: unknown): number =>
  typeof asked === 'number' && Number.isInteger(asked) && asked >= 1 ? Math.min(asked, QUEUE_PARALLEL) : QUEUE_PARALLEL

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(record).filter((r) => typeof r.id === 'string' && typeof r.agent === 'string') : [])
const time = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export function parseQueue(value: unknown): Queue {
  const r = record(value)
  return {
    on: r.on === true,
    why: typeof r.why === 'string' ? r.why : null,
    limit: queueLimit(r.limit),
    started: time(r.started),
    items: list(r.items).map((i) => ({ id: i.id as string, agent: i.agent as string, ...(typeof i.base === 'string' ? { base: i.base } : {}) })),
    after: list(r.after).flatMap((i) => (typeof i.by === 'string' ? [{ id: i.id as string, agent: i.agent as string, by: i.by }] : [])),
    active: list(r.active).map((a) => ({
      id: a.id as string,
      agent: a.agent as string,
      workspaceId: typeof a.workspaceId === 'string' ? a.workspaceId : '',
      terminalId: typeof a.terminalId === 'string' ? a.terminalId : null,
      since: time(a.since),
      worked: a.worked === true,
      quiet: typeof a.quiet === 'number' ? a.quiet : null
    }))
  }
}
