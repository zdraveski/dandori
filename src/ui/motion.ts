// Which rows play a one-shot animation on this render, and how far the ones that moved travel.

import { isWaiting, type Todo } from '../model'

/** Ids of the to-dos that wait now; kept between renders to see which waits just cleared. */
export const waitingIds = (todos: readonly Todo[]): Set<string> => new Set(todos.filter(isWaiting).map((t) => t.id))

/** To-dos that waited at the last render (`before`) and are still open but no longer wait: their row glows once. */
export const freedIds = (before: ReadonlySet<string>, todos: readonly Todo[]): string[] =>
  todos.filter((t) => before.has(t.id) && !isWaiting(t) && t.status !== 'done').map((t) => t.id)

/** Agents now rows (`data-row`) not shown at the last draw: they slide in. Null `before` (the first draw): none do. */
export const enteredRows = (before: ReadonlySet<string> | null, rows: readonly string[]): string[] =>
  before === null ? [] : rows.filter((r) => !before.has(r))

type EnteringRow = { classList: { add: (name: string) => void }; style: { animationDelay: string } }

/** The rows sliding in now, by `data-row`: when each began, and the element and delay that show it. */
export type Entering = Map<string, { el: EnteringRow; at: number; delay: string }>

/**
 * Marks the `fresh` rows as sliding in, and keeps those already sliding (for `ms`) where they were through another draw:
 * an updated element gets its class and delay back, a new one starts as far in as the old one was. Returns the elements
 * marked for the first time.
 */
export function keepEntering<E extends EnteringRow>(state: Entering, rows: readonly (readonly [string, E])[], fresh: ReadonlySet<string>, now: number, ms: number): E[] {
  const marked: E[] = []
  const shown = new Set(rows.map(([key]) => key))
  for (const key of state.keys()) if (!shown.has(key)) state.delete(key)
  for (const [key, el] of rows) {
    if (fresh.has(key)) state.set(key, { el, at: now, delay: '' })
    const one = state.get(key)
    if (!one) continue
    if (now - one.at >= ms) {
      state.delete(key)
      continue
    }
    const replaced = one.el !== el
    if (replaced) Object.assign(one, { el, delay: `-${now - one.at}ms` })
    if (replaced || fresh.has(key)) marked.push(el)
    el.classList.add('is-entering')
    el.style.animationDelay = one.delay
  }
  return marked
}

/** Where an element sat, relative to the region that holds it. */
export type Box = { x: number; y: number; w: number; h: number }

/** A kept element that moved: it starts `dx`, `dy` away and glides home, at its new size throughout (text never stretches). */
export type Move = { key: string; dx: number; dy: number }

export type FlipPlan = { moves: Move[]; enters: string[]; swap: boolean }

/** Under a pixel is a rounding change, not a move worth showing. */
const STILL = 1

/**
 * Compares a region's elements, keyed, before and after a redraw. Kept ones that moved glide (`moves`); new ones enter, but only
 * when something stayed, since a first draw or a change of view is not a list changing under the user. When nothing was kept
 * the whole region crossfades instead (`swap`).
 */
export function flipPlan(before: ReadonlyMap<string, Box>, after: ReadonlyMap<string, Box>): FlipPlan {
  const moves: Move[] = []
  const enters: string[] = []
  let kept = 0
  for (const [key, to] of after) {
    const from = before.get(key)
    if (!from) {
      enters.push(key)
      continue
    }
    kept++
    const dx = from.x - to.x
    const dy = from.y - to.y
    if (Math.abs(dx) < STILL && Math.abs(dy) < STILL) continue
    moves.push({ key, dx, dy })
  }
  const swap = kept === 0 && before.size > 0 && after.size > 0
  return { moves, enters: kept > 0 ? enters : [], swap }
}

/** A short hop is quick and a long one takes longer, but never so long that the list feels slow. */
export function glideMs(dx: number, dy: number): number {
  const ms = 150 + 10 * Math.sqrt(Math.hypot(dx, dy))
  return Math.round(Math.min(300, Math.max(200, ms)))
}

/** Keys present before and after whose value changed, such as an agent's state on a row. */
export const changedKeys = (before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): string[] =>
  [...after].filter(([key, value]) => before.has(key) && before.get(key) !== value).map(([key]) => key)

/** A CSS time (`260ms`, `0.3s`) in milliseconds; anything else is `fallback`, so a missing token never stops an animation. */
export function parseMs(value: string, fallback: number): number {
  const m = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(value)
  if (!m) return fallback
  const n = Number.parseFloat(m[1] ?? '')
  if (!Number.isFinite(n)) return fallback
  return m[2] === 's' ? n * 1000 : n
}

/** The spring curve (a CSS `linear()`) where the browser reads it, else the ease-out curve: an animation given an easing it
 * cannot parse throws instead of playing. */
export const springOr = (supported: boolean, spring: string, out: string): string => (supported && spring ? spring : out)
