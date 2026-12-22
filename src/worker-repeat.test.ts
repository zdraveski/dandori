// A recurring to-do makes its next occurrence once, however it was ticked (panel, request, agent report or file).
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { nextDue } from './repeat'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir = ''
afterEach(async () => {
  worker?.deactivate()
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = ''
})

const all = async (): Promise<Todo[]> => (await worker!.request('todos.list', { filter: 'all' })) as Todo[]

test('ticking by request or by move creates the next one once, with an address of its own', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await worker.request('projects.add', { name: 'Web' })
  const added = (await worker.request('todos.add', { text: 'Pay rent +Web due:2027-01-05', repeat: 'weekly' })) as Todo
  assert.equal(added.repeat, 'weekly')
  const done = (await worker.request('todos.update', { id: added.ref, status: 'done' })) as Todo
  assert.equal('repeat' in done, false)
  let list = await all()
  assert.equal(list.length, 2)
  const next = list.find((t) => t.id !== added.id)!
  assert.deepEqual([next.title, next.status, next.due, next.repeat, next.ref], ['Pay rent', 'ready', '2027-01-12', 'weekly', 'WEB-2'])
  await worker.request('todos.update', { id: added.ref, status: 'ready' })
  await worker.request('todos.update', { id: added.ref, status: 'done' })
  assert.equal((await all()).length, 2)
  await worker.request('todos.move', { id: next.id, status: 'done' })
  list = await all()
  assert.equal(list.length, 3)
  assert.equal(list.filter((t) => t.repeat).length, 1)
  await assert.rejects(worker.request('todos.add', { text: 'x', repeat: 'often' }), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params')
})

test('a file ticked and read back creates the next one once, and both files are written', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const folder = `${dir}/web/.dandori/todos`
  await mkdir(folder, { recursive: true })
  await writeFile(`${folder}/rent.md`, '---\ntitle: Pay rent\nstatus: ready\ndue: 2027-01-05\nrepeat: monthly\n---\n')
  const listing = {
    workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: `${dir}/web`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing } }) })
  await worker.request('projects.add', { name: 'Web' })
  await worker.request('projects.connect', { name: 'Web' })
  const [first] = await all()
  assert.deepEqual([first.due, first.repeat], ['2027-01-05', 'monthly'])
  await worker.request('todos.refresh', { project: 'Web' })
  const text = await readFile(`${folder}/rent.md`, 'utf8')
  const ticked = text.replace('status: ready', 'status: done').replace(/\nupdated: .*\n/, '\nupdated: 2099-01-01T00:00:00.000Z\n')
  await writeFile(`${folder}/rent.md`, ticked)
  await worker.request('todos.refresh', { project: 'Web' })
  await worker.request('todos.refresh', { project: 'Web' })
  let list = await all()
  assert.equal(list.length, 2)
  const next = list.find((t) => t.id !== first.id)!
  assert.equal(next.due, nextDue('2027-01-05', 'monthly', Date.now()))
  const files = await readdir(folder)
  assert.equal(files.length, 2, files.join())
  assert.ok(!(await readFile(`${folder}/rent.md`, 'utf8')).includes('repeat:'))
  assert.ok((await readFile(`${folder}/${next.ref}.md`, 'utf8')).includes('\nrepeat: monthly\n'))

  // The ticked file put back as it was, open again and repeating, then ticked once more: no twin.
  await writeFile(`${folder}/rent.md`, text.replace(/\nupdated: .*\n/, '\nupdated: 2099-01-02T00:00:00.000Z\n'))
  await worker.request('todos.refresh', { project: 'Web' })
  await writeFile(`${folder}/rent.md`, ticked.replace(/\nupdated: .*\n/, '\nupdated: 2099-01-03T00:00:00.000Z\n'))
  await worker.request('todos.refresh', { project: 'Web' })
  list = await all()
  assert.equal(list.length, 2)
})
