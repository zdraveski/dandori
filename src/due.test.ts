import { assert, test } from 'orca/testing'
import { dueInput, dueText, dueTone, isDate, localDay, snoozeTimes } from './due'
import { addTodo, matchesDue, parsePatch, parseQuickAdd, parseTodos, statusBarText, updateTodo } from './model'

const NOW = new Date(2026, 11, 13, 15, 0).getTime()

test('a due date is a real calendar date, nothing more', () => {
  for (const ok of ['2027-01-20', '2028-02-29']) assert.equal(isDate(ok), true, ok)
  for (const bad of ['2027-02-29', '2027-13-01', '2027-1-2', '2027-01-20T09:00', ' 2027-01-20', 'soon', '', '0999-01-01']) assert.equal(isDate(bad), false, bad)
  assert.equal(localDay(new Date(2026, 11, 13, 23, 59).getTime()), '2026-12-13')
  assert.equal(dueInput('today', NOW), '2026-12-13')
  assert.equal(dueInput('Tomorrow', new Date(2026, 11, 31).getTime()), '2027-01-01')
  assert.equal(dueInput('2027-01-20', NOW), '2027-01-20')
  assert.equal(dueInput('next week', NOW), null)
  assert.equal(dueInput('in-a-week', NOW), '2026-12-20')
})

test('a weekday name means the next such day after today', () => {
  // NOW is Sunday 13 December 2026.
  assert.equal(dueInput('monday', NOW), '2026-12-14')
  assert.equal(dueInput('Fri', NOW), '2026-12-18')
  assert.equal(dueInput('sunday', NOW), '2026-12-20', 'today\'s name is a week ahead')
  assert.equal(dueInput('thu', new Date(2026, 11, 31).getTime()), '2027-01-07')
  for (const bad of ['fr', 'frid', 'fridays', 'next', '']) assert.equal(dueInput(bad, NOW), null, bad)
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
  assert.equal(parseQuickAdd('Pay rent due:friday', NOW).due, '2026-12-18')
  assert.equal(parseQuickAdd('Call friday', NOW).title, 'Call friday')
  const kept = parseQuickAdd('Pay rent due:someday', NOW)
  assert.equal(kept.due, undefined)
  assert.equal(kept.title, 'Pay rent due:someday')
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

test('the due filter: overdue is past, today and the next 7 days take the overdue along; done and undated never match', () => {
  const at = (due: string, done = false) => ({ ...addTodo([], 'x', NOW, 'a')!, due, ...(done ? { status: 'done' as const } : {}) })
  const got = (filter: 'overdue' | 'today' | 'week') =>
    ['2026-12-12', '2026-12-13', '2026-12-19', '2026-12-20'].filter((due) => matchesDue(at(due), filter, NOW))
  assert.deepEqual(got('overdue'), ['2026-12-12'])
  assert.deepEqual(got('today'), ['2026-12-12', '2026-12-13'])
  assert.deepEqual(got('week'), ['2026-12-12', '2026-12-13', '2026-12-19'])
  assert.equal(matchesDue(at('2026-12-12', true), 'overdue', NOW), false)
  assert.equal(matchesDue(addTodo([], 'x', NOW, 'a')!, 'week', NOW), false)
  assert.equal(matchesDue(addTodo([], 'x', NOW, 'a')!, 'any', NOW), true)
})

test('the status bar counts what is overdue', () => {
  const todos = [{ ...addTodo([], 'x', NOW, 'a')!, due: '2026-12-12' }, { ...addTodo([], 'y', NOW, 'b')!, due: '2026-12-13' }]
  assert.equal(statusBarText(todos, NOW).text, '1 overdue · 2 open')
  assert.ok(statusBarText(todos, NOW).tooltip.startsWith('1 overdue, 2 open'))
  assert.equal(statusBarText(todos.slice(1), NOW).text, '1 open')
})

test('snooze times: in an hour, tomorrow at 9:00, and the next Monday at 9:00', () => {
  const at = (d: number, h: number, m = 0): number => new Date(2026, 11, d, h, m).getTime()
  assert.deepEqual(snoozeTimes(at(16, 15)), { hour: at(16, 16), tomorrow: at(17, 9), monday: at(21, 9) }, 'a Wednesday afternoon')
  assert.equal(new Date(at(21, 8)).getDay(), 1)
  assert.equal(snoozeTimes(at(21, 8)).monday, at(28, 9), 'on a Monday the next one is a week ahead')
  assert.equal(snoozeTimes(at(21, 8)).tomorrow, at(22, 9))
  assert.equal(new Date(at(13, 22)).getDay(), 0)
  assert.equal(snoozeTimes(at(13, 22)).monday, at(14, 9), 'on a Sunday it is the next day')
  assert.equal(snoozeTimes(at(16, 15), 14).tomorrow, at(17, 14), 'another hour of the day')
  assert.equal(snoozeTimes(new Date(2026, 11, 31, 23, 30).getTime()).tomorrow, new Date(2027, 0, 1, 9).getTime(), 'over the new year')
})
