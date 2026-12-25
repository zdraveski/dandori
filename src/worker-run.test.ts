import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import { inboxOf, reportFooter } from './reports'
import { createRunner, RUNS_KEY, type RunDeps, type Runs } from './run'
import * as workerModule from './worker'

// Every test points the home folder at a temp folder: never the real ~/.dandori.
let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  workerModule.reportInbox.ms = 5000
  workerModule.runTiming.ms = 5000
  workerModule.runTiming.graceMs = 300_000
  workerModule.runTiming.quietMs = 30_000
  workerModule.folderPoll.ms = 2000
  workerModule.bootTiming.ms = 10_000
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const ID = 'install0000000a1'
const row = (id: string, hostId: string | null = null) => ({ id, kind: 'worktree', name: id, project: id, projectId: 'p1', path: `/w/${id}`, branch: id, hostId })
const WORKSPACES = { workspaces: [row('wt1'), row('wt2'), row('far', 'ssh-box')], truncated: false }

const stored = (over: Partial<Todo>): Todo => ({
  id: 'p',
  ref: 'K-1',
  title: 'Parent',
  status: 'ready',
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
const step = (n: number, over: Partial<Todo> = {}): Todo =>
  stored({ id: `s${n}`, ref: `K-${n + 1}`, title: `Step ${n}`, status: 'backlog', parentId: 'p', createdAt: n + 1, order: n, ...over })
/** A second parent with one step, K-11, for two runs at once. */
const OTHER = [stored({ id: 'q', ref: 'K-10', title: 'Other' }), step(1, { id: 't1', ref: 'K-11', parentId: 'q' })]
const THREE = [stored({}), step(1), step(2), step(3)]

/** What the mock Orca does, changed by a test as it goes. */
type World = {
  /** `agents.list`, for every workspace. */
  agents: { terminalId: string; state: string }[]
  /** Set: a launched agent is not listed, as when Orca has not seen it yet. */
  unlisted: boolean
  /** Set: the next `agent.launch` calls fail. */
  refuse: boolean
  /** Set: each `agent.launch` waits for it. */
  hold: Promise<void> | null
  reports: boolean
  /** Set: Orca refuses to close a terminal. */
  locked?: boolean
}
let world: World

async function mount(todos: Todo[] = THREE, extra: Record<string, unknown> = {}, settings: Record<string, boolean> = {}): Promise<void> {
  if (!dir) {
    dir = await mkdtemp(`${tmpdir()}/dandori-run-`)
    await mkdir(`${dir}/.dandori/${ID}`, { recursive: true })
  }
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = 20
  workerModule.runTiming.ms = 20
  workerModule.runTiming.quietMs = 40
  world = { agents: [], unlisted: false, refuse: false, hold: null, reports: true }
  let launched = 0
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: { todos, 'reports.instance': ID, ...extra } as never,
      settings: { 'reports.enabled': true, ...settings },
      results: {
        'terminal.close': () => {
          if (world.locked) throw hostError('action_failed', 'terminal.close closes only terminals this plugin opened')
          return { closed: true }
        },
        'workspace.list': WORKSPACES,
        'agents.list': () => ({ agents: world.agents.map((a) => ({ ...a, title: 'Claude', agent: 'claude', stateStartedAt: 1 })) }),
        'agent.launch': async () => {
          await world.hold
          if (world.refuse) throw hostError('action_failed', 'no such agent')
          const terminalId = `term_${++launched}`
          // Orca lists a launched agent, here as one whose turn is over.
          if (!world.unlisted) world.agents = [...world.agents, { terminalId, state: 'done' }]
          return { terminalId }
        }
      }
    })
  })
}

const launches = (): { prompt: string; workspaceId: string; agent: string }[] =>
  worker!.host.callsOf('agent.launch') as { prompt: string; workspaceId: string; agent: string }[]
const notices = (): { title: string; body: string }[] => worker!.host.callsOf('notifications.show') as { title: string; body: string }[]
const view = (id = 'p') => (worker!.host.data().storage[RUNS_KEY] as Runs | undefined)?.[id]
const todos = async (): Promise<Todo[]> => (await worker!.request('todos.list', { filter: 'all' })) as Todo[]
const todo = async (id: string): Promise<Todo | undefined> => (await todos()).find((t) => t.id === id)

const pause = (ms = 200): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
async function until(done: () => Promise<boolean> | boolean, what: string, ms = 4000): Promise<void> {
  const deadline = Date.now() + ms
  while (!(await done())) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}; run: ${JSON.stringify(view())}`)
    await pause(10)
  }
}
const launched = (n: number): Promise<void> => until(() => launches().length >= n && view()?.started === n, `launch ${n}`)
const ended = (why: RegExp, id = 'p'): Promise<void> => until(() => view(id)?.state === 'ended' && why.test(view(id)!.why!), `the end (${why})`)

/** Adds lines to the inbox as an agent does, after any the worker has not taken yet. */
const say = async (...lines: string[]): Promise<void> =>
  writeFile(inboxOf(dir!, ID), (await readFile(inboxOf(dir!, ID), 'utf8').catch(() => '')) + lines.map((l) => `${l}\n`).join(''))
const run = (over: Record<string, unknown> = {}): Promise<unknown> => worker!.request('runs.start', { id: 'p', workspaceId: 'wt1', agent: 'claude', ...over })
const status = (terminalId: string, state: 'working' | 'waiting' | 'done'): Promise<void> =>
  worker!.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId, state, receivedAt: 1, mainAgent: { state, stateStartedAt: 1 } })

/** Nothing more starts: `n` launches now and after a while. */
async function onlyLaunched(n: number): Promise<void> {
  await pause()
  assert.equal(launches().length, n, `launches: ${launches().map((l) => l.prompt.split('\n')[0]).join(' | ')}`)
}

test('Run steps starts one agent on the first step, as Start does, and records the run', async () => {
  await mount()
  await run()
  assert.equal(launches().length, 1)
  assert.equal(launches()[0].prompt, `Dandori to-do K-2: Step 1\n\n${reportFooter('K-2', inboxOf(dir!, ID))}`)
  assert.deepEqual([launches()[0].workspaceId, launches()[0].agent], ['wt1', 'claude'])
  assert.equal((await todo('s1'))!.status, 'doing')
  assert.equal((await todo('s1'))!.sessions[0].terminalId, 'term_1')
  assert.deepEqual([view()!.state, view()!.step, view()!.started, view()!.limit], ['on', { id: 's1', ref: 'K-2' }, 1, 8])
  await onlyLaunched(1)
})

test('each step reported done starts the next, in order, to the end; the parent is not ticked', async () => {
  await mount()
  await run()
  await say('done K-2 first')
  await launched(2)
  assert.match(launches()[1].prompt, /^Dandori to-do K-3: Step 2\n/)
  await say('done K-2 first', 'done K-2 again')
  await onlyLaunched(2)
  await say('done K-3 second')
  await launched(3)
  await say('done K-4 third')
  await ended(/all steps are done/)
  await onlyLaunched(3)
  assert.equal((await todo('p'))!.status, 'ready')
  await until(() => notices().some((n) => n.body === 'Run steps on K-1 ended: all steps are done'), 'the notice')
})

test('the next agent waits until the one before has finished its turn', async () => {
  await mount()
  await run()
  world.agents = [{ terminalId: 'term_1', state: 'working' }]
  await say('done K-2 first')
  await until(async () => (await todo('s1'))!.status === 'done', 'the tick')
  await onlyLaunched(1)
  world.agents = [{ terminalId: 'term_1', state: 'done' }]
  await launched(2)
  await onlyLaunched(2)
})

test('a done line and the agent’s done status arriving together start one agent', async () => {
  await mount()
  workerModule.runTiming.ms = 5
  await run()
  await say('done K-2 first')
  await Promise.all([status('term_1', 'done'), status('term_1', 'done'), status('term_1', 'done')])
  await launched(2)
  await onlyLaunched(2)
  assert.equal(view()!.state, 'on', view()!.why ?? '')
})

test('an agent that stops after reporting done does not end the run: the inbox is read first', async () => {
  await mount()
  await run()
  workerModule.reportInbox.ms = 60_000
  await say('done K-2 first')
  await status('term_1', 'done')
  await launched(2)
  assert.equal(view()!.state, 'on')
})

test('a stuck line ends the run, also with a done line after it', async () => {
  await mount()
  await run()
  await say('stuck K-2 need a key', 'done K-2 anyway')
  await ended(/K-2 is stuck/)
  await onlyLaunched(1)
})

test('a done the gate holds ends the run with the open count, and starts nothing more', async () => {
  await mount([stored({}), step(1, { description: '- [x] a\n- [ ] b\n- [ ] c' }), step(2)], {}, { 'reports.gate': true })
  await run()
  await say('done K-2 first')
  await ended(/^held: 2 checklist items still open$/)
  assert.equal((await todo('s1'))!.status, 'review')
  assert.match((await todo('s1'))!.notes, /Needs you: 2 checklist items still open: b; c/)
  await onlyLaunched(1)
  assert.equal((await todo('s2'))!.status, 'backlog')
})

test('a done the gate lets through, or with the gate off, starts the next step as before', async () => {
  await mount([stored({}), step(1, { description: '- [ ] b' }), step(2)])
  await run()
  await say('done K-2 first')
  await launched(2)
  assert.equal((await todo('s1'))!.status, 'done')
})

test('an agent that finishes without reporting ends the run', async () => {
  await mount()
  await run()
  await status('term_1', 'working')
  await status('term_1', 'done')
  await ended(/K-2.*without reporting done/)
  await onlyLaunched(1)
})

// A real Claude agent is `done` to Orca as it boots, before its prompt, after it was already seen busy.
test('a done status the agent works on after does not end the run', async () => {
  await mount()
  workerModule.runTiming.quietMs = 500
  await run()
  await status('term_1', 'working')
  await status('term_1', 'done')
  await pause(50)
  assert.equal(view()!.state, 'on', view()!.why ?? '')
  world.agents = [{ terminalId: 'term_1', state: 'working' }]
  await status('term_1', 'working')
  await pause(700)
  assert.equal(view()!.state, 'on', view()!.why ?? '')
  await say('done K-2 first')
  world.agents = [{ terminalId: 'term_1', state: 'done' }]
  await launched(2)
})

test('an agent whose terminal goes away ends the run, and so does one that never appears', async () => {
  await mount()
  await run()
  world.agents = [{ terminalId: 'term_1', state: 'working' }]
  await pause()
  assert.equal(view()!.state, 'on')
  world.agents = []
  await ended(/without reporting done/)
  workerModule.runTiming.graceMs = 40
  world.unlisted = true
  await worker!.request('todos.update', { id: 's1', status: 'ready' })
  await run()
  await ended(/without reporting done/)
  await onlyLaunched(2)
})

const CHANGES: [string, (w: TestWorker) => Promise<unknown>][] = [
  ['the step edited', (w) => w.request('todos.update', { id: 's1', title: 'Step 1, other' })],
  ['the step ticked', (w) => w.request('todos.update', { id: 's1', status: 'done' })],
  ['the step moved', (w) => w.request('todos.move', { id: 's1', status: 'ready', beforeId: null })],
  ['the step deleted', (w) => w.request('todos.remove', { id: 's1' })],
  ['the step’s session unlinked', (w) => w.request('todos.unlinkSession', { id: 's1', key: 'term_1' })],
  ['another agent started on the step', (w) => w.request('todos.start', { id: 's1', workspaceId: 'wt2', agent: 'codex' })],
  ['the parent edited', (w) => w.request('todos.update', { id: 'p', description: 'new' })],
  ['the parent ticked', (w) => w.request('todos.update', { id: 'p', status: 'done' })],
  ['the parent deleted', (w) => w.request('todos.remove', { id: 'p' })]
]
for (const [what, change] of CHANGES) {
  test(`${what}: the run ends and a later done line starts nothing`, async () => {
    await mount()
    await run()
    await change(worker!)
    await until(() => view()?.state === 'ended', 'the end')
    const count = launches().length
    await say('done K-2 late')
    await onlyLaunched(count)
  })
}

test('a change to another to-do leaves the run on', async () => {
  await mount()
  await run()
  await worker!.request('todos.update', { id: 's3', title: 'Step 3, other' })
  await worker!.request('todos.add', { text: 'Unrelated' })
  await say('done K-2 first')
  await launched(2)
  assert.equal(view()!.state, 'on')
})

test('a step dragged in its column, or a column numbered anew, leaves the run on', async () => {
  const doing = (id: string, order: number): Todo => stored({ id, ref: `X-${id}`, title: id, status: 'doing', order })
  await mount([...THREE, doing('x', 5), doing('y', 5), doing('z', 9)])
  await run()
  const order = async (): Promise<number> => (await todo('s1'))!.order
  const was = await order()
  await worker!.request('todos.move', { id: 's1', status: 'doing', beforeId: 'z' })
  const dragged = await order()
  assert.notEqual(dragged, was)
  // No number is left between two equal ones: the whole column gets new ones.
  await worker!.request('todos.move', { id: 'z', status: 'doing', beforeId: 'y' })
  assert.notEqual(await order(), dragged)
  await say('done K-2 first')
  await launched(2)
  assert.equal(view()!.state, 'on', view()!.why ?? '')
})

test('a failed first start throws and ends the run', async () => {
  await mount()
  world.refuse = true
  await assert.rejects(run(), /no such agent/)
  await ended(/did not start on K-2/)
  await onlyLaunched(1)
  assert.equal((await todo('s1'))!.status, 'backlog')
})

test('a failed later start ends the run and is not tried again', async () => {
  await mount()
  await run()
  world.refuse = true
  await say('done K-2 first')
  await ended(/did not start on K-3/)
  await onlyLaunched(2)
})

test('Run steps is refused with Agent reports off, off this computer, on a step, and with nothing open', async () => {
  await mount([stored({}), step(1, { status: 'done' }), stored({ id: 'lone', ref: 'K-9' })])
  await assert.rejects(run(), /all steps are done/)
  await assert.rejects(run({ id: 's1' }), /sub-issue/)
  await assert.rejects(run({ id: 'lone' }), /no sub-issues/)
  await assert.rejects(run({ workspaceId: 'far' }), /on this computer/)
  await assert.rejects(run({ workspaceId: 'gone' }), /no workspace/)
  worker!.host.respond('settings.get', { settings: { 'reports.enabled': false } })
  await assert.rejects(run(), /Agent reports/)
  await onlyLaunched(0)
  assert.equal(view(), undefined)
})

test('turning Agent reports off ends the run', async () => {
  await mount()
  await run()
  worker!.host.respond('settings.get', { settings: { 'reports.enabled': false } })
  await ended(/Agent reports/)
  await onlyLaunched(1)
})

test('the step limit ends the run, and is never above 8', async () => {
  await mount()
  await run({ limit: 2 })
  await say('done K-2 a')
  await launched(2)
  await say('done K-3 b')
  await ended(/limit of 2 steps/)
  await onlyLaunched(2)
  await run({ limit: 99 })
  assert.equal(view()!.limit, 8)
})

test('waiting and blocked steps are passed over; when only they remain the run says so', async () => {
  await mount([stored({}), step(1), step(2, { wait: { for: 'Sam' } }), step(3)])
  await run()
  await say('done K-2 a')
  await launched(2)
  assert.match(launches()[1].prompt, /^Dandori to-do K-4: Step 3\n/)
  await say('done K-4 c')
  await ended(/only waiting or blocked steps remain/)
  await onlyLaunched(2)
})

test('a step In review or already in progress is not run over', async () => {
  await mount([stored({}), step(1, { status: 'doing' }), step(2), ...OTHER])
  await assert.rejects(run(), /K-2 is already in progress/)
  await worker!.request('todos.update', { id: 's1', status: 'review' })
  await assert.rejects(run(), /K-2 is In review/)
  await onlyLaunched(0)
})

test('a recurring step’s next occurrence is not run again', async () => {
  await mount([stored({}), step(1, { repeat: '1d', due: '2026-12-14' }), step(2)])
  await run()
  await say('done K-2 a')
  await launched(2)
  assert.match(launches()[1].prompt, /^Dandori to-do K-3: Step 2\n/)
})

test('one run at a time per parent and per workspace; two presses start one agent', async () => {
  await mount([...THREE, ...OTHER])
  const both = await Promise.allSettled([run(), run()])
  assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
  await onlyLaunched(1)
  await assert.rejects(run(), /already running/)
  await assert.rejects(run({ id: 'q' }), /workspace/)
  await run({ id: 'q', workspaceId: 'wt2' })
  await onlyLaunched(2)
})

const deleting = (...ids: string[]): Promise<unknown> => worker!.request('runs.deleting', { ids })
const kept = (...ids: string[]): Promise<unknown> => worker!.request('runs.kept', { ids })

for (const [what, id] of [['the parent', 'p'], ['the current step', 's1']]) {
  test(`a delete of ${what} the panel holds for Undo ends the run at once`, async () => {
    await mount()
    await run()
    await deleting(id)
    await ended(/was deleted/)
    await say('done K-2 a')
    await until(async () => (await todo('s1'))!.status === 'done', 'the tick still applies')
    await onlyLaunched(1)
  })
}

test('a delete of the next step the panel holds for Undo: no agent is started on it', async () => {
  await mount()
  await run()
  await deleting('s2')
  await pause()
  assert.equal(view()!.state, 'on', 'the run is not on that step yet')
  await say('done K-2 a')
  await ended(/K-3 was deleted/)
  await onlyLaunched(1)
})

test('a bulk delete the panel holds: none of its to-dos gets an agent', async () => {
  await mount()
  await run()
  await deleting('s2', 's3')
  await say('done K-2 a')
  await ended(/K-3 was deleted/)
  await onlyLaunched(1)
})

test('an undone delete leaves the step to run', async () => {
  await mount()
  await run()
  await deleting('s2')
  await kept('s2')
  await say('done K-2 a')
  await launched(2)
  assert.match(launches()[1].prompt, /^Dandori to-do K-3: Step 2\n/)
})

for (const [what, id] of [['step', 's1'], ['parent', 'p']]) {
  test(`Run steps starts no agent while a delete of the ${what} is held`, async () => {
    await mount()
    await deleting(id)
    await run()
    await ended(/was deleted/)
    await onlyLaunched(0)
  })
}

test('a to-do held by two panels stays held until both let go', async () => {
  await mount()
  await deleting('s1')
  await deleting('s1')
  await kept('s1')
  await run()
  await ended(/K-2 was deleted/)
  await kept('s1')
  await run()
  await onlyLaunched(1)
})

test('a held delete that reached the list and left a changed to-do is over', async () => {
  await mount()
  await deleting('s1')
  await worker!.request('todos.bulk', { ids: ['s1'], delete: true, seen: { s1: [999] } })
  await run()
  await onlyLaunched(1)
  assert.equal(view()!.state, 'on', view()!.why ?? '')
})

const ticking = (...ids: string[]): Promise<unknown> => worker!.request('runs.ticking', { ids })
const unticked = (...ids: string[]): Promise<unknown> => worker!.request('runs.unticked', { ids })

for (const [what, id] of [['the parent', 'p'], ['the current step', 's1']]) {
  test(`a tick of ${what} the panel holds for Undo ends no run`, async () => {
    await mount()
    await run()
    await ticking(id)
    await pause()
    assert.equal(view()!.state, 'on', view()!.why ?? '')
  })
}

for (const [what, id] of [['next step', 's2'], ['parent', 'p']]) {
  test(`a run waits while a tick of the ${what} is held, and goes on once it is undone`, async () => {
    await mount()
    await run()
    await ticking(id)
    await say('done K-2 a')
    await until(async () => (await todo('s1'))!.status === 'done', 'the step is done')
    await pause()
    assert.equal(view()!.state, 'on', view()!.why ?? '')
    assert.equal(launches().length, 1)
    await unticked(id)
    await launched(2)
    assert.match(launches()[1].prompt, /^Dandori to-do K-3: Step 2\n/)
  })
}

test('a run that waits on a held tick looks again with the timer, not all the time', async () => {
  await mount()
  await run()
  workerModule.runTiming.ms = 60_000
  await pause(50)
  await ticking('p')
  await say('done K-2 a')
  await until(async () => (await todo('s1'))!.status === 'done', 'the step is done')
  const before = worker!.host.callsOf('workspace.list').length
  await pause(500)
  const looks = worker!.host.callsOf('workspace.list').length - before
  assert.ok(looks <= 2, `${looks} looks`)
  assert.equal(view()!.state, 'on', view()!.why ?? '')
})

const BLOCKER = stored({ id: 'b', ref: 'K-9', title: 'Blocker' })
test('a snooze of the parent that runs out does not end its run', async () => {
  await mount([stored({ wait: { until: new Date(Date.now() + 400).toISOString() } }), step(1), step(2)])
  await run()
  await until(async () => !(await todo('p'))!.wait, 'the end of the snooze')
  await pause()
  assert.equal(view()!.state, 'on', view()!.why ?? '')
  await say('done K-2 a')
  await launched(2)
})

test('the parent’s blocker ticked does not end its run; a hand edit of the parent still does', async () => {
  await mount([stored({ wait: { by: 'b' } }), step(1), step(2, { wait: { by: 's1' } }), BLOCKER])
  await run()
  await worker!.request('todos.update', { id: 'b', status: 'done' })
  await until(async () => !(await todo('p'))!.wait, 'the end of the wait')
  await pause()
  assert.equal(view()!.state, 'on', view()!.why ?? '')
  // The step after waits on this one: its done releases it.
  await say('done K-2 a')
  await launched(2)
  await worker!.request('todos.update', { id: 'p', title: 'Parent, other' })
  await ended(/K-1 was changed/)
})

test('a hand edit saved together with the end of a wait ends the run', async () => {
  await mount([stored({ wait: { by: 'b' } }), step(1), step(2), BLOCKER])
  await run()
  await worker!.request('todos.bulk', { ids: ['p', 'b'], priority: 'high' })
  await ended(/K-1 was changed/)
})

test('a run that waited on a held tick goes to the step after it once the tick is saved', async () => {
  await mount()
  await run()
  await ticking('s2')
  await say('done K-2 a')
  await until(async () => (await todo('s1'))!.status === 'done', 'the step is done')
  await pause()
  await worker!.request('todos.update', { id: 's2', status: 'done', ticked: true })
  await launched(2)
  assert.match(launches()[1].prompt, /^Dandori to-do K-4: Step 3\n/)
})

test('Run steps starts no agent while a tick of the step is held, and does not call it deleted', async () => {
  await mount()
  await ticking('s1')
  await run()
  await ended(/K-2 is being marked done/)
  await onlyLaunched(0)
})

test('a tick ending its hold leaves a held delete of the same to-do', async () => {
  await mount()
  await deleting('s1')
  await ticking('s1')
  await unticked('s1')
  await run()
  await ended(/K-2 was deleted/)
})

test('a done line already waiting when the agent is about to start: none is started', async () => {
  await mount()
  await run()
  await worker!.request('runs.stop', { id: 'p' })
  await worker!.request('todos.update', { id: 's1', status: 'ready' })
  // Only the run's own read can find the line.
  workerModule.reportInbox.ms = 60_000
  await pause(50)
  let said = false
  worker!.host.respond('workspace.list', async () => {
    // The second run has taken the step and has not launched yet.
    if (!said && view()?.state === 'on' && view()!.started === 1) {
      said = true
      await say('done K-2 from before')
    }
    return WORKSPACES
  })
  await run()
  await ended(/K-2 was reported done before its agent started/)
  assert.equal((await todo('s1'))!.status, 'done')
  await onlyLaunched(1)
})

test('a done status before the agent was seen working does not end the run at once', async () => {
  await mount()
  await run()
  await status('term_1', 'done')
  await pause()
  assert.equal(view()!.state, 'on', view()!.why ?? '')
  workerModule.runTiming.graceMs = 40
  await ended(/without reporting done/)
  await onlyLaunched(1)
})

test('a finished step waits for an agent Orca never listed, as for any unseen agent', async () => {
  await mount()
  world.unlisted = true
  await run()
  await say('done K-2 first')
  await until(async () => (await todo('s1'))!.status === 'done', 'the tick')
  await onlyLaunched(1)
  workerModule.runTiming.graceMs = 40
  await launched(2)
})

test('a step deleted from its file, not read yet, gets no agent', async () => {
  workerModule.folderPoll.ms = 60_000
  await mount(THREE.map((t) => ({ ...t, project: 'web' })))
  worker!.host.respond('workspace.list', { workspaces: [{ ...row('wt1'), project: 'web', path: dir }], truncated: false })
  await worker!.request('projects.connect', { name: 'web' })
  const folder = `${dir}/.dandori/todos`
  const fileOf = async (id: string): Promise<string> => {
    for (const name of await readdir(folder)) if ((await readFile(`${folder}/${name}`, 'utf8')).includes(`id: ${id}\n`)) return `${folder}/${name}`
    return assert.fail(`no file for ${id}`)
  }
  await run()
  const first = (await todo('s1'))!
  await rm(await fileOf('s2'))
  await say(`done ${first.ref} a`)
  await ended(/is no longer in its file/)
  await onlyLaunched(1)
})

test('a step taken out of its list file, not read yet, gets no agent', async () => {
  workerModule.folderPoll.ms = 60_000
  await mount([])
  const file = `${dir}/.dandori/todos/todo-list.md`
  await mkdir(`${dir}/.dandori/todos`, { recursive: true })
  await writeFile(file, '---\ndandori: list\n---\n\n## Ready\n- [ ] WEB-11 Parent\n  - [ ] WEB-12 Step 1\n  - [ ] WEB-13 Step 2\n')
  worker!.host.respond('workspace.list', { workspaces: [{ ...row('wt1'), project: 'web', path: dir }], truncated: false })
  await worker!.request('todos.add', { text: 'Seed +web' })
  await worker!.request('projects.connect', { name: 'web' })
  const parent = (await todos()).find((t) => t.ref === 'WEB-11')!
  await run({ id: parent.id })
  await writeFile(file, (await readFile(file, 'utf8')).replace(/^.*Step 2.*\n/m, ''))
  await say('done WEB-12 a')
  await until(() => view(parent.id)?.state === 'ended', 'the end')
  assert.match(view(parent.id)!.why!, /WEB-13 is no longer in its file/)
  await onlyLaunched(1)
})

test('another agent started on the parent ends the run, also when nothing about the parent changes', async () => {
  await mount([stored({ status: 'doing' }), step(1), step(2)])
  await run()
  await worker!.request('todos.start', { id: 'p', workspaceId: 'wt2', agent: 'claude' })
  await ended(/another agent was started on K-1/)
})

test('Stop ends the run, starts nothing more and leaves the running agent alone', async () => {
  await mount()
  await run()
  await worker!.request('runs.stop', { id: 'p' })
  await ended(/you stopped it/)
  await say('done K-2 a')
  await until(async () => (await todo('s1'))!.status === 'done', 'the tick still applies')
  await onlyLaunched(1)
  assert.deepEqual(worker!.host.calls.filter((c) => c.method.startsWith('terminal.')), [])
})

test('Stop while an agent is starting keeps that agent, linked, and starts nothing after it', async () => {
  await mount()
  let release!: () => void
  world.hold = new Promise<void>((resolve) => (release = resolve))
  const running = run()
  await until(() => launches().length === 1, 'the launch')
  // The mock's `request` resolves only once every host call has, the held launch too: await it after the release.
  const stopping = worker!.request('runs.stop', { id: 'p' })
  await until(() => view()?.state === 'ended', 'the stop')
  // The launch is past stopping: the details and the notice say so. Released also when that fails, or the test hangs.
  try {
    assert.equal(view()!.why, 'you stopped it; one agent was already starting on K-2')
    await until(() => notices().some((n) => n.body === 'Run steps on K-1 ended: you stopped it; one agent was already starting on K-2'), 'the notice')
  } finally {
    release()
  }
  await Promise.all([running, stopping])
  assert.equal((await todo('s1'))!.sessions[0].terminalId, 'term_1')
  await say('done K-2 a')
  await onlyLaunched(1)
  assert.equal(view()!.state, 'ended')
})

test('Stop before the launch starts no agent and says only that you stopped it', async () => {
  await mount()
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  let waiting = false
  worker!.host.respond('workspace.list', async () => {
    if (view()?.state === 'on') {
      waiting = true
      await held
    }
    return WORKSPACES
  })
  const running = run()
  await until(() => waiting, 'the step taken')
  const stopping = worker!.request('runs.stop', { id: 'p' })
  await until(() => view()?.state === 'ended', 'the stop')
  release()
  await Promise.all([running, stopping])
  assert.equal(view()!.why, 'you stopped it')
  await onlyLaunched(0)
})

test('a done line that lands while the agent is still starting is not lost and not doubled', async () => {
  await mount()
  let release!: () => void
  world.hold = new Promise<void>((resolve) => (release = resolve))
  const running = run()
  await until(() => launches().length === 1, 'the launch')
  await say('done K-2 quick')
  // Read from storage: a request would wait for the held launch.
  await until(() => (worker!.host.data().storage.todos as Todo[]).find((t) => t.id === 's1')!.status === 'done', 'the tick')
  world.hold = null
  release()
  await running
  await launched(2)
  await onlyLaunched(2)
})

test('after a restart the run is over: it is never resumed', async () => {
  await mount()
  await run()
  await worker!.deactivate()
  const storage = structuredClone(worker!.host.data().storage)
  const before = storage.todos as Todo[]
  await say('done K-2 while stopped')
  await mount(before, storage)
  await ended(/restarted/)
  await until(async () => (await todo('s1'))!.status === 'done', 'the report still applies')
  await onlyLaunched(0)
  await until(() => notices().some((n) => /restarted/.test(n.body)), 'the notice')
})

test('no notification about the run while notifications are off', async () => {
  await mount()
  await run()
  worker!.host.respond('settings.get', { settings: { 'reports.enabled': true, 'notifications.enabled': false } })
  await worker!.request('runs.stop', { id: 'p' })
  await until(() => view()?.state === 'ended', 'the end')
  await pause()
  assert.deepEqual(notices(), [])
})

test('fleshing the parent or the step of a run leaves the run on, and it goes on to the next step', async () => {
  await mount()
  await run()
  await launched(1)
  for (const id of ['p', 's1']) await worker!.request('todos.flesh', { id, workspaceId: 'wt2', agent: 'claude' })
  await writeFile(inboxOf(dir!, ID, 'flesh'), 'item K-1 whole\nitem K-2 part\n')
  await until(async () => (await todo('p'))!.description.includes('whole') && (await todo('s1'))!.description.includes('part'), 'both fleshed')
  assert.equal(view()!.state, 'on')
  await say('done K-2 done')
  await until(() => view()?.started === 2, 'the next step')
})

test('a step whose text is over what a launch takes starts on a file holding it', async () => {
  const long = 'x'.repeat(5000)
  await mount([stored({}), step(1, { description: long })])
  await run()
  assert.equal(launches().length, 1)
  const prompt = launches()[0].prompt
  assert.ok(prompt.length <= 4096, `${prompt.length}`)
  const path = /"([^"]+start-K-2\.md)"/.exec(prompt)?.[1]
  assert.ok(path, prompt)
  assert.ok((await readFile(path, 'utf8')).includes(long))
})

test('a step Run steps starts leaves the queue', async () => {
  await mount()
  await worker!.request('queue.add', { id: 's1', agent: 'codex' })
  await run()
  await until(() => launches().length === 1 && view()?.started === 1, 'launch')
  assert.deepEqual((worker!.host.data().storage.queue as { items: unknown[] }).items, [])
})

/** Holds every `agent.launch` until the returned function is called; a test that fails first lets go by itself. */
function holdLaunches(): () => void {
  let release = (): void => undefined
  world.hold = new Promise((resolve) => (release = () => resolve()))
  const late = setTimeout(() => release(), 5000)
  return () => {
    world.hold = null
    clearTimeout(late)
    release()
  }
}

test('Run steps is refused while your Start of its step is still launching', async () => {
  await mount()
  const release = holdLaunches()
  const manual = worker!.request('todos.start', { id: 's1', workspaceId: 'wt2', agent: 'claude' })
  await until(() => launches().length === 1, 'your Start')
  await assert.rejects(run(), /an agent for K-2 is already starting/)
  release()
  await manual
  await onlyLaunched(1)
})

test('Run steps is refused while the agent of a run you stopped is still launching on that step', async () => {
  await mount()
  const release = holdLaunches()
  const running = run()
  await until(() => launches().length === 1, 'the launch')
  const stopping = worker!.request('runs.stop', { id: 'p' })
  await until(() => view()?.state === 'ended', 'the stop')
  await assert.rejects(run(), /an agent for K-2 is already starting/)
  release()
  await Promise.all([running, stopping])
  await onlyLaunched(1)
})

test('a workspace removed under a run ends it', async () => {
  await mount()
  await run()
  world.agents = [{ terminalId: 'term_1', state: 'working' }]
  await pause()
  worker!.host.respond('agents.list', () => {
    throw hostError('action_failed', 'no such workspace')
  })
  await pause()
  assert.equal(view()!.state, 'on', 'Orca still lists the workspace: it only failed to answer')
  worker!.host.respond('workspace.list', { workspaces: [row('wt2')], truncated: false })
  await ended(/without reporting done/)
})

test('a run ends rather than start a second agent on a next step whose Start is launching', async () => {
  await mount()
  await run()
  await launched(1)
  const release = holdLaunches()
  const manual = worker!.request('todos.start', { id: 's2', workspaceId: 'wt2', agent: 'claude' })
  await until(() => launches().length === 2, 'your Start')
  await say('done K-2 done')
  await ended(/an agent for K-3 is already starting/)
  release()
  await manual
  await onlyLaunched(2)
})

test('a run ends rather than start a second agent on a next step that is being sent to a running agent', async () => {
  await mount()
  await run()
  await launched(1)
  world.agents = [...world.agents, { terminalId: 'term_7', state: 'done' }]
  let release!: () => void
  const pasting = new Promise<void>((resolve) => (release = resolve))
  worker!.host.respond('terminal.focus', { focused: true })
  worker!.host.respond('terminal.sendText', async () => {
    await pasting
    return { accepted: true }
  })
  const sending = worker!.request('todos.send', { id: 's2', terminalId: 'term_7' })
  try {
    await until(() => worker!.host.callsOf('terminal.sendText').length === 1, 'the paste')
    await say('done K-2 done')
    await ended(/an agent for K-3 is already starting/)
  } finally {
    release()
  }
  await sending
  await onlyLaunched(1)
})

test('sending the step to another running agent ends the run; sending it to its own agent does not', async () => {
  await mount()
  await run()
  await launched(1)
  world.agents = [...world.agents, { terminalId: 'term_7', state: 'done' }]
  worker!.host.respond('terminal.focus', { focused: true })
  worker!.host.respond('terminal.sendText', { accepted: true })
  await worker!.request('todos.send', { id: 's1', terminalId: 'term_1' })
  assert.equal(view()!.state, 'on', view()!.why ?? '')
  await worker!.request('todos.send', { id: 's1', terminalId: 'term_7' })
  await ended(/K-2 was sent to another agent/)
  await onlyLaunched(1)
})

test('resuming an old session of the step ends the run', async () => {
  const old = { workspaceId: 'wt1', workspace: 'wt1', branch: 'wt1', agent: 'claude', terminalId: 'old_1', sessionId: 'sid_old', state: 'done' as const, at: 1, startedAt: 1 }
  await mount([stored({}), step(1, { sessions: [old] }), step(2)])
  await run()
  worker!.host.respond('terminal.focus', { focused: false })
  worker!.host.respond('agent.resume', { terminalId: 'resumed_1', started: true })
  assert.deepEqual(await worker!.request('sessions.open', { id: 's1', key: 'old_1' }), { how: 'resumed' })
  await ended(/an agent was resumed on K-2/)
  await say('done K-2 a')
  await onlyLaunched(1)
})

test('resuming the run’s own agent ends it with that reason, not as an unlinked session', async () => {
  await mount()
  await run()
  await worker!.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_1', sessionId: 'sid', state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  worker!.host.respond('terminal.focus', { focused: false })
  worker!.host.respond('agent.resume', { terminalId: 'resumed_1', started: true })
  await worker!.request('sessions.open', { id: 's1', key: 'term_1' })
  await ended(/an agent was resumed on K-2/)
})

test('a run whose first state write fails is not left running', async () => {
  let writes = 0
  let chain: Promise<unknown> = Promise.resolve()
  const deps: RunDeps = {
    load: async () => THREE,
    serial: (fn) => {
      const next = chain.then(fn)
      chain = next.catch(() => undefined)
      return next
    },
    read: async () => ({}),
    write: async () => {
      if (++writes === 1) throw new Error('storage full (runs)')
    },
    reportsOn: async () => true,
    checking: () => false,
    starting: () => false,
    freshRead: async () => undefined,
    workspace: async () => ({ name: 'wt1' }),
    agents: async () => null,
    launch: async () => null,
    inFile: async () => true,
    link: async () => undefined,
    notify: async () => undefined,
    log: () => undefined,
    timing: { ms: 10_000, graceMs: 300_000, quietMs: 30_000, tickHoldMs: 600_000 }
  }
  const runner = createRunner(deps)
  try {
    await assert.rejects(runner.start('p', 'wt1', 'claude', 8), /storage full/)
    assert.equal(runner.running(), false)
    assert.equal((await runner.start('p', 'wt1', 'claude', 8)).state, 'on')
  } finally {
    runner.deactivate()
  }
})

test('a Stop that Orca refuses leaves the run on; one that closes the terminal ends it', async () => {
  await mount()
  await run()
  world.agents = [{ terminalId: 'term_1', state: 'working' }]
  await status('term_1', 'working')
  const stop = { id: 's1', key: 'term_1' }
  world.locked = true
  await assert.rejects(worker!.request('todos.stopSession', stop))
  assert.equal(view()!.state, 'on', view()!.why ?? '')
  world.locked = false
  await worker!.request('todos.stopSession', stop)
  await ended(/the agent on K-2 was stopped/)
  await onlyLaunched(1)
})

test('statusChanged skips readReports and runner.status when boot-deferred, dropped after working, or quiet-deduplicated', async () => {
  await mount()
  workerModule.runTiming.ms = 60_000
  workerModule.runTiming.quietMs = 10
  workerModule.bootTiming.ms = 250
  workerModule.reportInbox.ms = 60_000
  await run()
  world.agents = [{ terminalId: 'term_1', state: 'working' }]
  // First working with no sessionId (matches freshly launched agent).
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    state: 'working',
    receivedAt: 1,
    mainAgent: { state: 'working', stateStartedAt: 1 }
  })
  // Let the initial working event's background readReports() settle before writing the canary line.
  await pause(40)
  // Put a report in the inbox to detect whether readReports() gets triggered by skipped status events.
  const inbox = inboxOf(dir!, ID)
  await writeFile(inbox, 'note K-2 boot check\n')
  // Boot done with sessionId and no outcome: must be deferred for bootTiming.ms and must NOT call readReports or runner.status.
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    sessionId: 's1',
    state: 'done',
    receivedAt: 2,
    mainAgent: { state: 'done', stateStartedAt: 2 }
  })
  await pause(80)
  assert.equal(view()!.state, 'on', 'deferred boot done must not end the run early')
  assert.equal((await todo('s1'))!.notes, '', 'deferred boot done must not trigger readReports')

  // Real working with sessionId cancels boot timer; repeating the identical working event hits quiet and must not trigger readReports.
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    sessionId: 's1',
    state: 'working',
    receivedAt: 3,
    mainAgent: { state: 'working', stateStartedAt: 3 }
  })
  // That non-skipped working event read the inbox.
  await until(async () => (await todo('s1'))!.notes.includes('boot check'), 'real working triggers readReports')
  // Emit one identical working event with empty inbox so quiet is populated without triggering a save (which clears quiet).
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    sessionId: 's1',
    state: 'working',
    receivedAt: 4,
    mainAgent: { state: 'working', stateStartedAt: 4 }
  })
  await pause(40)
  // Now write a canary line and emit the same working event again: quiet guard must skip readReports!
  await writeFile(inbox, 'note K-2 must stay unread\n')
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    sessionId: 's1',
    state: 'working',
    receivedAt: 5,
    mainAgent: { state: 'working', stateStartedAt: 5 }
  })
  await pause(60)
  assert.ok(!(await todo('s1'))!.notes.includes('must stay unread'), 'quiet-deduplicated working event skips readReports')
  assert.equal(view()!.state, 'on', 'run stays active')
})

test('a waited boot done queued behind a real working event is dropped and never stops the run', async () => {
  await mount()
  workerModule.runTiming.quietMs = 10
  workerModule.bootTiming.ms = 40
  workerModule.reportInbox.ms = 60_000
  await run()
  world.agents = [{ terminalId: 'term_1', state: 'working' }]
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    state: 'working',
    receivedAt: 1,
    mainAgent: { state: 'working', stateStartedAt: 1 }
  })
  // Arm the boot timer (40 ms).
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    sessionId: 's1',
    state: 'done',
    receivedAt: 2,
    mainAgent: { state: 'done', stateStartedAt: 2 }
  })
  // Pause storage.get briefly while a real working event enters serial, so the 40ms boot timer fires and queues waited done behind it.
  const bridge = (worker!.host as unknown as { worker: { call: (m: string, p: unknown) => Promise<unknown> } }).worker
  const orig = bridge.call.bind(bridge)
  let held = false
  bridge.call = async (m, p) => {
    if (!held && m === 'storage.get') {
      held = true
      await pause(80)
    }
    return orig(m, p)
  }
  await worker!.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    sessionId: 's1',
    state: 'working',
    receivedAt: 3,
    mainAgent: { state: 'working', stateStartedAt: 3 }
  })
  bridge.call = orig
  await pause(80)
  assert.equal(view()!.state, 'on', 'dropped waited done must not notify runner.status or end the run')
  assert.equal((await todo('s1'))!.sessions[0]?.state, 'working')
})
