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
