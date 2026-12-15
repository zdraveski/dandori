import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { localDay } from './due'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(() => worker?.deactivate())

const refused = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'

test('due: set by quick add, by the request field and by an update; cleared with null; a bad one is refused', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const typed = (await worker.request('todos.add', { text: 'Pay rent due:2027-01-20' })) as Todo
  assert.equal(typed.title, 'Pay rent')
  assert.equal(typed.due, '2027-01-20')
  const asked = (await worker.request('todos.add', { text: 'Call due:2027-01-20', due: 'today' })) as Todo
  assert.equal(asked.due, localDay(Date.now()))
  const moved = (await worker.request('todos.update', { id: asked.ref, due: '2027-02-01' })) as Todo
  assert.equal(moved.due, '2027-02-01')
  const cleared = (await worker.request('todos.update', { id: asked.ref, due: null })) as Todo
  assert.equal('due' in cleared, false)
  await assert.rejects(worker.request('todos.update', { id: asked.ref, due: 'someday' }), refused)
  await assert.rejects(worker.request('todos.add', { text: 'x', due: '2027-02-30' }), refused)
})
