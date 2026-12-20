import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(() => worker?.deactivate())

const refused = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'

test('sub-issues: add by id, address or ^REF; set, clear and refuse; removing a parent frees its children', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const parent = (await worker.request('todos.add', { text: 'Login #auth +Web' })) as Todo
  const byId = (await worker.request('todos.add', { text: 'Repro', parent: parent.id })) as Todo
  const byRef = (await worker.request('todos.add', { text: 'Fix', parent: parent.ref.toLowerCase() })) as Todo
  const quick = (await worker.request('todos.add', { text: `Ship ^${parent.ref}` })) as Todo
  for (const t of [byId, byRef, quick]) {
    assert.equal(t.parentId, parent.id)
    assert.equal(t.project, 'Web')
    assert.deepEqual(t.tags, ['auth'])
  }
  assert.equal(quick.title, 'Ship')
  assert.notEqual(byId.ref, parent.ref)

  const got = (await worker.request('todos.get', { ref: parent.ref })) as Todo & { children: { id: string; status: string }[]; parent: unknown }
  assert.equal(got.parent, null)
  assert.deepEqual(got.children.map((c) => c.id), [byId.id, byRef.id, quick.id])
  const kid = (await worker.request('todos.get', { id: byId.id })) as { parent: { id: string; ref: string; title: string } }
  assert.deepEqual(kid.parent, { id: parent.id, ref: parent.ref, title: 'Login' })

  const other = (await worker.request('todos.add', { text: 'Other' })) as Todo
  const before = await worker.request('todos.list')
  for (const input of [
    { id: other.id, parent: other.id },
    { id: other.id, parent: byId.id },
    { id: parent.id, parent: other.id },
    { id: other.id, parent: 'NOPE-1' }
  ]) {
    await assert.rejects(worker.request('todos.update', input), refused)
  }
  await assert.rejects(worker.request('todos.add', { text: 'Deep', parent: byId.id }), refused)
  assert.deepEqual(await worker.request('todos.list'), before)

  const set = (await worker.request('todos.update', { id: other.id, parent: parent.ref })) as Todo
  assert.equal(set.parentId, parent.id)
  const cleared = (await worker.request('todos.update', { id: other.id, parent: null })) as Todo
  assert.equal(cleared.parentId, null)

  await worker.request('todos.remove', { id: parent.id })
  const left = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(left.map((t) => t.parentId), left.map(() => null))
  assert.equal(left.length, 4)
})

test('clearing done to-dos frees their open children, which can then take sub-issues', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const parent = (await worker.request('todos.add', { text: 'Parent' })) as Todo
  const child = (await worker.request('todos.add', { text: 'Child', parent: parent.id })) as Todo
  await worker.request('todos.update', { id: parent.id, status: 'done' })
  assert.deepEqual(await worker.request('todos.clearDone'), { removed: 1 })
  // The stored list itself, not todos.list: that heals a dangling parentId on read, so it would pass without clearDone's own fix.
  const stored = worker.host.data().storage.todos as Todo[]
  assert.deepEqual(stored.map((t) => [t.id, t.parentId]), [[child.id, null]])
  const left = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(left.map((t) => [t.id, t.parentId]), [[child.id, null]])
  const grand = (await worker.request('todos.add', { text: 'Grandchild', parent: child.id })) as Todo
  assert.equal(grand.parentId, child.id)
})

test('a stored parentId that names no to-do reads as top-level', async () => {
  const todo = { id: 'c', ref: 'K-1', title: 'Orphan', status: 'ready', parentId: 'gone', order: 0, createdAt: 1 }
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [todo] } }) })
  assert.equal(((await worker.request('todos.list')) as Todo[])[0].parentId, null)
})

test('^ of an address a to-do gave up still names it as parent', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const parent = (await worker.request('todos.add', { text: 'Parent +Alpha' })) as Todo
  await worker.request('todos.update', { id: parent.id, project: 'Beta' })
  const child = (await worker.request('todos.add', { text: `child ^${parent.ref}` })) as Todo
  assert.equal(child.parentId, parent.id)
})

test('a first note that opens with the words of a wait line does not make the to-do wait', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  for (const append of ['Blocked by: K-9 was the cause, now fixed', 'Waits for: nothing any more']) {
    const { id } = (await worker.request('todos.add', { text: 'Bug' })) as Todo
    const noted = (await worker.request('todos.amend', { id, append })) as Todo
    assert.equal(noted.notes, `Note: ${append}`)
  }
})
