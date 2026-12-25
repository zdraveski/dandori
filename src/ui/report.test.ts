import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { byProject, escapeMarkdown, periodLabel, periodOf, reportHtml, reportMarkdown } from './report'
import { doneBetween } from './view'

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0): number => new Date(y, m - 1, d, h, min, s, ms).getTime()

const todo = (over: Partial<Todo>): Todo => ({
  id: 'a',
  ref: '',
  title: 'T',
  status: 'done',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: at(2026, 12, 16, 10),
  parentId: null,
  ...over
})

// Wednesday.
const now = at(2026, 12, 16, 15, 30)

test('a day runs from local midnight to the next one, and steps back and forward by calendar days', () => {
  assert.deepEqual(periodOf('day', 0, now), { start: at(2026, 12, 16), end: at(2026, 12, 17) })
  assert.deepEqual(periodOf('day', -1, now), { start: at(2026, 12, 15), end: at(2026, 12, 16) })
  assert.deepEqual(periodOf('day', -16, now), { start: at(2026, 11, 30), end: at(2026, 12, 1) })
})

test('a week runs Monday to Monday, whatever day of it today is', () => {
  const week = { start: at(2026, 12, 14), end: at(2026, 12, 21) }
  for (const day of [14, 16, 20]) assert.deepEqual(periodOf('week', 0, at(2026, 12, day, 23, 59)), week, String(day))
  assert.deepEqual(periodOf('week', -1, now), { start: at(2026, 12, 7), end: at(2026, 12, 14) })
  assert.deepEqual(periodOf('week', 0, at(2027, 1, 1)), { start: at(2026, 12, 28), end: at(2027, 1, 4) })
})

test('periods stay on midnight across daylight saving changes', () => {
  // The last Sundays of March and October, and the second of March and first of November, change clocks somewhere.
  for (const [y, m, d] of [[2026, 3, 8], [2026, 3, 29], [2026, 10, 25], [2026, 11, 1]] as const) {
    for (const span of ['day', 'week'] as const) {
      const { start, end } = periodOf(span, 0, at(y, m, d, 12))
      for (const edge of [start, end]) assert.equal(new Date(edge).getHours() * 60 + new Date(edge).getMinutes(), 0, `${y}-${m}-${d} ${span}`)
      assert.equal(periodOf(span, 1, at(y, m, d, 12)).start, end)
    }
  }
})

test('done between takes the start, not the end, and only done to-dos; oldest first', () => {
  const { start, end } = periodOf('day', 0, now)
  const list = [
    todo({ id: 'late', doneAt: end - 1 }),
    todo({ id: 'first', doneAt: start }),
    todo({ id: 'next', doneAt: end }),
    todo({ id: 'before', doneAt: start - 1 }),
    todo({ id: 'open', status: 'ready' }),
    todo({ id: 'undated', doneAt: null })
  ]
  assert.deepEqual(doneBetween(list, start, end).map((t) => t.id), ['first', 'late'])
})

test('groups by project whatever its case, by name, with No project last', () => {
  const groups = byProject([todo({ id: '1' }), todo({ id: '2', project: 'web' }), todo({ id: '3', project: 'Api' }), todo({ id: '4', project: 'Web' })])
  assert.deepEqual(groups.map((g) => [g.name, g.todos.map((t) => t.id)]), [['Api', ['3']], ['web', ['2', '4']], ['No project', ['1']]])
})

test('the period names today, yesterday, this and last week, and shows the dates', () => {
  assert.equal(periodLabel('day', 0, now), 'Today, Wed 16 Dec 2026')
  assert.equal(periodLabel('day', -1, now), 'Yesterday, Tue 15 Dec 2026')
  assert.equal(periodLabel('day', -2, now), 'Mon 14 Dec 2026')
  assert.equal(periodLabel('week', 0, now), 'This week, 14 Dec – 20 Dec 2026')
  assert.equal(periodLabel('week', -1, now), 'Last week, 7 Dec – 13 Dec 2026')
  assert.equal(periodLabel('week', 2, now), '28 Dec 2026 – 3 Jan 2027')
})

test('markdown escaping keeps a title on its line and makes no links, HTML, mentions or blocks', () => {
  assert.equal(escapeMarkdown('a\n# b\r\n\t- c'), 'a \\# b - c')
  assert.equal(escapeMarkdown('[x](javascript:1) <img src=y>'), '\\[x\\](javascript:1) \\<img src=y\\>')
  assert.equal(escapeMarkdown('see https://evil.test and www.evil.test'), 'see https\\://evil.test and www\\.evil.test')
  assert.equal(escapeMarkdown('*b* _i_ `c` ~s~ a|b a\\b &lt; @sam a@b.c ![i]'), '\\*b\\* \\_i\\_ \\`c\\` \\~s\\~ a\\|b a\\\\b \\&lt; \\@sam a\\@b.c \\!\\[i\\]')
  for (const [from, to] of [['- x', '\\- x'], ['+ x', '\\+ x'], ['=', '\\='], ['1. x', '1\\. x'], ['2) x', '2\\) x']] as const) assert.equal(escapeMarkdown(from), to)
  for (const before of ['_', '*', '~', '(']) assert.ok(escapeMarkdown(`${before}www.evil.test`).endsWith('www\\.evil.test'), before)
  assert.equal(escapeMarkdown('v1.2 re-run (now)'), 'v1.2 re-run (now)')
})

test('the markdown report lists by project, says who, and that cleared to-dos are not in it', () => {
  const done = [todo({ ref: 'WEB-1', title: 'Fix [login]', project: 'We*b', doneBy: 'claude' }), todo({ title: 'Call Sam' })]
  assert.equal(
    reportMarkdown(done, 'day', 0, now, 'All work'),
    [
      '**Done: Today, Wed 16 Dec 2026** (All work)',
      '',
      '### We\\*b',
      '- WEB-1 Fix \\[login\\] (claude)',
      '',
      '### No project',
      '- Call Sam',
      '',
      '_Deleted to-dos, including those removed by Clear done, are not included._',
      ''
    ].join('\n')
  )
  assert.ok(reportMarkdown(done, 'week', 0, now, 'All work').includes('- WEB-1 Fix \\[login\\] (Wed, claude)\n'))
  assert.ok(reportMarkdown([], 'week', 0, now, 'All work').includes('\n\nNothing done.\n\n'))
})

const view = (over: Partial<Parameters<typeof reportHtml>[0]> = {}): string =>
  reportHtml({ todos: [], span: 'day', offset: 0, now, scope: 'All work', copied: null, ...over }, '<nav></nav>')

test('the page has a title, the span switch, back and next, the focus it follows, the note and Copy', () => {
  const html = view()
  assert.ok(html.startsWith('<nav></nav>'))
  assert.match(html, /<h1 class="page-title" tabindex="-1">Standup report<\/h1>/)
  assert.ok(html.includes('data-action="report-span" data-value="day" aria-pressed="true"'), html)
  assert.ok(html.includes('data-action="report-span" data-value="week" aria-pressed="false"'), html)
  assert.ok(html.includes('aria-label="Previous day"') && html.includes('aria-label="Next day" aria-disabled="true"'), html)
  assert.ok(!view({ offset: -1, span: 'week' }).includes('aria-disabled'))
  assert.ok(view({ scope: 'Project <x>' }).includes('Showing Project &lt;x&gt;. Change focus on the to-dos view.'))
  assert.ok(html.includes('Showing All work. Change focus on the to-dos view.') && !html.includes('focus picker above'))
  assert.ok(html.includes('Nothing done on this day.') && view({ span: 'week' }).includes('Nothing done in this week.'))
  assert.ok(html.includes('removed by Clear done') && html.includes('data-action="report-copy"') && html.includes('Copy as Markdown'))
})

test('rows open their to-do, under a heading per project, escaped', () => {
  const html = view({ todos: [todo({ id: 'x1', ref: 'WEB-1', title: '<b>', project: '<p>', doneBy: '<a>' })] })
  assert.match(html, /<h3 class="report-project">&lt;p&gt;<span class="n">1<\/span><\/h3>/)
  assert.ok(html.includes('data-action="open" data-id="x1"') && html.includes('&lt;b&gt;') && html.includes('&lt;a&gt;') && !html.includes('<b>'), html)
})

test('reportMarkdown and reportHtml include duration, tokens, raw-ms totals, incomplete notes, and safe tilde escaping', () => {
  const done = [
    todo({ id: 't1', ref: 'WEB-1', title: 'Fix ~tilde~ bug', project: 'Web', doneBy: 'claude' }),
    todo({ id: 't2', ref: 'WEB-2', title: 'Quick tweak', project: 'Web' }),
    todo({ id: 't3', ref: 'WEB-3', title: 'Manual task', project: 'Web' })
  ]
  const effort = {
    t1: { spent: 45 * 60_000, tokens: 32_000 },
    t2: { spent: 20_000 }
  }
  const md = reportMarkdown(done, 'day', 0, now, 'All work', effort)
  assert.ok(md.includes('- WEB-1 Fix \\~tilde\\~ bug (claude, 45m agent, ~32k tokens)\n'), md)
  assert.ok(md.includes('- WEB-2 Quick tweak (under 1m agent)\n'), md)
  assert.ok(md.includes('**Totals:** 45m agent · ~32k tokens (estimate incomplete: 1 without recorded agent time; 2 without recorded tokens)'), md)
  const html = view({ todos: done, effort })
  assert.ok(html.includes('45m · ~32k tokens') && html.includes('report-totals') && html.includes('estimate incomplete'), html)
  const none = view({ todos: [done[2]!], effort: {} })
  assert.ok(none.includes('Agent time not recorded for these to-dos.'), none)
  const failed = view({ todos: [done[2]!], effort: 'failed' })
  assert.ok(failed.includes('Agent time and tokens could not be read.') && !failed.includes('not recorded'), failed)
})

test('reportMarkdown and reportHtml sum raw ms across minute boundaries and cover error, empty, complete, and tokens-only effort paths', () => {
  // Three 25_000ms runs: each row prints "under 1m", but raw total 75_000ms rounds to 1m (summing rounded minutes would give 0 / under 1m).
  const subMinute = [
    todo({ id: 's1', title: 'Sub 1', project: 'Web' }),
    todo({ id: 's2', title: 'Sub 2', project: 'Web' }),
    todo({ id: 's3', title: 'Sub 3', project: 'Web' })
  ]
  const subEffort = {
    s1: { spent: 25_000, tokens: 1_000 },
    s2: { spent: 25_000, tokens: 1_000 },
    s3: { spent: 25_000, tokens: 1_000 }
  }
  const subMd = reportMarkdown(subMinute, 'day', 0, now, 'All work', subEffort)
  assert.equal([...subMd.matchAll(/\(under 1m agent, ~1k tokens\)/g)].length, 3, subMd)
  assert.ok(subMd.includes('**Totals:** 1m agent · ~3k tokens\n'), subMd)
  assert.ok(!subMd.includes('estimate incomplete'), 'complete effort omits incomplete suffix in markdown')

  const subHtml = view({ todos: subMinute, effort: subEffort })
  assert.equal([...subHtml.matchAll(/>10:00 · under 1m · ~1k tokens</g)].length, 3, subHtml)
  assert.ok(subHtml.includes('<strong>Totals:</strong> 1m agent · ~3k tokens</p>'), subHtml)
  assert.ok(!subHtml.includes('estimate incomplete'), 'complete effort omits incomplete suffix in html')

  // reportMarkdown with effort='failed' or empty {} omits totals and error hint.
  const mdFailed = reportMarkdown(subMinute, 'day', 0, now, 'All work', 'failed')
  assert.ok(!mdFailed.includes('**Totals:**') && !mdFailed.includes('could not be read'), mdFailed)
  const mdEmpty = reportMarkdown(subMinute, 'day', 0, now, 'All work', {})
  assert.ok(!mdEmpty.includes('**Totals:**') && !mdEmpty.includes('not recorded'), mdEmpty)

  // Tokens-only effort (spent absent or 0, tokens > 0).
  const tokensOnly = { s1: { spent: 0, tokens: 12_000 }, s2: { tokens: 8_000 } }
  const mdTokens = reportMarkdown(subMinute.slice(0, 2), 'day', 0, now, 'All work', tokensOnly)
  assert.ok(mdTokens.includes('- Sub 1 (~12k tokens)\n') && mdTokens.includes('- Sub 2 (~8k tokens)\n'), mdTokens)
  assert.ok(mdTokens.includes('**Totals:** ~20k tokens\n') && !mdTokens.includes('agent') && !mdTokens.includes('estimate incomplete'), mdTokens)
  const htmlTokens = view({ todos: subMinute.slice(0, 2), effort: tokensOnly })
  assert.ok(htmlTokens.includes('<strong>Totals:</strong> ~20k tokens</p>') && !htmlTokens.includes('estimate incomplete'), htmlTokens)

  // reportHtml with no done to-dos and effort='failed' suppresses the error hint.
  const emptyFailed = view({ todos: [], effort: 'failed' })
  assert.ok(!emptyFailed.includes('Agent time and tokens could not be read.'), emptyFailed)
})

test('reportHtml renders role="status" with Retry when effort failed, and a loading hint while effort is undefined with done items', () => {
  const done = [todo({ id: 't1', title: 'Ship fix', project: 'Web' })]
  const failed = view({ todos: done, effort: 'failed' })
  assert.match(failed, /<p class="report-hint" role="status">Agent time and tokens could not be read\. <button class="text-btn" type="button" data-action="report-effort-retry">Retry<\/button><\/p>/)

  const loading = view({ todos: done, effort: undefined })
  assert.match(loading, /<p class="report-hint">Loading agent time and tokens…<\/p>/)
  assert.ok(!loading.includes('report-effort-retry'))

  const emptyLoading = view({ todos: [], effort: undefined })
  assert.ok(!emptyLoading.includes('Loading agent time and tokens…'), 'no loading hint when nothing is done in the period')
})
