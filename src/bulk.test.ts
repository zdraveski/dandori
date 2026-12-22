// Bulk edit: the rule that changes several to-dos at once, and the worker request that saves it once.
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { bulkChanges, bulkTodos, updateTodo, type BulkPatch, type Todo } from './model'
import * as workerModule from './worker'
import { pendingDelete } from './ui/pending-delete'

let worker: TestWorker | undefined
let dir = ''
afterEach(async () => {
  // Awaited: the write pass must be done before its folder is removed.
  await worker?.deactivate()
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = ''
})

const todo = (id: string, more: Partial<Todo> = {}): Todo =>
  ({ id, ref: '', title: id, status: 'ready', priority: null, tags: [], description: '', notes: '', links: [], sessions: [], project: null, parentId: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...more }) as Todo

const column = (todos: readonly Todo[], status: string): string[] => todos.filter((t) => t.status === status).sort((a, b) => a.order - b.order).map((t) => t.id)

test('bulk rule: a status change puts the named to-dos first in the column, in the order given', () => {
  const before = [todo('a', { order: 1 }), todo('b', { order: 2 }), todo('c', { order: 3 }), todo('d', { status: 'doing', order: 1 })]
  const { todos, found } = bulkTodos(before, ['a', 'c'], { patch: { status: 'doing' } }, 100)
  assert.deepEqual(column(todos, 'doing'), ['a', 'c', 'd'])
  assert.deepEqual(column(todos, 'ready'), ['b'])
  assert.deepEqual(found, ['a', 'c'])
  assert.equal(todos.find((t) => t.id === 'b'), before[1])
})

test('bulk rule: delete makes the sub-issues of a deleted to-do top level; unknown and repeated ids count once', () => {
  const before = [todo('a'), todo('b', { parentId: 'a' }), todo('c')]
  const { todos, found } = bulkTodos(before, ['a', 'gone', 'a', 'c'], { delete: true }, 100)
  assert.deepEqual(todos.map((t) => [t.id, t.parentId]), [['b', null]])
  assert.deepEqual(found, ['a', 'c'])
})

test('bulk rule: priority, project and due are set and cleared; only a real difference counts as a change', () => {
  const before = [todo('a', { priority: 'high', project: 'Web', due: '2027-01-05' })]
  const clear = { patch: { priority: null, project: null, due: null } } as const
  const [a] = bulkTodos(before, ['a'], clear, 100).todos
  assert.deepEqual([a.priority, a.project, a.due, a.updatedAt], [null, null, undefined, 100])
  assert.equal(bulkChanges(before[0], clear), true)
  assert.equal(bulkChanges(a, clear), false)
  assert.equal(bulkChanges(before[0], { patch: { project: 'web' } }), false, 'the same project spelled otherwise')
  assert.equal(bulkChanges(before[0], { patch: { priority: 'high' } }), false)
  assert.equal(bulkChanges(before[0], { delete: true }), true)
})

const all = async (): Promise<Todo[]> => (await worker!.request('todos.list', { filter: 'all' })) as Todo[]
const add = async (text: string, more: Record<string, unknown> = {}): Promise<Todo> => (await worker!.request('todos.add', { text, ...more })) as Todo
const refused = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'

test('todos.bulk: one request saves the list once, and says which ids it did not find', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = await add('a +Web')
  const b = await add('b +Web')
  const c = await add('c')
  const saves = (): number => (worker!.host.callsOf('storage.set') as { key: string }[]).filter((s) => s.key === 'todos').length
  const before = saves()
  const result = await worker.request('todos.bulk', { ids: [a.id, b.ref, 'nope'], priority: 'high', status: 'doing', due: '2027-01-20' })
  assert.deepEqual(result, { changed: 2, missing: ['nope'] })
  assert.equal(saves(), before + 1)
  const list = await all()
  for (const id of [a.id, b.id]) {
    const t = list.find((x) => x.id === id)!
    assert.deepEqual([t.priority, t.status, t.due], ['high', 'doing', '2027-01-20'])
  }
  assert.deepEqual(column(list, 'doing'), [a.id, b.id])
  assert.equal(list.find((t) => t.id === c.id)!.priority, null)
  await worker.request('todos.bulk', { ids: [a.id, b.id], priority: null, due: null, project: null })
  for (const t of (await all()).filter((x) => x.id !== c.id)) assert.deepEqual([t.priority, t.due, t.project], [null, undefined, null])
})

const byId = async (id: string): Promise<Todo> => (await all()).find((t) => t.id === id)!
/** `seen` as the panel sends it: the updatedAt each to-do had when the person acted. */
const seenOf = (...todos: Todo[]): Record<string, number[]> => Object.fromEntries(todos.map((t) => [t.id, [t.updatedAt]]))
/** A change in the same millisecond as the last would look like none. */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

test('todos.bulk: a to-do changed since `seen` is left as it is and named; the rest change', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = await add('a')
  const b = await add('b')
  const seen = seenOf(a, b)
  await tick()
  await worker.request('todos.update', { id: a.id, priority: 'low' })
  const outside = await byId(a.id)
  const at = Date.now()
  const result = await worker.request('todos.bulk', { ids: [a.id, b.id], priority: 'high', seen, at })
  assert.deepEqual(result, { changed: 1, missing: [], skipped: [a.id] })
  assert.deepEqual(await byId(a.id), outside)
  const changed = await byId(b.id)
  assert.deepEqual([changed.priority, changed.updatedAt], ['high', at])
})

test('todos.bulk: moving out of review never answers a Needs you line asked since the person acted', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = await add('a', { status: 'review' })
  const seen = seenOf(a)
  await tick()
  await worker.request('todos.update', { id: a.id, notes: 'Needs you: which key?' })
  await worker.request('todos.bulk', { ids: [a.id], status: 'done', seen, at: Date.now() })
  const after = await byId(a.id)
  assert.deepEqual([after.status, after.notes], ['review', 'Needs you: which key?'])
})

test('todos.bulk: delete keeps a to-do changed since `seen`, with its sub-issues', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const parent = await add('parent')
  const child = await add('child', { parent: parent.id })
  const other = await add('other')
  const seen = seenOf(parent, other)
  await tick()
  await worker.request('todos.update', { id: parent.id, title: 'renamed' })
  const result = await worker.request('todos.bulk', { ids: [parent.id, other.id], delete: true, seen, at: Date.now() })
  assert.deepEqual(result, { changed: 1, missing: [], skipped: [parent.id] })
  assert.deepEqual((await all()).map((t) => t.title).sort(), ['child', 'renamed'])
  assert.equal((await byId(child.id)).parentId, parent.id)
})

test('todos.bulk: done on a repeating to-do is stamped `at`, so the panel’s next action on it is not skipped', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const rent = await add('rent', { repeat: 'weekly', due: '2027-01-05' })
  const after = await add('after')
  await worker.request('todos.update', { id: after.id, wait: { by: rent.id } })
  const waiting = await byId(after.id)
  await tick()
  const at = Date.now()
  await worker.request('todos.bulk', { ids: [rent.id], status: 'done', seen: seenOf(rent), at })
  const done = await byId(rent.id)
  assert.deepEqual([done.status, done.repeat, done.updatedAt], ['done', undefined, at])
  assert.equal((await all()).length, 3, 'the next one was added')
  // A released wait is not a change: the to-do that waited is not skipped.
  const second = await worker.request('todos.bulk', { ids: [rent.id, after.id], priority: 'high', seen: { [rent.id]: [rent.updatedAt, at], ...seenOf(waiting) }, at: at + 1 })
  assert.deepEqual(second, { changed: 2, missing: [] })
})

test('todos.bulk: a .md file edited since `seen` leaves its to-do; our own writes of the files are no change', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  await mkdir(`${dir}/web`, { recursive: true })
  const listing = {
    workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: `${dir}/web`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing } }) })
  await worker.request('projects.add', { name: 'Web' })
  await worker.request('projects.connect', { name: 'Web' })
  const edited = await add('edited +Web')
  const ours = await add('ours +Web')
  await worker.request('todos.refresh', { project: 'Web' })
  const at = Date.now()
  await worker.request('todos.bulk', { ids: [ours.id], priority: 'low', seen: seenOf(ours), at })
  await worker.request('todos.refresh', { project: 'Web' })
  const seen = { ...seenOf(await byId(edited.id)), [ours.id]: [at] }
  const folder = `${dir}/web/.dandori/todos`
  const files = await Promise.all((await readdir(folder)).filter((f) => f.endsWith('.md')).map(async (f) => ({ path: `${folder}/${f}`, text: await readFile(`${folder}/${f}`, 'utf8') })))
  const file = files.find((f) => f.text.includes(edited.id))!
  await tick()
  await writeFile(file.path, file.text.replace(/^title: .*$/m, 'title: edited by hand'))
  await worker.request('todos.refresh', { project: 'Web' })
  assert.notEqual((await byId(edited.id)).updatedAt, seen[edited.id][0], 'the file was read')
  const result = await worker.request('todos.bulk', { ids: [edited.id, ours.id], status: 'done', seen, at: Date.now() })
  assert.deepEqual(result, { changed: 1, missing: [], skipped: [edited.id] })
  assert.deepEqual([(await byId(edited.id)).status, (await byId(ours.id)).status], ['ready', 'done'])
})

test('todos.bulk: a .md file that auto-reload read by itself since `seen` is left, with no Refresh', async () => {
  const every = workerModule.folderPoll.ms
  workerModule.folderPoll.ms = 50
  try {
    dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
    await mkdir(`${dir}/web`, { recursive: true })
    const listing = {
      workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: `${dir}/web`, branch: 'main', hostId: 'local' }],
      truncated: false
    }
    worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing } }) })
    await worker.request('projects.add', { name: 'Web' })
    await worker.request('projects.connect', { name: 'Web' })
    const edited = await add('edited +Web')
    await worker.request('todos.refresh', { project: 'Web' })
    const seen = seenOf(await byId(edited.id))
    const file = `${dir}/web/.dandori/todos/${edited.ref}.md`
    await writeFile(file, (await readFile(file, 'utf8')).replace(/^title: .*$/m, 'title: edited by hand'))
    for (let i = 0; i < 100 && (await byId(edited.id)).title !== 'edited by hand'; i++) await new Promise((r) => setTimeout(r, 50))
    assert.equal((await byId(edited.id)).title, 'edited by hand', 'auto-reload read the file')
    const result = await worker.request('todos.bulk', { ids: [edited.id], delete: true, seen, at: Date.now() })
    assert.deepEqual(result, { changed: 0, missing: [], skipped: [edited.id] })
    assert.match(await readFile(file, 'utf8'), /edited by hand/)
  } finally {
    workerModule.folderPoll.ms = every
  }
})

test('todos.bulk: a refused request changes nothing', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = await add('a')
  const before = await all()
  for (const input of [
    {},
    { ids: [], delete: true },
    { ids: a.id, delete: true },
    { ids: [a.id, 7], delete: true },
    { ids: [a.id] },
    { ids: [a.id], status: 'later' },
    { ids: [a.id], priority: 'high', due: 'someday' },
    { ids: [a.id], title: 'x' },
    { ids: [a.id], status: 'done', delete: true },
    { ids: [a.id], delete: 'yes' },
    { ids: [a.id], delete: true, seen: [1] },
    { ids: [a.id], delete: true, seen: { [a.id]: 1 } },
    { ids: [a.id], priority: 'high', at: 'now' },
    { ids: [a.id], priority: 'high', at: -1 }
  ]) await assert.rejects(worker.request('todos.bulk', JSON.parse(JSON.stringify(input))), refused)
  assert.deepEqual(await all(), before)
})

test('todos.bulk: done creates each repeating to-do’s next one once and releases waits, as a single tick does', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const rent = await add('rent', { repeat: 'weekly', due: '2027-01-05' })
  const plants = await add('plants', { repeat: 'daily' })
  const after = await add('after')
  await worker.request('todos.update', { id: after.id, wait: { by: rent.id } })
  await worker.request('todos.bulk', { ids: [rent.id, plants.id], status: 'done' })
  let list = await all()
  assert.equal(list.length, 5)
  assert.equal(list.find((t) => t.id === after.id)!.wait, undefined)
  assert.equal(list.filter((t) => t.status === 'done').length, 2)
  await worker.request('todos.bulk', { ids: [rent.id, plants.id], status: 'done' })
  list = await all()
  assert.equal(list.length, 5)
})

test('todos.bulk: delete frees sub-issues and waits and removes the files, as a single delete does', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  await mkdir(`${dir}/web`, { recursive: true })
  const listing = {
    workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: `${dir}/web`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing } }) })
  await worker.request('projects.add', { name: 'Web' })
  await worker.request('projects.connect', { name: 'Web' })
  const parent = await add('parent +Web')
  const child = await add('child +Web', { parent: parent.id })
  const waiter = await add('waiter +Web')
  await worker.request('todos.update', { id: waiter.id, wait: { by: parent.id } })
  await worker.request('todos.refresh', { project: 'Web' })
  const folder = `${dir}/web/.dandori/todos`
  assert.equal((await readdir(folder)).filter((f) => f.endsWith('.md')).length, 3)
  await worker.request('todos.bulk', { ids: [parent.id], delete: true })
  // Files are written a moment after the save.
  const count = async (): Promise<number> => (await readdir(folder)).filter((f) => f.endsWith('.md')).length
  for (let i = 0; i < 100 && (await count()) === 3; i++) await new Promise((r) => setTimeout(r, 50))
  assert.equal(await count(), 2)
  await worker.request('todos.refresh', { project: 'Web' })
  const list = await all()
  assert.deepEqual(list.map((t) => t.id).sort(), [child.id, waiter.id].sort())
  assert.equal(list.find((t) => t.id === child.id)!.parentId, null)
  assert.equal(list.find((t) => t.id === waiter.id)!.wait, undefined)
  assert.equal((await readdir(folder)).filter((f) => f.endsWith('.md')).length, 2)
})

test('a delete right after the panel’s own edit deletes; one after someone else’s change keeps the to-do', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const mine = await add('mine')
  const theirs = await add('theirs')
  let sent: Promise<unknown> | undefined
  const pending = pendingDelete((id, stamps) => (sent = worker!.request('todos.bulk', { ids: [id], delete: true, ...stamps })), () => {}, { set: () => 0, clear: () => {} })
  const read = await all()
  pending.hide(read)
  const tick = (): Promise<unknown> => new Promise((r) => setTimeout(r, 5))
  await tick()
  pending.wrote(await worker.request('todos.update', { id: mine.id, priority: 'high' }))
  await tick()
  pending.wrote(await worker.request('todos.move', { id: mine.id, status: 'doing' }))
  pending.hold(read, mine.id)
  pending.commit()
  await sent
  assert.deepEqual((await all()).map((t) => t.id), [theirs.id])

  // Someone else's change, then the panel's own edit on top of it, neither read back.
  await tick()
  await worker.request('todos.update', { id: theirs.id, notes: 'from an agent' })
  await tick()
  pending.wrote(await worker.request('todos.update', { id: theirs.id, priority: 'high' }))
  pending.hold(read, theirs.id)
  pending.commit()
  assert.deepEqual(((await sent) as { skipped?: unknown[] }).skipped, [theirs.id])
  assert.deepEqual((await all()).map((t) => t.id), [theirs.id])
})

test('bulk rule: the one pass gives what updateTodo gives one at a time, on a mixed list', () => {
  const before = [
    todo('a', { order: 3, project: 'web', status: 'review', notes: 'Needs you: a key' }),
    todo('b', { order: -2, status: 'doing' }),
    todo('c', { order: 1, project: 'WEB', repeat: '1w', due: '2027-01-05' }),
    todo('d', { order: 2, parentId: 'a', priority: 'high' }),
    todo('e', { order: 5, status: 'done', doneAt: 7, doneBy: 'me' }),
    todo('f', { order: 4, project: 'Web', parentId: 'a' }),
    todo('g', { status: 'backlog', order: 0, project: 'Other' })
  ]
  const changes: BulkPatch[] = [
    { status: 'doing' },
    { status: 'done' },
    { status: 'review', priority: 'low' },
    { project: 'wEb' },
    { project: 'New', status: 'ready' },
    { project: null, due: null },
    { due: '2027-02-02', priority: null }
  ]
  const picks = [['a'], ['c', 'a', 'e'], ['g', 'f', 'd', 'c', 'b', 'a'], ['a', 'a', 'gone', 'b'], ['e', 'g'], ['f', 'c']]
  for (const patch of changes) {
    for (const ids of picks) {
      let old = before
      for (const id of [...new Set(ids)].reverse()) old = updateTodo(old, id, patch, 100, { answer: true })?.todos ?? old
      assert.deepEqual(bulkTodos(before, ids, { patch }, 100).todos, old, JSON.stringify({ patch, ids }))
    }
  }
})

test('bulk rule: a large change reads the list a fixed number of times, not once per to-do named', () => {
  let reads = 0
  const many = Array.from({ length: 300 }, (_, i) => {
    const plain = todo(`t${i}`, { order: i })
    return Object.defineProperty(plain, 'id', { enumerable: true, get: () => (reads++, `t${i}`) })
  })
  bulkTodos(many, Array.from({ length: 300 }, (_, i) => `t${i}`), { patch: { status: 'done', project: 'Web' } }, 100)
  assert.ok(reads < 300 * 10, `read ${reads} times`)
})
