/**
 * The panel and the board tab share one saved object of view settings. A save changes only what was picked
 * and keeps the rest as stored, so it never puts back a setting the other view has since changed.
 */
export function viewSettings<U extends object>(
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> },
  key: string,
  parse: (value: unknown) => U
) {
  // One at a time, so a save never reads what this view's last save has not written yet.
  let last: Promise<unknown> = Promise.resolve()
  let saves = 0
  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const done = last.then(work)
    last = done.catch(() => undefined)
    return done
  }
  return {
    save(next: Partial<U>): Promise<void> {
      saves++
      return queued(async () => void (await storage.set(key, { ...parse(await storage.get(key)), ...next })))
    },
    /** The stored settings; null when a save was made since, as they are then already old. */
    read(): Promise<U | null> {
      const asked = saves
      return queued(async () => {
        const stored = parse(await storage.get(key))
        return saves === asked ? stored : null
      })
    }
  }
}
