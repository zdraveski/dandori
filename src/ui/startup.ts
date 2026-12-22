/**
 * Runs the preference reads and the to-do load at the same time. `load` gets `ready`, which it awaits before its first
 * draw: it settles once the preferences are in, or failed (the to-dos still show, and the returned promise rejects).
 */
export async function together(prefs: () => Promise<unknown>, load: (ready: Promise<unknown>) => Promise<unknown>): Promise<void> {
  const read = prefs()
  await Promise.all([read, load(read.catch(() => undefined))])
}

/** Every read, at once. A failed one gives undefined, so its default applies; `error` is the first failure. */
export async function readEach(reads: Promise<unknown>[]): Promise<{ values: unknown[]; error: unknown }> {
  const results = await Promise.allSettled(reads)
  return {
    values: results.map((result) => (result.status === 'fulfilled' ? result.value : undefined)),
    error: results.find((result) => result.status === 'rejected')?.reason
  }
}

/** Orca takes 120 messages from the panel in 10 seconds and refuses the rest; these waits add up to more than that. */
const RATE_WAITS_MS = [1000, 2000, 4000, 8000]

/** `read`, asked again while Orca refuses it for too many panel messages. Only for reads: a write asked again could land after a newer one. */
export async function patiently<T>(read: () => Promise<T>, waits: readonly number[] = RATE_WAITS_MS): Promise<T> {
  for (let asked = 0; ; asked++) {
    try {
      return await read()
    } catch (error) {
      const wait = waits[asked]
      if (wait === undefined || (error as { code?: unknown } | null)?.code !== 'rate_limited') throw error
      await new Promise((done) => setTimeout(done, wait))
    }
  }
}
