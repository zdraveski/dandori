import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { changedKeys, enteredRows, flipPlan, glideMs, parseMs, type Box, freedIds, waitingIds, keepEntering, type Entering } from './motion'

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

test('freed: waiting at the last render, open and not waiting now', () => {
  const before = waitingIds([
    todo({ id: 'a', wait: { by: 'b' } }),
    todo({ id: 'c', wait: { for: 'Sam' } }),
    todo({ id: 'd', wait: { until: '2026-12-11T10:00:00.000Z' } }),
    todo({ id: 'e', wait: { for: 'x' } }),
    todo({ id: 'g', status: 'done', wait: { for: 'x' } })
  ])
  assert.deepEqual([...before].sort(), ['a', 'c', 'd', 'e'], 'a done to-do does not wait')
  const now = [
    todo({ id: 'a' }),
    todo({ id: 'c', wait: { for: 'Sam' } }),
    todo({ id: 'd', status: 'done', doneAt: 1 }),
    todo({ id: 'f' })
  ]
  // a: released; c: still waits; d: done (it left, nothing to glow); e: gone; f: never waited.
  assert.deepEqual(freedIds(before, now), ['a'])
  assert.deepEqual(freedIds(new Set(), now), [], 'first render: nothing')
})

test('entered: Agents now rows new since the last draw; the first draw animates none', () => {
  assert.deepEqual(enteredRows(null, ['a t1', 'b t2']), [])
  assert.deepEqual(enteredRows(new Set(['a t1']), ['a t1', 'b t2']), ['b t2'])
  assert.deepEqual(enteredRows(new Set(['a t1', 'b t2']), ['a t1']), [])
})

const box = (x: number, y: number, w = 200, h = 34): Box => ({ x, y, w, h })

test('flip plan: kept items that moved glide from where they were; still ones stay put', () => {
  const before = new Map([
    ['a', box(0, 0)],
    ['b', box(0, 34)],
    ['c', box(0, 68)]
  ])
  const after = new Map([
    ['b', box(0, 0)],
    ['a', box(0, 34)],
    ['c', box(0.4, 68)]
  ])
  const plan = flipPlan(before, after)
  assert.deepEqual(plan.moves, [
    { key: 'b', dx: 0, dy: 34 },
    { key: 'a', dx: 0, dy: -34 }
  ], 'c moved under a pixel: no glide')
  assert.deepEqual(plan.enters, [])
  assert.equal(plan.swap, false)
})

test('flip plan: a card that changed column glides across; its new size shows at once, never stretched from the old', () => {
  const plan = flipPlan(new Map([['a', box(0, 40, 230, 60)]]), new Map([['a', box(242, 40, 230, 80)]]))
  assert.deepEqual(plan.moves, [{ key: 'a', dx: -242, dy: 0 }])
})

test('flip plan: new items enter only when something stayed; a full swap fades as one', () => {
  const before = new Map([['a', box(0, 0)]])
  assert.deepEqual(flipPlan(before, new Map([['a', box(0, 0)], ['n', box(0, 34)]])).enters, ['n'])
  const swapped = flipPlan(before, new Map([['x', box(0, 0)], ['y', box(0, 34)]]))
  assert.deepEqual(swapped.enters, [], 'nothing kept: no row-by-row entrance')
  assert.equal(swapped.swap, true)
  const first = flipPlan(new Map(), new Map([['a', box(0, 0)]]))
  assert.deepEqual([first.moves, first.enters, first.swap], [[], [], false], 'first draw: still')
  assert.equal(flipPlan(before, new Map()).swap, false, 'emptied: nothing to fade in')
})

test('glide time grows with the distance, within bounds', () => {
  assert.ok(glideMs(0, 34) < glideMs(0, 200))
  assert.ok(glideMs(0, 2) >= 200)
  assert.ok(glideMs(4000, 4000) <= 460)
  assert.equal(glideMs(30, 40), glideMs(-30, -40), 'direction does not matter')
})

test('changed keys: present before and after with another value', () => {
  const before = new Map([
    ['a', 'working'],
    ['b', 'idle'],
    ['c', 'done']
  ])
  const after = new Map([
    ['a', 'waiting'],
    ['b', 'idle'],
    ['d', 'working']
  ])
  assert.deepEqual(changedKeys(before, after), ['a'])
})

test('parseMs reads CSS times and falls back on anything else', () => {
  assert.equal(parseMs('260ms', 1), 260)
  assert.equal(parseMs(' 0.3s ', 1), 300)
  assert.equal(parseMs('', 120), 120)
  assert.equal(parseMs('fast', 120), 120)
})

test('a row still sliding in goes on from where it was after another draw', () => {
  const made = () => {
    const classes = new Set<string>()
    return { classes, classList: { add: (c: string) => void classes.add(c) }, style: { animationDelay: '' } }
  }
  const state: Entering = new Map()
  const first = made()
  assert.deepEqual(keepEntering(state, [['a', first]], new Set(['a']), 1000, 260), [first])
  assert.ok(first.classes.has('is-entering'))
  assert.equal(first.style.animationDelay, '')

  // The same element, its class stripped by an in-place update: the same delay, so it does not jump ahead.
  first.classes.clear()
  assert.deepEqual(keepEntering(state, [['a', first]], new Set(), 1100, 260), [], 'no second listener')
  assert.ok(first.classes.has('is-entering'))
  assert.equal(first.style.animationDelay, '')

  // A new element: it starts as far in as the old one was.
  const second = made()
  assert.deepEqual(keepEntering(state, [['a', second]], new Set(), 1100, 260), [second])
  assert.equal(second.style.animationDelay, '-100ms')

  const third = made()
  assert.deepEqual(keepEntering(state, [['a', third]], new Set(), 1300, 260), [])
  assert.ok(!third.classes.has('is-entering'), 'the slide is over')
  assert.equal(state.size, 0)
})
