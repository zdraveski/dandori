import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(() => worker?.deactivate())

const row = { terminalId: 'term_9', title: null, agent: 'codex', state: 'blocked', stateStartedAt: 1, sessionId: 's9' }
const workspaces = { workspaces: [{ id: 'wt1', name: 'web', kind: 'worktree', path: '/w/web', branch: 'feat', project: 'web', isActive: true, hostId: null }], truncated: false }
const working = { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_9', state: 'working', receivedAt: 1 } as const

test('a repeated status that changed nothing reads the list again only after it was written', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': workspaces, 'agents.list': { agents: [row] } } }) })
  const todo = (await worker.request('todos.add', { text: 'A' })) as Todo
  await new Promise((done) => setTimeout(done, 100)) // the worker's own start-up reads land first
  const reads = (): number => worker!.host.callsOf('storage.get').filter((p) => (p as { key: string }).key === 'todos').length

  await worker.emit('agent.status.changed', working)
  const after = reads()
  await worker.emit('agent.status.changed', working)
  await worker.emit('agent.status.changed', working)
  assert.equal(reads(), after, 'the same status on the same list is not worked out again')

  await worker.request('todos.claim', { id: todo.id, workspace: 'wt1', terminal: 'term_9' })
  await worker.emit('agent.status.changed', working)
  const [claimed] = (await worker.request('todos.list')) as Todo[]
  assert.equal(claimed.sessions[0].state, 'working', 'the same status applies to a list written since')
})
