// Resume after a usage limit (queue.ts): it starts agents with no press, so every doubt must end in no resume.
import { afterEach, assert, test } from 'orca/testing'
import type { Todo } from './model'
import { createQueue, type QueueDeps } from './queue'
import { emptyQueue, type Queue } from './queue-state'
import { queueHtml, settingsHtml } from './ui/view'

const realNow = Date.now
const HOUR = 3_600_000
const MIN = 60_000
/** The clock the queue reads: the real one, moved by `skew`. */
let skew = 0
let stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops) stop()
  stops = []
  skew = 0
  Date.now = realNow
})

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
async function until(done: () => boolean, what: string): Promise<void> {
  const deadline = realNow() + 3000
  while (!done()) {
    if (realNow() > deadline) assert.fail(`timed out waiting for ${what}`)
    await sleep(10)
  }
}

const todo = (id: string): Todo => ({ id, ref: id.toUpperCase(), title: id, notes: '', status: 'todo', sessions: [] }) as unknown as Todo

function setup(ids: string[], kept: unknown = null) {
  Date.now = () => realNow() + skew
  const env = {
    todos: ids.map(todo),
    queue: emptyQueue() as Queue,
    resumeAt: kept as number | null,
    on: true,
    refusal: null as string | null,
    launched: [] as string[],
    notices: [] as string[],
    /** What the next launch fails with. */
    fail: false
  }
  let chain: Promise<unknown> = Promise.resolve()
  const deps: QueueDeps = {
    serial: (fn) => {
      const run = chain.then(fn)
      chain = run.catch(() => undefined)
      return run
    },
    load: async () => env.todos,
    read: async () => env.queue,
    write: async (q) => void (env.queue = structuredClone(q)),
    resumeOn: async () => env.on,
    readResume: async () => env.resumeAt,
    writeResume: async (at) => void (env.resumeAt = at),
    refusal: async () => env.refusal,
    launch: async (t) => {
      if (env.fail) throw new Error('no such agent')
      env.launched.push(t.id)
      const terminalId = `term_${env.launched.length}`
      t.sessions = [{ terminalId, workspaceId: 'w', state: 'working', startedAt: Date.now() }] as unknown as Todo['sessions']
      return { workspaceId: 'w', terminalId }
    },
    agents: async () => env.todos.flatMap((t) => t.sessions.map((s) => ({ terminalId: s.terminalId!, state: s.state }))) as never,
    checking: () => false,
    held: () => false,
    notify: async (body) => void env.notices.push(body),
    log: () => undefined,
    timing: { ms: 10, graceMs: 300_000, quietMs: 30_000 }
  }
  const queue = createQueue(deps)
  stops.push(queue.stop)
  return { env, queue, deps }
}

/** The agent on `id` fails at the usage limit; `resetsIn` null: no time could be read. */
function hit(env: ReturnType<typeof setup>['env'], id: string, resetsIn: number | null, limit = true): void {
  const session = env.todos.find((t) => t.id === id)!.sessions[0]
  Object.assign(session, { state: 'done', stopped: { limit, ...(resetsIn === null ? {} : { resetsAt: Date.now() + resetsIn }) } })
}

/** `a` and `b` at work, `c` and `d` waiting. */
async function running(on = true, ids = ['a', 'b', 'c', 'd']) {
  const made = setup(ids)
  made.env.on = on
  for (const id of ids) await made.queue.add(id, 'claude')
  await made.queue.start(undefined)
  await until(() => made.env.launched.length === 2, 'two agents')
  return made
}
async function limited(resetsIn: number | null = HOUR, on = true) {
  const made = await running(on)
  hit(made.env, 'a', resetsIn)
  await until(() => !made.env.queue.on, 'the pause')
  await sleep(60)
  return made
}
/** Moves the clock in steps the queue sees as time passing. */
async function pass(ms: number): Promise<void> {
  skew += ms
  await sleep(80)
}

test('off by default: a usage limit pauses and nothing resumes', async () => {
  const { env } = await limited(HOUR, false)
  assert.equal(env.resumeAt, null)
  await pass(HOUR + 3 * MIN)
  assert.equal(env.queue.on, false)
  assert.equal(env.launched.length, 2)
})

test('resumes once after the reset, with a notice and the count of agents kept', async () => {
  const { env } = await limited()
  assert.ok(Math.abs(env.resumeAt! - (Date.now() + HOUR + 2 * MIN)) < 5000)
  await pass(HOUR)
  assert.equal(env.launched.length, 2)
  await pass(3 * MIN)
  await until(() => env.launched.length === 3, 'the resume')
  assert.equal(env.launched[2], 'c')
  assert.equal(env.queue.started, 3)
  assert.equal(env.resumeAt, null)
  assert.ok(env.notices.includes('The usage limit reset: the queue resumed'))

  // A second limit right after does not resume again, until you press Start.
  hit(env, 'c', HOUR)
  await until(() => !env.queue.on, 'the second pause')
  await sleep(60)
  assert.equal(env.resumeAt, null)
  await pass(HOUR + 3 * MIN)
  assert.equal(env.queue.on, false)
})

const never = async (env: ReturnType<typeof setup>['env'], after = HOUR + 3 * MIN): Promise<void> => {
  const before = env.launched.length
  await pass(after)
  assert.equal(env.queue.on, false)
  assert.equal(env.launched.length, before)
  assert.equal(env.resumeAt, null)
}

test('no time read, a time gone by, or one far away: no resume', async () => {
  for (const resetsIn of [null, -MIN, 0, 7 * HOUR, 72 * HOUR]) {
    const { env, queue } = await limited(resetsIn)
    assert.equal(env.resumeAt, null, `${resetsIn}`)
    await never(env, 80 * HOUR)
    queue.stop()
  }
})

test('two agents with different reset times: the latest counts', async () => {
  const { env } = await limited(HOUR)
  hit(env, 'b', 3 * HOUR)
  await sleep(80)
  assert.ok(Math.abs(env.resumeAt! - (Date.now() + 3 * HOUR + 2 * MIN)) < 5000)
  await pass(HOUR + 3 * MIN)
  assert.equal(env.queue.on, false)
  await pass(2 * HOUR)
  await until(() => env.queue.on, 'the resume')
})

test('a second agent with no time, or a far one, drops the resume', async () => {
  for (const resetsIn of [null, 30 * HOUR]) {
    const { env, queue } = await limited(HOUR)
    hit(env, 'b', resetsIn)
    await sleep(80)
    await never(env)
    queue.stop()
  }
})

test('your Pause cancels it, and so does Start', async () => {
  const paused = await limited()
  await paused.queue.pause()
  assert.equal(paused.env.resumeAt, null)
  assert.equal(paused.env.queue.why, 'you paused it')
  await never(paused.env)
  paused.queue.stop()

  const started = await limited()
  await started.queue.start(undefined)
  assert.equal(started.env.resumeAt, null)
})

test('a limit on an agent after your Pause, or an error that is no limit, sets no resume', async () => {
  const paused = await running()
  await paused.queue.pause()
  hit(paused.env, 'a', HOUR)
  await sleep(80)
  await never(paused.env)
  paused.queue.stop()

  const error = await running()
  hit(error.env, 'a', HOUR, false)
  await sleep(80)
  assert.equal(error.env.resumeAt, null)
})

test('switching the setting off while waiting cancels it, for good', async () => {
  const { env, queue } = await limited()
  env.on = false
  await queue.dropResume()
  assert.equal(env.resumeAt, null)
  env.on = true
  await never(env)
})

test('the setting is read again at the time', async () => {
  const { env } = await limited()
  env.on = false
  await never(env)
})

test('an emptied queue drops it, and adding again does not bring it back', async () => {
  const { env, queue } = await limited()
  await queue.remove('c')
  await queue.remove('d')
  assert.equal(env.resumeAt, null)
  env.todos.push(todo('e'))
  await queue.add('e', 'claude')
  await never(env)
})

test('the limited session cleared or gone: no resume', async () => {
  for (const clear of [(t: Todo) => delete t.sessions[0].stopped, (t: Todo) => (t.sessions = [])]) {
    const { env, queue } = await limited()
    clear(env.todos[0])
    await sleep(80)
    await never(env)
    queue.stop()
  }
})

test('another agent started on a waiting to-do meanwhile: no resume', async () => {
  const { env } = await limited()
  env.todos[2].sessions = [{ terminalId: 'yours', workspaceId: 'w', state: 'working', startedAt: Date.now() }] as unknown as Todo['sessions']
  await never(env)
})

test('a refusal at the time, or the 8 agents used up: no resume', async () => {
  const { env } = await limited()
  env.refusal = 'turn on Agent reports in Settings'
  await never(env)
})

test('asleep through the reset, or the clock set back: no resume', async () => {
  const slept = await limited()
  await never(slept.env, 5 * HOUR)
  slept.queue.stop()

  const back = await limited()
  await pass(-2 * HOUR)
  assert.equal(back.env.resumeAt, null)
  await never(back.env, 3 * HOUR + 3 * MIN)
})

test('a restart forgets it', async () => {
  const { env, queue } = setup(['a'], Date.now() + HOUR)
  env.queue = { ...emptyQueue(), why: 'an agent hit its usage limit', items: [{ id: 'a', agent: 'claude' }] }
  await queue.restore()
  assert.equal(env.resumeAt, null)
  await never(env)
})

test('the paused line says when it resumes, with a way to cancel', () => {
  const queue: Queue = { ...emptyQueue(), why: 'an agent hit its usage limit', items: [{ id: 'a', agent: 'claude' }] }
  const at = Date.now() + HOUR
  const html = queueHtml(queue, [todo('a')], undefined, at)
  assert.match(html, /Paused: an agent hit its usage limit\. Resumes at \d/)
  assert.match(html, /data-action="queue-pause"[^>]*>Don’t resume</)
  assert.match(html, /data-action="queue-start"/)
  for (const other of [queueHtml(queue, [todo('a')]), queueHtml(queue, [todo('a')], undefined, Date.now() - HOUR), queueHtml({ ...queue, why: 'you paused it' }, [todo('a')], undefined, at)])
    assert.equal(/Resumes|resume/.test(other), false)
})

test('Settings has the switch, off unless turned on', () => {
  const at = (resume?: boolean): string => settingsHtml({ notes: true, projects: 0, resume } as Parameters<typeof settingsHtml>[0], '')
  assert.match(at(), /aria-checked="false" aria-labelledby="s-resume" data-action="set-resume"/)
  assert.match(at(true), /aria-checked="true" aria-labelledby="s-resume"/)
})

test('a storage read that fails once is tried again', async () => {
  const { env, queue, deps } = setup(['a'])
  let reads = 0
  deps.read = async () => {
    if (++reads === 1) throw new Error('storage read failed')
    return env.queue
  }
  await assert.rejects(queue.add('a', 'claude'), /storage read failed/)
  await queue.add('a', 'claude')
  assert.equal(env.queue.items.length, 1)
})

test('a restart whose first read failed still leaves the queue paused', async () => {
  const { env, queue, deps } = setup(['a'])
  env.queue = { ...emptyQueue(), on: true, items: [{ id: 'a', agent: 'claude' }] }
  let reads = 0
  deps.read = async () => {
    if (++reads === 1) throw new Error('storage read failed')
    return env.queue
  }
  await assert.rejects(queue.restore(), /storage read failed/)
  await queue.add('a', 'claude')
  assert.equal(env.queue.on, false)
  assert.equal(env.queue.why, 'Dandori or Orca restarted')
})

test('a write that fails before a launch puts the to-do back, so it still starts', async () => {
  const { env, queue, deps } = setup(['a', 'b'])
  const write = deps.write
  let failed = false
  deps.write = async (q) => {
    if (!failed && q.active.length) {
      failed = true
      throw new Error('storage full')
    }
    await write(q)
  }
  for (const id of ['a', 'b']) await queue.add(id, 'claude')
  await queue.start(1)
  await until(() => env.launched.length === 1, 'the launch after the failed write')
  assert.deepEqual(env.launched, ['a'])
  assert.deepEqual(env.queue.items.map((i) => i.id), ['b'])
  assert.equal(env.queue.started, 1)
})

test('a write that fails after a launch keeps the agent tracked: no second one', async () => {
  const { env, queue, deps } = setup(['a'])
  const { write, launch } = deps
  let fail = false
  deps.launch = async (...args) => {
    const made = await launch(...args)
    fail = true
    return made
  }
  deps.write = async (q) => {
    if (fail) {
      fail = false
      throw new Error('storage full')
    }
    await write(q)
  }
  await queue.add('a', 'claude')
  await queue.start(1)
  await until(() => env.queue.active[0]?.terminalId === 'term_1', 'the agent stored')
  await queue.start(1)
  await sleep(50)
  assert.deepEqual(env.launched, ['a'])
  assert.ok(!env.notices.some((n) => n.includes('no agent started')), env.notices.join(' | '))
})

test('a launch refused because your own Start got in first leaves the queue on', async () => {
  const { env, queue, deps } = setup(['a', 'b'])
  const launch = deps.launch
  let yours = false
  deps.held = (id) => yours && id === 'a'
  deps.launch = async (t, agent) => {
    if (t.id !== 'a') return launch(t, agent)
    yours = true
    throw new Error('an agent for this to-do is already starting')
  }
  for (const id of ['a', 'b']) await queue.add(id, 'claude')
  await queue.start(1)
  await until(() => env.launched.includes('b'), 'the next to-do')
  assert.equal(env.queue.on, true)
  assert.deepEqual(env.queue.items.map((i) => i.id), ['a'])
  assert.equal(env.queue.started, 1)
})

test('a to-do deleted while its agent starts is not put back, and the queue goes on', async () => {
  const { env, queue, deps } = setup(['a', 'b'])
  const launch = deps.launch
  deps.launch = async (t, agent) => {
    if (t.id !== 'a') return launch(t, agent)
    env.todos = env.todos.filter((x) => x.id !== 'a')
    throw new Error('no to-do with id a')
  }
  for (const id of ['a', 'b']) await queue.add(id, 'claude')
  await queue.start(1)
  await until(() => env.launched.includes('b'), 'the next to-do')
  assert.equal(env.queue.on, true)
  assert.deepEqual(env.queue.items, [])
  assert.deepEqual(env.queue.active.map((a) => a.id), ['b'])
  assert.equal(env.queue.started, 1, 'the one that never started is not counted')
  assert.ok(env.notices.some((n) => /A was deleted while its agent was starting.*worktree/.test(n)), env.notices.join(' | '))
})
