// How long an agent has been working without stopping (Agents now). Read from agents.list `stateStartedAt` through the worker's
// `agents.live`, kept in the panel only. Time spent waiting for you or done never counts: only a `working` state shows.

import type { Session } from '../model'

/** From here a row says the agent is working too long. */
export const WORKING_LONG_MS = 30 * 60_000
/** A reading older than this shows no time: it is asked again every minute, so this one is no longer being refreshed. */
export const READ_FRESH_MS = 150_000
/** A working state older than this is no live run (as time on task in view.ts). */
const WORKING_MAX_MS = 7 * 24 * 60 * 60_000
/** A start this far ahead of the clock is wrong data, not a rounding. */
const AHEAD_MS = 60_000

/** One `agents.live` answer: `stateStartedAt` of each agent listed as working, by terminal, and when it was asked. */
export type WorkingReading = { asked: number; since: Readonly<Record<string, number>> }

export const NO_READING: WorkingReading = { asked: 0, since: {} }

/** Time in the current working state, or null when it is not known. */
export function workingFor(session: Session, reading: WorkingReading, now: number): number | null {
  // A state change after the reading was asked makes its start belong to an earlier stretch.
  if (session.state !== 'working' || !session.terminalId || now - reading.asked > READ_FRESH_MS || session.at > reading.asked) return null
  const since = reading.since[session.terminalId]
  if (!Number.isFinite(since) || since <= 0 || since > now + AHEAD_MS || now - since > WORKING_MAX_MS) return null
  // Orca's start can predate a wait (a background shell keeps it `working`): the session's last change is then the true start.
  return Math.max(0, now - Math.max(since, session.at))
}

/** The row's line: `working 12m`, or `Working too long: 45m`. */
export function workingLine(ms: number): { long: boolean; text: string } {
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  const time = minutes < 1 ? '<1m' : hours === 0 ? `${minutes}m` : `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`
  const long = ms >= WORKING_LONG_MS
  return { long, text: long ? `Working too long: ${time}` : `working ${time}` }
}

/** Whether a working session changed after the last read was asked (`asked`), so its start is not known yet. */
export const needsRead = (sessions: readonly Session[], asked: number, now: number): boolean =>
  sessions.some((s) => s.state === 'working' && s.terminalId !== null && s.at > asked && s.at <= now)

/**
 * The buttons of `html` in order, by what they act on and whether they are open: while unchanged, the markup can be morphed in place
 * and focus stays put. A fold or unfold counts as a change, so it draws as before.
 */
export const controlsOf = (html: string): string =>
  (html.match(/<button[^>]*>/g) ?? []).map((tag) => (tag.match(/ (?:data-(?:action|id|key|value)|aria-expanded)="[^"]*"/g) ?? []).join('')).join('|')

/** `stateStartedAt` by terminal from an `agents.live` answer; anything that is not a number is left out. */
export function parseSince(value: unknown): Record<string, number> {
  const working = (value as { working?: unknown } | null)?.working
  if (typeof working !== 'object' || working === null) return {}
  return Object.fromEntries(Object.entries(working).filter((e): e is [string, number] => typeof e[1] === 'number'))
}
