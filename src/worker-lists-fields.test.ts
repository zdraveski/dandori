import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { listItemFile, parseList, patchList } from './listfile'
import type { Todo } from './model'
import { mergeFiles, parseTodoFile, planWrites, type FileTodo, type RefreshSummary, type Synced } from './todofile'
import * as workerModule from './worker'

const LIST = `---
dandori: list
---

## Ready
- [ ] GEN-1 Alpha #ui mood:calm
  Keep this text.
  - [ ] GEN-2 Child
- [ ] GEN-3 Beta
- [ ] GEN-4 Gamma
`

/**
 * The file's text once `done` holds for it, or as it is after 5 s. Reads late and seldom: on Windows a read open while
 * Dandori renames its new text over the file fails that write.
 */
async function settled(path: string, done: (text: string) => boolean): Promise<string> {
  const deadline = Date.now() + 5000
  await pastDebounce()
  for (;;) {
    const text = await readFile(path, 'utf8').catch(() => '')
    if (done(text) || Date.now() > deadline) return text
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}
workerModule.filesDebounce.ms = 20
/** Past the write debounce. */
const pastDebounce = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 100))

let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const todos = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]
const byRef = async (ref: string): Promise<Todo> => (await todos()).find((t) => t.ref === ref)!
const refresh = async (): Promise<RefreshSummary> => (await worker!.request('todos.refresh')) as RefreshSummary
const lineOf = (text: string, title: string): string => text.split('\n').find((l) => l.includes(title)) ?? ''

async function connected(files: Record<string, string>): Promise<string> {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const folder = `${dir}/gen/agent/todos`
  await mkdir(folder, { recursive: true })
  for (const [name, text] of Object.entries(files)) await writeFile(`${folder}/${name}`, text)
  const listing = {
    workspaces: [{ id: 'w0', kind: 'worktree', name: 'main', project: 'gen', projectId: 'p0', path: `${dir}/gen`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing } }) })
  await worker.request('projects.add', { name: 'gen' })
  await worker.request('projects.connect', { name: 'gen', folder: 'agent/todos' })
  return folder
}

test('due, repeat, waiting and done-by set in Dandori are written to the line; cleared ones leave it; other words and lines stay', async () => {
  const file = `${await connected({ 'todo-list.md': LIST })}/todo-list.md`
  const id = (await byRef('GEN-1')).id
  await worker!.request('todos.update', {
    id,
    due: '2027-03-04',
    repeat: '2w',
    wait: { for: 'Anna signs off', by: 'GEN-3', until: '2099-01-02T00:00:00.000Z' }
  })
  const text = await settled(file, (t) => t.includes('until:'))
  assert.equal(
    lineOf(text, 'Alpha'),
    '- [ ] GEN-1 Alpha #ui mood:calm due:2027-03-04 repeat:2w waiting_for:"Anna signs off" blocked_by:GEN-3 until:2099-01-02T00:00:00.000Z'
  )
  assert.equal(text.replace(lineOf(text, 'Alpha'), ''), LIST.replace(lineOf(LIST, 'Alpha'), ''))
  assert.deepEqual(await refresh(), { added: 0, updated: 0, removed: 0, errors: [] })

  await worker!.request('todos.update', { id, due: null, repeat: null, wait: null })
  const cleared = await settled(file, (t) => !t.includes('until:'))
  assert.equal(cleared, LIST)
  await refresh()
  const after = await byRef('GEN-1')
  assert.deepEqual([after.due, after.repeat, after.wait], [undefined, undefined, undefined])

  await worker!.request('todos.update', { id: (await byRef('GEN-4')).id, status: 'done', by: 'Claude Code' })
  const done = await settled(file, (t) => t.includes('done_by:'))
  assert.match(lineOf(done, 'Gamma'), /^- \[x\] GEN-4 Gamma done_by:"Claude Code" done:\d{4}-\d{2}-\d{2}$/)
  await refresh()
  assert.equal((await byRef('GEN-4')).doneBy, 'Claude Code')
  await worker!.request('todos.update', { id: (await byRef('GEN-4')).id, status: 'ready' })
  assert.equal(lineOf(await settled(file, (t) => !t.includes('done_by:')), 'Gamma'), '- [ ] GEN-4 Gamma')
})

test('words changed or removed on the line change the to-do; a word it cannot read leaves the value', async () => {
  const file = `${await connected({ 'todo-list.md': LIST })}/todo-list.md`
  const set = LIST.replace('GEN-1 Alpha #ui mood:calm', 'GEN-1 Alpha #ui mood:calm due:2027-03-04 repeat:weekly waiting_for:"two words" blocked_by:gen-3 until:2099-01-02')
  await writeFile(file, set)
  assert.deepEqual(await refresh(), { added: 0, updated: 1, removed: 0, errors: [] })
  const a = await byRef('GEN-1')
  // A day alone is read as a to-do file reads it.
  const until = (parseTodoFile('---\ntitle: x\nuntil: 2099-01-02\n---\n') as FileTodo).wait!.until
  assert.deepEqual([a.due, a.repeat, a.wait], ['2027-03-04', 'weekly', { for: 'two words', by: (await byRef('GEN-3')).id, until }])
  await pastDebounce()
  assert.equal(await readFile(file, 'utf8'), set, 'the hand-written spellings stay')

  await writeFile(file, set.replace('due:2027-03-04', 'due:2027-04-05').replace(' repeat:weekly', '').replace(' blocked_by:gen-3', ''))
  await refresh()
  const b = await byRef('GEN-1')
  assert.deepEqual([b.due, b.repeat, b.wait], ['2027-04-05', undefined, { for: 'two words', until }])

  await writeFile(file, (await readFile(file, 'utf8')).replace('due:2027-04-05', 'due:friday'))
  await refresh()
  assert.equal((await byRef('GEN-1')).due, '2027-04-05')
  await worker!.request('todos.update', { id: a.id, priority: 'low' })
  const written = await settled(file, (t) => t.includes('!low'))
  assert.match(lineOf(written, 'Alpha'), / was_due:friday /)
  assert.match(lineOf(written, 'Alpha'), / due:2027-04-05/)
  await refresh()
  assert.equal((await byRef('GEN-1')).due, '2027-04-05')
})

test('a due date changed in Dandori and on the line: the line wins, and the to-do shows the conflict', async () => {
  const file = `${await connected({ 'todo-list.md': LIST })}/todo-list.md`
  const id = (await byRef('GEN-3')).id
  await worker!.request('todos.update', { id, due: '2027-01-01' })
  await settled(file, (t) => t.includes('due:2027-01-01'))
  await writeFile(file, (await readFile(file, 'utf8')).replace('due:2027-01-01', 'due:2027-02-02'))
  await worker!.request('todos.update', { id, due: '2027-03-03', priority: 'high' })
  const text = await settled(file, (t) => t.includes('!high'))
  assert.equal(lineOf(text, 'Beta'), '- [ ] GEN-3 Beta !high due:2027-02-02')
  assert.equal((await byRef('GEN-3')).due, '2027-02-02')
  const conflicts = worker!.host.data().storage['folders.conflicts'] as Record<string, { fields?: string[] }> | undefined
  assert.deepEqual(conflicts?.[id]?.fields, ['due'])
})

for (const from of ['the line', 'Dandori'] as const) {
  test(`ticking a repeating to-do in ${from} makes the next one once, in the same list file`, async () => {
    const other = '---\ndandori: list\n---\n\n## Ready\n- [ ] GEN-8 Water plants due:2027-01-01 repeat:weekly\n'
    const folder = await connected({ 'todo-list.md': LIST, 'z.md': other })
    const file = `${folder}/z.md`
    if (from === 'the line') {
      await writeFile(file, (await readFile(file, 'utf8')).replace('- [ ] GEN-8', '- [x] GEN-8'))
      await refresh()
    } else await worker!.request('todos.update', { id: (await byRef('GEN-8')).id, status: 'done' })
    const text = await settled(file, (t) => (t.match(/Water plants/g) ?? []).length === 2 && !/GEN-8.*repeat:/.test(t))
    const next = (await todos()).filter((t) => t.title === 'Water plants' && t.status === 'ready')
    assert.equal(next.length, 1)
    // At the end of Ready, where a new to-do goes.
    assert.match(text, /## Ready\n(- \[x\] GEN-8 [^\n]*\n)?- \[ \] GEN-\d+ Water plants due:\d{4}-\d{2}-\d{2} repeat:weekly\n/)
    assert.match(text, /- \[x\] GEN-8 Water plants due:2027-01-01 done:/)
    assert.equal(lineOf(await readFile(`${folder}/todo-list.md`, 'utf8'), 'Water'), '')
    await refresh()
    await pastDebounce()
    await refresh()
    assert.equal((await todos()).filter((t) => t.title === 'Water plants').length, 2)
    assert.equal(await readFile(file, 'utf8'), text)
    assert.deepEqual((await readdir(folder)).sort(), ['todo-list.md', 'z.md'])
  })
}

test('bulk edit and delete change only their own lines, and leave a line changed outside during Undo', async () => {
  const file = `${await connected({ 'todo-list.md': LIST })}/todo-list.md`
  const [a, b] = [await byRef('GEN-3'), await byRef('GEN-4')]
  await worker!.request('todos.bulk', { ids: [a.id, b.id], due: '2027-05-05' })
  const text = await settled(file, (t) => (t.match(/due:2027-05-05/g) ?? []).length === 2)
  assert.equal(text, LIST.replace('GEN-3 Beta', 'GEN-3 Beta due:2027-05-05').replace('GEN-4 Gamma', 'GEN-4 Gamma due:2027-05-05'))
  const seen = { [a.id]: [(await byRef('GEN-3')).updatedAt], [b.id]: [(await byRef('GEN-4')).updatedAt] }
  await new Promise((resolve) => setTimeout(resolve, 5))
  const outside = text.replace('GEN-3 Beta due:2027-05-05', 'GEN-3 Beta due:2027-06-06')
  await writeFile(file, outside)
  await refresh()
  assert.deepEqual(await worker!.request('todos.bulk', { ids: [a.id, b.id], delete: true, seen }), { changed: 1, missing: [], skipped: [a.id] })
  const removed = await settled(file, (t) => !t.includes('Gamma'))
  assert.equal(removed, outside.replace('- [ ] GEN-4 Gamma due:2027-05-05\n', ''))

  // Not read yet: the line stays.
  await writeFile(file, removed.replace('due:2027-06-06', 'due:2027-07-07'))
  await worker!.request('todos.remove', { id: a.id })
  await pastDebounce()
  assert.match(await readFile(file, 'utf8'), /GEN-3 Beta due:2027-07-07/)
})

test('Move to its own file carries no word for a value Dandori cleared, or never held', async () => {
  const list = LIST.replace('GEN-3 Beta', 'GEN-3 Beta due:2027-01-01').replace('GEN-4 Gamma', 'GEN-4 Gamma done_by:sam')
  const folder = await connected({ 'todo-list.md': list })
  const id = (await byRef('GEN-3')).id
  await worker!.request('todos.update', { id, due: null })
  await worker!.request('todos.moveToFile', { id })
  await worker!.request('todos.moveToFile', { id: (await byRef('GEN-4')).id })
  for (const ref of ['GEN-3', 'GEN-4']) {
    const path = `${folder}/${ref}.md`
    const own = parseTodoFile(await readFile(path, 'utf8')) as FileTodo
    assert.deepEqual([own.due, own.doneBy], [undefined, undefined])
    await writeFile(path, (await readFile(path, 'utf8')).replace('status: ready', 'status: done'))
  }
  await refresh()
  assert.deepEqual([(await byRef('GEN-3')).due, (await byRef('GEN-4')).doneBy], [undefined, undefined])
  assert.match(await readFile(`${folder}/GEN-4.md`, 'utf8'), /was_done_by: sam/)
})

// Records written before these fields were on a line: no `fields`, and `extra` holds the words as the line had them.
const todo = (over: Partial<Todo>): Todo => ({
  id: 't1',
  ref: 'GEN-1',
  title: 'Old',
  status: 'ready',
  priority: null,
  tags: [],
  links: [],
  description: '',
  notes: '',
  sessions: [],
  project: 'gen',
  parentId: null,
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  ...over
})
const PATH = '/f/todo-list.md#GEN-1'
const asRead = (line: string): { path: string; project: string; text: string } => ({
  path: PATH,
  project: 'gen',
  text: listItemFile(parseList(`---\ndandori: list\n---\n${line}\n`).items[0])
})
/** The record as the old code left it after reading `line`. */
const oldRecord = (line: string): Synced => {
  const synced = mergeFiles([todo({})], [asRead(line)], ['/f'], {}, 10, () => 'n').synced
  const { fields: _f, kept: _k, ...rec } = synced[PATH]
  return { [PATH]: rec }
}
const folders = new Map([['gen', { dir: '/f' }]]) as unknown as Parameters<typeof planWrites>[1]

test('upgrade: a value set before is not lost when its line has no word, or an older one', () => {
  const held = { due: '2027-01-01', repeat: 'weekly', wait: { for: 'Anna' } }
  for (const line of ['- [ ] GEN-1 Old', '- [ ] GEN-1 Old due:2020-01-01 repeat:daily']) {
    const stored = oldRecord(line)
    for (const touched of [line, line.replace('Old', 'Old !high')]) {
      const merged = mergeFiles([todo(held)], [asRead(touched)], ['/f'], stored, 20, () => 'n', new Set(), new Set(), new Set(), new Set([PATH]))
      const t = merged.todos[0]
      assert.deepEqual([t.due, t.repeat, t.wait], [held.due, held.repeat, held.wait], touched)
    }
    const [write] = planWrites([todo(held)], folders, stored, new Set()).write
    // An older word the line never held the to-do's value under stays, renamed.
    const words = line.includes('due:')
      ? 'was_due: 2020-01-01\ndue: 2027-01-01\nwas_repeat: daily\nrepeat: weekly\nwaiting_for: Anna'
      : 'due: 2027-01-01\nrepeat: weekly\nwaiting_for: Anna'
    assert.equal(write.record.extra, words, line)
  }
})

test('upgrade: a word on an old line for a value the to-do lacks is not read back', () => {
  const line = '- [ ] GEN-1 Old due:2027-01-01'
  const merged = mergeFiles([todo({})], [asRead(line.replace('Old', 'Old !high'))], ['/f'], oldRecord(line), 20, () => 'n')
  assert.equal(merged.todos[0].due, undefined)
  assert.equal(merged.todos[0].priority, 'high')
})

test('upgrade: a line edited outside, with no word for a value set before, is not a change on both sides', () => {
  const held = todo({ status: 'done', doneAt: Date.parse('2026-05-05'), doneBy: 'sam', due: '2027-01-01' })
  const line = '- [x] GEN-1 Old done:2026-05-05'
  const merged = mergeFiles([held], [asRead(line.replace('Old', 'New'))], ['/f'], oldRecord(line), 20, () => 'n')
  const [t] = merged.todos
  assert.deepEqual([t.title, t.doneBy, t.due], ['New', 'sam', '2027-01-01'])
  assert.deepEqual([merged.summary.kept, merged.copies], [undefined, []])
})

test('a value not yet on its line, replaced by a word added there, is still said and saved', () => {
  const line = '- [ ] GEN-1 Old'
  const merged = mergeFiles([todo({ due: '2027-01-01' })], [asRead(`${line} due:2028-02-02`)], ['/f'], oldRecord(line), 20, () => 'n')
  assert.equal(merged.todos[0].due, '2028-02-02')
  assert.equal(merged.copies.length, 1)
  assert.match(merged.summary.kept![0].note, /replaced: due/)
})

test('a held value changed to one no word can say leaves no word reading as current', () => {
  const line = '- [ ] GEN-1 Old waiting_for:Anna'
  const stored = mergeFiles([todo({ wait: { for: 'Anna' } })], [asRead(line)], ['/f'], {}, 10, () => 'n').synced
  const none = todo({ wait: { for: 'none' } })
  const [write] = planWrites([none], folders, stored, new Set()).write
  assert.deepEqual([write.record.extra, write.record.fields], ['was_waiting_for: Anna', undefined])
  // Read back from the line as written, the to-do keeps its value.
  const merged = mergeFiles([none], [asRead('- [ ] GEN-1 Old !high was_waiting_for:Anna')], ['/f'], { [PATH]: write.record }, 20, () => 'n')
  assert.deepEqual([merged.todos[0].wait, merged.todos[0].priority], [{ for: 'none' }, 'high'])
  assert.deepEqual(planWrites([none], folders, { [PATH]: write.record }, new Set()).write, [])
})

test('the next one of a repeating to-do whose list is no longer a list still gets a file', async () => {
  const other = '---\ndandori: list\n---\n\n## Ready\n- [ ] GEN-8 Water plants due:2027-01-01 repeat:weekly\n'
  const folder = await connected({ 'todo-list.md': LIST, 'z.md': other })
  await writeFile(`${folder}/z.md`, 'Just notes now.\n')
  await refresh()
  await worker!.request('todos.update', { id: (await byRef('GEN-8')).id, status: 'done' })
  const text = await settled(`${folder}/todo-list.md`, (t) => t.includes('Water plants'))
  assert.match(text, /- \[ \] GEN-\d+ Water plants due:\d{4}-\d{2}-\d{2} repeat:weekly/)
  assert.equal(await readFile(`${folder}/z.md`, 'utf8'), 'Just notes now.\n')
})

test('quoted words are one word, written back as they were', () => {
  const text = '---\ndandori: list\n---\n- [x] GEN-1 Old done_by:"Ann B" waiting_for:"a \\"b\\" #c"\n'
  const [item] = parseList(text).items
  assert.equal(item.title, 'Old')
  assert.deepEqual(item.tags, [])
  const read = parseTodoFile(listItemFile(item)) as FileTodo
  assert.deepEqual([read.doneBy, read.wait], ['Ann B', { for: 'a "b" #c' }])
  assert.equal(patchList(text, [{ kind: 'set', key: 'GEN-1', todo: item }]), text)
})

test('a value a word cannot say stays in Dandori, and the line is not rewritten again and again', () => {
  const held = { wait: { for: 'none' }, status: 'done' as const, doneAt: 1, doneBy: '#1 bot' }
  const stored = oldRecord('- [x] GEN-1 Old')
  const [write] = planWrites([todo(held)], folders, stored, new Set()).write
  assert.equal(write.record.extra, 'done_by: "#1 bot"')
  assert.deepEqual(planWrites([todo(held)], folders, { [PATH]: write.record }, new Set()).write, [])
})

test('a to-do that leaves its list for another folder takes no word for a value it no longer has', () => {
  const stored = oldRecord('- [ ] GEN-1 Old due:2027-01-01 mood:calm')
  const two = new Map([['gen', { dir: '/f' }], ['web', { dir: '/w' }]]) as unknown as typeof folders
  const [write] = planWrites([todo({ project: 'web' })], two, stored, new Set()).write
  const moved = parseTodoFile(write.text) as FileTodo
  assert.equal(moved.due, undefined)
  assert.match(write.text, /\nwas_due: 2027-01-01\nmood: calm\n|\nmood: calm\nwas_due: 2027-01-01\n|\nwas_due: 2027-01-01\n/)
})
