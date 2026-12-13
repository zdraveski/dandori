import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker
afterEach(async () => void (await worker?.deactivate()))

test('a list of to-dos past 256 KB is still saved and read back', async () => {
  const host = mockHost()
  worker = await mountWorker(workerModule, { host })
  const long = 'x'.repeat(15_000)
  for (let i = 0; i < 20; i++) {
    const added = (await worker.request('todos.add', { text: `Big ${i} +web` })) as Todo
    await worker.request('todos.update', { id: added.id, description: long })
  }
  const list = (await worker.request('todos.list')) as Todo[]
  assert.equal(list.length, 20)
  assert.ok(list.every((t) => t.description === long))
  const { todos } = host.data().storage as { todos: { chunked?: number; parts?: number } }
  assert.deepEqual([todos.chunked, todos.parts], [1, 2])
})
