import { assert, test } from 'orca/testing'
import { seenAgents } from './agent-choice'
import type { Session } from './model'
import { retryBlocked, retryPlan, retryStep, stopWhy, stoppedSession, type RetryPlan } from './retry'

const NOW = 1_000_000
const session = (over: Partial<Session> = {}): Session => ({
  workspaceId: 'wt1', workspace: 'web', branch: 'feat', agent: 'claude', terminalId: 'term_1', sessionId: 'sid1', state: 'done', at: 10, startedAt: 1, ...over
})
const stopped = (over: Partial<Session> = {}, limit = true, resetsAt?: number): Session =>
  session({ stopped: { limit, ...(resetsAt === undefined ? {} : { resetsAt }) }, ...over })
const nice = (a: string): string => (a === 'claude' ? 'Claude' : a === 'codex' ? 'Codex' : a)
const clock = (at: number): string => `t${at}`
const plan = (sessions: Session[], extra: Partial<Parameters<typeof retryPlan>[0]> = {}) =>
  retryPlan({
    sessions,
    seen: seenAgents(sessions.map((s) => ({ agent: s.agent, at: s.at }))),
    workspaceIds: ['wt1'],
    now: NOW,
    name: nice,
    clock,
    ...extra
  })

test('only the newest session counts, and only when it is stopped', () => {
  assert.equal(stoppedSession([]), null)
  assert.equal(stoppedSession([session()]), null)
  const old = stopped({ at: 5 })
  assert.equal(stoppedSession([session({ at: 20, terminalId: 'term_2' }), old]), null, 'a newer running session: nothing to retry')
  assert.equal(stoppedSession([session({ at: 1, terminalId: 'term_2' }), old]), old, 'order given does not matter, the time does')
  const first = stopped({ terminalId: 'a' })
  assert.equal(stoppedSession([first, stopped({ terminalId: 'b' })]), first, 'equal times: the first')
  assert.equal(plan([session()]), null)
})

test('why it stopped: a limit with its reset, a reset already past, a limit with none, an error', () => {
  assert.equal(stopWhy({ limit: true, resetsAt: NOW + 5 }, NOW, clock), `usage limit until t${NOW + 5}`)
  assert.equal(stopWhy({ limit: true, resetsAt: NOW - 5 }, NOW, clock), 'usage limit, since reset')
  assert.equal(stopWhy({ limit: true }, NOW, clock), 'usage limit')
  assert.equal(stopWhy({ limit: false, resetsAt: NOW + 5 }, NOW, clock), 'error')
})

test('default: another agent seen, the line says which and why', () => {
  const sessions = [stopped({ at: 30 }, true, NOW + 60_000), session({ agent: 'Codex', at: 20, terminalId: 'term_9', sessionId: null })]
  const p = plan(sessions)!
  assert.equal(p.agent, 'codex', 'mixed case seen as the built-in id')
  assert.equal(p.source, 'other')
  assert.equal(p.line, `Retry with Codex (Claude stopped: usage limit until t${NOW + 60_000})`)
  assert.equal(p.key, 'term_1')
})

test('stopped with an error', () => {
  const p = plan([stopped({}, false), session({ agent: 'codex', at: 2, terminalId: 'x' })])!
  assert.equal(p.line, 'Retry with Codex (Claude stopped: error)')
})

test('one agent only: the picker agent is used and the line says no other was seen', () => {
  const p = plan([stopped()], { fallback: 'codex' })!
  assert.equal(p.agent, 'codex')
  assert.equal(p.source, 'fallback')
  assert.equal(p.line, 'Retry with Codex: no other agent seen yet (Claude stopped: usage limit)')
  const same = plan([stopped()], { fallback: 'CLAUDE' })!
  assert.equal(same.agent, 'claude', 'the same agent again is allowed (a limit that has reset)')
  assert.match(same.line, /no other agent seen yet/)
  const none = plan([stopped()])!
  assert.equal(none.agent, null)
  assert.equal(none.source, 'none')
  assert.match(none.line, /^No agent known to retry with; pick one/)
})

test('the user’s pick wins over the default', () => {
  const sessions = [stopped({ at: 30 }), session({ agent: 'codex', at: 20, terminalId: 'x' })]
  const p = plan(sessions, { picked: 'OpenCode' })!
  assert.equal(p.agent, 'opencode')
  assert.equal(p.source, 'picked')
  assert.equal(p.line, 'Retry with opencode (your pick; Claude stopped: usage limit)')
})

test('builder unknown: the stopped session names no agent', () => {
  const p = plan([stopped({ agent: null, terminalId: null }, true, NOW + 1), session({ agent: 'codex', at: 2, terminalId: 'x' })])!
  assert.equal(p.stoppedAgent, '')
  assert.equal(p.agent, 'codex')
  assert.equal(p.line, `Retry with Codex (The agent stopped: usage limit until t${NOW + 1})`)
  assert.equal(p.canResume, false, 'no agent and no terminal: a session id alone cannot resume')
  assert.equal(plan([stopped({ agent: null })])!.canResume, true, 'no agent but its terminal: Open focuses it')
})

test('mixed-case names are the same agent: Claude Code stopped, Claude is not another agent', () => {
  const p = plan([stopped({ agent: 'Claude Code' }), session({ agent: ' CLAUDE ', at: 2, terminalId: 'x' }), session({ agent: 'Codex', at: 1, terminalId: 'y' })])!
  assert.equal(p.stoppedAgent, 'claude')
  assert.equal(p.agent, 'codex')
})

test('resumable: a terminal, or a session id and an agent, and its workspace still open', () => {
  assert.equal(plan([stopped()])!.canResume, true)
  assert.equal(plan([stopped({ sessionId: null })])!.canResume, true, 'no session id, but its terminal may be open in the worktree')
  assert.equal(plan([stopped({ terminalId: null })])!.canResume, true, 'no terminal, but a session id and an agent')
  assert.equal(plan([stopped({ terminalId: null, sessionId: null })])!.canResume, false, 'neither')
  assert.equal(plan([stopped({ terminalId: null, agent: null })])!.canResume, false, 'a session id needs an agent')
  assert.equal(plan([stopped({ terminalId: '' })])!.canResume, true, 'an empty terminal id is none, the session id still counts')
  assert.equal(plan([stopped({ terminalId: '', sessionId: null })])!.canResume, false, 'an empty terminal id is none')
  const gone = plan([stopped()], { workspaceIds: ['other'] })!
  assert.equal(gone.canResume, false, 'workspace closed, terminal or not')
  assert.equal(gone.workspaceOpen, false)
  assert.equal(plan([stopped()], { workspaceIds: [] })!.workspaceOpen, false)
})

test('the most recently used other agent: the stopped agent in the middle of the seen list does not shift the pick', () => {
  const sessions = [stopped({ at: 30 })]
  assert.equal(plan(sessions, { seen: ['codex', 'claude', 'cursor'] })!.agent, 'codex', 'the newest other, not the one after claude')
  assert.equal(plan(sessions, { seen: ['cursor', 'claude', 'codex'] })!.agent, 'cursor')
  assert.equal(plan(sessions, { seen: ['claude', 'cursor', 'codex'] })!.agent, 'cursor', 'stopped agent first: the next newest')
  assert.equal(plan(sessions, { seen: ['codex', 'cursor', 'claude'] })!.agent, 'codex', 'stopped agent last')
  assert.equal(plan(sessions, { seen: ['codex', 'CLAUDE', 'cursor'] })!.agent, 'codex', 'case does not matter')
})

test('seen also holds the agents of other to-dos: the most recent of them is the default', () => {
  const own = [stopped({ at: 30 }), session({ agent: 'omp', at: 5, terminalId: 'o' })]
  // The panel's list covers every to-do: cursor was used most recently elsewhere, then claude, then codex, then omp.
  const everywhere = seenAgents([{ agent: 'codex', at: 8 }, { agent: 'claude', at: 30 }, { agent: 'cursor', at: 40 }, { agent: 'omp', at: 5 }])
  const p = plan(own, { seen: everywhere })!
  assert.equal(p.agent, 'cursor')
  assert.equal(p.source, 'other')
  const middle = plan([stopped({ at: 30 })], { seen: seenAgents([{ agent: 'codex', at: 50 }, { agent: 'claude', at: 30 }, { agent: 'cursor', at: 10 }]) })!
  assert.equal(middle.agent, 'codex')
})

test('a Done to-do has no retry', () => {
  assert.equal(plan([stopped()], { done: true }), null)
  assert.notEqual(plan([stopped()], { done: false }), null)
})

test('another agent still active in the stopped session’s workspace blocks the retry, in each live state', () => {
  const old = stopped({ at: 30, terminalId: 'old' })
  const text = 'another agent is still working on this to-do in web'
  for (const state of ['working', 'blocked', 'waiting'] as const) {
    const sessions = [old, session({ state, at: 5, terminalId: 'x', agent: 'codex' })]
    assert.equal(retryBlocked(sessions, old), text, state)
    const p = plan(sessions)!
    assert.equal(p.blocked, text, state)
    assert.equal(p.agent, 'codex', 'the plan still names the agent')
  }
  assert.equal(plan([old])!.blocked, null)
})

test('what does not block: done or stateless sessions, other workspaces, sessions that stopped, the stopped session itself', () => {
  const old = stopped({ at: 30, terminalId: 'old' })
  const beside = (over: Partial<Session>): string | null => retryBlocked([old, session({ at: 5, terminalId: 'x', ...over })], old)
  assert.equal(beside({ state: 'done' }), null, 'a finished session')
  assert.equal(beside({ state: null }), null, 'no state')
  assert.equal(beside({ state: 'working', workspaceId: 'wt2' }), null, 'working in another workspace')
  assert.equal(beside({ state: 'blocked', workspaceId: 'wt2', workspace: 'api' }), null)
  assert.equal(beside({ state: 'working', stopped: { limit: false } }), null, 'a session that stopped does not count')
  assert.equal(retryBlocked([old], old), null, 'alone')
  assert.equal(plan([old, session({ state: 'working', workspaceId: 'wt2', terminalId: 'x', at: 5 })])!.blocked, null)
})

test('the block names the stopped session’s workspace', () => {
  const old = stopped({ at: 30, workspace: 'api' })
  assert.equal(retryBlocked([old, session({ state: 'working', at: 5, terminalId: 'x', workspace: 'web' })], old), 'another agent is still working on this to-do in api')
})

const stage = (over: Partial<Parameters<typeof plan>[1]> = {}): RetryPlan => plan([stopped({ at: 30 }), session({ agent: 'codex', at: 20, terminalId: 'c' })], over)!
const NOTHING = { launch: null, ask: null, resume: null }

test('a click on Retry with a resumable session launches nothing: the warning comes first', () => {
  const p = stage()
  assert.equal(p.canResume, true)
  assert.equal(p.agent, 'codex')
  const step = retryStep({ plan: p, asked: null, action: 'retry', busy: false })
  assert.equal(step.launch, null)
  assert.deepEqual(step.ask, { key: 'term_1', agent: 'codex' })
  assert.equal(step.resume, null)
})

test('a click on Retry with nothing to resume launches the agent at once, with no warning', () => {
  const p = plan([stopped({ terminalId: null, sessionId: null, at: 30 }), session({ agent: 'codex', at: 20, terminalId: 'c' })])!
  assert.equal(p.canResume, false)
  const step = retryStep({ plan: p, asked: null, action: 'retry', busy: false })
  assert.deepEqual(step.launch, { key: 'wt1', agent: 'codex' })
  assert.equal(step.ask, null)
  assert.equal(step.resume, null)
})

test('Confirm launches exactly the agent the warning named, once', () => {
  const p = stage()
  const asked = { key: p.key, agent: 'codex' }
  const step = retryStep({ plan: p, asked, action: 'confirm', busy: false })
  assert.deepEqual(step.launch, { key: 'term_1', agent: 'codex' })
  assert.equal(step.ask, null, 'the warning goes')
  assert.deepEqual(retryStep({ plan: p, asked, action: 'confirm', busy: true }), NOTHING, 'not while one starts')
  assert.equal(retryStep({ plan: p, asked: null, action: 'confirm', busy: false }).launch, null, 'no warning was up')
  const picked = stage({ picked: 'opencode' })
  assert.deepEqual(retryStep({ plan: picked, asked, action: 'confirm', busy: false }), NOTHING, 'the agent changed since: nothing starts')
  assert.equal(retryStep({ plan: { ...p, key: 'term_2' }, asked, action: 'confirm', busy: false }).launch, null, 'the session changed since')
  assert.equal(retryStep({ plan: { ...p, canResume: false }, asked, action: 'confirm', busy: false }).launch, null, 'no longer resumable: the warning is gone, so is the confirm')
  assert.equal(retryStep({ plan: { ...p, blocked: 'another agent is still working on this to-do in web' }, asked, action: 'confirm', busy: false }).launch, null)
  assert.equal(retryStep({ plan: null, asked, action: 'confirm', busy: false }).launch, null)
})

test('Cancel and Esc launch nothing and take the warning down; Resume opens the old session instead', () => {
  const p = stage()
  const asked = { key: p.key, agent: 'codex' }
  assert.deepEqual(retryStep({ plan: p, asked, action: 'cancel', busy: false }), NOTHING)
  const resume = retryStep({ plan: p, asked, action: 'resume', busy: false })
  assert.equal(resume.launch, null)
  assert.equal(resume.ask, null)
  assert.equal(resume.resume, 'term_1')
  assert.equal(retryStep({ plan: p, asked: null, action: 'resume', busy: false }).resume, null, 'no warning was up')
})

test('a click on Retry does nothing while one starts, with no agent, a closed workspace, a block or no plan', () => {
  const p = stage()
  const click = (plan: RetryPlan | null, busy = false) => retryStep({ plan, asked: null, action: 'retry', busy })
  assert.deepEqual(click(p, true), NOTHING)
  assert.deepEqual(click({ ...p, agent: null }), NOTHING)
  assert.deepEqual(click({ ...p, workspaceOpen: false }), NOTHING)
  assert.deepEqual(click({ ...p, blocked: 'another agent is still working on this to-do in web' }), NOTHING)
  assert.deepEqual(click(null), NOTHING)
})

test('a warning that no longer matches the plan is dropped, one that does is kept', () => {
  const p = stage()
  assert.equal(retryStep({ plan: p, asked: { key: 'term_0', agent: 'codex' }, action: 'retry', busy: true }).ask, null)
  assert.equal(retryStep({ plan: p, asked: { key: p.key, agent: 'claude' }, action: 'retry', busy: true }).ask, null)
  assert.deepEqual(retryStep({ plan: p, asked: { key: p.key, agent: 'codex' }, action: 'retry', busy: true }).ask, { key: p.key, agent: 'codex' })
})
