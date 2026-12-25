// The Standup report: what was done in one day or week, from the to-dos still stored (doneAt, doneBy). Cleared or deleted ones are gone.
import { durationText, tokensText, type EffortSummary } from '../effort'
import type { Todo } from '../model'
import { MARK } from './icons'
import { esc } from './markdown'
import { CHECK_ICON, COPY, copyButton, doneBetween, type Copied } from './view'

export type Span = 'day' | 'week'
export type Period = { start: number; end: number }
export type ReportEffort = EffortSummary | 'failed' | undefined
export type Report = { todos: readonly Todo[]; span: Span; offset: number; now: number; scope: string; copied: Copied; effort?: ReportEffort }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const NOTE = 'Deleted to-dos, including those removed by Clear done, are not included.'
const NO_PROJECT = 'No project'

/**
 * The local calendar day, or the week from Monday, `offset` periods from the one holding `now`. Counted in dates, not hours,
 * so a day of 23 or 25 hours at a clock change still ends at midnight.
 */
export function periodOf(span: Span, offset: number, now: number): Period {
  const d = new Date(now)
  const first = span === 'day' ? d.getDate() + offset : d.getDate() - ((d.getDay() + 6) % 7) + offset * 7
  const midnight = (date: number): number => new Date(d.getFullYear(), d.getMonth(), date).getTime()
  return { start: midnight(first), end: midnight(first + (span === 'day' ? 1 : 7)) }
}

const dayMonth = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]}`

export function periodLabel(span: Span, offset: number, now: number): string {
  const { start, end } = periodOf(span, offset, now)
  const from = new Date(start)
  if (span === 'day') {
    const name = offset === 0 ? 'Today, ' : offset === -1 ? 'Yesterday, ' : ''
    return `${name}${DAYS[from.getDay()]} ${dayMonth(from)} ${from.getFullYear()}`
  }
  const last = new Date(end - 1)
  const name = offset === 0 ? 'This week, ' : offset === -1 ? 'Last week, ' : ''
  const year = from.getFullYear() === last.getFullYear() ? '' : ` ${from.getFullYear()}`
  return `${name}${dayMonth(from)}${year} – ${dayMonth(last)} ${last.getFullYear()}`
}

export type Group = { name: string; todos: Todo[] }

/** By project, its name's case aside, in name order; those with none come last. */
export function byProject(todos: readonly Todo[]): Group[] {
  const groups = new Map<string, Group>()
  for (const t of todos) {
    const key = t.project?.toLowerCase() ?? ''
    const group = groups.get(key) ?? { name: t.project ?? NO_PROJECT, todos: [] }
    group.todos.push(t)
    groups.set(key, group)
  }
  return [...groups].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))).map(([, group]) => group)
}

/**
 * Text as one line of markdown that stays text: no links (bare ones too), HTML, entities, mentions or emphasis, and nothing
 * at its start that would open a list or a rule.
 */
export const escapeMarkdown = (text: string): string =>
  text
    .replace(/[\s\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>#|~&@]|!(?=\[)/g, '\\$&')
    .replace(/:\/\//g, '\\://')
    .replace(/www\./gi, (www) => `${www.slice(0, -1)}\\.`)
    .replace(/^[-+=]/, '\\$&')
    .replace(/^(\d+)([.)])/, '$1\\$2')

const effortMapOf = (effort: ReportEffort): EffortSummary | null => (effort && effort !== 'failed' ? effort : null)

/** Totals across `done`, summing raw milliseconds before rounding, plus honest counts of missing records. */
function summarizeEffort(done: readonly Todo[], map: EffortSummary): { summary: string; incomplete: string } | null {
  if (!done.length) return null
  let totalMs = 0
  let totalTokens = 0
  let missingSpent = 0
  let missingTokens = 0
  for (const t of done) {
    const e = map[t.id]
    if (e?.spent && e.spent > 0) totalMs += e.spent
    else missingSpent++
    if (e?.tokens && e.tokens > 0) totalTokens += e.tokens
    else missingTokens++
  }
  const parts: string[] = []
  const missing: string[] = []
  if (totalMs > 0) {
    parts.push(`${durationText(totalMs)} agent`)
    if (missingSpent > 0) missing.push(`${missingSpent} without recorded agent time`)
  }
  if (totalTokens > 0) {
    parts.push(tokensText(totalTokens))
    if (missingTokens > 0) missing.push(`${missingTokens} without recorded tokens`)
  }
  if (!parts.length) return { summary: '', incomplete: 'Agent time not recorded for these to-dos.' }
  return {
    summary: parts.join(' · '),
    incomplete: missing.length ? `estimate incomplete: ${missing.join('; ')}` : ''
  }
}

export function reportMarkdown(todos: readonly Todo[], span: Span, offset: number, now: number, scope: string, effort?: ReportEffort): string {
  const { start, end } = periodOf(span, offset, now)
  const map = effortMapOf(effort)
  const done = doneBetween(todos, start, end)
  const line = (t: Todo): string => {
    const e = map?.[t.id]
    const about = [
      span === 'week' ? DAYS[new Date(t.doneAt ?? start).getDay()] : '',
      escapeMarkdown(t.doneBy ?? ''),
      e?.spent && e.spent > 0 ? `${durationText(e.spent)} agent` : '',
      e?.tokens && e.tokens > 0 ? tokensText(e.tokens) : ''
    ]
      .filter(Boolean)
      .join(', ')
    return `- ${t.ref ? `${t.ref} ` : ''}${escapeMarkdown(t.title)}${about ? ` (${about})` : ''}`
  }
  const groups = byProject(done).map((g) => [`### ${escapeMarkdown(g.name)}`, ...g.todos.map(line)].join('\n'))
  const totals = map ? summarizeEffort(done, map) : null
  const totalsLine = totals?.summary ? [`**Totals:** ${totals.summary}${totals.incomplete ? ` (${totals.incomplete})` : ''}`] : []
  return `${[`**Done: ${periodLabel(span, offset, now)}** (${escapeMarkdown(scope)})`, ...(groups.length ? groups : ['Nothing done.']), ...totalsLine, `_${NOTE}_`].join('\n\n')}\n`
}

const PREVIOUS_ICON = MARK.chevronLeft
const NEXT_ICON = MARK.chevronRight

/** `nav`: the page's way out (pageNavHtml). The controls keep their places, so a redraw in place keeps the focused one. */
export function reportHtml(v: Report, nav: string): string {
  const { start, end } = periodOf(v.span, v.offset, v.now)
  const done = doneBetween(v.todos, start, end)
  const map = effortMapOf(v.effort)
  const row = (t: Todo): string => {
    const at = new Date(t.doneAt ?? start)
    const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
    const e = map?.[t.id]
    const when = [
      v.span === 'week' ? `${DAYS[at.getDay()]} ${time}` : time,
      t.doneBy,
      e?.spent && e.spent > 0 ? durationText(e.spent) : '',
      e?.tokens && e.tokens > 0 ? tokensText(e.tokens) : ''
    ]
      .filter(Boolean)
      .join(' · ')
    return `<li><button class="dn-row" type="button" data-action="open" data-id="${esc(t.id)}"><span class="dn-mark">${CHECK_ICON}</span><span class="dn-title">${t.ref ? `<span class="dn-ref">${esc(t.ref)}</span> ` : ''}${esc(t.title)}</span><span class="dn-when" title="${esc(when)}">${esc(when)}</span></button></li>`
  }
  const list = byProject(done)
    .map((g) => `<h3 class="report-project">${esc(g.name)}<span class="n">${g.todos.length}</span></h3><ul>${g.todos.map(row).join('')}</ul>`)
    .join('')
  const totals = map ? summarizeEffort(done, map) : null
  const totalsHtml =
    v.effort === 'failed' && done.length
      ? '<p class="report-hint" role="status">Agent time and tokens could not be read. <button class="text-btn" type="button" data-action="report-effort-retry">Retry</button></p>'
      : v.effort === undefined && done.length
        ? '<p class="report-hint">Loading agent time and tokens…</p>'
        : totals?.summary
          ? `<p class="report-totals"><strong>Totals:</strong> ${esc(totals.summary)}${totals.incomplete ? ` <span class="report-incomplete">(${esc(totals.incomplete)})</span>` : ''}</p>`
          : totals?.incomplete
            ? `<p class="report-hint">${esc(totals.incomplete)}</p>`
            : ''
  const span = (value: Span, label: string): string =>
    `<button class="tab" type="button" data-action="report-span" data-value="${value}" aria-pressed="${v.span === value}">${label}</button>`
  const unit = v.span === 'day' ? 'day' : 'week'
  return `${nav}
<h1 class="page-title" tabindex="-1">Standup report</h1>
<div class="report">
<div class="tabs" role="group" aria-label="Report by">${span('day', 'Day')}${span('week', 'Week')}</div>
<div class="report-nav"><button class="icon-btn" type="button" data-action="report-step" data-value="-1" aria-label="Previous ${unit}" title="Previous ${unit}">${PREVIOUS_ICON}</button><h2 class="report-period">${esc(periodLabel(v.span, v.offset, v.now))}</h2><button class="icon-btn" type="button" data-action="report-step" data-value="1" aria-label="Next ${unit}"${v.offset >= 0 ? ' aria-disabled="true"' : ''} title="Next ${unit}">${NEXT_ICON}</button></div>
<p class="report-hint">Showing ${esc(v.scope)}. Change focus on the to-dos view.</p>
<div class="report-list">${list || `<p class="report-empty">Nothing done ${v.span === 'day' ? 'on this day' : 'in this week'}.</p>`}</div>
${totalsHtml}${copyButton('report-copy', 'text-btn report-copy', 'Copy as Markdown', `${COPY}Copy as Markdown`, v.copied)}
<p class="report-hint">${NOTE}</p>
</div>`
}
