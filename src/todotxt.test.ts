import { assert, test } from 'orca/testing'
import { kebabName, parseTodoTxt, taskText } from './todotxt'

// A date alone is local midnight.
const day = (s: string): number => Date.parse(`${s}T00:00:00`)

test('the three sample lines map to the fields their files hold', () => {
  const text = '(A) 2024-03-01 Call bank about card +finance @phone due:2024-03-05\nx 2024-03-04 2024-03-01 Renew domain +web\nBuy printer ink\n'
  assert.deepEqual(parseTodoTxt(text), [
    {
      title: 'Call bank about card',
      status: 'ready',
      priority: 'high',
      tags: ['finance', 'phone'],
      links: [],
      createdAt: day('2024-03-01'),
      doneAt: null,
      extra: 'due: 2024-03-05'
    },
    { title: 'Renew domain', status: 'done', priority: null, tags: ['web'], links: [], createdAt: day('2024-03-01'), doneAt: day('2024-03-04') },
    { title: 'Buy printer ink', status: 'ready', priority: null, tags: [], links: [], createdAt: 0, doneAt: null }
  ])
  assert.deepEqual(['Call bank about card', 'Renew domain', 'Buy printer ink'].map(kebabName), ['call-bank-about-card', 'renew-domain', 'buy-printer-ink'])
})

test('priorities A, B, C and Z', () => {
  assert.deepEqual(parseTodoTxt('(A) a\n(B) b\n(C) c\n(Z) z\nno').map((t) => t.priority), ['high', 'med', 'low', 'low', null])
})

test('x with and without dates', () => {
  const [both, one, none] = parseTodoTxt('x 2024-03-04 2024-03-01 Both\nx 2024-03-04 One\nx None')
  assert.deepEqual([both.status, both.doneAt, both.createdAt, both.title], ['done', day('2024-03-04'), day('2024-03-01'), 'Both'])
  assert.deepEqual([one.doneAt, one.createdAt, one.title], [day('2024-03-04'), 0, 'One'])
  assert.deepEqual([none.status, none.doneAt, none.title], ['done', null, 'None'])
})

test('URLs become links, not title words or keys; empty lines are skipped', () => {
  const tasks = parseTodoTxt('\n  \nRead https://acme.test/spec?a=1 notes:x\r\n\n')
  assert.equal(tasks.length, 1)
  assert.deepEqual([tasks[0].title, tasks[0].links, tasks[0].extra], ['Read', ['https://acme.test/spec?a=1'], 'notes: x'])
})

test('taskText drops a leading x, its dates and the priority, and collapses spaces, so a ticked line keeps its text', () => {
  for (const line of ['Buy ink', '  Buy   ink ', 'x 2026-12-11 Buy ink', 'x 2026-12-11 2026-12-01 Buy ink', '(A) Buy ink', '(B) 2026-12-01 Buy ink', 'x (C) 2026-12-11 2026-12-01 Buy ink']) {
    assert.equal(taskText(line), 'Buy ink', line)
  }
  assert.equal(taskText('Buy ink +home due:2026-12-20'), 'Buy ink +home due:2026-12-20')
  assert.equal(taskText('xylophone lesson'), 'xylophone lesson', 'only a lone x word counts')
  assert.equal(taskText('2026-12-01 Buy ink'), 'Buy ink')
})

test('H1-9: a title that is a reserved or skipped file name gets a suffix', () => {
  for (const t of ['License', 'Index', 'Readme', 'Claude', 'CON', 'nul', 'Com1', 'lpt9', 'aux', 'prn']) assert.equal(kebabName(t), `${t.toLowerCase()}-task`, t)
  assert.equal(kebabName('Licensed to kill'), 'licensed-to-kill')
  assert.equal(kebabName('com10'), 'com10')
})

test('a done task keeps the priority it holds as pri:X', () => {
  const [both, lone, open] = parseTodoTxt('x 2024-01-02 2024-01-01 Finished pri:A\nx (B) Both pri:B\nStill open pri:A\n')
  assert.deepEqual([both.title, both.priority, both.extra], ['Finished', 'high', undefined])
  assert.deepEqual([lone.priority, lone.extra], ['med', undefined])
  assert.deepEqual([open.priority, open.extra], [null, 'pri: A'], 'an open task states its priority as (A)')
})

test('a word with a second colon is title text, not a key:value tag', () => {
  const [task] = parseTodoTxt('Update std::vector docs at 10:30:00 due:2024-03-05\n')
  assert.deepEqual([task.title, task.extra], ['Update std::vector docs at 10:30:00', 'due: 2024-03-05'])
})

test('a date in a todo.txt line is that local day', () => {
  const [task] = parseTodoTxt('x 2026-12-10 2026-12-01 Paid rent\n')
  assert.deepEqual([task.doneAt, task.createdAt], [new Date(2026, 11, 10).getTime(), new Date(2026, 11, 1).getTime()])
})
