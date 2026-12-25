// Retry with another agent (DD-32): a to-do whose newest session stopped (usage limit or error) is started again with an agent that is
// not the one that stopped, in the same workspace. Pure, so the worker and the panel call the same code. Nothing here is stored.
import { AGENT_NAMES, canonicalAgent, firstOtherAgent } from './agent-choice'
import { agentNeedsYou, cutText, sessionKey, todoChecklist, type Session, type Stopped, type Todo } from './model'
import { promptSafe } from './untrusted'

/** The newest session (latest `at`; the first of equal times), when it is stopped; null when it is not, or there is none. */
export function stoppedSession(sessions: readonly Session[]): Session | null {
  let best: Session | null = null
  for (const s of sessions) if (!best || (Number.isFinite(s.at) ? s.at : 0) > (Number.isFinite(best.at) ? best.at : 0)) best = s
  return best?.stopped ? best : null
}

/**
 * Why a retry of the to-do must wait, when an older session of it is still active in the stopped session's workspace (a session's
 * `at` only changes with its state, so the newest session being stopped does not say an older one is not working); null when none is.
 * Active: working, blocked or waiting, and not stopped. A session in another workspace does not count, nor one whose terminal is in
 * `gone` (Orca no longer lists it): nothing will ever change its state.
 */
export function retryBlocked(sessions: readonly Session[], old: Session, gone: ReadonlySet<string> = new Set()): string | null {
  const active = sessions.some(
    (s) => s !== old && !s.stopped && s.workspaceId === old.workspaceId && !(s.terminalId && gone.has(s.terminalId)) && (s.state === 'working' || agentNeedsYou(s))
  )
  return active ? `another agent is still working on this to-do in ${old.workspace}` : null
}

/** Why a session stopped, in words, as the line shows it: `usage limit until 14:30` (`clock` turns the reset time into text), `usage limit`, `error`. */
export function stopWhy(stopped: Stopped, now: number, clock: (at: number, now: number) => string = (at) => new Date(at).toISOString()): string {
  if (!stopped.limit) return 'error'
  if (stopped.resetsAt === undefined) return 'usage limit'
  return stopped.resetsAt <= now ? 'usage limit, since reset' : `usage limit until ${clock(stopped.resetsAt, now)}`
}

const NAME_MAX = 80
/** Text from a session's record for a prompt: cleaned, on one line, cut. */
const oneLine = (text: string): string => cutText(promptSafe(text).replace(/\s+/g, ' ').trim(), NAME_MAX)
const utc = (at: number): string => new Date(at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
const known = (at: number): boolean => Number.isFinite(at) && at > 0

/**
 * What an agent started on a to-do is told about the work an earlier agent did on it (Dandori's own words, outside any data block), or ''
 * when no session is left to name. `target.workspaceId` is where the new agent works (null when unknown); `target.skip` is a session key to
 * pass over (the terminal that is about to get the prompt). It never says the earlier agent is dead: only what the record shows.
 */
export function continuationText(todo: Todo, target: { workspaceId: string | null; skip?: string }, now: number): string {
  let s: Session | null = null
  for (const x of todo.sessions) {
    if (target.skip !== undefined && sessionKey(x) === target.skip) continue
    if (!s || (Number.isFinite(x.at) ? x.at : 0) > (Number.isFinite(s.at) ? s.at : 0)) s = x
  }
  if (!s) return ''
  const id = canonicalAgent(s.agent)
  const label = Object.hasOwn(AGENT_NAMES, id) ? AGENT_NAMES[id as keyof typeof AGENT_NAMES] : id || 'An agent'
  const name = oneLine(label)
  const workspace = oneLine(s.workspace) || 'its workspace'
  const branch = s.branch ? oneLine(s.branch) : ''
  const where = branch && branch !== workspace ? `${workspace} · ${branch}` : workspace
  const state = s.stopped
    ? `stopped (${stopWhy(s.stopped, now, utc)})`
    : s.state === 'done'
      ? 'finished its turn'
      : s.state === 'working'
        ? 'working'
        : s.state === 'blocked' || s.state === 'waiting'
          ? 'waiting for the user'
          : 'state unknown'
  const seen = known(s.at) ? `last seen ${utc(s.at)}, ${state}` : state
  const lines = [`Earlier work on this to-do: ${name} worked on it in ${where}${known(s.startedAt) ? ` from ${utc(s.startedAt)}` : ''}; ${seen}.`]
  lines.push(
    target.workspaceId !== null && target.workspaceId === s.workspaceId
      ? 'You start in the same workspace, so its changes may already be here: run git status and git diff first, keep what is done and carry on; do not start over.'
      : `Its changes, if any, are ${branch ? `on branch ${branch}` : `in ${workspace}`}, not in your workspace.`
  )
  const list = todoChecklist(todo)
  if (list.total > 0) lines.push(`Checklist: ${list.done} of ${list.total} ticked.`)
  if (todo.notes.trim()) lines.push('What agents reported is in the notes.')
  return lines.join(' ')
}

/** Where the agent came from: another agent seen, the user's pick, the picker's agent (no other seen), or nothing known. */
export type RetrySource = 'other' | 'picked' | 'fallback' | 'none'

export type RetryPlan = {
  /** The stopped session, the newest of the to-do. */
  session: Session
  /** Its `sessionKey`, which the worker checks again. */
  key: string
  /** The agent to start; null when no agent is known at all. */
  agent: string | null
  source: RetrySource
  /** The agent that stopped, as `canonicalAgent`; '' when the session names none. */
  stoppedAgent: string
  /** Whether the session's workspace is still open in Orca. */
  workspaceOpen: boolean
  /** The old session may still be open: its workspace is open, and it has a terminal (`sessions.open` focuses that first) or a session id and an agent (it resumes). */
  canResume: boolean
  /** Set when another agent is still active in that workspace (`retryBlocked`): no retry, and this is the reason. */
  blocked: string | null
  /** The line shown beside the button. */
  line: string
}

/**
 * What a retry of a to-do would do. `seen`: the agents seen (`seenAgents`, the most recent first, from every to-do); `workspaceIds`: the
 * workspaces open in Orca; `picked`: the agent the user chose for this to-do, if any; `fallback`: the Start picker's agent, used only
 * when no other agent is seen; `done`: the to-do is Done, which has no retry; `gone`: the terminals Orca no longer lists, whose sessions
 * hold up no retry. Null when the newest session is not stopped.
 */
export function retryPlan(input: {
  sessions: readonly Session[]
  seen: readonly string[]
  workspaceIds: readonly string[]
  picked?: string | null
  fallback?: string | null
  done?: boolean
  gone?: ReadonlySet<string>
  now: number
  name?: (agent: string) => string
  clock?: (at: number, now: number) => string
}): RetryPlan | null {
  const session = stoppedSession(input.sessions)
  if (!session?.stopped || input.done) return null
  const name = input.name ?? ((a: string) => a)
  const stoppedAgent = canonicalAgent(session.agent)
  const picked = canonicalAgent(input.picked)
  // The most recently used agent that is not the one that stopped, wherever in the list that one stands.
  const other = firstOtherAgent(input.seen, stoppedAgent || null)
  const fallback = canonicalAgent(input.fallback)
  const source: RetrySource = picked ? 'picked' : other ? 'other' : fallback ? 'fallback' : 'none'
  const agent = picked || other || fallback || null
  const workspaceOpen = input.workspaceIds.includes(session.workspaceId)
  const canResume = workspaceOpen && (!!session.terminalId || (!!session.sessionId && !!stoppedAgent))
  const stopped = `${stoppedAgent ? name(stoppedAgent) : 'The agent'} stopped: ${stopWhy(session.stopped, input.now, input.clock)}`
  let line: string
  if (!agent) line = `No agent known to retry with; pick one (${stopped})`
  else if (source === 'other') line = `Retry with ${name(agent)} (${stopped})`
  else if (source === 'picked') line = `Retry with ${name(agent)} (your pick; ${stopped})`
  else line = `Retry with ${name(agent)}: no other agent seen yet (${stopped})`
  return { session, key: sessionKey(session), agent, source, stoppedAgent, workspaceOpen, canResume, blocked: retryBlocked(input.sessions, session, input.gone), line }
}

/** What a warning was raised for: the session it was asked about and the agent it would start. */
export type RetryAsk = { key: string; agent: string }

/** A click in Retry with another agent: the button, the warning's three buttons. Esc is Cancel. */
export type RetryAction = 'retry' | 'confirm' | 'resume' | 'cancel'

export type RetryStep = {
  /** Start this agent now, retrying the session `key`; null: start nothing. */
  launch: RetryAsk | null
  /** The warning that should be up after the click; null: none. */
  ask: RetryAsk | null
  /** Open the old session with this key instead (what **Open** does); null: open nothing. */
  resume: string | null
}

/** A retry can go ahead: an agent is known, its workspace is open, no other agent is active there, and none is starting. */
const ready = (plan: RetryPlan | null, busy: boolean): plan is RetryPlan & { agent: string } => !!plan && !!plan.agent && plan.workspaceOpen && !plan.blocked && !busy

/** The warning `asked` still stands for `plan`: same session, same agent, the old session can still be resumed (the panel drops it when this is false). */
export const askStands = (plan: RetryPlan | null, asked: RetryAsk | null): asked is RetryAsk =>
  !!plan && !!asked && !plan.blocked && plan.workspaceOpen && plan.canResume && plan.key === asked.key && plan.agent === asked.agent

/**
 * What a click does. With a resumable old session, Retry only raises the warning (nothing starts); only Confirm starts an agent, and
 * only the one the warning named. With nothing to resume, Retry starts at once. Cancel and Esc start nothing; Resume opens the old
 * session. A warning that no longer fits the plan is dropped, and then Confirm starts nothing either.
 */
export function retryStep(input: { plan: RetryPlan | null; asked: RetryAsk | null; action: RetryAction; busy: boolean }): RetryStep {
  const { plan, action, busy } = input
  const asked = askStands(plan, input.asked) ?{ key: input.asked.key, agent: input.asked.agent } : null
  if (action === 'cancel') return { launch: null, ask: null, resume: null }
  if (action === 'resume') return { launch: null, ask: null, resume: asked ? asked.key : null }
  if (action === 'confirm') return { launch: asked && ready(plan, busy) ? asked : null, ask: null, resume: null }
  if (!ready(plan, busy)) return { launch: null, ask: asked, resume: null }
  const next = { key: plan.key, agent: plan.agent }
  return plan.canResume ? { launch: null, ask: next, resume: null } : { launch: next, ask: null, resume: null }
}
