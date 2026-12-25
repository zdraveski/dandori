// Auto-review: with the setting on, an agent's `done` that ticks a to-do starts a second agent on it, a different one than the
// builder, as Review with agent does; a finding takes the to-do back to review (reports.ts reopenOnFindings). Pure: the worker
// reads the setting and starts the agent.
import { builderOf, reachedAgent, seenAgents, suggestReviewer } from './agent-choice'
import { isDone, type Todo } from './model'

/** Off unless turned on; it also needs Agent reports, which carry the review findings back. */
export const AUTO_REVIEW_SETTING = 'reports.autoReview'
/** At most this many reviews are started within AUTO_REVIEW_WINDOW_MS; the rest stay for you to start. */
export const AUTO_REVIEW_MAX = 2
export const AUTO_REVIEW_WINDOW_MS = 10 * 60 * 1000

/**
 * The to-dos in `ids` that `after` holds Done, ticked by an agent, and `before` did not, with an agent session to review in.
 * One the done gate held is In review, not Done, and is left for you.
 */
export function finishedByAgent(before: readonly Todo[], after: readonly Todo[], ids: ReadonlySet<string>): Todo[] {
  const old = new Map(before.map((t) => [t.id, t]))
  return after.filter((t) => {
    const was = old.get(t.id)
    return ids.has(t.id) && isDone(t) && !!t.doneBy && !!was && !isDone(was) && t.sessions.length > 0
  })
}

export type AutoPick = { ok: true; agent: string; workspaceId: string } | { ok: false; why: string }

/**
 * Who reviews `todo`: another agent than its builder, among those seen on any to-do, in the workspace its latest session worked in.
 * An agent counts as seen only by a session that reached it, one with an id or one that changed after its launch: a launch that
 * never reached an agent (one not installed here) has neither, and a review sent to it would never run.
 */
export function pickAutoReview(todo: Todo, all: readonly Todo[]): AutoPick {
  let latest: Todo['sessions'][number] | null = null
  for (const s of todo.sessions) if (!latest || (Number.isFinite(s.at) ? s.at : 0) > (Number.isFinite(latest.at) ? latest.at : 0)) latest = s
  const workspaceId = latest?.workspaceId
  if (!workspaceId) return { ok: false, why: 'it has no agent session to review in' }
  const choice = suggestReviewer({ builder: builderOf(todo.sessions), picked: null, seen: seenAgents(all.flatMap((t) => t.sessions).filter(reachedAgent)) })
  if (!choice.agent || !choice.differs) return { ok: false, why: 'no agent other than its builder has been seen yet' }
  return { ok: true, agent: choice.agent, workspaceId }
}

/** Whether another review may start now, given when the earlier ones started. */
export const hasRoom = (started: readonly number[], now: number): boolean => started.filter((at) => now - at < AUTO_REVIEW_WINDOW_MS).length < AUTO_REVIEW_MAX
