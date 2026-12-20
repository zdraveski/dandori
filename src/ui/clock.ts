// The per-minute redraw that keeps the countdowns on timed waits true.

/** One tick a minute, on the minute. */
export const CLOCK_MS = 60_000

/** A part of the page that may show a due chip or a wait countdown. */
type Region = { closest(selector: string): unknown; querySelector(selector: string): unknown }

/** Whether a shown one of `regions` has a time that moves with the clock. */
export const showsTime = (...regions: (Region | null)[]): boolean =>
  regions.some((r) => r !== null && r.closest('[hidden]') === null && r.querySelector('[data-until], [data-due]') !== null)

export type ClockTimers = {
  setTimeout: (fn: () => void, ms: number) => unknown
  setInterval: (fn: () => void, ms: number) => unknown
  /** Clears a timeout or an interval. */
  clear: (handle: unknown) => void
  now: () => number
}

export type ClockPage = { readonly visibilityState: string; addEventListener: (type: 'visibilitychange', fn: () => void) => void }

export type Clock = { sync: () => void }

const browserTimers: ClockTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>)
    clearInterval(handle as ReturnType<typeof setInterval>)
  },
  now: () => Date.now()
}

/**
 * Runs `tick` on every minute boundary while the page is visible and `wanted()` holds; `sync()` (after each redraw) starts or
 * stops it, never leaving two timers. A tick while `busy()` (a drag) is skipped, so a redraw does not strip the drag's marks.
 * Back in view it ticks at once (the countdowns are stale) and restarts; hidden, it stops.
 */
export function startClock(o: { page: ClockPage; wanted: () => boolean; busy: () => boolean; tick: () => void; timers?: ClockTimers }): Clock {
  const timers = o.timers ?? browserTimers
  let timer: unknown
  let running = false

  const beat = (): void => {
    if (!o.busy()) o.tick()
  }

  function sync(): void {
    const on = o.page.visibilityState === 'visible' && o.wanted()
    if (on && !running) {
      running = true
      // The first tick waits for the next minute boundary; an interval takes over from there.
      timer = timers.setTimeout(() => {
        timer = timers.setInterval(beat, CLOCK_MS)
        beat()
      }, CLOCK_MS - (timers.now() % CLOCK_MS))
    } else if (!on && running) {
      timers.clear(timer)
      running = false
      timer = undefined
    }
  }

  o.page.addEventListener('visibilitychange', () => {
    if (o.page.visibilityState === 'visible') o.tick()
    sync()
  })
  return { sync }
}
