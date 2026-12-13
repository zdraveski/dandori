import { assert, test } from 'orca/testing'
import { addTodo, parsePatch, parseQuickAdd, parseTodos, spawnRepeats, updateTodo, type Todo } from './model'
import { isRepeat, nextDue, repeatInput, repeatText } from './repeat'

const NOW = new Date(2026, 11, 13, 15, 0).getTime()

test('a rule is one of four words or a count of days, weeks, months or years', () => {
  for (const ok of ['daily', 'weekly', 'monthly', 'yearly', '2d', '3w', '6m', '2y', '999d']) assert.equal(isRepeat(ok), true, ok)
  for (const bad of ['Weekly', '0d', '02w', '1000d', '2h', 'w', 'every week', '']) assert.equal(isRepeat(bad), false, bad)
  assert.equal(repeatInput(' Weekly '), 'weekly')
  assert.equal(repeatInput('2W'), '2w')
  assert.equal(repeatInput('often'), null)
  assert.equal(repeatText('weekly'), 'Weekly')
  assert.equal(repeatText('2w'), 'Every 2 weeks')
  assert.equal(repeatText('1d'), 'Every day')
})

test('the next due date moves on from the old one, past today', () => {
  assert.equal(nextDue('2026-12-13', 'daily', NOW), '2026-12-14')
  assert.equal(nextDue('2026-12-01', 'weekly', NOW), '2026-12-15')
  assert.equal(nextDue('2026-11-29', 'weekly', NOW), '2026-12-20', 'a step landing on today is not past it')
  assert.equal(nextDue('2027-01-05', 'weekly', NOW), '2027-01-12', 'ticked early: still one step on')
  assert.equal(nextDue('2020-01-01', '2d', NOW), '2026-12-15')
  assert.equal(nextDue(undefined, '3w', NOW), '2027-01-03', 'no due date: from the day it was done')
  assert.equal(nextDue('2026-01-31', 'monthly', NOW), '2026-12-31', 'month ends are counted from the old date')
  assert.equal(nextDue('2027-01-31', 'monthly', NOW), '2027-02-28')
  assert.equal(nextDue('2028-02-29', 'yearly', NOW), '2029-02-28')
  assert.equal(nextDue('2026-06-10', '6m', NOW), '2027-06-10')
  assert.equal(nextDue('9999-12-01', 'yearly', NOW), '9999-12-31')
})

test('quick add, patch and stored data hold a repeat rule', () => {
  assert.equal(parseQuickAdd('Water plants repeat:Weekly', NOW).repeat, 'weekly')
  const kept = parseQuickAdd('Fix repeat:often', NOW)
  assert.deepEqual([kept.title, kept.repeat], ['Fix repeat:often', undefined])
  assert.equal(addTodo([], 'Water plants repeat:2w', NOW, 'a')?.repeat, '2w')
  assert.deepEqual(parsePatch({ repeat: 'Monthly' }), { repeat: 'monthly' })
  assert.deepEqual(parsePatch({ repeat: null }), { repeat: null })
  assert.equal(typeof parsePatch({ repeat: 'often' }), 'string')
  const set = updateTodo([addTodo([], 'x', 1, 'a')!], 'a', { repeat: 'daily' }, 5)!
  assert.equal(set.todo.repeat, 'daily')
  assert.equal(set.todo.updatedAt, 5)
  assert.equal('repeat' in updateTodo(set.todos, 'a', { repeat: null }, 9)!.todo, false)
  assert.equal('repeat' in parseTodos([{ id: 'a', title: 'Old' }])[0], false)
  assert.equal('repeat' in parseTodos([{ id: 'a', title: 'Old', repeat: 'often' }])[0], false)
  assert.equal(parseTodos([{ id: 'a', title: 'Old', repeat: 'daily' }])[0].repeat, 'daily')
})

const full: Todo = {
  id: 'a1',
  ref: 'WEB-1',
  title: 'Pay rent',
  status: 'doing',
  priority: 'high',
  tags: ['home'],
  description: 'Steps:\n- [x] transfer\n- [ ] receipt\n\n```\n- [x] in code\n```',
  notes: 'paid late once',
  links: ['https://example.com/rent'],
  sessions: [{ agent: 'claude', sessionId: 's', workspaceId: 'w' } as never],
  project: 'Web',
  parentId: 'p1',
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  wait: { for: 'bank' },
  codeFolder: 'C:/web',
  due: '2026-12-01',
  repeat: 'monthly'
}

const tick = (todos: Todo[], id = 'a1'): Todo[] => spawnRepeats(todos, updateTodo(todos, id, { status: 'done', doneBy: 'Claude' }, NOW)!.todos, NOW)

test('ticking a repeating to-do creates the next one and passes the rule to it', () => {
  const [old, next] = tick([full])
  assert.equal('repeat' in old, false)
  assert.equal(old.status, 'done')
  assert.equal(old.due, '2026-12-01')
  const { id, createdAt, updatedAt, order, ...rest } = next
  assert.notEqual(id, 'a1')
  assert.deepEqual([createdAt, updatedAt], [NOW, NOW])
  assert.equal(typeof order, 'number')
  assert.deepEqual(rest, {
    ref: '',
    title: 'Pay rent',
    status: 'ready',
    priority: 'high',
    tags: ['home'],
    description: 'Steps:\n- [ ] transfer\n- [ ] receipt\n\n```\n- [x] in code\n```',
    notes: '',
    links: ['https://example.com/rent'],
    sessions: [],
    project: 'Web',
    parentId: 'p1',
    doneAt: null,
    codeFolder: 'C:/web',
    due: '2027-01-01',
    repeat: 'monthly'
  })
})

test('the next one is created once, whatever happens to the old one', () => {
  const after = tick([full])
  const reopened = updateTodo(after, 'a1', { status: 'ready' }, NOW)!.todos
  assert.equal(tick(reopened).length, 2)
  // A file or a restored copy that brings back the open, repeating to-do: ticking it again makes no twin.
  const restored = [full, after[1]]
  const again = tick(restored)
  assert.equal(again.length, 2)
  assert.equal('repeat' in again[0], false)
  // The same to-do ticked on another computer gets the same id.
  assert.equal(tick([full])[1].id, after[1].id)
  // Already done, or new and done: nothing.
  const done = { ...full, status: 'done' as const, doneAt: 1 }
  assert.equal(spawnRepeats([done], [done], NOW).length, 1)
  assert.equal(spawnRepeats([], [done], NOW).length, 1)
  assert.equal(spawnRepeats([{ ...done, repeat: undefined }], [done], NOW).length, 1)
})
