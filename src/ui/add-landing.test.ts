import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { addedNoteHtml, listHtml, reveal } from './view'

const todo = (patch: Partial<Todo> = {}): Todo => ({
  id: 'a1', ref: 'WEB-3', parentId: null, title: 'Fix login', status: 'ready', priority: null, tags: [], project: 'Web',
  description: '', notes: '', links: [], sessions: [], order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...patch
}) as Todo

const view = { scope: 'all', filter: 'active', query: '', priority: 'any' } as const

test('a new to-do the view shows needs no note', () => {
  assert.equal(reveal(todo(), view), null)
  assert.equal(reveal(todo({ status: 'backlog' }), { ...view, filter: 'backlog' }), null)
})

test('a new to-do hidden by the tab, priority, search or focus says what to change to show it', () => {
  assert.deepEqual(reveal(todo(), { ...view, filter: 'done' }), { filter: 'active' })
  assert.deepEqual(reveal(todo(), { ...view, filter: 'waiting' }), { filter: 'active' })
  assert.deepEqual(reveal(todo({ status: 'backlog' }), view), { filter: 'backlog' })
  assert.deepEqual(reveal(todo(), { ...view, priority: 'high' }), { priority: 'any' })
  assert.deepEqual(reveal(todo(), { ...view, query: 'deploy' }), { query: '' })
  assert.deepEqual(reveal(todo(), { ...view, scope: 'project:Api' }), { scope: 'project:Web' })
  assert.deepEqual(reveal(todo({ project: null }), { ...view, scope: 'project:Api' }), { scope: 'all' })
  assert.deepEqual(reveal(todo({ priority: 'low' }), { ...view, filter: 'done', priority: 'high' }), { filter: 'active', priority: 'any' })
})

test('the note names the to-do and its status, with a Show button', () => {
  const html = addedNoteHtml(todo())
  assert.match(html, /Added <strong>WEB-3<\/strong> to Ready/)
  assert.match(html, /<button class="text-btn" type="button" data-action="show-added">Show<\/button>/)
  assert.match(addedNoteHtml(todo({ ref: '', title: 'a <b>' })), /<strong>a &lt;b&gt;<\/strong>/)
})

test('a row’s priority pill opens a menu of the levels; nothing cycles', async () => {
  const closed = listHtml([todo()], 'active', '', 'any', {})
  assert.match(closed, /<span class="menu prio" data-menu="prio:a1"><button class="menu-button" type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" data-action="menu" data-value="prio:a1" data-id="a1" aria-label="Priority No priority, change"/)
  assert.ok(!closed.includes('data-action="cycle"') && !closed.includes('role="listbox"'))
  const open = listHtml([todo({ priority: 'med' })], 'active', '', 'any', {}, true, new Map(), {}, false, undefined, null, Date.now(), { name: 'prio:a1', active: 0 })
  assert.match(open, /aria-expanded="true"[^>]*aria-controls="menu-prio_3a_a1-list" aria-activedescendant="menu-prio_3a_a1-0"/)
  assert.deepEqual([...open.matchAll(/data-action="menu-pick" data-menu="prio:a1" data-value="(\w+)"/g)].map((m) => m[1]), ['high', 'med', 'low', 'none'])
  assert.match(open, /aria-selected="true" data-action="menu-pick" data-menu="prio:a1" data-value="med"/)
  const done = listHtml([todo({ status: 'done', doneAt: 1 })], 'done', '', 'any', {})
  assert.match(done, /data-value="prio:a1" data-id="a1"[^>]* disabled>/)
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /name\.startsWith\('prio:'\)/)
  assert.ok(!app.includes('cyclePriority'))
})

test('app: an add that lands out of view says so, on the panel and the board', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /case 'show-added'/)
  assert.match(app, /announce\(`Added /)
  for (const page of ['src/ui/panel.html', 'src/ui/board.html']) assert.match(await readFile(page, 'utf8'), /<p id="add-note" class="filter-note" hidden><\/p>/)
})
