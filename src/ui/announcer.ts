// The polite status region: what is said, when, and when it is taken back. No DOM here: the region and the timers are handed in.

export interface Region {
  textContent: string | null
}

export interface Timers {
  set(run: () => void, ms: number): unknown
  clear(handle: unknown): void
}

/** The wait between emptying the region and writing the words, so a screen reader sees a change. */
export const ANNOUNCE_DELAY_MS = 50

export interface Announcer {
  /** Says `text`; the region is emptied first, so the same words twice are said twice. */
  say(text: string): void
  /** Takes back the last words, written or still waiting, when they end with `suffix`; any other message stays. */
  unsay(suffix: string): void
}

type State = { timer: unknown; timers: Timers; said: string }

const states = new WeakMap<Region, State>()

export function createAnnouncer(region: Region | null, timers: Timers): Announcer {
  return {
    say(text) {
      if (!region) return
      const prev = states.get(region)
      if (prev) prev.timers.clear(prev.timer)
      region.textContent = ''
      const timer = timers.set(() => (region.textContent = text), ANNOUNCE_DELAY_MS)
      states.set(region, { timer, timers, said: text })
    },
    unsay(suffix) {
      if (!region) return
      const state = states.get(region)
      if (!state || !state.said || !state.said.endsWith(suffix)) return
      state.timers.clear(state.timer)
      state.said = ''
      state.timer = undefined
      region.textContent = ''
    }
  }
}
