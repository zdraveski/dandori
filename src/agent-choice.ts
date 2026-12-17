// Which agent to use when the one that built a to-do should not be the only one asked: Review with agent now, Retry with another agent
// (DD-32) next. Pure, so the panel and the tests call the same code. Nothing here is stored; agents are read from sessions already kept.

/** One time an agent was seen: a to-do's session (`Session.agent`, `Session.at`) or a past session (`agent`, `updatedAt`). */
export type Sighting = { agent: string | null | undefined; at: number }

/** The agent name as compared: trimmed and lower-case; '' when there is none. */
export const agentKey = (agent: string | null | undefined): string => (typeof agent === 'string' ? agent.trim().toLowerCase() : '')

/** Agents the Start menu offers, `claude` first (upstream starts with `omp`, which is not installed here). */
export const AGENTS = ['claude', 'omp', 'codex', 'opencode', 'cursor'] as const
export type Agent = (typeof AGENTS)[number]

/**
 * The agent as the panel spells it. An agent name stored by `todos.claim` is free text: when its key (`agentKey`, with runs of spaces,
 * dashes and underscores counted as one dash, so `Claude Code` is `claude-code`, which is `claude`) is a built-in agent, the built-in id;
 * any other name stays as it is, trimmed; '' when there is none.
 */
export function canonicalAgent(agent: string | null | undefined): string {
  const name = typeof agent === 'string' ? agent.trim() : ''
  if (!name) return ''
  const slug = agentKey(name).replace(/[\s_-]+/g, '-')
  const key = slug === 'claude-code' ? 'claude' : slug
  return AGENTS.find((a) => a === key) ?? name
}

const same = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const key = agentKey(canonicalAgent(a))
  return key !== '' && key === agentKey(canonicalAgent(b))
}

/** Whether a session's agent ran: Orca gave it an id, or its state changed after the launch. One that did neither never started (an agent not installed here). */
export const reachedAgent = (s: { sessionId: string | null; at: number; startedAt: number }): boolean => !!s.sessionId || s.at > s.startedAt

/** The agents seen, each once (by `agentKey` of `canonicalAgent`; a built-in agent under its id), the most recently seen first; equal times keep the order given. */
export function seenAgents(sightings: readonly Sighting[]): string[] {
  const latest = new Map<string, { agent: string; at: number; order: number }>()
  sightings.forEach((s, order) => {
    const agent = canonicalAgent(s.agent)
    const key = agentKey(agent)
    if (!key) return
    const at = Number.isFinite(s.at) ? s.at : 0
    const old = latest.get(key)
    if (!old || at > old.at) latest.set(key, { agent, at, order: old ? old.order : order })
  })
  return [...latest.values()].sort((a, b) => b.at - a.at || a.order - b.order).map((l) => l.agent)
}

/** The agent that built a to-do: the newest of its sessions that names one (a time that is not a number counts as 0, as in `seenAgents`), as `canonicalAgent`; null when none does. */
export function builderOf(sessions: readonly Sighting[]): string | null {
  let best: { agent: string; at: number } | null = null
  for (const s of sessions) {
    const agent = canonicalAgent(s.agent)
    const at = Number.isFinite(s.at) ? s.at : 0
    if (agent && (!best || at > best.at)) best = { agent, at }
  }
  return best ? best.agent : null
}

/** Whether `agent` is among the agents seen. */
export const isSeen = (seen: readonly string[], agent: string | null | undefined): boolean => seen.some((s) => same(s, agent))

/** The first agent seen that is not `not`, in the order given (most recently seen first); null when there is none. */
export const firstOtherAgent = (seen: readonly string[], not: string | null | undefined): string | null => seen.find((s) => agentKey(s) && !same(s, not)) ?? null

export type AgentChoice = {
  /** The agent to use; null when nothing is known at all (the caller keeps its own picker). */
  agent: string | null
  /** The agent that built the to-do, or null. */
  builder: string | null
  /** True when `agent` is a different agent than the builder; false when it is the builder, or there is no builder. */
  differs: boolean
  /** Why: another agent seen, the picker's agent, the builder again, or nothing known. */
  source: 'seen' | 'picker' | 'builder' | 'none'
}

/**
 * The agent to review a to-do: another agent than the builder, picked among the agents seen in past sessions (an agent never seen
 * may not be installed, so it is never the default). When none other is seen, the picker's agent if it is not the builder, else the
 * builder itself. `picked` is the picker's agent only when the user chose it, else null. No builder: the picker's agent, then the
 * most recent one seen.
 */
export function suggestReviewer(input: { builder: string | null | undefined; picked: string | null | undefined; seen: readonly string[] }): AgentChoice {
  const builder = canonicalAgent(input.builder) || null
  const picked = canonicalAgent(input.picked) || null
  if (!builder) {
    const agent = picked ?? firstOtherAgent(input.seen, null)
    return { agent, builder: null, differs: false, source: picked ? 'picker' : agent ? 'seen' : 'none' }
  }
  const other = firstOtherAgent(input.seen, builder)
  if (other) return { agent: other, builder, differs: true, source: 'seen' }
  if (picked && !same(picked, builder)) return { agent: picked, builder, differs: true, source: 'picker' }
  return { agent: builder, builder, differs: false, source: 'builder' }
}

/** What the user chose for this review overrides the suggestion, and says so by `differs` only. */
export function chosenReviewer(builder: string | null | undefined, agent: string): AgentChoice {
  const b = canonicalAgent(builder) || null
  const chosen = canonicalAgent(agent) || agent
  return { agent: chosen, builder: b, differs: b !== null && !same(chosen, b), source: 'picker' }
}

/** The line shown beside Review, so the user sees why that agent: `name` turns an agent into its display name. */
export function reviewerLine(choice: AgentChoice, chosen: boolean, name: (agent: string) => string = (a) => a): string {
  if (!choice.agent) return ''
  const who = name(choice.agent)
  if (!choice.builder) return `Reviewer: ${who}`
  const built = name(choice.builder)
  if (choice.differs) return `Reviewer: ${who} (different from the builder, ${built})`
  return chosen ? `Reviewer: ${who} (same agent as the builder, chosen by you)` : `Reviewer: ${who}. Same agent as the builder: no other agent seen yet`
}
