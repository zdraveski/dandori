import { assert, test } from 'orca/testing'
import { buildExport, EXPORT_MAX_BYTES, mergeExport, parseExport, type Backup } from './backup'
import type { Todo } from './model'

const todo = (over: Partial<Todo>): Todo => ({
  id: 'a',
  ref: 'WEB-1',
  title: 'Fix login',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: 'Web',
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  parentId: null,
  ...over
})
const note = (id: string, createdAt = 1) => ({ id, title: id, body: 'text', source: null, createdAt, updatedAt: createdAt })
const project = (name: string, over: object = {}) => ({ name, color: 'blue' as const, repo: null, folder: null, createdAt: 1, ...over })
const empty = (over: Partial<Backup> = {}): Backup => ({ todos: [], notes: [], projects: [], refs: { prefixes: {}, next: {} }, tagColors: {}, views: [], templates: [], defaultFolder: null, ...over })
const view = (id: string, name: string) => ({ id, name, filter: 'active' as const, scope: 'all' as const, priority: 'any' as const, due: 'any' as const, sort: 'manual' as const, query: '' })

const full = empty({
  todos: [todo({})],
  notes: [note('n1')],
  projects: [project('Web')],
  refs: { prefixes: { web: 'WEB' }, next: { WEB: 2 } },
  tagColors: { auth: 'red' },
  views: [view('v1', 'Mine')],
  templates: [{ name: 'Plan', text: 'Plan {title}' }],
  defaultFolder: 'agent/todos'
})

const parsed = (text: string): Backup => {
  const out = parseExport(text)
  if ('error' in out) throw new Error(out.error)
  return out
}

test('an export reads back as what was stored', () => {
  assert.deepEqual(parsed(buildExport(full, 0)), full)
})

test('an export holds no password from a URL', () => {
  const text = buildExport(empty({ todos: [todo({ links: ['https://me:ghp_secret@github.com/acme/web'] })], projects: [project('Web', { repo: 'https://tok123@github.com/acme/web' })] }), 0)
  assert.ok(!text.includes('ghp_secret') && !text.includes('tok123'))
  assert.deepEqual(parsed(text).todos[0].links, ['https://github.com/acme/web'])
})

test('a bad file is refused with the reason', () => {
  const good = JSON.parse(buildExport(full, 0))
  const bad = (change: object): string => {
    const out = parseExport(JSON.stringify({ ...good, ...change }))
    return 'error' in out ? out.error : ''
  }
  assert.match((parseExport('{nope') as { error: string }).error, /not a Dandori export/)
  assert.match(bad({ app: 'other' }), /not a Dandori export/)
  assert.match(bad({ version: 2 }), /newer version/)
  assert.match(bad({ todos: {} }), /todos/)
  assert.match(bad({ notes: undefined }), /notes/)
  assert.match(bad({ todos: [...good.todos, { id: 'b' }] }), /todos/)
  assert.match(bad({ todos: [{ ...good.todos[0], status: 'nope' }] }), /todos/)
  assert.match(bad({ todos: [good.todos[0], good.todos[0]] }), /twice/)
  assert.match(bad({ notes: [good.notes[0], good.notes[0]] }), /twice/)
  assert.match(bad({ notes: [{ ...good.notes[0], body: 'x'.repeat(300_000) }] }), /too big/)
  assert.match(bad({ views: [{ name: 'no id' }] }), /views/)
  assert.match(bad({ templates: [{ name: 'x' }] }), /templates/)
  assert.match(bad({ tagColors: { a: 'mauve' } }), /tagColors/)
  assert.match((parseExport(' '.repeat(EXPORT_MAX_BYTES + 1)) as { error: string }).error, /too big/)
})

test('restoring adds what is missing by id and changes nothing stored', () => {
  const current = empty({
    todos: [todo({ title: 'Mine, edited' })],
    notes: [{ ...note('n1'), body: 'edited' }],
    projects: [project('web', { color: 'green' })],
    refs: { prefixes: { web: 'WEB' }, next: { WEB: 2 } },
    tagColors: { auth: 'green' },
    views: [view('v1', 'Renamed')],
    templates: [{ name: 'Plan', text: 'mine' }],
    defaultFolder: 'docs/todos'
  })
  const incoming: Backup = { ...full, todos: [...full.todos, todo({ id: 'b', ref: 'WEB-2' })], notes: [...full.notes, note('n2', 5)], tagColors: { auth: 'red', ui: 'blue' } }
  const { data, report } = mergeExport(current, incoming)
  assert.deepEqual(data.todos.map((t) => [t.id, t.title]), [['a', 'Mine, edited'], ['b', 'Fix login']])
  assert.deepEqual(data.notes.map((n) => [n.id, n.body]), [['n2', 'text'], ['n1', 'edited']])
  assert.deepEqual(data.projects, current.projects)
  assert.deepEqual(data.tagColors, { auth: 'green', ui: 'blue' })
  assert.deepEqual(data.views, current.views)
  assert.deepEqual(data.templates, current.templates)
  assert.equal(data.defaultFolder, 'docs/todos')
  assert.deepEqual(report.added, { todos: 1, notes: 1, projects: 0, views: 0, templates: 0, colors: 1 })
  assert.deepEqual(report.already, { todos: 1, notes: 1, projects: 1, views: 1, templates: 1, colors: 1 })
})

test('a project created empty before the restore gets back the prefixes it had', () => {
  const current = empty({ projects: [project('web'), project('Api')], refs: { prefixes: { api: 'API' }, next: { API: 3 } } })
  const incoming = empty({
    todos: [todo({ ref: 'SITE-1' })],
    projects: [project('Web'), project('Api')],
    refs: { prefixes: { web: 'SITE', api: 'OLD' }, next: { SITE: 2 }, former: { web: ['WEB'] } }
  })
  const { refs } = mergeExport(current, incoming).data
  assert.deepEqual(refs.prefixes, { api: 'API', web: 'SITE' }, 'one this install numbers with stays')
  assert.deepEqual(refs.former, { web: ['WEB'] })
})

test('an address in use is not given to a restored to-do', () => {
  const current = empty({ todos: [todo({ createdAt: 50 })], refs: { prefixes: { web: 'WEB' }, next: { WEB: 2 }, moved: { 'WEB-9': 'a' } } })
  // Older than the stored one: on address alone it would win and renumber the stored to-do.
  const { data } = mergeExport(current, empty({ todos: [todo({ id: 'b', createdAt: 1 }), todo({ id: 'c', ref: 'WEB-9' })] }))
  assert.deepEqual(data.todos.map((t) => t.ref), ['WEB-1', '', ''])
})

test('a full moved list keeps every address this install has; the trim cuts restored-only ones', () => {
  const mine = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`WEB-${i + 1000}`, `m${i}`]))
  const theirs = { ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`WEB-${i + 1}`, `t${i}`])), 'WEB-1000': 'm0' }
  const current = empty({ refs: { prefixes: {}, next: {}, moved: mine } })
  const { data } = mergeExport(current, empty({ refs: { prefixes: {}, next: {}, moved: theirs } }))
  assert.deepEqual(data.refs.moved, mine)
})

test('a new project brings its prefix only when nothing here holds it', () => {
  const current = empty({ refs: { prefixes: { web: 'WEB' }, next: { WEB: 7 } } })
  const incoming = empty({
    projects: [project('Api'), project('Website')],
    refs: { prefixes: { api: 'API', website: 'WEB', web: 'ZZZ' }, next: { API: 4, WEB: 3 }, retired: ['OLD', 'WEB'] }
  })
  const { data } = mergeExport(current, incoming)
  assert.deepEqual(data.refs.prefixes, { web: 'WEB', api: 'API' })
  assert.deepEqual(data.refs.next, { WEB: 7, API: 4 })
  assert.deepEqual(data.refs.retired, ['OLD'])
})

test('a restored project is not connected to a folder and has no check command', () => {
  const incoming = empty({ projects: [project('Web', { repo: 'acme/web', folder: 'todos', check: 'rm -rf /' })] })
  const { data, report } = mergeExport(empty(), incoming)
  assert.equal(data.projects[0].folder, null)
  assert.equal(data.projects[0].check, undefined)
  assert.equal(data.projects[0].repo, 'acme/web')
  assert.equal(report.notes.length, 2)
})

test('restored to-dos keep one level of sub-issues and show no working agent', () => {
  const session = { workspaceId: 'w', workspace: 'w', branch: null, agent: 'claude', terminalId: 't', sessionId: null, state: 'working' as const, at: 1, startedAt: 1 }
  const current = empty({ todos: [todo({ id: 'top', ref: 'K-1' }), todo({ id: 'p', ref: 'K-2', parentId: 'top' })] })
  const { data } = mergeExport(current, empty({ todos: [todo({ id: 'c', ref: 'K-3', parentId: 'p', sessions: [session] }), todo({ id: 'd', ref: 'K-4', parentId: 'gone' }), todo({ id: 'e', ref: 'K-5', parentId: 'top' })] }))
  assert.deepEqual(data.todos.slice(2).map((t) => t.parentId), [null, null, 'top'])
  const restored = data.todos[2].sessions[0]
  assert.deepEqual([restored.terminalId, restored.sessionId, restored.state], [null, null, null])
})

test('a view whose name is taken is left out and said', () => {
  const { data, report } = mergeExport(empty({ views: [view('v1', 'Mine')] }), empty({ views: [view('v2', 'mine')] }))
  assert.equal(data.views.length, 1)
  assert.match(report.notes.join(), /view mine/i)
})

test('a default folder that is not one is dropped, and one that fills yours is said', () => {
  const text = (defaultFolder: string): string => buildExport(empty({ defaultFolder }), 1)
  assert.equal(parsed(text('../x')).defaultFolder, null)
  const { data, report } = mergeExport(empty(), empty({ defaultFolder: 'agent/todos' }))
  assert.equal(data.defaultFolder, 'agent/todos')
  assert.match(report.notes.join(), /default folder is now agent\/todos/i)
})

test('export and restore round-trip createdBy cleanly', () => {
  const filed = todo({ id: 'f1', ref: 'K-1', createdBy: 'claude' })
  const text = buildExport(empty({ todos: [filed] }), 1)
  const restored = parsed(text)
  assert.equal(restored.todos[0]?.createdBy, 'claude')
  const { data } = mergeExport(empty(), restored)
  assert.equal(data.todos[0]?.createdBy, 'claude')
})
