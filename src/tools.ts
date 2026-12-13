// The tool each agent runs now, from Orca's agent.tool.before/after hooks. Only the tool's name is read, never its input or
// output; it lives in the worker's memory, is never stored, and goes only to this plugin's own panels.

/** The fields of a hook event the tracker reads; callers pass only these. */
export type ToolCall = { terminalId?: string; tool: string; callId?: string }

/** Terminal id to the name of its newest tool call still open. */
export type ToolsNow = Record<string, string>

/** Open calls kept per terminal; an agent whose `after` never comes cannot grow the map past it. */
export const OPEN_MAX = 32

/** Terminals kept; past it the least recently touched goes, so terminals that close with calls open cannot grow the map. */
export const TERMINALS_MAX = 64

export class ToolTracker {
  /** Terminal id to its open calls, oldest first; terminals least recently touched first (a Map keeps insertion order). */
  #open = new Map<string, Map<string, string>>()
  #anonymous = 0

  /** True when something changed. */
  before(call: ToolCall): boolean {
    if (!call.terminalId) return false
    const calls = this.#open.get(call.terminalId) ?? new Map<string, string>()
    calls.set(call.callId ?? `#${++this.#anonymous}`, call.tool)
    while (calls.size > OPEN_MAX) calls.delete(calls.keys().next().value as string)
    this.#touch(call.terminalId, calls)
    while (this.#open.size > TERMINALS_MAX) this.#open.delete(this.#open.keys().next().value as string)
    return true
  }

  /** Closes the call by callId; without one, the oldest open call of that tool. True when something changed. */
  after(call: ToolCall): boolean {
    if (!call.terminalId) return false
    const calls = this.#open.get(call.terminalId)
    if (!calls) return false
    const key = call.callId ?? [...calls].find(([, tool]) => tool === call.tool)?.[0]
    if (key === undefined || !calls.delete(key)) return false
    if (calls.size === 0) this.#open.delete(call.terminalId)
    else this.#touch(call.terminalId, calls)
    return true
  }

  /** Drops a terminal's open calls (its agent finished or is gone). */
  clear(terminalId: string): boolean {
    return this.#open.delete(terminalId)
  }

  /**
   * The newest call still open per terminal: a Task shows the tool it runs inside, and a call refused at the permission prompt
   * (no `after` comes for it) gives way to the agent's next call.
   */
  now(): ToolsNow {
    const out: ToolsNow = {}
    for (const [terminal, calls] of this.#open) {
      const newest = [...calls.values()].at(-1)
      if (newest !== undefined) out[terminal] = newest
    }
    return out
  }

  /** Moves a terminal to the most recently touched end. */
  #touch(terminalId: string, calls: Map<string, string>): void {
    this.#open.delete(terminalId)
    this.#open.set(terminalId, calls)
  }
}
