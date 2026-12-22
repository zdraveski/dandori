import { assert, test } from 'orca/testing'
import { byDue, calendarHtml, dayName, monthDays, monthName, parseMonth, shiftMonth } from './calendar'
import type { Todo } from '../model'

const todo = (id: string, due: string | undefined, status: Todo['status'] = 'ready'): Todo => ({
  id,
  ref: '',
  title: id,
  status,
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  parentId: null,
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  ...(due ? { due } : {})
})

test('a month is six Monday-first weeks that reach into the months beside it', () => {
  const days = monthDays('2026-12')
  assert.equal(days.length, 42)
  assert.equal(days[0], '2026-11-30')
  assert.equal(days[1], '2026-12-01')
  assert.equal(days[41], '2027-01-10')
  assert.equal(monthDays('2026-02')[0], '2026-01-26')
  assert.equal(monthDays('2024-09')[0], '2024-08-26', 'a month starting on a Sunday has six leading days')
})

test('months step across years and read back only when real', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(parseMonth('2026-12'), '2026-12')
  assert.equal(parseMonth('2026-13'), null)
  assert.equal(parseMonth(5), null)
})

test('to-dos group by their due date, and those without one are left out', () => {
  const by = byDue([todo('a', '2026-12-05'), todo('b', '2026-12-05'), todo('c', undefined)])
  assert.deepEqual([...by.keys()], ['2026-12-05'])
  assert.equal(by.get('2026-12-05')?.length, 2)
})

test('a date reads as weekday, day and month', () => {
  assert.equal(dayName('2026-12-21'), 'Mon 21 Dec')
})

test('a month reads as its name and year', () => {
  assert.equal(monthName('2027-01'), 'January 2027')
})

test('only today is the current date for a screen reader', () => {
  const html = calendarHtml({ month: '2026-12', day: null, todos: [], now: new Date(2026, 11, 20, 12).getTime(), scope: 'x' }, '')
  assert.deepEqual([...html.matchAll(/<button[^>]*aria-current="date"[^>]*>/g)].map((m) => /data-value="([^"]+)"/.exec(m[0])?.[1]), ['2026-12-20'])
})

test('the page marks today, the picked day, overdue dots and lists the picked day', () => {
  const now = new Date(2026, 11, 20, 12).getTime()
  const todos = [todo('late', '2026-12-18'), todo('today', '2026-12-20'), todo('fin', '2026-12-20', 'done'), todo('none', undefined)]
  const html = calendarHtml({ month: '2026-12', day: '2026-12-20', todos, now, scope: 'All to-dos' }, '')
  assert.match(html, /class="cal-day is-today is-picked" type="button" data-action="calendar-day" data-value="2026-12-20" aria-pressed="true" aria-label="Sun 20 Dec, 1 open"/)
  assert.match(html, /data-value="2026-12-18"[^>]*aria-label="Fri 18 Dec, 1 open, 1 overdue"[^>]*><span class="cal-n">18<\/span><span class="cal-dots"><i class="cal-dot is-late">/)
  assert.match(html, /class="cal-day is-out"[^>]*data-value="2026-11-30"/)
  assert.ok(html.includes('data-action="open" data-id="today"') && html.includes('data-action="open" data-id="fin"'), html)
  assert.ok(!html.includes('data-id="late"'), 'only the picked day is listed')
  assert.ok(html.includes('1 open to-do has no due date'), html)
})

test('with no day picked the page says so; a day with nothing due says that', () => {
  const now = new Date(2026, 11, 20).getTime()
  assert.ok(calendarHtml({ month: '2026-12', day: null, todos: [], now, scope: 'x' }, '').includes('Pick a day to see what is due.'))
  assert.ok(calendarHtml({ month: '2026-12', day: '2026-12-03', todos: [], now, scope: 'x' }, '').includes('Nothing due this day.'))
})
