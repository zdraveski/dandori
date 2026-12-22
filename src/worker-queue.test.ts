import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import { parseQueue, QUEUE_KEY, type Queue } from './queue-state'
import { sessionKey } from './model'
import { inboxOf } from './reports'
import { queueHtml } from './ui/view'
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
  workerModule.runTiming.tickHoldMs = 600_000
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const CODE = 'Q:\\Code\\web'
const ID = 'install0000000a1'
const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: CODE, branch: 'main', hostId: 'local' }],
  truncated: false
}
const PROJECTS = { projects: [{ id: 'p1', name: 'web', kind: 'git', hostId: 'local', path: CODE }], truncated: false }

let refuse = false
/** Set: each `workspace.create` and `agent.launch` waits for it. */
let held: Promise<void> | null = null
/** `terminalId` to state, for `agents.list`. */
let agents: Record<string, string> = {}

async function mount(storage: Record<string, unknown> = {}, reports = true, settings: Record<string, boolean> = {}, results: Record<string, unknown> = {}): Promise<TestWorker> {
  if (!dir) {
    dir = await mkdtemp(`${tmpdir()}/dandori-queue-`)
    await mkdir(`${dir}/.dandori/${ID}`, { recursive: true })
  }
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = 20
  workerModule.runTiming.ms = 20
  workerModule.runTiming.quietMs = 40
  let made = 0
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: { 'reports.instance': ID, ...storage } as never,
      settings: { 'reports.enabled': reports, ...settings },
      results: {
        'workspace.list': WORKSPACES,
        'project.list': PROJECTS,
        // Read only after a failed turn: a reset two hours ahead of the clock.
        'terminal.read': () => {
          const hour = new Date(Date.now() + 2 * 3_600_000).getHours()
          return { lines: [`You've hit your session limit · resets ${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`], truncated: false }
        },
        'agents.list': () => ({ agents: Object.entries(agents).map(([terminalId, state]) => ({ terminalId, state, title: 'Claude', agent: 'claude', stateStartedAt: 1 })) }),
        'workspace.create': async () => {
          await held
          if (refuse) throw hostError('action_failed', 'no such agent')
          const n = ++made
          agents[`term_${n}`] = 'working'
          return { workspaceId: `wt_${n}`, terminalId: `term_${n}` }
        },
        'agent.launch': async () => {
          await held
          return { terminalId: 'manual_1' }
        },
        ...results
      } as never
    })
  })
  return worker
}

async function addTodos(...titles: string[]): Promise<Todo[]> {
  const out: Todo[] = []
  for (const title of titles) {
    const added = (await worker!.request('todos.add', { text: title })) as Todo
    out.push((await worker!.request('todos.update', { id: added.id, codeFolder: CODE })) as Todo)
  }
  return out
}
const creates = (): number => worker!.host.callsOf('workspace.create').length
const queue = (): Queue => worker!.host.data().storage[QUEUE_KEY] as Queue
const pause = (ms = 250): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
async function until(done: () => boolean, what: string, ms = 4000): Promise<void> {
  const deadline = Date.now() + ms
  while (!done()) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}; queue: ${JSON.stringify(queue())}`)
    await pause(20)
  }
}

/** What the palette commands answered with; the queue's own notices have another title. */
const replies = (): string[] => (worker!.host.callsOf('notifications.show') as { title: string; body: string }[]).filter((n) => n.title === 'Dandori').map((n) => n.body)

test('two presses of Start the queue start it once', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await Promise.all([worker!.command('dandori.startQueue'), worker!.command('dandori.startQueue')])
  assert.deepEqual(replies().sort(), ['Queue started, 1 waiting', 'The queue is already running'])
  await until(() => creates() === 1, 'one agent')
  assert.equal(queue().limit, 2)
})

test('Start the queue says why it cannot start, and stays off', async () => {
  await mount({}, false)
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.command('dandori.startQueue')
  assert.deepEqual(replies(), ['turn on Agent reports in Settings'])
  assert.equal(queue().on, false)
  assert.equal(creates(), 0)
})

test('the queue runs two at once, and the next when one reports done', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a, b, c] = await addTodos('One', 'Two', 'Three')
  for (const todo of [a, b, c]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  assert.equal(queue().items.length, 3)
  assert.equal(creates(), 0)
  await worker!.request('queue.start', {})
  await until(() => creates() === 2, 'two agents')
  await pause()
  assert.equal(creates(), 2)
  await writeFile(inboxOf(dir!, ID), `done ${a.ref || a.id}\n`)
  agents.term_1 = 'done'
  await until(() => creates() === 3, 'the third')
  assert.deepEqual(queue().active.map((x) => x.id).sort(), [b.id, c.id].sort())
})

test('a done the gate holds frees the slot of the queue, and the to-do waits in review', async () => {
  refuse = false
  agents = {}
  await mount({}, true, { 'reports.gate': true })
  const [a, b] = await addTodos('One', 'Two')
  await worker!.request('todos.update', { id: a.id, description: '- [ ] still open' })
  for (const todo of [a, b]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('queue.start', { limit: 1 })
  await until(() => creates() === 1, 'the first')
  // The queue marks an agent as having worked only when it sees it busy.
  await pause()
  await writeFile(inboxOf(dir!, ID), `done ${a.ref || a.id}\n`)
  agents.term_1 = 'done'
  await until(() => creates() === 2, 'the second')
  // The slot can be free before the report's save lands: wait for the save, not for the second start.
  const read = async (): Promise<Todo> => ((await worker!.request('todos.list', { filter: 'all' })) as Todo[]).find((t) => t.id === a.id)!
  let held = await read()
  for (const deadline = Date.now() + 4000; held.status !== 'review' && Date.now() < deadline; held = await read()) await pause(20)
  assert.equal(held.status, 'review')
  assert.match(held.notes, /Needs you: 1 checklist item still open: still open/)
})

test('an agent that finishes without reporting leaves its slot to the next', async () => {
  refuse = false
  agents = {}
  workerModule.runTiming.graceMs = 40
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  for (const todo of [a, b]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('queue.start', { limit: 1 })
  await until(() => creates() === 1, 'the first')
  await pause()
  assert.equal(creates(), 1)
  agents.term_1 = 'done'
  await until(() => creates() === 2, 'the second')
})

test('a start asking for more than two at once runs two, and a stored limit of 4 reads as 2', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a, b, c] = await addTodos('One', 'Two', 'Three')
  for (const todo of [a, b, c]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('queue.start', { limit: 4 })
  assert.equal(queue().limit, 2)
  await until(() => creates() === 2, 'two agents')
  await pause()
  assert.equal(creates(), 2)
  assert.equal(parseQueue({ limit: 4 }).limit, 2)
})

test('a failed launch pauses the queue', async () => {
  refuse = true
  agents = {}
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  for (const todo of [a, b]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('queue.start', {})
  await until(() => queue().on === false, 'the pause')
  assert.equal(queue().items.length, 2)
  assert.equal(creates(), 1)
})

test('after a restart the queue is paused and starts nothing', async () => {
  refuse = false
  agents = {}
  await mount({ [QUEUE_KEY]: { on: true, why: null, limit: 2, started: 0, items: [{ id: 'gone', agent: 'claude' }], active: [] } })
  await pause()
  assert.equal(creates(), 0)
  assert.equal(queue().on, false)
  assert.equal(queue().why, 'Dandori or Orca restarted')
  assert.equal(queue().items.length, 1)
})

test('the queue does not start while agent reports are off', async () => {
  refuse = false
  agents = {}
  await mount({}, false)
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await assert.rejects(worker!.request('queue.start', {}))
  assert.equal(creates(), 0)
})

test('queueHtml names what works and what waits, with Start only while paused', () => {
  const todos = [{ id: 'a', ref: 'K-1', title: '<One>' }] as unknown as Todo[]
  const base = { on: false, why: null, limit: 2, started: 0, active: [], after: [] }
  assert.equal(queueHtml({ ...base, items: [] }, todos), '')
  const waiting = queueHtml({ ...base, items: [{ id: 'a', agent: 'claude' }] }, todos)
  assert.ok(waiting.includes('K-1 &lt;One&gt;') && waiting.includes('queue-start') && waiting.includes('queue-remove'))
  assert.ok(queueHtml({ ...base, on: true, items: [{ id: 'a', agent: 'claude' }] }, todos).includes('queue-pause'))
})

/** Two to-dos, the second waiting on the first and set to start after it. */
async function waiting(): Promise<[Todo, Todo]> {
  refuse = false
  agents = {}
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  await worker!.request('todos.update', { id: b.id, wait: { by: a.id } })
  await worker!.request('queue.after', { id: b.id, agent: 'claude' })
  return [a, b]
}

test('a to-do set to start after its blocker starts once you tick the blocker', async () => {
  const [a, b] = await waiting()
  await pause()
  assert.equal(creates(), 0)
  await worker!.request('todos.update', { id: a.id, status: 'done' })
  await until(() => creates() === 1, 'the start')
  assert.deepEqual(queue().active.map((x) => x.id), [b.id])
  assert.equal(queue().after.length, 0)
})

test('the queue starts nothing on a to-do whose tick is held, nor between that and the save', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('runs.ticking', { ids: [a.id] })
  await worker!.request('queue.start', {})
  await pause()
  assert.equal(creates(), 0)
  assert.deepEqual(queue().items.map((x) => x.id), [a.id], 'it keeps its place')
  await worker!.request('todos.update', { id: a.id, status: 'done', ticked: true })
  await until(() => queue().items.length === 0, 'the done to-do to leave the queue')
  assert.equal(creates(), 0)
  // The save ended the hold: unticked and queued again, it starts.
  await worker!.request('todos.update', { id: a.id, status: 'ready' })
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('queue.start', {})
  await until(() => creates() === 1, 'the start')
})

test('an undone tick, and a tick dropped into Done, both let go of the to-do', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('queue.add', { id: b.id, agent: 'claude' })
  await worker!.request('runs.ticking', { ids: [a.id] })
  await worker!.request('runs.ticking', { ids: [b.id] })
  await worker!.request('todos.move', { id: b.id, status: 'done', beforeId: null, ticked: true })
  await worker!.request('todos.update', { id: b.id, status: 'ready' })
  await worker!.request('runs.unticked', { ids: [a.id] })
  await worker!.request('queue.start', {})
  await until(() => creates() === 2, 'both starts')
})

test('the queue starts nothing on to-dos a bulk Done holds, nor between that and the save', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('queue.add', { id: b.id, agent: 'claude' })
  await worker!.request('runs.ticking', { ids: [a.id, b.id] })
  await worker!.request('queue.start', {})
  await pause()
  assert.equal(creates(), 0)
  await worker!.request('todos.bulk', { ids: [a.id, b.id], status: 'done', ticked: true })
  await until(() => queue().items.length === 0, 'the done to-dos to leave the queue')
  assert.equal(creates(), 0)
  // The save ended the holds: unticked and queued again, it starts.
  await worker!.request('todos.update', { id: a.id, status: 'ready' })
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('queue.start', {})
  await until(() => creates() === 1, 'the start')
})

test('a held tick whose save never comes lets go after a while', async () => {
  refuse = false
  agents = {}
  workerModule.runTiming.tickHoldMs = 60
  await mount()
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('runs.ticking', { ids: [a.id] })
  await worker!.request('queue.start', {})
  await until(() => creates() === 1, 'the start once the hold ran out')
})

test('a held delete whose panel closed lets go after tickHoldMs so the queue is not stuck forever', async () => {
  refuse = false
  agents = {}
  workerModule.runTiming.tickHoldMs = 60
  await mount()
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('runs.deleting', { ids: [a.id] })
  await worker!.request('queue.start', {})
  await until(() => creates() === 1, 'the start once the delete hold ran out')
})

test('the late release of a hold that ran out does not free a newer hold of the same to-do', async () => {
  refuse = false
  agents = {}
  workerModule.runTiming.tickHoldMs = 600
  await mount()
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  await worker!.request('runs.ticking', { ids: [a.id] })
  await pause(650)
  await worker!.request('runs.ticking', { ids: [a.id] })
  // The first tick's release comes late: it closes the hold that ran out, not the newer one.
  await worker!.request('runs.unticked', { ids: [a.id] })
  await worker!.request('queue.start', {})
  await pause(100)
  assert.equal(creates(), 0, 'the newer hold is still there')
  await worker!.request('runs.unticked', { ids: [a.id] })
  await worker!.request('queue.start', {})
  await until(() => creates() === 1, 'the start once the newer hold is released')
})

test('deleting the blocker starts nothing', async () => {
  const [a] = await waiting()
  await worker!.request('todos.bulk', { ids: [a.id], delete: true })
  await pause()
  assert.equal(creates(), 0)
  assert.equal(queue().items.length, 0)
})

test('only a to-do that waits on another can be set to start later', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a] = await addTodos('One')
  await assert.rejects(worker!.request('queue.after', { id: a.id, agent: 'claude' }))
})

test('a blocker tick does not start what you queued and have not pressed Start for', async () => {
  const [a, b] = await waiting()
  const [c] = await addTodos('Three')
  await worker!.request('queue.add', { id: c.id, agent: 'claude' })
  await worker!.request('todos.update', { id: a.id, status: 'done' })
  await pause()
  assert.equal(creates(), 0)
  assert.equal(queue().on, false)
  assert.deepEqual(queue().items.map((i) => i.id), [c.id, b.id])
})

test('a start set for one blocker is not fired by another', async () => {
  const [a, b] = await waiting()
  const [c] = await addTodos('Three')
  await worker!.request('todos.update', { id: b.id, wait: { by: c.id } })
  await worker!.request('todos.update', { id: a.id, status: 'done' })
  await worker!.request('todos.update', { id: c.id, status: 'done' })
  await pause()
  assert.equal(creates(), 0)
})

test('a blocker dragged to Done starts what waits for it', async () => {
  const [a] = await waiting()
  await worker!.request('todos.move', { id: a.id, status: 'done' })
  await until(() => creates() === 1, 'the start')
})

test('start-after takes the blocker’s newest branch', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  const held = (await worker!.request('todos.update', { id: b.id, wait: { by: a.id } })) as Todo
  await worker!.deactivate()
  const on = (branch: string, at: number) => ({ workspaceId: branch, workspace: branch, branch, agent: 'claude', terminalId: null, sessionId: null, state: null, at, startedAt: at })
  WORKSPACES.workspaces.push({ ...WORKSPACES.workspaces[0], id: 'wt2', name: 'fix', branch: 'fix' })
  try {
    await mount({ todos: [{ ...a, sessions: [on('fix', 2), on('main', 1)] }, held] })
    await worker!.request('queue.after', { id: b.id, agent: 'claude' })
    await worker!.request('todos.update', { id: a.id, status: 'done' })
    await until(() => creates() === 1, 'the start')
    assert.match(JSON.stringify(worker!.host.callsOf('workspace.create')[0]), /"fix"/)
  } finally {
    WORKSPACES.workspaces.pop()
  }
})

test('a usage limit pauses the queue and, switched on, stores when it resumes', async () => {
  refuse = false
  agents = {}
  await mount({}, true, { 'queue.resume': true })
  const todos = await addTodos('One', 'Two', 'Three')
  for (const t of todos) await worker!.request('queue.add', { id: t.id, agent: 'claude' })
  await worker!.request('queue.start', {})
  await until(() => creates() === 2, 'two agents')
  agents.term_1 = 'done'
  const state = { state: 'done' as const, stateStartedAt: 1, outcome: 'failure' as const }
  await worker!.emit('agent.status.changed', { workspaceId: 'wt_1', paneKey: 'p', terminalId: 'term_1', state: 'done', receivedAt: 1, mainAgent: state })
  await until(() => !queue().on, 'the pause')
  assert.equal(queue().why, 'an agent hit its usage limit')
  await until(() => typeof worker!.host.data().storage['queue.resume'] === 'number', 'the planned resume')
  await worker!.request('queue.pause', {})
  assert.equal(worker!.host.data().storage['queue.resume'], null)
})

test('a to-do an agent claims, or needs you on, leaves the queue', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  for (const todo of [a, b]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('todos.claim', { id: a.id, workspace: 'wt1', terminal: 'term_me' })
  assert.deepEqual(queue().items.map((i) => i.id), [b.id])
  await worker!.request('todos.amend', { id: b.id, append: 'Needs you: the key', status: 'review' })
  assert.deepEqual(queue().items, [])
})

test('a restart after the blocker was ticked, before the queue heard of it, says the to-do can start', async () => {
  const row = (id: string, ref: string, status: string) => ({ id, ref, title: id, status, priority: null, tags: [], description: '', notes: '', links: [], sessions: [], project: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null })
  const saved = { on: false, why: null, limit: 2, started: 0, items: [], active: [], after: [{ id: 'later', agent: 'claude', by: 'blocker' }] }
  await mount({ todos: [row('blocker', 'K-1', 'done'), row('later', 'K-2', 'ready')], [QUEUE_KEY]: saved })
  await until(() => worker!.host.callsOf('notifications.show').length === 1, 'the notice')
  assert.match((worker!.host.callsOf('notifications.show')[0] as { body: string }).body, /no longer waits and can be started/)
  assert.deepEqual(queue().after, [])
  assert.equal(creates(), 0)
})

/** Holds every launch until the returned function is called; a test that fails first lets go by itself. */
function hold(): () => void {
  let release = (): void => undefined
  held = new Promise((resolve) => (release = () => resolve()))
  const late = setTimeout(() => release(), 5000)
  return () => {
    held = null
    clearTimeout(late)
    release()
  }
}

test('a Start while the queue launches the same to-do is refused: one agent', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  const release = hold()
  await worker!.request('queue.start', {})
  await until(() => creates() === 1, 'the queue’s launch')
  const manual = worker!.request('todos.start', { id: a.id, agent: 'claude', workspaceId: 'wt1' })
  await assert.rejects(manual, /already starting/)
  release()
  assert.equal(worker!.host.callsOf('agent.launch').length, 0)
})

test('the queue starts nothing on a to-do whose Start is in flight', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a] = await addTodos('One')
  await worker!.request('queue.add', { id: a.id, agent: 'claude' })
  const release = hold()
  const manual = worker!.request('todos.start', { id: a.id, agent: 'claude', workspaceId: 'wt1' })
  await until(() => worker!.host.callsOf('agent.launch').length === 1, 'your Start')
  await worker!.request('queue.start', {})
  await pause()
  assert.equal(creates(), 0)
  release()
  await manual
  await pause()
  assert.equal(creates(), 0)
  assert.equal(queue().items.length, 0)
})

/** A to-do as stored, in the project the queue makes worktrees of. */
const saved = (over: Record<string, unknown>): Record<string, unknown> => ({
  id: 'a1', ref: 'K-1', title: 'One', status: 'ready', priority: null, tags: [], description: '', notes: '', links: [], sessions: [], project: 'web', codeFolder: CODE, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null, ...over
})
const sessionOf = (state: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ workspaceId: 'wt1', workspace: 'web', branch: 'main', agent: 'claude', terminalId: 'term_9', sessionId: 's9', state, at: 1, startedAt: 1, ...over })
const savedQueue = (over: Partial<Queue>): Record<string, unknown> => ({ [QUEUE_KEY]: { on: false, why: null, limit: 2, started: 0, items: [], active: [], after: [], ...over } })
const kids = [saved({ id: 'p', ref: 'K-1', title: 'Parent' }), saved({ id: 's1', ref: 'K-2', title: 'Step 1', status: 'backlog', parentId: 'p' })]

test('the queue starts nothing on a step a run is starting an agent on, also once that run was stopped', async () => {
  refuse = false
  agents = {}
  await mount({ todos: kids })
  await worker!.request('queue.add', { id: 's1', agent: 'claude' })
  const release = hold()
  const running = worker!.request('runs.start', { id: 'p', workspaceId: 'wt1', agent: 'claude' })
  await until(() => worker!.host.callsOf('agent.launch').length === 1, 'the run’s launch')
  // Awaited after the release: the mock's `request` resolves only once every host call has.
  const starting = worker!.request('queue.start', {})
  await pause()
  const during = creates()
  const stopping = worker!.request('runs.stop', { id: 'p' })
  await pause()
  const after = creates()
  release()
  await Promise.all([running, starting, stopping])
  assert.deepEqual([during, after], [0, 0])
  await pause()
  assert.equal(creates(), 0)
  assert.deepEqual(queue().items, [])
})

test('a claim from a terminal Orca does not know takes the to-do out of the queue; another status does not', async () => {
  refuse = false
  agents = {}
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  for (const todo of [a, b]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('todos.update', { id: a.id, status: 'doing' }, { panel: 'orca-cli' })
  await worker!.request('todos.update', { id: b.id, status: 'ready' }, { panel: 'orca-cli' })
  assert.deepEqual(queue().items.map((i) => i.id), [b.id])
})

test('stopping an agent frees its slot at once for the next', async () => {
  refuse = false
  agents = {}
  await mount({}, true, {}, { 'terminal.close': () => ({ closed: true }) })
  const [a, b] = await addTodos('One', 'Two')
  for (const todo of [a, b]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('queue.start', { limit: 1 })
  await until(() => queue().active[0]?.terminalId === 'term_1', 'the first')
  await worker!.request('todos.stopSession', { id: a.id, key: 'term_1' })
  delete agents.term_1
  await until(() => creates() === 2, 'the second')
  assert.deepEqual(queue().active.map((x) => x.id), [b.id])
})

test('stopping an agent two to-dos share ends its turn on both, and frees the slot the other one holds', async () => {
  agents = { term_9: 'working' }
  const active = { id: 'b1', agent: 'claude', workspaceId: 'wt1', terminalId: 'term_9', since: Date.now(), worked: true, quiet: null }
  const both = [saved({ status: 'doing', sessions: [sessionOf('working')] }), saved({ id: 'b1', ref: 'K-2', status: 'doing', sessions: [sessionOf('working')] })]
  await mount({ todos: both, ...savedQueue({ started: 1, active: [active] }) }, true, {}, { 'terminal.close': () => ({ closed: true }) })
  await worker!.request('todos.stopSession', { id: 'a1', key: 'term_9' })
  const all = (await worker!.request('todos.list', { filter: 'all' })) as Todo[]
  const other = all.find((t) => t.id === 'b1')!
  assert.deepEqual([other.status, other.sessions.map((s) => s.state)], ['doing', ['done']])
  assert.deepEqual(all.find((t) => t.id === 'a1')!.sessions, [])
  assert.deepEqual(queue().active, [])
})

test('a reply to a queued to-do’s own agent takes it out of the queue', async () => {
  agents = { term_9: 'done' }
  await mount({ todos: [saved({ status: 'review', sessions: [sessionOf('done')] })], ...savedQueue({ items: [{ id: 'a1', agent: 'codex' }] }) }, true, {}, { 'terminal.sendText': { accepted: true }, 'terminal.focus': {} })
  await worker!.request('todos.reply', { id: 'a1', text: 'use the other one' })
  assert.deepEqual(queue().items, [])
})

test('a queued to-do whose session is being resumed gets no second agent, and leaves the queue', async () => {
  refuse = false
  agents = {}
  let resume = (): void => undefined
  const resuming = new Promise<void>((resolve) => (resume = resolve))
  await mount({ todos: [saved({ sessions: [sessionOf('done')] })], ...savedQueue({ items: [{ id: 'a1', agent: 'codex' }] }) }, true, {}, {
    'terminal.focus': { focused: false },
    'agent.resume': async () => {
      await resuming
      return { terminalId: 'resumed_1', started: true }
    }
  })
  const opening = worker!.request('sessions.open', { id: 'a1', key: 'term_9' })
  await until(() => worker!.host.callsOf('agent.resume').length === 1, 'the resume')
  // Awaited after the resume: the mock's `request` resolves only once every host call has.
  const starting = worker!.request('queue.start', {})
  await pause()
  const during = creates()
  resume()
  await Promise.all([opening, starting])
  await pause()
  assert.deepEqual([during, creates()], [0, 0])
  assert.deepEqual(queue().items, [])
})

test('a queued to-do that is being sent to a running agent gets no second agent, and leaves the queue', async () => {
  refuse = false
  agents = { term_5: 'done' }
  let paste = (): void => undefined
  const pasting = new Promise<void>((resolve) => (paste = resolve))
  await mount({ todos: [saved({})], ...savedQueue({ items: [{ id: 'a1', agent: 'codex' }] }) }, true, {}, {
    'terminal.focus': { focused: true },
    'terminal.sendText': async () => {
      await pasting
      return { accepted: true }
    }
  })
  const sending = worker!.request('todos.send', { id: 'a1', terminalId: 'term_5' })
  await until(() => worker!.host.callsOf('terminal.sendText').length === 1, 'the paste')
  // Awaited after the paste: the mock's `request` resolves only once every host call has.
  const starting = worker!.request('queue.start', {})
  await pause()
  const during = creates()
  paste()
  await Promise.all([sending, starting])
  await pause()
  assert.deepEqual([during, creates()], [0, 0])
  assert.deepEqual(queue().items, [])
})

test('typing in the terminal of a queued to-do’s finished agent takes it out of the queue; one at work all along stays queued', async () => {
  agents = {}
  const busy = saved({ id: 'b1', ref: 'K-2', status: 'doing', sessions: [sessionOf('working', { terminalId: 'term_8', sessionId: 's8' })] })
  const items = [{ id: 'a1', agent: 'codex' }, { id: 'b1', agent: 'codex' }]
  await mount({ todos: [saved({ status: 'review', sessions: [sessionOf('done')] }), busy], ...savedQueue({ items }) })
  for (const terminalId of ['term_9', 'term_8'])
    await worker!.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId, state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  assert.deepEqual(queue().items.map((i) => i.id), ['b1'])
})

test('an agent sent another to-do leaves the queued one it finished before in the queue', async () => {
  agents = { term_9: 'done' }
  const other = saved({ id: 'b1', ref: 'K-2', status: 'ready', sessions: [] })
  await mount({ todos: [saved({ status: 'review', sessions: [sessionOf('done')] }), other], ...savedQueue({ items: [{ id: 'a1', agent: 'codex' }] }) }, true, {}, {
    'terminal.focus': { focused: true },
    'terminal.sendText': { accepted: true }
  })
  await worker!.request('todos.send', { id: 'b1', terminalId: 'term_9' })
  // It asks for a permission on the way.
  for (const state of ['working', 'blocked', 'working'] as const) {
    await worker!.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_9', state, receivedAt: 1, mainAgent: { state, stateStartedAt: 1 } })
    assert.deepEqual(queue().items.map((i) => i.id), ['a1'], state)
  }
})

test('an agent whose workspace was removed leaves its slot to the next; one Orca only fails to list keeps it', async () => {
  refuse = false
  agents = {}
  workerModule.runTiming.graceMs = 40
  await mount()
  const [a, b] = await addTodos('One', 'Two')
  for (const todo of [a, b]) await worker!.request('queue.add', { id: todo.id, agent: 'claude' })
  await worker!.request('queue.start', { limit: 1 })
  await until(() => queue().active[0]?.terminalId === 'term_1', 'the first')
  worker!.host.respond('workspace.list', { ...WORKSPACES, workspaces: [...WORKSPACES.workspaces, { ...WORKSPACES.workspaces[0], id: 'wt_1' }] })
  worker!.host.respond('agents.list', () => {
    throw hostError('action_failed', 'no such workspace')
  })
  await pause()
  assert.equal(creates(), 1, 'its workspace is still there')
  worker!.host.respond('workspace.list', { ...WORKSPACES, truncated: true })
  await pause()
  assert.equal(creates(), 1, 'the list does not show all of them')
  worker!.host.respond('workspace.list', WORKSPACES)
  await until(() => creates() === 2, 'the second')
})

test('a queued to-do whose blocker’s worktree is gone starts from the project’s own branch', async () => {
  refuse = false
  agents = {}
  await mount({ todos: [saved({})], ...savedQueue({ items: [{ id: 'a1', agent: 'claude', base: 'fix' }] }) })
  await worker!.request('queue.start', {})
  await until(() => creates() === 1, 'the start')
  assert.ok(!JSON.stringify(worker!.host.callsOf('workspace.create')[0]).includes('"fix"'))
})

test('a branch of the same name in another project is not the blocker’s', async () => {
  refuse = false
  agents = {}
  const [mine] = WORKSPACES.workspaces
  const based = async (projectId: string): Promise<boolean> => {
    await mount({ todos: [saved({})], ...savedQueue({ items: [{ id: 'a1', agent: 'claude', base: 'fix' }] }) }, true, {}, {
      'workspace.list': { workspaces: [mine, { ...mine, id: 'other', projectId, path: 'Q:\\Code\\other', branch: 'fix' }], truncated: false }
    })
    await worker!.request('queue.start', {})
    await until(() => creates() === 1, 'the start')
    const said = JSON.stringify(worker!.host.callsOf('workspace.create')[0]).includes('"fix"')
    await worker!.deactivate()
    return said
  }
  assert.deepEqual([await based('p2'), await based('p1')], [false, true])
})

test('an agent resumed in a new terminal keeps its slot in the queue', async () => {
  refuse = false
  agents = {}
  const session = { workspaceId: 'wt1', workspace: 'web', branch: 'main', agent: 'claude', terminalId: 'term_9', sessionId: 's9', state: 'working', at: Date.now(), startedAt: Date.now() }
  const todo = { id: 'a1', ref: 'K-1', title: 'One', status: 'doing', priority: null, tags: [], description: '', notes: '', links: [], sessions: [session], project: 'web', order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null }
  const active = { id: 'a1', agent: 'claude', workspaceId: 'wt1', terminalId: 'term_9', since: Date.now(), worked: true, quiet: null }
  await mount({ todos: [todo], [QUEUE_KEY]: { on: false, why: null, limit: 2, started: 1, items: [], active: [active], after: [] } }, true, {}, {
    'terminal.focus': (p: { terminalId: string }) => ({ focused: p.terminalId !== 'term_9' }),
    'agent.resume': () => ({ terminalId: 'resumed_1', started: true })
  })
  assert.deepEqual(await worker!.request('sessions.open', { id: 'a1', key: sessionKey(session as never) }), { how: 'resumed' })
  assert.deepEqual(queue().active.map((a) => a.terminalId), ['resumed_1'])
})
