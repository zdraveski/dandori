import { assert, test } from 'orca/testing'
import type { Todo } from './model'
import { findByRef, MOVED_MAX, parseRefState, prefixCandidates, renamePrefix, retirePrefix, withRefs, type RefState, setPrefix } from './refs'

const todo = (over: Partial<Todo>): Todo => ({
  id: 'x',
  ref: '',
  title: 'x',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  parentId: null,
  ...over
})

const empty: RefState = { prefixes: {}, next: {} }

const refsOf = (todos: Todo[]): Record<string, string> => Object.fromEntries(todos.map((t) => [t.id, t.ref]))

test('prefixes come from the project name: initials of several words, else its first letters', () => {
  assert.equal(prefixCandidates('web')[0], 'WEB')
  assert.equal(prefixCandidates('todo-dandori')[0], 'TD')
  assert.equal(prefixCandidates('myCoolApp')[0], 'MCA')
  assert.equal(prefixCandidates('Café')[0], 'CAF')
  assert.equal(prefixCandidates('x')[0], 'X2')
  assert.equal(prefixCandidates('日本')[0], 'PRJ')
  assert.ok(prefixCandidates('a b c d e f').every((p) => /^[A-Z0-9]{2,4}$/.test(p)))
})

test('existing to-dos get refs oldest first, per project; no project is K', () => {
  const { todos, state, changed } = withRefs(
    [
      todo({ id: 'c', project: 'web', createdAt: 3 }),
      todo({ id: 'a', project: 'Web', createdAt: 1 }),
      todo({ id: 'b', project: null, createdAt: 2 }),
      todo({ id: 'd', project: 'api', createdAt: 4 })
    ],
    empty
  )
  assert.ok(changed)
  assert.deepEqual(refsOf(todos), { c: 'WEB-2', a: 'WEB-1', b: 'K-1', d: 'API-1' })
  assert.deepEqual(state, { prefixes: { web: 'WEB', api: 'API' }, next: { WEB: 3, K: 2, API: 2 } })
  assert.equal(withRefs(todos, state).changed, false)
})

test('prefixes stay unique across projects and stable once given', () => {
  const first = withRefs([todo({ id: 'a', project: 'web' })], empty)
  const second = withRefs([...first.todos, todo({ id: 'b', project: 'webapp', createdAt: 1 })], first.state)
  assert.deepEqual(refsOf(second.todos), { a: 'WEB-1', b: 'WEBA-1' })
  // `web` keeps WEB even with no to-dos left; a newcomer still can't take it.
  const third = withRefs([todo({ id: 'c', project: 'Webby' })], second.state)
  assert.equal(third.todos[0].ref, 'WEBB-1')
})

test('numbers are never reused, and moving project gives the next number of the new prefix', () => {
  const start = withRefs([todo({ id: 'a', project: 'web' }), todo({ id: 'b', project: 'web', createdAt: 1 })], empty)
  const afterRemove = withRefs([start.todos[0], todo({ id: 'c', project: 'web', createdAt: 2 })], start.state)
  assert.deepEqual(refsOf(afterRemove.todos), { a: 'WEB-1', c: 'WEB-3' })
  const moved = withRefs([{ ...afterRemove.todos[0], project: 'api' }, afterRemove.todos[1]], afterRemove.state)
  assert.deepEqual(refsOf(moved.todos), { a: 'API-1', c: 'WEB-3' })
  const back = withRefs([{ ...moved.todos[0], project: 'web' }, moved.todos[1]], moved.state)
  assert.equal(back.todos[0].ref, 'WEB-4')
})

test('a to-do moved into a project gets its address: from No project, and from a project’s former prefix', () => {
  const loose = withRefs([todo({ id: 'a', project: null, createdAt: 1 }), todo({ id: 'b', project: 'web', createdAt: 2 })], { prefixes: {}, next: {} })
  assert.deepEqual(refsOf(loose.todos), { a: 'K-1', b: 'WEB-1' })
  const renamed = setPrefix(loose.state, 'web', 'SITE')
  if ('error' in renamed) throw new Error(renamed.error)
  const moved = withRefs(loose.todos.map((t) => ({ ...t, project: 'api' })), renamed)
  assert.deepEqual(refsOf(moved.todos), { a: 'API-1', b: 'API-2' })
})

test('a duplicate ref goes to the newer to-do; refs from files push the counter past them', () => {
  const { todos, state } = withRefs(
    [todo({ id: 'old', ref: 'WEB-7', project: 'web' }), todo({ id: 'new', ref: 'WEB-7', project: 'web', createdAt: 5 })],
    { prefixes: { web: 'WEB' }, next: { WEB: 2 } }
  )
  assert.deepEqual(refsOf(todos), { old: 'WEB-7', new: 'WEB-8' })
  assert.equal(state.next.WEB, 9)
})

test('a renamed project keeps its prefix; a deleted one’s to-dos keep their refs and its prefix is never given again', () => {
  const start = withRefs([todo({ id: 'a', project: 'web' }), todo({ id: 'b', project: 'api', createdAt: 1 })], empty)
  const renamed = renamePrefix(start.state, 'web', 'Website')
  assert.deepEqual(renamed.prefixes, { website: 'WEB', api: 'API' })
  const after = withRefs([{ ...start.todos[0], project: 'Website' }, start.todos[1], todo({ id: 'c', project: 'Website', createdAt: 2 })], renamed)
  assert.deepEqual(refsOf(after.todos), { a: 'WEB-1', b: 'API-1', c: 'WEB-2' })
  assert.equal(renamePrefix(renamed, 'Website', 'WEBSITE'), renamed, 'case only: nothing moves')

  const retired = retirePrefix(after.state, 'website')
  assert.deepEqual(retired.retired, ['WEB'])
  const loose = withRefs([...after.todos.map((t) => (t.project === 'Website' ? { ...t, project: null } : t)), todo({ id: 'd', project: 'web', createdAt: 3 })], retired)
  assert.deepEqual(refsOf(loose.todos), { a: 'WEB-1', b: 'API-1', c: 'WEB-2', d: 'WE-1' })
  // A retired prefix's address stays with its to-do in another project; a new one gets that project's next number.
  const moved = withRefs([{ ...loose.todos[0], project: 'api' }], loose.state)
  assert.equal(moved.todos[0].ref, 'WEB-1')
  assert.equal(withRefs([...moved.todos, todo({ id: 'e', project: 'api', createdAt: 4 })], moved.state).todos[1].ref, 'API-2')
  assert.deepEqual(parseRefState(JSON.parse(JSON.stringify(loose.state))), loose.state)
})

test('an address read from a file is kept as written, and numbering continues after it', () => {
  const { todos, state } = withRefs(
    [
      todo({ id: 'a', ref: 'TASK-1', project: 'Prefix Test' }),
      todo({ id: 'b', ref: 'TASK-2', project: 'Prefix Test', createdAt: 1 })
    ],
    empty
  )
  assert.deepEqual(refsOf(todos), { a: 'TASK-1', b: 'TASK-2' })
  assert.equal(state.next.TASK, 3)
  const applied = setPrefix(state, 'Prefix Test', 'TASK')
  assert.ok(!('error' in applied))
  const added = withRefs([...todos, todo({ id: 'c', project: 'Prefix Test', createdAt: 2 })], applied)
  assert.equal(added.todos[2].ref, 'TASK-3')
})

test('a retired prefix is free for an address read from a file, and a re-created project takes it back', () => {
  const read = withRefs(
    [todo({ id: 'a', ref: 'FT-1', project: 'Fix Test' })],
    { prefixes: { 'fix test': 'FI' }, next: { FI: 2, FT: 2 }, retired: ['FT'] }
  )
  assert.equal(read.todos[0].ref, 'FT-1')
  assert.deepEqual(read.state.retired, ['FT'], 'an address alone does not reclaim it')

  const reclaimed = withRefs(
    [todo({ id: 'a', ref: 'FT-1', project: 'Fix Test' })],
    { prefixes: {}, next: { FT: 2 }, retired: ['FT'] }
  )
  assert.equal(reclaimed.state.prefixes['fix test'], 'FT', 'the project takes back the prefix its to-do holds')
  assert.equal(reclaimed.state.retired, undefined)
  assert.equal(reclaimed.todos[0].ref, 'FT-1')
  const added = withRefs([...reclaimed.todos, todo({ id: 'b', project: 'Fix Test', createdAt: 1 })], reclaimed.state)
  assert.equal(added.todos[1].ref, 'FT-2', 'numbering continues after the retired prefix’s addresses')
})

test('a new prefix applies to new to-dos; the old ones stay the project’s and are kept', () => {
  const start = withRefs([todo({ id: 'a', project: 'Web' })], empty)
  const changed = setPrefix(start.state, 'Web', 'TASK')
  assert.ok(!('error' in changed))
  const state = changed as RefState
  assert.deepEqual(state.prefixes, { web: 'TASK' })
  assert.deepEqual(state.former, { web: ['WEB'] })
  const more = withRefs([...start.todos, todo({ id: 'b', project: 'Web', createdAt: 1 })], state)
  assert.deepEqual(refsOf(more.todos), { a: 'WEB-1', b: 'TASK-1' })
  assert.deepEqual(more.state.former, { web: ['WEB'] })
  const again = setPrefix(more.state, 'web', 'TD') as RefState
  assert.deepEqual(again.former, { web: ['WEB', 'TASK'] })
  assert.equal(withRefs([...more.todos, todo({ id: 'c', project: 'Web', createdAt: 2 })], again).todos[2].ref, 'TD-1')
  const renamed = renamePrefix(again, 'Web', 'Website')
  assert.deepEqual(renamed.former, { website: ['WEB', 'TASK'] })
  assert.deepEqual(renamePrefix(again, 'Website', 'WEBSITE'), again, 'case only: nothing moves')
  const retired = retirePrefix(again, 'Web')
  assert.deepEqual(retired.retired, ['TD', 'WEB', 'TASK'])
  assert.ok(!retired.former || !('web' in retired.former))
})

test('a prefix is refused when invalid, used by another project, or retired', () => {
  const state = withRefs([todo({ id: 'a', project: 'Web' }), todo({ id: 'b', project: 'Api', createdAt: 1 })], empty).state
  for (const bad of ['T', 'task', 'TASK-1', '1A', '', 'TOOLONG']) assert.ok('error' in setPrefix(state, 'Web', bad), bad)
  const used = setPrefix(state, 'Web', 'API')
  assert.ok('error' in used && used.error.includes('api'), 'names the project that has it')
  const retired = retirePrefix(state, 'Api')
  assert.ok('error' in setPrefix(state, 'Web', 'API'))
  assert.equal(setPrefix(state, 'Web', 'WEB'), state, 'the same prefix changes nothing')
})

test('refs are found case-insensitively; bad stored state is dropped', () => {
  const todos = [todo({ id: 'a', ref: 'WEB-12' })]
  assert.equal(findByRef(todos, ' web-12 ')?.id, 'a')
  assert.equal(findByRef(todos, 'web-1'), undefined)
  assert.deepEqual(parseRefState({ prefixes: { web: 'WEB', x: 'lower', y: 3 }, next: { WEB: 4, K: -1, A: 1.5 }, former: { web: ['OLD', 'old', 3], api: [] } }), {
    prefixes: { web: 'WEB' },
    next: { WEB: 4 },
    former: { web: ['OLD'] }
  })
  assert.deepEqual(parseRefState(null), empty)
})

test('a to-do that gets a new ref keeps its old address findable; duplicates and unknown refs do not', () => {
  const first = withRefs([todo({ id: 'a', ref: 'WEB-1', project: 'Web' })], empty)
  const moved = withRefs([{ ...first.todos[0], project: 'Api' }], first.state)
  assert.equal(moved.todos[0].ref, 'API-1')
  assert.deepEqual(moved.state.moved, { 'WEB-1': 'a' })
  assert.deepEqual(parseRefState(JSON.parse(JSON.stringify(moved.state))), moved.state)
  assert.equal(findByRef(moved.todos, 'web-1', moved.state)?.id, 'a')
  assert.equal(findByRef(moved.todos, 'web-9', moved.state), undefined)
  // Two to-dos holding one ref: the one that keeps it owns it.
  const dup = withRefs([todo({ id: 'a', ref: 'WEB-1', project: 'Web' }), todo({ id: 'b', ref: 'WEB-1', project: 'Web', createdAt: 1 })], empty)
  assert.equal(dup.state.moved, undefined)
})

test('the moved addresses keep the newest MOVED_MAX: the 501st evicts the oldest', () => {
  const first = withRefs([todo({ id: 'a', ref: 'WEB-1', project: 'Web' })], empty)
  const seeded = Object.fromEntries(Array.from({ length: MOVED_MAX }, (_, i) => [`OLD-${i + 1}`, `o${i + 1}`]))
  const full = withRefs([first.todos[0]], { ...first.state, moved: seeded })
  assert.equal(Object.keys(full.state.moved ?? {}).length, MOVED_MAX, 'a full list stays full when nothing moves')
  const over = withRefs([{ ...first.todos[0], project: 'Api' }], { ...first.state, moved: seeded })
  const kept = Object.keys(over.state.moved ?? {})
  assert.equal(kept.length, MOVED_MAX)
  assert.equal(kept.includes('OLD-1'), false, 'the oldest is evicted')
  assert.equal(kept.includes('OLD-2'), true)
  assert.equal(over.state.moved?.['WEB-1'], 'a', 'the newest is kept')
  assert.equal(findByRef(over.todos, 'old-1', over.state), undefined)
})

test('a project named constructor or __proto__ gets a stable prefix, the same after a second save', () => {
  for (const project of ['constructor', '__proto__', 'toString']) {
    const first = withRefs([todo({ id: 'a', ref: '', project })], empty)
    assert.match(first.todos[0].ref, /^[A-Z0-9]{2,4}-1$/)
    assert.equal(Object.hasOwn(first.state.prefixes, project.toLowerCase()), true)
    const stored = JSON.parse(JSON.stringify(first.state))
    const second = withRefs(first.todos, parseRefState(stored))
    assert.equal(second.todos[0].ref, first.todos[0].ref)
    assert.equal(second.changed, false)
    assert.deepEqual(Object.getPrototypeOf(first.state.prefixes), Object.prototype)
    // Renaming and deleting such a project look at its own prefix only.
    assert.equal(retirePrefix(empty, project), empty)
    assert.equal(renamePrefix(empty, project, 'other'), empty)
    assert.deepEqual(retirePrefix(first.state, project).retired, [first.todos[0].ref.replace(/-1$/, '')])
  }

  const renamed = renamePrefix({ prefixes: { web: 'WEB' }, next: { WEB: 2 }, former: { web: ['OLD'] } }, 'web', '__proto__')
  assert.equal(Object.hasOwn(renamed.prefixes, '__proto__'), true)
  assert.equal(renamed.prefixes['__proto__'], 'WEB')
  assert.equal(Object.getPrototypeOf(renamed.prefixes), Object.prototype)
  assert.equal(Object.hasOwn(renamed.former!, '__proto__'), true)
  assert.deepEqual(renamed.former!['__proto__'], ['OLD'])
  assert.equal(Object.getPrototypeOf(renamed.former), Object.prototype)

  const changed = setPrefix(renamed, '__proto__', 'PRO')
  assert.ok(!('error' in changed))
  const nextState = changed as RefState
  assert.equal(Object.hasOwn(nextState.former!, '__proto__'), true)
  assert.deepEqual(nextState.former!['__proto__'], ['OLD', 'WEB'])
  assert.equal(Object.getPrototypeOf(nextState.former), Object.prototype)

  const roundTripped = parseRefState(JSON.parse(JSON.stringify(nextState)))
  assert.equal(Object.hasOwn(roundTripped.former!, '__proto__'), true)
  assert.deepEqual(roundTripped.former!['__proto__'], ['OLD', 'WEB'])
  assert.equal(Object.getPrototypeOf(roundTripped.former), Object.prototype)
})

test('withRefs does not reclaim a retired prefix carried by another project or projectless to-do', () => {
  const base: RefState = { prefixes: {}, next: { WEB: 3 }, retired: ['WEB'] }
  const cases = [
    [todo({ id: 'a', ref: 'WEB-1', project: null, createdAt: 1 }), todo({ id: 'b', ref: 'WEB-2', project: 'Web', createdAt: 2 })],
    [todo({ id: 'a', ref: 'WEB-1', project: null, createdAt: 2 }), todo({ id: 'b', ref: 'WEB-2', project: 'Web', createdAt: 1 })],
    [todo({ id: 'a', ref: 'WEB-1', project: 'Api', createdAt: 1 }), todo({ id: 'b', ref: 'WEB-2', project: 'Web', createdAt: 2 })]
  ]
  for (const list of cases) {
    const first = withRefs(list, base)
    assert.notEqual(first.state.prefixes.web, 'WEB')
    assert.deepEqual(refsOf(first.todos), { a: 'WEB-1', b: 'WEB-2' })
    const second = withRefs(first.todos, first.state)
    assert.equal(second.changed, false)
    assert.deepEqual(refsOf(second.todos), { a: 'WEB-1', b: 'WEB-2' })
  }
})

test('a project whose name starts with a digit gets a usable prefix', () => {
  assert.equal(prefixCandidates('3d')[0], 'P3')
  const made = withRefs([todo({ id: 'a', project: '3d' }), todo({ id: 'b', project: '4k' })], { prefixes: {}, next: {} })
  assert.deepEqual(made.todos.map((t) => t.ref), ['P3-1', 'P4-1'])
  assert.deepEqual(parseRefState(made.state).prefixes, made.state.prefixes)
})

test('an accented name takes its letters, not the pieces around its accents', () => {
  assert.equal(prefixCandidates('Écran')[0], 'ECR')
  assert.equal(prefixCandidates('Müller')[0], 'MUL')
})

test('a huge number in a file does not use up the counter: new to-dos still get their own small numbers', () => {
  for (const huge of ['WEB-9007199254740992', 'WEB-99999999999999999999999', 'WEB-999999999999999', 'WEB-100000000000000']) {
    const { todos, state } = withRefs([todo({ id: 'f', ref: huge, project: 'Web' }), todo({ id: 'a', project: 'Web', createdAt: 1 }), todo({ id: 'b', project: 'Web', createdAt: 2 })], empty)
    const refs = refsOf(todos)
    assert.equal(new Set(Object.values(refs)).size, 3, huge)
    assert.match(refs.a, /^WEB-[1-9]$/)
    assert.match(refs.b, /^WEB-[1-9]$/)
    assert.ok(state.next.WEB < 10, huge)
  }
  const stamp = withRefs([todo({ id: 'f', ref: 'WEB-20261222101500', project: 'Web' }), todo({ id: 'a', project: 'Web', createdAt: 1 })], empty)
  assert.deepEqual(refsOf(stamp.todos), { f: 'WEB-20261222101500', a: 'WEB-20261222101501' }, 'a timestamp stays an address numbering goes on after')
})

test('at the top of the counter two new to-dos never share an address, also after a reload', () => {
  const first = withRefs([todo({ id: 'f', ref: 'WEB-99999999999999', project: 'Web' }), todo({ id: 'a', project: 'Web', createdAt: 1 })], empty)
  const again = withRefs([...first.todos, todo({ id: 'b', project: 'Web', createdAt: 2 })], parseRefState(first.state))
  const all = Object.values(refsOf(again.todos))
  assert.equal(new Set(all).size, 3, all.join())
})

test('a counter a huge address already spoiled starts over, and to-dos sharing that address get their own', () => {
  const state = parseRefState({ prefixes: { web: 'WEB' }, next: { WEB: 9007199254740992, API: 1e23, K: 4 } })
  assert.deepEqual(state.next, { K: 4 })
  const shared = ['a', 'b'].map((id, i) => todo({ id, ref: 'WEB-9007199254740992', project: 'Web', createdAt: i }))
  assert.deepEqual(refsOf(withRefs(shared, state).todos), { a: 'WEB-1', b: 'WEB-2' })
})

test('exhausting candidate prefixes still yields a valid uppercase prefix that survives reload', () => {
  const many = Array.from({ length: 110 }, (_, i) => todo({ id: `t${i}`, project: `日本語 ${i}`, createdAt: i }))
  const first = withRefs(many, empty)
  for (const t of first.todos) assert.match(t.ref, /^[A-Z][A-Z0-9]{1,5}-1$/, t.ref)
  const reloaded = withRefs(first.todos, parseRefState(JSON.parse(JSON.stringify(first.state))))
  assert.equal(reloaded.changed, false)
})
