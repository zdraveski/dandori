import { assert, test } from 'orca/testing'
import { ACTIVITY_MAX, ACTIVITY_TODOS_MAX, changesOf, parseActivity, recordChanges } from './activity'
import type { Session, Todo } from './model'

const todo = (id: string, over: Partial<Todo> = {}): Todo => ({
  id,
  ref: '',
  title: `to-do ${id}`,
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  parentId: null,
  order: 0,
  createdAt: 1000,
  updatedAt: 1000,
  doneAt: null,
  ...over
})
const session = (over: Partial<Session> = {}): Session => ({
  workspaceId: 'ws1',
  workspace: 'web',
  branch: null,
  agent: 'claude',
  terminalId: 't1',
  sessionId: null,
  state: 'working',
  at: 1,
  startedAt: 1,
  ...over
})
const words = (before: Todo, after: Todo): string[] => changesOf(before, after, 1000).map((e) => e.what)

test('a change says what moved, in plain words', () => {
  const before = todo('a')
  assert.deepEqual(words(before, todo('a', { status: 'doing' })), ['Ready → In progress'])
  assert.deepEqual(words(before, todo('a', { priority: 'high' })), ['Priority: none → High'])
  assert.deepEqual(words(before, todo('a', { due: '2026-12-24' })), ['Due 2026-12-24'])
  assert.deepEqual(words(todo('a', { due: '2026-12-24' }), before), ['Due date cleared'])
  assert.deepEqual(words(before, todo('a', { tags: ['ui', 'bug'] })), ['Label ui, bug added'])
  assert.deepEqual(words(todo('a', { tags: ['ui', 'bug'] }), todo('a', { tags: ['bug'] })), ['Label ui removed'])
  assert.deepEqual(words(before, todo('a', { title: 'New name' })), ['Renamed to “New name”'])
  assert.deepEqual(words(before, todo('a', { wait: { for: 'Dana' } })), ['Waiting for Dana'])
  assert.deepEqual(words(todo('a', { wait: { for: 'Dana' } }), before), ['No longer waiting'])
  assert.deepEqual(words(before, before), [])
})

test('done names who ticked it; a reopen says so; the time is the change\u2019s', () => {
  const done = todo('a', { status: 'done', doneBy: 'Claude', doneAt: 5, updatedAt: 5 })
  assert.deepEqual(changesOf(todo('a', { status: 'doing' }), done, 9), [{ at: 5, what: 'Done', by: 'Claude' }])
  assert.deepEqual(changesOf(todo('a', { status: 'done' }), todo('a', { status: 'ready', updatedAt: 9 }), 12), [{ at: 9, what: 'Reopened as Ready' }])
})

test('a change that leaves the edit time alone (a wait that ran out, a renamed project) is logged when it happened', () => {
  const slept = todo('a', { wait: { for: 'Dana' }, project: 'Web' })
  assert.deepEqual(recordChanges({}, [slept], [todo('a', { project: 'Web' })], 5000).a, [{ at: 5000, what: 'No longer waiting' }])
  assert.deepEqual(recordChanges({}, [slept], [{ ...slept, project: 'Site' }], 5000).a, [{ at: 5000, what: 'Project: Site' }])
  assert.deepEqual(recordChanges({}, [slept], [todo('a', { project: 'Web', updatedAt: 4000 })], 5000).a, [{ at: 4000, what: 'No longer waiting' }], 'an edit keeps its own time')
})

test('a long name is cut before an emoji, never inside it', () => {
  assert.deepEqual(words(todo('a'), todo('a', { title: `${'x'.repeat(58)}\u{1f600} and more` })), [`Renamed to “${'x'.repeat(58)}…”`])
})

test('a new session is a line with its agent; one already linked is not', () => {
  const linked = todo('a', { sessions: [session()] })
  assert.deepEqual(changesOf(todo('a'), linked, 1000), [{ at: 1000, what: 'Agent linked in web', by: 'claude' }])
  assert.deepEqual(changesOf(linked, todo('a', { sessions: [session({ state: 'done' })] }), 1000), [])
})

test('a new to-do is Created at its own time (recording createdBy when set); an unchanged one adds nothing and the same state comes back', () => {
  const a = todo('a')
  const first = recordChanges({}, [], [a], 1)
  assert.deepEqual({ ...first }, { a: [{ at: 1000, what: 'Created' }] })
  assert.equal(recordChanges(first, [a], [a], 1), first)
  const filed = todo('b', { createdBy: 'claude' })
  assert.deepEqual({ ...recordChanges({}, [], [filed], 1) }, { b: [{ at: 1000, what: 'Created', by: 'claude' }] })
  const next = recordChanges(first, [a], [todo('a', { status: 'done', updatedAt: 7, doneAt: 7 })], 7)
  assert.deepEqual(
    next.a!.map((e) => e.what),
    ['Created', 'Done']
  )
})

test('a removed to-do loses its log; the log keeps the newest entries only', () => {
  const state = recordChanges({}, [], [todo('a'), todo('b')], 1)
  assert.deepEqual(Object.keys(recordChanges(state, [todo('a'), todo('b')], [todo('b')], 1)), ['b'])
  let list = todo('a')
  let log = recordChanges({}, [], [list], 1)
  for (let i = 1; i <= ACTIVITY_MAX + 5; i++) {
    const after = todo('a', { priority: i % 2 ? 'high' : 'low', updatedAt: 1000 + i })
    log = recordChanges(log, [list], [after], 1)
    list = after
  }
  assert.equal(log.a!.length, ACTIVITY_MAX)
  assert.equal(log.a!.at(-1)!.at, 1000 + ACTIVITY_MAX + 5)
})

test('only the most recently changed to-dos keep a log', () => {
  const many = Array.from({ length: ACTIVITY_TODOS_MAX + 3 }, (_, i) => todo(`t${i}`, { createdAt: i + 1 }))
  const log = recordChanges({}, [], many, 1)
  assert.equal(Object.keys(log).length, ACTIVITY_TODOS_MAX)
  assert.ok(log[`t${ACTIVITY_TODOS_MAX + 2}`], 'the newest stays')
  assert.ok(!log.t0, 'the oldest goes')
})

test('stored state that is not a list of entries reads as empty', () => {
  assert.deepEqual(Object.keys(parseActivity(null)), [])
  assert.deepEqual(Object.keys(parseActivity([1, 2])), [])
  const read = parseActivity({ a: [{ at: 1, what: 'Created' }, { at: 'x', what: 'bad' }, { at: 2, what: '' }], b: 'nope', constructor: [{ at: 3, what: 'Done' }] })
  assert.deepEqual(read.a, [{ at: 1, what: 'Created' }])
  assert.equal(read.b, undefined)
  assert.deepEqual(read.constructor, [{ at: 3, what: 'Done' }])
})

test('a to-do whose file is away keeps its log, and is not Created again when it is back', () => {
  const [a, b, c] = [todo('a'), todo('b'), todo('c')]
  const state = recordChanges({}, [], [a, b, c], 1)
  const away = recordChanges(state, [a, b, c], [c], 1, new Set(['a', 'c']))
  assert.deepEqual(Object.keys(away), ['a', 'c'], 'b was deleted')
  const later = recordChanges(away, [c], [todo('c', { status: 'done', updatedAt: 7, doneAt: 7 })], 7)
  assert.deepEqual(later.a, state.a, 'a change to another to-do drops nothing')
  assert.equal(recordChanges(away, [c], [a, c], 1), away)
})

test('recordChanges keeps a null prototype so __proto__ and reserved ids are stored as own properties', () => {
  const next = recordChanges(parseActivity(null), [], [todo('__proto__')], 1)
  assert.equal(Object.getPrototypeOf(next), null)
  assert.equal(Object.hasOwn(next, '__proto__'), true)
  assert.equal(next['__proto__'].length, 1)

  const many = Array.from({ length: ACTIVITY_TODOS_MAX }, (_, i) => todo(`t${i}`, { createdAt: i + 1 }))
  const trimmed = recordChanges(parseActivity(null), [], [...many, todo('__proto__', { createdAt: ACTIVITY_TODOS_MAX + 10 })], 1)
  assert.equal(Object.getPrototypeOf(trimmed), null)
  assert.equal(Object.hasOwn(trimmed, '__proto__'), true)
  assert.equal(trimmed['__proto__'].length, 1)
})
