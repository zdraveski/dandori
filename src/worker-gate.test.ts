import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { TEXT_MAX, type Todo } from './model'
import { inboxOf } from './reports'
import * as workerModule from './worker'

// The done gate (done-gate.ts) in the three ways an agent makes a to-do done. Every test uses a temp home.
let worker: TestWorker | undefined
let dir: string | undefined
let api: OrcaWorkerApi | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  api = undefined
  workerModule.reportInbox.home = null
  workerModule.reportInbox.ms = 5000
  workerModule.checkTiming.ms = 600_000
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const ID = 'install0000000a1'
const PASS = 'node -e "process.exit(0)"'
const SLOW = 'node -e "setTimeout(()=>{},700)"'
const OPEN = '- [x] done one\n- [ ] open two\n- [ ] open three'
const CLI = { panel: 'orca-cli' }

const base: Todo = {
  id: 'a1', ref: 'K-1', title: 'Fix login', status: 'doing', priority: null, tags: [], description: OPEN, notes: '', links: [], sessions: [],
  project: 'web', order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null
}

async function until(done: () => Promise<boolean>, ms = 8000): Promise<boolean> {
  const deadline = Date.now() + ms
  while (!(await done())) {
    if (Date.now() > deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return true
}
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const one = async (): Promise<Todo> => ((await worker!.request('todos.list', { filter: 'all' })) as Todo[])[0]
const needsLines = (t: Todo): string[] => t.notes.split('\n').filter((l) => l.startsWith('Needs you:'))

/** A worker whose one to-do is in project `web` (with `check`, run in the temp folder); returns the inbox path. The inbox is read every `inboxMs`. */
async function start(settings: Record<string, boolean>, over: Partial<Todo> = {}, check?: string, inboxMs = 30, wrap?: (orca: OrcaWorkerApi) => OrcaWorkerApi): Promise<string> {
  dir = await mkdtemp(`${tmpdir()}/dandori-gate-`)
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = inboxMs
  await mkdir(`${dir}/.dandori/${ID}`, { recursive: true })
  const projects = [{ name: 'web', color: 'blue', repo: null, folder: null, createdAt: 1, codeFolder: dir, ...(check ? { check } : {}) }]
  const storage = { todos: [{ ...base, ...over }], projects, 'reports.sent': true, 'reports.instance': ID, 'reports.todos': ['a1'] } as MockHostOptions['storage']
  const spy = {
    ...workerModule,
    default: (orca: OrcaWorkerApi) => {
      api = orca
      workerModule.default(wrap ? wrap(orca) : orca)
    }
  }
  worker = await mountWorker(spy, { host: mockHost({ settings: { 'reports.enabled': true, ...settings }, results: { 'workspace.list': { workspaces: [], truncated: false } } as never, storage }) })
  return inboxOf(dir, ID)
}

test('inbox done: off by default, an open checklist still ticks it done', async () => {
  const inbox = await start({})
  await writeFile(inbox, 'done K-1 finished\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
  assert.equal(needsLines(await one()).length, 0)
})

test('inbox done with the gate on and an item open goes to review with a Needs you line naming it', async () => {
  const inbox = await start({ 'reports.gate': true })
  await writeFile(inbox, 'done K-1 finished\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  const held = await one()
  assert.deepEqual(needsLines(held), ['Needs you: 2 checklist items still open: open two; open three'])
  assert.match(held.notes, /Reported done by agent: finished/)
  assert.equal(held.doneBy, undefined)
})

test('a second held done does not add a second Needs you line', async () => {
  const inbox = await start({ 'reports.gate': true })
  await writeFile(inbox, 'done K-1 finished\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  await writeFile(inbox, 'done K-1 finished\n')
  await pause(300)
  assert.equal(needsLines(await one()).length, 1)
  assert.equal((await one()).status, 'review')
})

test('the gate lets a done through when every item is checked, or there is no checklist', async () => {
  let inbox = await start({ 'reports.gate': true }, { description: '- [x] a\n- [x] b' })
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
  await worker!.deactivate()
  await rm(dir!, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  inbox = await start({ 'reports.gate': true }, { description: 'Just prose.' })
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
})

test('the gate does nothing while Agents check off items is off', async () => {
  const inbox = await start({ 'reports.gate': true, 'reports.tick': false })
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
})

test('a tick line in the same inbox lets the last open item through', async () => {
  const inbox = await start({ 'reports.gate': true }, { description: '- [ ] last one' })
  await writeFile(inbox, 'tick K-1 last one\ndone K-1\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
})

test('a done that waited for its check and passed goes to review when the gate holds it', async () => {
  const inbox = await start({ 'reports.gate': true }, {}, PASS)
  await writeFile(inbox, 'done K-1 fixed it\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  assert.deepEqual(needsLines(await one()), ['Needs you: 2 checklist items still open: open two; open three'])
})

test('a passing check with the gate off still ticks done, open items or not', async () => {
  const inbox = await start({}, {}, PASS)
  await writeFile(inbox, 'done K-1 fixed it\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
})

test('the agent CLI’s done with no check goes to review when the gate holds it, and says so', async () => {
  await start({ 'reports.gate': true, 'cli.enabled': true })
  const result = (await worker!.request('todos.update', { id: 'a1', status: 'done', by: 'Claude' }, CLI)) as Todo & { held?: boolean }
  assert.equal(result.held, true)
  assert.equal(result.status, 'review')
  const held = await one()
  assert.equal(held.status, 'review')
  assert.equal(held.doneBy, undefined)
  assert.deepEqual(needsLines(held), ['Needs you: 2 checklist items still open: open two; open three'])
  // Again: still one line.
  await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)
  assert.equal(needsLines(await one()).length, 1)
})

type Asked = Todo & { held?: boolean; checking?: boolean }
const ALL_CHECKED = '- [x] done one\n- [x] open two\n- [x] open three'

test('the agent CLI’s done reads the tick the agent wrote to its inbox a moment ago, so its last item does not hold it', async () => {
  // The inbox is read every 10 minutes here, the CLI’s requests every fraction of a second: the tick is not applied yet.
  const inbox = await start({ 'reports.gate': true, 'cli.enabled': true }, { description: '- [ ] last item' }, undefined, 600_000)
  await writeFile(inbox, 'tick K-1 last item\n')
  const result = (await worker!.request('todos.update', { id: 'a1', status: 'done', by: 'Claude' }, CLI)) as Asked
  assert.equal(result.held, undefined)
  assert.equal(result.status, 'done')
  assert.equal(result.doneBy, 'Claude')
  const after = await one()
  assert.equal(after.status, 'done')
  assert.equal(after.description, '- [x] last item')
  assert.equal(needsLines(after).length, 0)
})

test('the agent CLI’s done is still held when the inbox it reads first has no tick for the open item', async () => {
  const inbox = await start({ 'reports.gate': true, 'cli.enabled': true }, { description: '- [ ] one\n- [ ] two' }, undefined, 600_000)
  await writeFile(inbox, 'tick K-1 one\n')
  const result = (await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)) as Asked
  assert.equal(result.held, true)
  assert.equal(result.status, 'review')
  assert.deepEqual(needsLines(await one()), ['Needs you: 1 checklist item still open: two'])
})

test('the agent CLI’s done that checks off every open item in the same request is not held, and says so', async () => {
  await start({ 'reports.gate': true, 'cli.enabled': true })
  const result = (await worker!.request('todos.update', { id: 'a1', status: 'done', by: 'Claude', description: ALL_CHECKED }, CLI)) as Asked
  assert.equal(result.held, undefined)
  assert.equal(result.status, 'done')
  assert.equal(result.doneBy, 'Claude')
  const after = await one()
  assert.equal(after.status, 'done')
  assert.equal(after.doneBy, 'Claude')
  assert.equal(needsLines(after).length, 0)
})

test('the agent CLI’s done that checks off every open item in the same request still passes the project’s check', async () => {
  await start({ 'reports.gate': true, 'cli.enabled': true }, {}, SLOW)
  const asked = (await worker!.request('todos.update', { id: 'a1', status: 'done', by: 'Claude', description: ALL_CHECKED }, CLI)) as Asked
  assert.equal(asked.held, undefined)
  assert.equal(asked.checking, true)
  assert.equal((await one()).status, 'doing')
  assert.ok(await until(async () => (await one()).status === 'done'))
  assert.equal((await one()).doneBy, 'Claude')
  assert.equal(needsLines(await one()).length, 0)
})

const FULL = `first note\n${'n'.repeat(TEXT_MAX - 20)}`

test('a held inbox done with full notes still goes to review with its Needs you line, and the cut text is logged', async () => {
  const inbox = await start({ 'reports.gate': true }, { notes: FULL })
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  assert.deepEqual(needsLines(await one()), ['Needs you: 2 checklist items still open: open two; open three'])
  assert.ok((await one()).notes.length <= TEXT_MAX)
  assert.ok(worker!.logs.some((l) => l.includes('first note')), worker!.logs.join('\n'))
})

test('the agent CLI’s held done with full notes still has its Needs you line, and the cut text is logged', async () => {
  await start({ 'reports.gate': true, 'cli.enabled': true }, { notes: FULL })
  const result = (await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)) as Asked
  assert.equal(result.held, true)
  assert.deepEqual(needsLines(await one()), ['Needs you: 2 checklist items still open: open two; open three'])
  assert.ok(worker!.logs.some((l) => l.includes('first note')), worker!.logs.join('\n'))
})
/** The notifications about cut notes (the Needs you line notifies on its own). */
const shown = (): string[] => (worker!.host.callsOf('notifications.show') as { body: string }[]).map((n) => n.body).filter((b) => b.includes('notes were full'))

test('a held done that cuts the notes says so in them and in one notification, and a repeat cuts nothing more', async () => {
  const inbox = await start({ 'reports.gate': true, 'cli.enabled': true }, { notes: FULL })
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  const after = await one()
  const mark = /^\((\d+) characters of older notes moved to the plugin log\)\n\n/.exec(after.notes)
  assert.ok(mark, after.notes.slice(0, 80))
  assert.ok(await until(async () => shown().length > 0), 'told')
  assert.equal(shown().length, 1)
  assert.match(shown()[0], new RegExp(`^K-1 notes were full: ${mark![1]} characters`))
  // The agent sends done again, in the inbox and through the CLI: nothing more is cut or told.
  await writeFile(inbox, 'done K-1 again\n')
  await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)
  await pause(300)
  assert.equal((await one()).notes, after.notes)
  assert.equal(shown().length, 1)
})

test('the agent CLI’s done waits for an inbox read already running, then reads again, so a tick written meanwhile counts', async () => {
  // The read the CLI finds running took the inbox before the tick was written: the CLI must not take its result as fresh.
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  let entered = false
  let holding = true
  const inbox = await start({ 'reports.gate': true, 'cli.enabled': true }, { description: '- [ ] last item' }, undefined, 30, (orca) => {
    // The host's objects are frozen: the worker gets a stand-in whose storage reads of the to-dos list wait.
    const get = orca.storage.get.bind(orca.storage)
    const slow = (async (key: string) => {
      if (key === 'reports.todos' && holding) {
        entered = true
        await held
      }
      return get(key)
    }) as typeof get
    const pass = <T extends object>(target: T, swap: Record<string, unknown>): T =>
      new Proxy({} as T, {
        get: (_, k) => {
          if (typeof k === 'string' && k in swap) return swap[k]
          const value = Reflect.get(target, k)
          return typeof value === 'function' ? value.bind(target) : value
        },
        has: (_, k) => Reflect.has(target, k)
      })
    return pass(orca, { storage: pass(orca.storage, { get: slow }) })
  })
  await writeFile(inbox, 'note K-1 first read\n')
  assert.ok(await until(async () => entered), 'a read took the inbox and waits')
  await writeFile(inbox, 'tick K-1 last item\n')
  const asked = worker!.request('todos.update', { id: 'a1', status: 'done', by: 'Claude' }, CLI) as Promise<Asked>
  await pause(100)
  holding = false
  release()
  const result = await asked
  assert.equal(result.held, undefined)
  assert.equal(result.status, 'done')
  assert.equal((await one()).description, '- [x] last item')
})

test('the agent CLI’s done is unchanged with the gate off, or with nothing open', async () => {
  await start({})
  assert.equal(((await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)) as Todo).status, 'done')
  await worker!.deactivate()
  await rm(dir!, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  await start({ 'reports.gate': true }, { description: '- [x] all' })
  assert.equal(((await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)) as Todo).status, 'done')
})

test('the gate does nothing for the agent CLI’s done while Agent reports or Agents check off items is off', async () => {
  await start({ 'reports.gate': true, 'reports.tick': false })
  assert.equal(((await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)) as Todo).status, 'done')
  await worker!.deactivate()
  await rm(dir!, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  await start({ 'reports.gate': true, 'reports.enabled': false })
  assert.equal(((await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)) as Todo).status, 'done')
})

test('a CLI done that waited for its check goes to review when the gate was turned on meanwhile', async () => {
  await start({}, {}, SLOW)
  const asked = (await worker!.request('todos.update', { id: 'a1', status: 'done' }, CLI)) as Todo & { checking?: boolean }
  assert.equal(asked.checking, true)
  await api!.settings.set('reports.gate', true)
  assert.ok(await until(async () => (await one()).status !== 'doing'))
  assert.equal((await one()).status, 'review')
  assert.equal(needsLines(await one()).length, 1)
})

test('your own tick in the panel is never held, and answers the Needs you line', async () => {
  const inbox = await start({ 'reports.gate': true })
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  const ticked = (await worker!.request('todos.update', { id: 'a1', status: 'done' })) as Todo
  assert.equal(ticked.status, 'done')
  assert.equal(needsLines(ticked).length, 0)
  assert.match(ticked.notes, /^Answered: 2 checklist items still open: open two; open three/)
})

test('a tick in the panel is not held with the gate on and no agent involved', async () => {
  await start({ 'reports.gate': true })
  assert.equal(((await worker!.request('todos.update', { id: 'a1', status: 'done' })) as Todo).status, 'done')
})
