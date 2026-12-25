import { assert, test } from 'orca/testing'
import { AUTO_REVIEW_MAX, AUTO_REVIEW_WINDOW_MS, finishedByAgent, hasRoom, pickAutoReview } from './auto-review'
import { reopenOnFindings } from './reports'
import type { Session, Todo } from './model'

const session = (agent: string | null, workspaceId = 'w1', at = 1, sessionId: string | null = null): Session => ({ workspaceId, workspace: workspaceId, branch: null, agent, terminalId: null, sessionId, state: null, at, startedAt: at })
const todo = (id: string, over: Partial<Todo> = {}): Todo =>
  ({ id, ref: id, parentId: null, title: `T ${id}`, status: 'doing', priority: null, tags: [], project: null, description: '', notes: '', links: [], sessions: [session('claude')], order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...over }) as Todo

test('a to-do an agent’s done ticked is picked, once, with a session to review in', () => {
  const before = [todo('a'), todo('b'), todo('c', { status: 'done', doneBy: 'claude' }), todo('d', { sessions: [] }), todo('e')]
  const after = before.map((t) => ({ ...t, status: 'done' as const, doneBy: 'claude' }))
  const ids = new Set(['a', 'c', 'd', 'e'])
  assert.deepEqual(finishedByAgent(before, after, ids).map((t) => t.id), ['a', 'e'], 'b was not reported; c was done already; d has no session')
  assert.deepEqual(finishedByAgent(after, after, ids), [], 'applying the same report again picks nothing')
  assert.deepEqual(finishedByAgent(before, [todo('a', { status: 'review' })], new Set(['a'])), [], 'one the done gate held is in review, not done')
})

test('the reviewer is another agent than the builder, in the builder’s workspace', () => {
  const a = todo('a', { sessions: [session('claude', 'w9')] })
  const other = todo('b', { sessions: [session('codex', 'w2', 5, 's-codex')] })
  assert.deepEqual(pickAutoReview(a, [a, other]), { ok: true, agent: 'codex', workspaceId: 'w9' })
  const refused = pickAutoReview(a, [a])
  assert.equal(refused.ok, false)
  assert.match(refused.ok ? '' : refused.why, /no agent other than its builder/)
  assert.equal(pickAutoReview(todo('x', { sessions: [] }), []).ok, false)
  const never = todo('c', { sessions: [{ ...session('omp', 'w3', 9), startedAt: 9 }] })
  const ran = todo('r', { sessions: [{ ...session('cursor', 'w4', 9), startedAt: 3 }] })
  assert.equal(pickAutoReview(a, [a, ran]).ok && (pickAutoReview(a, [a, ran]) as { agent: string }).agent, 'cursor', 'a session that changed after launch counts without an id')
  const none = pickAutoReview(a, [a, never])
  assert.equal(none.ok, false, 'an agent whose launch never reached a session (not installed) is not a reviewer')
  assert.equal(pickAutoReview(a, [a, never, other]).ok && (pickAutoReview(a, [a, never, other]) as { agent: string }).agent, 'codex')
})

test('pickAutoReview chooses the workspace of the latest active session, matching builderOf', () => {
  const a = todo('a', { sessions: [session('codex', 'w_old', 100, 's1'), session('claude', 'w_active', 500, 's2')] })
  assert.deepEqual(pickAutoReview(a, [a]), { ok: true, agent: 'codex', workspaceId: 'w_active' })
  const tied = todo('t', { sessions: [session('claude', 'w_first', 200, 's1'), session('codex', 'w_second', 200, 's2')] })
  assert.deepEqual(pickAutoReview(tied, [tied]), { ok: true, agent: 'codex', workspaceId: 'w_first' }, 'equal times: first wins')
})

test('no more than two reviews start within ten minutes', () => {
  const now = 10_000_000
  assert.equal(AUTO_REVIEW_MAX, 2)
  assert.ok(hasRoom([], now))
  assert.ok(hasRoom([now - 1000], now))
  assert.ok(!hasRoom([now - 2000, now - 1000], now))
  assert.ok(hasRoom([now - AUTO_REVIEW_WINDOW_MS - 1, now - 1000], now), 'one that started longer ago no longer counts')
})

test('the first finding of a review of a Done to-do takes it back to review; “Found nothing.” leaves it done', () => {
  const done = (id: string): Todo => todo(id, { status: 'done', doneAt: 5, doneBy: 'claude', notes: 'Done by claude: ok' })
  const list = [done('a'), done('b'), todo('c')]
  const pending = new Set(['a', 'b', 'c'])
  const at = (ref: string): string | undefined => list.find((t) => t.id === ref)?.id
  const out = reopenOnFindings(list, [{ kind: 'note', ref: 'a', text: 'No test for a blank name' }, { kind: 'note', ref: 'b', text: 'Found nothing.' }, { kind: 'note', ref: 'c', text: 'x' }], pending, at, 9)
  assert.deepEqual(out.reopened, ['a'])
  assert.deepEqual(out.decided, ['a', 'b', 'c'], 'each to-do is decided by its first note')
  const a = out.todos.find((t) => t.id === 'a')!
  assert.equal(a.status, 'review')
  assert.match(a.notes, /Needs you: Auto-review found something/)
  assert.equal(out.todos.find((t) => t.id === 'b')!.status, 'done')
  assert.equal(out.todos.find((t) => t.id === 'c')!.status, 'doing', 'a to-do that is not done is left alone')
  assert.equal(pending.size, 3, 'pending is not mutated before the caller saves')
  for (const id of out.decided) pending.delete(id)
  assert.deepEqual(reopenOnFindings(out.todos, [{ kind: 'note', ref: 'a', text: 'second finding' }], pending, at, 10).reopened, [])
})
