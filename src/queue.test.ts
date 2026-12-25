import { afterEach, assert, test } from 'orca/testing'
import type { Todo } from './model'
import { createQueue, type QueueDeps } from './queue'
import { emptyQueue, QUEUE_STARTS_MAX, type Queue } from './queue-state'

const realNow = Date.now
const HOUR = 3_600_000
const MIN = 60_000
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

const makeTodo = (id: string): Todo => ({ id, ref: id.toUpperCase(), title: id, notes: '', status: 'ready', sessions: [] }) as unknown as Todo

function setup(ids: string[]) {
  Date.now = () => realNow() + skew
  const env = {
    todos: ids.map(makeTodo),
    queue: emptyQueue() as Queue,
    resumeAt: null as number | null,
    on: true,
    launched: [] as string[],
    notices: [] as string[],
    liveAgents: new Map<string, 'working' | 'done'>()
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
    refusal: async () => null,
    launch: async (t) => {
      env.launched.push(t.id)
      const terminalId = `term_${env.launched.length}`
      t.sessions = [{ terminalId, workspaceId: 'w', state: 'working', startedAt: Date.now() }] as unknown as Todo['sessions']
      env.liveAgents.set(terminalId, 'working')
      return { workspaceId: 'w', terminalId }
    },
    agents: async () => [...env.liveAgents.entries()].map(([terminalId, state]) => ({ terminalId, state })),
    checking: () => false,
    held: () => false,
    notify: async (body) => void env.notices.push(body),
    log: () => undefined,
    timing: { ms: 10, graceMs: 300_000, quietMs: 30_000 }
  }
  const queue = createQueue(deps)
  stops.push(queue.stop)
  return { env, queue }
}

test('a worked agent whose terminal closes after reporting done frees its slot immediately without waiting for graceMs', async () => {
  const { env, queue } = setup(['a', 'b'])
  await queue.add('a', 'claude')
  await queue.add('b', 'claude')
  await queue.start(1)
  await until(() => env.launched.length === 1 && env.queue.active[0]?.worked === true, 'first agent worked')

  env.todos[0].status = 'done'
  env.liveAgents.delete('term_1')

  await until(() => env.launched.length === 2, 'second item launches promptly')
  assert.deepEqual(env.launched, ['a', 'b'])
  assert.deepEqual(env.notices, [])
})

test('a worked agent whose terminal closes without reporting frees its slot immediately without waiting for graceMs or quietMs', async () => {
  const { env, queue } = setup(['a', 'b'])
  await queue.add('a', 'claude')
  await queue.add('b', 'claude')
  await queue.start(1)
  await until(() => env.launched.length === 1 && env.queue.active[0]?.worked === true, 'first agent worked')

  env.liveAgents.delete('term_1')

  await until(() => env.launched.length === 2, 'second item launches promptly on unreported terminal close')
  assert.deepEqual(env.launched, ['a', 'b'])
  assert.ok(env.notices.some((n) => n.includes('finished without reporting done')), env.notices.join('\n'))
})

test('no phantom auto-resume is scheduled when QUEUE_STARTS_MAX has already been reached', async () => {
  const ids = Array.from({ length: QUEUE_STARTS_MAX + 1 }, (_, i) => `t${i + 1}`)
  const { env, queue } = setup(ids)
  for (const id of ids) await queue.add(id, 'claude')
  await queue.start(1)

  for (let i = 0; i < QUEUE_STARTS_MAX - 1; i++) {
    await until(() => env.launched.length === i + 1 && env.queue.active[0]?.worked === true, `item ${i + 1} worked`)
    env.todos[i].status = 'done'
    env.liveAgents.delete(`term_${i + 1}`)
  }

  await until(() => env.launched.length === QUEUE_STARTS_MAX && env.queue.started === QUEUE_STARTS_MAX && env.queue.active.length === 1, '8th item active')
  assert.equal(env.queue.items.length, 1, '9th item is still waiting')
  assert.equal(env.queue.on, true)

  const eighth = env.todos[QUEUE_STARTS_MAX - 1]
  Object.assign(eighth.sessions[0], { state: 'done', stopped: { limit: true, resetsAt: Date.now() + HOUR } })
  env.liveAgents.set(`term_${QUEUE_STARTS_MAX}`, 'done')

  await until(() => !env.queue.on, 'queue paused on usage limit')
  await sleep(60)
  assert.equal(env.resumeAt, null, 'no phantom resume scheduled at start cap')

  skew += HOUR + 3 * MIN
  await sleep(80)
  assert.equal(env.queue.on, false)
  assert.equal(env.launched.length, QUEUE_STARTS_MAX)
  assert.equal(env.resumeAt, null)
})
