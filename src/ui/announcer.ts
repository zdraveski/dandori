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

export function createAnnouncer(region: Region | null, timers: Timers): Announcer {
  let timer: unknown
  // The last words asked for, written or still waiting on the timer.
  let said = ''
  return {
    say(text) {
      if (!region) return
      said = text
      timers.clear(timer)
      region.textContent = ''
      timer = timers.set(() => (region.textContent = text), ANNOUNCE_DELAY_MS)
    },
    unsay(suffix) {
      if (!region || !said.endsWith(suffix)) return
      timers.clear(timer)
      region.textContent = ''
    }
  }
}
