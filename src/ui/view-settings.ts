type Named = { name: string; createdAt: number }

/**
 * The scope to move to when the project it names was renamed elsewhere, found by the `createdAt` a rename keeps; null when it was not
 * (still there, removed, or more than one new project could be it).
 */
export function renamedScope(scope: string, before: readonly Named[], after: readonly Named[]): `project:${string}` | null {
  if (!scope.startsWith('project:')) return null
  const name = scope.slice('project:'.length).toLowerCase()
  const find = (list: readonly Named[], wanted: string): Named | undefined => list.find((p) => p.name.toLowerCase() === wanted)
  const was = find(before, name)
  if (!was || find(after, name)) return null
  const made = after.filter((p) => p.createdAt === was.createdAt && !find(before, p.name.toLowerCase()))
  return made.length === 1 ? `project:${made[0].name}` : null
}

/**
 * Whether the focused project was removed elsewhere. On a reload: its record was there in `before` and is gone. On a view's first read
 * (`before` is null): no record and no to-do names it, so it was removed while the view was closed.
 */
export function removedScope(scope: string, before: readonly Named[] | null, after: readonly Named[], todos: readonly { project?: string | null }[]): boolean {
  if (!scope.startsWith('project:')) return false
  const name = scope.slice('project:'.length).toLowerCase()
  const is = (project: string | null | undefined): boolean => project?.toLowerCase() === name
  if (after.some((p) => is(p.name))) return false
  return before ? before.some((p) => is(p.name)) : !todos.some((t) => is(t.project))
}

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
