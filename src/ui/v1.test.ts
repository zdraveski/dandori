import { assert, test } from 'orca/testing'
import { counts, duplicateTodo, parseTodos, todoMarkdown, visibleTodos, type Session, type Todo } from '../model'
import { parseFilters } from '../views'
import { replace, startHistory, push, current, back } from './history'
import {
  DUE_PICKS,
  dueTip,
  detailsChecklistHtml,
  latestReport,
  latestReportHtml,
  neighbours,
  parseUi,
  rowActionItems,
  rowActionsHtml,
  stepperHtml,
  tabsHtml,
  termItems,
  termMenuHtml,
  toggleTerm,
  type ListGroup
} from './view'

const todo = (over: Partial<Todo>): Todo => ({
  id: 'x',
  ref: '',
  title: 'x',
  status: 'ready',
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
  doneAt: null,
  parentId: null,
  ...over
})

const session = (agent: string): Session => ({ workspaceId: 'w1', agent, startedAt: 1 }) as unknown as Session

test('latestReport: the newest report line, only for a to-do an agent was on', () => {
  const notes = 'Review: looks fine\nDone by codex: shipped the fix'
  assert.equal(latestReport(todo({ notes })), null)
  assert.deepEqual(latestReport(todo({ notes, sessions: [session('codex')] })), { kind: 'done', who: 'codex', text: 'shipped the fix' })
  assert.deepEqual(latestReport(todo({ notes: 'Reported done by claude: half of it', doneBy: 'claude' })), { kind: 'held', who: 'claude', text: 'half of it' })
})

test('latestReport: a Needs you line counts only in review', () => {
  const t = { notes: 'Review: earlier\nNeeds you: which branch?', sessions: [session('claude')] }
  assert.deepEqual(latestReport(todo({ ...t, status: 'review' })), { kind: 'needs', who: null, text: 'which branch?' })
  assert.deepEqual(latestReport(todo({ ...t, status: 'doing' })), { kind: 'review', who: null, text: 'earlier' })
  assert.equal(latestReportHtml(todo({ notes: 'plain text', sessions: [session('claude')] })), '')
  assert.match(latestReportHtml(todo({ notes: 'Done by codex: <b>ok</b>', sessions: [session('codex')] })), /&lt;b&gt;ok/)
})

test('detailsChecklistHtml: a progress bar with the count, nothing without a checklist', () => {
  assert.equal(detailsChecklistHtml(todo({ description: 'no list' })), '')
  const html = detailsChecklistHtml(todo({ description: '- [x] a\n- [ ] b\n- [ ] c' }))
  assert.match(html, /<progress[^>]*value="1"[^>]*max="3"|<progress[^>]*max="3"[^>]*value="1"/)
})

test('todoMarkdown: heading, facts, description, sub-issues and links; notes left out', () => {
  const parent = todo({ id: 'p', ref: 'DAN-1', title: 'Ship', status: 'doing', priority: 'high', tags: ['ui'], description: 'Body text', notes: 'secret', links: ['https://x.test'] })
  const sub = todo({ id: 's', title: 'Part', parentId: 'p', status: 'done' })
  const md = todoMarkdown(parent, [parent, sub])
  assert.match(md, /^# DAN-1 Ship/)
  assert.match(md, /#ui/)
  assert.match(md, /Body text/)
  assert.match(md, /- \[x\] .*Part/)
  assert.match(md, /https:\/\/x\.test/)
  assert.ok(!/secret/.test(md))
})

test('duplicateTodo: a fresh open copy with ticks reset, no notes, sessions or done-by, and no new fields', () => {
  const a = todo({ id: 'a', title: 'A', order: 1, status: 'done', doneAt: 5, doneBy: 'codex', description: '- [x] one\n- [X] two', notes: 'n', sessions: [session('codex')], tags: ['t'] })
  const b = todo({ id: 'b', order: 2 })
  const copy = duplicateTodo([a, b], 'a', 'c', 99)
  assert.ok(copy)
  assert.equal(copy.id, 'c')
  assert.equal(copy.status, 'ready')
  assert.equal(copy.description, '- [ ] one\n- [ ] two')
  assert.equal(copy.notes, '')
  assert.deepEqual(copy.sessions, [])
  assert.equal(copy.doneBy, undefined)
  assert.equal(copy.doneAt, null)
  assert.deepEqual(copy.tags, ['t'])
  assert.equal(duplicateTodo([a], 'missing', 'c', 1), null)
  // Rollback: what an older version reads back is the same copy.
  assert.deepEqual(parseTodos([copy]), [copy])
})

test('duplicateTodo: an open copy sits right after its original', () => {
  const a = todo({ id: 'a', order: 1 })
  const b = todo({ id: 'b', order: 2 })
  const copy = duplicateTodo([a, b], 'a', 'c', 1)
  assert.ok(copy && copy.order > 1 && copy.order < 2)
})

test('the step buttons name ⌥ on a Mac and Alt elsewhere', () => {
  const t = (id: string) => ({ t: { id, ref: '', title: id } as never, child: false })
  const n = neighbours([{ key: 'g', items: [t('a'), t('b'), t('c')] }], 'b')
  assert.ok(stepperHtml(n, true).includes('(⌥↑)') && stepperHtml(n, true).includes('(⌥↓)'))
  assert.ok(stepperHtml(n).includes('(Alt+↑)'))
})

test('neighbours and stepperHtml: the to-dos above and below, across groups', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => todo({ id, title: id.toUpperCase() }))
  const groups: ListGroup[] = [
    { key: 'g1', items: [{ t: a, child: false }, { t: b, child: false }] },
    { key: 'g2', items: [{ t: c, child: false }] }
  ]
  const n = neighbours(groups, 'b')
  assert.equal(n?.prev?.id, 'a')
  assert.equal(n?.next?.id, 'c')
  assert.equal(n?.at, 2)
  assert.equal(n?.total, 3)
  assert.equal(neighbours(groups, 'z'), null)
  const first = stepperHtml(neighbours(groups, 'a'))
  assert.match(first, /data-value="prev" disabled/)
  assert.match(first, /data-value="next" data-id="b"/)
  assert.equal(stepperHtml(neighbours([{ key: 'g', items: [{ t: a, child: false }] }], 'a')), '')
})

test('history replace: swaps the current entry and drops the forward tail', () => {
  const one = { kind: 'details', id: '1' } as const
  const two = { kind: 'details', id: '2' } as const
  const h = push(push(startHistory(), one), two)
  const backed = back(h)
  const swapped = replace(backed, { kind: 'details', id: '3' })
  assert.deepEqual(current(swapped), { kind: 'details', id: '3' })
  assert.equal(swapped.entries.length, backed.index + 1)
  assert.equal(replace(swapped, { kind: 'details', id: '3' }), swapped)
})

test('needs filter: the tab shows only while something needs you, and the filter reads back', () => {
  const plain = [todo({ id: 'a' })]
  const needing = [todo({ id: 'b', status: 'review', notes: 'Needs you: pick one', sessions: [session('claude')] })]
  assert.ok(!/tab-needs/.test(tabsHtml(plain, 'active')))
  assert.match(tabsHtml(plain, 'needs'), /tab-needs/)
  if (counts(needing).needs > 0) assert.match(tabsHtml(needing, 'active'), /tab-needs/)
  assert.equal(parseUi({ filter: 'needs' }).filter, 'needs')
  assert.equal(parseFilters({ filter: 'needs' }).filter, 'needs')
  assert.equal(parseUi({ filter: 'nonsense' }).filter, 'active')
})

test('due picks: today, tomorrow and next week', () => {
  assert.deepEqual(
    DUE_PICKS.map(([word]) => word),
    ['today', 'tomorrow', 'in-a-week']
  )
  const sunday = new Date(2026, 11, 20, 13, 0).getTime()
  assert.deepEqual(
    DUE_PICKS.map(([word]) => dueTip(word, sunday)),
    ['Due Sun 20 Dec', 'Due Mon 21 Dec', 'Due Sun 27 Dec']
  )
})

test('search: a bare @ is no filter', () => {
  const all = [todo({ id: 'a' }), todo({ id: 'b' })]
  assert.equal(visibleTodos(all, 'all', '@', 'any').length, 2)
})

test('toggleTerm: adds a word once, and takes it out again in any case', () => {
  assert.equal(toggleTerm('', '@codex'), '@codex')
  assert.equal(toggleTerm('bug @codex', '@codex'), 'bug')
  assert.equal(toggleTerm('bug @Codex', '@codex'), 'bug')
  assert.equal(toggleTerm('bug', '#ui'), 'bug #ui')
})

test('termItems: agents and labels in the tab, most used first, picked ones ticked', () => {
  const all = [
    todo({ id: 'a', tags: ['ui'], sessions: [session('codex')] }),
    todo({ id: 'b', tags: ['ui', 'api'], doneBy: 'claude' }),
    todo({ id: 'c', tags: ['ui'], status: 'done', sessions: [session('pi')] })
  ]
  const items = termItems(all, 'active', '#ui')
  assert.deepEqual(
    items.map((i) => i.value),
    ['@claude', '@codex', '#ui', '#api']
  )
  assert.equal(items.find((i) => i.value === '#ui')?.hint, '2')
  assert.equal(items.find((i) => i.value === '#ui')?.on, true)
  assert.equal(items.find((i) => i.value === '#api')?.on, false)
  assert.match(termMenuHtml(all, 'active', '#ui', true, -1), /aria-selected="true"[^>]*data-value="#ui"/)
  // `#2fa` would search the text for issue 2, so a digit-led label is not offered.
  assert.ok(!termItems([todo({ id: 'd', tags: ['2fa', 'ui'] })], 'active', '').some((i) => i.value === '#2fa'))
  assert.match(termMenuHtml(all, 'active', '#ui', false, -1), /is-on/)
  assert.ok(!/is-on/.test(termMenuHtml(all, 'active', '', false, -1)))
})

test('rowActionItems: what the to-do is already is left out; a done to-do gets no Start, priority or due', () => {
  const open = rowActionItems(todo({ status: 'ready', priority: 'high' })).map((i) => i.value)
  assert.ok(open.includes('start'))
  assert.ok(!open.includes('status:ready'))
  assert.ok(!open.includes('prio:high'))
  assert.ok(open.includes('due:today'))
  assert.ok(!open.includes('due:none'))
  assert.deepEqual(open.slice(-3), ['duplicate', 'markdown', 'delete'])
  const done = rowActionItems(todo({ status: 'done', due: '2026-12-20' })).map((i) => i.value)
  assert.ok(!done.includes('start'))
  assert.ok(!done.some((v) => v.startsWith('prio:') || v.startsWith('due:')))
  assert.deepEqual(rowActionItems(undefined), [])
})

test('rowActionsHtml: a named trigger, the list only when open', () => {
  const t = todo({ id: 'r1', title: 'Fix <it>' })
  const closed = rowActionsHtml(t, null)
  assert.match(closed, /aria-label="Actions for Fix &lt;it&gt;"/)
  assert.ok(!/menu-list/.test(closed))
  assert.match(rowActionsHtml(t, { name: 'row:r1', active: 0 }), /role="listbox"/)
})

test('termItems: a label’s count is how many picking it shows', () => {
  const all = [todo({ id: 'a', tags: ['bug'] }), todo({ id: 'b', tags: ['debug'] })]
  for (const item of termItems(all, 'all')) assert.equal(Number(item.hint), visibleTodos(all, 'all', item.value).length, item.value)
})
