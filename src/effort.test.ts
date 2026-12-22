import { assert, test } from 'orca/testing'
import { addSpent, ESTIMATE_MAX, finishedRunMs, finishedRuns, minutesText, parseEffort, parseEstimate, RUN_MAX_MS, withEstimate } from './effort'
import type { Session, Todo } from './model'

const run = (over: Partial<Session> = {}): Session => ({
  workspaceId: 'ws1',
  workspace: 'web',
  branch: null,
  agent: 'claude',
  terminalId: 't1',
  sessionId: null,
  state: 'working',
  at: 1000,
  startedAt: 1000,
  ...over
})
const todo = (id: string, sessions: Session[] = []): Todo => ({
  id,
  ref: '',
  title: id,
  status: 'doing',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions,
  project: null,
  parentId: null,
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null
})

test('an estimate reads the ways a person writes a time', () => {
  assert.equal(parseEstimate('90'), 90)
  assert.equal(parseEstimate('45m'), 45)
  assert.equal(parseEstimate('2h'), 120)
  assert.equal(parseEstimate('1h30m'), 90)
  assert.equal(parseEstimate('1h 30'), 90)
  assert.equal(parseEstimate('1.5h'), 90)
  assert.equal(parseEstimate('1d'), 480)
  assert.equal(parseEstimate(' 2H '), 120)
  assert.equal(parseEstimate(''), null)
  assert.equal(parseEstimate('30d,2h21m'), 30 * 480 + 141)
  assert.equal(parseEstimate('1h, 30m'), 90)
  assert.equal(parseEstimate('40d'), 40 * 480)
})

test('an estimate that is not a time, is zero or is too long is refused', () => {
  for (const bad of ['abc', '0', '0h', '-5', '2 weeks', '1h30x', ',', '41d', '321h', String(ESTIMATE_MAX + 1)]) assert.equal(parseEstimate(bad), undefined, bad)
})

test('minutes read back short', () => {
  assert.equal(minutesText(45), '45m')
  assert.equal(minutesText(120), '2h')
  assert.equal(minutesText(90), '1h 30m')
})

test('a run that finishes adds its time once; a run still working, or done before, adds none', () => {
  const working = todo('a', [run()])
  const finished = todo('a', [run({ state: 'done', at: 61_000 })])
  assert.equal(finishedRunMs(working, finished), 60_000)
  assert.equal(finishedRunMs(finished, finished), 0, 'done before')
  assert.equal(finishedRunMs(todo('a'), finished), 0, 'a run first seen already done has no known start')
  assert.equal(finishedRunMs(working, todo('a', [run({ at: 5000 })])), 0, 'still working')
})

test('a run left open for weeks adds a day at most', () => {
  assert.equal(finishedRunMs(todo('a', [run()]), todo('a', [run({ state: 'done', at: 1000 + 30 * RUN_MAX_MS })])), RUN_MAX_MS)
})

test('finishedRuns names only the to-dos a save finished a run of', () => {
  const before = [todo('a', [run()]), todo('b', [run()])]
  const after = [todo('a', [run({ state: 'done', at: 7000 })]), before[1]!]
  assert.deepEqual([...finishedRuns(before, after)], [['a', 6000]])
})

test('time adds up across runs, an estimate stays, and a removed to-do drops out', () => {
  let state = addSpent({}, new Map([['a', 60_000]]), new Set(['a', 'b']))
  state = withEstimate(state, 'a', 90)
  state = addSpent(state, new Map([['a', 30_000]]), new Set(['a', 'b']))
  assert.deepEqual(state, { a: { estimate: 90, spent: 90_000 } })
  assert.deepEqual(addSpent(state, new Map(), new Set(['b'])), {})
})

test('clearing an estimate keeps the time spent, and drops an entry with neither', () => {
  assert.deepEqual(withEstimate({ a: { estimate: 30, spent: 5000 } }, 'a', null), { a: { spent: 5000 } })
  assert.deepEqual(withEstimate({ a: { estimate: 30 } }, 'a', null), {})
})

test('stored state keeps only counts', () => {
  const read = parseEffort({ a: { estimate: 30.4, spent: 5000 }, b: { estimate: -1, spent: 'x' }, c: 'nope', d: { estimate: ESTIMATE_MAX + 1 } })
  assert.deepEqual(read.a, { estimate: 30, spent: 5000 })
  assert.equal(read.b, undefined)
  assert.equal(read.c, undefined)
  assert.equal(read.d, undefined)
  assert.deepEqual(Object.keys(parseEffort([])), [])
})
