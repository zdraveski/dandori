// The Calendar page: one month of due dates. A day shows a dot per to-do; the day picked lists them below, which also fits a narrow panel.
import { isDate, localDay } from '../due'
import { isDone } from '../model'
import type { Todo } from '../model'
import { esc } from './markdown'
import { CHECK_ICON } from './view'

export type Calendar = { month: string; day: string | null }
export type CalendarView = Calendar & { todos: readonly Todo[]; now: number; scope: string }

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** Dots drawn in a day; the rest are in its list. */
const DOTS = 3

const pad = (n: number): string => String(n).padStart(2, '0')
const dayOf = (y: number, m: number, d: number): string => localDay(new Date(y, m, d).getTime())

/** `YYYY-MM` of a time, or of a date. */
export const monthOf = (at: number): string => localDay(at).slice(0, 7)

/** The month `by` months from `month` (`YYYY-MM`), as `YYYY-MM`. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const d = new Date(y, m - 1 + by, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

/** `January 2027` for `2027-01`: the page's heading, and what a screen reader is told. */
export function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return `${MONTHS[m - 1]} ${y}`
}

/** A real `YYYY-MM`, else null. */
export const parseMonth = (text: unknown): string | null => (typeof text === 'string' && isDate(`${text}-01`) ? text : null)

/** The six weeks, Monday first, that cover `month`: 42 dates, the first and last weeks reaching into the months next to it. */
export function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => dayOf(y, m - 1, 1 - lead + i))
}

/** The to-dos with a due date, by that date. */
export function byDue(todos: readonly Todo[]): Map<string, Todo[]> {
  const out = new Map<string, Todo[]>()
  for (const t of todos) {
    if (!t.due) continue
    const list = out.get(t.due)
    if (list) list.push(t)
    else out.set(t.due, [t])
  }
  return out
}

/** `Mon 7 Dec` for a date. */
export function dayName(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const at = new Date(y, m - 1, d)
  return `${WEEKDAYS[(at.getDay() + 6) % 7]} ${d} ${MONTHS[m - 1]!.slice(0, 3)}`
}

const arrow = (path: string): string => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`
const PREVIOUS_ICON = arrow('M10 3.5 5.5 8l4.5 4.5')
const NEXT_ICON = arrow('M6 3.5 10.5 8 6 12.5')

/** `nav`: the page's way out (pageNavHtml). The controls keep their places, so a redraw in place keeps the focused one. */
export function calendarHtml(v: CalendarView, nav: string): string {
  const today = localDay(v.now)
  const due = byDue(v.todos)
  const cells = monthDays(v.month).map((date) => {
    const list = due.get(date) ?? []
    const late = date < today ? list.filter((t) => !isDone(t)).length : 0
    const open = list.filter((t) => !isDone(t)).length
    const dots = [...list].sort((a, b) => Number(isDone(a)) - Number(isDone(b))).slice(0, DOTS).map((t) => `<i class="cal-dot${isDone(t) ? ' is-done' : date < today ? ' is-late' : ''}"></i>`).join('')
    const said = list.length ? `, ${open ? `${open} open` : 'all done'}${late ? `, ${late} overdue` : ''}` : ''
    const outside = date.slice(0, 7) !== v.month
    return `<button class="cal-day${date === today ? ' is-today' : ''}${outside ? ' is-out' : ''}${date === v.day ? ' is-picked' : ''}" type="button" data-action="calendar-day" data-value="${date}" aria-pressed="${date === v.day}" aria-label="${esc(dayName(date))}${said}"${date === today ? ' aria-current="date"' : ''}><span class="cal-n">${Number(date.slice(8))}</span><span class="cal-dots">${dots}</span></button>`
  })
  const picked = v.day ? (due.get(v.day) ?? []) : []
  const row = (t: Todo): string => {
    const state = isDone(t) ? 'Done' : v.day && v.day < today ? 'Overdue' : ''
    return `<li><button class="dn-row" type="button" data-action="open" data-id="${esc(t.id)}"><span class="dn-mark">${isDone(t) ? CHECK_ICON : ''}</span><span class="dn-title">${t.ref ? `<span class="dn-ref">${esc(t.ref)}</span> ` : ''}${esc(t.title)}</span><span class="dn-when">${esc(state)}</span></button></li>`
  }
  const undated = v.todos.filter((t) => !t.due && !isDone(t)).length
  const day = v.day
    ? `<h3 class="report-project">${esc(dayName(v.day))}<span class="n">${picked.length}</span></h3>${picked.length ? `<ul>${picked.map(row).join('')}</ul>` : '<p class="report-empty">Nothing due this day.</p>'}`
    : '<p class="report-empty">Pick a day to see what is due.</p>'
  return `${nav}
<h1 class="page-title" tabindex="-1">Calendar</h1>
<div class="report calendar">
<div class="report-nav"><button class="icon-btn" type="button" data-action="calendar-step" data-value="-1" aria-label="Previous month" title="Previous month">${PREVIOUS_ICON}</button><h2 class="report-period">${monthName(v.month)}</h2><button class="icon-btn" type="button" data-action="calendar-step" data-value="1" aria-label="Next month" title="Next month">${NEXT_ICON}</button></div>
<div class="cal-grid" role="group" aria-label="${monthName(v.month)}">${WEEKDAYS.map((d) => `<span class="cal-head" aria-hidden="true">${d}</span>`).join('')}${cells.join('')}</div>
<div class="report-list">${day}</div>
<p class="report-hint">Showing ${esc(v.scope)}. ${undated ? `${undated} open to-do${undated === 1 ? ' has' : 's have'} no due date. ` : ''}<button class="text-btn" type="button" data-action="calendar-today">Go to today</button></p>
</div>`
}
