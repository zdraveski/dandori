import { assert, test } from 'orca/testing'
import type { Session, Todo } from '../model'
import { QUIET_DAYS, boardHtml, listHtml, quietHtml } from './view'

const DAY = 86_400_000
const NOW = 100 * DAY

const todo = (id: string, extra: Partial<Todo> = {}): Todo => ({
  id,
  ref: `AR-${id}`,
  title: `Task ${id}`,
  status: 'doing',
  priority: null,
  tags: [],
  links: [],
  description: '',
  notes: '',
  project: null,
  parentId: null,
  sessions: [],
  codeFolder: null,
  createdAt: 1,
  updatedAt: NOW - 5 * DAY,
  ...extra
} as Todo)

const session = (extra: Partial<Session>): Session =>
  ({ workspaceId: 'w', workspace: 'w', branch: null, agent: 'claude', terminalId: 't', sessionId: 's', state: 'done', at: NOW - 6 * DAY, startedAt: 1, ...extra } as Session)

test('a Doing to-do with nothing happening for days says for how long', () => {
  assert.ok(quietHtml(todo('1'), NOW).includes('>quiet 5d</span>'))
  assert.equal(quietHtml(todo('1', { updatedAt: NOW - QUIET_DAYS * DAY + 1 }), NOW), '')
  assert.ok(quietHtml(todo('1', { updatedAt: NOW - QUIET_DAYS * DAY }), NOW).includes(`quiet ${QUIET_DAYS}d`))
})

test('other statuses, a wait and a live agent say nothing', () => {
  for (const status of ['backlog', 'ready', 'done'] as const) assert.equal(quietHtml(todo('1', { status }), NOW), '')
  assert.equal(quietHtml(todo('1', { wait: { for: 'Ana' } }), NOW), '')
  for (const state of ['working', 'blocked', 'waiting'] as const) assert.equal(quietHtml(todo('1', { sessions: [session({ state })] }), NOW), '')
})

test('a gone terminal is no activity, and a newer session is', () => {
  const working = todo('1', { sessions: [session({ state: 'working' })] })
  assert.ok(quietHtml(working, NOW, new Set(['t'])).includes('quiet 5d'))
  assert.equal(quietHtml(todo('1', { sessions: [session({ at: NOW - DAY })] }), NOW), '')
})

test('the list and the board show it, not on a to-do with sub-issues', () => {
  const alone = [todo('1')]
  assert.ok(listHtml(alone, 'all', '', 'any', {}, true, new Map(), {}, false, alone, null, NOW).includes('quiet 5d'))
  assert.ok(boardHtml(alone, '', 'any', {}, true, new Map(), {}, alone, NOW).includes('quiet 5d'))
  const family = [todo('1'), todo('2', { status: 'ready', parentId: '1' })]
  assert.ok(!boardHtml(family, '', 'any', {}, true, new Map(), {}, family, NOW).includes('quiet'))
})
