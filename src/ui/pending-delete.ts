// A delete, a bulk edit or a tick to Done, held back until its Undo window ends: only then is the worker told.
import { bulkTodos, moveTodo, updateTodo, type BulkChange, type Status, type Todo } from '../model'

export const UNDO_MS = 8000
/** Fallback ceiling for dropping an answered overlay if a committed no-op triggers no subsequent storage read. */
export const OVERLAY_FALLBACK_MS = 4000

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void }

const REAL: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (handle) => clearTimeout(handle as number) }

/** What `todos.bulk` needs to leave alone a to-do changed since the person acted (see worker.ts). */
export type Stamps = { seen: Record<string, number[]>; at: number }

type Held = {
  /** The to-dos it names that still exist and were not changed elsewhere. */
  ids: string[]
  /** An edit: its to-dos stay in view, so it must reach the worker before anything done to them next (`settle`). */
  edits: boolean
  /** Each to-do's `updatedAt` as the list last read had it when the person acted. */
  seen: ReadonlyMap<string, number>
  /** A tick to Done: the statuses its to-do had when ticked, as shown and as last read. Only a change of status drops it. */
  ticked?: readonly Status[]
  /** A bulk change to Done: told as a tick, so no agent starts on its to-dos. */
  done?: boolean
  /** How many to-dos were changed elsewhere while held, and so left out. */
  left: number
  /** Told when `left` grows, with how many are still held. */
  leftAlone?: (left: number, remaining: number) => void
  /** The list as it shows while held. */
  apply: (todos: readonly Todo[]) => Todo[]
  send: () => Promise<unknown> | void
}

/**
 * Told of what is held for Undo and no agent is to start on: deletes, and ticks to Done (`tick`). `freed`: the ids of one
 * that will not be sent after all. A sent one is not freed here: the worker ends its hold with the save.
 */
type Told = { held: (ids: string[], tick: boolean) => void; freed: (ids: string[], tick: boolean) => void }

/** `send`: tell the worker of a single delete, with the stamps that keep it off a to-do changed meanwhile. `ended`: the window is over, sent or not, without an undo. One action is held at a time. */
export function pendingDelete(send: (id: string, stamps: Stamps) => Promise<unknown> | void, ended: () => void, timers: Timers = REAL, told?: Told) {
  let held: Held | null = null
  /** Sent and not answered yet (`answeredAt === null`), or answered at `readsStarted` (kept overlaid until a newer read lands or fallback fires). */
  const sending = new Map<Held, { answeredAt: number | null; timer: unknown }>()
  let readsStarted = 0
  let timer: unknown = null
  /** Each to-do's `updatedAt` in the list last read: what the panel draws over it is no evidence of what is stored. */
  let stored = new Map<string, number>()
  let statuses = new Map<string, Status>()
  /** The `updatedAt` values the panel's own changes stamp: finding one of them stored is no change elsewhere. */
  const own = new Map<string, Set<number>>()
  const stamped = (id: string, at: number): void => {
    const set = own.get(id) ?? new Set()
    set.add(at)
    if (set.size > 50) set.delete(set.values().next().value!)
    own.set(id, set)
  }
  /** Every `updatedAt` a list read has held for each to-do: the versions the panel has been given. */
  const read = new Map<string, Set<number>>()
  /** Whether what is stored for `id` is neither what the person saw nor the panel's own writing. */
  const changed = (action: Held, id: string): boolean => {
    if (action.ticked) {
      const now = statuses.get(id)
      // An agent's turn ending moves it to In review by itself: the tick stands. One way only: from In review back to In
      // progress an agent has started new work the person has not seen. Done already: nothing left to send.
      return now !== undefined && !action.ticked.includes(now) && !(now === 'review' && action.ticked.includes('doing'))
    }
    const was = action.seen.get(id)
    const is = stored.get(id)
    return was !== undefined && is !== undefined && is !== was && !own.get(id)?.has(is)
  }

  const stop = (): void => {
    if (timer !== null) timers.clear(timer)
    timer = null
  }
  const take = (): Held | null => {
    const action = held
    stop()
    held = null
    return action
  }
  const dropSending = (action: Held): void => {
    const entry = sending.get(action)
    if (!entry) return
    if (entry.timer !== null) timers.clear(entry.timer)
    sending.delete(action)
  }
  /** Sends what is held now: the window ended, another action came, or the page is closing. */
  const commit = (): void => {
    const action = take()
    if (action === null) return
    const answer = action.send()
    if (answer) {
      sending.set(action, { answeredAt: null, timer: null })
      const answered = (): void => {
        const entry = sending.get(action)
        if (!entry) return
        entry.answeredAt = readsStarted
        entry.timer = timers.set(() => dropSending(action), OVERLAY_FALLBACK_MS)
      }
      answer.then(answered, answered)
    }
    ended()
  }
  const start = (): void => {
    stop()
    if (held !== null) timer = timers.set(commit, UNDO_MS)
  }
  /** Says that these ids of a held delete will not be sent. */
  const free = (action: Held, ids: string[]): void => {
    if ((action.ticked || action.done || !action.edits) && ids.length) told?.freed(ids, !!(action.ticked || action.done))
  }
  const keep = (todos: readonly Todo[], action: Held): Todo[] => {
    commit()
    held = action
    start()
    if (action.ticked || action.done || !action.edits) told?.held([...action.ids], !!(action.ticked || action.done))
    return action.apply(todos)
  }

  /**
   * Holds `change` to `ids`, and sends it with `sendAll`, in one request, when the window ends. A to-do changed elsewhere
   * meanwhile is left out and `leftAlone` told; one changed before the list is read again is refused by the worker.
   */
  function holdBulk(
    todos: readonly Todo[],
    ids: readonly string[],
    change: BulkChange,
    sendAll: (ids: readonly string[], stamps: Stamps) => Promise<unknown> | void,
    leftAlone?: Held['leftAlone']
  ): Todo[] {
    const now = Date.now()
    const idSet = new Set(ids)
    const action: Held = {
      ids: [...ids],
      edits: !('delete' in change),
      done: 'patch' in change && change.patch.status === 'done',
      seen: new Map(todos.filter((t) => idSet.has(t.id)).map((t) => [t.id, stored.get(t.id) ?? t.updatedAt])),
      left: 0,
      leftAlone,
      apply: (list) => bulkTodos(list, action.ids, change, now).todos,
      send: () => {
        const at = Date.now()
        const seen = Object.fromEntries(action.ids.map((id) => [id, [...new Set([action.seen.get(id) as number, ...(own.get(id) ?? [])])]]))
        if (action.edits) for (const id of action.ids) stamped(id, at)
        return sendAll(action.ids, { seen, at })
      }
    }
    return keep(todos, action)
  }

  /**
   * Holds the tick of `id` to Done (`place`: where a move put it), and sends it with `sendTick` when the window ends.
   * Held, it has set nothing off: no next occurrence, no released wait, no queued agent.
   */
  function holdTick(
    todos: readonly Todo[],
    id: string,
    place: { beforeId: string | null } | null,
    sendTick: () => Promise<unknown> | void,
    leftAlone?: Held['leftAlone']
  ): Todo[] {
    const now = Date.now()
    const shown = todos.find((t) => t.id === id)
    const action: Held = {
      ids: [id],
      edits: true,
      seen: new Map(),
      ticked: [shown?.status, statuses.get(id)].filter((s): s is Status => s !== undefined),
      left: 0,
      leftAlone,
      apply: (list) => {
        // Changed elsewhere since it was sent: drawn as stored.
        if (!action.ids.length) return [...list]
        const done = place ? moveTodo(list, id, 'done', place.beforeId, now, { answer: true }) : updateTodo(list, id, { status: 'done' }, now, { answer: true })
        return done ? done.todos : [...list]
      },
      send: sendTick
    }
    return keep(todos, action)
  }

  return {
    holdTick,
    /** Whether what is held is the tick of `id`. */
    ticked: (id: string): boolean => !!held?.ticked && held.ids[0] === id,
    id: (): string | null => held?.ids[0] ?? null,
    /** Holds the delete of `id` and returns the list as it shows meanwhile; an earlier action is sent first. */
    hold(todos: readonly Todo[], id: string, leftAlone?: Held['leftAlone']): Todo[] {
      return holdBulk(todos, [id], { delete: true }, (_, stamps) => send(id, stamps), leftAlone)
    },
    holdBulk,
    /** Call when a storage read starts so overlays answered before it can tell which reads are newer. */
    beginRead: (): number => ++readsStarted,
    /** A list just read from storage, as it shows; one that has none of the held to-dos left to change ends the window. */
    hide(todos: Todo[], readSeq?: number): Todo[] {
      const seq = readSeq ?? ++readsStarted
      if (seq > readsStarted) readsStarted = seq
      stored = new Map(todos.map((t) => [t.id, t.updatedAt]))
      statuses = new Map(todos.map((t) => [t.id, t.status]))
      const liveIds = new Set(todos.map((t) => t.id))
      for (const t of todos) {
        const set = read.get(t.id) ?? new Set()
        set.add(t.updatedAt)
        if (set.size > 50) set.delete(set.values().next().value!)
        read.set(t.id, set)
      }
      // Drop answered overlays only once a read started *after* they resolved has landed.
      for (const [action, entry] of [...sending]) {
        if (entry.answeredAt !== null && seq > entry.answeredAt) dropSending(action)
      }
      // Prune deleted ids no longer referenced by any held or in-flight action.
      const activeIds = new Set<string>(held?.ids ?? [])
      for (const action of sending.keys()) for (const id of action.ids) activeIds.add(id)
      for (const id of own.keys()) if (!liveIds.has(id) && !activeIds.has(id)) own.delete(id)
      for (const id of read.keys()) if (!liveIds.has(id) && !activeIds.has(id)) read.delete(id)
      let shown = todos
      for (const action of sending.keys()) {
        action.ids = action.ids.filter((id) => !changed(action, id))
        shown = action.apply(shown)
      }
      const action = held
      if (action === null) return shown
      const here = new Set(shown.map((t) => t.id))
      const stale = new Set(action.ids.filter((id) => changed(action, id)))
      const before = action.ids
      action.ids = before.filter((id) => here.has(id) && !stale.has(id))
      const kept = new Set(action.ids)
      free(action, before.filter((id) => !kept.has(id)))
      // A tick someone else already made is nothing to tell of.
      const lost = [...stale].filter((id) => !action.ticked || statuses.get(id) !== 'done').length
      if (lost) action.leftAlone?.((action.left += lost), action.ids.length)
      if (action.ids.length) return action.apply(shown)
      take()
      ended()
      return shown
    },
    /**
     * The worker's answer to the panel's own change of one to-do. Its version counts as seen only when the change was
     * applied to one the panel had read or made itself (`was`): made on top of anyone else's, it stays unseen.
     */
    wrote(answer: unknown): void {
      const { id, was, updatedAt } = (answer ?? {}) as { id?: unknown; was?: unknown; updatedAt?: unknown }
      if (typeof id !== 'string' || typeof was !== 'number' || typeof updatedAt !== 'number') return
      if (read.get(id)?.has(was) || own.get(id)?.has(was)) stamped(id, updatedAt)
    },
    /** Sends a held edit now, before another request that might touch the same to-dos; a held delete keeps its window. */
    settle(): void {
      if (held?.edits) commit()
    },
    /** Drops the held action; its first id, to show again from storage. */
    undo: (): string | null => {
      const action = take()
      if (action) free(action, action.ids)
      return action?.ids[0] ?? null
    },
    commit,
    pause: stop,
    resume: start
  }
}
