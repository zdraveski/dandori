import { assert, test } from 'orca/testing'
import type { Todo } from '../../model'
import { boardHtml, listHtml } from './list-board'

const makeTodo = (i: number, extra: Partial<Todo> = {}): Todo => ({
  id: `t-${i}`,
  ref: `DD-${i}`,
  title: `Task number ${i}`,
  status: i % 3 === 0 ? 'doing' : i % 3 === 1 ? 'ready' : 'review',
  priority: i % 4 === 0 ? 'high' : null,
  tags: i % 5 === 0 ? ['perf'] : [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: i % 2 === 0 ? 'Core' : null,
  parentId: null,
  order: i,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  doneAt: null,
  ...extra
})

test('list-board memoization: invalidates when due day, doing quiet days, menu, or colors change on same Todo ref', () => {
  const day1 = Date.UTC(2026, 11, 20, 12, 0)
  const day4 = day1 + 4 * 86_400_000
  const t = makeTodo(1, { status: 'doing', due: '2026-12-20', updatedAt: day1, tags: ['ui'] })
  const a = listHtml([t], 'active', '', 'any', { ui: 'blue' }, true, new Map(), {}, false, [t], null, day1)
  const b = listHtml([t], 'active', '', 'any', { ui: 'blue' }, true, new Map(), {}, false, [t], null, day4)
  assert.notEqual(a, b, 'advancing 4 days must update overdue and quiet badges')
  assert.match(b, /Overdue/)
  assert.match(b, /quiet 4d/)

  const c = listHtml([t], 'active', '', 'any', { ui: 'red' }, true, new Map(), {}, false, [t], null, day1)
  assert.notEqual(a, c, 'changing tag color must invalidate cached row HTML')

  const boardA = boardHtml([t], '', 'any', { ui: 'blue' }, true, new Map(), {}, [t], day1)
  const boardB = boardHtml([t], '', 'any', { ui: 'blue' }, true, new Map(), {}, [t], day4)
  assert.notEqual(boardA, boardB, 'board card memoization must invalidate on date/quiet changes')
})

test('list-board memoization: repeated 200-todo list renders stay deterministic and fast', () => {
  const todos = Array.from({ length: 200 }, (_, i) => makeTodo(i + 1))
  const now = Date.UTC(2026, 11, 25, 12, 0)
  const first = listHtml(todos, 'active', '', 'any', { perf: 'blue' }, true, new Map(), { core: 'green' }, false, todos, null, now)
  const start = performance.now()
  let second = ''
  for (let i = 0; i < 10; i++) {
    second = listHtml(todos, 'active', '', 'any', { perf: 'blue' }, true, new Map(), { core: 'green' }, false, todos, null, now)
  }
  const elapsedMs = performance.now() - start
  assert.equal(second, first)
  assert.ok(elapsedMs < 1500, `10x 200-todo memoized renders took ${elapsedMs.toFixed(1)}ms`)
})
