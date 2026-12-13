import { assert, test } from 'orca/testing'
import { dueInput, dueText, dueTone, isDate, localDay } from './due'
import { addTodo, parsePatch, parseQuickAdd, parseTodos, updateTodo } from './model'

const NOW = new Date(2026, 11, 13, 15, 0).getTime()

test('a due date is a real calendar date, nothing more', () => {
  for (const ok of ['2027-01-20', '2028-02-29']) assert.equal(isDate(ok), true, ok)
  for (const bad of ['2027-02-29', '2027-13-01', '2027-1-2', '2027-01-20T09:00', ' 2027-01-20', 'soon', '', '0999-01-01']) assert.equal(isDate(bad), false, bad)
  assert.equal(localDay(new Date(2026, 11, 13, 23, 59).getTime()), '2026-12-13')
  assert.equal(dueInput('today', NOW), '2026-12-13')
  assert.equal(dueInput('Tomorrow', new Date(2026, 11, 31).getTime()), '2027-01-01')
  assert.equal(dueInput('2027-01-20', NOW), '2027-01-20')
  assert.equal(dueInput('next week', NOW), null)
})

test('today and overdue stand out until the to-do is done', () => {
  assert.equal(dueTone('2026-12-13', false, NOW), 'today')
  assert.equal(dueTone('2026-12-12', false, NOW), 'overdue')
  assert.equal(dueTone('2026-12-14', false, NOW), null)
  assert.equal(dueTone('2026-12-12', true, NOW), null)
  assert.equal(dueText('2026-12-12', NOW), '12 Dec')
  assert.equal(dueText('2027-01-20', NOW), '20 Jan 2027')
})

test('quick add reads due:, and keeps a word it cannot read in the title', () => {
  assert.equal(parseQuickAdd('Pay rent due:2027-01-20', NOW).due, '2027-01-20')
  assert.equal(parseQuickAdd('Pay rent DUE:today', NOW).due, '2026-12-13')
  assert.equal(parseQuickAdd('Pay rent due:tomorrow', NOW).due, '2026-12-14')
  const kept = parseQuickAdd('Pay rent due:friday', NOW)
  assert.equal(kept.due, undefined)
  assert.equal(kept.title, 'Pay rent due:friday')
  assert.equal(addTodo([], 'Pay rent due:today', NOW, 'a')?.due, '2026-12-13')
  assert.equal(addTodo([], 'due:today', NOW, 'a'), null)
  assert.equal('due' in addTodo([], 'Pay rent', NOW, 'a')!, false)
})

test('a patch sets and clears due, and stamps updatedAt only on a change', () => {
  assert.deepEqual(parsePatch({ due: '2027-01-20' }), { due: '2027-01-20' })
  assert.deepEqual(parsePatch({ due: null }), { due: null })
  assert.equal(typeof parsePatch({ due: '2027-02-30' }), 'string')
  assert.equal(typeof parsePatch({ due: 5 }), 'string')
  const todos = [addTodo([], 'Pay rent', 1, 'a')!]
  const set = updateTodo(todos, 'a', { due: '2027-01-20' }, 5)!
  assert.equal(set.todo.due, '2027-01-20')
  assert.equal(set.todo.updatedAt, 5)
  assert.equal(updateTodo(set.todos, 'a', { due: '2027-01-20' }, 9)!.todo.updatedAt, 5)
  const cleared = updateTodo(set.todos, 'a', { due: null }, 9)!
  assert.equal('due' in cleared.todo, false)
  assert.equal(cleared.todo.updatedAt, 9)
})

test('stored data from before has no due; a malformed one is dropped', () => {
  const old = { id: 'a', title: 'Old' }
  assert.equal('due' in parseTodos([old])[0], false)
  assert.equal('due' in parseTodos([{ ...old, due: 'friday' }])[0], false)
  assert.equal(parseTodos([{ ...old, due: '2027-01-20' }])[0].due, '2027-01-20')
})
