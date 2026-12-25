import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import { listPath } from './listfile'
import { inboxOf } from './reports'
import type { Todo } from './model'
import type { ProjectInfo } from './projects'
import { parseTodoFile, type FileTodo, type RefreshSummary, type Synced } from './todofile'
import * as workerModule from './worker'

type Connected = { project: ProjectInfo; read: RefreshSummary; written: number }

const LIST = `---
dandori: list
---

## Doing
- [ ] GEN-2 Ship dark mode !high #ui acme/web#42 due:2026-12-20
  Follow the theme in every view.
  - [x] GEN-5 Theme tokens #ui
  - [ ] GEN-7 Details drawer !med @review

## Ready
- [ ] GEN-9 Rotate the token !high #security
- [ ] Water the plants
`
const ADDRESSED = LIST.replace('- [ ] Water the plants', '- [ ] GEN-10 Water the plants')

/** The file's text once `done` holds for it, or as it is after 5 s; waits past debounce first to avoid colliding with Windows renames. */
async function settledText(path: string, done: (text: string) => boolean): Promise<string> {
  await pastDebounce()
  const deadline = Date.now() + 5000
  for (;;) {
    const text = await readFile(path, 'utf8').catch(() => '')
    if (done(text) || Date.now() > deadline) return text
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/** Past the write debounce, for asserting that nothing was written. */
const pastDebounce = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 100))

const defaultDebounce = workerModule.filesDebounce.ms
const defaultPoll = workerModule.folderPoll.ms

let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.filesDebounce.ms = defaultDebounce
  workerModule.folderPoll.ms = defaultPoll
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'
const todos = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]
const byRef = async (ref: string): Promise<Todo> => (await todos()).find((t) => t.ref === ref)!

/** A repo `gen` whose `agent/todos` holds `files`, and a worker with the project `gen` connected to it. */
async function connected(files: Record<string, string>, host: MockHostOptions = {}): Promise<{ folder: string; read: RefreshSummary; project: ProjectInfo }> {
  workerModule.filesDebounce.ms = 20
  workerModule.folderPoll.ms = 600_000
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const folder = `${dir}/gen/agent/todos`
  await mkdir(folder, { recursive: true })
  for (const [name, text] of Object.entries(files)) await writeFile(`${folder}/${name}`, text)
  const listing = {
    workspaces: [{ id: 'w0', kind: 'worktree', name: 'main', project: 'gen', projectId: 'p0', path: `${dir}/gen`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ ...host, results: { 'workspace.list': listing, ...host.results } }) })
  await worker.request('projects.add', { name: 'gen' })
  const { read, project } = (await worker.request('projects.connect', { name: 'gen', folder: 'agent/todos' })) as Connected
  return { folder, read, project }
}

test('a list file connects as to-dos with their fields and sub-issues; items without an address get one and nothing else changes', async () => {
  const { folder, read } = await connected({ 'todo-list.md': LIST })
  const file = `${folder}/todo-list.md`
  assert.deepEqual(read, { added: 5, updated: 0, removed: 0, errors: [] })
  const list = await todos()
  const ship = list.find((t) => t.ref === 'GEN-2')!
  assert.deepEqual(
    [ship.title, ship.status, ship.priority, ship.tags, ship.links.length, ship.description],
    ['Ship dark mode', 'doing', 'high', ['ui'], 1, 'Follow the theme in every view.']
  )
  const tokens = list.find((t) => t.ref === 'GEN-5')!
  const drawer = list.find((t) => t.ref === 'GEN-7')!
  assert.deepEqual([tokens.status, tokens.parentId], ['done', ship.id])
  assert.deepEqual([drawer.status, drawer.priority, drawer.parentId], ['review', 'med', ship.id])
  assert.deepEqual([(await byRef('GEN-9')).status, (await byRef('GEN-10')).title], ['ready', 'Water the plants'])

  assert.equal(await readFile(file, 'utf8'), ADDRESSED)
  const records = worker!.host.data().storage.files as Synced
  assert.equal(records[listPath(file, 'GEN-2')].extra, 'due: 2026-12-20')
  assert.ok(records[listPath(file, 'GEN-10')], 'the record follows the address')
  assert.equal(listPath(file, 'new-1') in records, false)
  const drawerAt = (await worker!.request('todos.get', { ref: 'GEN-7' })) as { file?: string; list?: boolean }
  assert.deepEqual([drawerAt.file, drawerAt.list], [file, true])

  assert.deepEqual(await worker!.request('todos.refresh'), { added: 0, updated: 0, removed: 0, errors: [] })
  await pastDebounce()
  assert.equal(await readFile(file, 'utf8'), ADDRESSED, 'reading never rewrites a list')
  assert.deepEqual(await readdir(folder), ['todo-list.md'])
  assert.deepEqual(worker!.refusals, [])
})

test('a list line keeps the words for fields a list cannot hold yet, through an edit and a reread', async () => {
  const list = LIST.replace('- [ ] GEN-9 ', '- [ ] GEN-9 repeat:weekly done_by:sam ')
  assert.notEqual(list, LIST)
  const { folder } = await connected({ 'todo-list.md': list })
  const file = `${folder}/todo-list.md`
  await worker!.request('todos.update', { id: (await byRef('GEN-2')).id, priority: 'low' })
  await worker!.request('todos.update', { id: (await byRef('GEN-9')).id, priority: 'low' })
  const text = await settledText(file, (t) => (t.match(/!low/g) ?? []).length === 2)
  assert.match(text, /GEN-2 .*due:2026-12-20/)
  assert.match(text, /GEN-9 .*repeat:weekly/)
  assert.match(text, /GEN-9 .*done_by:sam/)
  await worker!.request('todos.refresh')
  await pastDebounce()
  assert.equal(await readFile(file, 'utf8'), text)
  assert.equal((await byRef('GEN-2')).due, '2026-12-20', 'a new item’s due: set the to-do’s date')
})

test('Dandori edits change only their item: an outside edit to another item survives; status moves the line, delete removes it, new to-dos join the list', async () => {
  const { folder } = await connected({ 'todo-list.md': LIST })
  const file = `${folder}/todo-list.md`
  const outside = ADDRESSED.replace('Follow the theme in every view.', 'Use the system theme.')
  await writeFile(file, outside)
  const token = await byRef('GEN-9')
  await worker!.request('todos.update', { id: token.id, priority: 'low' })
  const edited = await settledText(file, (t) => t.includes('GEN-9 Rotate the token !low'))
  assert.equal(edited, outside.replace('- [ ] GEN-9 Rotate the token !high #security', '- [ ] GEN-9 Rotate the token !low #security'))
  assert.deepEqual(await worker!.request('todos.refresh'), { added: 0, updated: 1, removed: 0, errors: [] })
  assert.equal((await byRef('GEN-2')).description, 'Use the system theme.')
  assert.equal((await byRef('GEN-9')).priority, 'low')

  await worker!.request('todos.move', { id: token.id, status: 'done' })
  const moved = await settledText(file, (t) => t.includes('- [x] GEN-9'))
  assert.match(moved, /## Done\n+- \[x\] GEN-9 Rotate the token !low #security done:\d{4}-\d{2}-\d{2}\n/)
  assert.ok(moved.indexOf('## Ready') < moved.indexOf('## Done') && moved.indexOf('## Done') < moved.indexOf('GEN-9'), 'the line left Ready for the new Done section')

  await worker!.request('todos.remove', { id: (await byRef('GEN-10')).id })
  const removed = await settledText(file, (t) => !t.includes('Water the plants'))
  assert.equal(removed.includes('Water the plants'), false)
  assert.equal(removed, moved.replace('- [ ] GEN-10 Water the plants\n', ''))

  const venue = (await worker!.request('todos.add', { text: 'Book the venue +gen' })) as Todo
  assert.equal(venue.ref, 'GEN-11')
  const added = await settledText(file, (t) => t.includes('GEN-11'))
  const at = added.indexOf('- [ ] GEN-11 Book the venue')
  assert.ok(at > added.indexOf('## Ready') && at < added.indexOf('## Done'), 'a ready to-do lands in Ready')
  assert.deepEqual(await readdir(folder), ['todo-list.md'])
  assert.deepEqual(await worker!.request('todos.refresh'), { added: 0, updated: 0, removed: 0, errors: [] })
  assert.deepEqual(worker!.refusals, [])
})

test('Move to its own file takes the item out of its list into <REF>.md with the same fields', async () => {
  const { folder } = await connected({ 'todo-list.md': LIST })
  const file = `${folder}/todo-list.md`
  const ship = await byRef('GEN-2')
  assert.deepEqual(await worker!.request('todos.moveToFile', { id: ship.id }), { file: `${folder}/GEN-2.md` })
  const own = parseTodoFile(await readFile(`${folder}/GEN-2.md`, 'utf8')) as FileTodo
  assert.deepEqual(
    [own.id, own.ref, own.title, own.status, own.priority, own.tags, own.links.length, own.description, own.due, own.extra],
    [ship.id, 'GEN-2', 'Ship dark mode', 'doing', 'high', ['ui'], 1, 'Follow the theme in every view.', '2026-12-20', undefined]
  )
  assert.equal((await readFile(file, 'utf8')).includes('Ship dark mode'), false)
  const got = (await worker!.request('todos.get', { id: ship.id })) as { file: string; list?: boolean }
  assert.deepEqual([got.file, got.list], [`${folder}/GEN-2.md`, undefined])
  await assert.rejects(worker!.request('todos.moveToFile', { id: ship.id }), invalid)

  // An item changed outside since it was read is not moved over that change.
  await writeFile(file, (await readFile(file, 'utf8')).replace('Rotate the token', 'Rotate both tokens'))
  await assert.rejects(worker!.request('todos.moveToFile', { id: (await byRef('GEN-9')).id }), invalid)
  const again = (await worker!.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([again.added, again.removed, again.errors], [0, 0, []])
  assert.equal((await todos()).length, 5)
  assert.deepEqual(worker!.refusals, [])
})

test('Use as list opts a file reported as holding tasks in, and reads its items', async () => {
  const tasks = '# Tasks\n\n## Doing\n- [ ] Migrate the database #infra\n\n## Later\n- [ ] Dark mode\n'
  const { folder, project } = await connected({ 'TODO.md': tasks })
  assert.deepEqual(project.sync?.problems, [
    { file: 'TODO.md', error: 'holds 2 tasks; add "dandori: list" to its front matter to read it as a list, or split it into files', level: 'error', tasks: 2 }
  ])
  await assert.rejects(worker!.request('projects.makeList', { name: 'gen', file: 'other.md' }), invalid)
  const made = (await worker!.request('projects.makeList', { name: 'gen', file: 'TODO.md' })) as Connected
  assert.deepEqual([made.read.added, made.read.errors, made.project.sync?.problems], [2, [], []])
  assert.equal(
    await readFile(`${folder}/TODO.md`, 'utf8'),
    '---\ndandori: list\n---\n\n# Tasks\n\n## Doing\n- [ ] GEN-1 Migrate the database #infra\n\n## Later\n- [ ] GEN-2 Dark mode\n'
  )
  assert.deepEqual(
    (await todos()).map((t) => [t.ref, t.title, t.status, t.tags]).sort(),
    [['GEN-1', 'Migrate the database', 'doing', ['infra']], ['GEN-2', 'Dark mode', 'backlog', []]]
  )
  await assert.rejects(worker!.request('projects.makeList', { name: 'gen', file: 'TODO.md' }), invalid)
})

test('with two list files, new to-dos go to todo-list.md', async () => {
  const other = '---\ndandori: list\n---\n\n- [ ] GEN-1 First\n'
  const { folder } = await connected({ 'a-list.md': other, 'todo-list.md': '---\ndandori: list\n---\n\n## Ready\n- [ ] GEN-2 Second\n' })
  const third = (await worker!.request('todos.add', { text: 'Third +gen' })) as Todo
  assert.equal(third.ref, 'GEN-3')
  const text = await settledText(`${folder}/todo-list.md`, (t) => t.includes('GEN-3'))
  assert.match(text, /\n- \[ \] GEN-2 Second\n- \[ \] GEN-3 Third\n/)
  assert.equal(await readFile(`${folder}/a-list.md`, 'utf8'), other)
  assert.deepEqual((await readdir(folder)).sort(), ['a-list.md', 'todo-list.md'])
  assert.deepEqual(worker!.refusals, [])
})

test('fleshing a to-do of a list file adds checklist lines that stay its checklist, not sub-issues', async () => {
  const home = await mkdtemp(`${tmpdir()}/dandori-flesh-`)
  workerModule.reportInbox.home = home
  workerModule.reportInbox.ms = 20
  try {
    const { folder } = await connected({ 'todo-list.md': LIST }, { settings: { 'reports.enabled': true }, results: { 'agent.launch': { terminalId: 't' } } })
    const file = `${folder}/todo-list.md`
    const todo = await byRef('GEN-9')
    const count = (await todos()).length
    await worker!.request('todos.flesh', { id: todo.id, workspaceId: 'w0', agent: 'claude' })
    const id = worker!.host.data().storage['reports.instance'] as string
    await writeFile(inboxOf(home, id, 'flesh'), 'desc GEN-9 [  ] Notes:\nitem GEN-9 Make a new token\n')
    const text = await settledText(file, (t) => t.includes('Make a new token'))
    assert.match(text, /\n  Notes\n\n     - \[ \] Make a new token\n/)
    await worker!.request('todos.refresh')
    assert.equal((await todos()).length, count)
    assert.equal((await byRef('GEN-9')).description, 'Notes\n\n- [ ] Make a new token')
    assert.equal((await byRef('GEN-9')).notes, '')
    // What is typed after the agent's lines is still the to-do's when the file is read again.
    const typed = 'Notes\n\n- [ ] Make a new token\n\nTyped after.'
    await worker!.request('todos.update', { id: todo.id, description: typed })
    await settledText(file, (t) => t.includes('Typed after.'))
    await worker!.request('todos.refresh')
    assert.equal((await byRef('GEN-9')).description, typed)
    assert.equal((await todos()).length, count)
  } finally {
    await worker?.deactivate()
    worker = undefined
    workerModule.reportInbox.home = null
    workerModule.reportInbox.ms = 5000
    await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('a title edit with field words stays a title in a list file, from the panel and the agent CLI', async () => {
  const { folder } = await connected({ 'todo-list.md': ADDRESSED })
  const plant = await byRef('GEN-10')
  for (const [panel, title] of [[undefined, 'Water the #ferns !high'], ['orca-cli', 'Water the @review plants']] as const) {
    await worker!.request('todos.update', { id: plant.id, title }, panel ? { panel } : undefined)
    const line = `GEN-10 ${title.replace(/(?<=\s)(?=[#!@])/g, '\\')}`
    assert.ok((await settledText(`${folder}/todo-list.md`, (t) => t.includes(line))).includes(line), line)
    await worker!.request('todos.refresh')
    const after = await byRef('GEN-10')
    assert.deepEqual([after.title, after.tags, after.priority, after.status], [title, [], null, 'ready'])
  }
})

test('done: is your day on the clock, not the UTC day', async () => {
  const { folder } = await connected({ 'todo-list.md': LIST })
  const real = Date.now
  // Just after and just before local midnight: one of the two is on another UTC day anywhere but at UTC.
  for (const [ref, at] of [['GEN-9', new Date(2026, 4, 5, 0, 30)], ['GEN-10', new Date(2026, 4, 5, 23, 30)]] as const) {
    const { id } = await byRef(ref)
    Date.now = () => at.getTime()
    try {
      await worker!.request('todos.update', { id, status: 'done' })
    } finally {
      Date.now = real
    }
  }
  const text = await settledText(`${folder}/todo-list.md`, (t) => (t.match(/GEN-(9|10) .*done:/g)?.length ?? 0) === 2)
  assert.match(text, /GEN-9 .*done:2026-05-05/)
  assert.match(text, /GEN-10 .*done:2026-05-05/)
})

test('a done line keeps its day when Dandori writes it, in any time zone', async () => {
  const zone = process.env.TZ
  const real = Date.now
  // Fixed mid-day UTC timestamp whose calendar day differs in Pacific/Kiritimati (UTC+14 -> next day 03:00, far from midnight).
  const fixed = Date.UTC(2026, 5, 15, 13, 0, 0)
  process.env.TZ = 'Pacific/Kiritimati'
  try {
    const { folder } = await connected({ 'todo-list.md': '---\ndandori: list\n---\n- [ ] GEN-1 Pay the rent\n' })
    const id = (await byRef('GEN-1')).id
    Date.now = () => fixed
    try {
      await worker!.request('todos.update', { id, status: 'done' })
    } finally {
      Date.now = real
    }
    const now = new Date(fixed)
    const two = (n: number): string => String(n).padStart(2, '0')
    const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
    const text = await settledText(`${folder}/todo-list.md`, (t) => t.includes('done:'))
    assert.ok(text.includes(`done:${today}`), text)
  } finally {
    Date.now = real
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  }
})

test('a line moved to another section or parent in the file and edited in Dandori at once keeps the place the file gave it', async () => {
  const { folder } = await connected({ 'todo-list.md': LIST })
  const file = `${folder}/todo-list.md`
  const line = '- [ ] GEN-9 Rotate the token !high #security\n'
  const drawer = '  - [ ] GEN-7 Details drawer !med @review\n'
  await writeFile(file, ADDRESSED.replace(line, '').replace(drawer, '').replace('\n## Ready\n', `${line}${drawer}\n## Ready\n`))
  await worker!.request('todos.update', { id: (await byRef('GEN-9')).id, priority: 'low' })
  await worker!.request('todos.update', { id: (await byRef('GEN-7')).id, priority: 'low' })
  const text = await settledText(file, (t) => (t.match(/!low/g) ?? []).length === 2)
  assert.equal(text, ADDRESSED.replace(line, '').replace(drawer, '').replace('\n## Ready\n', `${line}${drawer}\n## Ready\n`.replace('!high', '!low').replace('!med', '!low')))
  const parent = await byRef('GEN-9')
  assert.deepEqual([parent.status, parent.priority], ['doing', 'low'])
  assert.deepEqual([(await byRef('GEN-7')).parentId, (await byRef('GEN-7')).priority], [parent.id, 'low'])
  assert.deepEqual(await worker!.request('todos.refresh'), { added: 0, updated: 0, removed: 0, errors: [] })
})

test('records stored before a line’s hash held its place still match: an edit is written and a delete removes the line', async () => {
  const { folder } = await connected({ 'todo-list.md': LIST })
  const file = `${folder}/todo-list.md`
  const storage = structuredClone(worker!.host.data().storage) as NonNullable<MockHostOptions['storage']>
  await worker!.deactivate()
  const records = storage.files as unknown as Synced
  for (const [path, rec] of Object.entries(records)) records[path] = { ...rec, lines: rec.lines!.split('-')[0] }
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage,
      results: {
        'workspace.list': {
          workspaces: [{ id: 'w0', kind: 'worktree', name: 'main', project: 'gen', projectId: 'p0', path: `${dir}/gen`, branch: 'main', hostId: 'local' }],
          truncated: false
        }
      }
    })
  })
  await worker.request('todos.update', { id: (await byRef('GEN-9')).id, priority: 'low' })
  await worker.request('todos.remove', { id: (await byRef('GEN-10')).id })
  const want = ADDRESSED.replace('token !high', 'token !low').replace('- [ ] GEN-10 Water the plants\n', '')
  assert.equal(await settledText(file, (t) => t === want), want)
})

test('one item grown too big to store does not stop the others of its list from being written', async () => {
  const { folder } = await connected({ 'todo-list.md': LIST })
  const file = `${folder}/todo-list.md`
  const big = ADDRESSED.replace('- [ ] GEN-10', `  ${'log line '.repeat(33_000)}\n- [ ] GEN-10`)
  await writeFile(file, big)
  await worker!.request('todos.update', { id: (await byRef('GEN-9')).id, priority: 'low' })
  await worker!.request('todos.update', { id: (await byRef('GEN-10')).id, priority: 'low' })
  const want = big.replace('GEN-10 Water the plants', 'GEN-10 Water the plants !low')
  const text = await settledText(file, (t) => t === want)
  assert.ok(text === want, 'GEN-10 is written, and GEN-9 stays as the file has it')
  assert.equal((await byRef('GEN-9')).priority, 'low', 'the edit stays in Dandori')
})

test('a deleted item whose line is removed does not come back from a refresh at once', async () => {
  const { folder } = await connected({ 'todo-list.md': LIST })
  await worker!.request('todos.remove', { id: (await byRef('GEN-10')).id })
  const read = (await worker!.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([read.added, (await todos()).some((t) => t.ref === 'GEN-10')], [0, false])
  assert.equal((await readFile(`${folder}/todo-list.md`, 'utf8')).includes('GEN-10'), false)
})
