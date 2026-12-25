import { assert, test } from 'orca/testing'
import type { JsonValue } from 'orca'
import { fitsItem, PART_BYTES, readChunked, readMap, writeChunked, writeMap, type Storage, coalesceReload } from './store'

/** A promise and its resolver, for gating a reload without real-time waits (lib is ES2022: no `Promise.withResolvers`). */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((resolveIt) => {
    resolve = resolveIt
  })
  return { promise, resolve }
}

const plain = (): { storage: Storage; data: Map<string, JsonValue> } => {
  const data = new Map<string, JsonValue>()
  return {
    data,
    storage: {
      get: async (key) => data.get(key) ?? null,
      set: async (key, value) => {
        data.set(key, value)
      },
      delete: async (key) => {
        data.delete(key)
      },
      keys: async () => [...data.keys()]
    }
  }
}

const gen = (time: number): string => `${time.toString(36)}-test`

test('a ~600 KB list round-trips across parts, each under the part size', async () => {
  const { storage, data } = plain()
  const items = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, title: `${i} ${'x'.repeat(10_000)}` }))
  await writeChunked(storage, 'todos', items)
  assert.deepEqual(await readChunked(storage, 'todos'), items)
  const index = data.get('todos')
  assert.ok(typeof index === 'object' && index !== null && !Array.isArray(index))
  assert.equal('chunked' in index ? index.chunked : undefined, 1)
  const parts = [...data.keys()].filter((key) => key.startsWith('todos.'))
  assert.ok(parts.length > 1, '600 KB needs several parts')
  for (const key of parts) assert.ok(JSON.stringify(data.get(key)).length <= PART_BYTES, `${key} fits`)
})

test('a legacy plain array is read as it is', async () => {
  const { storage, data } = plain()
  const todos = [{ id: 'a', title: 'Fix login' }]
  data.set('todos', todos)
  assert.deepEqual(await readChunked(storage, 'todos'), todos)
  assert.equal(await readChunked(storage, 'notes'), null)
})

test('an interrupted write leaves the previous generation readable', async () => {
  const { storage, data } = plain()
  const old = [{ id: 'a', title: 'Old' }]
  await writeChunked(storage, 'todos', old)
  // The new parts landed, the index did not: the old index still points at the complete old generation.
  data.set('todos.zzzz-test.0', [{ id: 'b', title: 'New' }])
  assert.deepEqual(await readChunked(storage, 'todos'), old)
})

test('a missing part never falls back to an older generation: it throws', async () => {
  const { storage, data } = plain()
  data.set('todos', { chunked: 1, gen: gen(2000), parts: 2 })
  data.set(`todos.${gen(2000)}.0`, [{ id: 'new' }])
  data.set(`todos.${gen(1000)}.0`, [{ id: 'old' }])
  data.set(`todos.${gen(1000)}.1`, [{ id: 'older' }])
  await assert.rejects(readChunked(storage, 'todos'), /a stored part is missing/)
})

test('writing again removes every part of older generations', async () => {
  const { storage, data } = plain()
  // Past one value, so it is stored in parts: a small list stays plain.
  const big = (id: string) => Array.from({ length: 30 }, (_, i) => ({ id: `${id}${i}`, title: 'x'.repeat(10_000) }))
  await writeChunked(storage, 'todos', big('a'))
  await writeChunked(storage, 'todos', big('b'))
  const parts = [...data.keys()].filter((key) => key.startsWith('todos.'))
  assert.ok(parts.length > 0)
  const gens = new Set(parts.map((key) => key.split('.')[1]))
  assert.equal(gens.size, 1, 'only the newest generation keeps parts')
  const indices = parts.map((key) => Number(key.split('.')[2])).sort((a, b) => a - b)
  assert.deepEqual(indices, indices.map((_, i) => i))
  const index = data.get('todos')
  assert.ok(typeof index === 'object' && index !== null && !Array.isArray(index))
  assert.equal('gen' in index ? index.gen : undefined, [...gens][0])
})

test('a reload runs one at a time, queues just one more, and swallows failures', async () => {
  const held = deferred()
  const twice = deferred()
  let active = 0
  let peak = 0
  let runs = 0
  const reload = coalesceReload(async () => {
    runs++
    active++
    peak = Math.max(peak, active)
    if (runs === 1) await held.promise
    active--
    if (runs === 2) twice.resolve()
  })
  reload()
  reload()
  reload()
  await Promise.resolve()
  assert.deepEqual([runs, peak], [1, 1], 'a run in flight keeps the changes waiting')
  held.resolve()
  await twice.promise
  assert.deepEqual([runs, peak], [2, 1], 'one queued run, never two at once')

  // A failure is reported once per run, the queue still runs, and nothing rejects.
  const failedTwice = deferred()
  let failed = 0
  let tries = 0
  const failing = coalesceReload(
    async () => {
      tries++
      throw new Error('Too many requests.')
    },
    () => {
      failed++
      if (failed === 2) failedTwice.resolve()
    }
  )
  failing()
  failing()
  await failedTwice.promise
  assert.deepEqual([tries, failed], [2, 2])

  // The default failure handler is quiet: the rejection is caught, not left unhandled.
  const quiet = coalesceReload(async () => {
    throw new Error('Too many requests.')
  })
  quiet()
  await Promise.resolve()
})

test('one item over a value is refused with a message saying which', async () => {
  const { storage } = plain()
  await assert.rejects(writeChunked(storage, 'notes', [{ id: 'a', body: 'x'.repeat(262_200) }]), (error: unknown) => {
    return error instanceof Error && /One notes item is \d+ bytes; at most 262142 fit/.test(error.message)
  })
})

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

/** Storage with Orca's limits: 256 KB a value and 1024 keys. */
function fake(): Storage & { data: Map<string, JsonValue>; failOn: (key: string) => boolean; onSet: (key: string) => Promise<void> } {
  const data = new Map<string, JsonValue>()
  const store = {
    data,
    failOn: (_key: string) => false,
    onSet: async (_key: string) => {},
    get: async (key: string) => (data.has(key) ? (JSON.parse(JSON.stringify(data.get(key))) as JsonValue) : null),
    set: async (key: string, value: JsonValue) => {
      await store.onSet(key)
      if (store.failOn(key)) throw new Error('storage exceeds 5242880 bytes')
      if (bytes(value) > 262_144) throw new Error('value exceeds 262144 bytes')
      if (!data.has(key) && data.size >= 1024) throw new Error('storage exceeds the 1024-key limit')
      data.set(key, JSON.parse(JSON.stringify(value)) as JsonValue)
    },
    delete: async (key: string) => void data.delete(key),
    keys: async () => [...data.keys()]
  }
  return store
}

const list = (count: number, size = 1000): JsonValue[] => Array.from({ length: count }, (_, i) => ({ id: `t${i}`, text: 'x'.repeat(size) }))

test('a list that fits one value is stored as the plain list, as before', async () => {
  const storage = fake()
  await writeChunked(storage, 'todos', list(10))
  assert.deepEqual(storage.data.get('todos'), list(10))
  assert.deepEqual([...storage.data.keys()], ['todos'])
  assert.deepEqual(await readChunked(storage, 'todos'), list(10))
})

test('anything Orca takes in one value stays plain, up to its limit', async () => {
  const storage = fake()
  const near = list(250)
  assert.ok(bytes(near) > PART_BYTES && bytes(near) <= 262_144)
  await writeChunked(storage, 'todos', near)
  assert.deepEqual([...storage.data], [['todos', near]])
  const map = Object.fromEntries(near.map((item, i) => [`f${i}`, item]))
  await writeMap(storage, 'files', map)
  assert.deepEqual(storage.data.get('files'), map)
})

test('a save leaves the parts another worker is still writing', async () => {
  const storage = fake()
  await writeChunked(storage, 'todos', list(700))
  // Newer than anything this save knows of: a second worker's first part, its index not yet written.
  const other = 'zzzzzzzzz-abcdef'
  storage.data.set(`todos.${other}.0`, list(1))
  await writeChunked(storage, 'todos', list(800))
  await writeChunked(storage, 'todos', list(3))
  assert.ok(storage.data.has(`todos.${other}.0`))
})

test('a list past 256 KB is split into parts and read back in order', async () => {
  const storage = fake()
  await writeChunked(storage, 'todos', list(700))
  assert.ok(storage.data.size > 2)
  for (const value of storage.data.values()) assert.ok(bytes(value) <= PART_BYTES)
  assert.deepEqual(await readChunked(storage, 'todos'), list(700))
})

test('each save removes the last one’s parts, and a list that shrinks is plain again', async () => {
  const storage = fake()
  await writeChunked(storage, 'todos', list(700))
  const count = storage.data.size
  await writeChunked(storage, 'todos', list(700))
  assert.equal(storage.data.size, count)
  await writeChunked(storage, 'todos', list(3))
  assert.deepEqual([...storage.data.keys()], ['todos'])
})

test('an item over a part gets its own, and one over a value is refused before anything is written', async () => {
  const storage = fake()
  const big = [{ id: 'a', text: 'x'.repeat(40_000) }, { id: 'b', text: 'x'.repeat(230_000) }, { id: 'c' }]
  await writeChunked(storage, 'notes', big)
  assert.deepEqual(await readChunked(storage, 'notes'), big)
  const before = [...storage.data]
  await assert.rejects(writeChunked(storage, 'notes', [{ id: 'd', text: 'x'.repeat(300_000) }]), /Shorten it/)
  assert.deepEqual([...storage.data], before)
})

test('a save that fails keeps the last list and leaves no parts behind', async () => {
  const storage = fake()
  await writeChunked(storage, 'todos', list(700))
  const before = [...storage.data]
  // The index is written last.
  storage.failOn = (key) => key === 'todos'
  await assert.rejects(writeChunked(storage, 'todos', list(800)), /5242880/)
  assert.deepEqual([...storage.data], before)
  assert.deepEqual(await readChunked(storage, 'todos'), list(700))
})

test('two saves at once do not remove each other’s parts', async () => {
  const storage = fake()
  storage.onSet = () => new Promise((done) => setTimeout(done, 1))
  await Promise.all([writeChunked(storage, 'todos', list(700)), writeChunked(storage, 'todos', list(900))])
  assert.deepEqual(await readChunked(storage, 'todos'), list(900))
})

test('a read that a save overtakes reads the new list', async () => {
  const storage = fake()
  await writeChunked(storage, 'todos', list(700))
  const get = storage.get
  let overtaken = false
  storage.get = async (key) => {
    const value = await get(key)
    if (key === 'todos' && !overtaken) {
      overtaken = true
      await writeChunked(storage, 'todos', list(800))
    }
    return value
  }
  assert.deepEqual(await readChunked(storage, 'todos'), list(800))
})

test('a missing part is an error, never a shorter list', async () => {
  const storage = fake()
  await writeChunked(storage, 'todos', list(700))
  storage.data.delete([...storage.data.keys()].find((key) => key.endsWith('.1'))!)
  await assert.rejects(readChunked(storage, 'todos'), /part is missing/)
})

test('a map past 256 KB is split too, and a small one stays a plain object', async () => {
  const storage = fake()
  const small = { a: { id: '1' } }
  await writeMap(storage, 'files', small)
  assert.deepEqual(storage.data.get('files'), small)
  const big = Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`/repo/web/todos/WEB-${i}.md`, { id: `t${i}`, hash: 'x'.repeat(200) }]))
  await writeMap(storage, 'files', big)
  assert.deepEqual(await readMap(storage, 'files'), big)
  await writeMap(storage, 'files', small)
  assert.deepEqual([...storage.data.keys()], ['files'])
})

test('fitsItem: one value takes 262142 bytes of an item, no more', () => {
  const item = (text: string): { text: string } => ({ text })
  const empty = new TextEncoder().encode(JSON.stringify(item(''))).length
  assert.ok(fitsItem(item('a'.repeat(262_142 - empty))))
  assert.ok(!fitsItem(item('a'.repeat(262_143 - empty))))
})

test('a list at Orca’s storage cap can still be changed and deleted from; growing it says storage is full', async () => {
  const { storage, data } = plain()
  const sizeOf = (value: JsonValue): number => new TextEncoder().encode(JSON.stringify(value, null, 2)).length
  let cap = Infinity
  const set = storage.set
  storage.set = async (key, value) => {
    const others = [...data].reduce((sum, [k, v]) => sum + (k === key ? 0 : sizeOf(v)), 0)
    if (others + sizeOf(value) > cap) throw new Error('storage exceeds 5242880 bytes')
    return set(key, value)
  }
  const list = Array.from({ length: 3000 }, (_, i) => ({ id: `t${i}`, text: 'x'.repeat(300), status: 'ready' }))
  await writeChunked(storage, 'todos', list)
  cap = [...data.values()].reduce((sum: number, v) => sum + sizeOf(v), 0) + 1000

  const removed = list.filter((t) => t.id !== 't5')
  await writeChunked(storage, 'todos', removed)
  assert.deepEqual(await readChunked(storage, 'todos'), removed)
  const done = removed.map((t) => (t.id === 't2900' ? { ...t, status: 'done' } : t))
  await writeChunked(storage, 'todos', done)
  assert.deepEqual(await readChunked(storage, 'todos'), done)

  // The panels and the worker reload on a write of `todos` itself, not of its parts.
  let told: string[] = []
  const capped = storage.set
  storage.set = async (key, value) => {
    const before = JSON.stringify(data.get(key))
    await capped(key, value)
    if (JSON.stringify(value) !== before) told.push(key)
  }
  const again = done.map((t) => (t.id === 't2901' ? { ...t, status: 'done' } : t))
  await writeChunked(storage, 'todos', again)
  assert.equal(told.at(-1), 'todos', 'a save over the stored parts is announced, after them')
  told = []
  await writeChunked(storage, 'todos', done)
  assert.equal(told.at(-1), 'todos', 'and so is the next one')
  storage.set = async (key, value) => {
    if (key === 'todos') throw new Error('storage exceeds 5242880 bytes')
    return capped(key, value)
  }
  await writeChunked(storage, 'todos', again)
  assert.deepEqual(await readChunked(storage, 'todos'), again, 'saved, even with no room to announce it')
  storage.set = capped
  await writeChunked(storage, 'todos', done)

  const grown = [...done, ...Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, text: 'x'.repeat(300), status: 'ready' }))]
  await assert.rejects(writeChunked(storage, 'todos', grown), /storage is full/)
  assert.deepEqual(await readChunked(storage, 'todos'), done, 'nothing changed')
  assert.ok((await storage.keys()).length === data.size && data.size < 12, 'no parts left behind')
})

test('stale orphaned parts from crashed writes are swept on plain and chunked writes, while fresh concurrent parts stay', async () => {
  const storage = fake()
  const staleGen = gen(Date.now() - 120_000)
  const freshGen = gen(Date.now() - 5_000)

  // Plain (unchunked) current value: stale orphan is swept, fresh part stays.
  await writeChunked(storage, 'todos', list(3))
  storage.data.set(`todos.${staleGen}.0`, list(10))
  storage.data.set(`todos.${freshGen}.0`, list(10))
  await writeChunked(storage, 'todos', list(4))
  assert.equal(storage.data.has(`todos.${staleGen}.0`), false, 'stale orphan swept on plain write')
  assert.equal(storage.data.has(`todos.${freshGen}.0`), true, 'fresh concurrent part kept on plain write')

  // Chunked write where stale orphan has a timestamp newer than current index (e.g. crashed newer write).
  const olderCurrent = gen(Date.now() - 180_000)
  storage.data.clear()
  storage.data.set('todos', { chunked: 1, gen: olderCurrent, parts: 1 })
  storage.data.set(`todos.${olderCurrent}.0`, list(10))
  storage.data.set(`todos.${staleGen}.0`, list(10))
  storage.data.set(`todos.${freshGen}.0`, list(10))
  await writeChunked(storage, 'todos', list(700))
  assert.equal(storage.data.has(`todos.${staleGen}.0`), false, 'stale newer orphan swept on chunked write')
  assert.equal(storage.data.has(`todos.${freshGen}.0`), true, 'fresh concurrent part kept on chunked write')
  assert.deepEqual(await readChunked(storage, 'todos'), list(700))
})

test('a chunked write recovers near storage cap by reclaiming stale crashed orphans before writing new parts', async () => {
  const { storage, data } = plain()
  const sizeOf = (value: JsonValue): number => new TextEncoder().encode(JSON.stringify(value)).length
  const olderCurrent = gen(Date.now() - 180_000)
  const crashedGen = gen(Date.now() - 120_000)
  const currentList = list(300)
  const nextList = list(300)
  data.set('todos', { chunked: 1, gen: olderCurrent, parts: 2 })
  data.set(`todos.${olderCurrent}.0`, currentList.slice(0, 150))
  data.set(`todos.${olderCurrent}.1`, currentList.slice(150))
  // Crashed newer generation occupying quota alongside current.
  data.set(`todos.${crashedGen}.0`, currentList.slice(0, 150))
  data.set(`todos.${crashedGen}.1`, currentList.slice(150))
  const cap = [...data.values()].reduce((sum: number, v) => sum + sizeOf(v), 0) + 5000
  const rawSet = storage.set
  storage.set = async (key, value) => {
    const others = [...data].reduce((sum, [k, v]) => sum + (k === key ? 0 : sizeOf(v)), 0)
    if (others + sizeOf(value) > cap) throw new Error('storage exceeds 5242880 bytes')
    return rawSet(key, value)
  }

  await writeChunked(storage, 'todos', nextList)
  assert.equal(data.has(`todos.${crashedGen}.0`), false)
  assert.equal(data.has(`todos.${crashedGen}.1`), false)
  assert.deepEqual(await readChunked(storage, 'todos'), nextList)
})
