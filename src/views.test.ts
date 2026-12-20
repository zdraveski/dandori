import { assert, test } from 'orca/testing'
import type { Todo } from './model'
import { matchesDue, visibleTodos } from './model'
import { goneParts, parseViews, sameFilters, TODAY_VIEW, VIEW_NAME_MAX, VIEW_QUERY_MAX, VIEWS_MAX, withoutGone, type ViewFilters } from './views'

const filters: ViewFilters = { filter: 'all', scope: 'project:Web', priority: 'high', due: 'week', sort: 'newest', query: '#auth' }
const view = { id: 'v1', name: 'Mine', ...filters }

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

test('a stored view reads back whole', () => {
  assert.deepEqual(parseViews(JSON.parse(JSON.stringify([view]))), [view])
})

test('junk in storage never crashes: non-views are dropped, odd fields fall back', () => {
  for (const junk of [null, undefined, 1, 'x', {}, { views: [view] }]) assert.deepEqual(parseViews(junk), [])
  assert.deepEqual(parseViews([null, 2, 'x', [], {}, { id: 'a' }, { name: 'n' }, { id: '', name: 'n' }, { id: 'b', name: '  ' }, view]), [view])
  const [odd] = parseViews([{ id: 'o', name: 'Odd', filter: 'x', scope: 9, priority: 'urgent', due: {}, sort: null, query: 7 }])
  assert.deepEqual(odd, { id: 'o', name: 'Odd', filter: 'active', scope: 'all', priority: 'any', due: 'any', sort: 'manual', query: '' })
  assert.equal(parseViews([{ ...view, scope: 'follow' }])[0].scope, 'follow')
})

test('stored lists over the caps are cut, and a repeated or built-in id is dropped', () => {
  const many = Array.from({ length: VIEWS_MAX + 5 }, (_, i) => ({ ...view, id: `v${i}`, name: 'n'.repeat(VIEW_NAME_MAX + 9), query: 'q'.repeat(VIEW_QUERY_MAX + 9) }))
  const read = parseViews(many)
  assert.equal(read.length, VIEWS_MAX)
  assert.equal(read[0].name.length, VIEW_NAME_MAX)
  assert.equal(read[0].query.length, VIEW_QUERY_MAX)
  assert.deepEqual(parseViews([view, view, { ...view, id: TODAY_VIEW.id }]), [view])
})

test('the built-in Today view shows open to-dos due today or overdue, in every project', () => {
  const now = new Date()
  const day = (offset: number): string => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const list = [
    todo({ id: 'late', due: day(-3) }),
    todo({ id: 'today', due: day(0), status: 'backlog' }),
    todo({ id: 'tomorrow', due: day(1) }),
    todo({ id: 'done', due: day(-1), status: 'done' }),
    todo({ id: 'undated' })
  ]
  const { filter, query, priority, due, sort, scope } = TODAY_VIEW
  assert.equal(scope, 'all')
  assert.deepEqual(visibleTodos(list, filter, query, { priority, due, sort }).map((t) => t.id), ['late', 'today'])
  assert.equal(matchesDue(list[1], due, Date.now()), true)
})

test('the current filters match a view only while every captured one is the same; the board has no tab', () => {
  assert.equal(sameFilters(view, filters), true)
  for (const change of [{ scope: 'all' }, { priority: 'any' }, { due: 'any' }, { sort: 'manual' }, { query: '' }, { filter: 'done' }] as const)
    assert.equal(sameFilters(view, { ...filters, ...change }), false, JSON.stringify(change))
  assert.equal(sameFilters(view, { ...filters, filter: 'done' }, true), true)
  assert.equal(sameFilters(view, { ...filters, query: ' #AUTH ' }), true)
})

test('a view naming a removed project, repo, workspace or label says so', () => {
  const todos = [todo({ tags: ['auth'], project: 'Web' })]
  assert.deepEqual(goneParts(view, todos, []), [])
  assert.deepEqual(goneParts(view, [], [{ name: 'web', repo: null }]), ['label #auth'])
  assert.deepEqual(goneParts(view, [todo({ tags: ['authz'] })], []), ['project Web'])
  assert.deepEqual(goneParts({ ...view, scope: 'all', query: '#gone rent #12' }, todos, []), ['label #gone'])
  assert.deepEqual(goneParts({ ...view, scope: 'repo:acme/web', query: '' }, todos, [{ name: 'Web', repo: 'acme/web' }]), [])
  assert.deepEqual(goneParts({ ...view, scope: 'repo:acme/api', query: '' }, todos, []), ['repo acme/api'])
  assert.deepEqual(goneParts({ ...view, scope: 'workspace:w1', query: '' }, todos, []), ['that workspace'])
})

test('a gone project or repo widens the view to all projects; a gone label stays in the search box', () => {
  assert.equal(withoutGone(view, ['project Web']).scope, 'all')
  assert.equal(withoutGone(view, ['project Web']).query, '#auth')
  assert.equal(withoutGone(view, ['label #auth']).scope, 'project:Web')
})

test('a repo no to-do or project links is gone, though another repo holds its name; a label is found as search finds it', () => {
  const todos = [todo({ links: ['https://github.com/acme/web-app/issues/1'], tags: ['cafe\u0301'] })]
  assert.deepEqual(goneParts({ ...view, scope: 'repo:acme/web', query: '' }, todos, []), ['repo acme/web'])
  assert.deepEqual(goneParts({ ...view, scope: 'repo:Acme/Web-App', query: '' }, todos, []), [])
  assert.deepEqual(goneParts({ ...view, scope: 'all', query: '#café' }, todos, []), [])
})
