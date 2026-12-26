import { readUiApp, readUiCss } from './test-css'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { capLimit, listGroups, listHtml } from './view'

const todo = (id: string, patch: Partial<Todo> = {}): Todo => ({
  id, ref: '', parentId: null, title: `T ${id}`, status: 'ready', priority: null, tags: [], project: null,
  description: '', notes: '', links: [], sessions: [], order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...patch
}) as Todo

const many = (n: number, patch: Partial<Todo> = {}, prefix = 'r'): Todo[] => Array.from({ length: n }, (_, i) => todo(`${prefix}${i}`, { order: i, ...patch }))
const drawn = (html: string): string[] => [...html.matchAll(/data-drag-id="([^"]+)"/g)].map((m) => m[1])
const html = (todos: Todo[], limits = new Map<string, number>(), nested = false): string =>
  listHtml(todos, 'active', '', 'any', {}, true, new Map(), {}, nested, todos, null, Date.now(), null, limits)

test('a group of 100 draws every row and no button', () => {
  const out = html(many(100))
  assert.equal(drawn(out).length, 100)
  assert.ok(!out.includes('more-rows'))
})

test('a larger group draws 100 rows, counts them all, and offers the rest', () => {
  const out = html([...many(250), ...many(3, { status: 'doing' }, 'd')])
  assert.equal(drawn(out).length, 103)
  assert.match(out, /aria-label="Ready, 250 to-dos"/)
  assert.match(out, /<button class="sec-more group-more" type="button" data-action="more-rows" data-value="ready">Show more, 150 hidden<span class="sr-only"> in Ready<\/span><\/button>/)
})

test('a raised limit draws more of that group only', () => {
  const todos = [...many(250), ...many(150, { status: 'doing' }, 'd')]
  assert.equal(drawn(html(todos, new Map([['ready', 200]]))).length, 300)
})

test('sub-issues stay with their parent across the cut', () => {
  const todos = [...many(99), todo('p', { order: 99 }), ...many(3, { parentId: 'p' }, 'c'), todo('z', { order: 200 })]
  const out = html(todos, new Map(), true)
  assert.deepEqual(drawn(out).slice(99), ['p', 'c0', 'c1', 'c2'])
  assert.match(out, /Show more, 1 hidden/)
})

test('a Waiting group is capped too', () => {
  const todos = many(120, { wait: { for: 'Sam' } } as Partial<Todo>)
  const out = listHtml(todos, 'waiting', '', 'any', {})
  assert.equal(drawn(out).length, 100)
  assert.match(out, /data-value="wait-for">Show more, 20 hidden/)
})

test('capLimit is the limit that shows a hidden to-do, and null when it already shows', () => {
  const groups = listGroups(many(250), 'active', '', 'any')
  assert.equal(capLimit(groups, new Map(), 'r99'), null)
  assert.deepEqual(capLimit(groups, new Map(), 'r100'), { key: 'ready', limit: 101 })
  assert.equal(capLimit(groups, new Map([['ready', 200]]), 'r150'), null)
  assert.equal(capLimit(groups, new Map(), 'nope'), null)
})

test('app: the button shows 100 more and focuses the first new row; hidden rows are revealed where the app points at one', async () => {
  const app = await readUiApp()
  const part = (from: string, size = 1600): string => {
    const at = app.indexOf(from)
    assert.ok(at >= 0, from)
    return app.slice(at, at + size)
  }
  assert.match(part("case 'more-rows'", 900), /limits\.set\(.*PAGE_ROWS[\s\S]*\.focus\(/)
  assert.match(part('function noteLanded('), /capped\(todo\)/)
  assert.match(part('function showAdded('), /uncap\(todo\.id\)/)
  assert.match(part('async function undoDelete('), /uncap\(id\)/)
  assert.match(part('function showNext('), /uncap\(backRow\)/)
  assert.match(part('function draw(', 8000), /#list \[data-drag-id\]:not\(\.is-leaving\)/)
  // Keyboard and drag moves read the whole group, hidden rows too.
  assert.match(part('function reorderKey('), /groupSlots\(/)
  assert.match(part('function dropped(', 2600), /groupSlots\([\s\S]*uncap\(id\)/)
  // Not saved.
  assert.ok(!/saveUi\([^)]*limits/.test(app))
})

test('the group button keeps its indent: its rule outranks the shared button padding', async () => {
  const css = await readUiCss()
  assert.match(css, /\.sec-more\.group-more \{\s*padding-left: 8px;/)
})
