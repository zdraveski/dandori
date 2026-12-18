import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { JsonValue } from 'orca'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(() => worker?.deactivate())

const refused = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'

test('todos.update sets a wait (by as id or address), replaces it and clears it with null', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'Blocker' })) as Todo
  const b = (await worker.request('todos.add', { text: 'Waiter', status: 'backlog' })) as Todo
  const set = (await worker.request('todos.update', { id: b.ref, wait: { for: 'Sam', by: a.ref.toLowerCase() } })) as Todo
  assert.deepEqual(set.wait, { for: 'Sam', by: a.id })
  assert.equal(set.status, 'backlog')
  const replaced = (await worker.request('todos.update', { id: b.id, wait: { by: a.id } })) as Todo
  assert.deepEqual(replaced.wait, { by: a.id })
  const cleared = (await worker.request('todos.update', { id: b.id, wait: null })) as Todo
  assert.equal('wait' in cleared, false)
  const stored = (worker.host.data().storage.todos as Todo[]).find((t) => t.id === b.id)!
  assert.equal('wait' in stored, false)
})

test('todos.update refuses a bad wait, itself, an unknown blocker and a loop, and changes nothing', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'A' })) as Todo
  const b = (await worker.request('todos.add', { text: 'B' })) as Todo
  const c = (await worker.request('todos.add', { text: 'C' })) as Todo
  await worker.request('todos.update', { id: b.id, wait: { by: a.id } })
  await worker.request('todos.update', { id: c.id, wait: { by: b.ref } })
  const before = await worker.request('todos.list')
  const inputs: JsonValue[] = [
    { id: a.id, wait: { by: a.id } },
    { id: a.id, wait: { by: 'NOPE-9' } },
    { id: a.id, wait: { by: b.id } },
    { id: a.id, wait: { by: c.ref } },
    { id: a.id, wait: {} },
    { id: a.id, wait: { until: 'tomorrow' } },
    { id: a.id, wait: 'Sam' }
  ]
  for (const input of inputs) await assert.rejects(worker.request('todos.update', input), refused)
  assert.deepEqual(await worker.request('todos.list'), before)
})

test('todos.list filter waiting; active keeps showing waiting to-dos', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'Waits' })) as Todo
  await worker.request('todos.add', { text: 'Free' })
  await worker.request('todos.update', { id: a.id, wait: { for: 'Sam' } })
  const titles = async (filter: string): Promise<string[]> =>
    ((await worker!.request('todos.list', { filter })) as Todo[]).map((t) => t.title)
  assert.deepEqual(await titles('waiting'), ['Waits'])
  assert.deepEqual(await titles('active'), ['Waits', 'Free'])
})

const stored = (w: TestWorker): Todo[] => w.host.data().storage.todos as Todo[]
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

test('every save releases: the blocker done, the blocker removed', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'A' })) as Todo
  const b = (await worker.request('todos.add', { text: 'B' })) as Todo
  const c = (await worker.request('todos.add', { text: 'C' })) as Todo
  await worker.request('todos.update', { id: b.id, wait: { for: 'Sam', by: a.id } })
  await worker.request('todos.update', { id: c.id, wait: { by: b.id } })
  await worker.request('todos.update', { id: a.id, status: 'done' })
  const afterDone = stored(worker)
  assert.deepEqual(afterDone.find((t) => t.id === b.id)!.wait, { for: 'Sam' })
  assert.deepEqual(afterDone.find((t) => t.id === c.id)!.wait, { by: b.id })
  await worker.request('todos.remove', { id: b.id })
  assert.equal('wait' in stored(worker).find((t) => t.id === c.id)!, false)
})

const seeded = (wait: unknown): { todos: unknown[] } => ({
  todos: [{ id: 'w1', ref: 'AR-1', title: 'Waits', status: 'ready', order: 0, createdAt: 1, updatedAt: 1, wait }]
})

test('a passed until is released on load, without any request', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: seeded({ until: '2020-01-01T00:00:00.000Z' }) as never }) })
  await worker.request('projects.list') // queued behind the start-up pass
  assert.equal('wait' in stored(worker)[0], false)
})

test('todos.list releases a passed until before it answers', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: seeded({ for: 'Sam' }) as never }) })
  await worker.request('projects.list')
  // Written behind the worker's back, as a worker gone idle would find it later.
  const list = stored(worker)
  list[0].wait = { for: 'Sam', until: '2020-01-01T00:00:00.000Z' }
  assert.equal(stored(worker)[0].wait?.until, '2020-01-01T00:00:00.000Z')
  const shown = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(shown[0].wait, { for: 'Sam' })
})

test('a timer releases the earliest until while the worker runs', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'Soon' })) as Todo
  const until = new Date(Date.now() + 300).toISOString()
  await worker.request('todos.update', { id: a.id, wait: { until } })
  assert.deepEqual(stored(worker)[0].wait, { until })
  for (let i = 0; i < 40 && 'wait' in stored(worker)[0]; i++) await sleep(50)
  assert.equal('wait' in stored(worker)[0], false)
})

test('todos.get releases a passed until before it answers', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: seeded({ for: 'Sam' }) as never }) })
  await worker.request('projects.list')
  stored(worker)[0].wait = { for: 'Sam', until: '2020-01-01T00:00:00.000Z' }
  const byId = (await worker.request('todos.get', { id: 'w1' })) as Todo
  assert.deepEqual(byId.wait, { for: 'Sam' })
  stored(worker)[0].wait = { until: '2020-01-01T00:00:00.000Z' }
  const byRef = (await worker.request('todos.get', { ref: byId.ref })) as Todo
  assert.equal('wait' in byRef, false)
})

test('a release that cannot be stored still answers todos.list and todos.get from storage', async () => {
  const host = mockHost({
    storage: seeded({ until: '2020-01-01T00:00:00.000Z' }) as never,
    results: {
      'storage.set': () => {
        throw hostError('internal', 'disk full')
      }
    }
  })
  worker = await mountWorker(workerModule, { host })
  const list = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(list.map((t) => t.id), ['w1'])
  const one = (await worker.request('todos.get', { id: 'w1' })) as Todo
  assert.equal(one.id, 'w1')
})

test('an until past the timer cap re-arms in steps until it passes', async () => {
  const cap = workerModule.waitTiming.maxMs
  workerModule.waitTiming.maxMs = 100
  try {
    worker = await mountWorker(workerModule, { host: mockHost() })
    const a = (await worker.request('todos.add', { text: 'Later' })) as Todo
    const until = new Date(Date.now() + 450).toISOString()
    await worker.request('todos.update', { id: a.id, wait: { until } })
    await sleep(250) // the capped timer fired at least once and found nothing to release yet
    assert.deepEqual(stored(worker)[0].wait, { until })
    for (let i = 0; i < 40 && 'wait' in stored(worker)[0]; i++) await sleep(50)
    assert.equal('wait' in stored(worker)[0], false)
  } finally {
    workerModule.waitTiming.maxMs = cap
  }
})

test('deactivate clears the wait timer', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'Soon' })) as Todo
  const until = new Date(Date.now() + 200).toISOString()
  await worker.request('todos.update', { id: a.id, wait: { until } })
  const w = worker
  await w.deactivate()
  worker = undefined
  await sleep(450)
  assert.deepEqual(stored(w)[0].wait, { until })
})

test('todos.update with waitBase saves only the parts typed over it, so a wait set since stays', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const blocker = (await worker.request('todos.add', { text: 'Blocker' })) as Todo
  const todo = (await worker.request('todos.add', { text: 'Waiter' })) as Todo
  const until = '2999-01-01T00:00:00.000Z'
  const send = async (input: Record<string, JsonValue>): Promise<Todo> => (await worker!.request('todos.update', { id: todo.id, ...input })) as Todo

  // The panel showed no wait; an agent blocked it meanwhile.
  await worker.request('todos.amend', { id: todo.id, wait: { by: blocker.ref } })
  assert.deepEqual((await send({ wait: { for: 'Sam' }, waitBase: {} })).wait, { by: blocker.id, for: 'Sam' })
  // A field emptied drops its own part only.
  await worker.request('todos.amend', { id: todo.id, wait: { until } })
  assert.deepEqual((await send({ wait: null, waitBase: { for: 'Sam' } })).wait, { by: blocker.id, until })
  // Clear sends no base and drops everything.
  assert.equal('wait' in (await send({ wait: null })), false)
})
