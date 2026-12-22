import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import type { Note } from './notes'
import * as workerModule from './worker'

// Every test points the home folder at a temp folder: never the real ~/.dandori.
let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

type Exported = { path: string; counts: { todos: number; notes: number; projects: number } }
type Restored = { added: { todos: number; notes: number; projects: number }; already: { todos: number; notes: number }; notes: string[] }

async function start(): Promise<TestWorker> {
  dir ??= await mkdtemp(`${tmpdir()}/dandori-backup-`)
  workerModule.reportInbox.home = dir
  await worker?.deactivate()
  worker = await mountWorker(workerModule, { host: mockHost() })
  return worker
}

const list = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]

test('export writes one file and restoring it into an empty install brings everything back, addresses too', async () => {
  const w = await start()
  // A real list: about 180 to-dos, which is past one request but fine in a file.
  for (let i = 0; i < 180; i++) await w.request('todos.add', { text: `To-do ${i} +web #auth` })
  await w.request('notes.add', { body: '# Plan\ntext' })
  const before = await list()
  const out = (await w.request('data.export')) as Exported
  assert.deepEqual([out.counts.todos, out.counts.notes, out.counts.projects], [180, 1, 1])
  assert.ok(out.path.replace(/\\/g, '/').startsWith(`${dir!.replace(/\\/g, '/')}/.dandori/exports/`), out.path)
  assert.ok((await stat(out.path)).size > 0)
  assert.equal(((await w.request('data.exports')) as { latest: string }).latest, out.path)
  // A second export never overwrites the first.
  assert.notEqual(((await w.request('data.export')) as Exported).path, out.path)

  const fresh = await start()
  const report = (await fresh.request('data.restore', { path: out.path })) as Restored
  assert.deepEqual([report.added.todos, report.added.notes, report.added.projects], [180, 1, 1])
  const after = await list()
  assert.deepEqual(after.map((t) => `${t.ref} ${t.title}`).sort(), before.map((t) => `${t.ref} ${t.title}`).sort())
  assert.equal(((await fresh.request('notes.list')) as Note[]).length, 1)
  // The next to-do takes a new number.
  const next = (await fresh.request('todos.add', { text: 'New +web' })) as Todo
  assert.ok(!before.some((t) => t.ref === next.ref), next.ref)

  const again = (await fresh.request('data.restore', { path: out.path })) as Restored
  assert.deepEqual([again.added.todos, again.already.todos, again.already.notes], [0, 180, 1])
  assert.equal((await list()).length, 181)
})

test('a restored to-do never takes the address of a stored one', async () => {
  const w = await start()
  await w.request('todos.add', { text: 'Old one' })
  const out = (await w.request('data.export')) as Exported
  const fresh = await start()
  const mine = (await fresh.request('todos.add', { text: 'Mine' })) as Todo
  assert.equal(mine.ref, 'K-1')
  const report = (await fresh.request('data.restore', { path: out.path })) as Restored
  const all = await list()
  assert.equal(all.find((t) => t.title === 'Mine')!.ref, 'K-1')
  assert.equal(all.find((t) => t.title === 'Old one')!.ref, 'K-2')
  assert.match(report.notes.join(), /1 to-do got a new address/)
})

test('a bad file is refused and nothing changes', async () => {
  const w = await start()
  await w.request('todos.add', { text: 'Mine' })
  const out = (await w.request('data.export')) as Exported
  const good = JSON.parse(await readFile(out.path, 'utf8'))
  const bad = `${dir}/bad.json`
  await writeFile(bad, JSON.stringify({ ...good, todos: [{ ...good.todos[0], id: 'x' }], notes: [{ id: 'n' }] }))
  for (const path of [bad, `${dir}/missing.json`, dir!, 'relative.json', '']) {
    await assert.rejects(() => w.request('data.restore', { path }))
  }
  assert.equal((await list()).length, 1)
})
