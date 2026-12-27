import { mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { CLI_PER_PASS, CLI_REQUEST_MAX, CLI_TIMEOUT_MS, cliFiles, serveRequests } from './cli'
import { TEXT_MAX, type Todo } from './model'
import * as workerModule from './worker'
// @ts-expect-error the CLI is plain JavaScript, with no types
import { fileRequest, run } from '../bin/dandori.mjs'

// Every test points the home folder at a temp folder: never the real ~/.dandori.
let worker: TestWorker | undefined
let dir: string | undefined
let api: OrcaWorkerApi | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  api = undefined
  workerModule.reportInbox.home = null
  workerModule.cliTiming.ms = 150
  workerModule.cliTiming.retryMs = 5000
  workerModule.cliTiming.fastMs = 25
  workerModule.cliTiming.fastForMs = 2000
  cliFiles.rename = rename
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const ID = 'install0000000a1'
const ON = { 'cli.enabled': true }

/** The worker on a temp home, its `orca` kept so a test can change a setting. */
async function mount(
  settings: Record<string, boolean> = ON,
  storage: Record<string, string> = { 'reports.instance': ID },
  before?: (home: string) => Promise<void>
): Promise<TestWorker> {
  dir = await mkdtemp(`${tmpdir()}/dandori-cli-`)
  await before?.(dir)
  workerModule.reportInbox.home = dir
  workerModule.cliTiming.ms = 20
  const spy = {
    ...workerModule,
    default: (orca: OrcaWorkerApi) => {
      api = orca
      workerModule.default(orca)
    }
  }
  const results = { 'workspace.list': { workspaces: [], truncated: false }, 'agents.list': { agents: [] } }
  worker = await mountWorker(spy, { host: mockHost({ settings, storage, results }) })
  return worker
}

const cliDir = (): string => `${dir}/.dandori/${ID}/cli`
const pointer = (): string => `${dir}/.dandori/cli.id`
const files = (): Promise<string[]> => readdir(cliDir()).then((n) => n.sort(), () => [])
const read = (path: string): Promise<string | null> => readFile(path, 'utf8').then(String, () => null)
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function until(done: () => Promise<boolean> | boolean, ms = 3000): Promise<boolean> {
  const deadline = Date.now() + ms
  while (!(await done())) {
    if (Date.now() > deadline) return false
    await sleep(10)
  }
  return true
}
const ready = async (): Promise<void> => assert.ok(await until(async () => (await read(pointer())) === ID), 'the channel is up')

let n = 0
const stem = (): string => (++n).toString(16).padStart(16, '0')
/** Puts a request file in place as the CLI does: a temp file, renamed. */
async function put(body: unknown, name = stem()): Promise<string> {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  await writeFile(`${cliDir()}/${name}.req.tmp`, text)
  await rename(`${cliDir()}/${name}.req.tmp`, `${cliDir()}/${name}.req.json`)
  return name
}
const request = (name: string, data: unknown, expires = Date.now() + 5000) => ({ name, data, expires })
type Answer = { ok: boolean; result?: unknown; code?: string; message?: string }
async function answer(name: string): Promise<Answer> {
  assert.ok(await until(async () => (await read(`${cliDir()}/${name}.res.json`)) !== null), `an answer to ${name}`)
  return JSON.parse((await read(`${cliDir()}/${name}.res.json`))!) as Answer
}
const ask = async (name: string, data: unknown): Promise<Answer> => answer(await put(request(name, data)))
const listed = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]

test('with Agent CLI off (the default) the worker makes no file and takes no request', async () => {
  await mount({})
  await sleep(100)
  assert.deepEqual(await readdir(dir!), [])
  await mkdir(cliDir(), { recursive: true })
  await put(request('todos.add', { text: 'Fix login' }))
  await sleep(100)
  assert.equal((await files()).length, 1, 'the request stays')
  assert.equal((await listed()).length, 0)
})

test('with Agent CLI on it writes the pointer and answers the CLI’s six requests with the panel’s handlers', async () => {
  await mount()
  await ready()
  const added = await ask('todos.add', { text: 'Fix login !high' })
  assert.equal(added.ok, true)
  const todo = added.result as Todo
  assert.equal(todo.title, 'Fix login')
  assert.equal(((await ask('todos.get', { ref: todo.ref })).result as Todo).id, todo.id)
  assert.equal(((await ask('todos.list', { filter: 'all' })).result as Todo[]).length, 1)
  assert.equal(((await ask('todos.update', { id: todo.id, status: 'review', notes: 'x' })).result as Todo).status, 'review')
  assert.equal((await ask('todos.claim', { id: todo.id, workspace: 'wt1', terminal: 'term_1' })).ok, true)
  assert.equal((await listed())[0].sessions.length, 1)
  assert.ok(await until(async () => (await files()).every((f) => f.endsWith('.res.json'))), 'no request is left')
})

test('a handler’s refusal comes back with its code and message', async () => {
  await mount()
  await ready()
  const no = await ask('todos.get', { ref: 'ZZ-9' })
  assert.deepEqual([no.ok, no.code, no.message], [false, 'invalid_params', 'no to-do with ref ZZ-9'])
})

test('todos.amend changes the notes and the wait as they are now', async () => {
  await mount()
  await ready()
  const todo = (await ask('todos.add', { text: 'Fix login' })).result as Todo
  await ask('todos.update', { id: todo.id, notes: 'Waits for: the key\n\ntyped in the panel', wait: { until: '2027-01-01T00:00:00Z' } })
  const after = (await ask('todos.amend', { id: todo.id, append: 'Needs you: a key', status: 'review', wait: { for: 'Sam' } })).result as Todo
  assert.deepEqual([after.notes, after.status], ['typed in the panel\n\nNeeds you: a key', 'review'])
  assert.deepEqual(after.wait, { for: 'Sam', until: '2027-01-01T00:00:00.000Z' })
  assert.equal((await ask('todos.amend', { id: todo.id, wait: { by: todo.id } })).code, 'invalid_params')
  assert.equal((await ask('todos.amend', { id: todo.id, wait: { when: 'now' } })).code, 'invalid_params')
  const cleared = (await ask('todos.amend', { id: todo.id, wait: { for: null, until: null } })).result as Todo
  assert.equal(cleared.wait, undefined)
})

test('todos.get lists the checklist and todos.amend ticks one item of it', async () => {
  await mount({ ...ON, 'reports.enabled': true })
  await ready()
  const todo = (await ask('todos.add', { text: 'Ship' })).result as Todo
  assert.equal(((await ask('todos.update', { id: todo.id, title: 'Ship\n- [ ] it' })).result as Todo).title, 'Ship - [ ] it')
  await worker!.request('todos.update', { id: todo.id, description: '- [ ] one\n- [ ] two' })
  const got = (await ask('todos.get', { ref: todo.ref })).result as { checklist: unknown }
  assert.deepEqual(got.checklist, [{ done: false, text: 'one', at: 0 }, { done: false, text: 'two', at: 1 }])
  const after = (await ask('todos.amend', { id: todo.id, check: 2 })).result as Todo
  assert.equal(after.description, '- [ ] one\n- [x] two')
  assert.equal((await ask('todos.amend', { id: todo.id, check: 3 })).code, 'invalid_params')
})

test('todos.amend refuses a tick while Agents check off items is off', async () => {
  await mount({ ...ON, 'reports.enabled': true, 'reports.tick': false })
  await ready()
  const todo = (await ask('todos.add', { text: 'Ship' })).result as Todo
  await worker!.request('todos.update', { id: todo.id, description: '- [ ] one' })
  const no = await ask('todos.amend', { id: todo.id, check: 1 })
  assert.deepEqual([no.ok, no.code], [false, 'invalid_params'])
  assert.match(no.message!, /Agents check off items/)
  assert.equal((await listed())[0].description, '- [ ] one')
})

test('todos.amend refuses a tick while Agent reports are off, as Settings shows', async () => {
  await mount()
  await ready()
  const todo = (await ask('todos.add', { text: 'Ship' })).result as Todo
  await worker!.request('todos.update', { id: todo.id, description: '- [ ] one' })
  const no = await ask('todos.amend', { id: todo.id, check: 1 })
  assert.deepEqual([no.ok, no.code], [false, 'invalid_params'])
  assert.match(no.message!, /Agent reports/)
  assert.equal((await listed())[0].description, '- [ ] one')
})

test('todos.amend refuses a tick when the item of that number is no longer the one read', async () => {
  await mount({ ...ON, 'reports.enabled': true })
  await ready()
  const todo = (await ask('todos.add', { text: 'Ship' })).result as Todo
  await worker!.request('todos.update', { id: todo.id, description: '- [ ] new\n- [ ] one' })
  const no = await ask('todos.amend', { id: todo.id, check: 1, text: 'one' })
  assert.deepEqual([no.ok, no.code], [false, 'invalid_params'])
  assert.match(no.message!, /changed/)
  assert.equal((await listed())[0].description, '- [ ] new\n- [ ] one')
  assert.equal((await ask('todos.amend', { id: todo.id, check: 2, text: 'one' })).ok, true)
})

test('todos.amend: a blocker since done refuses blocking on it again, not the other changes', async () => {
  await mount()
  await ready()
  const todo = (await ask('todos.add', { text: 'Fix login' })).result as Todo
  const blocker = (await ask('todos.add', { text: 'Get the key' })).result as Todo
  await ask('todos.amend', { id: todo.id, wait: { by: blocker.id, for: 'Sam' } })
  await ask('todos.update', { id: blocker.id, status: 'done' })
  assert.equal((await ask('todos.amend', { id: todo.id, wait: { by: blocker.id } })).code, 'invalid_params')
  const after = await ask('todos.amend', { id: todo.id, wait: { for: null, until: null } })
  assert.equal(after.ok, true)
  assert.equal((after.result as Todo).wait?.for, undefined)
})

test('only the six requests, and only the fields the CLI sends', async () => {
  await mount()
  await ready()
  const todo = (await ask('todos.add', { text: 'Fix login' })).result as Todo
  for (const name of ['todos.remove', 'todos.start', 'todos.send', 'todos.bulk', 'sessions.open', 'projects.connect', '__proto__']) {
    assert.equal((await ask(name, { id: todo.id })).code, 'unknown_method', name)
  }
  const refused: [string, unknown][] = [
    ['todos.update', { id: todo.id, codeFolder: '/etc' }],
    ['todos.update', { id: todo.id, description: 'x' }],
    ['todos.update', { id: todo.id, project: 'x' }],
    ['todos.update', { id: todo.id, parent: null }],
    ['todos.update', { id: todo.id, links: [] }],
    ['todos.update', { id: todo.id, status: 'backlog' }],
    ['todos.add', { text: 'x', project: 'web' }],
    ['todos.add', { text: 'x', status: 'doing' }],
    ['todos.claim', { id: todo.id, workspace: 'w', terminal: 't', agent: 'claude' }],
    ['todos.list', { filter: 'all', query: 'x' }],
    ['todos.get', { id: todo.id }],
    ['todos.amend', { id: todo.id, notes: 'x' }],
    ['todos.amend', { id: todo.id, status: 'done' }]
  ]
  for (const [name, data] of refused) assert.equal((await ask(name, data)).code, 'invalid_params', JSON.stringify(data))
  const after = await listed()
  assert.equal(after.length, 1)
  assert.deepEqual([after[0].title, after[0].codeFolder], ['Fix login', undefined])
})

const dropped = async (name: string, why: RegExp): Promise<void> => {
  const no = await answer(name)
  assert.deepEqual([no.ok, no.code], [false, 'not_applied'])
  assert.match(no.message!, why)
}

test('a request past its time, or set far ahead, is dropped unapplied and answered so', async () => {
  await mount()
  await ready()
  await dropped(await put(request('todos.add', { text: 'Old' }, Date.now() - 1)), /not applied: .*time/)
  await dropped(await put(request('todos.add', { text: 'Far' }, Date.now() + CLI_TIMEOUT_MS * 100)), /not applied: .*time/)
  await dropped(await put({ name: 'todos.add', data: { text: 'No time' } }), /not applied/)
  assert.deepEqual(await listed(), [])
})

test('bad JSON, an oversized file, a folder and other names are not applied', async () => {
  await mount()
  await ready()
  await dropped(await put('{not json'), /not applied: .*read/)
  await dropped(await put('null'), /not applied: .*read/)
  await dropped(await put(JSON.stringify(request('todos.add', { text: 'Big' })) + ' '.repeat(CLI_REQUEST_MAX)), /not applied: .*too large/)
  await mkdir(`${cliDir()}/${stem()}.req.json`, { recursive: true })
  await writeFile(`${cliDir()}/note.req.json`, JSON.stringify(request('todos.add', { text: 'Named wrong' })))
  await sleep(100)
  assert.equal((await files()).filter((f) => !f.endsWith('.res.json')).length, 2, 'the folder and the wrong name are left alone')
  assert.deepEqual(await listed(), [])
})

test('a symlinked request is not followed', async () => {
  await mount()
  await ready()
  await writeFile(`${dir}/elsewhere.json`, JSON.stringify(request('todos.add', { text: 'Linked' })))
  // Windows without the right to make links throws here; there is then nothing to follow.
  await symlink(`${dir}/elsewhere.json`, `${cliDir()}/${stem()}.req.json`).catch(() => undefined)
  await sleep(150)
  assert.deepEqual(await listed(), [])
})

test('one pass takes a capped number of requests, and each is applied once', async () => {
  await mount()
  await ready()
  workerModule.cliTiming.ms = 20
  for (let i = 0; i < CLI_PER_PASS + 3; i++) await put(request('todos.add', { text: `Task ${i}` }))
  assert.ok(await until(async () => (await files()).filter((f) => f.endsWith('.res.json')).length === CLI_PER_PASS + 3))
  await sleep(80)
  assert.equal((await listed()).length, CLI_PER_PASS + 3)
})

test('after a restart a claimed request is not run again, and old leftovers are cleared', async () => {
  await mount()
  await ready()
  await worker!.deactivate()
  const left = stem()
  await writeFile(`${cliDir()}/${left}.run`, JSON.stringify(request('todos.add', { text: 'Half done' })))
  const old = `${stem()}.res.json`
  await writeFile(`${cliDir()}/${old}`, '{}')
  const longAgo = new Date(Date.now() - 120_000)
  await utimes(`${cliDir()}/${old}`, longAgo, longAgo)
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { 'reports.instance': ID } }) })
  await sleep(100)
  assert.deepEqual(await listed(), [])
  assert.ok(await until(async () => !(await files()).includes(old)), 'a leftover over a minute old is removed')
  assert.ok((await files()).includes(`${left}.run`), 'a new one is kept')
})

test('turning Agent CLI off removes our pointer and stops reading; on again brings both back', async () => {
  await mount()
  await ready()
  await api!.settings.set('cli.enabled', false)
  assert.ok(await until(async () => (await read(pointer())) === null))
  await put(request('todos.add', { text: 'While off' }))
  await sleep(100)
  assert.equal((await listed()).length, 0)
  await api!.settings.set('cli.enabled', true)
  await ready()
  assert.ok(await until(async () => (await listed()).length === 1))
})

test('off leaves a pointer another install wrote', async () => {
  await mount()
  await ready()
  await writeFile(pointer(), 'other000000000b2')
  await api!.settings.set('cli.enabled', false)
  await sleep(100)
  assert.equal(await read(pointer()), 'other000000000b2')
})

test('an install without an id gets one, the same the report inbox uses', async () => {
  await mount(ON, {})
  assert.ok(await until(async () => /^[a-z0-9]{16}$/.test((await read(pointer())) ?? '')))
  assert.equal(worker!.host.data().storage['reports.instance'], await read(pointer()))
})

test('cli.info says the command that runs this install’s CLI', async () => {
  await mount()
  const { command } = (await worker!.request('cli.info' as 'todos.list')) as unknown as { command: string }
  assert.match(command, /^node "[^"\\]+\/bin\/dandori\.mjs"$/)
  const cliPath = command.slice('node "'.length, -1)
  assert.match(await readFile(cliPath, 'utf8'), /dandori/, 'cli.info path must exist on disk')
})

test('the CLI’s commands run against the worker over the files, without orca', async () => {
  await mount()
  await ready()
  const out: string[] = []
  const io = { request: fileRequest(dir, { timeout: 3000, poll: 5 }), env: {}, out: (s: string) => out.push(s), err: (s: string) => out.push(s) }
  assert.equal(await run(['add', 'Fix login'], io), 0)
  const [{ ref }] = await listed()
  assert.equal(await run(['needs', ref, 'a key'], io), 0)
  assert.equal(await run(['done', ref, '--by', 'Claude'], io), 0)
  assert.equal((await listed())[0].status, 'done')
  assert.equal(await run(['get', 'ZZ-9'], io), 1)
  assert.deepEqual(await files(), [], 'the CLI removes its answers')
})

test('todos.add with by and ^PARENT --by work over the file channel', async () => {
  await mount()
  await ready()
  const direct = await ask('todos.add', { text: 'Parent task', by: 'Claude' })
  assert.equal(direct.ok, true)
  const parent = direct.result as Todo
  assert.equal(parent.createdBy, 'Claude')
  const out: string[] = []
  const io = { request: fileRequest(dir, { timeout: 3000, poll: 5 }), env: {}, out: (s: string) => out.push(s), err: (s: string) => out.push(s) }
  assert.equal(await run(['add', `Sub ^${parent.ref}`, '--by', 'Claude'], io), 0, out.join('\n'))
  const sub = (await listed()).find((t) => t.title === 'Sub')
  assert.ok(sub)
  assert.equal(sub.parentId, parent.id)
  assert.equal(sub.status, 'backlog')
  assert.equal(sub.createdBy, 'Claude')
})

test('dandori done on a checked project is held, then ticks and makes the next step ready', async () => {
  await mount()
  await ready()
  const out: string[] = []
  const io = { request: fileRequest(dir, { timeout: 3000, poll: 5 }), env: {}, out: (s: string) => out.push(s), err: (s: string) => out.push(s) }
  assert.equal(await run(['add', 'Parent +web'], io), 0)
  const parent = (await listed())[0].ref
  assert.equal(await run(['add', `One +web ^${parent}`], io), 0)
  assert.equal(await run(['add', `Two +web ^${parent}`], io), 0)
  await worker!.request('projects.update', { name: 'web', check: 'node -e "process.exit(0)"', codeFolder: dir! })
  const one = (await listed()).find((t) => t.title === 'One')!
  assert.equal(await run(['done', one.ref], io), 0)
  assert.ok(out.some((l) => l.startsWith('Not ticked yet')))
  assert.ok(await until(async () => (await listed()).find((t) => t.title === 'Two')!.status === 'ready', 8000))
  assert.equal((await listed()).find((t) => t.title === 'One')!.status, 'done')
})

const locked = (code: string): Error => Object.assign(new Error(code), { code })

test('an answer held by another program for a moment is still delivered', async () => {
  await mount()
  await ready()
  let refused = 0
  cliFiles.rename = async (from, to) => {
    if (refused < 3) throw locked(['EPERM', 'EACCES', 'EBUSY'][refused++])
    await rename(from, to)
  }
  assert.equal((await ask('todos.add', { text: 'Fix login' })).ok, true)
  assert.equal(refused, 3)
})

test('one request whose answer cannot be written does not end the pass', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-cli-`)
  const names = ['a'.repeat(16), 'b'.repeat(16)]
  for (const n of names) await writeFile(`${dir}/${n}.req.json`, JSON.stringify(request('todos.list', { filter: 'all' })))
  cliFiles.rename = async (from, to) => {
    if (to.includes(names[0])) throw locked('EIO')
    await rename(from, to)
  }
  const handled: string[] = []
  await assert.rejects(
    serveRequests(
      dir,
      names.map((n) => `${n}.req.json`),
      async (name) => handled.push(name)
    ),
    /EIO/
  )
  assert.equal(handled.length, 2)
  assert.ok((await read(`${dir}/${names[1]}.res.json`)) !== null)
})

test('note and needs work on notes as long as the field allows, however they are written in JSON', async () => {
  await mount()
  await ready()
  const out: string[] = []
  const io = { request: fileRequest(dir, { timeout: 3000, poll: 5 }), env: {}, out: (s: string) => out.push(s), err: (s: string) => out.push(s) }
  const todo = (await ask('todos.add', { text: 'Fix login' })).result as Todo
  // A control character is six bytes in JSON, the most one character can take.
  assert.equal((await ask('todos.update', { id: todo.id, notes: '\u0001'.repeat(TEXT_MAX - 40) })).ok, true)
  assert.equal(await run(['note', todo.ref, 'one more'], io), 0, out.join('\n'))
  assert.equal(await run(['needs', todo.ref, 'a key'], io), 0, out.join('\n'))
  assert.ok((await listed())[0].notes.endsWith('one more\n\nNeeds you: a key'))
})

test('a stopped worker takes its pointer with it, and leaves another install’s', async () => {
  await mount()
  await ready()
  await worker!.deactivate()
  assert.equal(await read(pointer()), null)
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { 'reports.instance': ID } }) })
  await ready()
  await writeFile(pointer(), 'other000000000b2')
  await worker.deactivate()
  assert.equal(await read(pointer()), 'other000000000b2')
})

test('a channel that could not be set up is tried again', async () => {
  workerModule.cliTiming.retryMs = 20
  // A file where the folder belongs: the folder cannot be made.
  await mount(ON, { 'reports.instance': ID }, (home) => writeFile(`${home}/.dandori`, ''))
  await sleep(60)
  assert.equal(await read(pointer()), null)
  await rm(`${dir}/.dandori`)
  await ready()
  assert.equal((await ask('todos.add', { text: 'Fix login' })).ok, true)
})

test('after a served request the channel looks again sooner for a while, then goes back', async () => {
  await mount()
  await ready()
  const answered = async (name: string): Promise<boolean> => (await files()).includes(`${name}.res.json`)
  workerModule.cliTiming.ms = 1500
  workerModule.cliTiming.fastMs = 15
  workerModule.cliTiming.fastForMs = 200
  const first = await put(request('todos.add', { text: 'One' }))
  assert.ok(await until(() => answered(first)))
  const next = await put(request('todos.add', { text: 'Two' }))
  assert.ok(await until(() => answered(next), 400), 'answered well inside the slow 1500 ms')
  // Past the window, the pass already armed fast runs once more and arms a slow one.
  await sleep(350)
  const late = await put(request('todos.add', { text: 'Three' }))
  await sleep(200)
  assert.equal(await answered(late), false, 'back to the slow pace')
  assert.ok(await until(() => answered(late)))
})
