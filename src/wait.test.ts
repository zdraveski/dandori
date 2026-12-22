import { assert, test } from 'orca/testing'
import {
  counts,
  isoTime,
  isWaiting,
  matchesStatus,
  nextWaitDelay,
  parsePatch,
  parseTodos,
  releaseWaits,
  updateTodo,
  visibleTodos,
  waitProblem,
  WAIT_FOR_MAX,
  WAIT_TIMER_MAX_MS,
  type Todo
} from './model'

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

const NOW = Date.parse('2026-12-11T10:00:00.000Z')

test('parsePatch: wait takes for, by and until, or null; each part checked', () => {
  assert.deepEqual(parsePatch({ wait: { for: '  Sam\n go ' } }), { wait: { for: 'Sam go' } })
  assert.deepEqual(parsePatch({ wait: { by: ' WEB-2 ', until: '2026-12-20T09:00:00Z' } }), {
    wait: { by: 'WEB-2', until: '2026-12-20T09:00:00.000Z' }
  })
  assert.deepEqual(parsePatch({ wait: { for: 'x', by: null, until: null } }), { wait: { for: 'x' } })
  assert.deepEqual(parsePatch({ wait: null }), { wait: null })
  for (const bad of [
    'soon',
    [],
    {},
    { for: '  ' },
    { for: 5 },
    { by: '' },
    { by: 3 },
    { until: 'soon' },
    { until: '5' },
    { until: '2026-13-45' },
    { until: '2026-12-20 junk' },
    { until: '2026-12-20T09' },
    { until: '2026-12-20T09:00:00Z junk' },
    { for: 'x', reason: 'y' },
    { for: 'x'.repeat(WAIT_FOR_MAX + 1) }
  ]) {
    assert.equal(typeof parsePatch({ wait: bad }), 'string', JSON.stringify(bad))
  }
})

test('isoTime: a date or a full ISO date-time with an optional zone, nothing after it', () => {
  assert.equal(isoTime('2026-12-20'), new Date(2026, 11, 20).toISOString(), 'a date alone: local midnight, not UTC')
  assert.equal(isoTime(' 2026-12-20 '), new Date(2026, 11, 20).toISOString())
  assert.equal(isoTime('2026-12-20T09:00:00Z'), '2026-12-20T09:00:00.000Z')
  assert.equal(isoTime('2026-12-20T09:00'), new Date('2026-12-20T09:00').toISOString())
  assert.equal(isoTime('2026-12-20T09:00:00.5+02:00'), '2026-12-20T07:00:00.500Z')
  assert.equal(isoTime(' 2026-12-20T09:00:00-0130 '), '2026-12-20T10:30:00.000Z')
  for (const bad of [
    '2026-12-20 junk',
    'next sprint',
    '2026-12-20T',
    '2026-12-20T9:00',
    '2026-12-20T09:00:00Zjunk',
    '2026-02-30x',
    '2026-02-30',
    '20261220',
    '0999-01-01',
    '2026-12-20T24:00:00Z'
  ]) {
    assert.equal(isoTime(bad), null, bad)
  }
})

test('updateTodo sets, replaces and clears a wait; the status stays', () => {
  const list = [todo({ id: 'a' })]
  const set = updateTodo(list, 'a', { wait: { for: 'Sam' } }, 5)!
  assert.deepEqual(set.todo.wait, { for: 'Sam' })
  assert.equal(set.todo.status, 'ready')
  assert.equal(set.todo.updatedAt, 5)
  const replaced = updateTodo(set.todos, 'a', { wait: { until: '2026-12-20T09:00:00.000Z' } }, 6)!
  assert.deepEqual(replaced.todo.wait, { until: '2026-12-20T09:00:00.000Z' })
  const cleared = updateTodo(replaced.todos, 'a', { wait: null }, 7)!
  assert.equal('wait' in cleared.todo, false)
  assert.equal(cleared.todo.updatedAt, 7)
  // Clearing what is not there is no change.
  assert.equal(updateTodo(cleared.todos, 'a', { wait: null }, 8)!.todo.updatedAt, 7)
})

test('releaseWaits: a done or deleted blocker and a passed time release; a bare for stays', () => {
  const list = [
    todo({ id: 'blocker', status: 'done' }),
    todo({ id: 'open' }),
    todo({ id: 'a', wait: { by: 'blocker' } }),
    todo({ id: 'b', wait: { by: 'gone' } }),
    todo({ id: 'c', wait: { until: '2026-12-11T09:59:59.000Z' } }),
    todo({ id: 'd', wait: { for: 'Sam', by: 'blocker', until: '2026-12-11T10:00:00.000Z' } }),
    todo({ id: 'e', wait: { for: 'Sam' } }),
    todo({ id: 'f', wait: { by: 'open', until: '2026-12-12T10:00:00.000Z' } })
  ]
  const next = releaseWaits(list, NOW)!
  const of = (id: string): Todo => next.find((t) => t.id === id)!
  for (const id of ['a', 'b', 'c']) {
    assert.equal('wait' in of(id), false, id)
    // No updatedAt stamp: a file edited with a newer `updated` must still win over the release.
    assert.equal(of(id).updatedAt, 0)
    assert.equal(of(id).status, 'ready')
  }
  assert.deepEqual(of('d').wait, { for: 'Sam' })
  assert.equal(of('d').updatedAt, 0)
  assert.equal(of('e'), list[6])
  assert.equal(of('f'), list[7])
  assert.equal(releaseWaits(next, NOW), null)
  assert.equal(releaseWaits([todo({ id: 'plain' })], NOW), null)
})

test('releaseWaits leaves done to-dos as they are, so their files are not rewritten', () => {
  const done = todo({ id: 'd', status: 'done', wait: { by: 'gone', until: '2020-01-01T00:00:00.000Z' } })
  assert.equal(releaseWaits([done], NOW), null)
})

test('waitProblem refuses itself, a missing or done blocker, and loops of any length', () => {
  const list = [
    todo({ id: 'a', ref: 'AR-1' }),
    todo({ id: 'b', ref: 'AR-2', wait: { by: 'a' } }),
    todo({ id: 'c', ref: 'AR-3', wait: { by: 'b' } }),
    todo({ id: 'd', ref: 'AR-4', status: 'done' })
  ]
  assert.match(waitProblem(list, 'a', 'a')!, /itself/)
  assert.match(waitProblem(list, 'a', 'zz')!, /no to-do/)
  assert.match(waitProblem(list, 'a', 'd')!, /AR-4 is already done/)
  assert.match(waitProblem(list, 'a', 'b')!, /AR-2 already waits on this to-do/)
  assert.match(waitProblem(list, 'a', 'c')!, /AR-3 already waits on this to-do/)
  assert.equal(waitProblem(list, 'c', 'a'), null)
  assert.equal(waitProblem(list, 'd', 'a'), null)
})

test('parseTodos: no wait field loads as not waiting; a stored wait is kept; junk is dropped', () => {
  const base = { id: 'a', title: 'A', status: 'ready' }
  const [plain] = parseTodos([base])
  assert.equal('wait' in plain, false)
  const [kept] = parseTodos([{ ...base, wait: { for: 'Sam', by: 'b', until: '2026-12-20T09:00:00.000Z' } }])
  assert.deepEqual(kept.wait, { for: 'Sam', by: 'b', until: '2026-12-20T09:00:00.000Z' })
  const [part] = parseTodos([{ ...base, wait: { for: 3, by: 'b', until: 'soon' } }])
  assert.deepEqual(part.wait, { by: 'b' })
  for (const junk of [null, 'x', [], {}, { for: '' }]) {
    assert.equal('wait' in parseTodos([{ ...base, wait: junk }])[0], false, JSON.stringify(junk))
  }
})

test('waiting filter: open to-dos with a wait; active still shows them; counts', () => {
  const list = [
    todo({ id: 'a', order: 0, wait: { for: 'Sam' } }),
    todo({ id: 'b', order: 1, status: 'backlog', wait: { by: 'a' } }),
    todo({ id: 'c', order: 2, status: 'done', wait: { for: 'old' } }),
    todo({ id: 'd', order: 3 })
  ]
  assert.deepEqual(list.map(isWaiting), [true, true, false, false])
  assert.deepEqual(visibleTodos(list, 'waiting', '').map((t) => t.id), ['a', 'b'])
  assert.deepEqual(visibleTodos(list, 'active', '').map((t) => t.id), ['a', 'd'])
  assert.equal(matchesStatus(list[0], 'all'), true)
  assert.equal(counts(list).waiting, 2)
  assert.equal(counts(list).active, 2)
})


test('nextWaitDelay: the earliest open until, at least 0, capped below the timer limit', () => {
  const at = (iso: string, over: Partial<Todo> = {}): Todo => todo({ id: iso, wait: { until: iso }, ...over })
  assert.equal(nextWaitDelay([todo({ id: 'a', wait: { for: 'Sam' } })], NOW), null)
  assert.equal(nextWaitDelay([at('2026-12-11T10:00:05.000Z'), at('2026-12-11T10:00:02.000Z')], NOW), 2000)
  assert.equal(nextWaitDelay([at('2026-12-11T09:00:00.000Z')], NOW), 0)
  assert.equal(nextWaitDelay([at('2026-12-11T10:00:01.000Z', { status: 'done' })], NOW), null)
  assert.equal(nextWaitDelay([at('2027-06-01T00:00:00.000Z')], NOW), WAIT_TIMER_MAX_MS)
  assert.equal(nextWaitDelay([at('2026-12-11T10:00:05.000Z')], NOW, 1000), 1000)
  assert.ok(WAIT_TIMER_MAX_MS < 2 ** 31 - 1)
})
