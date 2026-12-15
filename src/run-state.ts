// What a run of steps (run.ts, in the worker) shows the panel. Pure: the panel reads it from storage.

/** Storage key of each parent's latest run, by parent id, for the details to show. */
export const RUNS_KEY = 'runs'
/** The most steps one run starts. */
export const RUN_STEPS_MAX = 8

export type RunView = {
  state: 'on' | 'ended'
  agent: string
  workspaceId: string
  workspace: string
  /** The most steps this run starts; `started`: how many it has. */
  limit: number
  started: number
  step: { id: string; ref: string } | null
  /** Why it ended; null while it is on. */
  why: string | null
  at: number
}
export type Runs = Record<string, RunView>

export function parseRuns(value: unknown): Runs {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const ok = (v: unknown): v is RunView => {
    const r = v as Partial<RunView> | null
    return !!r && (r.state === 'on' || r.state === 'ended') && typeof r.workspaceId === 'string' && typeof r.limit === 'number'
  }
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, RunView] => ok(e[1])))
}

/** The limit asked for, a whole number from 1; never above RUN_STEPS_MAX. */
export const runLimit = (asked: unknown): number =>
  typeof asked === 'number' && Number.isInteger(asked) && asked >= 1 ? Math.min(asked, RUN_STEPS_MAX) : RUN_STEPS_MAX
