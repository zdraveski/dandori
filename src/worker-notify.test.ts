import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { localDay } from './due'
import type { Session, Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(() => worker?.deactivate())

const session = (over: Partial<Session>): Session => ({
  workspaceId: 'wt1',
  workspace: 'web',
  branch: 'feat',
  agent: 'claude',
  terminalId: 'term_1',
  sessionId: null,
  state: 'working',
  at: Date.now(),
  startedAt: Date.now(),
  ...over
})

const stored = (over: Partial<Todo>): Todo => ({
  id: 'a1',
  ref: 'K-1',
  title: 'Fix login',
  status: 'doing',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  parentId: null,
  ...over
})

const shown = (): unknown[] => worker!.host.callsOf('notifications.show')

/** Lets the worker's background work round-trip until `done` holds, or 20 turns pass. */
async function settle(done: () => boolean = () => false): Promise<void> {
  for (let turn = 0; turn < 20 && !done(); turn++) await worker!.request('todos.list')
}

const NOTHING_YET = { need: [], done: [] }

test('an agent that needs you shows one notification, and a restart does not repeat it', async () => {
  const todos = [stored({ sessions: [session({ state: 'waiting' })] })]
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos, notified: NOTHING_YET } }) })
  await settle(() => shown().length > 0)
  assert.deepEqual(shown(), [{ title: 'Dandori', body: 'K-1 needs you: Fix login' }])
  await settle(() => 'notified' in worker!.host.data().storage)
  const storage = worker.host.data().storage
  assert.deepEqual(storage.notified, { need: ['a1 term_1'], done: [] })

  await worker.deactivate()
  worker = await mountWorker(workerModule, { host: mockHost({ storage: storage as Record<string, never> }) })
  await settle()
  assert.deepEqual(shown(), [], 'the record stops a repeat after a restart')
})

test('an agent event to "waiting" notifies; a tick by an agent notifies with its name', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored({ sessions: [session({})] })] } }) })
  await settle()
  assert.deepEqual(shown(), [], 'working: nothing')
  await worker.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'pane-1',
    terminalId: 'term_1',
    state: 'waiting',
    receivedAt: 1,
    mainAgent: { state: 'waiting', stateStartedAt: 1 }
  })
  await settle(() => shown().length > 0)
  assert.deepEqual(shown(), [{ title: 'Dandori', body: 'K-1 needs you: Fix login' }])

  await worker.request('todos.update', { id: 'a1', status: 'done', by: 'Codex' })
  await settle(() => shown().length > 1)
  assert.deepEqual(shown().at(-1), { title: 'Dandori', body: 'K-1 done by Codex: Fix login' })
  assert.deepEqual(worker.refusals, [])
})

test('a tick in the panel (no name) does not notify', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored({})] } }) })
  await worker.request('todos.update', { id: 'a1', status: 'done' })
  await settle()
  assert.deepEqual(shown(), [])
})

test('with the Notifications setting off nothing shows, but the event is recorded', async () => {
  const todos = [stored({ sessions: [session({ state: 'blocked' })] })]
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos }, settings: { 'notifications.enabled': false } }) })
  await settle(() => 'notified' in worker!.host.data().storage)
  assert.deepEqual(shown(), [])
  assert.deepEqual(worker.host.data().storage.notified, { need: ['a1 term_1'], done: [] })
})

test('a refused notification logs only its error code', async () => {
  const todos = [stored({ title: 'Secret plan', sessions: [session({ state: 'waiting' })] })]
  worker = await mountWorker(workerModule, {
    host: mockHost({ storage: { todos, notified: NOTHING_YET }, capabilities: ['storage:own', 'workspace:read', 'agent:read', 'settings:own'] })
  })
  await settle(() => worker!.logs.some((l) => l.includes('notification')))
  const line = worker.logs.find((l) => l.includes('notification'))
  assert.equal(line, 'Could not show a notification (capability_denied)')
  assert.deepEqual(worker.host.data().storage.notified, { need: ['a1 term_1'], done: [] }, 'without the permission the record is still written')
})

test('the first run seeds the record and shows nothing', async () => {
  const todos = [stored({ sessions: [session({ state: 'waiting' })] })]
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos } }) })
  await settle(() => 'notified' in worker!.host.data().storage)
  assert.deepEqual(worker.host.data().storage.notified, { need: ['a1 term_1'], done: [] })
  assert.deepEqual(shown(), [])
})

test('two storage changes in a row notify once', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored({})], notified: NOTHING_YET } }) })
  await settle()
  await Promise.all([
    worker.request('todos.update', { id: 'a1', status: 'done', by: 'Codex' }),
    worker.request('todos.update', { id: 'a1', notes: 'shipped' })
  ])
  await settle(() => shown().length > 0)
  await settle()
  assert.deepEqual(shown(), [{ title: 'Dandori', body: 'K-1 done by Codex: Fix login' }])
})

const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'feat', project: 'web', projectId: 'p1', path: '/w/web', branch: 'feat', hostId: null }],
  truncated: false
}

test('an agent that waits in a terminal Orca no longer lists is not counted and does not notify', async () => {
  const todos = [stored({ sessions: [session({ state: 'waiting' })] })]
  worker = await mountWorker(workerModule, {
    host: mockHost({ storage: { todos, notified: NOTHING_YET }, results: { 'workspace.list': WORKSPACES, 'agents.list': { agents: [] } } })
  })
  await settle(() => worker!.host.callsOf('statusBar.update').length > 0 && 'notified' in worker!.host.data().storage)
  await settle()
  assert.deepEqual(shown(), [])
  const [item] = worker.host.callsOf('statusBar.update').slice(-1) as { text: string; tone: string }[]
  assert.ok(!item.text.includes('need'), item.text)
  assert.equal(item.tone, 'neutral')
})

test('an agent still listed in its terminal counts and notifies; a workspace whose list fails drops nothing', async () => {
  const todos = [stored({ sessions: [session({ state: 'waiting' })] })]
  const listed = { agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'waiting', stateStartedAt: 1, sessionId: null }] }
  worker = await mountWorker(workerModule, {
    host: mockHost({ storage: { todos, notified: NOTHING_YET }, results: { 'workspace.list': WORKSPACES, 'agents.list': listed } })
  })
  await settle(() => shown().length > 0)
  assert.deepEqual(shown(), [{ title: 'Dandori', body: 'K-1 needs you: Fix login' }])
  await worker.deactivate()
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: { todos, notified: NOTHING_YET },
      results: {
        'workspace.list': WORKSPACES,
        'agents.list': () => {
          throw hostError('action_failed', 'down')
        }
      }
    })
  })
  await settle(() => shown().length > 0)
  assert.deepEqual(shown(), [{ title: 'Dandori', body: 'K-1 needs you: Fix login' }])
})

test('a failed status bar update is sent again on the next refresh', async () => {
  let fail = true
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: { todos: [stored({})], notified: NOTHING_YET },
      results: {
        'statusBar.update': () => {
          if (fail) throw hostError('action_failed', 'busy')
          return undefined
        }
      }
    })
  })
  await settle(() => worker!.logs.some((l) => l.includes('status bar')))
  const tries = worker.host.callsOf('statusBar.update').length
  fail = false
  await worker.request('todos.update', { id: 'a1', notes: 'x' })
  await settle(() => worker!.host.callsOf('statusBar.update').length > tries)
  assert.ok(worker.host.callsOf('statusBar.update').length > tries, 'the same item is sent again, not skipped as unchanged')
})

// The mock host holds every later call behind a call that never answers, so the timeout is tested on its own.
test('a hung host call gives up with code timeout, so the status bar and notification chains go on', async () => {
  const hung = workerModule.within(new Promise(() => undefined), 30, 'a notification')
  await assert.rejects(hung, (e: unknown) => e instanceof Error && (e as { code?: string }).code === 'timeout' && /a notification timed out/.test(e.message))
  assert.equal(await workerModule.within(Promise.resolve(7), 30, 'x'), 7, 'an answer in time passes through')
})

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const lastBar = (): string => ((worker!.host.callsOf('statusBar.update').slice(-1)[0] ?? { text: '' }) as { text: string }).text

test('a dead waiting agent notifies once, even when the agent list fails after it was dropped', async () => {
  const todos = [stored({ sessions: [session({ state: 'waiting' })] })]
  const listed = { agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'waiting', stateStartedAt: 1, sessionId: null }] }
  let list: 'live' | 'gone' | 'failed' = 'live'
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: { todos, notified: NOTHING_YET },
      results: {
        'workspace.list': () => {
          if (list === 'failed') throw hostError('action_failed', 'down')
          return WORKSPACES
        },
        'agents.list': () => (list === 'live' ? listed : { agents: [] })
      }
    })
  })
  // Check 1: listed, waiting: one notice.
  await settle(() => shown().length > 0)
  assert.equal(shown().length, 1)
  // Check 2: listed fine, its terminal gone: no notice, and the record keeps it.
  await pause(1100)
  list = 'gone'
  await worker.request('todos.update', { id: 'a1', notes: 'x' })
  await settle(() => !lastBar().includes('need'))
  await settle()
  assert.ok(!lastBar().includes('need'), lastBar())
  assert.deepEqual(worker.host.data().storage.notified, { need: ['a1 term_1'], done: [] }, 'a dropped agent stays recorded')
  // Check 3: the list fails, so nothing is dropped: it counts again, but does not notify again.
  await pause(1100)
  list = 'failed'
  await worker.request('todos.update', { id: 'a1', notes: 'y' })
  await settle(() => lastBar().includes('need'))
  await settle()
  assert.ok(lastBar().includes('need'), lastBar())
  assert.equal(shown().length, 1, 'no second notice for the same wait')
})

test('a status bar update that lands after a newer one is followed by the newest item again', async () => {
  const answers: { n: number; resolve: () => void }[] = []
  let stale = 0
  const send = workerModule.lastSentWins(
    (n: number) => new Promise<void>((resolve) => answers.push({ n, resolve })),
    () => stale++
  )
  void send(1)
  void send(2)
  answers[1].resolve()
  await pause(0)
  assert.equal(stale, 0, 'the newest landed first: nothing to resend yet')
  answers[0].resolve()
  await pause(0)
  assert.equal(stale, 1, 'the older one landed last and overwrote it: resend')
  void send(3)
  void send(4)
  answers[2].resolve()
  answers[3].resolve()
  await pause(0)
  assert.equal(stale, 1, 'in order: no resend')
})

test('todos.update and todos.move out of review answer its Needs you line; a repeated working event does not, an agent resuming does', async () => {
  const todos = [
    stored({ id: 'a1', ref: 'K-1', status: 'review', notes: 'Needs you: pick a db' }),
    stored({ id: 'b2', ref: 'K-2', status: 'review', notes: 'Needs you: pick a db' }),
    stored({ id: 'c3', ref: 'K-3', status: 'review', notes: 'Needs you: pick a db', sessions: [session({ terminalId: 'term_3', state: 'working' })] }),
    stored({ id: 'd4', ref: 'K-4', status: 'review', notes: 'Needs you: pick a db', sessions: [session({ terminalId: 'term_4', state: 'waiting' })] })
  ]
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos, notified: NOTHING_YET } }) })
  const updated = (await worker.request('todos.update', { id: 'a1', status: 'doing' })) as Todo
  assert.equal(updated.notes, 'Answered: pick a db')
  const moved = (await worker.request('todos.move', { id: 'b2', status: 'ready', beforeId: null })) as Todo
  assert.equal(moved.notes, 'Answered: pick a db')
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'pane-3', terminalId: 'term_3', state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  await settle()
  const c3 = (worker.host.data().storage.todos as Todo[]).find((t) => t.id === 'c3')!
  assert.equal(c3.status, 'review')
  assert.equal(c3.notes, 'Needs you: pick a db')
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'pane-4', terminalId: 'term_4', state: 'working', receivedAt: 2, mainAgent: { state: 'working', stateStartedAt: 2 } })
  await settle(() => (worker!.host.data().storage.todos as Todo[]).find((t) => t.id === 'd4')!.status === 'doing')
  const d4 = (worker.host.data().storage.todos as Todo[]).find((t) => t.id === 'd4')!
  assert.equal(d4.status, 'doing')
  assert.equal(d4.notes, 'Answered: pick a db')
})

test('a to-do due today notifies when its time comes, with no change to the list', async () => {
  const hour = workerModule.dueTiming.hour
  const ms = workerModule.dueTiming.ms
  Object.assign(workerModule.dueTiming, { hour: 24, ms: 20 })
  try {
    worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored({ due: localDay(Date.now()) })], notifiedDue: [] } }) })
    await settle()
    assert.deepEqual(shown(), [], 'not yet the hour')
    workerModule.dueTiming.hour = 0
    for (let turn = 0; turn < 100 && !shown().length; turn++) await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual(shown(), [{ title: 'Dandori', body: 'K-1 is due today: Fix login' }])
  } finally {
    Object.assign(workerModule.dueTiming, { hour, ms })
  }
})

test('the due clock keeps re-arming past the first tick before the due hour arrives', async () => {
  const hour = workerModule.dueTiming.hour
  const ms = workerModule.dueTiming.ms
  Object.assign(workerModule.dueTiming, { hour: 24, ms: 20 })
  try {
    worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored({ due: localDay(Date.now()) })], notifiedDue: [] } }) })
    await new Promise((r) => setTimeout(r, 90))
    assert.deepEqual(shown(), [], 'multiple ticks fired before the hour')
    workerModule.dueTiming.hour = 0
    for (let turn = 0; turn < 100 && !shown().length; turn++) await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual(shown(), [{ title: 'Dandori', body: 'K-1 is due today: Fix login' }])
  } finally {
    Object.assign(workerModule.dueTiming, { hour, ms })
  }
})

test('a snooze that ends notifies once, with no change to the list', async () => {
  const ms = workerModule.dueTiming.ms
  workerModule.dueTiming.ms = 20
  try {
    const until = new Date(Date.now() + 600).toISOString()
    worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored({ wait: { until } })], notifiedDue: [] } }) })
    for (let turn = 0; turn < 100; turn++) {
      const seen = worker.host.data().storage.notifiedSnooze
      if (Array.isArray(seen) && seen.length === 1) break
      await new Promise((r) => setTimeout(r, 10))
    }
    const snoozed = worker.host.data().storage.notifiedSnooze
    assert.equal(Array.isArray(snoozed) ? snoozed.length : 0, 1, 'snooze recorded while still asleep')
    assert.deepEqual(shown(), [], 'still asleep, and the first run only records')
    for (let turn = 0; turn < 150 && !shown().length; turn++) await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual(shown(), [{ title: 'Dandori', body: 'Back from snooze: K-1 Fix login' }])
    await new Promise((r) => setTimeout(r, 100))
    assert.equal(shown().length, 1, 'not twice')
  } finally {
    workerModule.dueTiming.ms = ms
  }
})

test('notify.test reports delivered, blocked, legacy, error and unsupported results', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'notifications.show': { delivered: true } } }) })
  assert.deepEqual(await worker.request('notify.test'), { supported: true, delivered: true })
  await worker.deactivate()

  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'notifications.show': { delivered: false } } }) })
  assert.deepEqual(await worker.request('notify.test'), { supported: true, delivered: false })
  await worker.deactivate()

  // Legacy Orca resolving to undefined reports supported: true, delivered: false.
  const legacyModule = {
    ...workerModule,
    default: (orca: OrcaWorkerApi) => {
      const origCall = orca.host.call.bind(orca.host)
      const wrapped: OrcaWorkerApi = {
        ...orca,
        host: {
          ...orca.host,
          call: ((method: string, params?: unknown, options?: unknown) =>
            method === 'notifications.show' ? Promise.resolve(undefined) : origCall(method as never, params as never, options as never)) as OrcaWorkerApi['host']['call']
        }
      }
      workerModule.default(wrapped)
    }
  }
  worker = await mountWorker(legacyModule, { host: mockHost() })
  assert.deepEqual(await worker.request('notify.test'), { supported: true, delivered: false })
  await worker.deactivate()

  worker = await mountWorker(workerModule, { host: mockHost({ capabilities: ['storage:own', 'settings:own'] }) })
  assert.deepEqual(await worker.request('notify.test'), { supported: false, delivered: false })
  await worker.deactivate()

  // Orca permission / availability error codes map to supported: false, delivered: false.
  for (const code of ['capability_denied', 'consent_required', 'not_permitted', 'unknown_method', 'unavailable'] as const) {
    worker = await mountWorker(workerModule, {
      host: mockHost({
        results: {
          'notifications.show': () => {
            throw hostError(code, code)
          }
        }
      })
    })
    assert.deepEqual(await worker.request('notify.test'), { supported: false, delivered: false }, `code ${code}`)
    await worker.deactivate()
  }

  // Unexpected host errors propagate as rejections.
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'notifications.show': () => {
          throw hostError('action_failed', 'failed to display')
        }
      }
    })
  })
  await assert.rejects(worker.request('notify.test'), (e: unknown) => (e as { code?: string })?.code === 'action_failed')
  await worker.deactivate()

  // Hanging notifications.show times out with code === 'timeout'.
  const prevMs = workerModule.hostTiming.ms
  let release: (() => void) | undefined
  workerModule.hostTiming.ms = 40
  try {
    worker = await mountWorker(workerModule, {
      host: mockHost({
        results: {
          'notifications.show': () => new Promise((resolve) => {
            release = () => resolve({ delivered: false })
          })
        }
      })
    })
    await assert.rejects(worker.request('notify.test'), (e: unknown) => (e as { code?: string })?.code === 'timeout')
  } finally {
    release?.()
    workerModule.hostTiming.ms = prevMs
  }
})
