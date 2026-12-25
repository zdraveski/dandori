import { assert, test } from 'orca/testing'
import { LEGACY_TODO_DIR } from './legacy'
import { listPath } from './listfile'
import { normalizeLink, releaseWaits, type Todo } from './model'
import type { Project } from './projects'
import {
  dropSynced,
  fileHash,
  textHash,
  unchangedFile,
  followRenames,
  ignoreList,
  isSkippedFile,
  migrateToFolders,
  mergeFiles,
  parseFolderStatuses,
  parseSynced,
  parseTodoFile,
  pathOf,
  pickFolder,
  planWrites,
  renameSynced,
  retire,
  type Synced,
  resolveFolders,
  serializeTodo,
  shouldWrite,
  todoPath,
  type FileTodo,
  type Folders,
  applyMine,
  markList,
  parseConflicts,
  pickList,
  writeRefusal,
  lineWords,
  ownFileWords,
  type SyncRecord
} from './todofile'

const T0 = Date.parse('2026-12-01T10:00:00.000Z')

const todo = (over: Partial<Todo>): Todo => ({
  id: 'a1',
  ref: 'WEB-1',
  title: 'Fix login',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: 'web',
  order: 0,
  createdAt: T0,
  updatedAt: T0,
  doneAt: null,
  parentId: null,
  ...over
})

const fileFields = (t: Todo): FileTodo => {
  const { sessions: _s, project: _p, order: _o, parentId: _pa, ...rest } = t
  return rest
}

test('a to-do file reads like markdown with frontmatter', () => {
  const text = serializeTodo(
    todo({
      title: 'Fix: the "login" bug',
      status: 'done',
      priority: 'high',
      tags: ['auth', 'web'],
      links: ['https://github.com/acme/web/issues/7'],
      description: 'Steps:\n- [x] Safari',
      notes: 'Asked Sam',
      doneAt: T0 + 1000
    })
  )
  assert.equal(
    text,
    [
      '---',
      'id: a1',
      'ref: WEB-1',
      'title: "Fix: the \\"login\\" bug"',
      'status: done',
      'priority: high',
      'labels: [auth, web]',
      'links:',
      '  - https://github.com/acme/web/issues/7',
      'created: 2026-12-01T10:00:00.000Z',
      'updated: 2026-12-01T10:00:00.000Z',
      'completed: 2026-12-01T10:00:01.000Z',
      '---',
      '',
      'Steps:\n- [x] Safari',
      '',
      '## Notes',
      '',
      'Asked Sam',
      ''
    ].join('\n')
  )
})

test('files round-trip: tricky titles, multi-line markdown, empty fields', () => {
  const cases: Partial<Todo>[] = [
    {},
    { title: 'a: b # c' },
    { title: "it's \"quoted\" and 'single'" },
    { title: '  spaces  around'.trim() + ' #1' },
    { title: 'null' },
    { title: '42' },
    { title: '- starts with a dash' },
    { title: '[bracketed], {braced}' },
    { title: 'emoji 🚀 and ünïcode' },
    { title: 'back\\slash and tab\there' },
    { tags: ['a,b', 'null', '12', 'x-y'] },
    { links: ['https://example.com/a?b=c#d', 'https://github.com/acme/web/pull/3'] },
    {
      description: '# Heading\n\n```ts\nconst a = 1\n---\n```\n\n    indented\n- [ ] item',
      notes: 'line 1\n\nline 3'
    },
    { description: 'Has its own\n\n## Notes\n\nin the description', notes: 'real notes' },
    { description: '', notes: 'only notes' },
    { description: 'only description', notes: '' },
    { status: 'done', doneAt: T0 + 5, priority: 'low' },
    { status: 'backlog', priority: 'med', createdAt: 0 }
  ]
  for (const over of cases) {
    const t = fileFields(todo(over))
    const parsed = parseTodoFile(serializeTodo(t))
    assert.deepEqual(parsed, t, JSON.stringify(over))
    assert.equal(fileHash(parsed as FileTodo), fileHash(t))
  }
})

test('hand-written files are read leniently; broken ones say why', () => {
  const parsed = parseTodoFile(
    "---\r\ntitle: 'Write it''s docs'\r\nstatus: review\r\npriority: Medium\r\nlabels:\r\n- '#Docs'\r\n- docs\r\nlinks: [acme/web#3, not a link]\r\nextra: ignored\r\n---\r\nBody text\r\n"
  )
  assert.deepEqual(parsed, {
    id: '',
    ref: '',
    title: "Write it's docs",
    status: 'review',
    priority: 'med',
    tags: ['docs'],
    links: ['https://github.com/acme/web/issues/3'],
    description: 'Body text',
    notes: '',
    createdAt: 0,
    updatedAt: 0,
    doneAt: null,
    // A link that is no URL is kept, so the next write does not delete it.
    extra: 'extra: ignored\nlinks_other:\n  - not a link'
  })
  // A `links_other:` the file already has takes the new values: the key is not written twice.
  const twice = parseTodoFile('---\ntitle: x\nlinks: [./a.md]\nlinks_other:\n  - ./b.md\n---\n') as { extra: string }
  assert.equal(twice.extra, 'links_other:\n  - "./b.md"\n  - "./a.md"')
  assert.equal(parseTodoFile('just text'), 'missing frontmatter: the file must start with a --- line')
  assert.equal(parseTodoFile('---\ntitle: x\n'), 'missing the --- line that closes the frontmatter')
  assert.equal(parseTodoFile('---\nstatus: ready\n---\n'), 'title is missing')
  assert.match(parseTodoFile('---\ntitle: x\nstatus: someday-maybe\n---\n') as string, /status must be.*status and state also accept open/)
  const st = (v: string) => (parseTodoFile(`---\ntitle: x\nstatus: ${v}\n---\n`) as { status: string }).status
  assert.deepEqual(['open', 'closed', 'in-progress', 'Review'].map(st), ['ready', 'done', 'doing', 'review'])
  assert.match(parseTodoFile('---\ntitle: x\nstate: maybe\n---\n') as string, /state must be/)
  assert.match(parseTodoFile('---\ntitle: x\npriority: urgent\n---\n') as string, /priority must be/)
  assert.match(parseTodoFile('---\ntitle: x\ncreated: yesterday\n---\n') as string, /created is not a date/)
  assert.equal(parseTodoFile('---\ntitle: "unclosed\n---\n'), 'a quoted value is not valid')
})

test('the folder is the main checkout, else main or master, else the first', () => {
  assert.equal(pickFolder([]), null)
  assert.equal(pickFolder([{ path: '/a', branch: 'feat', primary: false }, { path: '/b', branch: 'x', primary: true }]), '/b')
  assert.equal(pickFolder([{ path: '/a', branch: 'feat', primary: false }, { path: '/b', branch: 'main', primary: false }]), '/b')
  assert.equal(pickFolder([{ path: '/a', branch: 'feat', primary: false }]), '/a')
})

const project = (name: string, over: Partial<Project> = {}): Project => ({ name, color: 'blue', repo: null, folder: null, createdAt: 0, ...over })

const checkout = (project: string, path: string, primary = true) => ({ project, path, branch: 'main', primary })

test('only connected projects get a folder: in the repo’s main checkout', () => {
  const map = resolveFolders(
    [
      project('Website', { repo: 'Web', folder: 'agent/todos' }),
      project('web'),
      project('API', { repo: 'api' }),
      project('Docs', { repo: 'docs', folder: 'todos' })
    ],
    [checkout('web', '/wt/web-feature', false), checkout('web', '/src/web/'), checkout('api', '/src/api'), checkout('tools', '/src/tools')]
  )
  assert.deepEqual([...map], [['website', { name: 'Website', root: '/src/web/', dir: '/src/web/agent/todos' }]])
})

const folders: Folders = new Map([
  ['web', { name: 'web', root: '/repo/web', dir: '/repo/web/todos' }],
  ['api', { name: 'api', root: '/repo/api', dir: '/repo/api/todos' }]
])

test('writes only changed files, keeps recorded names, deletes removed and moved ones, keeps unconnected ones', () => {
  const a = todo({ id: 'a', ref: 'WEB-1' })
  const b = todo({ id: 'b', ref: 'API-1', project: 'api' })
  const c = todo({ id: 'c', ref: 'K-1', project: null })
  const d = todo({ id: 'd', ref: 'OLD-1', project: 'old' })
  const e = todo({ id: 'e', ref: 'WEB-3' })
  const f = todo({ id: 'f', ref: 'WEB-4' })
  assert.equal(todoPath('/repo/web/todos/', 'WEB-1'), '/repo/web/todos/WEB-1.md')
  const synced = {
    '/repo/web/todos/idea.md': { id: 'a', hash: fileHash(a), project: 'web' },
    '/repo/web/todos/WEB-9.md': { id: 'gone', hash: 'x', project: 'web' },
    '/repo/web/todos/WEB-2.md': { id: 'b', hash: 'x', project: 'web' },
    '/repo/old/todos/OLD-1.md': { id: 'd', hash: 'x', project: 'old' },
    '/repo/old/todos/OLD-2.md': { id: 'gone2', hash: 'x', project: 'old' }
  }
  assert.equal(pathOf(synced, 'a', '/repo/web/todos/'), '/repo/web/todos/idea.md')
  assert.equal(pathOf(synced, 'a', '/repo/api/todos'), undefined)
  const taken = new Set(['/repo/web/todos/WEB-3.md', '/repo/web/todos/idea.md'])
  const plan = planWrites([a, b, c, d, e, f], folders, synced, taken)
  assert.deepEqual(plan.write.map((w) => w.path), ['/repo/api/todos/API-1.md', '/repo/web/todos/WEB-3-2.md', '/repo/web/todos/WEB-4.md'])
  assert.deepEqual(plan.write[0].record, { id: 'b', hash: fileHash(b), project: 'api', raw: textHash(plan.write[0].text) })
  assert.deepEqual(plan.remove.sort(), ['/repo/web/todos/WEB-2.md', '/repo/web/todos/WEB-9.md'])
  const edited = planWrites([{ ...a, title: 'Fix logout', ref: 'WEB-7' }], folders, synced, taken)
  assert.deepEqual(edited.write.map((w) => w.path), ['/repo/web/todos/idea.md'])
  assert.deepEqual(planWrites([{ ...a, updatedAt: T0 + 9, sessions: [] }], folders, synced, taken).write, [])
  const two = planWrites([e, { ...f, ref: 'WEB-3' }], folders, {}, new Set())
  assert.deepEqual(two.write.map((w) => w.path), ['/repo/web/todos/WEB-3.md', '/repo/web/todos/WEB-3-2.md'])
})

test('a file is not overwritten when it holds another to-do or changed outside; a gone one is written again', () => {
  const a = todo({ id: 'a', updatedAt: T0 + 10 })
  const rec = { id: 'a', hash: fileHash(todo({ id: 'a' })), project: 'web' }
  assert.ok(shouldWrite(null, a, undefined))
  assert.ok(shouldWrite(serializeTodo(todo({ id: 'a' })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'other' })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'a', title: 'Pulled', updatedAt: T0 + 20 })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'a', title: 'Older', updatedAt: T0 + 5 })), a, rec), 'changed outside, whatever its updated says')
  assert.ok(shouldWrite(null, a, rec), 'a synced file that is gone is written again')
  assert.ok(!shouldWrite('---\ntitle: half\nstatus: soon\n---\n', a, rec), 'a file that does not parse is never overwritten')
  assert.ok(!shouldWrite('---\ntitle: unclosed\n', a, undefined))
})

test('a forced read takes a file changed outside whatever its updated says', () => {
  const dir = '/repo/web/todos'
  const path = `${dir}/WEB-1.md`
  const mine = todo({ id: 'a', ref: 'WEB-1', title: 'Mine', updatedAt: T0 + 50 })
  const read = todo({ id: 'a', ref: 'WEB-1', title: 'Original' })
  const file = { path, project: 'web', text: serializeTodo(todo({ id: 'a', ref: 'WEB-1', title: 'Outside', description: 'From the file.', updatedAt: T0 + 10 })) }
  const synced = { [path]: { id: 'a', hash: fileHash(read), project: 'web' } }
  assert.equal(mergeFiles([mine], [file], [], synced, T0 + 100, () => 'new').todos[0].title, 'Mine', 'newer updated wins')
  const forced = mergeFiles([mine], [file], [], synced, T0 + 100, () => 'new', new Set(), new Set(), new Set(), new Set([path]))
  assert.deepEqual([forced.todos[0].title, forced.todos[0].description], ['Outside', 'From the file.'])
})

test('a file without dates keeps the to-do’s creation and completion dates, and no empty Notes heading is written', () => {
  const dir = '/repo/web/todos'
  const path = `${dir}/WEB-1.md`
  const mine = todo({ id: 'a', ref: 'WEB-1', createdAt: T0, status: 'done', doneAt: T0 + 5, updatedAt: T0 + 50 })
  const read = todo({ id: 'a', ref: 'WEB-1', title: 'Original' })
  const text = '---\nid: a\nref: WEB-1\ntitle: Fix login\nstatus: done\n---\n\nBody\n'
  const synced = { [path]: { id: 'a', hash: fileHash(read), project: 'web' } }
  const merged = mergeFiles([mine], [{ path, project: 'web', text }], [], synced, T0 + 50, () => 'new', new Set(), new Set(), new Set(), new Set([path]))
  const [mergedTodo] = merged.todos
  assert.equal(mergedTodo.createdAt, T0, 'the file has no created date: Dandori’s stays')
  assert.equal(mergedTodo.doneAt, T0 + 5, 'the file has no completed date: Dandori’s stays')
  const written = serializeTodo(fileFields(mergedTodo))
  assert.equal(written.includes('1970'), false, 'never the epoch')
  assert.equal(written.includes('## Notes'), true, 'the heading is written even with empty notes')
})

test('a record from before the text hash counts a file unchanged by its fields and unknown keys', () => {
  const text = serializeTodo(fileFields(todo({ id: 'a' })))
  const rec = { id: 'a', hash: fileHash(fileFields(todo({ id: 'a' }))), project: 'web' }
  assert.ok(unchangedFile('/w/WEB-1.md', text, rec))
  assert.equal(unchangedFile('/w/WEB-1.md', `${text}more\n`, rec), false)
  assert.equal(unchangedFile('/w/WEB-1.md', text.replace('id: a\n', 'id: a\nowner: sam\n'), rec), false)
  assert.equal(unchangedFile('/w/WEB-1.md', '---\n', rec), false)
})

test('a file is not overwritten when it holds another to-do or an outside change', () => {
  const a = todo({ id: 'a', updatedAt: T0 + 10 })
  const rec = { id: 'a', hash: fileHash(todo({ id: 'a' })), project: 'web' }
  assert.ok(shouldWrite(null, a, undefined))
  assert.ok(shouldWrite(serializeTodo(todo({ id: 'a' })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'other' })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'a', title: 'Pulled', updatedAt: T0 + 20 })), a, rec))
  assert.ok(!shouldWrite(serializeTodo(todo({ id: 'a', title: 'Older', updatedAt: T0 + 5 })), a, rec), 'an edit that left `updated` behind is not lost')
  assert.ok(!shouldWrite('---\ntitle: half\nstatus: soon\n---\n', a, rec), 'a file that does not parse is never overwritten')
  assert.ok(!shouldWrite('---\ntitle: unclosed\n', a, undefined))
})

test('refresh: new files add, changed files update, deleted files remove; both changed, newest wins', () => {
  const dir = '/repo/web/todos'
  const a = todo({ id: 'a', ref: 'WEB-1', title: 'A', updatedAt: T0 })
  const b = todo({ id: 'b', ref: 'WEB-2', title: 'B', updatedAt: T0 })
  const c = todo({ id: 'c', ref: 'WEB-3', title: 'C', updatedAt: T0 })
  const keep = todo({ id: 'k', ref: 'WEB-4', title: 'Local newer', updatedAt: T0 + 50 })
  const synced = parseSynced({
    [`${dir}/WEB-1.md`]: { id: 'a', hash: fileHash(a), project: 'web' },
    [`${dir}/WEB-2.md`]: { id: 'b', hash: fileHash(b), project: 'web' },
    [`${dir}/WEB-3.md`]: { id: 'c', hash: fileHash(c), project: 'web' },
    [`${dir}/WEB-4.md`]: { id: 'k', hash: fileHash({ ...keep, title: 'Synced' }), project: 'web' },
    '/elsewhere/.dandori/todos/X-1.md': { id: 'x', hash: 'h', project: 'x' },
    bad: 'dropped'
  })
  const files = [
    // Hand edit without touching `updated`: the file wins.
    { path: `${dir}/WEB-1.md`, project: 'Web', text: serializeTodo({ ...a, title: 'A edited', status: 'done', doneAt: T0 }) },
    { path: `${dir}/WEB-2.md`, project: 'Web', text: serializeTodo(b) },
    { path: `${dir}/WEB-4.md`, project: 'Web', text: serializeTodo({ ...keep, title: 'File older', updatedAt: T0 + 10 }) },
    { path: `${dir}/new.md`, project: 'Web', text: '---\ntitle: From an agent\n---\nDo it' },
    { path: `${dir}/broken.md`, project: 'Web', text: '---\ntitle: x\nstatus: soon\n---\n' }
  ]
  const merged = mergeFiles([a, b, c, keep], files, [dir], synced, T0 + 100, () => 'n1')
  assert.deepEqual(
    merged.todos.map((t) => [t.id, t.title, t.status, t.updatedAt - T0]),
    [
      ['a', 'A edited', 'done', 100],
      ['b', 'B', 'ready', 0],
      ['k', 'Local newer', 'ready', 50],
      ['n1', 'From an agent', 'ready', 100]
    ]
  )
  assert.equal(merged.todos[3].description, 'Do it')
  assert.equal(merged.todos[3].project, 'web')
  // WEB-4 changed on both sides: the newer to-do stays and the file's text is kept as a copy.
  const [copy] = merged.copies
  assert.deepEqual([merged.copies.length, copy.text], [1, files[2].text])
  assert.match(copy.path, /^\/repo\/web\/todos\/_WEB-4-[0-9a-f]{8}\.md$/)
  const note = `WEB-4 changed in Dandori and in this file; Dandori's version stays, and the file's text is saved in ${copy.path.slice(dir.length + 1)}`
  assert.deepEqual(merged.summary, { added: 1, updated: 1, removed: 1, errors: [{ file: `${dir}/broken.md`, error: parseTodoFile('---\ntitle: x\nstatus: soon\n---\n') as string }], kept: [{ file: `${dir}/WEB-4.md`, note }] })
  assert.deepEqual(Object.keys(merged.synced).sort(), [
    '/elsewhere/.dandori/todos/X-1.md',
    `${dir}/WEB-1.md`,
    `${dir}/WEB-2.md`,
    `${dir}/WEB-4.md`,
    `${dir}/new.md`,
    `gone:${dir}/WEB-3.md`
  ])
  // The local change still wins: its file is rewritten on the next write.
  assert.equal(planWrites(merged.todos, folders, merged.synced, new Set()).write.some((w) => w.todo.id === 'k'), true)
})

test('a file renamed by hand moves its to-do instead of removing it', () => {
  const dir = '/repo/web/todos'
  const a = todo({ id: 'a' })
  const synced = { [`${dir}/WEB-1.md`]: { id: 'a', hash: fileHash(a), project: 'web' } }
  const merged = mergeFiles([a], [{ path: `${dir}/renamed.md`, project: 'web', text: serializeTodo(a) }], [dir], synced, T0, () => 'n')
  assert.deepEqual(merged.summary, { added: 0, updated: 0, removed: 0, errors: [] })
  assert.deepEqual(merged.todos, [a])
})

test('sub-issues: parent round-trips, Refresh resolves it, an unknown address is reported', () => {
  const dir = '/repo/web/todos'
  const parent = todo({ id: 'p', ref: 'WEB-1', title: 'Parent' })
  const child = todo({ id: 'c', ref: 'WEB-2', title: 'Child', parentId: 'p' })
  const plan = planWrites([parent, child], folders, {}, new Set())
  const text = plan.write.find((w) => w.todo.id === 'c')!.text
  assert.match(text, /^ref: WEB-2\nparent: WEB-1$/m)
  assert.ok(!plan.write.find((w) => w.todo.id === 'p')!.text.includes('parent:'), 'only when set')
  assert.equal((parseTodoFile(text) as FileTodo).parent, 'WEB-1')
  assert.equal(fileHash(parent), fileHash({ ...parent, parent: null }), 'files without a parent hash as before')

  const synced = Object.fromEntries(plan.write.map((w) => [w.path, w.record]))
  const same = mergeFiles([parent, child], plan.write.map((w) => ({ path: w.path, project: 'web', text: w.text })), [dir], synced, T0, () => 'n')
  assert.deepEqual(same.summary, { added: 0, updated: 0, removed: 0, errors: [] })

  const files = [
    { path: `${dir}/a.md`, project: 'web', text: '---\ntitle: Under one\nparent: web-1\n---\n' },
    { path: `${dir}/b.md`, project: 'web', text: '---\ntitle: Lost\nparent: WEB-99\n---\n' }
  ]
  let n = 0
  const merged = mergeFiles([parent], files, [dir], {}, T0, () => `n${++n}`)
  assert.deepEqual(merged.todos.map((t) => [t.title, t.parentId]), [['Parent', null], ['Under one', 'p'], ['Lost', null]])
  assert.deepEqual(merged.summary.errors.map((e) => e.file), [`${dir}/b.md`])
  assert.match(merged.summary.errors[0].error, /WEB-99/)
})

test('files Dandori did not write keep their bytes until their to-do changes in Dandori', () => {
  const dir = '/repo/web/todos'
  const plainPath = `${dir}/launch-checklist.md`
  const frontPath = `${dir}/ship-docs.md`
  const own = todo({ id: 'own', ref: 'WEB-1', title: 'Release notes' })
  const files = [
    { path: `${dir}/WEB-1.md`, project: 'web', text: serializeTodo(own) },
    { path: plainPath, project: 'web', text: '# Launch checklist\n\nBook the venue first.\n' },
    { path: frontPath, project: 'web', text: '---\ntitle: Ship docs\nowner: sam\n---\nWrite the guide.\n' }
  ]
  let n = 0
  const read = mergeFiles([own], files, [dir], { [`${dir}/WEB-1.md`]: { id: 'own', hash: fileHash(own), project: 'web' } }, T0, () => `n${++n}`)
  assert.deepEqual(read.summary, { added: 2, updated: 0, removed: 0, errors: [] })
  assert.deepEqual([pathOf(read.synced, 'n1', dir), pathOf(read.synced, 'n2', dir)], [plainPath, frontPath])
  // As `save` gives them: an address each.
  const saved = read.todos.map((t, i) => (t.ref ? t : { ...t, ref: `WEB-${i + 1}` }))
  const ship = saved.find((t) => t.id === 'n2')!
  assert.deepEqual(planWrites(saved, folders, read.synced, new Set()).write, [], 'reading and giving an address write nothing')

  const again = mergeFiles(saved, files, [dir], read.synced, T0 + 5, () => 'x')
  assert.deepEqual(again.summary, { added: 0, updated: 0, removed: 0, errors: [] })
  assert.deepEqual(again.synced, read.synced, 'Refresh keeps the records')
  const other = saved.map((t) => (t.id === 'own' ? { ...t, title: 'Release notes v2', updatedAt: T0 + 9 } : t))
  assert.deepEqual(planWrites(other, folders, read.synced, new Set()).write.map((w) => w.todo.id), ['own'], 'another to-do changing writes only its file')

  const edited = saved.map((t) => (t.id === 'n2' ? { ...t, status: 'doing' as const, updatedAt: T0 + 9 } : t))
  const plan = planWrites(edited, folders, read.synced, new Set())
  assert.deepEqual(plan.write.map((w) => w.path), [frontPath])
  assert.ok(shouldWrite(files[2].text, plan.write[0].todo, read.synced[frontPath]))
  assert.match(plan.write[0].text, new RegExp(`^---\\nid: n2\\nref: ${ship.ref}\\ntitle: Ship docs\\nstatus: doing\\n`))
  assert.match(plan.write[0].text, /\nowner: sam\n---\n\nWrite the guide\.\n\n## Notes\n$/)
  assert.equal(plan.write[0].record.kept, undefined, 'once written in Dandori’s format it syncs like any other')

  // An outside edit to a kept file wins while Dandori has not changed its to-do.
  const changed = files.map((f) => (f.path === plainPath ? { ...f, text: '# Launch checklist\n\nBook the venue and the caterer.\n' } : f))
  const pulled = mergeFiles(saved, changed, [dir], read.synced, T0 + 20, () => 'x')
  assert.deepEqual(pulled.summary, { added: 0, updated: 1, removed: 0, errors: [] })
  assert.equal(pulled.todos.find((t) => t.id === 'n1')!.description, 'Book the venue and the caterer.')
  assert.deepEqual(planWrites(pulled.todos, folders, pulled.synced, new Set()).write, [])
  assert.deepEqual(parseSynced(read.synced), read.synced)
})

test('folder statuses read back: known states only, problems kept with their level, keys lower-case', () => {
  const read = parseFolderStatuses({
    Web: {
      state: 'ok',
      files: 3,
      problems: [
        { file: 'a.md', error: 'title is missing' },
        { file: 1 },
        { file: 'todo-list.md', error: 'write `- [ ] `', level: 'error', line: 12, ref: 'WEB-3' },
        { file: 'todo-list.md', error: 'priority is !high, !med or !low', level: 'warning', line: 0, ref: '' },
        { file: 'b.md', error: 'odd', level: 'loud', line: '4' }
      ],
      at: 5
    },
    api: { state: 'weird' },
    docs: 'junk'
  })
  assert.deepEqual({ ...read }, {
    web: {
      state: 'ok',
      files: 3,
      problems: [
        { file: 'a.md', error: 'title is missing', level: 'error' },
        { file: 'todo-list.md', error: 'write `- [ ] `', level: 'error', line: 12, ref: 'WEB-3' },
        { file: 'todo-list.md', error: 'priority is !high, !med or !low', level: 'warning' },
        { file: 'b.md', error: 'odd', level: 'error' }
      ],
      at: 5
    }
  })
  assert.deepEqual({ ...parseFolderStatuses([]) }, {})
})

test('lenient reading: a title from the heading or the file name, and aliases other tools write', () => {
  const headed = parseTodoFile('Intro line\n# Fix the login\n\nSteps here\n\n## Notes\n\nn', 'whatever.md') as FileTodo
  assert.equal(headed.title, 'Fix the login')
  assert.equal(headed.description, 'Intro line\n\nSteps here')
  assert.equal(headed.notes, 'n')
  assert.equal((parseTodoFile('Just a body', 'fix-login.md') as FileTodo).title, 'Fix login')
  assert.equal((parseTodoFile('Just a body', 'fix-login.md') as FileTodo).description, 'Just a body')
  assert.equal((parseTodoFile('---\nstatus: ready\n---\nBody', 'add_dark mode.md') as FileTodo).title, 'Add dark mode')
  assert.equal(parseTodoFile('no title anywhere'), 'missing frontmatter: the file must start with a --- line')
  const states: [string, string][] = [
    ['open', 'ready'], ['todo', 'ready'], ['in-progress', 'doing'], ['wip', 'doing'], ['started', 'doing'],
    ['blocked', 'backlog'], ['waiting', 'backlog'], ['later', 'backlog'], ['someday', 'backlog'],
    ['closed', 'done'], ['done', 'done'], ['fixed', 'done'], ['Review', 'review']
  ]
  for (const [state, status] of states) assert.equal((parseTodoFile(`---\ntitle: x\nstate: ${state}\n---\n`) as FileTodo).status, status, state)
  const aliased = parseTodoFile(
    '---\ntitle: x\nstate: closed\ntags: [ui]\nurl: https://example.com/a\nhtml_url: acme/web#4\ncreated_at: 2026-12-01T10:00:00Z\nclosed_at: 2026-12-02T10:00:00Z\n---\n'
  ) as FileTodo
  assert.deepEqual(aliased.tags, ['ui'])
  assert.deepEqual(aliased.links, ['https://example.com/a', 'https://github.com/acme/web/issues/4'])
  assert.equal(aliased.createdAt, T0)
  assert.equal(aliased.doneAt, Date.parse('2026-12-02T10:00:00Z'))
  assert.equal(aliased.extra, undefined, 'aliases read are not kept as unknown')
  assert.equal((parseTodoFile('---\ntitle: x\ndate: 2026-12-01T10:00:00Z\ndone_at: 2026-12-03\nstatus: done\n---\n') as FileTodo).createdAt, T0)
  assert.equal((parseTodoFile('---\ntitle: x\ndone_at: 2026-12-03\nstatus: done\n---\n') as FileTodo).doneAt, Date.parse('2026-12-03T00:00:00'))
  assert.deepEqual((parseTodoFile('---\ntitle: x\nlabels: a, B, c\n---\n') as FileTodo).tags, ['a', 'b', 'c'])
  assert.deepEqual((parseTodoFile('---\ntitle: x\ntags:\n  - one\n  - two\n---\n') as FileTodo).tags, ['one', 'two'])
})

test('unknown keys survive parse, serialize, parse and a Dandori edit; the hash ignores them', () => {
  const text = '---\ntitle: Ship it\nassignee: sam\nmilestone:\n  name: v2\n  due: 2026-12-20\nwatchers:\n- ann\n- bo\nstatus: doing\n---\nBody\n'
  const parsed = parseTodoFile(text, 'ship.md') as FileTodo
  const extra = 'assignee: sam\nmilestone:\n  name: v2\n  due: 2026-12-20\nwatchers:\n- ann\n- bo'
  assert.equal(parsed.extra, extra)
  const again = parseTodoFile(serializeTodo(parsed)) as FileTodo
  assert.deepEqual(again, parsed)
  assert.equal(fileHash(parsed), fileHash({ ...parsed, extra: undefined }))
  const dir = '/repo/web/todos'
  const path = `${dir}/ship.md`
  const merged = mergeFiles([], [{ path, project: 'web', text }], [dir], {}, T0, () => 'n1')
  assert.equal(merged.synced[path].extra, extra)
  assert.equal(merged.todos[0].ref, '')
  const edited = { ...merged.todos[0], ref: 'WEB-5', title: 'Ship it now' }
  const plan = planWrites([edited], folders, merged.synced, new Set([path]))
  assert.deepEqual(plan.write.map((w) => w.path), [path])
  assert.equal(plan.write[0].record.extra, extra)
  const written = parseTodoFile(plan.write[0].text) as FileTodo
  assert.equal(written.extra, extra)
  assert.equal(written.title, 'Ship it now')
  assert.deepEqual(parseSynced({ [path]: plan.write[0].record }), { [path]: plan.write[0].record })
})

test('README and similar files are not to-dos', () => {
  for (const name of ['README.md', 'readme.md', 'INDEX.md', 'CHANGELOG.md', 'License.md', 'CONTRIBUTING.md', 'AGENTS.md', 'CLAUDE.md', '_draft.md', '.hidden.md']) {
    assert.ok(isSkippedFile(name), name)
  }
  assert.ok(!isSkippedFile('readme-fix.md'))
  const dir = '/repo/web/todos'
  const merged = mergeFiles([], [{ path: `${dir}/README.md`, project: 'web', text: '# About this folder' }], [dir], {}, T0, () => 'n')
  assert.deepEqual(merged.todos, [])
  assert.deepEqual(merged.summary, { added: 0, updated: 0, removed: 0, errors: [] })
})

test('a renamed project keeps its records, so deleting a to-do still deletes its file; dropping keeps files', () => {
  const a = todo({ id: 'a', project: 'Site' })
  const synced = { '/repo/web/todos/idea.md': { id: 'a', hash: fileHash(a), project: 'web' }, '/x/K-1.md': { id: 'k', hash: 'h', project: 'other' } }
  const renamed = renameSynced(synced, 'Web', 'Site')
  assert.equal(renamed['/repo/web/todos/idea.md'].project, 'site')
  const site: Folders = new Map([['site', { name: 'Site', root: '/repo/web', dir: '/repo/web/todos' }]])
  assert.deepEqual(planWrites([a], site, renamed, new Set()).write, [], 'the file stays where it is')
  assert.deepEqual(planWrites([], site, renamed, new Set()).remove, ['/repo/web/todos/idea.md'])
  assert.deepEqual(planWrites([], site, synced, new Set()).remove, [], 'without the rename the file would be orphaned')
  assert.deepEqual(Object.keys(dropSynced(renamed, 'SITE')), ['/x/K-1.md'])
})

test('migration: projects the old storage mode synced connect to their old folder with their repo pinned', () => {
  const projects = [
    project('Website', { repo: 'Web' }),
    project('web'),
    project('api'),
    project('Docs'),
    project('Old'),
    project('Pinned', { repo: 'tools', folder: 'notes' })
  ]
  const synced = { '/gone/old/.dandori/todos/OLD-1.md': { id: 'o', hash: 'h', project: 'old' } }
  const out = migrateToFolders(projects, synced, [checkout('web', '/src/web'), checkout('API', '/src/api'), checkout('tools', '/src/tools')])
  assert.deepEqual(
    out.map((p) => [p.name, p.repo, p.folder]),
    [
      ['Website', 'Web', LEGACY_TODO_DIR],
      ['web', null, null],
      ['api', 'API', LEGACY_TODO_DIR],
      ['Docs', null, null],
      ['Old', 'Old', LEGACY_TODO_DIR],
      ['Pinned', 'tools', 'notes']
    ]
  )
})

const msg = (n: number): string => `holds ${n} tasks; add "dandori: list" to its front matter to read it as a list, or split it into files`

test('files holding several tasks ask to become a list or be split', () => {
  const todoMd = '# Tasks\n\n## Doing\n- [ ] Migrate DB #infra\n  - [x] Dump staging\n  - [ ] Test restore\n\n## Later\n- [ ] Dark mode\n\n## Done\n- [x] Ship v1\n'
  assert.equal(parseTodoFile(todoMd, 'TODO.md'), msg(3))
  const work = '# Work\n\nSome notes.\n\n- [ ] Write report ⏫\n- [x] Pay invoice\n- [ ] Water plants\n'
  assert.equal(parseTodoFile(work, 'work.md'), msg(3))
  const plan = '# Plan: search\n\n## Phase 1\n- [x] Pick tokenizer\n- [x] Build indexer\n\n## Phase 2\n- [ ] Parser\n- [ ] Ranking\n\n## Log\n2024-05-02: BM25.\n'
  assert.equal(parseTodoFile(plan, 'PLAN.md'), msg(4))
  assert.equal(parseTodoFile(plan, 'search.md'), msg(4), 'two sections')
  assert.equal(parseTodoFile('- [ ] a\n* [x] b\n', 'notes.md'), msg(2), 'no heading')
})

test('list files ask to be split', () => {
  const todoMd = '# Tasks\n\n## Doing\n- [ ] Migrate DB #infra\n  - [x] Dump staging\n  - [ ] Test restore\n\n## Later\n- [ ] Dark mode\n\n## Done\n- [x] Ship v1\n'
  assert.equal(parseTodoFile(todoMd, 'TODO.md'), msg(3))
  const work = '# Work\n\nSome notes.\n\n- [ ] Write report ⏫\n- [x] Pay invoice\n- [ ] Water plants\n'
  assert.equal(parseTodoFile(work, 'work.md'), msg(3))
  const plan = '# Plan: search\n\n## Phase 1\n- [x] Pick tokenizer\n- [x] Build indexer\n\n## Phase 2\n- [ ] Parser\n- [ ] Ranking\n\n## Log\n2024-05-02: BM25.\n'
  assert.equal(parseTodoFile(plan, 'PLAN.md'), msg(4))
  assert.equal(parseTodoFile(plan, 'search.md'), msg(4), 'two sections')
  assert.equal(parseTodoFile('- [ ] a\n* [x] b\n', 'notes.md'), msg(2), 'no heading')
})

test('a titled checklist stays one to-do', () => {
  const steps = parseTodoFile('# Fix login\n\n- [ ] Reproduce\n- [ ] Patch\n- [ ] Test\n', 'fix-login.md')
  assert.equal(typeof steps, 'object')
  assert.equal((steps as FileTodo).title, 'Fix login')
  const fronted = parseTodoFile('---\ntitle: Fix login\n---\n\n- [ ] a\n- [ ] b\n- [ ] c\n', 'todo.md')
  assert.equal(typeof fronted, 'object')
})

test('ignoreList matches names, case, comments and prefixes', () => {
  const ignored = ignoreList('# split already\nTODO.md\n\n  plan.md  \ndraft-*\n')
  assert.ok(ignored('todo.md'))
  assert.ok(ignored('PLAN.md'))
  assert.ok(ignored('Draft-one.md'))
  assert.ok(!ignored('# split already'))
  assert.ok(!ignored('work.md'))
  assert.ok(!ignored('todo.md.bak'))
  assert.ok(!ignoreList(null)('todo.md'))
})

test('a file holding tasks is reported with their count, and the count survives storage', () => {
  const dir = '/repo/web/todos'
  const text = '# Tasks\n\n## Doing\n- [ ] Migrate DB\n\n## Later\n- [ ] Dark mode\n- [x] Ship v1\n'
  const merged = mergeFiles([], [{ path: `${dir}/TODO.md`, project: 'web', text }], [dir], {}, T0, () => 'n')
  assert.deepEqual(merged.summary.errors, [{ file: `${dir}/TODO.md`, error: msg(3), tasks: 3 }])
  const broken = mergeFiles([], [{ path: `${dir}/b.md`, project: 'web', text: '---\ntitle: x\nstatus: whenever\n---\n' }], [dir], {}, T0, () => 'n')
  assert.equal('tasks' in broken.summary.errors[0], false, 'only files holding tasks carry a count')
  const stored = parseFolderStatuses({
    web: { state: 'ok', files: 0, at: 1, problems: [{ file: 'TODO.md', error: msg(3), tasks: 3 }, { file: 'b.md', error: 'bad', tasks: 'many' }] }
  })
  assert.deepEqual(stored.web.problems, [{ file: 'TODO.md', error: msg(3), level: 'error', tasks: 3 }, { file: 'b.md', error: 'bad', level: 'error' }])
})

test('list files: opting in keeps the rest of the file, and new to-dos go to todo-list.md, else the first by name', () => {
  assert.equal(markList('# Tasks\n- [ ] a\n'), '---\ndandori: list\n---\n\n# Tasks\n- [ ] a\n')
  assert.equal(markList('---\nowner: sam\n---\n- [ ] a\n'), '---\ndandori: list\nowner: sam\n---\n- [ ] a\n')
  assert.equal(markList('---\r\nowner: sam\r\n---\r\n'), '---\r\ndandori: list\r\nowner: sam\r\n---\r\n')
  assert.equal(markList('---\nno closing line\n'), '---\ndandori: list\n---\n\n---\nno closing line\n')
  assert.equal(pickList(['plan.md']), 'plan.md')
  assert.equal(pickList(['b.md', 'TODO-LIST.md', 'a.md']), 'TODO-LIST.md')
  assert.equal(pickList(['b.md', 'a.md']), 'a.md')
  assert.equal(pickList([]), null)

  const file = '/repo/web/todos/plan.md'
  const a = todo({ id: 'a', ref: 'WEB-1' })
  const b = todo({ id: 'b', ref: 'WEB-2' })
  const synced = { '/repo/web/todos/WEB-1.md': { id: 'a', hash: 'old', project: 'web' } }
  const plan = planWrites([a, b], folders, synced, new Set(), new Map([['/repo/web/todos', file]]))
  assert.deepEqual(plan.write.map((w) => [w.path, w.text === '']), [['/repo/web/todos/WEB-1.md', false], [listPath(file, 'WEB-2'), true]])
})

test('list items: the list wins where it changed, notes and dates included, and an item without a record finds its to-do by address', () => {
  const dir = '/repo/web/todos'
  const file = `${dir}/todo-list.md`
  const item = (title: string): string => `---\nref: WEB-1\ntitle: ${title}\nstatus: ready\n---\n`
  const local = todo({ id: 'a1', notes: 'from Dandori', createdAt: T0, updatedAt: T0 + 5 })
  const at = { path: listPath(file, 'WEB-1'), project: 'web' }
  const first = mergeFiles([local], [{ ...at, text: item('Fix login on Safari') }], [dir], {}, T0 + 10, () => 'new')
  // No record says what Dandori had when the list was last read, so what the list replaces is saved beside it.
  const { kept, ...counts } = first.summary
  assert.deepEqual(counts, { added: 0, updated: 1, removed: 0, errors: [] })
  assert.equal(first.copies.length, 1)
  assert.match(first.copies[0].text, /title: Fix login\n/)
  assert.match(kept?.[0].note ?? '', /the file replaced: title "Fix login"\. Dandori's version is saved in _WEB-1-/)
  assert.deepEqual(
    first.todos.map((t) => [t.id, t.title, t.notes, t.createdAt, t.updatedAt]),
    [['a1', 'Fix login on Safari', 'from Dandori', T0, T0 + 10]]
  )
  const again = mergeFiles(first.todos, [{ ...at, text: item('Fix login on Safari') }], [dir], first.synced, T0 + 20, () => 'new')
  assert.equal(again.summary.updated, 0)
  // Connecting rewrites nothing: Dandori's notes go into the list with its next edit there. A notes-only change is a change; the completion time within its day is not.
  assert.deepEqual(planWrites(again.todos, folders, again.synced, new Set()).write, [])
  const withNotes = mergeFiles(again.todos, [{ ...at, text: `${item('Fix login on Safari')}\n## Notes\n\nfrom Dandori\n` }], [dir], again.synced, T0 + 25, () => 'new')
  assert.equal(withNotes.summary.updated, 0)
  assert.deepEqual(planWrites(withNotes.todos, folders, withNotes.synced, new Set()).write, [])
  assert.deepEqual(planWrites([{ ...withNotes.todos[0], notes: 'more', updatedAt: T0 + 30 }], folders, withNotes.synced, new Set()).write.map((w) => w.path), [at.path])
  const done = { ...withNotes.todos[0], status: 'done' as const, doneAt: Date.parse('2026-12-01T15:30:00.000Z') }
  const doneText = `---\nref: WEB-1\ntitle: Fix login on Safari\nstatus: done\ncompleted: 2026-12-01\n---\n\n## Notes\n\nfrom Dandori\n`
  const doneRead = mergeFiles([done], [{ ...at, text: doneText }], [dir], withNotes.synced, T0 + 35, () => 'new')
  assert.equal(doneRead.todos[0].doneAt, done.doneAt, 'the same day keeps the exact time')
  assert.deepEqual(planWrites(doneRead.todos, folders, doneRead.synced, new Set()).write, [])
  const redated = mergeFiles(doneRead.todos, [{ ...at, text: doneText.replace('2026-12-01', '2026-11-30') }], [dir], doneRead.synced, T0 + 40, () => 'new')
  assert.equal(redated.todos[0].doneAt, Date.parse('2026-11-30T00:00:00'))
  assert.equal(redated.todos[0].notes, 'from Dandori')
  const edited = planWrites([{ ...again.todos[0], title: 'Dandori title' }], folders, again.synced, new Set()).write
  assert.deepEqual(edited.map((w) => [w.path, w.text]), [[at.path, '']])

  // Both changed: a list has no `updated`, so the list wins.
  const both = mergeFiles([{ ...again.todos[0], title: 'Dandori title', updatedAt: T0 + 40 }], [{ ...at, text: item('List title') }], [dir], again.synced, T0 + 50, () => 'new')
  assert.equal(both.todos[0].title, 'List title')

  // A list with lines that do not read keeps its missing items; otherwise a missing item is a removed to-do.
  assert.equal(mergeFiles(again.todos, [], [dir], again.synced, T0, () => 'new', new Set(), new Set([file])).summary.removed, 0)
  assert.equal(mergeFiles(again.todos, [], [dir], again.synced, T0, () => 'new').summary.removed, 1)

  const orphan = { path: listPath(file, 'WEB-2'), project: 'web', text: '---\nref: WEB-2\ntitle: Child\nparent: WEB-99\nstatus: ready\n---\n' }
  assert.deepEqual(mergeFiles([], [orphan], [dir], {}, T0, () => 'c').summary.errors, [
    { file, error: 'WEB-2: parent WEB-99: no to-do has that address' }
  ])
})

test('a protected list item stays with its record while its line does not read, and goes once the line is gone', () => {
  const dir = '/repo/web/todos'
  const path = listPath(`${dir}/todo-list.md`, 'WEB-1')
  const read = mergeFiles([], [{ path, project: 'web', text: '---\nref: WEB-1\ntitle: Fix login\nstatus: ready\n---\n' }], [dir], {}, T0, () => 'a1')
  assert.equal(read.todos.length, 1)
  // Its line became `- [] WEB-1 Fix login`: not read, its address on an error line.
  const kept = mergeFiles(read.todos, [], [dir], read.synced, T0 + 10, () => 'x', new Set(), new Set(), new Set([path]))
  assert.equal(kept.summary.removed, 0)
  assert.deepEqual(kept.todos, read.todos)
  assert.deepEqual(kept.synced, read.synced)
  const gone = mergeFiles(kept.todos, [], [dir], kept.synced, T0 + 20, () => 'x')
  assert.equal(gone.summary.removed, 1)
  assert.deepEqual(gone.todos, [])
  // Only who it was stays, for a line that comes back.
  assert.deepEqual(Object.keys(gone.synced), [`gone:${dir}/todo-list.md#WEB-1`])
})

test('a file read without a record finds its to-do by id, then by address, and moves it into the project', () => {
  const dir = '/repo/web/todos'
  const text = '---\nref: WEB-1\ntitle: Fix login\nstatus: ready\n---\n'
  const loose = todo({ id: 'a1', project: null })
  const first = mergeFiles([loose], [{ path: `${dir}/fix-login.md`, project: 'web', text }], [dir], {}, T0, () => 'new')
  assert.deepEqual([first.summary.added, first.todos.length], [0, 1])
  assert.deepEqual([first.todos[0].id, first.todos[0].project], ['a1', 'web'])
  // Read again with its record: still one.
  const again = mergeFiles(first.todos, [{ path: `${dir}/fix-login.md`, project: 'web', text }], [dir], first.synced, T0 + 10, () => 'newer')
  assert.deepEqual([again.summary.added, again.todos.length], [0, 1])

  // By id alone, without an address in the file.
  const byId = mergeFiles([loose], [{ path: `${dir}/a1.md`, project: 'web', text: '---\nid: a1\ntitle: Fix login\n---\n' }], [dir], {}, T0, () => 'new')
  // Without a record, a file older than its to-do is not read: it is held, so it never moves the to-do back.
  assert.deepEqual([byId.summary.added, byId.todos.map((t) => [t.id, t.project])], [0, [['a1', null]]])
  assert.equal(byId.synced[`${dir}/a1.md`].left, true)

  // A to-do in another project does not give its address away.
  const other = todo({ id: 'b2', project: 'api' })
  const unmatched = mergeFiles([other], [{ path: `${dir}/fix-login.md`, project: 'web', text }], [dir], {}, T0, () => 'new')
  assert.equal(unmatched.summary.added, 1)
  assert.deepEqual(unmatched.todos.map((t) => [t.id, t.project]), [['b2', 'api'], ['new', 'web']])
})

test('conflicts read back with the edit that was not written; malformed ones are dropped', () => {
  const mine = { ...fileFields(todo({ id: 'a1', title: 'Mine', status: 'done', doneAt: T0 + 5 })), parent: 'WEB-9', extra: 'owner: sam' }
  const read = parseConflicts({
    a1: { file: '/repo/web/todos/todo-list.md#WEB-1', mine, at: T0 },
    b2: { file: '/repo/web/todos/WEB-2.md', mine: { title: 'no id' }, at: T0 },
    c3: { file: '', mine, at: T0 },
    d4: { file: 'x.md', mine, at: 'later' }
  })
  assert.deepEqual(read, { a1: { file: '/repo/web/todos/todo-list.md#WEB-1', mine, at: T0 } })
  assert.deepEqual(parseConflicts(null), {})
  assert.deepEqual(parseConflicts([]), {})
})

test('a conflict reads back with the fields its edit changed; unknown names are dropped', () => {
  const mine = fileFields(todo({ id: 'a1', priority: 'low' }))
  const read = parseConflicts({ a1: { file: 'x.md', mine, at: T0, fields: ['priority', 'owner', 'priority'] }, b2: { file: 'y.md', mine, at: T0, fields: 'all' } })
  assert.deepEqual(read.a1.fields, ['priority'])
  assert.equal('fields' in read.b2, false, 'not a list: every field')
})

test('applyMine takes the edit’s fields and keeps address, parent, place and sessions', () => {
  const local = todo({ id: 'a1', ref: 'WEB-1', title: 'File title', parentId: 'p', order: 3, notes: 'file notes' })
  const mine = fileFields(todo({ id: 'a1', ref: 'WEB-7', title: 'Mine', status: 'done', priority: 'high', tags: ['ui'], notes: 'my notes', doneAt: T0 + 5 }))
  const applied = applyMine(local, mine, T0 + 100)
  assert.deepEqual(applied, { ...local, title: 'Mine', status: 'done', priority: 'high', tags: ['ui'], notes: 'my notes', doneAt: T0 + 5, updatedAt: T0 + 100 })
  assert.equal(applyMine(local, { ...mine, doneAt: null }, T0 + 100).doneAt, T0 + 100, 'done without a date is done now')
  assert.equal(applyMine({ ...local, status: 'done', doneAt: T0 }, { ...mine, status: 'ready', doneAt: null }, T0 + 100).doneAt, null)
})

test('applyMine with the edited fields keeps a change the file made to another field', () => {
  const local = todo({ id: 'a1', ref: 'EEL-1', title: 'Fix login on Safari 17', priority: 'high' })
  const mine = fileFields(todo({ id: 'a1', ref: 'EEL-1', title: 'Fix login on Safari', priority: 'low' }))
  assert.deepEqual(applyMine(local, mine, T0 + 100, ['priority']), { ...local, priority: 'low', updatedAt: T0 + 100 })
  const done = applyMine(local, { ...mine, status: 'done', doneAt: T0 + 5 }, T0 + 100, ['status'])
  assert.deepEqual([done.title, done.priority, done.status, done.doneAt], ['Fix login on Safari 17', 'high', 'done', T0 + 5])
})

test('writeRefusal tells a changed file from one that does not parse or holds another to-do; a gone one may be written', () => {
  const a = fileFields(todo({ id: 'a', title: 'Mine', updatedAt: T0 + 10 }))
  const rec = { id: 'a', hash: fileHash(fileFields(todo({ id: 'a' }))), project: 'web' }
  assert.equal(writeRefusal(null, a, undefined), null)
  assert.equal(writeRefusal(null, a, rec), null)
  assert.equal(writeRefusal(serializeTodo(todo({ id: 'a' })), a, rec), null)
  assert.equal(writeRefusal(serializeTodo(todo({ id: 'a', title: 'Pulled', updatedAt: T0 + 20 })), a, rec), 'changed')
  assert.equal(writeRefusal(serializeTodo(todo({ id: 'a', title: 'Older', updatedAt: T0 + 5 })), a, rec), 'changed', 'its updated does not matter')
  assert.equal(writeRefusal('---\ntitle: half\nstatus: soon\n---\n', a, rec), 'unparseable')
  assert.equal(writeRefusal(serializeTodo(todo({ id: 'other' })), a, rec), 'other')
})

test('waits round-trip as waiting_for, blocked_by (the address) and until, written only while set', () => {
  const t = fileFields(todo({ wait: { for: 'Sam: the go', by: 'WEB-2', until: '2026-12-20T09:00:00.000Z' } }))
  const text = serializeTodo(t)
  assert.match(text, /^completed:\nwaiting_for: "Sam: the go"\nblocked_by: WEB-2\nuntil: 2026-12-20T09:00:00.000Z\n---$/m)
  assert.deepEqual(parseTodoFile(text), t)
  for (const wait of [{ for: 'Sam' }, { by: 'WEB-2' }, { until: '2026-12-20T09:00:00.000Z' }]) {
    const one = fileFields(todo({ wait }))
    assert.deepEqual(parseTodoFile(serializeTodo(one)), one, JSON.stringify(wait))
  }
  // A file without the keys reads and writes back byte for byte, and hashes as before.
  const plain = serializeTodo(fileFields(todo({})))
  assert.ok(!/waiting_for|blocked_by|until/.test(plain))
  assert.equal(serializeTodo(parseTodoFile(plain) as FileTodo), plain)
  assert.equal(fileHash(fileFields(todo({}))), fileHash({ ...fileFields(todo({})), wait: undefined }))
  // Hand-written: an id as blocked_by, empty keys, a bad time.
  const hand = parseTodoFile('---\ntitle: T\nwaiting_for:\nblocked_by: a1-xyz\n---\n') as FileTodo
  assert.deepEqual(hand.wait, { by: 'a1-xyz' })
  assert.equal('wait' in (parseTodoFile('---\ntitle: T\nwaiting_for: null\nuntil:\n---\n') as FileTodo), false)
  // An until that is not an ISO date stays an unknown key, as before waits existed: no read error, no wait.
  const soon = parseTodoFile('---\ntitle: T\nuntil: soon\n---\n') as FileTodo
  assert.equal(typeof soon, 'object')
  assert.equal('wait' in soon, false)
  assert.equal(soon.extra, 'until: soon')
})

test('old files with until, waiting_for and blocked_by keys read without error', () => {
  const sprint = parseTodoFile('---\ntitle: Old\nstatus: ready\nuntil: next sprint\nowner: sam\n---\nBody\n') as FileTodo
  assert.equal(typeof sprint, 'object', String(sprint))
  assert.equal('wait' in sprint, false)
  assert.equal(sprint.extra, 'until: next sprint\nowner: sam')
  assert.equal(sprint.description, 'Body')
  for (const bad of ['2026-12-20 junk', '2026-02-30', 'Friday']) {
    const f = parseTodoFile(`---\ntitle: T\nuntil: ${bad}\n---\n`) as FileTodo
    assert.equal(typeof f, 'object', bad)
    assert.equal(f.extra, `until: ${bad}`)
  }
  const old = parseTodoFile('---\ntitle: Old\nwaiting_for: the vendor\nblocked_by: API-3\nuntil: 2026-12-20\n---\n') as FileTodo
  assert.deepEqual(old.wait, { for: 'the vendor', by: 'API-3', until: new Date(2026, 11, 20).toISOString() }, 'a date alone: local midnight')
  assert.equal(old.extra, undefined)
})

test('a set wait part wins over the same key left in a record’s unknown lines: the key is written once', () => {
  const a = todo({ id: 'a', ref: 'WEB-1', wait: { for: 'Sam', until: '2026-12-20T09:00:00.000Z' } })
  const path = '/repo/web/todos/WEB-1.md'
  const extra = 'until: next sprint\nowner: sam\nwaiting_for: someone\n  more\nblocked_by: WEB-9'
  const plan = planWrites([a], folders, { [path]: { id: 'a', hash: 'old', project: 'web', extra } }, new Set())
  const text = plan.write[0].text
  assert.equal(text.match(/^until:/gm)?.length, 1)
  assert.equal(text.match(/^waiting_for:/gm)?.length, 1)
  assert.match(text, /^until: 2026-12-20T09:00:00.000Z$/m)
  assert.match(text, /^waiting_for: Sam$/m)
  assert.ok(!/^ {2}more$/m.test(text))
  // Parts not set keep their old line: blocked_by stays as it was.
  assert.match(text, /^owner: sam\nblocked_by: WEB-9$/m)
  assert.equal(plan.write[0].record.extra, 'owner: sam\nblocked_by: WEB-9')
  const back = parseTodoFile(text) as FileTodo
  assert.deepEqual(back.wait, { for: 'Sam', by: 'WEB-9', until: '2026-12-20T09:00:00.000Z' })
  // No wait: the old lines are written as they were.
  const none = planWrites([todo({ id: 'a', ref: 'WEB-1' })], folders, { [path]: { id: 'a', hash: 'old', project: 'web', extra: 'until: next sprint' } }, new Set())
  assert.match(none.write[0].text, /^until: next sprint$/m)
})

test('a release does not overwrite a file edited since with a newer updated', () => {
  const NOW = T0 + 100_000
  const waiting = todo({ id: 'a', updatedAt: T0, wait: { until: new Date(T0 + 1000).toISOString() } })
  const rec = { id: 'a', hash: fileHash(fileFields(waiting)), project: 'web' }
  // Edited by hand after T0, before the release, with its updated bumped; not yet refreshed.
  const edited = serializeTodo(fileFields({ ...waiting, title: 'Edited by hand', updatedAt: T0 + 50_000 }))
  const released = releaseWaits([waiting], NOW)![0]
  assert.equal('wait' in released, false)
  const plan = planWrites([released], folders, { '/repo/web/todos/WEB-1.md': rec }, new Set())
  assert.equal(plan.write.length, 1, 'the release still rewrites the file once')
  assert.ok(!shouldWrite(edited, fileFields(released), rec), 'the edit is kept')
})

test('a done blocker in a file is no error; the next save drops it', () => {
  const dir = '/repo/web/todos'
  const files = [
    { path: `${dir}/a.md`, project: 'web', text: '---\nref: WEB-1\ntitle: Done one\nstatus: done\n---\n' },
    { path: `${dir}/b.md`, project: 'web', text: '---\nref: WEB-2\ntitle: Waiter\nblocked_by: WEB-1\n---\n' }
  ]
  let n = 0
  const merged = mergeFiles([], files, [dir], {}, T0, () => `n${++n}`)
  assert.deepEqual(merged.summary.errors, [])
  const waiter = merged.todos.find((t) => t.title === 'Waiter')!
  assert.deepEqual(waiter.wait, { by: 'n1' })
  const saved = releaseWaits(merged.todos, T0)!
  assert.equal('wait' in saved.find((t) => t.id === waiter.id)!, false)
})

test('a file holds the blocker’s address; Refresh resolves it, reports an unknown one or a loop, and a file without wait clears it', () => {
  const dir = '/repo/web/todos'
  const blocker = todo({ id: 'b', ref: 'WEB-1', title: 'Blocker' })
  const waiter = todo({ id: 'w', ref: 'WEB-2', title: 'Waiter', wait: { for: 'Sam', by: 'b' } })
  const plan = planWrites([blocker, waiter], folders, {}, new Set())
  const text = plan.write.find((w) => w.todo.id === 'w')!.text
  assert.match(text, /^waiting_for: Sam\nblocked_by: WEB-1$/m)
  const synced = Object.fromEntries(plan.write.map((w) => [w.path, w.record]))
  const same = mergeFiles([blocker, waiter], plan.write.map((w) => ({ path: w.path, project: 'web', text: w.text })), [dir], synced, T0, () => 'n')
  assert.deepEqual(same.summary, { added: 0, updated: 0, removed: 0, errors: [] })
  assert.deepEqual(same.todos, [blocker, waiter])

  const files = [
    { path: `${dir}/a.md`, project: 'web', text: '---\ntitle: By address\nblocked_by: web-1\n---\n' },
    { path: `${dir}/b.md`, project: 'web', text: '---\ntitle: By id\nwaiting_for: Sam\nblocked_by: b\n---\n' },
    { path: `${dir}/c.md`, project: 'web', text: '---\ntitle: Lost\nwaiting_for: Sam\nblocked_by: WEB-99\n---\n' },
    { path: `${dir}/d.md`, project: 'web', text: '---\nref: WEB-5\ntitle: Loop one\nblocked_by: WEB-6\n---\n' },
    { path: `${dir}/e.md`, project: 'web', text: '---\nref: WEB-6\ntitle: Loop two\nblocked_by: WEB-5\n---\n' }
  ]
  let n = 0
  const merged = mergeFiles([blocker], files, [dir], {}, T0, () => `n${++n}`)
  assert.deepEqual(
    merged.todos.map((t) => [t.title, t.wait ?? null]),
    [
      ['Blocker', null],
      ['By address', { by: 'b' }],
      ['By id', { for: 'Sam', by: 'b' }],
      ['Lost', { for: 'Sam' }],
      ['Loop one', null],
      ['Loop two', { by: 'n4' }]
    ]
  )
  assert.deepEqual(merged.summary.errors.map((e) => e.file), [`${dir}/c.md`, `${dir}/d.md`])
  assert.match(merged.summary.errors[0].error, /WEB-99/)
  assert.match(merged.summary.errors[1].error, /loop/)

  // The file lost its wait keys by hand (Dandori did not change the to-do): the wait goes.
  const path = plan.write.find((w) => w.todo.id === 'w')!.path
  const bare = serializeTodo({ ...fileFields(waiter), wait: undefined })
  const cleared = mergeFiles([blocker, waiter], [{ path, project: 'web', text: bare }], [dir], synced, T0 + 5, () => 'n')
  assert.equal('wait' in cleared.todos.find((t) => t.id === 'w')!, false)
})

test('done_by round-trips after completed, written only while set, read only on a done to-do', () => {
  const t = fileFields(todo({ status: 'done', doneAt: T0 + 5, doneBy: 'Claude Code' }))
  const text = serializeTodo(t)
  assert.match(text, /^completed: 2026-12-01T10:00:00.005Z\ndone_by: Claude Code\n---$/m)
  assert.deepEqual(parseTodoFile(text), t)
  assert.match(serializeTodo({ ...t, doneBy: 'Sam: me' }), /^done_by: "Sam: me"$/m)
  // Without it: no key, and the file reads back byte for byte.
  const plain = serializeTodo(fileFields(todo({ status: 'done', doneAt: T0 })))
  assert.ok(!/done_by/.test(plain))
  assert.equal(serializeTodo(parseTodoFile(plain) as FileTodo), plain)
  // Hand-written: empty, or on an open to-do: no doneBy, and the key is not kept as unknown.
  const empty = parseTodoFile('---\ntitle: T\nstatus: done\ndone_by:\n---\n') as FileTodo
  assert.equal('doneBy' in empty, false)
  const open = parseTodoFile('---\ntitle: T\nstatus: ready\ndone_by: Claude\n---\n') as FileTodo
  assert.equal('doneBy' in open, false)
  assert.equal(open.extra, undefined)
})

test('refresh: a file reopened by hand clears doneBy; one ticked with done_by sets it; the key is written once', () => {
  const dir = '/repo/web/todos'
  const a = todo({ id: 'a', ref: 'WEB-1', status: 'done', doneAt: T0, doneBy: 'Claude' })
  const b = todo({ id: 'b', ref: 'WEB-2' })
  const synced = parseSynced({
    [`${dir}/WEB-1.md`]: { id: 'a', hash: fileHash(fileFields(a)), project: 'web' },
    [`${dir}/WEB-2.md`]: { id: 'b', hash: fileHash(fileFields(b)), project: 'web' }
  })
  const files = [
    { path: `${dir}/WEB-1.md`, project: 'web', text: serializeTodo(fileFields({ ...a, status: 'ready', doneAt: null, doneBy: undefined })) },
    { path: `${dir}/WEB-2.md`, project: 'web', text: serializeTodo(fileFields({ ...b, status: 'done', doneAt: T0 + 1, doneBy: 'Codex' })) }
  ]
  const merged = mergeFiles([a, b], files, [dir], synced, T0 + 100, () => 'n')
  assert.equal('doneBy' in merged.todos[0], false)
  assert.equal(merged.todos[1].doneBy, 'Codex')
  // An old unknown done_by line in a record's extra gives way to the field.
  const plan = planWrites([a], folders, { [`${dir}/WEB-1.md`]: { id: 'a', hash: 'old', project: 'web', extra: 'done_by: someone\nowner: sam' } }, new Set())
  assert.equal(plan.write[0].text.match(/^done_by:/gm)?.length, 1)
  assert.match(plan.write[0].text, /^done_by: Claude$/m)
  assert.equal(plan.write[0].record.extra, 'owner: sam')
})

test('a code folder stays in Orca: not written to the file, and kept when the file wins a merge', () => {
  const dir = '/repo/web/todos'
  const a = todo({ id: 'a', ref: 'WEB-1', title: 'A', codeFolder: 'C:\\Code\\web' })
  const [written] = planWrites([a], folders, {}, new Set()).write
  assert.equal(written.path, `${dir}/WEB-1.md`)
  assert.ok(!written.text.includes('codeFolder') && !written.text.includes('Code\\web'), written.text)
  assert.ok(!('codeFolder' in (parseTodoFile(written.text) as object)))
  const synced = { [written.path]: written.record }
  const changed = serializeTodo({ ...todo({ id: 'a', ref: 'WEB-1', title: 'A edited elsewhere' }), updatedAt: T0 + 5 })
  const merged = mergeFiles([a], [{ path: written.path, project: 'Web', text: changed }], [dir], synced, T0 + 100, () => 'n1')
  const [after] = merged.todos
  assert.equal(after.title, 'A edited elsewhere', 'the file won')
  assert.equal(after.codeFolder, 'C:\\Code\\web')
})

test('front matter after blank lines or a BOM is still front matter', () => {
  const body = '---\nid: a\ntitle: Real title\nstatus: doing\n---\nbody'
  for (const lead of ['\n', '\n\n', '   \n', '\uFEFF', '\uFEFF\n', '\r\n']) {
    const read = parseTodoFile(lead + body, 'p-3.md') as FileTodo
    assert.equal(read.title, 'Real title', JSON.stringify(lead))
    assert.equal(read.id, 'a')
    assert.equal(read.status, 'doing')
    assert.equal(read.description, 'body')
  }
})

test('front matter that formatters wrap: next-line values, block scalars, wrapped flow lists', () => {
  const t = (front: string) => parseTodoFile(`---\n${front}\n---\n`, 'f.md') as FileTodo
  assert.equal(t('title:\n  A very long title that was wrapped').title, 'A very long title that was wrapped')
  assert.equal(t('title: A plain\n  continued title').title, 'A plain continued title')
  assert.equal(t('title: >-\n  Folded\n  title').title, 'Folded title')
  assert.equal(t('title: >\n  Folded\n  title\nstatus: doing').title, 'Folded title')
  assert.equal(t('title: |-\n  Literal\n  title').title, 'Literal\ntitle')
  assert.equal(t('title: "Quoted\n  wrapped"').title, 'Quoted wrapped')
  assert.deepEqual(t('title: x\nlabels:\n  [\n    alpha,\n    beta,\n  ]').tags, ['alpha', 'beta'])
  assert.deepEqual(t('title: x\nlabels: [alpha,\n  beta]').tags, ['alpha', 'beta'])
  assert.deepEqual(t('title: x\nlabels:\n  - a\n  - b').tags, ['a', 'b'])
  assert.equal(t('title: x\nstatus: doing\nlabels: []').status, 'doing')
  assert.equal(t('title: x\nmeta:\n  nested: 1').extra, 'meta:\n  nested: 1')
})

test('refresh keeps createdAt when a hand-edited file has no dates, and a done file without dates is done now', () => {
  const dir = '/repo/web/todos'
  const path = `${dir}/fix.md`
  let n = 0
  const first = mergeFiles([], [{ path, project: 'Web', text: '---\ntitle: Fix login\n---\n' }], [dir], {}, T0 + 5000, () => `n${++n}`)
  assert.equal(first.todos[0].createdAt, T0 + 5000)
  const edited = mergeFiles(first.todos, [{ path, project: 'Web', text: '---\ntitle: Fix login page\n---\n' }], [dir], first.synced, T0 + 9000, () => `n${++n}`)
  assert.equal(edited.todos[0].title, 'Fix login page')
  assert.equal(edited.todos[0].createdAt, T0 + 5000)
  assert.ok(!serializeTodo(fileFields(edited.todos[0])).includes('1970'))
  const done = mergeFiles([], [{ path: `${dir}/old.md`, project: 'Web', text: '---\ntitle: Old thing\nstatus: done\n---\n' }], [dir], {}, T0 + 5000, () => `n${++n}`)
  assert.equal(done.todos[0].createdAt, T0 + 5000)
  assert.equal(done.todos[0].doneAt, T0 + 5000)
  // An existing to-do set to done by hand without dates: done now, not in 1970.
  const open = mergeFiles([], [{ path, project: 'Web', text: '---\ntitle: T\n---\n' }], [dir], {}, T0 + 5000, () => `n${++n}`)
  const closed = mergeFiles(open.todos, [{ path, project: 'Web', text: '---\ntitle: T\nstatus: done\n---\n' }], [dir], open.synced, T0 + 9000, () => `n${++n}`)
  assert.equal(closed.todos[0].status, 'done')
  assert.equal(closed.todos[0].createdAt, T0 + 5000)
  assert.ok((closed.todos[0].doneAt ?? 0) >= T0 + 5000)
})

test('U+2028 and U+2029 in a title or label round-trip', () => {
  const t = todo({ title: 'x\u2028y\u2029z', tags: ['a\u2028b'], links: [] })
  const text = serializeTodo(fileFields(t))
  const read = parseTodoFile(text)
  assert.ok(typeof read !== 'string', String(read))
  const back = read as FileTodo
  assert.equal(back.title, 'x\u2028y\u2029z')
  assert.deepEqual(back.tags, ['a\u2028b'])
})

test('refresh clears the parent of a child whose parent file is gone', () => {
  const dir = '/repo/web/todos'
  const parent = todo({ id: 'p', ref: 'WEB-1', title: 'Parent' })
  const child = todo({ id: 'c', ref: 'WEB-2', title: 'Child', parentId: 'p' })
  const plan = planWrites([parent, child], folders, {}, new Set())
  const synced = Object.fromEntries(plan.write.map((w) => [w.path, w.record]))
  const files = plan.write.filter((w) => w.todo.id === 'c').map((w) => ({ path: w.path, project: 'web', text: w.text }))
  const merged = mergeFiles([parent, child], files, [dir], synced, T0, () => 'n')
  assert.equal(merged.summary.removed, 1)
  assert.deepEqual(merged.todos.map((t) => [t.id, t.parentId]), [['c', null]])
})

test('a rule after blank lines is front matter only when it holds a known key', () => {
  const prose = parseTodoFile('\n---\nSome prose: here\nmore text\n---\nafter', 'notes.md') as FileTodo
  assert.equal(prose.title, 'Notes')
  assert.equal(prose.description, '---\nSome prose: here\nmore text\n---\nafter')
  const rules = parseTodoFile('\n\n---\nwhy: because\nowner: sam\n---\nafter', 'notes.md') as FileTodo
  assert.equal(rules.description, '---\nwhy: because\nowner: sam\n---\nafter')
  const open = parseTodoFile('\n---\nSome prose\nand more', 'notes.md') as FileTodo
  assert.equal(open.description, '---\nSome prose\nand more')
  // A BOM and blank lines before a real front matter still read it.
  const real = parseTodoFile('\uFEFF\n\n---\nowner: sam\nTitle: Real\n---\nbody', 'notes.md') as FileTodo
  assert.equal(real.title, 'Real')
  assert.equal(real.extra, 'owner: sam')
  assert.equal(real.description, 'body')
  // On the first line the rule is always front matter, as before.
  const first = parseTodoFile('---\nSome prose: here\n---\nafter', 'notes.md') as FileTodo
  assert.equal(first.description, 'after')
  assert.equal(parseTodoFile('---\nSome prose', 'notes.md'), 'missing the --- line that closes the frontmatter')
})

test('an indented line that is a key, or follows a closed quoted value, is not joined into the value above', () => {
  const t = (front: string) => parseTodoFile(`---\n${front}\n---\n`, 'f.md') as FileTodo
  const swallowed = t('title: X\n  status: doing')
  assert.equal(swallowed.title, 'X')
  assert.equal(swallowed.extra, undefined)
  assert.equal(t('title: X\n  status: doing\n  more text').title, 'X more text')
  assert.equal(t('title: "Fix"\n  more').title, 'Fix')
  assert.equal(t("title: 'Fix'\n  more").title, 'Fix')
  assert.equal(typeof parseTodoFile('---\ntitle: "Fix"\n  more\n---\n', 'f.md'), 'object')
  // A value on the next line is the value, even when it reads like a key.
  assert.equal(t('title:\n  Fix: the bug').title, 'Fix: the bug')
  assert.equal(t('title:\n  Fix: the\n  bug').title, 'Fix: the bug')
  // Inside a block scalar or wrapped quoted text, everything indented is content.
  assert.equal(t('title: >-\n  Fix: the\n  bug: now').title, 'Fix: the bug: now')
  assert.equal(t('title: |-\n  Fix: the\n  bug: now').title, 'Fix: the\nbug: now')
  assert.equal(t('title: "Fix\n  the: bug"').title, 'Fix the: bug')
  assert.equal(t("title: 'Fix\n  the: bug'").title, 'Fix the: bug')
  assert.deepEqual(t('title: x\nlabels: [alpha,\n  beta]').tags, ['alpha', 'beta'])
  assert.deepEqual(t('title: x\nlabels:\n  [\n    alpha,\n    beta,\n  ]').tags, ['alpha', 'beta'])
})

test('front matter keys named like Object.prototype members read and round-trip', () => {
  const text = '---\ntitle: Real\nconstructor:\n  - x\n__proto__: y\ntoString:\n  - z\nhasOwnProperty: w\nstatus: doing\n---\nbody'
  const read = parseTodoFile(text, 'p.md')
  assert.ok(typeof read !== 'string', String(read))
  const todo = read as FileTodo
  assert.equal(todo.title, 'Real')
  assert.equal(todo.status, 'doing')
  assert.equal(todo.description, 'body')
  assert.equal(todo.extra, 'constructor:\n  - x\n__proto__: y\ntoString:\n  - z\nhasOwnProperty: w')
  const again = parseTodoFile(serializeTodo(todo), 'p.md') as FileTodo
  assert.equal(again.extra, todo.extra)
})

test('a list item holding U+2028 reads, and a comment line under a value is dropped', () => {
  const t = (front: string) => parseTodoFile(`---\n${front}\n---\n`, 'f.md') as FileTodo
  assert.deepEqual(t('title: x\nlabels:\n  - a\u2028b').tags, ['a\u2028b'])
  assert.deepEqual(t('title: x\nlabels:\n- a\u2028b').tags, ['a\u2028b'])
  assert.equal(t('title: x\n  # c').title, 'x')
  assert.equal(t('title: x\n  # c\n  y').title, 'x y')
})

test('H1-7: a closing --- with trailing space reads', () => {
  const t = parseTodoFile('---\ntitle: x\n---  \nbody\n', 'f.md') as FileTodo
  assert.equal(t.title, 'x')
  assert.equal(t.description, 'body')
})

test('H1-7: an indented --- inside a value block does not close the front matter', () => {
  const t = parseTodoFile('---\ntitle: x\nnote: |\n  ---\n  more\n---\nbody\n', 'f.md') as FileTodo
  assert.equal(t.extra, 'note: |\n  ---\n  more')
  assert.equal(t.description, 'body')
  const trailing = parseTodoFile('---\ntitle: x\nnote: |\n  ---\n  more\n---  \nbody\n', 'f.md') as FileTodo
  assert.equal(trailing.extra, 'note: |\n  ---\n  more')
  assert.equal(trailing.description, 'body')
  assert.equal((parseTodoFile('---\ntitle: x\n---\t\nbody\n', 'f.md') as FileTodo).description, 'body')
})

test('H1-8: an inline comment after a quoted value or a flow list reads', () => {
  const t = parseTodoFile('---\ntitle: "a b" # c\nlabels: [alpha, beta] # x\nowner: \'sam\' # y\n---\n', 'f.md') as FileTodo
  assert.equal(typeof t, 'object')
  assert.equal(t.title, 'a b')
  assert.deepEqual(t.tags, ['alpha', 'beta'])
  const q = parseTodoFile('---\ntitle: "a # b"\nlabels: ["x]", y]\n---\n', 'f.md') as FileTodo
  assert.equal(q.title, 'a # b')
  assert.deepEqual(q.tags, ['x]', 'y'])
})

test('H1-8: only a quote opens quoted text, so a plain value that repeats its first letter keeps its # text', () => {
  const t = (front: string) => parseTodoFile(`---\n${front}\n---\n`, 'f.md') as FileTodo
  assert.equal(t('title: Bug in tab B #3').title, 'Bug in tab B #3')
  assert.equal(t('title: Fix it #3').title, 'Fix it #3')
  assert.equal(t('title: x\nlabels: bob #1').tags.join('|'), 'bob #1')
  assert.deepEqual(t('title: x\nlabels: [bob #1, tit #2]').tags, ['bob #1', 'tit #2'])
  // `h` opens nothing: the whole value reaches the link check, as before comments were handled.
  assert.deepEqual(t('title: x\nlinks:\n  - https://a.dev/h #1').links, [normalizeLink('https://a.dev/h #1')])
  assert.equal(t("title: 'it''s' # c").title, "it's")
})

test('H1-6: comments, odd keys and blank lines inside a block survive a rewrite', () => {
  const t = parseTodoFile('---\ntitle: x\n# comment\ndue date: 3\nfoo: bar\nnote: |\n  a\n\n  b\nlast: 1\n---\n', 'f.md') as FileTodo
  assert.equal(t.extra, '# comment\ndue date: 3\nfoo: bar\nnote: |\n  a\n\n  b\nlast: 1')
  const again = parseTodoFile(serializeTodo(t), 'f.md') as FileTodo
  assert.equal(again.extra, t.extra)
  assert.equal((parseTodoFile('---\ntitle: x\n\nid: a\n---\n', 'f.md') as FileTodo).extra, undefined)
})

test('H1-6: a column-0 comment does not take the lines below it from the key above', () => {
  const t = (front: string) => parseTodoFile(`---\n${front}\n---\n`, 'f.md') as FileTodo
  assert.deepEqual(t('title: x\nlabels:\n# my labels\n  - bug').tags, ['bug'])
  assert.deepEqual(t('title: x\nlabels:\n# my labels\n- bug').tags, ['bug'])
  assert.deepEqual(t('title: x\nlabels:\n  - a\n# - b\n  - c').tags, ['a', 'c'])
  assert.deepEqual(t('title: x\nlinks:\n  - https://a.dev/1\n# - https://a.dev/2\n  - https://a.dev/3').links, ['https://a.dev/1', 'https://a.dev/3'])
  assert.equal(t('title:\n# c\n  Fix login').title, 'Fix login')
  assert.equal(t('title: >\n  Fix\n# c\n  login').title, 'Fix login')
  // The comment is kept on rewrite, apart from the key above it; an unknown key keeps it where it was.
  assert.equal(t('title: x\nlabels:\n# my labels\n  - bug').extra, '# my labels')
  assert.equal(t('title: x\nnote: |\n  a\n# c\n  b\nlast: 1').extra, 'note: |\n  a\n# c\n  b\nlast: 1')
  // An unknown line that is itself a key owns the indented lines below it.
  const odd = t('title: x\ndue date: 3\n  more')
  assert.equal(odd.title, 'x')
  assert.equal(odd.extra, 'due date: 3\n  more')
})

test('H1-6: a rewrite of a file with comments is the same the second time', () => {
  for (const front of [
    'title: x\n# c1\nlabels: [a]\n\n# c2\nfoo: |\n  a\n\n  b\n\n\n',
    'title: x\nlabels:\n# my labels\n  - bug',
    'title: x\nlabels:\n  - a\n# - b\n  - c\nnote: |\n  a\n# c\n  b',
    'title:\n# c\n  Fix login\n# d\ndue date: 3\n  more'
  ]) {
    const once = serializeTodo(parseTodoFile(`---\n${front}\n---\n`, 'f.md') as FileTodo)
    assert.equal(serializeTodo(parseTodoFile(once, 'f.md') as FileTodo), once, front)
  }
})

// Records are dropped on disconnect and relink, so a file can be read with no record of what became of its to-do.
const kept1 = '/repo/web/todos/WEB-1.md'

const read1 = (list: readonly Todo[], text: string, synced = {}): ReturnType<typeof mergeFiles> =>
  mergeFiles(list, [{ path: kept1, project: 'web', text }], ['/repo/web/todos'], synced, T0 + 600, () => 'n')

const typed = serializeTodo({ ...todo({ id: 'k' }), notes: 'typed in an editor' })

test('a file with no record whose to-do moved elsewhere is never deleted, and is reported until it goes', () => {
  const moved = todo({ id: 'k', ref: 'K-1', project: null, updatedAt: T0 + 100 })
  let merged = read1([moved], typed)
  // No record says whether a person edited it: the note does not claim so.
  const older = 'K-1 is in No project; this older file of it was kept and is not read. Delete it if you no longer need it'
  for (const pass of [1, 2]) {
    assert.deepEqual(merged.todos, [moved], `pass ${pass}`)
    assert.deepEqual(merged.summary.kept, [{ file: kept1, note: older }], `pass ${pass}`)
    assert.equal(unchangedFile(kept1, typed, merged.synced[kept1]), false, `pass ${pass}`)
    merged = read1(merged.todos, typed, merged.synced)
  }
  // Edited since it was kept: now it is an edited file.
  const edited = read1([moved], `${typed}more\n`, merged.synced)
  assert.equal(edited.summary.kept?.[0].note, 'K-1 moved to No project; this edited file was kept and is not read. Delete it if you no longer need it')
})

// The to-do was renamed in Dandori after the file was last written: the file is older and holds the old title.
const heldOf = (): ReturnType<typeof mergeFiles>['synced'] => read1([todo({ id: 'k', project: null, updatedAt: T0 + 100 })], typed).synced

const renamed = todo({ id: 'k', title: 'Renamed in Dandori', updatedAt: T0 + 500 })

test('a kept older file never replaces newer Dandori edits when its to-do comes back: the to-do gets a new file', () => {
  const held = heldOf()
  const merged = read1([renamed], typed, held)
  assert.deepEqual([merged.todos, merged.summary.updated], [[renamed], 0])
  assert.deepEqual(merged.synced, held, 'still kept, never written over or deleted')
  assert.deepEqual(merged.summary.kept, [{ file: kept1, note: 'WEB-1 is in web; this older file of it was kept and is not read. Delete it if you no longer need it' }])
  const plan = planWrites([renamed], folders, held, new Set([kept1]))
  assert.deepEqual([plan.write.map((w) => w.path), plan.remove], [['/repo/web/todos/WEB-1-2.md'], []])
  assert.equal(pathOf(held, 'k', '/repo/web/todos'), undefined)
})

test('a kept older file edited and newer than its returned to-do is read', () => {
  const newer = serializeTodo({ ...todo({ id: 'k', updatedAt: T0 + 900 }), notes: 'typed again' })
  const merged = read1([renamed], newer, heldOf())
  assert.deepEqual([merged.todos[0].title, merged.todos[0].notes, merged.summary.updated], ['Fix login', 'typed again', 1])
  assert.equal(merged.synced[kept1].left, undefined)
  assert.equal(merged.summary.kept?.length, 1)
  assert.match(merged.summary.kept![0].note, /^WEB-1 was read from its kept file, which replaced: title "Renamed in Dandori"\. Dandori's version is saved in _WEB-1-[0-9a-f]{8}\.md$/)
  assert.match(merged.copies[0].text, /title: Renamed in Dandori/)
})

test('a kept older file whose to-do was deleted brings it back once, without claiming an edit', () => {
  const held = heldOf()
  assert.deepEqual(planWrites([], folders, held, new Set([kept1])).remove, [kept1])
  const merged = read1([], typed, held)
  assert.deepEqual([merged.todos.map((t) => t.id), merged.summary.added], [['k'], 1])
  assert.deepEqual(merged.summary.kept, [
    { file: kept1, note: 'WEB-1 was deleted in Dandori; an older file of it, never read, was still there, so it is back. Delete it again to remove both' }
  ])
  // Read now: deleting it again removes the file.
  assert.equal(unchangedFile(kept1, typed, merged.synced[kept1]), true)
})

test('a file with no record that moved elsewhere by hand does not take its to-do with its old path', () => {
  const k = todo({ id: 'k', project: 'api' })
  const old = { '/repo/api/todos/WEB-1.md': { id: 'k', hash: fileHash(k), project: 'api' } }
  const merged = mergeFiles([k], [{ path: kept1, project: 'web', text: serializeTodo(k) }], ['/repo/web/todos', '/repo/api/todos'], old, T0 + 600, () => 'n')
  assert.deepEqual([merged.todos, merged.summary.removed], [[k], 0])
})

test('an older file with no record that differs from its to-do has its text saved first', () => {
  const merged = read1([todo({ id: 'k', title: 'Renamed in Dandori', updatedAt: T0 + 500 })], typed)
  assert.equal(merged.todos[0].title, 'Renamed in Dandori')
  assert.deepEqual(merged.copies.map((c) => c.text), [typed])
  // Once the to-do holds what the file does, the file is one Dandori has read.
  const same = read1([todo({ id: 'k', notes: 'typed in an editor' })], typed)
  assert.equal(unchangedFile(kept1, typed, same.synced[kept1]), true)
})

test('moving back onto a kept file says which newer Dandori values the file replaced', () => {
  const rec = { [kept1]: { id: 'k', hash: fileHash({ ...todo({ id: 'k' }), parent: null }), project: 'web', raw: 'stale', left: true } }
  const merged = read1([todo({ id: 'k', title: 'Renamed in Dandori later', updatedAt: T0 + 500 })], typed, rec)
  assert.deepEqual([merged.todos[0].title, merged.todos[0].notes], ['Fix login', 'typed in an editor'])
  assert.equal(merged.summary.kept?.length, 1)
  assert.match(merged.summary.kept![0].note, /^WEB-1 was read from its kept file, which replaced: title "Renamed in Dandori later"\. Dandori's version is saved in _WEB-1-[0-9a-f]{8}\.md$/)
  // Nothing changed in Dandori since the file was left: nothing to say.
  assert.equal(read1([todo({ id: 'k' })], typed, rec).summary.kept, undefined)
})

test('records of kept files outlive a disconnect; the status lists the edited files not read yet', () => {
  const synced = { '/a.md': { id: 'a', hash: 'h', project: 'web' }, '/b.md': { id: 'b', hash: 'h', project: 'web', left: true } }
  assert.deepEqual(Object.keys(dropSynced(synced, 'Web')), ['/b.md'])
  assert.deepEqual(parseFolderStatuses({ web: { state: 'ok', files: 1, problems: [], unread: ['a.md', 3], at: 1 } }).web.unread, ['a.md'])
})

test('deleting the new file of a returned to-do removes it, though a held file sits beside it', () => {
  const held = heldOf()
  const plan = planWrites([renamed], folders, held, new Set([kept1]))
  const w = plan.write[0]
  const synced = { ...held, [w.path]: w.record }
  // WEB-1-2.md is deleted by hand; only the held file remains.
  const merged = read1([renamed], typed, synced)
  assert.deepEqual([merged.todos.length, merged.summary.removed], [0, 1], JSON.stringify(merged.summary))
})

test('a file is written over only as last synced: line endings aside, with or without `raw`', () => {
  const a = todo({ id: 'a', ref: 'WEB-1', title: 'Old', updatedAt: T0 })
  const changed = todo({ id: 'a', ref: 'WEB-1', title: 'New', updatedAt: T0 + 20 })
  const text = serializeTodo({ ...a, extra: 'owner: sam' })
  const synced = { id: 'a', hash: fileHash({ ...a, parent: null }), project: 'web', extra: 'owner: sam' }
  // A record from before `raw` does not make every file look edited.
  for (const rec of [synced, { ...synced, raw: textHash(text) }]) {
    assert.ok(shouldWrite(text, changed, rec))
    assert.ok(shouldWrite(text.replace(/\n/g, '\r\n'), changed, rec))
    assert.ok(!shouldWrite(`${text}typed\n`, changed, rec), 'edited, `updated` as it was')
    assert.ok(!shouldWrite(text.replace('owner: sam', 'owner: kim'), changed, rec), 'an unknown key edited')
  }
  assert.ok(!shouldWrite(text, changed, { ...synced, raw: '' }), 'its text never reached a to-do')
  assert.ok(!shouldWrite(text, changed, undefined), 'never synced')
  assert.ok(shouldWrite(serializeTodo(changed), changed, undefined), 'holds what would be written')
})

test('a "## Notes" line inside the notes stays in the notes through the file', () => {
  const cases = ['x\n## Notes\ny', '## Notes', 'a\n\\## Notes \nb']
  for (const notes of cases) {
    const text = serializeTodo(todo({ description: 'd\n## Notes\ne', notes }) as FileTodo)
    const back = parseTodoFile(text) as FileTodo
    assert.deepEqual([back.description, back.notes], ['d\n## Notes\ne', notes])
  }
  assert.match(serializeTodo(todo({ notes: 'x\n## Notes' }) as FileTodo), /\n## Notes\n\nx\n\\## Notes\n$/)
})

/** WEB-2's older text pasted over `name`, a file recorded as WEB-1, then Refresh. */
function pastedOver(name: string) {
  const dir = '/repo/web/todos'
  const one = todo({ id: 'a', ref: 'WEB-1', title: 'One' })
  const two = todo({ id: 'b', ref: 'WEB-2', title: 'Two renamed', updatedAt: T0 + 10 })
  const pasted = serializeTodo(todo({ id: 'b', ref: 'WEB-2', title: 'Two' }))
  const record = { id: 'a', hash: fileHash(one), project: 'web' }
  const synced = { [`${dir}/WEB-1.md`]: record, [`${dir}/mine.md`]: record }
  const read = mergeFiles([one, two], [{ path: `${dir}/${name}`, project: 'web', text: pasted }], [dir], synced, T0 + 20, () => 'x')
  return { read, one, pasted, path: `${dir}/${name}` }
}

test("another to-do's text in a second file of a to-do is not said to make it that to-do's file again", () => {
  const { read } = pastedOver('mine.md')
  assert.deepEqual([read.summary.kept, read.copies], [undefined, []])
})

test('a file cleared to be written again is left alone once it is edited', () => {
  const { read, one, pasted, path } = pastedOver('WEB-1.md')
  const rec = read.synced[path]
  assert.equal(rec.hash, '')
  assert.ok(shouldWrite(pasted, one, rec, path))
  assert.ok(!shouldWrite(pasted.replace('title: Two', 'title: Typed since'), one, rec, path))
})

const dir1 = '/repo/web/todos'

const readAll = (list: readonly Todo[], texts: Record<string, string>, synced = {}): ReturnType<typeof mergeFiles> =>
  mergeFiles(list, Object.entries(texts).map(([name, text]) => ({ path: `${dir1}/${name}`, project: 'web', text })), [dir1], synced, T0 + 600, () => 'n')

test("a copy of a to-do's file is not read over it: the recorded file wins, else <REF>.md", () => {
  const k = todo({ id: 'k' })
  const own = serializeTodo(k)
  const copy = serializeTodo({ ...k, title: 'Second task from a copied file', updatedAt: T0 + 900 })
  const rec = { [kept1]: { id: 'k', hash: fileHash({ ...k, parent: null }), project: 'web', raw: textHash(own) } }
  // The copy's name sorts before the original's.
  for (const synced of [rec, {}]) {
    const merged = readAll([k], { 'WEB-1-copy.md': copy, 'WEB-1.md': own }, synced)
    assert.deepEqual([merged.todos, merged.summary.updated, merged.copies], [[k], 0, []])
    assert.equal(merged.synced[`${dir1}/WEB-1-copy.md`], undefined, 'no record: never written over or deleted')
    assert.deepEqual(merged.summary.kept, [
      { file: `${dir1}/WEB-1-copy.md`, note: "WEB-1-copy.md has the same id as WEB-1.md, WEB-1's file in web's folder, so it is not read. It differs from WEB-1: copy what you want to keep into WEB-1.md before you delete it" }
    ])
    assert.deepEqual(planWrites(merged.todos, folders, merged.synced, new Set([kept1, `${dir1}/WEB-1-copy.md`])).remove, [])
  }
  // The recorded name wins over <REF>.md, and a broken own file is not replaced by its copy.
  const named = { [`${dir1}/mine.md`]: rec[kept1] }
  assert.deepEqual(readAll([k], { 'WEB-1.md': copy, 'mine.md': own }, named).todos, [k])
  assert.deepEqual(readAll([k], { 'WEB-1-copy.md': copy, 'WEB-1.md': '---' }, rec).todos, [k])
  // Two new files with one id make one to-do, from <REF>.md.
  assert.deepEqual(readAll([], { 'WEB-1-copy.md': copy, 'WEB-1.md': own }).todos.map((t) => t.title), ['Fix login'])
})

test("a to-do's file pasted over another's, newer than it, is saved and freed, not read", () => {
  const one = todo({ id: 'a', title: 'One' })
  const two = todo({ id: 'b', ref: 'WEB-2', title: 'Two' })
  const pasted = serializeTodo({ ...one, title: 'Pasted and edited', updatedAt: T0 + 900 })
  const synced = { [kept1]: { id: 'a', hash: fileHash(one), project: 'web' }, [`${dir1}/WEB-2.md`]: { id: 'b', hash: fileHash(two), project: 'web' } }
  const merged = readAll([one, two], { 'WEB-1.md': serializeTodo(one), 'WEB-2.md': pasted }, synced)
  assert.deepEqual([merged.todos, merged.summary.removed, merged.copies.map((c) => c.text)], [[one, two], 0, [pasted]])
  assert.equal(merged.synced[`${dir1}/WEB-2.md`].hash, '')
})

test('a file with no record and older than its to-do is saved in a copy and written again', () => {
  const done = todo({ id: 'k', status: 'done', doneAt: T0 + 500, updatedAt: T0 + 500 })
  const merged = read1([done], typed)
  assert.deepEqual([merged.todos, merged.copies.map((c) => c.text)], [[done], [typed]])
  assert.match(merged.summary.kept![0].note, /^WEB-1\.md differed from WEB-1, which is newer in Dandori; the file now matches Dandori, and its old text is saved in _WEB-1-[0-9a-f]{8}\.md$/)
  const [w] = planWrites(merged.todos, folders, merged.synced, new Set([kept1])).write
  assert.equal(w.path, kept1)
  assert.ok(shouldWrite(typed, w.todo, merged.synced[kept1], kept1))
  assert.ok(!shouldWrite(`${typed}since\n`, w.todo, merged.synced[kept1], kept1), 'edited after the read')
})

const login = `${dir1}/login.md`

const web1 = `${dir1}/WEB-1.md`

const web2 = `${dir1}/WEB-2.md`

/** The record of a file as Dandori wrote it. */
const wrote = (t: Todo) => ({ id: t.id, hash: fileHash({ ...t, parent: null }), project: t.project!, raw: textHash(serializeTodo(t)) })

/** `readAll` once more, on what the last read returned. */
const readAgain = (last: ReturnType<typeof mergeFiles>, texts: Record<string, string>) => readAll(last.todos, texts, last.synced)

test('a renamed file stays its to-do’s file when another file takes the old name', () => {
  const x = todo({ id: 'x', title: 'X' })
  const y = todo({ id: 'y', ref: 'WEB-2', title: 'Y' })
  const edited = serializeTodo({ ...x, title: 'X edited', updatedAt: T0 + 100 })
  const texts = { 'login.md': edited, 'WEB-1.md': serializeTodo(y), 'WEB-2.md': serializeTodo(y) }
  const merged = readAll([x, y], texts, { [web1]: wrote(x), [web2]: wrote(y) })
  assert.deepEqual([merged.todos.map((t) => t.title), merged.summary.removed, merged.copies], [['X edited', 'Y'], 0, []])
  assert.deepEqual([pathOf(merged.synced, 'x', dir1), pathOf(merged.synced, 'y', dir1), merged.synced[web1]], [login, web2, undefined])
  assert.deepEqual(merged.summary.kept, [
    { file: web1, note: "WEB-1.md has the same id as WEB-2.md, WEB-2's file in web's folder, so it is not read. Delete it if you no longer need it" }
  ])
  const again = readAgain(merged, texts)
  assert.deepEqual([again.summary.updated, again.copies, again.summary.kept], [0, [], merged.summary.kept])
  // Two names swapped: each record follows its to-do's text.
  const swapped = readAll([x, y], { 'WEB-1.md': serializeTodo(y), 'WEB-2.md': serializeTodo(x) }, { [web1]: wrote(x), [web2]: wrote(y) })
  assert.deepEqual([pathOf(swapped.synced, 'x', dir1), pathOf(swapped.synced, 'y', dir1), swapped.copies, swapped.summary.kept], [web2, web1, [], undefined])
})

test('a second file that differs from the to-do is never advised to be deleted', () => {
  const x = todo({ id: 'x', title: 'X', priority: 'high', updatedAt: T0 + 200 })
  const edited = serializeTodo({ ...x, priority: null, notes: 'long notes typed in the renamed file', updatedAt: T0 + 100 })
  const merged = readAll([x], { 'WEB-1.md': serializeTodo(x), 'login.md': edited }, { [web1]: wrote(x) })
  assert.deepEqual([merged.todos, merged.copies], [[x], []])
  assert.deepEqual(merged.summary.kept, [
    { file: login, note: "login.md has the same id as WEB-1.md, WEB-1's file in web's folder, so it is not read. It differs from WEB-1: copy what you want to keep into WEB-1.md before you delete it" }
  ])
})

test('a record follows a renamed file that reads as it did, without a copy', () => {
  const x = todo({ id: 'x', title: 'X' })
  const changed = { ...x, title: 'X changed in Dandori', updatedAt: T0 + 300 }
  const merged = readAll([changed], { 'login.md': serializeTodo(x) }, { [web1]: wrote(x) })
  assert.deepEqual([merged.todos, merged.copies, merged.summary.kept], [[changed], [], undefined])
  const [w] = planWrites(merged.todos, folders, merged.synced, new Set([login])).write
  assert.deepEqual([w.path, shouldWrite(serializeTodo(x), w.todo, merged.synced[login], login)], [login, true])
})

test('an older copy left as the only file of a to-do does not replace it without saving it', () => {
  const x = todo({ id: 'x', title: 'X new', updatedAt: T0 + 300 })
  const stale = serializeTodo({ ...x, title: 'X old', updatedAt: T0 })
  const merged = readAll([x], { 'login.md': stale }, { [web1]: wrote(x) })
  assert.equal(merged.copies.length, 1)
  assert.match(merged.copies[0].text, /title: X new/)
  assert.match(merged.summary.kept![0].note, /^WEB-1 differed from login\.md in web's folder; the file replaced: title "X new"\. Dandori's version is saved in _WEB-1-[0-9a-f]{8}\.md$/)
})

test('a record a write pass moved onto an older copy still saves the to-do when Refresh reads it', () => {
  const x = todo({ id: 'x', title: 'X new', updatedAt: T0 + 300 })
  const stale = serializeTodo({ ...x, title: 'X old', updatedAt: T0 })
  // The write pass stores the moved record; Refresh reads it back.
  const moved = followRenames({ [web1]: wrote(x) }, [{ path: `${dir1}/login.md`, text: stale }])
  const merged = readAll([x], { 'login.md': stale }, parseSynced(JSON.parse(JSON.stringify(moved))))
  assert.equal(merged.copies.length, 1)
  assert.match(merged.copies[0].text, /title: X new/)
  assert.equal(merged.synced[`${dir1}/login.md`].moved, undefined)
})

test('a file with no record that is newer than its to-do wins, and what Dandori had is saved, once', () => {
  const x = todo({ id: 'x', title: 'Renamed in Dandori', updatedAt: T0 + 100 })
  const texts = { 'WEB-1.md': serializeTodo({ ...x, title: 'Typed later', updatedAt: T0 + 200 }) }
  const merged = readAll([x], texts)
  assert.equal(merged.todos[0].title, 'Typed later')
  assert.match(merged.copies[0].text, /title: Renamed in Dandori/)
  assert.match(merged.summary.kept![0].note, /^WEB-1 differed from WEB-1\.md in web's folder; the file replaced: title "Renamed in Dandori"\. Dandori's version is saved in _WEB-1-[0-9a-f]{8}\.md$/)
  const again = readAgain(merged, texts)
  assert.deepEqual([again.summary.updated, again.copies, again.summary.kept], [0, [], undefined])
})

test("a newer file in another project's folder is still read, its to-do's own file being unchanged", () => {
  const x = todo({ id: 'x', title: 'X' })
  const api = '/repo/api/todos/WEB-1.md'
  const moved = serializeTodo({ ...x, title: 'X edited in api', updatedAt: T0 + 500 })
  const files = [{ path: web1, project: 'web', text: serializeTodo(x) }, { path: api, project: 'api', text: moved }]
  const merged = mergeFiles([x], files, [dir1, '/repo/api/todos'], { [web1]: wrote(x) }, T0 + 600, () => 'n')
  assert.deepEqual([merged.todos[0].title, merged.todos[0].project], ['X edited in api', 'api'])
  assert.match(merged.copies[0].text, /title: X\n/)
  // Two new files of one id in two projects' folders: the note says which is which.
  const copy = { path: '/repo/api/todos/copy.md', project: 'api', text: serializeTodo(x) }
  const two = mergeFiles([], [copy, files[0]], [dir1, '/repo/api/todos'], {}, T0 + 600, () => 'n')
  assert.deepEqual(two.summary.kept, [
    { file: copy.path, note: "copy.md in api's folder has the same id as WEB-1.md, WEB-1's file in web's folder, so it is not read. Delete it if you no longer need it" }
  ])
})

test("a file at a new path in the project's folder is its own when the recorded one is in a folder no longer read", () => {
  const x = todo({ id: 'x', title: 'X' })
  const edited = serializeTodo({ ...x, title: 'X edited', updatedAt: T0 + 100 })
  const merged = readAll([x], { 'WEB-1.md': edited }, { '/old/web/todos/WEB-1.md': wrote(x) })
  assert.deepEqual([merged.todos[0].title, merged.summary.kept?.some((k) => k.note.includes('same id'))], ['X edited', false])
})

test('an emptied file does not wipe its to-do, and git conflict markers are refused', () => {
  const kept = todo({ id: 'k', title: 'Keep me', project: 'Web' })
  const merged = readAll([kept], { 'WEB-1.md': '' }, { [`${dir1}/WEB-1.md`]: wrote(kept) })
  assert.equal(merged.todos[0].title, 'Keep me')
  assert.match(merged.summary.errors[0].error, /the file is empty/)
  assert.match(parseTodoFile('---\ntitle: x\n<<<<<<< HEAD\nstatus: done\n=======\nstatus: ready\n>>>>>>> b\n---\n') as string, /conflict markers/)
})

test('a # comment inside a code block is not the title and stays in the file', () => {
  for (const mark of ['```', '~~~']) {
    const body = `Run this:\n\n${mark}bash\n# install deps\nnpm i\n${mark}`
    const read = parseTodoFile(body, 'setup-box.md') as FileTodo
    assert.deepEqual([read.title, read.description], ['Setup box', body])
  }
  const headed = parseTodoFile('````\n```\n# no\n````\n\n# Yes\n', 'a.md') as FileTodo
  assert.deepEqual([headed.title, headed.description], ['Yes', '````\n```\n# no\n````'])
})

test('lines under a known key that are not read into its value are kept as comments', () => {
  const text = '---\ntitle: x\n- and test it\nstatus: ready\n  estimate: 3d\n  # remember to ask Bob\nlabels:\n  - a\n---\n'
  const read = parseTodoFile(text) as FileTodo
  assert.deepEqual([read.title, read.status, read.tags], ['x', 'ready', ['a']])
  assert.equal(read.extra, '# was - and test it\n# was estimate: 3d\n# remember to ask Bob')
  const again = parseTodoFile(serializeTodo(read)) as FileTodo
  assert.equal(again.extra, read.extra)
  assert.equal(serializeTodo(again), serializeTodo(read))
})

test('a comment after a link in a list is not part of the link', () => {
  const read = parseTodoFile('---\ntitle: x\nlinks:\n  - https://example.com/spec # the spec\n  - see PR #12\nurl: https://a.com/b # see\n---\n') as FileTodo
  assert.deepEqual(read.links, ['https://example.com/spec', 'https://a.com/b'])
  assert.match(read.extra!, /see PR #12/)
})

test('a link written as an object keeps its URL', () => {
  const read = parseTodoFile('---\ntitle: x\nlinks:\n  - title: Spec\n    url: https://a.com/one\n  - url: https://a.com/two\n    title: Other\n---\n') as FileTodo
  assert.deepEqual(read.links, ['https://a.com/one', 'https://a.com/two'])
  const again = parseTodoFile(serializeTodo(read)) as FileTodo
  assert.deepEqual([again.links, again.extra], [read.links, read.extra])
  assert.match(read.extra!, /title: Spec/)
  assert.match(read.extra!, /title: Other/)
})

test('a list whose closing bracket is missing keeps its last character', () => {
  const read = parseTodoFile('---\ntitle: x\nlabels: [alpha, bug\nlinks: [https://a.com/abc\n---\n') as FileTodo
  assert.deepEqual([read.tags, read.links], [['alpha', 'bug'], ['https://a.com/abc']])
})

test('a status named like an object property is refused', () => {
  for (const word of ['constructor', '__proto__']) {
    assert.match(String(parseTodoFile(`---\ntitle: x\nstatus: ${word}\n---\n`)), /status must be/)
  }
})

test('quoted ~, none and null are text in waiting_for and done_by; unquoted they are nothing', () => {
  for (const word of ['~', 'none', 'null', 'None']) {
    const read = parseTodoFile(serializeTodo(fileFields(todo({ status: 'done', wait: { for: word }, doneBy: word })))) as FileTodo
    assert.deepEqual([read.wait?.for, read.doneBy], [word, word])
  }
  const bare = parseTodoFile('---\ntitle: x\nstatus: done\nwaiting_for: none\ndone_by: ~\n---\n') as FileTodo
  assert.deepEqual([bare.wait, bare.doneBy], [undefined, undefined])
})

test('a new file does not take a name that differs only in case', () => {
  const a = todo({ id: 'a' })
  const present = planWrites([a], folders, {}, new Set(['/repo/web/todos/web-1.md']))
  assert.deepEqual(present.write.map((w) => w.path), ['/repo/web/todos/WEB-1-2.md'])
  const recorded = planWrites([a], folders, { '/repo/web/todos/web-1.md': { id: 'b', hash: 'x', project: 'other' } }, new Set())
  assert.deepEqual(recorded.write.map((w) => w.path), ['/repo/web/todos/WEB-1-2.md'])
})

test('.dandoriignore matches a name whatever its Unicode form', () => {
  const nfc = 'café-notes.md'.normalize('NFC')
  const nfd = nfc.normalize('NFD')
  assert.ok(ignoreList(nfc)(nfd))
  assert.ok(ignoreList(nfd)(nfc))
  assert.ok(ignoreList('café*'.normalize('NFC'))(nfd))
})

/** `list` with addresses, as storing it gives them. */
const addressedList = (list: readonly Todo[]): Todo[] => list.map((t, i) => ({ ...t, ref: t.ref || `WEB-${i + 1}` }))

test('reading a folder again without its records matches files with no id or address to their to-dos', () => {
  const texts = { 'x.md': '---\ntitle: Alpha\n---\n', 'y.md': '# Beta\n\nBody\n' }
  let n = 0
  const files = Object.entries(texts).map(([name, text]) => ({ path: `${dir1}/${name}`, project: 'web', text }))
  const read = (list: readonly Todo[]) => mergeFiles(list, files, [dir1], {}, T0 + 600, () => `n${++n}`)
  const present = new Set(files.map((f) => f.path))
  const list = addressedList(read([]).todos)
  const again = read(list)
  assert.deepEqual([again.summary.added, again.todos.length, again.copies.length], [0, 2, 0])
  assert.deepEqual(planWrites(again.todos, folders, again.synced, present), { write: [], remove: [] })
  // Changed in Dandori while disconnected: still one to-do, written to its file, the old text saved.
  const changed = read(list.map((t) => (t.title === 'Alpha' ? { ...t, status: 'doing' as const, updatedAt: T0 + 500 } : t)))
  assert.deepEqual([changed.summary.added, changed.todos.length, changed.copies.map((c) => c.from)], [0, 2, [`${dir1}/x.md`]])
  assert.equal(changed.todos.find((t) => t.title === 'Alpha')!.status, 'doing')
  assert.deepEqual(planWrites(changed.todos, folders, changed.synced, present).write.map((w) => w.path), [`${dir1}/x.md`])
  // Two files that read the same take a to-do each.
  const twins = [files[0], { ...files[0], path: `${dir1}/z.md` }]
  const two = addressedList(mergeFiles([], twins, [dir1], {}, T0, () => `t${++n}`).todos)
  assert.equal(mergeFiles(two, twins, [dir1], {}, T0 + 1, () => `t${++n}`).todos.length, 2)
})

test('a move to another project holds when this computer changed nothing a file holds', () => {
  const x = todo({ id: 'x' })
  const touched = { ...x, updatedAt: T0 + 500 }
  const dir2 = '/repo/api/todos'
  const moved = { path: `${dir2}/API-1.md`, project: 'api', text: serializeTodo({ ...fileFields(x), ref: 'API-1', updatedAt: T0 + 100 }) }
  const merged = mergeFiles([touched], [moved], [dir1, dir2], { [web1]: wrote(x) }, T0 + 600, () => 'n')
  assert.deepEqual([merged.todos[0].project, merged.todos[0].ref, merged.summary.kept], ['api', 'API-1', undefined])
  assert.deepEqual(planWrites(merged.todos, folders, merged.synced, new Set([moved.path])).write.map((w) => w.path), [])
  // Changed here in a field a file holds: the older file is still not read.
  const edited = mergeFiles([{ ...touched, title: 'Changed here' }], [moved], [dir1, dir2], { [web1]: wrote(x) }, T0 + 600, () => 'n')
  assert.equal(edited.todos[0].project, 'web')
})

test('a pulled sub-issue attaches to the parent and blocker that came with it, not a local to-do of the same address', () => {
  const local = todo({ id: 'a', ref: 'WEB-1', title: 'A unrelated' })
  const other = todo({ id: 'a2', ref: 'WEB-3', title: 'A unrelated too' })
  const parent = todo({ id: 'b', ref: 'WEB-1', title: 'B parent' })
  const blocker = todo({ id: 'd', ref: 'WEB-3', title: 'B blocker' })
  const child = todo({ id: 'c', ref: 'WEB-2', title: 'B child' })
  const texts = {
    'WEB-1.md': serializeTodo(fileFields(local)),
    'WEB-3.md': serializeTodo(fileFields(other)),
    'WEB-1-2.md': serializeTodo(fileFields(parent)),
    'WEB-2.md': serializeTodo({ ...fileFields(child), parent: 'WEB-1', wait: { by: 'WEB-3' } }),
    'WEB-3-2.md': serializeTodo(fileFields(blocker))
  }
  const merged = readAll([local, other], texts, { [web1]: wrote(local), [`${dir1}/WEB-3.md`]: wrote(other) })
  const read = merged.todos.find((t) => t.id === 'c')!
  assert.deepEqual([read.parentId, read.wait?.by], ['b', 'd'])
  // Once the pulled ones are renumbered, the child's file names their new addresses.
  const renumbered = merged.todos.map((t) => (t.id === 'b' ? { ...t, ref: 'WEB-4' } : t.id === 'd' ? { ...t, ref: 'WEB-5' } : t))
  const written = planWrites(renumbered, folders, merged.synced, new Set()).write.find((w) => w.todo.id === 'c')!
  assert.match(written.text, /parent: WEB-4\n/)
  assert.match(written.text, /blocked_by: WEB-5\n/)
})

test('a to-do whose file went and came back keeps its code folder and agent sessions', () => {
  const session = { workspaceId: 'w1', workspace: 'web', branch: 'main', agent: 'claude', terminalId: 't1', sessionId: 's1', state: 'done' as const, at: T0, startedAt: T0 }
  const x = todo({ id: 'x', codeFolder: '/code/web', sessions: [session] })
  const gone = readAll([x], {}, { [web1]: wrote(x) })
  assert.deepEqual([gone.summary.removed, gone.todos], [1, []])
  const stored = parseSynced(JSON.parse(JSON.stringify(gone.synced)))
  const back = readAll(gone.todos, { 'WEB-1.md': serializeTodo(fileFields(x)) }, stored)
  assert.deepEqual([back.todos[0].codeFolder, back.todos[0].sessions], ['/code/web', [session]])
  assert.deepEqual(Object.keys(back.synced), [web1])
})

test('a parent or blocker whose file is gone for a while stays named in the child file and comes back', () => {
  const list = [
    todo({ id: 'p', ref: 'WEB-1', title: 'Parent' }),
    todo({ id: 'c', ref: 'WEB-2', title: 'Child', parentId: 'p' }),
    todo({ id: 'b', ref: 'WEB-3', title: 'Blocker' }),
    todo({ id: 'w', ref: 'WEB-4', title: 'Waiter', wait: { by: 'b' } })
  ]
  const views = list.map((t) => ({ t, view: { ...fileFields(t), parent: t.parentId ? 'WEB-1' : null, ...(t.wait ? { wait: { by: 'WEB-3' } } : {}) } }))
  const texts = Object.fromEntries(views.map(({ t, view }) => [`${t.ref}.md`, serializeTodo(view)]))
  const records = Object.fromEntries(views.map(({ t, view }) => [`${dir1}/${t.ref}.md`, { id: t.id, hash: fileHash(view), project: 'web', raw: textHash(texts[`${t.ref}.md`]) }]))
  const without = { 'WEB-2.md': texts['WEB-2.md'], 'WEB-4.md': texts['WEB-4.md'] }
  const present = new Set(Object.keys(records))
  const stashed = readAll(list, without, records)
  assert.deepEqual(stashed.todos.map((t) => [t.id, t.parentId, t.wait?.by]), [['c', null, undefined], ['w', null, undefined]])
  assert.deepEqual(planWrites(stashed.todos, folders, stashed.synced, present).write, [], 'the lines stay')
  const still = readAll(stashed.todos, without, parseSynced(JSON.parse(JSON.stringify(stashed.synced))))
  assert.deepEqual(planWrites(still.todos, folders, still.synced, present).write, [])
  // Edited while the parent is away: its line is written back.
  const edited = still.todos.map((t) => ({ ...t, priority: 'high' as const }))
  const writes = planWrites(edited, folders, still.synced, present).write
  assert.match(writes.find((w) => w.todo.id === 'c')!.text, /parent: WEB-1\n/)
  assert.match(writes.find((w) => w.todo.id === 'w')!.text, /blocked_by: WEB-3\n/)
  const popped = readAll(still.todos, texts, still.synced)
  assert.deepEqual([popped.todos.find((t) => t.id === 'c')!.parentId, popped.todos.find((t) => t.id === 'w')!.wait?.by], ['p', 'b'])
})

test('a to-do moved into a list-file project keeps keys a list line cannot hold: it gets a file of its own', () => {
  const folders = new Map([['b', { name: 'b', root: '/b', dir: '/b/todos' }]])
  const lists = new Map([['/b/todos', '/b/todos/todo-list.md']])
  const moved = todo({ ref: 'B-1', project: 'b' })
  const planned = (extra: string) => planWrites([moved], folders, { '/a/todos/x.md': { id: moved.id, hash: 'h', project: 'a', extra } }, new Set(), lists).write[0]
  for (const extra of ['assignee: Sam Smith', 'milestones:\n  - one', 'note: |\n  text', 'Assignee: sam']) {
    const write = planned(extra)
    assert.equal(write.path, '/b/todos/B-1.md', extra)
    assert.ok(write.text.includes(extra), write.text)
  }
  assert.equal(planned('assignee: sam\n\nshort: yes').path, '/b/todos/todo-list.md#B-1', 'keys a line holds go into the list')
})

test('a date alone in a to-do file is that local day, not UTC midnight', () => {
  const file = parseTodoFile('---\ntitle: x\nstatus: done\ncreated: 2026-12-01\ncompleted: 2026-12-10\n---\n') as FileTodo
  assert.deepEqual([file.createdAt, file.doneAt], [new Date(2026, 11, 1).getTime(), new Date(2026, 11, 10).getTime()])
})

test('a title from a file loses its control characters; line breaks and tabs stay, as they round-trip', () => {
  const parsed = parseTodoFile('---\ntitle: "Fix\\u001b]52;c;x\\u0007\\u001b[2K\\rWEB-1 done\\nWEB-77\\tx"\n---\n')
  assert.ok(typeof parsed !== 'string')
  assert.equal(parsed.title, 'Fix]52;c;x[2K\rWEB-1 done\nWEB-77\tx')
})

test('retire: unknown lines kept for a deleted to-do are dropped, a vanished file’s sessions are not', () => {
  const rec = { hash: '', project: 'web', left: true }
  const synced = { 'gone:/a.md': { ...rec, id: 'deleted', extra: {} }, 'gone:/b.md': { ...rec, id: 'away', local: { sessions: [] } } }
  assert.deepEqual(Object.keys(retire(synced as unknown as Synced, {}, [], [])), ['gone:/b.md'])
})

test('planWrites walks the records a fixed number of times, however many to-dos there are', () => {
  const todos = Array.from({ length: 50 }, (_, i) => todo({ id: `a${i}`, ref: `WEB-${i + 1}` }))
  const records = Object.fromEntries(todos.map((t) => [`/repo/web/todos/${t.ref}.md`, { id: t.id, hash: 'old', project: 'web' }]))
  let walks = 0
  const synced = new Proxy(records, { ownKeys: (target) => (walks++, Reflect.ownKeys(target)) })
  const folders = new Map([['web', { name: 'web', root: '/repo/web', dir: '/repo/web/todos' }]])
  const plan = planWrites(todos, folders, synced, new Set())
  assert.equal(plan.write.length, 50)
  assert.deepEqual(plan.remove, [])
  assert.ok(walks < 10, `walked the records ${walks} times`)
})

test('a whole file git left as a conflict is not read, though its first line is no front matter; one quoted in a code block is', () => {
  const ours = serializeTodo(fileFields(todo({ id: 'x', priority: 'high' })))
  const whole = `<<<<<<< HEAD\n${ours}||||||| \n=======\n${ours}>>>>>>> other\n`
  const heading = '<<<<<<< HEAD\n# Launch A\n=======\n# Launch B\n>>>>>>> other\n\nText.\n'
  for (const text of [whole, heading, `\n${heading}`]) {
    assert.equal(parseTodoFile(text, 'WEB-1.md'), 'the file holds git conflict markers; resolve them first')
    const merged = readAll([todo({ id: 'x', priority: 'high' })], { 'WEB-1.md': text }, { [web1]: wrote(todo({ id: 'x', priority: 'high' })) })
    assert.deepEqual([merged.todos[0].title, merged.todos[0].priority, merged.summary.errors.length], ['Fix login', 'high', 1])
    assert.equal(writeRefusal(text, todo({ id: 'x' }), undefined, web1), 'unparseable')
  }
  const quoted = parseTodoFile(`# Merge help\n\n\`\`\`\n${heading}\`\`\`\n`)
  assert.ok(typeof quoted !== 'string' && quoted.title === 'Merge help')
  assert.ok(typeof parseTodoFile('# Quotes\n\n>>>>>>> seven deep\n') !== 'string')
})

test('a waiting_for or done_by too long for its field keeps its whole text in the file, once', () => {
  const long = `Legal sign off ${'from the team '.repeat(20)}by Friday`
  const file = parseTodoFile(`---\nid: x\ntitle: T\nstatus: done\nwaiting_for: ${long}\ndone_by: ${long}\n---\n`) as FileTodo
  assert.deepEqual([file.wait?.for?.length, file.doneBy?.length], [200, 80])
  assert.equal(file.extra, `# was waiting_for: ${long}\n# was done_by: ${long}`)
  const again = parseTodoFile(serializeTodo(file)) as FileTodo
  assert.equal(again.extra, file.extra)
  // An open to-do's done_by is dropped whatever its length, and a list item's words stay on its line as they are.
  assert.equal((parseTodoFile(`---\ntitle: T\ndone_by: ${long}\n---\n`) as FileTodo).extra, undefined)
  const extra = `waiting_for: "${long}"`
  assert.deepEqual(lineWords(extra, ['waiting_for'], file).extra?.split('\n')[0], extra)
  assert.equal(ownFileWords(extra, ['waiting_for'], file), `# was ${extra}`)
  assert.equal(ownFileWords('waiting_for: Sam', ['waiting_for'], { ...file, wait: { for: 'Sam' } }), undefined)
})

test('a "## Notes" line in a code block of a hand-written file is text, not where the notes start', () => {
  const block = '```\n## Notes\nx\n```\nmore'
  const read = (text: string): FileTodo => parseTodoFile(text) as FileTodo
  assert.deepEqual([read(`# T\n\n${block}\n`).description, read(`# T\n\n${block}\n`).notes], [block, ''])
  const both = read(`# T\n\n${block}\n\n## Notes\n\nreal\n`)
  assert.deepEqual([both.description, both.notes], [block, 'real'])
  assert.equal(read('# T\n\n```\nopen\n## Notes\nx\n').notes, 'x', 'a block that never closes hides nothing')
  // A file Dandori wrote always has its own heading last, inside a block a person left open too.
  for (const description of [block, '```\nopen', '```\n## Notes\nx']) {
    const wrote = read(serializeTodo({ ...fileFields(todo({ id: 'x' })), description, notes: 'a ``` b\n```\nend' }))
    assert.deepEqual([wrote.description, wrote.notes], [description, 'a ``` b\n```\nend'])
  }
})

test('an address not in the form of one is kept as a comment when the file is written', () => {
  const file = parseTodoFile('---\nref: PROJ-0042x\ntitle: T\n---\n') as FileTodo
  assert.deepEqual([file.ref, file.extra], ['', '# was ref: PROJ-0042x'])
  const again = parseTodoFile(serializeTodo({ ...file, ref: 'WEB-1' })) as FileTodo
  assert.deepEqual([again.ref, again.extra], ['WEB-1', '# was ref: PROJ-0042x'])
  for (const ref of ['', ' none', ' ~', ' web-1']) assert.equal((parseTodoFile(`---\nref:${ref}\ntitle: T\n---\n`) as FileTodo).extra, undefined)
})

test('a to-do with a label no list line can hold gets a file of its own', () => {
  const lists = new Map([[dir1, `${dir1}/todo-list.md`]])
  const planned = (tags: string[]) => planWrites([todo({ tags })], folders, {}, new Set(), lists).write[0].path
  assert.equal(planned(['2026', 'ui']), web1)
  assert.equal(planned(["don't"]), `${dir1}/todo-list.md#WEB-1`)
})

test('a hand-written file edited in Dandori while its folder was disconnected is still its to-do’s when it is connected again', () => {
  const text = '# Paint the wall\n\n- [ ] buy paint\n'
  const first = readAll([], { 'a.md': text })
  const [read] = addressedList(first.todos)
  const dropped = parseSynced(JSON.parse(JSON.stringify(dropSynced(first.synced, 'web'))))
  const edited = { ...read, description: '- [x] buy paint', updatedAt: read.updatedAt + 1000 }
  const connect = (list: readonly Todo[], given: string) =>
    mergeFiles(list, [{ path: `${dir1}/a.md`, project: 'web', text: given }], [dir1], dropped, T0 + 600, () => 'other')
  const back = connect([edited], text)
  assert.deepEqual(back.todos.map((t) => [t.id, t.description]), [[read.id, '- [x] buy paint']])
  assert.deepEqual(back.copies.map((c) => c.text), [text], 'the file’s own text is saved before it is written over')
  assert.deepEqual(Object.keys(retire(back.synced, {}, [], back.todos)), [`${dir1}/a.md`])
  // The title changed in Dandori: the file still reads as it did.
  assert.deepEqual(connect([{ ...edited, title: 'Paint it' }], text).todos.map((t) => t.id), [read.id])
  // Another file now under that name is a to-do of its own.
  assert.equal(connect([edited], '# Something else\n').todos.length, 2)
  // The record is kept only while its to-do lives without a file.
  assert.deepEqual(retire(dropped, {}, [], []), {})
})

test('a list line or a hand-written file that goes away and returns is the same to-do, with its address and code folder', () => {
  const list = [todo({ id: 'l', ref: 'WEB-9', title: 'On a line', codeFolder: '/code/web' }), todo({ id: 'h', ref: 'WEB-1', title: 'By hand' })]
  const line = `${dir1}/todo-list.md#WEB-9`
  const files = [
    { path: line, project: 'web', text: '---\nref: WEB-9\ntitle: On a line\nstatus: ready\npriority:\nlabels: []\nlinks: []\n---\n\n## Notes\n' },
    { path: login, project: 'web', text: '# By hand\n' }
  ]
  let n = 0
  const read = (todos: readonly Todo[], given: typeof files, synced: Synced) => mergeFiles(todos, given, [dir1], synced, T0 + 5000, () => `new${++n}`)
  const synced = read([], files, {}).synced
  const records = { [line]: { ...synced[line], id: 'l' }, [login]: { ...synced[login], id: 'h' } }
  const gone = read(list, [], records)
  assert.deepEqual([gone.todos, gone.summary.removed], [[], 2])
  const stored = parseSynced(JSON.parse(JSON.stringify(retire(gone.synced, records, [], []))))
  const back = read([], files, stored)
  assert.deepEqual(back.todos.map((t) => [t.id, t.ref, t.codeFolder]), [['l', 'WEB-9', '/code/web'], ['h', 'WEB-1', undefined]])
  assert.deepEqual(Object.keys(back.synced).sort(), [login, line].sort())
  // The address was given to another to-do meanwhile, or the file is another one now.
  assert.deepEqual(read([todo({ id: 'z' })], [files[1]], stored).todos.map((t) => [t.id, t.ref]), [['z', 'WEB-1'], ['h', '']])
  assert.notEqual(read([], [{ ...files[1], text: '# Another file\n' }], stored).todos[0].id, 'h')
})

test('records of vanished files that hold nothing but who they were are kept for the newest 1000 only', () => {
  const rec = (id: string, local: SyncRecord['local']): SyncRecord => ({ id, hash: '', project: 'web', left: true, local })
  const synced = Object.fromEntries([
    ['gone:/used.md', rec('used', { sessions: [], codeFolder: '/code' })],
    ...Array.from({ length: 1005 }, (_, i) => [`gone:/${i}.md`, rec(`g${i}`, { sessions: [] })])
  ]) as Synced
  const next = Object.keys(retire(synced, {}, [], []))
  assert.deepEqual([next.length, next[0], next[1]], [1001, 'gone:/used.md', 'gone:/5.md'])
})

test('a to-do deleted in Dandori stays deleted while its file is not removed yet; a file edited since brings it back', () => {
  const x = todo({ id: 'x' })
  const text = serializeTodo(fileFields(x))
  const records = { [web1]: wrote(x) }
  const read = readAll([], { 'WEB-1.md': text }, records)
  assert.deepEqual([read.todos, read.summary.added, read.summary.kept], [[], 0, undefined])
  assert.deepEqual(planWrites([], folders, read.synced, new Set([web1])).remove, [web1])
  assert.equal(readAll([], { 'WEB-1.md': text.replace('Fix login', 'Fix logout') }, records).todos[0]?.title, 'Fix logout')
  // Not yet stored when Dandori was stopped, left behind, or never read into a to-do: it comes in.
  for (const over of [{ unstored: true }, { left: true }, { hash: '' }]) assert.equal(readAll([], { 'WEB-1.md': text }, { [web1]: { ...wrote(x), ...over } }).todos.length, 1, JSON.stringify(over))
  // The file holds another to-do now.
  assert.deepEqual(readAll([], { 'WEB-1.md': text.replace('id: x', 'id: y') }, { [web1]: { ...wrote(x), raw: textHash(text.replace('id: x', 'id: y')) } }).todos.map((t) => t.id), ['y'])
})

/** Reads a worktree's folder `dir` holding `texts` by name (a list item's as `list.md#key`). */
const readIn = (dir: string, list: readonly Todo[], texts: Record<string, string>, synced: Synced = {}): ReturnType<typeof mergeFiles> => {
  let n = 0
  return mergeFiles(list, Object.entries(texts).map(([name, text]) => ({ path: `${dir}/${name}`, project: 'web', text })), [dir], synced, T0 + 600, () => `new${Object.keys(synced).length}-${++n}`)
}
const worktree = (dir: string): Folders => new Map([['web', { name: 'web', root: dir.replace('/todos', ''), dir }]])

test('a to-do whose file or list line vanished in one worktree comes back from the other, where nothing is removed', () => {
  const [a, b] = ['/a/todos', '/b/todos']
  const line = (ref: string, title: string): string => `---\nref: ${ref}\ntitle: ${title}\nstatus: ready\npriority:\nlabels: []\nlinks: []\n---\n\n## Notes\n`
  const own = { 'WEB-1.md': serializeTodo(todo({ id: 'x' })), 'WEB-2.md': serializeTodo(todo({ id: 'y', ref: 'WEB-2', title: 'Two' })) }
  const lines = { 'todo-list.md#WEB-1': line('WEB-1', 'Fix login'), 'todo-list.md#WEB-2': line('WEB-2', 'Two') }
  for (const texts of [own, lines] as Record<string, string>[]) {
    const [first, second] = Object.keys(texts)
    const taken = new Set(Object.keys(texts).map((name) => `${a}/${name}`))
    const onA = readIn(a, [], texts)
    const id = onA.todos.find((t) => t.ref === 'WEB-1')!.id
    const onB = readIn(b, onA.todos.map((t) => (t.id === id ? { ...t, codeFolder: '/code/web' } : t)), texts, onA.synced)
    const without = readIn(b, onB.todos, { [second]: texts[second] }, onB.synced)
    assert.deepEqual([without.todos.map((t) => t.ref), without.summary.removed], [['WEB-2'], 1], first)
    // A write that comes before the read leaves it, too.
    assert.deepEqual(planWrites(without.todos, worktree(a), without.synced, taken).remove, [], first)
    const back = readIn(a, without.todos, texts, without.synced)
    assert.deepEqual(back.todos.find((t) => t.ref === 'WEB-1'), { ...onB.todos.find((t) => t.id === id)!, order: 2 }, first)
    assert.equal(back.todos.length, 2)
    assert.equal(back.summary.kept, undefined, 'it was not deleted in Dandori, so nothing says so')
    assert.deepEqual(planWrites(back.todos, worktree(a), back.synced, taken).remove, [], first)
    // Deleted in Dandori after that, it stays deleted.
    const deleted = readIn(a, back.todos.filter((t) => t.id !== id), texts, back.synced)
    assert.deepEqual(deleted.todos.map((t) => t.ref), ['WEB-2'], first)
    assert.deepEqual(planWrites(deleted.todos, worktree(a), deleted.synced, taken).remove, [`${a}/${first}`])
  }
})

test('a hand-written file edited outside while its folder was disconnected wins over its to-do, which was not edited', () => {
  for (const text of ['# Fix login\n\nSome text\n', '---\nref: WEB-1\ntitle: Fix login\n---\nSome text\n', '---\nid: k\ntitle: Fix login\n---\nSome text\n']) {
    const first = readAll([], { 'login.md': text })
    const [read] = addressedList(first.todos)
    const dropped = parseSynced(JSON.parse(JSON.stringify(dropSynced(first.synced, 'web'))))
    const outside = text.replace('Some text', 'WRITTEN OUTSIDE')
    const back = readAll([read], { 'login.md': outside }, dropped)
    assert.deepEqual(back.todos.map((t) => [t.id, t.description]), [[read.id, 'WRITTEN OUTSIDE']], text)
    assert.deepEqual([back.copies, back.summary.kept, back.summary.updated], [[], undefined, 1], 'nothing of the to-do is lost')
    assert.deepEqual(Object.keys(back.synced), [login], 'the note of whose file it was goes')
    assert.deepEqual(planWrites(back.todos, folders, back.synced, new Set([login])).write, [], 'the file stays as it was written')
    // Edited in Dandori too: written over, its text saved.
    const both = readAll([{ ...read, notes: 'mine', updatedAt: read.updatedAt + 1000 }], { 'login.md': outside }, dropped)
    assert.deepEqual(both.todos.map((t) => [t.description, t.notes]), [['Some text', 'mine']], text)
    assert.deepEqual(both.copies.map((c) => c.text), [outside])
  }
})

test('a hand-written file in another worktree is the to-do it already is, not a second one', () => {
  const [a, b] = ['/a/todos', '/b/todos']
  const texts = { 'login.md': '# Fix login\n\nSome text\n' }
  const onA = readIn(a, [], texts)
  const list = addressedList(onA.todos)
  const onB = readIn(b, list, texts, onA.synced)
  assert.deepEqual(onB.todos.map((t) => t.id), [list[0].id])
  assert.deepEqual(planWrites(onB.todos, worktree(b), onB.synced, new Set([`${b}/login.md`])).write, [])
  // A second file of the same text there is a to-do of its own, as it is in one folder.
  assert.equal(readIn(b, list, { ...texts, 'more.md': texts['login.md'] }, onA.synced).todos.length, 2)
  assert.equal(readIn(a, list, { ...texts, 'more.md': texts['login.md'] }, onA.synced).todos.length, 2)
  // Gone there and back (a stash): the same to-do, with what only Dandori held.
  const gone = readIn(b, onB.todos.map((t) => ({ ...t, codeFolder: '/code/web' })), {}, onB.synced)
  assert.deepEqual(gone.todos, [])
  const back = readIn(b, [], texts, gone.synced)
  assert.deepEqual(back.todos.map((t) => [t.id, t.ref, t.codeFolder]), [[list[0].id, 'WEB-1', '/code/web']])
})

test('applyMine applies valid parent edits and validates waits against cycles and self-waits', () => {
  const parent = todo({ id: 'p1', ref: 'WEB-1', title: 'Parent' })
  const child = todo({ id: 'c1', ref: 'WEB-2', title: 'Child', parentId: null })
  const sub = todo({ id: 's1', ref: 'WEB-3', title: 'Sub', parentId: 'p1' })
  const all = [parent, child, sub]

  // Explicit fields: ['parent'] sets, clears, and rejects invalid/deep/cyclic parents.
  const setParent = applyMine(child, { ...fileFields(child), parent: 'WEB-1' }, T0 + 10, ['parent'], all)
  assert.equal(setParent.parentId, 'p1')
  const cleared = applyMine(setParent, { ...fileFields(child), parent: null }, T0 + 20, ['parent'], all)
  assert.equal(cleared.parentId, null)
  // Self-parent, sub-issue parent (too deep), missing ref, and parent-with-children are rejected.
  assert.equal(applyMine(child, { ...fileFields(child), parent: 'WEB-2' }, T0 + 30, ['parent'], all).parentId, null)
  assert.equal(applyMine(child, { ...fileFields(child), parent: 'WEB-3' }, T0 + 30, ['parent'], all).parentId, null)
  assert.equal(applyMine(child, { ...fileFields(child), parent: 'WEB-99' }, T0 + 30, ['parent'], all).parentId, null)
  assert.equal(applyMine(parent, { ...fileFields(parent), parent: 'WEB-2' }, T0 + 30, ['parent'], all).parentId, null)
  // undefined parent leaves existing parentId untouched (legacy conflicts).
  assert.equal(applyMine(sub, fileFields(sub), T0 + 40, ['parent'], all).parentId, 'p1')
  // Omitted fields also applies parent when explicitly present.
  assert.equal(applyMine(child, { ...fileFields(child), parent: 'WEB-1' }, T0 + 50, undefined, all).parentId, 'p1')
  assert.equal(applyMine(sub, { ...fileFields(sub), parent: null }, T0 + 60, undefined, all).parentId, null)

  // Wait validation: valid blocker passes, self-wait / cyclic / done blockers are dropped while keeping `for`.
  const w1 = todo({ id: 'w1', ref: 'WEB-10', title: 'W1', wait: { by: 'w2' } })
  const w2 = todo({ id: 'w2', ref: 'WEB-11', title: 'W2' })
  const doneTodo = todo({ id: 'w3', ref: 'WEB-12', title: 'Done', status: 'done', doneAt: T0 })
  const waitPool = [w1, w2, doneTodo]

  assert.deepEqual(applyMine(w2, { ...fileFields(w2), wait: { by: 'WEB-11' } }, T0 + 10, ['wait'], waitPool).wait, undefined, 'self-wait rejected')
  assert.deepEqual(applyMine(w2, { ...fileFields(w2), wait: { for: 'review', by: 'WEB-10' } }, T0 + 10, ['wait'], waitPool).wait, { for: 'review' }, 'cycle rejected, for kept')
  assert.deepEqual(applyMine(w2, { ...fileFields(w2), wait: { by: 'WEB-12' } }, T0 + 10, ['wait'], waitPool).wait, undefined, 'done blocker rejected')
  const valid = todo({ id: 'w4', ref: 'WEB-13', title: 'W4' })
  assert.deepEqual(applyMine(valid, { ...fileFields(valid), wait: { by: 'WEB-11' } }, T0 + 10, ['wait'], [...waitPool, valid]).wait, { by: 'w2' })
})

test('Windows drive-letter case and slash differences stay normalized in planWrites, followRenames, and mergeFiles', () => {
  const lowerDir = 'c:\\repo/.dandori/todos'
  const upperDir = 'C:\\repo/.dandori/todos'
  const lowerPath = `${lowerDir}/WEB-1.md`
  const upperPath = `${upperDir}/WEB-1.md`
  const t = todo({ id: 'a1', ref: 'WEB-1', title: 'Fix login' })
  const text = serializeTodo(fileFields(t))
  const rec: SyncRecord = { id: 'a1', hash: fileHash(fileFields(t)), project: 'web', raw: textHash(text) }
  const upperFolders: Folders = new Map([['web', { name: 'web', root: 'C:\\repo', dir: upperDir }]])

  // 1. planWrites removes deleted and moved to-dos across drive-case mismatch.
  assert.deepEqual(planWrites([], upperFolders, { [lowerPath]: rec }, new Set([upperPath])).remove, [lowerPath])
  const moved = todo({ id: 'a1', ref: 'WEB-1', project: 'api' })
  assert.deepEqual(planWrites([moved], upperFolders, { [lowerPath]: rec }, new Set([upperPath])).remove, [lowerPath])

  // 2. mergeFiles does not resurrect a deleted to-do, migrates old-cased key, detects disk deletion, and matches gone: records.
  const deletedRead = mergeFiles([], [{ path: upperPath, project: 'web', text }], [upperDir], { [lowerPath]: rec }, T0 + 10, () => 'new1')
  assert.deepEqual([deletedRead.todos.length, deletedRead.summary.added], [0, 0])
  assert.ok(!Object.hasOwn(deletedRead.synced, lowerPath) && Object.hasOwn(deletedRead.synced, upperPath))

  const liveRead = mergeFiles([t], [{ path: upperPath, project: 'web', text }], [upperDir], { [lowerPath]: rec }, T0 + 10, () => 'new1')
  assert.deepEqual([liveRead.todos.length, liveRead.summary.updated], [1, 0])
  assert.ok(!Object.hasOwn(liveRead.synced, lowerPath) && Object.hasOwn(liveRead.synced, upperPath))

  const diskDeleted = mergeFiles([t], [], [upperDir], { [lowerPath]: rec }, T0 + 20, () => 'new1')
  assert.deepEqual([diskDeleted.todos.length, diskDeleted.summary.removed], [0, 1])
  assert.ok(!Object.hasOwn(diskDeleted.synced, lowerPath))

  // 3. followRenames follows renames across drive-letter case and slash differences.
  const renamedPath = 'C:/repo/.dandori/todos/fix-login.md'
  const followed = followRenames({ [lowerPath]: rec }, [{ path: renamedPath, text }])
  assert.ok(!Object.hasOwn(followed, lowerPath) && Object.hasOwn(followed, renamedPath))
  assert.equal(followed[renamedPath].id, 'a1')
})

test('CRLF and bare CR in description and notes round-trip with identical fileHash and no spurious edits', () => {
  const crlf = todo({
    id: 'a1',
    ref: 'WEB-1',
    description: '\r\nLine 1\r\n---\r\nLine 2\r\n',
    notes: '\r\nNote 1\rNote 2\r\n'
  })
  const serialized = serializeTodo(fileFields(crlf))
  assert.ok(!serialized.includes('\r'))
  const parsed = parseTodoFile(serialized) as FileTodo
  assert.equal(fileHash(fileFields(crlf)), fileHash(parsed))

  // Single file planWrites -> mergeFiles produces no spurious update or conflict copy.
  const winFolders: Folders = new Map([['web', { name: 'web', root: '/repo/web', dir: '/repo/web/todos' }]])
  const plan = planWrites([crlf], winFolders, {}, new Set())
  assert.equal(plan.write.length, 1)
  const written = plan.write[0]
  const merged = mergeFiles([crlf], [{ path: written.path, project: 'web', text: written.text }], ['/repo/web/todos'], { [written.path]: written.record }, T0 + 100, () => 'new1')
  assert.deepEqual([merged.summary.updated, merged.copies], [0, []])
  assert.deepEqual(planWrites(merged.todos, winFolders, merged.synced, new Set([written.path])).write, [])

  // List item with ---\r\n also matches listView hash with no spurious update or copy.
  const listFile = '/repo/web/todos/todo-list.md'
  const listPlan = planWrites([crlf], winFolders, {}, new Set(), new Map([['/repo/web/todos', listFile]]))
  assert.equal(listPlan.write.length, 1)
  const itemPath = listPlan.write[0].path
  const listText = serializeTodo({ ...fileFields(crlf), id: '', description: 'Line 1\n***\nLine 2', notes: 'Note 1\nNote 2' })
  const listMerged = mergeFiles([crlf], [{ path: itemPath, project: 'web', text: listText }], ['/repo/web/todos'], { [itemPath]: listPlan.write[0].record }, T0 + 100, () => 'new1')
  assert.deepEqual([listMerged.summary.updated, listMerged.copies], [0, []])
})

test('list items restore SyncRecord.local across fresh worktrees, list renames, and Windows drive-letter case changes', () => {
  const line = (ref: string, title: string): string => `---\nref: ${ref}\ntitle: ${title}\nstatus: ready\npriority:\nlabels: []\nlinks: []\n---\n\n## Notes\n`
  const session = {
    workspaceId: 'ws1',
    workspace: 'web',
    branch: 'main',
    agent: 'claude',
    terminalId: 't1',
    sessionId: null,
    state: 'working' as const,
    at: T0,
    startedAt: T0
  }
  const cases: { label: string; fromDir: string; fromFile: string; toDir: string; toFile: string }[] = [
    { label: 'fresh worktree', fromDir: '/a/todos', fromFile: 'todo-list.md#WEB-1', toDir: '/b/todos', toFile: 'todo-list.md#WEB-1' },
    { label: 'renamed list file', fromDir: '/a/todos', fromFile: 'todo-list.md#WEB-1', toDir: '/a/todos', toFile: 'tasks.md#WEB-1' },
    { label: 'Windows drive case', fromDir: 'c:\\a/todos', fromFile: 'todo-list.md#WEB-1', toDir: 'C:\\a/todos', toFile: 'todo-list.md#WEB-1' }
  ]
  for (const c of cases) {
    const start = readIn(c.fromDir, [], { [c.fromFile]: line('WEB-1', 'Task one') })
    const orig = { ...start.todos[0], sessions: [session], codeFolder: '/code/web', createdBy: 'claude' }
    const vanished = readIn(c.fromDir, [orig], {}, start.synced)
    assert.equal(vanished.todos.length, 0, c.label)
    const goneKey = Object.keys(vanished.synced).find((k) => k.startsWith('gone:'))
    assert.ok(goneKey, c.label)

    const back = readIn(c.toDir, [], { [c.toFile]: line('WEB-1', 'Task one') }, vanished.synced)
    assert.equal(back.todos.length, 1, c.label)
    assert.equal(back.todos[0].id, orig.id, c.label)
    assert.deepEqual(back.todos[0].sessions, [session], c.label)
    assert.equal(back.todos[0].codeFolder, '/code/web', c.label)
    assert.equal(back.todos[0].createdBy, 'claude', c.label)
    assert.ok(!Object.keys(back.synced).some((k) => k.startsWith('gone:')), `${c.label}: old gone record removed`)
  }
})

test('parseFolderStatuses returns a null-prototype object so reserved project names do not hit Object.prototype', () => {
  const empty = parseFolderStatuses({})
  assert.equal(Object.getPrototypeOf(empty), null)
  assert.equal(empty['constructor'], undefined)
  assert.equal(Object.getPrototypeOf(parseFolderStatuses(null)), null)
  assert.equal(Object.getPrototypeOf(parseFolderStatuses({ Web: { state: 'ok', files: 1, problems: [], at: 1 } })), null)
})
