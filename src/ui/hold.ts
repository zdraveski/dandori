// What keeps a redraw from taking a control away from under the pointer.

type PressEvent = { target?: unknown; button?: number; buttons?: number; key?: string }

/** Keys that only change what a click means (Shift-click, Ctrl-click): pressing one while the pointer is down is not a reason to let go. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'])

export type PressPage = { addEventListener(type: string, listener: (event: PressEvent) => void, capture: boolean): void }

export type Press = {
  /** True when `region` is pressed on: it is not to be redrawn now, and `released` runs once the pointer lets go. */
  holds(region: { contains(node: never): boolean }): boolean
  /** A redraw is waiting for the release. */
  readonly pending: boolean
  /** Lets go of a press whose release the page may never hear of. */
  release(): void
}

/**
 * A redraw between a press and its release would replace the pressed control, and the browser then sends no click. The click's own
 * redraw goes ahead; `released` runs after it, and also after a drag, a scroll or a release the page never heard of.
 */
export function startPress(page: PressPage, released: () => void, later: (fn: () => void) => void = (fn) => void setTimeout(fn)): Press {
  let at: unknown = null
  let pending = false
  let presses = 0
  const flush = (): void => {
    at = null
    if (!pending) return
    pending = false
    released()
  }
  const lift = (): void => {
    if (at === null && !pending) return
    const press = presses
    later(() => {
      if (press === presses) flush()
    })
  }
  const on = (type: string, listener: (event: PressEvent) => void): void => page.addEventListener(type, listener, true)
  on('pointerdown', (event) => {
    if (event.button !== 0) return
    presses++
    at = event.target
  })
  on('click', () => (at = null))
  on('pointerup', lift)
  on('pointercancel', lift)
  on('keydown', (event) => {
    if (event.key === undefined || !MODIFIERS.has(event.key)) lift()
  })
  on('visibilitychange', lift)
  on('pointermove', (event) => {
    if (event.buttons === 0) lift()
  })
  return {
    holds(region) {
      if (at === null || !region.contains(at as never)) return false
      pending = true
      return true
    },
    get pending() {
      return pending
    },
    release: lift
  }
}

/** How long a pointer must rest over an area before what waits for it is shown anyway. */
export const REST_MS = 3000

type Clock = { later: (fn: () => void, ms: number) => unknown; cancel: (handle: unknown) => void }

const CLOCK: Clock = { later: (fn, ms) => setTimeout(fn, ms), cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) }

/**
 * Runs what `run` is given at once, unless `over()`: then only the latest, when `left` finds it no longer over, or once
 * the pointer has not `moved` for REST_MS.
 */
export function waitWhileOver(over: () => boolean, clock: Clock = CLOCK): { run(apply: () => void): void; left(): void; moved(): void } {
  let waiting: (() => void) | null = null
  let timer: unknown
  const flush = (): void => {
    clock.cancel(timer)
    timer = undefined
    const apply = waiting
    waiting = null
    apply?.()
  }
  const rest = (): void => {
    clock.cancel(timer)
    timer = clock.later(flush, REST_MS)
  }
  return {
    run(apply) {
      waiting = apply
      if (!over()) flush()
      else if (timer === undefined) rest()
    },
    left() {
      if (!over()) flush()
    },
    moved() {
      if (waiting) rest()
    }
  }
}
