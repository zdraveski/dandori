// "Not on a to-do": the agents Orca lists whose terminal and session no to-do has. Read from the worker's `agents.live`, kept in
// the panel only.

import { agentInScope, agentOrder, linkedSessions, type Scope, type Todo } from '../model'
import { READ_FRESH_MS } from './working'

/** Done and idle agents are left out: every open terminal would pile up here, with nothing left to track. */
const STATES: readonly string[] = ['working', 'blocked', 'waiting']

export type LooseAgent = {
  terminalId: string
  sessionId: string | null
  agent: string | null
  title: string
  state: 'working' | 'blocked' | 'waiting' | 'done'
  workspaceId: string
  workspace: string
  branch: string | null
  repo: string | null
  /** Since when it has been in this state. */
  since: number
}

/** One `agents.live` answer and when it was asked. */
export type Listed = { asked: number; agents: readonly LooseAgent[] }

export const NO_LISTED: Listed = { asked: 0, agents: [] }

const textOrNull = (v: unknown): boolean => v === null || typeof v === 'string'

/** What is announced after "Make to-do": `created` false when the agent already had a to-do. */
export const madeNote = (todo: { ref?: string | null; title: string }, created: boolean): string =>
  created ? `Made to-do ${todo.ref} from the agent: ${todo.title}` : `The agent is already on ${todo.ref}: ${todo.title}`

/**
 * Where the keyboard goes once "Make to-do" took its row away: the to-do's row in Agents now, else the row now at the old
 * one's place (`at`) in "Not on a to-do", else that section's header, else the first header left. Null when there is none.
 */
export function focusAfterMake(box: ParentNode, todoId: string, at: number): HTMLElement | null {
  const all = (selector: string): HTMLElement[] => [...box.querySelectorAll<HTMLElement>(selector)]
  // A folded section is inert: its rows take no focus.
  const open = (row: HTMLElement | undefined): HTMLElement | null => (row && !row.closest('[inert]') ? row : null)
  const rows = all('.sec[data-key="loose"] .ag-row')
  return (
    open(all('.ag-row[data-id]').find((row) => row.dataset.id === todoId)) ??
    open(rows[Math.min(Math.max(at, 0), rows.length - 1)]) ??
    all('.sec[data-key="loose"] .sec-head')[0] ??
    all('.sec-head')[0] ??
    null
  )
}

/** The agents of an `agents.live` answer; a row of another shape is left out. */
export function parseLoose(value: unknown): LooseAgent[] {
  const list = (value as { agents?: unknown } | null)?.agents
  return (Array.isArray(list) ? list : []).filter((r): r is LooseAgent => {
    const a = r as Partial<LooseAgent> | null
    return (
      !!a &&
      typeof a.terminalId === 'string' &&
      typeof a.title === 'string' &&
      typeof a.workspaceId === 'string' &&
      typeof a.workspace === 'string' &&
      typeof a.since === 'number' &&
      (a.state === 'done' || STATES.includes(a.state as string)) &&
      [a.sessionId, a.agent, a.branch, a.repo].every(textOrNull)
    )
  })
}

/**
 * The agents to show under the focus `scope`: none from a reading too old to trust; the ones that need you first, then the
 * newest. `todos` is every to-do, done ones included (model.ts `linkedSessions`).
 */
export function looseAgents(
  listed: Listed,
  todos: readonly Todo[],
  scope: Scope,
  projects: readonly { name: string; repo: string | null; folder: string | null }[],
  now: number
): LooseAgent[] {
  if (now - listed.asked > READ_FRESH_MS) return []
  const sessions = linkedSessions(todos)
  const terminals = new Set(sessions.map((s) => s.terminalId))
  const ids = new Set(sessions.map((s) => s.sessionId))
  const shown = listed.agents
    .filter(
      (a) =>
        STATES.includes(a.state) &&
        !terminals.has(a.terminalId) &&
        !(a.sessionId !== null && ids.has(a.sessionId)) &&
        agentInScope(a, scope, projects, todos)
    )
    .sort(agentOrder)
  // One row per terminal: Orca can leave an older row on it.
  return shown.filter((a, i) => shown.findIndex((b) => b.terminalId === a.terminalId) === i)
}
