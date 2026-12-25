import { assert, test } from 'orca/testing'
import { applyAgentEvent, moveTodo, needsYou, statusBarText, updateTodo, type Session, type Todo } from './model'
import { NOTIFY_GRACE_MS, parseNotified, planDue, planNotices, planWake } from './notify'
import { applyReports } from './reports'

const todo = (over: Partial<Todo>): Todo => ({
  id: 'x',
  ref: '',
  title: 'x',
  status: 'doing',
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

const session = (over: Partial<Session>): Session => ({
  workspaceId: 'w1',
  workspace: 'web',
  branch: 'main',
  agent: 'claude',
  terminalId: 't1',
  sessionId: null,
  state: 'working',
  at: 0,
  startedAt: 0,
  ...over
})

const NOW = 100 * NOTIFY_GRACE_MS
const EMPTY = { need: [], done: [] }

const waiting = (id: string, ref: string, state: 'waiting' | 'blocked' = 'waiting', at = NOW - 1000): Todo =>
  todo({ id, ref, title: `Task ${ref}`, sessions: [session({ terminalId: `t-${id}`, state, at })] })

test('an agent that needs you notifies once, with the address and title', () => {
  const first = planNotices([waiting('a', 'AR-12')], EMPTY, NOW)
  assert.deepEqual(first.notices, [{ title: 'Dandori', body: 'AR-12 needs you: Task AR-12' }])
  const again = planNotices([waiting('a', 'AR-12', 'blocked')], first.record, NOW + 5000)
  assert.deepEqual(again.notices, [], 'still needs you (waiting, then blocked): no repeat')
  assert.deepEqual(again.record, first.record)
})

test('an agent that went back to work and needs you again notifies again', () => {
  const first = planNotices([waiting('a', 'AR-12')], EMPTY, NOW)
  const working = planNotices([todo({ id: 'a', ref: 'AR-12', sessions: [session({ terminalId: 't-a', state: 'working', at: NOW })] })], first.record, NOW)
  assert.deepEqual(working.notices, [])
  assert.deepEqual(working.record.need, [], 'the record forgets it once it works again')
  assert.equal(planNotices([waiting('a', 'AR-12', 'waiting', NOW + 10)], working.record, NOW + 20).notices.length, 1)
})

test('a working or finished agent, or one on a done to-do, does not notify', () => {
  const list = [
    todo({ id: 'w', ref: 'AR-1', sessions: [session({ state: 'working', at: NOW })] }),
    todo({ id: 'd', ref: 'AR-2', sessions: [session({ state: 'done', at: NOW })] }),
    todo({ id: 'c', ref: 'AR-3', status: 'done', doneAt: NOW, sessions: [session({ state: 'waiting', at: NOW })] })
  ]
  assert.deepEqual(planNotices(list, EMPTY, NOW).notices, [])
})

test('a to-do ticked done by an agent notifies once; one ticked by the user does not', () => {
  const byAgent = todo({ id: 'a', ref: 'AR-12', title: 'Fix login', status: 'done', doneAt: NOW - 1000, doneBy: 'Claude' })
  const byUser = todo({ id: 'b', ref: 'AR-13', title: 'Mine', status: 'done', doneAt: NOW - 1000 })
  const first = planNotices([byAgent, byUser], EMPTY, NOW)
  assert.deepEqual(first.notices, [{ title: 'Dandori', body: 'AR-12 done by Claude: Fix login' }])
  assert.deepEqual(planNotices([byAgent, byUser], first.record, NOW + 1000).notices, [])
  const reopened = planNotices([{ ...byAgent, status: 'review', doneAt: null, doneBy: undefined }], first.record, NOW + 2000)
  assert.deepEqual(reopened.record.done, [])
  const again = planNotices([{ ...byAgent, doneAt: NOW + 3000 }], reopened.record, NOW + 4000)
  assert.equal(again.notices.length, 1, 'done again later: a new event')
})

test('events older than 12 hours are recorded without a notification', () => {
  const old = NOW - NOTIFY_GRACE_MS - 1
  const plan = planNotices(
    [waiting('a', 'AR-1', 'waiting', old), todo({ id: 'b', ref: 'AR-2', status: 'done', doneAt: old, doneBy: 'Codex' })],
    EMPTY,
    NOW
  )
  assert.deepEqual(plan.notices, [])
  assert.equal(plan.record.need.length, 1, 'kept, so it never notifies later')
  assert.deepEqual(plan.record.done, [], 'an old tick needs no record: it is past the 12 hours for good')
})

test('no record yet (the first run): the record is seeded and nothing shows', () => {
  const plan = planNotices([waiting('a', 'AR-1'), waiting('b', 'AR-2', 'waiting', NOW - NOTIFY_GRACE_MS - 1)], null, NOW)
  assert.deepEqual(plan.notices, [], 'what was there before Dandori notified is not news')
  assert.equal(plan.record.need.length, 2)
  assert.deepEqual(planNotices([waiting('a', 'AR-1')], plan.record, NOW + 1000).notices, [], 'and stays quiet after')
})

test('more than 3 at once share one notification', () => {
  const list = ['AR-1', 'AR-2', 'AR-3'].map((ref, i) => waiting(`t${i}`, ref))
  assert.equal(planNotices(list, EMPTY, NOW).notices.length, 3, 'three: one each')
  const four = [...list, todo({ id: 'd', ref: 'AR-4', title: 'Ship', status: 'done', doneAt: NOW, doneBy: 'Codex' })]
  assert.deepEqual(planNotices(four, EMPTY, NOW).notices, [
    {
      title: 'Dandori: 4 to-dos changed',
      body: 'AR-1 needs you: Task AR-1\nAR-2 needs you: Task AR-2\nAR-3 needs you: Task AR-3\nAR-4 done by Codex: Ship'
    }
  ])
})

test('a to-do without an address yet uses its id; a long body is clipped', () => {
  const long = 'x'.repeat(400)
  const [notice] = planNotices([todo({ id: 'k1', title: long, sessions: [session({ state: 'waiting', at: NOW })] })], EMPTY, NOW).notices
  assert.ok(notice.body.startsWith('k1 needs you: xxx'))
  assert.equal(notice.body.length, 200)
  assert.ok(notice.body.endsWith('…'))
})

test('a stored record is read back; anything else is no record', () => {
  assert.deepEqual(parseNotified({ need: ['a t1'], done: ['b 5', 3] }), { need: ['a t1'], done: ['b 5'] })
  assert.equal(parseNotified(null), null)
  assert.equal(parseNotified('junk'), null)
  assert.deepEqual(parseNotified({}), { need: [], done: [] })
})

test('a to-do in review with a Needs you line (an agent reported stuck) notifies once while it stays so', () => {
  const stuck = todo({ id: 'a', ref: 'AR-12', title: 'Fix login', status: 'review', notes: 'Needs you: need the API key', updatedAt: NOW - 1000 })
  const first = planNotices([stuck], EMPTY, NOW)
  assert.deepEqual(first.notices, [{ title: 'Dandori', body: 'AR-12 needs you: Fix login' }])
  assert.deepEqual(planNotices([stuck], first.record, NOW + 5000).notices, [], 'no repeat')
  assert.deepEqual(planNotices([{ ...stuck, status: 'doing' }], EMPTY, NOW).notices, [], 'only in review')
})

test('an agent that needs you and its stuck report (a Needs you line) are one notice, in either order', () => {
  const blocked = (notes: string): Todo => ({ ...waiting('a', 'AR-12', 'blocked'), status: 'review', notes, updatedAt: NOW - 500 })
  const both = planNotices([blocked('Needs you: need the API key')], EMPTY, NOW)
  assert.deepEqual(both.notices, [{ title: 'Dandori', body: 'AR-12 needs you: Task AR-12' }], 'at once: one')

  const agentFirst = planNotices([blocked('')], EMPTY, NOW)
  assert.equal(agentFirst.notices.length, 1)
  assert.deepEqual(planNotices([blocked('Needs you: need the API key')], agentFirst.record, NOW + 10).notices, [], 'the line after: none')

  const line = todo({ id: 'a', ref: 'AR-12', title: 'Task AR-12', status: 'review', notes: 'Needs you: need the API key', updatedAt: NOW - 500 })
  const lineFirst = planNotices([line], EMPTY, NOW)
  assert.equal(lineFirst.notices.length, 1)
  assert.deepEqual(planNotices([blocked('Needs you: need the API key')], lineFirst.record, NOW + 10).notices, [], 'the agent after: none')
})

const SENT = new Set(['a'])
const stuckOn = (list: Todo[], at: number, text = 'pick a db'): Todo[] => applyReports(list, [{ kind: 'stuck', ref: 'AR-12', text }], at, SENT).todos

test('an agent event never answers its own stuck line: a title update while working, then the agent stops', () => {
  const doing = todo({ id: 'a', ref: 'AR-12', title: 'Fix login', sessions: [session({ terminalId: 't-a', state: 'working', at: NOW - 5000 })] })
  const stuck = stuckOn([doing], NOW - 1000)
  assert.equal(stuck[0].status, 'review')
  const first = planNotices(stuck, EMPTY, NOW)
  assert.equal(first.notices.length, 1)
  // Orca sends agent.status.changed again for a session already working (a title update): nothing moves.
  const titled = applyAgentEvent(stuck, { terminalId: 't-a', state: 'working' }, NOW + 10) ?? stuck
  assert.equal(titled[0].status, 'review')
  assert.equal(titled[0].notes, 'Needs you: pick a db')
  const stopped = applyAgentEvent(titled, { terminalId: 't-a', state: 'done' }, NOW + 20) ?? titled
  assert.equal(stopped[0].status, 'review')
  assert.ok(needsYou(stopped[0]), 'the need is not lost')
  assert.equal(statusBarText(stopped).tone, 'warning')
  assert.deepEqual(planNotices(stopped, first.record, NOW + 20).notices, [], 'told once already')
})

test('the agent resuming after a stuck report (you answered in its terminal, or approved a prompt) answers the line', () => {
  const stopped = todo({ id: 'a', ref: 'AR-12', title: 'Fix login', sessions: [session({ terminalId: 't-a', state: 'working', at: NOW - 5000 })] })
  const stuck = stuckOn([stopped], NOW - 1000)
  const first = planNotices(stuck, EMPTY, NOW)
  assert.equal(first.notices.length, 1)
  const halted = applyAgentEvent(stuck, { terminalId: 't-a', state: 'done' }, NOW + 5)!
  assert.equal(halted[0].status, 'review')
  const afterHalt = planNotices(halted, first.record, NOW + 5)
  const resumed = applyAgentEvent(halted, { terminalId: 't-a', state: 'working' }, NOW + 10)!
  assert.equal(resumed[0].status, 'doing')
  assert.equal(resumed[0].notes, 'Answered: pick a db')
  const during = planNotices(resumed, afterHalt.record, NOW + 10)
  const finished = applyAgentEvent(resumed, { terminalId: 't-a', state: 'done' }, NOW + 20)!
  assert.equal(finished[0].status, 'review')
  assert.equal(finished[0].notes, 'Answered: pick a db')
  assert.equal(statusBarText(finished).tone, 'neutral')
  assert.deepEqual(planNotices(finished, during.record, NOW + 20).notices, [])
  for (const from of ['waiting', 'blocked'] as const) {
    const held = stuckOn([todo({ id: 'a', ref: 'AR-12', sessions: [session({ terminalId: 't-a', state: from, at: NOW - 5000 })] })], NOW - 1000)
    assert.equal(applyAgentEvent(held, { terminalId: 't-a', state: 'working' }, NOW)![0].notes, 'Answered: pick a db', from)
  }
})

test('a move out of review by you answers the Needs you line; the agent finishing later is not news; a new stuck report is', () => {
  const stuck = stuckOn([todo({ id: 'a', ref: 'AR-12', title: 'Fix login', sessions: [session({ terminalId: 't-a', state: 'done', at: NOW - 5000 })] })], NOW - 1000)
  const first = planNotices(stuck, EMPTY, NOW)
  assert.equal(first.notices.length, 1)
  assert.equal(updateTodo(stuck, 'a', { status: 'doing' }, NOW)!.todo.notes, 'Needs you: pick a db', 'not unless asked')
  const moved = moveTodo(stuck, 'a', 'doing', null, NOW + 5, { answer: true })!
  assert.equal(moved.todo.notes, 'Answered: pick a db', 'a drag answers it')
  const answered = updateTodo(stuck, 'a', { status: 'doing' }, NOW + 10, { answer: true })!.todos
  assert.equal(answered[0].notes, 'Answered: pick a db')
  const afterWork = planNotices(answered, first.record, NOW + 10)
  const finished = applyAgentEvent(answered, { terminalId: 't-a', state: 'working' }, NOW + 15)!
  const back = applyAgentEvent(finished, { terminalId: 't-a', state: 'done' }, NOW + 20)!
  assert.equal(back[0].status, 'review')
  const quiet = planNotices(back, afterWork.record, NOW + 20)
  assert.deepEqual(quiet.notices, [], 'the answered line is not news')
  assert.equal(statusBarText(back).tone, 'neutral')
  const again = stuckOn(back, NOW + 30, 'which port')
  assert.equal(again[0].status, 'review')
  assert.equal(planNotices(again, quiet.record, NOW + 30).notices.length, 1, 'a new stuck report is')
  assert.equal(statusBarText(again).tone, 'warning')
})

test('a stuck report with the same text as an answered line: fresh it is a new need; from a leftover .taken it was applied', () => {
  const answered = todo({ id: 'a', ref: 'AR-12', status: 'doing', notes: 'Answered: pick a db', updatedAt: NOW - 1000 })
  const report = [{ kind: 'stuck' as const, ref: 'AR-12', text: 'pick a db' }]
  const leftover = applyReports([answered], report, NOW, SENT, { leftover: true })
  assert.equal(leftover.changed, false, 'read again after a crash: already applied')
  assert.deepEqual(leftover.todos, [answered])
  const before = planNotices([answered], EMPTY, NOW).record
  const fresh = applyReports([answered], report, NOW, SENT)
  assert.equal(fresh.changed, true)
  assert.equal(fresh.todos[0].status, 'review')
  assert.equal(fresh.todos[0].notes, 'Answered: pick a db\n\nNeeds you: pick a db')
  assert.equal(planNotices(fresh.todos, before, NOW + 10).notices.length, 1)
  const plain = todo({ id: 'a', ref: 'AR-12', status: 'doing', notes: 'Answered: the agent is stuck' })
  assert.equal(applyReports([plain], [{ kind: 'stuck', ref: 'AR-12', text: '' }], NOW, SENT).todos[0].status, 'review', 'the default text too')
})

test('an agent dropped on its first check (terminal not listed yet) still notifies once it is shown', () => {
  const list = [waiting('a', 'AR-12')]
  const dropped = planNotices(list, EMPTY, NOW, [todo({ id: 'a', ref: 'AR-12', title: 'Task AR-12' })])
  assert.deepEqual(dropped.notices, [])
  assert.deepEqual(dropped.record.need, [], 'never shown: not recorded')
  assert.equal(planNotices(list, dropped.record, NOW + 1000).notices.length, 1)
})

test('a previously notified stopped session does not suppress a later Needs you notice, and vice versa', () => {
  const stoppedSess = session({ terminalId: 't-old', state: 'done', at: NOW - 2000, stopped: { limit: true } })
  const afterStop = planNotices([todo({ id: 'a', ref: 'AR-12', title: 'Fix login', status: 'doing', sessions: [stoppedSess] })], EMPTY, NOW)
  assert.equal(afterStop.notices.length, 1)
  assert.match(afterStop.notices[0].body, /stopped at the usage limit/)

  const needsLater = planNotices(
    [todo({ id: 'a', ref: 'AR-12', title: 'Fix login', status: 'review', notes: 'Needs you: need key', updatedAt: NOW - 500, sessions: [stoppedSess] })],
    afterStop.record,
    NOW + 1000
  )
  assert.deepEqual(needsLater.notices, [{ title: 'Dandori', body: 'AR-12 needs you: Fix login' }])

  const reviewOnly = todo({ id: 'b', ref: 'AR-13', title: 'Ship', status: 'review', notes: 'Needs you: review', updatedAt: NOW - 2000 })
  const lineFirst = planNotices([reviewOnly], EMPTY, NOW)
  assert.equal(lineFirst.notices.length, 1)

  const crashLater = planNotices(
    [{ ...reviewOnly, sessions: [session({ terminalId: 't-b', state: 'done', at: NOW - 500, stopped: { limit: false } })] }],
    lineFirst.record,
    NOW + 1000
  )
  assert.deepEqual(crashLater.notices, [{ title: 'Dandori', body: 'AR-13 stopped with an error: Ship' }])
})

const TEN = new Date(2026, 11, 15, 10, 0).getTime()
const dated = (id: string, due: string, over: Partial<Todo> = {}): Todo => todo({ id, ref: id.toUpperCase(), title: `Task ${id}`, due, ...over })
const bodies = (p: { notices: { body: string }[] }): string[] => p.notices.map((n) => n.body)

test('a due date is told once, on the day or once overdue, from 09:00', () => {
  const todos = [dated('a', '2026-12-15'), dated('b', '2026-12-16')]
  const early = planDue(todos, [], new Date(2026, 11, 15, 8, 59).getTime(), 9)
  assert.deepEqual([bodies(early), early.record], [[], []])
  const first = planDue(todos, early.record, TEN, 9)
  assert.deepEqual([bodies(first), first.record], [['A is due today: Task a'], ['a 2026-12-15']])
  assert.deepEqual(bodies(planDue(todos, first.record, TEN, 9)), [])
  const next = planDue(todos, first.record, new Date(2026, 11, 16, 9, 0).getTime(), 9)
  assert.deepEqual([bodies(next), next.record], [['B is due today: Task b'], ['a 2026-12-15', 'b 2026-12-16']])
  assert.deepEqual(bodies(planDue([dated('a', '2026-12-14')], next.record, TEN, 9)), ['A is overdue: Task a'], 'a moved date is told again')
})

test('the first look keeps quiet about what is already overdue and tells what is due today', () => {
  const plan = planDue([dated('a', '2026-12-01'), dated('b', '2026-12-15')], null, TEN, 9)
  assert.deepEqual([bodies(plan), plan.record], [['B is due today: Task b'], ['a 2026-12-01', 'b 2026-12-15']])
})

test('a done or waiting to-do is not told; one already told stays told while it waits', () => {
  const held = { wait: { for: 'legal' } }
  assert.deepEqual(planDue([dated('a', '2026-12-15', { status: 'done' }), dated('b', '2026-12-15', held)], [], TEN, 9), { notices: [], record: [] })
  assert.deepEqual(planDue([dated('b', '2026-12-15', held)], ['b 2026-12-15'], TEN, 9).record, ['b 2026-12-15'])
})

test('a to-do ticked and reopened is not told again; an overdue one does not wait for the hour', () => {
  const done = planDue([dated('a', '2026-12-15', { status: 'done' })], ['a 2026-12-15'], TEN, 9)
  assert.deepEqual(done.record, ['a 2026-12-15'])
  assert.deepEqual(bodies(planDue([dated('a', '2026-12-15')], done.record, TEN, 9)), [])
  assert.deepEqual(bodies(planDue([dated('a', '2026-12-14'), dated('b', '2026-12-15')], [], new Date(2026, 11, 15, 7, 30).getTime(), 9)), ['A is overdue: Task a'])
})

test('more than 3 due at once share one notification', () => {
  const plan = planDue(['a', 'b', 'c', 'd'].map((id) => dated(id, '2026-12-15')), [], TEN, 9)
  assert.equal(plan.notices.length, 1)
  assert.equal(plan.notices[0].title, 'Dandori: 4 to-dos due')
})

test('a snooze that ends is told once, and only once it has really ended', () => {
  const MIN = 60_000
  const now = Date.UTC(2026, 11, 21, 10, 0)
  const until = new Date(now + 30 * MIN).toISOString()
  const asleep = (over: Partial<Todo> = {}): Todo => todo({ id: 'a', ref: 'WEB-12', title: 'Fix login', wait: { until }, ...over })
  const bodies = (p: { notices: { body: string }[] }): string[] => p.notices.map((n) => n.body)
  const first = planWake([asleep()], null, now)
  assert.deepEqual(first.notices, [], 'the first run only records')
  assert.deepEqual(first.record, [`a ${until}`])
  assert.deepEqual(planWake([asleep()], first.record, now + 10 * MIN).notices, [], 'still asleep')
  const awake = todo({ id: 'a', ref: 'WEB-12', title: 'Fix login' })
  const woke = planWake([awake], first.record, now + 31 * MIN)
  assert.deepEqual(bodies(woke), ['Back from snooze: WEB-12 Fix login'])
  assert.deepEqual(woke.record, [])
  assert.deepEqual(planWake([awake], woke.record, now + 32 * MIN).notices, [], 'not twice')
  assert.deepEqual(planWake([awake], first.record, now + 10 * MIN).notices, [], 'unsnoozed by hand before its time')
  assert.deepEqual(planWake([asleep({ wait: { until: new Date(now + 90 * MIN).toISOString() } })], first.record, now + 40 * MIN).notices, [], 'moved to a later time')
  assert.deepEqual(planWake([], first.record, now + 31 * MIN).notices, [], 'deleted')
  assert.deepEqual(planWake([{ ...awake, status: 'done' }], first.record, now + 31 * MIN).notices, [], 'done')
  assert.deepEqual(planWake([asleep({ wait: { for: 'Sam', until } })], null, now).record, [], 'waiting for a person is no snooze')
  const many = [1, 2, 3, 4].map((n) => asleep({ id: `t${n}`, ref: `W-${n}` }))
  const recorded = planWake(many, null, now).record
  const woken = planWake(many.map((t) => ({ ...t, wait: undefined })), recorded, now + 31 * MIN)
  assert.equal(woken.notices.length, 1, 'many at once share one notice')
  assert.match(woken.notices[0].title, /4 to-dos back from snooze/)
})
