import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { dragMove, keyMove } from './reorder'
import { boardGroups, boardHtml, canNest, capLimit, listHtml } from './view'

const todo = (id: string, patch: Partial<Todo> = {}): Todo => ({
  id, ref: '', parentId: null, title: `T ${id}`, status: 'ready', priority: null, tags: [], project: null,
  description: '', notes: '', links: [], sessions: [], order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...patch
}) as Todo

const many = (n: number, patch: Partial<Todo> = {}, prefix = 'r'): Todo[] => Array.from({ length: n }, (_, i) => todo(`${prefix}${i}`, { order: i, ...patch }))
const drawn = (html: string): string[] => [...html.matchAll(/data-drag-id="([^"]+)"/g)].map((m) => m[1])
const board = (todos: Todo[], limits = new Map<string, number>(), query = ''): string =>
  boardHtml(todos, query, 'any', {}, true, new Map(), {}, todos, Date.now(), limits)

test('a column of 100 draws every card and no button', () => {
  const out = board(many(100))
  assert.equal(drawn(out).length, 100)
  assert.ok(!out.includes('more-rows'))
})

test('a larger column draws 100 cards, counts them all, and offers the rest outside the drop zone', () => {
  const out = board([...many(250), ...many(3, { status: 'doing' }, 'd')])
  assert.equal(drawn(out).length, 103)
  assert.match(out, /aria-label="Ready, 250 to-dos"/)
  assert.match(out, /<span class="n">250<\/span>/)
  assert.match(out, /<\/article><\/div><button class="sec-more group-more" type="button" data-action="more-rows" data-value="col-ready">Show more, 150 hidden<span class="sr-only"> in Ready<\/span><\/button>/)
})

test('a raised limit draws more of that column only, and search results are capped too', () => {
  const todos = [...many(250), ...many(150, { status: 'doing' }, 'd')]
  assert.equal(drawn(board(todos, new Map([['col-ready', 200]]))).length, 300)
  // The list's limit for the same status is its own.
  assert.equal(drawn(board(todos, new Map([['ready', 200]]))).length, 200)
  assert.equal(drawn(board(todos, new Map(), 'T r')).length, 100)
})

test('capLimit is the limit that shows a hidden card', () => {
  const groups = boardGroups(many(250), '', 'any')
  assert.equal(capLimit(groups, new Map(), 'r99'), null)
  assert.deepEqual(capLimit(groups, new Map(), 'r100'), { key: 'col-ready', limit: 101 })
})

test('moves in a capped column keep the hidden cards in place', () => {
  const todos = many(150)
  const slots = boardGroups(todos, '', 'any')
    .find((g) => g.key === 'col-ready')!
    .items.map((i) => ({ id: i.t.id, child: false, leaving: false }))
  const find = (id: string): Todo | undefined => todos.find((t) => t.id === id)
  // Dropped below the last drawn card: app.ts passes the first hidden one as `over`.
  assert.deepEqual(dragMove(slots, 'r5', false, 'r100', 'ready', find), { status: 'ready', beforeId: 'r100' })
  assert.deepEqual(keyMove(slots, 'r99', 'ready', 1, find)?.move, { status: 'ready', beforeId: 'r101' })
})

test('app: board moves read the whole column, and the board reveals and extends like the list', async () => {
  const app = await readUiApp()
  const part = (from: string, size = 1600): string => {
    const at = app.indexOf(from)
    assert.ok(at >= 0, from)
    return app.slice(at, at + size)
  }
  assert.match(part('const groupsNow ='), /boardGroups\(/)
  assert.match(part('function groupSlots(', 600), /#board[\s\S]*col-/)
  assert.match(part('function draw(', 6000), /#board \[data-drag-id\]:not\(\.is-leaving\)[\s\S]*uncap\([\s\S]*boardHtml\([^\n]*limits/)
  assert.match(part("case 'more-rows'", 1000), /#board/)
})

test('parent choices and nesting keep their results', () => {
  const todos = [todo('p'), todo('c', { parentId: 'p' }), todo('x')]
  assert.equal(canNest(todos, 'x', 'p'), true)
  assert.equal(canNest(todos, 'p', 'x'), false)
  assert.equal(canNest(todos, 'c', 'p'), false)
  assert.equal(canNest(todos, 'x', 'c'), false)
  assert.equal(canNest(todos, 'x', 'x'), false)
  assert.equal(canNest(todos, 'x', 'gone'), false)
  // Sub-issues keep the shown order, not the age order.
  const family = [todo('p'), todo('c2', { parentId: 'p', order: 1, createdAt: 2 }), todo('c1', { parentId: 'p', order: 2, createdAt: 1 })]
  assert.deepEqual(drawn(listHtml(family, 'active', '', 'any', {}, true, new Map(), {}, true)), ['p', 'c2', 'c1'])
})
