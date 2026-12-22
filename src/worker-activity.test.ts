import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Entry } from './activity'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
})

const VALUE_BYTES = 262_144
const todo = (id: string, over: Partial<Todo> = {}): Todo => ({
  id, ref: `K-${id}`, title: `To-do ${id}`, status: 'ready', priority: null, tags: [], description: '', notes: '', links: [], sessions: [],
  project: null, parentId: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...over
})
const running = { workspaceId: 'wt1', workspace: 'web', branch: null, agent: 'claude', terminalId: 'term_1', sessionId: null, state: 'working' as const, at: 1, startedAt: Date.now() - 60_000 }
const finished = { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_1', state: 'done', receivedAt: 1 } as const

/** A worker over a store of our own, which refuses what Orca refuses: a value past 256 KB. `write` runs after each write. */
async function mount(start: Record<string, unknown>, write: (key: string) => void = () => undefined): Promise<Map<string, unknown>> {
  const store = new Map(Object.entries(start))
  const results = {
    'workspace.list': { workspaces: [{ id: 'wt1', name: 'web', kind: 'worktree', path: '/w/web', branch: 'feat', project: 'web', isActive: true, hostId: null }], truncated: false },
    'storage.get': ({ key }: { key: string }) => ({ value: structuredClone(store.get(key) ?? null) }),
    'storage.set': ({ key, value }: { key: string; value: unknown }) => {
      if (new TextEncoder().encode(JSON.stringify(value)).length > VALUE_BYTES) throw new Error('value exceeds 262144 bytes')
      store.set(key, structuredClone(value))
      write(key)
      return { ok: true }
    },
    'storage.delete': ({ key }: { key: string }) => (store.delete(key), { ok: true }),
    'storage.keys': () => ({ keys: [...store.keys()] })
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results }) })
  return store
}
type Log = { entries: Entry[]; estimate?: number; spent?: number }
const log = (id: string): Promise<Log> => worker!.request('todos.activity', { id }) as Promise<Log>

test('the Activity log goes on past 256 KB, and so does the agent time', async () => {
  const todos = Array.from({ length: 400 }, (_, i) => todo(`t${i}`, i ? {} : { status: 'doing', sessions: [running] }))
  const activity = Object.fromEntries(todos.map((t) => [t.id, Array.from({ length: 15 }, (_, i) => ({ at: i + 1, what: `Priority: Medium → ${'High'.padEnd(20, '.')}` }))]))
  // As it was stored while it still fitted: a plain value just under the limit.
  const size = (): number => new TextEncoder().encode(JSON.stringify(activity)).length
  for (const t of [...todos].reverse()) if (size() > VALUE_BYTES - 300) delete activity[t.id]
  assert.ok(size() > VALUE_BYTES - 1500)
  const store = await mount({ todos, activity })
  for (const t of todos.slice(-3)) await worker!.request('todos.update', { id: t.id, title: `${'y'.repeat(58)} ${t.id}`, tags: ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'cccccccccccccccccccccccccccccc'], priority: 'high', due: '2030-01-01' })
  await worker!.request('todos.update', { id: 't1', priority: 'high' })
  await worker!.emit('agent.status.changed', finished)
  assert.ok((store.get('activity') as { chunked?: number }).chunked, 'the log is past one value')
  assert.equal((await log('t1')).entries.at(-1)?.what, 'Priority: none → High')
  assert.equal((await log('t1')).entries.length, 16, 'the older entries are kept')
  const run = await log('t0')
  assert.equal(run.entries.at(-1)?.what, 'In progress → In review')
  assert.ok((run.spent ?? 0) >= 60_000, 'the finished run counts')
  await worker!.request('todos.estimate', { id: 't0', estimate: '2h' })
  assert.equal((await log('t0')).estimate, 120)
  assert.ok(!worker!.logs.some((l) => l.includes('activity log')), worker!.logs.join('\n'))
})

test('a log that cannot be written does not stop the agent time', async () => {
  const store = await mount({ todos: [todo('a', { status: 'doing', sessions: [running] })] }, (key) => {
    if (key === 'activity') throw new Error('disk trouble')
  })
  await worker!.emit('agent.status.changed', finished)
  assert.ok(((store.get('effort') as Record<string, { spent?: number }>)?.a?.spent ?? 0) >= 60_000)
  assert.ok(worker!.logs.some((l) => l.includes('Could not write the activity log: disk trouble')))
})

test('Activity asked for while a save is on its way holds that save', async () => {
  let asked: Promise<Log> | undefined
  await mount({ todos: [todo('a')] }, (key) => {
    if (key === 'todos') asked ??= log('a')
  })
  await worker!.request('todos.update', { id: 'a', status: 'doing' })
  assert.deepEqual((await asked)?.entries.map((e) => e.what), ['Ready → In progress'])
})
