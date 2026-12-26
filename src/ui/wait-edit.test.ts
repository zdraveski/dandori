import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo, Wait } from '../model'
import { blockerItems, editWait, localInput, waitByHtml, waitRefusal } from './wait-edit'
import { detailsHtml, waitNote } from './view'

const todo = (id: string, extra: Partial<Todo> = {}): Todo => ({
  id,
  ref: `AR-${id}`,
  title: `Task ${id}`,
  status: 'todo',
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

const NOW = Date.parse('2026-12-12T10:00:00Z')
const LATER = '2026-12-20T09:00:00.000Z'
const list = (wait?: Wait): Todo[] => [todo('1', wait ? { wait } : {}), todo('2'), todo('3', { wait: { by: '1' } })]

test('a typed "who or what" sets the wait, on one line', () => {
  assert.deepEqual(editWait(list(), '1', { for: '  Ana \n to reply ' }, NOW), { wait: { for: 'Ana to reply' } })
})

test('editing one part keeps the others', () => {
  const todos = list({ for: 'Ana', until: LATER })
  assert.deepEqual(editWait(todos, '1', { for: 'Ben' }, NOW), { wait: { for: 'Ben', until: LATER } })
  assert.deepEqual(editWait(todos, '1', { by: '2' }, NOW), { wait: { for: 'Ana', by: '2', until: LATER } })
  assert.deepEqual(editWait(todos, '1', { until: '' }, NOW), { wait: { for: 'Ana' } })
})

test('an until time is read as local time', () => {
  const local = '2026-12-20T09:30'
  assert.deepEqual(editWait(list(), '1', { until: local }, NOW), { wait: { until: new Date(2026, 11, 20, 9, 30).toISOString() } })
  assert.equal(localInput(new Date(2026, 11, 20, 9, 30).toISOString()), local)
  assert.equal(localInput(undefined), '')
})

test('clearing the last part, or everything, stops the wait', () => {
  assert.deepEqual(editWait(list({ for: 'Ana' }), '1', { for: '' }, NOW), { wait: null })
  assert.deepEqual(editWait(list({ for: 'Ana', until: LATER }), '1', null, NOW), { wait: null })
})

test('nothing changed sends nothing', () => {
  const odd = '2026-12-20T09:00:42.000Z'
  assert.equal(editWait(list(), '1', { for: '  ' }, NOW), null)
  assert.equal(editWait(list(), '1', null, NOW), null)
  assert.equal(editWait(list({ for: 'Ana', until: odd }), '1', { for: 'Ana' }, NOW), null)
  assert.equal(editWait(list({ until: odd }), '1', { until: localInput(odd) }, NOW), null)
})

test('a block loop is refused in plain words', () => {
  assert.deepEqual(editWait(list(), '1', { by: '3' }, NOW), {
    error: 'AR-3 already waits on this to-do, directly or through others; that would be a loop.'
  })
})

test('a time that has passed is refused', () => {
  assert.deepEqual(editWait(list(), '1', { until: '2026-01-01T09:00' }, NOW), { error: 'That time has already passed. Pick a later one.' })
})

test('a refusal from the worker loses its field name', () => {
  assert.equal(waitRefusal('wait.by: AR-2 is already done'), 'AR-2 is already done.')
  assert.equal(waitRefusal('The change could not be saved.'), 'The change could not be saved.')
})

test('the blocker picker lists other open to-dos, narrowed by title or address', () => {
  const todos = [todo('1'), todo('2'), todo('3', { status: 'done' }), todo('14')]
  assert.deepEqual(blockerItems(todos, '1', '').map((i) => i.value), ['2', '14'])
  assert.deepEqual(blockerItems(todos, '1', 'ar-14'), [{ value: '14', label: 'Task 14', hint: 'AR-14' }])
})

test('the blocker shows as a link with a named remove button, only while there is one', () => {
  const todos = list({ by: '2' })
  const html = waitByHtml(todos[0], todos)
  assert.match(html, /data-action="open" data-id="2"/)
  assert.match(html, /data-action="wait-unblock" aria-label="Stop waiting on AR-2"/)
  assert.equal(waitByHtml(todos[1], todos), '')
})

test('under Waiting on, a line says where the to-do is listed and what ends the wait', async () => {
  const note = (wait?: Wait) => waitNote(todo('1', wait ? { wait } : {}))
  assert.equal(note(), '')
  assert.equal(note({ for: 'Ana' }), 'Listed under On hold until you clear it.')
  assert.equal(note({ for: 'Ana', by: '2', until: LATER }), 'Listed under On hold until you clear it.', 'a typed name never lets go by itself')
  assert.equal(note({ until: LATER }), 'Listed under On hold until that time.')
  assert.equal(note({ by: '2' }), 'Listed under On hold until that to-do is done.')
  assert.equal(note({ by: '2', until: LATER }), 'Listed under On hold until that to-do is done and the time has passed.')
  assert.ok(detailsHtml(todo('1'), 'panel').includes('<p id="d-wait-note" class="wait-note"'))
  const app = await readUiApp()
  const render = app.slice(app.indexOf('function renderWait('), app.indexOf('function sayWait('))
  assert.match(render, /waitNote\(todo\)/)
})
