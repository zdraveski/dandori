import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, hostError, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import type { Session, Todo } from './model'
import { inboxOf, reportFooter } from './reports'
import { continuationText } from './retry'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'feat', project: 'web', projectId: 'p1', path: '/w/web', branch: 'feat', hostId: null }],
  truncated: false
}
const stoppedSession: Session = {
  workspaceId: 'wt1', workspace: 'web', branch: 'feat', agent: 'claude', terminalId: 'term_1', sessionId: 'sid1', state: 'done', at: 5, startedAt: 1, stopped: { limit: true, resetsAt: 9_999_999_999_999 }
}
const todoWith = (sessions: Session[], status: Todo['status'] = 'doing'): Todo => ({
  id: 'a1', ref: 'K-1', title: 'Fix login', status, priority: null, tags: [], description: '', notes: '', links: [], sessions,
  project: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null
})

/** Set: each `agent.launch` waits for it. Set `refuse`: the next one fails. */
let hold: Promise<void> | null = null
let refuse = false

async function mount(todo: Todo, settings: Record<string, boolean> = {}): Promise<TestWorker> {
  const storage = { todos: [todo] } as unknown as MockHostOptions['storage']
  hold = null
  refuse = false
  return (worker = await mountWorker(workerModule, {
    host: mockHost({
      storage,
      settings,
      results: {
        'workspace.list': WORKSPACES,
        'agent.launch': async () => {
          await hold
          if (refuse) {
            refuse = false
            throw hostError('action_failed', 'no such agent')
          }
          return { terminalId: 'term_2' }
        }
      }
    })
  }))
}
const one = async (): Promise<Todo> => ((await worker!.request('todos.list', { filter: 'all' })) as Todo[])[0]

test('todos.retry launches exactly the given agent in the stopped session’s workspace on Start’s prompt, and links a new session first', async () => {
  await mount(todoWith([stoppedSession]))
  await worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_1' })
  const launches = worker!.host.callsOf('agent.launch') as { workspaceId: string; agent: string; prompt: string }[]
  assert.equal(launches.length, 1)
  const earlier = continuationText(todoWith([stoppedSession]), { workspaceId: 'wt1' }, Date.now())
  assert.match(earlier, /Claude worked on it in web · feat/)
  assert.deepEqual(launches[0], { workspaceId: 'wt1', agent: 'codex', prompt: `Dandori to-do K-1: Fix login\n\n${earlier}` })
  const { sessions } = await one()
  assert.equal(sessions.length, 2, 'the old stopped session stays listed')
  assert.equal(sessions[0].agent, 'codex')
  assert.equal(sessions[0].terminalId, 'term_2')
  assert.equal(sessions[0].workspaceId, 'wt1')
  assert.equal(sessions[0].state, 'working')
  assert.equal(sessions[0].stopped, undefined)
  assert.equal(sessions[1].terminalId, 'term_1')
  assert.deepEqual(sessions[1].stopped, stoppedSession.stopped, 'the old session keeps its stop')
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'claude' }), /nothing stopped to retry/) // now the newest is working
  assert.equal(worker!.host.callsOf('agent.launch').length, 1)
})

test('todos.retry with reports on ends the prompt with the same report footer Start gives', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-retry-`)
  workerModule.reportInbox.home = dir
  await mount(todoWith([stoppedSession]), { 'reports.enabled': true })
  await worker!.request('todos.retry', { id: 'a1', agent: 'codex' })
  const id = worker!.host.data().storage['reports.instance'] as string
  const [launch] = worker!.host.callsOf('agent.launch') as { prompt: string }[]
  const earlier = continuationText(todoWith([stoppedSession]), { workspaceId: 'wt1' }, Date.now())
  assert.equal(launch.prompt, `Dandori to-do K-1: Fix login\n\n${earlier}\n\n${reportFooter('K-1', inboxOf(dir, id))}`)
})

test('todos.retry refuses when the newest session is not stopped, or the to-do has none', async () => {
  const running: Session = { ...stoppedSession, terminalId: 'term_3', at: 50, stopped: undefined, state: 'working' }
  delete running.stopped
  await mount(todoWith([running, stoppedSession]))
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'codex' }), /nothing stopped to retry/)
  assert.equal(worker!.host.callsOf('agent.launch').length, 0)
  await worker!.deactivate()
  await mount(todoWith([]))
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'codex' }), /nothing stopped to retry/)
  assert.equal(worker!.host.callsOf('agent.launch').length, 0)
})

test('todos.retry refuses a Done to-do, read again inside the guard', async () => {
  await mount(todoWith([stoppedSession], 'done'))
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_1' }), /the to-do is done; nothing to retry/)
  assert.equal(worker!.host.callsOf('agent.launch').length, 0)
  assert.equal((await one()).sessions.length, 1, 'nothing linked')
})

test('todos.retry refuses a stale panel: the session it saw is not the newest stopped one', async () => {
  await mount(todoWith([stoppedSession]))
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_9' }), /not the newest/)
  assert.equal(worker!.host.callsOf('agent.launch').length, 0)
})

test('todos.retry refuses a workspace that is not open in Orca, an unknown to-do and a missing agent', async () => {
  await mount(todoWith([{ ...stoppedSession, workspaceId: 'gone' }]))
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'codex' }), /not open in Orca any more/)
  await assert.rejects(worker!.request('todos.retry', { id: 'zz', agent: 'codex' }), /no to-do/)
  await assert.rejects(worker!.request('todos.retry', { id: 'a1' }), /agent/)
  assert.equal(worker!.host.callsOf('agent.launch').length, 0)
})

test('todos.retry refuses while an older session of the to-do is still active in the same workspace', async () => {
  for (const state of ['working', 'blocked', 'waiting'] as const) {
    const older: Session = { ...stoppedSession, terminalId: 'term_0', agent: 'codex', at: 2, state, stopped: undefined }
    delete older.stopped
    await mount(todoWith([stoppedSession, older]))
    worker!.host.respond('agents.list', { agents: [{ terminalId: 'term_0', state, title: 'Codex', agent: 'codex', stateStartedAt: 1 }] })
    await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'cursor', key: 'term_1' }), /another agent is still working on this to-do in web/)
    assert.equal(worker!.host.callsOf('agent.launch').length, 0, `${state}: nothing launched`)
    assert.equal((await one()).sessions.length, 2, `${state}: nothing linked`)
    await worker!.deactivate()
  }
})

test('todos.retry is not held up by an older session whose terminal is gone; one still listed, or just started, holds it up', async () => {
  const older = (at: number): Session => ({ workspaceId: 'wt1', workspace: 'web', branch: 'feat', agent: 'codex', terminalId: 'term_0', sessionId: null, state: 'working', at, startedAt: at })
  const retry = (): Promise<unknown> => worker!.request('todos.retry', { id: 'a1', agent: 'cursor', key: 'term_1' })
  const lists = (...ids: string[]) => ({ agents: ids.map((terminalId) => ({ terminalId, state: 'working', title: 'Codex', agent: 'codex', stateStartedAt: 1 })) })
  await mount(todoWith([stoppedSession, older(2)]))
  worker!.host.respond('agents.list', lists('term_0'))
  await assert.rejects(retry(), /another agent is still working/)
  worker!.host.respond('agents.list', lists('term_5'))
  await retry()
  assert.equal(worker!.host.callsOf('agent.launch').length, 1)
  await worker!.deactivate()
  const now = Date.now()
  await mount(todoWith([{ ...stoppedSession, at: now }, older(now - 1000)]))
  worker!.host.respond('agents.list', lists())
  await assert.rejects(retry(), /another agent is still working/)
})

test('todos.retry is not held up by a session started long ago whose terminal closed just after it last changed', async () => {
  const now = Date.now()
  const older: Session = { ...stoppedSession, agent: 'codex', terminalId: 'term_0', sessionId: null, state: 'working', at: now - 120_000, startedAt: now - 3_600_000 }
  delete older.stopped
  await mount(todoWith([{ ...stoppedSession, at: now }, older]))
  worker!.host.respond('agents.list', { agents: [] })
  await worker!.request('todos.retry', { id: 'a1', agent: 'cursor', key: 'term_1' })
  assert.equal(worker!.host.callsOf('agent.launch').length, 1)
})

test('todos.retry is not held up by older sessions that are done, stopped, or in another workspace', async () => {
  const finished: Session = { ...stoppedSession, terminalId: 'term_0', at: 2, state: 'done' }
  delete finished.stopped
  const elsewhere: Session = { ...finished, terminalId: 'term_7', workspaceId: 'wt2', workspace: 'api', state: 'working', at: 3 }
  const earlier: Session = { ...stoppedSession, terminalId: 'term_8', at: 1 }
  await mount(todoWith([stoppedSession, elsewhere, finished, earlier]))
  await worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_1' })
  assert.equal(worker!.host.callsOf('agent.launch').length, 1)
})

test('two retries that arrive together start one agent: the second is refused while the first is starting', async () => {
  await mount(todoWith([stoppedSession]))
  let release!: () => void
  hold = new Promise<void>((resolve) => (release = resolve))
  const both = Promise.allSettled([
    worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_1' }),
    worker!.request('todos.retry', { id: 'K-1', agent: 'codex', key: 'term_1' })
  ])
  await new Promise((resolve) => setTimeout(resolve, 60))
  release()
  const [x, y] = await both
  const done = [x, y].filter((r) => r.status === 'fulfilled')
  const refused = [x, y].filter((r): r is PromiseRejectedResult => r.status === 'rejected')
  assert.equal(done.length, 1, 'one went through')
  assert.equal(refused.length, 1, 'one was refused')
  assert.match(String(refused[0].reason?.message ?? refused[0].reason), /a retry for this to-do is already starting/)
  assert.equal(worker!.host.callsOf('agent.launch').length, 1, 'one agent started')
  assert.equal((await one()).sessions.length, 2)
})

test('the in-flight guard is shared with Start, and let go after a success, a refusal and a failed launch', async () => {
  await mount(todoWith([stoppedSession]))
  let release!: () => void
  hold = new Promise<void>((resolve) => (release = resolve))
  const retrying = worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_1' })
  await new Promise((resolve) => setTimeout(resolve, 60))
  await assert.rejects(worker!.request('todos.start', { id: 'a1', workspaceId: 'wt1', agent: 'claude' }), /a retry for this to-do is already starting/)
  release()
  await retrying
  assert.equal(worker!.host.callsOf('agent.launch').length, 1)
  hold = null
  // Let go after a success: Start works again.
  await worker!.request('todos.start', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  assert.equal(worker!.host.callsOf('agent.launch').length, 2)
  await worker!.deactivate()

  await mount(todoWith([stoppedSession]))
  // After a refusal (a stale panel), and after a launch that fails: the next try is not blocked.
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_9' }), /not the newest/)
  refuse = true
  await assert.rejects(worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_1' }), /no such agent/)
  await worker!.request('todos.retry', { id: 'a1', agent: 'codex', key: 'term_1' })
  assert.equal((await one()).sessions[0].agent, 'codex')
})

test('two Starts that arrive together start one agent', async () => {
  await mount(todoWith([]))
  let release!: () => void
  hold = new Promise<void>((resolve) => (release = resolve))
  const both = Promise.allSettled([
    worker!.request('todos.start', { id: 'a1', workspaceId: 'wt1', agent: 'claude' }),
    worker!.request('todos.start', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  ])
  await new Promise((resolve) => setTimeout(resolve, 60))
  release()
  const results = await both
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const refused = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
  assert.match(String(refused?.reason?.message ?? refused?.reason), /an agent for this to-do is already starting/)
  assert.equal(worker!.host.callsOf('agent.launch').length, 1)
})

test('todos.retry leaves the status as Start sets it: a to-do in progress stays, a ready one starts', async () => {
  await mount(todoWith([stoppedSession], 'ready'))
  await worker!.request('todos.retry', { id: 'a1', agent: 'codex' })
  assert.equal((await one()).status, 'doing')
})
