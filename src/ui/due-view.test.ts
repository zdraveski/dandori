import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { boardHtml, detailsHtml, detailsRepeatHtml, dueHtml, listHtml } from './view'

const NOW = new Date(2026, 11, 13, 12, 0).getTime()

const todo = (over: Partial<Todo>): Todo => ({
  id: 'a',
  ref: 'WEB-1',
  title: 'Pay rent',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  parentId: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  ...over
})

test('today and overdue differ by words and a mark, not only colour, and name themselves', () => {
  assert.equal(dueHtml(todo({}), NOW), '')
  const later = dueHtml(todo({ due: '2027-01-20' }), NOW)
  const today = dueHtml(todo({ due: '2026-12-13' }), NOW)
  const over = dueHtml(todo({ due: '2026-12-01' }), NOW)
  assert.ok(later.includes('<span class="due" data-due="2027-01-20" title="Due 20 Jan 2027">'), later)
  assert.ok(later.includes('<span aria-hidden="true">20 Jan 2027</span><span class="sr-only">Due 20 Jan 2027</span>'), later)
  assert.ok(today.includes('due is-today') && today.includes('<span aria-hidden="true">Today</span>'), today)
  assert.ok(today.includes('<span class="sr-only">Due today</span>'), today)
  assert.ok(over.includes('due is-overdue') && over.includes('<span aria-hidden="true">Overdue · 1 Dec</span>'), over)
  assert.ok(over.includes('<span class="sr-only">Overdue, was due 1 Dec</span>'), over)
  const done = dueHtml(todo({ due: '2026-12-01', status: 'done', doneAt: NOW }), NOW)
  assert.ok(!done.includes('is-overdue') && done.includes('<span aria-hidden="true">1 Dec</span>'), done)
})

test('the details offer the repeat rules as radio chips, a counted rule among them, and a field to type one', () => {
  const chips = (over: Partial<Todo>) => [...detailsRepeatHtml(todo(over)).matchAll(/aria-checked="(\w+)"[^>]*data-action="set-repeat" data-value="(\w*)">([^<]+)/g)].map((m) => `${m[2]}:${m[1]}:${m[3]}`)
  assert.deepEqual(chips({}), ['none:true:None', 'daily:false:Daily', 'weekly:false:Weekly', 'monthly:false:Monthly', 'yearly:false:Yearly'])
  assert.deepEqual(chips({ repeat: '2w' }).at(-1), '2w:true:Every 2 weeks')
  assert.equal(chips({ repeat: 'weekly' }).length, 5)
  const details = detailsHtml(todo({}), 'panel')
  assert.ok(details.includes('id="d-repeat" role="radiogroup" aria-label="Repeat"'))
  assert.ok(details.includes('id="d-repeat-custom"'))
})

test('a row and a board card show the date; the details have a field to set and clear it', () => {
  const dated = todo({ due: '2026-12-13' })
  const list = listHtml([dated], 'active', '', 'any', {}, true, new Map(), {}, false, [dated], null, NOW)
  assert.ok(list.includes('data-due="2026-12-13"'))
  assert.ok(boardHtml([dated], '', 'any', {}, true, new Map(), {}, [dated], NOW).includes('class="due is-today"'))
  const details = detailsHtml(dated, 'panel')
  assert.ok(details.includes('id="d-due" class="tag-add folder-input" type="date" aria-label="Due date"'))
  assert.ok(details.includes('data-action="due-clear"'))
})
