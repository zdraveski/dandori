// Storage in parts: Orca keeps each value under 256 KB per key, so a long list is split by item.
// Whatever fits one value stays stored whole, under its own key.
import type { JsonValue } from 'orca'

/** The plugin's JSON store: what the worker and panels have. */
export type Storage = {
  get(key: string): Promise<JsonValue | null>
  set(key: string, value: JsonValue): Promise<void>
  delete(key: string): Promise<void>
  keys(): Promise<string[]>
}

/** The most a part holds, UTF-8: under `VALUE_BYTES` with room for the rest. */
export const PART_BYTES = 200_000
/** What Orca takes under one key; past it a list is split. Only an item too big for a part comes near it in one. */
const VALUE_BYTES = 262_144

/** `again`: how often the parts of this generation were written over, so that each such save changes the index. */
type Index = { chunked: 1; gen: string; parts: number; again?: number }

const isIndex = (value: JsonValue | null): value is Index => {
  const r = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, JsonValue>) : null
  return r?.chunked === 1 && typeof r.gen === 'string' && !!r.gen && typeof r.parts === 'number' && Number.isInteger(r.parts) && r.parts > 0
}

const encoder = new TextEncoder()
const bytesOf = (value: JsonValue): number => encoder.encode(JSON.stringify(value)).length

/** Whether `item` can be stored: an item is never split, so it must fit one value on its own (`writeChunked` refuses it otherwise). */
export const fitsItem = (item: JsonValue): boolean => bytesOf(item) + 2 <= VALUE_BYTES

/** `value` in parts of at most `PART_BYTES`; an item is never split, and a bigger one is a part of its own. */
function split(key: string, value: JsonValue[]): JsonValue[][] {
  const parts: JsonValue[][] = [[]]
  let size = 2
  for (const item of value) {
    const bytes = bytesOf(item)
    if (!fitsItem(item)) throw new Error(`One ${key} item is ${bytes} bytes; at most ${VALUE_BYTES - 2} fit. Shorten it and try again.`)
    if (parts[parts.length - 1].length && size + bytes + 1 > PART_BYTES) {
      parts.push([])
      size = 2
    }
    size += bytes + 1
    parts[parts.length - 1].push(item)
  }
  return parts
}

/** When generation `gen` began: its name is that time in base 36, then a nonce. */
const timeOf = (gen: string): number => Number.parseInt(gen, 36)

/** Unindexed parts older than this are orphans from a crashed write, not an active save in another worker. */
const STALE_MS = 60_000
const isStale = (gen: string, now: number): boolean => {
  const t = timeOf(gen)
  return Number.isFinite(t) && now - t > STALE_MS
}

/** Removes the parts of `key` whose generation `drop` picks. */
async function sweep(storage: Storage, key: string, drop: (gen: string) => boolean): Promise<void> {
  const prefix = `${key}.`
  for (const other of await storage.keys()) {
    const part = other.startsWith(prefix) ? /^([0-9a-z]+-[0-9a-z]+)\.\d+$/.exec(other.slice(prefix.length)) : null
    if (part && drop(part[1])) await storage.delete(other)
  }
}

let last = 0
/** A generation newer than any made here and than `after`. */
const newGen = (after?: string): string => {
  last = Math.max(Date.now(), last + 1, after ? timeOf(after) + 1 : 0)
  return `${last.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Orca's answer when a plugin's whole store would pass its cap. */
const isFull = (error: unknown): boolean => /storage exceeds/i.test(error instanceof Error ? error.message : String(error))
const FULL = 'Dandori’s storage is full, so this was not saved. Delete or shorten to-dos or notes and try again.'

/** What an item keeps from save to save: a list item's `id`, a map entry's key. */
const idOf = (item: JsonValue): unknown => (Array.isArray(item) ? item[0] : (item as { id?: unknown } | null)?.id)

/**
 * The save for a full store, where a second copy of `key` does not fit: each part of the stored generation is written
 * over with its own items as they are now. No item changes part, so a save cut short still holds each one once, old or
 * new. False, with nothing written, when that cannot be done: an item was added, or moved to another part.
 */
async function rewrite(storage: Storage, key: string, { gen, parts }: Index, items: JsonValue[]): Promise<boolean> {
  const old: JsonValue[][] = []
  for (let i = 0; i < parts; i++) {
    const part = await storage.get(`${key}.${gen}.${i}`)
    if (!Array.isArray(part)) return false
    old.push(part)
  }
  const partOf = new Map(old.flatMap((part, i) => part.map((item) => [idOf(item), i] as const)))
  const next: JsonValue[][] = old.map(() => [])
  let at = 0
  for (const item of items) {
    const id = idOf(item)
    const i = partOf.get(id)
    if (typeof id !== 'string' || i === undefined || i < at) return false
    at = i
    next[at].push(item)
  }
  if (next.some((part) => bytesOf(part) > VALUE_BYTES)) return false
  // The parts that shrink go first: they make the room the others take.
  const changed = next
    .map((part, i) => ({ i, part, grows: bytesOf(part) - bytesOf(old[i]) }))
    .filter(({ i, part }) => JSON.stringify(part) !== JSON.stringify(old[i]))
    .sort((a, b) => a.grows - b.grows)
  const written: number[] = []
  try {
    for (const { i, part } of changed) {
      await storage.set(`${key}.${gen}.${i}`, part)
      written.push(i)
    }
  } catch (error) {
    // Put back, last first, so a save that fails changes nothing.
    for (const i of written.reverse()) await storage.set(`${key}.${gen}.${i}`, old[i]).catch(() => undefined)
    throw error
  }
  return true
}

/** By key: the save in progress. One at a time, so a save never sweeps another's parts. */
const saving = new Map<string, Promise<unknown>>()
function inTurn(key: string, save: () => Promise<void>): Promise<void> {
  const next = (saving.get(key) ?? Promise.resolve()).then(save, save)
  saving.set(key, next.catch(() => undefined))
  return next
}

/**
 * Writes `value` under `key`: as it is when Orca takes it in one value, else `list` in parts. Parts are removed only
 * of the generation the stored index names and older ones: a newer one may be a save another worker is still writing.
 */
async function write(storage: Storage, key: string, value: JsonValue, list: () => JsonValue[]): Promise<void> {
  const stored = await storage.get(key)
  const current = isIndex(stored) ? stored.gen : undefined
  /** After a save that failed: on a full store, the stored parts are written over; any other error goes on. */
  const whenFull = async (error: unknown): Promise<void> => {
    if (!isFull(error)) throw error
    const done =
      isIndex(stored) &&
      (await rewrite(storage, key, stored, list()).catch((other: unknown) => {
        if (!isFull(other)) throw other
        return false
      }))
    if (!done) throw new Error(`${FULL} (${error instanceof Error ? error.message : String(error)})`)
    // Everyone who shows the list reloads on a change of the index. The list is saved, so a failure here is not one of the save.
    await storage.set(key, { ...stored, again: (stored.again ?? 0) + 1 }).catch(() => storage.set(key, stored).catch(() => undefined))
  }
  const replaced = async (keep?: string): Promise<void> => {
    const now = Date.now()
    await sweep(storage, key, (gen) => gen !== keep && ((current !== undefined && timeOf(gen) <= timeOf(current)) || isStale(gen, now)))
  }
  if (bytesOf(value) <= VALUE_BYTES) {
    try {
      await storage.set(key, value)
    } catch (error) {
      return whenFull(error)
    }
    return replaced()
  }
  const parts = split(key, list())
  // What an interrupted save left behind goes first: it counts towards Orca's total.
  const now = Date.now()
  await sweep(storage, key, (gen) => gen !== current && ((current !== undefined && timeOf(gen) <= timeOf(current)) || isStale(gen, now)))
  const gen = newGen(current)
  try {
    for (let i = 0; i < parts.length; i++) await storage.set(`${key}.${gen}.${i}`, parts[i])
    // The index last: until it is written the last list is the stored one.
    await storage.set(key, { chunked: 1, gen, parts: parts.length })
  } catch (error) {
    await sweep(storage, key, (other) => other === gen).catch(() => undefined)
    return whenFull(error)
  }
  await replaced(gen)
}

/** Stores a list under `key`: the plain list when it fits one value, else parts and an index naming them. */
export const writeChunked = (storage: Storage, key: string, value: readonly unknown[]): Promise<void> =>
  inTurn(key, () => write(storage, key, value as JsonValue[], () => value as JsonValue[]))

/** Stores an object under `key`, as it is when it fits one value, else as its entries in parts. */
export const writeMap = (storage: Storage, key: string, value: Readonly<Record<string, unknown>>): Promise<void> =>
  inTurn(key, () => write(storage, key, value as JsonValue, () => Object.entries(value) as JsonValue[]))

/** What `writeChunked` stored under `key`; also a value stored plain. Throws when a part is missing. */
export async function readChunked(storage: Storage, key: string): Promise<JsonValue | null> {
  let raw = await storage.get(key)
  for (let attempt = 0; attempt < 5; attempt++) {
    if (!isIndex(raw)) return raw
    const out: JsonValue[] = []
    let whole = true
    for (let i = 0; whole && i < raw.parts; i++) {
      const part = await storage.get(`${key}.${raw.gen}.${i}`)
      if (Array.isArray(part)) out.push(...part)
      else whole = false
    }
    if (whole) return out
    // A save may have replaced these parts while they were read.
    const again = await storage.get(key)
    if (isIndex(again) && again.gen === raw.gen) break
    raw = again
  }
  throw new Error(`Could not read ${key}: a stored part is missing`)
}

/** What `writeMap` stored under `key`. */
export async function readMap(storage: Storage, key: string): Promise<JsonValue | null> {
  const value = await readChunked(storage, key)
  return Array.isArray(value) ? (Object.fromEntries(value as [string, JsonValue][]) as JsonValue) : value
}

/**
 * A reload driven by storage changes: one runs at a time, and changes arriving during it queue one more.
 * A failed run goes to `fail` (quiet by default) and never rejects, so a burst leaves nothing uncaught.
 */
export function coalesceReload(load: () => Promise<void>, fail: (error: unknown) => void = () => undefined): () => void {
  let running = false
  let queued = false
  const run = (): void => {
    if (running) {
      queued = true
      return
    }
    running = true
    Promise.resolve()
      .then(load)
      .catch((error: unknown) => {
        try {
          fail(error)
        } catch {
          // A reporter that throws must not leave the reload chain rejected.
        }
      })
      .finally(() => {
        running = false
        if (!queued) return
        queued = false
        run()
      })
  }
  return run
}
