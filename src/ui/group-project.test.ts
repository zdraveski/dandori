import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { listGroups, listHtml, parseUi, sortItems, sortMenuHtml } from './view'

const todo = (id: string, extra: Partial<Todo> = {}): Todo => ({
  id,
  ref: `AR-${id}`,
  title: `Task ${id}`,
  status: 'ready',
  priority: null,
  tags: [],
  links: [],
  description: '',
  notes: '',
  project: null,
  parentId: null,
  sessions: [],
  codeFolder: null,
  createdAt: 1,
  updatedAt: 1,
  ...extra
} as Todo)

const all = [
  todo('1', { project: 'Zoo' }),
  todo('2', { project: 'App', status: 'done' }),
  todo('3'),
  todo('4', { project: 'app', status: 'doing' }),
  todo('5', { project: 'App' })
]

const groups = (byProject: boolean, nested = false, todos = all) =>
  listGroups(todos, 'all', '', 'any', new Map(), nested, byProject).map((g) => [g.key, g.items.map((i) => i.t.id).join()])

const list = (byProject: boolean, todos = all): string =>
  listHtml(todos, 'all', '', 'any', {}, true, new Map(), {}, false, todos, null, 0, null, new Map(), null, undefined, byProject)

test('one group per project, by name, none last; inside in status order; case does not split a project', () => {
  assert.deepEqual(groups(true), [['proj:app', '4,5,2'], ['proj:zoo', '1'], ['proj:', '3']])
  assert.equal(groups(false)[0]![0], 'doing')
})

test('a nested sub-issue stays under its parent, whatever its project', () => {
  const family = [todo('1', { project: 'App' }), todo('2', { project: 'Zoo', parentId: '1' })]
  assert.deepEqual(groups(true, true, family), [['proj:app', '1,2']])
})

test('a heading says done of total, rows drop the chip it already names, and nothing drops a status there', () => {
  const html = list(true)
  assert.ok(html.includes('<span class="group-name" title="App">App</span><span class="n">1/3</span>'))
  assert.ok(html.includes('<span class="group-name" title="No project">No project</span><span class="n">0/1</span>'))
  assert.ok(!html.includes('title="Project: App"'))
  assert.ok(!html.includes('data-drop-status'))
  assert.ok(list(false).includes('data-drop-status'))
})

test('one project alone still has its heading', () => {
  assert.ok(list(true, [todo('1', { project: 'App' })]).includes('<span class="group-name" title="App">App</span><span class="n">0/1</span>'))
})

test('the Sort menu offers the grouping only where asked, and the choice is kept', () => {
  assert.ok(!sortItems().some((i) => i.value.startsWith('group:')))
  const items = sortItems('project').filter((i) => i.value.startsWith('group:'))
  assert.deepEqual(items.map((i) => [i.value, i.on]), [['group:status', false], ['group:project', true]])
  assert.ok(sortMenuHtml('manual', false, -1, 'project').includes('>By project</span>'))
  assert.equal(sortItems('project')[0]!.hint, undefined, 'nothing is dragged to reorder under project headings')
  assert.equal(parseUi({ group: 'project' }).group, 'project')
  assert.equal(parseUi({ group: 'status' }).group, undefined)
})

test('the panel draws, steps through and saves the grouping', async () => {
  const app = await readUiApp()
  assert.match(app, /saveUi\(\{ group: /)
  assert.match(app, /leaving, ui\.subs === 'parent', byProject\(\)\)/)
})
