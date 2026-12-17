import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import { QUEUE_KEY } from './queue-state'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.hostTiming.ms = 10_000
})

const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: '/w/web', branch: 'main', hostId: null }],
  truncated: false
}
/** What `agents.list` answers: the terminals Orca has now. */
const listed = (...terminalIds: string[]) => ({
  agents: terminalIds.map((terminalId) => ({ terminalId, state: 'waiting', title: 'Claude', agent: 'claude', stateStartedAt: 1, sessionId: null }))
})

const todo = (id: string, over: Partial<Todo> = {}): Todo => ({
  id,
  ref: '',
  title: `Task ${id}`,
  status: 'doing',
  priority: null,
  tags: [],
  project: null,
  links: [],
  description: '',
  notes: '',
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  sessions: [],
  ...over
}) as Todo

const session = (terminalId: string | null, state: string, at = 1) => ({
  terminalId,
  sessionId: null,
  workspaceId: `wt-${terminalId ?? 'none'}`,
  workspace: 'web',
  branch: null,
  agent: 'claude',
  state,
  at
})

async function mount(todos: Todo[], results: Record<string, unknown> = {}, module: typeof workerModule = workerModule): Promise<TestWorker> {
  worker = await mountWorker(module, {
    host: mockHost({
      storage: { todos } as never,
      results: {
        'notifications.show': { delivered: true },
        'terminal.focus': { focused: true },
        'workspace.open': { opened: true },
        'commands.run': { ran: true },
        'workspace.list': WORKSPACES,
        'agents.list': listed('t1', 't2', 't3', 't4'),
        ...results
      } as never
    })
  })
  return worker
}

const said = (w: TestWorker): string[] => w.host.callsOf('notifications.show').map((c) => (c as { body: string }).body)

test('go to the agent that needs you focuses the newest waiting one, with no panel open', async () => {
  const w = await mount([
    todo('a', { sessions: [session('t1', 'waiting', 5)] as never }),
    todo('b', { sessions: [session('t2', 'blocked', 9)] as never }),
    todo('c', { sessions: [session('t3', 'working', 20)] as never }),
    todo('d', { status: 'done', sessions: [session('t4', 'waiting', 30)] as never })
  ])
  await w.command('dandori.needsYou')
  assert.deepEqual(w.host.callsOf('terminal.focus'), [{ terminalId: 't2' }])
  assert.equal(w.host.callsOf('workspace.open').length, 0)
  assert.deepEqual(said(w), [])
})

test('go to the agent that needs you passes over one whose terminal Orca no longer lists', async () => {
  const w = await mount(
    [todo('a', { sessions: [session('t1', 'waiting', 5)] as never }), todo('b', { sessions: [session('t2', 'waiting', 9)] as never })],
    { 'agents.list': listed('t1') }
  )
  await w.command('dandori.needsYou')
  assert.deepEqual(w.host.callsOf('terminal.focus'), [{ terminalId: 't1' }])
  assert.equal(w.host.callsOf('workspace.open').length, 0)
})

test('with only agents that died waiting, nothing needs you and no workspace opens', async () => {
  const w = await mount([todo('a', { sessions: [session('t1', 'waiting')] as never })], { 'agents.list': listed() })
  await w.command('dandori.needsYou')
  assert.deepEqual(said(w), ['No to-do needs you'])
  assert.equal(w.host.callsOf('terminal.focus').length, 0)
  assert.equal(w.host.callsOf('workspace.open').length, 0)
})

// Closed just after the list was read, or one Orca lists and cannot focus.
test('go to the agent that needs you shows the workspace when its terminal cannot be focused', async () => {
  const w = await mount([todo('a', { sessions: [session('t1', 'waiting')] as never })], { 'terminal.focus': { focused: false } })
  await w.command('dandori.needsYou')
  assert.deepEqual(w.host.callsOf('workspace.open'), [{ workspaceId: 'wt-t1' }])
})

test('with no live agent it names the to-do in review that needs you, or says nothing does', async () => {
  const w = await mount([todo('a', { ref: 'AR-3', status: 'review', notes: 'Needs you: pick a colour' })])
  await w.command('dandori.needsYou')
  assert.deepEqual(said(w), ['AR-3 needs you: pick a colour'])
  await w.deactivate()
  const empty = await mount([todo('a')])
  await empty.command('dandori.needsYou')
  assert.deepEqual(said(empty), ['No to-do needs you'])
})

test('a workspace that cannot be opened is said, not swallowed', async () => {
  const w = await mount([todo('a', { sessions: [session(null, 'waiting')] as never })], {
    'workspace.open': () => {
      throw hostError('action_failed', 'gone')
    }
  })
  await w.command('dandori.needsYou')
  assert.equal(said(w).length, 1)
  assert.match(said(w)[0], /gone/)
})

test('a long needs-you line is clipped, so Orca takes the notification', async () => {
  const w = await mount([todo('a', { ref: 'AR-3', status: 'review', notes: `Needs you: ${'x'.repeat(2000)}` })])
  await w.command('dandori.needsYou')
  assert.equal(said(w)[0].length, 200)
  assert.ok(said(w)[0].startsWith('AR-3 needs you: xxx') && said(w)[0].endsWith('…'), said(w)[0])
  assert.deepEqual(w.refusals, [])
})

test('a reply Orca does not answer in time is logged, and the log names no to-do', async () => {
  workerModule.hostTiming.ms = 20
  const late = (): Promise<unknown> => new Promise((resolve) => setTimeout(() => resolve({ delivered: true }), 200))
  const w = await mount([todo('a', { ref: 'AR-3', status: 'review', notes: 'Needs you: pick a colour' })], { 'notifications.show': late })
  await w.command('dandori.needsYou')
  assert.deepEqual(w.logs.filter((l) => l.includes('notification')), ['Could not show a notification (timeout)'])
  assert.ok(!w.logs.some((l) => l.includes('colour')), w.logs.join('\n'))
})

test('a reply is not sent to an Orca without notifications', async () => {
  const older: typeof workerModule = {
    ...workerModule,
    default: (orca) =>
      workerModule.default({ ...orca, host: { call: orca.host.call, has: (method) => method !== 'notifications.show' && orca.host.has(method) } })
  }
  const w = await mount([todo('a')], {}, older)
  await w.command('dandori.needsYou')
  assert.deepEqual(said(w), [])
})

test('a start that starts nothing writes nothing', async () => {
  const w = await mount([])
  const writes = (): number => (w.host.callsOf('storage.set') as { key: string }[]).filter(({ key }) => key === QUEUE_KEY).length
  // The queue writes once at the worker's start: wait that out.
  for (let i = 0; i < 100 && !writes(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
  const before = writes()
  assert.ok(before > 0)
  await w.command('dandori.startQueue')
  assert.equal(writes(), before)
})

test('start the queue says so when nothing waits in it, and starts nothing', async () => {
  const w = await mount([])
  await w.command('dandori.startQueue')
  assert.deepEqual(said(w), ['Nothing waits in the queue: add to-dos to it in the Dandori sidebar'])
  assert.equal(w.host.callsOf('workspace.create').length, 0)
})

test('toggle Checks shows the session’s workspace, then runs Orca’s toggle', async () => {
  const w = await mount([todo('a', { sessions: [session('t1', 'done')] as never })])
  await w.request('sessions.checks', { id: 'a', key: 't1' })
  const calls = w.host.calls.map((c) => c.method).filter((m) => m === 'workspace.open' || m === 'commands.run')
  assert.deepEqual(calls, ['workspace.open', 'commands.run'])
  assert.deepEqual(w.host.callsOf('commands.run')[0], { action: 'sidebar.checks.toggle' })
  assert.deepEqual(w.refusals, [])
})

test('toggle Checks leaves the panel alone when the workspace cannot be shown', async () => {
  const w = await mount([todo('a', { sessions: [session('t1', 'done')] as never })], {
    'workspace.open': () => {
      throw hostError('action_failed', 'gone')
    }
  })
  await assert.rejects(w.request('sessions.checks', { id: 'a', key: 't1' }), /gone/)
  assert.equal(w.host.callsOf('commands.run').length, 0)
  await assert.rejects(w.request('sessions.checks', { id: 'a', key: 'nope' }))
})
