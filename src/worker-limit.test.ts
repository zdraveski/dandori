import { afterEach, assert, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
})

const todo: Todo = {
  id: 'a1', ref: 'K-1', title: 'Fix login', status: 'doing', priority: null, tags: [], description: '', notes: '', links: [],
  sessions: [{ workspaceId: 'wt1', workspace: 'web', branch: null, agent: 'claude', terminalId: 'term_1', sessionId: null, state: 'working', at: 1, startedAt: 1 }],
  project: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null
}

async function mount(lines: string[]): Promise<TestWorker> {
  const storage = { todos: [todo] } as unknown as MockHostOptions['storage']
  return (worker = await mountWorker(workerModule, { host: mockHost({ storage, results: { 'terminal.read': { lines, truncated: false }, 'workspace.list': { workspaces: [], truncated: false } } }) }))
}

const turn = (state: 'working' | 'done', outcome?: 'failure' | 'success') => ({
  workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_1', state, receivedAt: 1,
  mainAgent: { state, stateStartedAt: 1, ...(outcome ? { outcome } : {}) }
})

async function session(want: (s: Todo['sessions'][number]) => boolean): Promise<Todo['sessions'][number]> {
  for (let i = 0; i < 200; i++) {
    const [{ sessions }] = (await worker!.request('todos.list', { filter: 'all' })) as Todo[]
    if (want(sessions[0])) return sessions[0]
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('timed out')
}

test('a failed turn at a usage limit is kept on the session until the agent works again', async () => {
  // A reset always ahead of the clock: a fixed hour reads as just passed for ten minutes a day.
  const hour = new Date(Date.now() + 2 * 3_600_000).getHours()
  await mount([`You've hit your session limit · resets ${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`])
  await worker!.emit('agent.status.changed', turn('done', 'failure'))
  const stopped = (await session((s) => !!s.stopped)).stopped!
  assert.equal(stopped.limit, true)
  assert.ok(stopped.resetsAt! > Date.now())
  await worker!.emit('agent.status.changed', turn('working'))
  assert.equal((await session((s) => s.state === 'working')).stopped, undefined)
})

test('a finished turn reads no terminal', async () => {
  await mount([])
  await worker!.emit('agent.status.changed', turn('done', 'success'))
  await session((s) => s.state === 'done')
  assert.equal(worker!.host.callsOf('terminal.read').length, 0)
})
