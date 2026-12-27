import { assert, test } from 'orca/testing'
import type { Todo } from '../../model'
import { WORKING_LONG_MS } from '../working'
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

test('list-board memoization: open actions menu snooze hints and exact live session/quiet transitions never go stale', () => {
  // 1. Open row/card actions menu bypasses cache so Snooze "1 hour" hints stay current across clock ticks.
  const plain = makeTodo(7, { status: 'ready', sessions: [] })
  const t0 = new Date(2026, 11, 25, 11, 0, 0).getTime()
  const t5h = new Date(2026, 11, 25, 16, 0, 0).getTime()
  const openMenu = { name: 'row:t-7', active: 0 }
  const row0 = listHtml([plain], 'active', '', 'any', {}, true, new Map(), {}, false, [plain], null, t0, openMenu)
  const row5 = listHtml([plain], 'active', '', 'any', {}, true, new Map(), {}, false, [plain], null, t5h, openMenu)
  assert.notEqual(row0, row5, 'open row actions menu must update snooze hints as time advances')
  const card0 = boardHtml([plain], '', 'any', {}, true, new Map(), {}, [plain], t0, new Map(), undefined, openMenu)
  const card5 = boardHtml([plain], '', 'any', {}, true, new Map(), {}, [plain], t5h, new Map(), undefined, openMenu)
  assert.notEqual(card0, card5, 'open board card actions menu must update snooze hints as time advances')

  // 2. Crossing WORKING_LONG_MS within a single 15-second window updates immediately from working -> stuck.
  const startedAt = t0
  const workingTodo = makeTodo(8, {
    status: 'doing',
    updatedAt: t0,
    sessions: [{ agent: 'claude', workspaceId: 'ws-1', workspace: 'web', branch: 'main', terminalId: 'term-8', sessionId: 's-8', state: 'working', startedAt: t0, at: t0 }]
  })
  const justBefore = startedAt + WORKING_LONG_MS - 1_000
  const justAfter = startedAt + WORKING_LONG_MS + 1_000
  const liveBefore = { working: { asked: justBefore, since: { 'term-8': startedAt } }, stale: new Set<string>() }
  const liveAfter = { working: { asked: justAfter, since: { 'term-8': startedAt } }, stale: new Set<string>() }
  const htmlBefore = listHtml([workingTodo], 'active', '', 'any', {}, true, new Map(), {}, false, [workingTodo], null, justBefore, null, new Map(), null, liveBefore)
  const htmlAfter = listHtml([workingTodo], 'active', '', 'any', {}, true, new Map(), {}, false, [workingTodo], null, justAfter, null, new Map(), null, liveAfter)
  assert.match(htmlBefore, /· working/)
  assert.match(htmlAfter, /· stuck 30m/)
  const cardBefore = boardHtml([workingTodo], '', 'any', {}, true, new Map(), {}, [workingTodo], justBefore, new Map(), liveBefore)
  const cardAfter = boardHtml([workingTodo], '', 'any', {}, true, new Map(), {}, [workingTodo], justAfter, new Map(), liveAfter)
  assert.match(cardBefore, /· working/)
  assert.match(cardAfter, /· stuck 30m/)

  // 3. Usage limit resetsAt crossing now updates sessionChip immediately using `now`.
  const limitTodo = makeTodo(9, {
    status: 'doing',
    updatedAt: t0,
    sessions: [{ agent: 'claude', workspaceId: 'ws-1', workspace: 'web', branch: null, terminalId: 'term-9', sessionId: 's-9', state: null, startedAt: t0, at: t0, stopped: { limit: true, resetsAt: t0 + 5_000 } }]
  })
  const beforeReset = listHtml([limitTodo], 'active', '', 'any', {}, true, new Map(), {}, false, [limitTodo], null, t0 + 2_000)
  const afterReset = listHtml([limitTodo], 'active', '', 'any', {}, true, new Map(), {}, false, [limitTodo], null, t0 + 6_000)
  assert.match(beforeReset, /Usage limit, resets/)
  assert.match(afterReset, /Usage limit reset/)

  // 4. Doing quiet days follow Math.max(updatedAt, ...sessions.at), matching quietHtml.
  const quietTodo = makeTodo(10, {
    status: 'doing',
    updatedAt: t0,
    sessions: [{ agent: 'claude', workspaceId: 'ws-1', workspace: 'web', branch: null, terminalId: 'term-10', sessionId: 's-10', state: 'done', startedAt: t0, at: t0 + 2 * 86_400_000 }]
  })
  const day4 = t0 + 4 * 86_400_000 // 4d after updatedAt, only 2d after session -> not quiet yet
  const day5 = t0 + 5 * 86_400_000 // 3d after session -> quiet 3d
  const q4 = listHtml([quietTodo], 'active', '', 'any', {}, true, new Map(), {}, false, [quietTodo], null, day4)
  const q5 = listHtml([quietTodo], 'active', '', 'any', {}, true, new Map(), {}, false, [quietTodo], null, day5)
  assert.ok(!q4.includes('quiet '), 'not quiet yet when latest session is 2d old')
  assert.match(q5, /quiet 3d/)
})
