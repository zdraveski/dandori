import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import { inboxOf, reportFooter, splitFooter } from './reports'
import { REFS_KEY } from './refs'
import * as workerModule from './worker'

// Every test points the home folder at a temp folder: never the real ~/.dandori.
let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  workerModule.reportInbox.ms = 5000
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = undefined
})

const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'feat', project: 'web', projectId: 'p1', path: '/w/web', branch: 'feat', hostId: null }],
  truncated: false
}
const ON = { 'reports.enabled': true }
/** An install that already handed out report lines, to to-dos a1 and b2. */
const ID = 'install0000000a1'
const SENT = { 'reports.sent': true, 'reports.instance': ID, 'reports.todos': ['a1', 'b2'] }

/** A temp home with this install's inbox folder; the inbox path. */
async function home(id = ID): Promise<string> {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  await mkdir(`${dir}/.dandori/${id}`, { recursive: true })
  return inboxOf(dir, id)
}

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

async function until(done: () => Promise<boolean> | boolean, ms = 3000): Promise<boolean> {
  const deadline = Date.now() + ms
  while (!(await done())) {
    if (Date.now() > deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return true
}

const listed = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]

test('Start ends the prompt with the report footer for this install’s own inbox folder, makes it, and remembers the to-do', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, {
    host: mockHost({ settings: ON, results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } } })
  })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })
  const storage = worker.host.data().storage
  const id = storage['reports.instance'] as string
  assert.match(id, /^[a-z0-9]{16}$/, 'a random id, kept in the plugin’s storage')
  const inbox = inboxOf(dir, id)
  const [launch] = worker.host.callsOf('agent.launch') as { prompt: string }[]
  assert.equal(launch.prompt, `Dandori to-do K-1: Fix login\n\n${reportFooter('K-1', inbox)}`)
  assert.deepEqual(await readdir(`${dir}/.dandori/${id}`), [], 'the folder is there for the agent’s >>')
  assert.equal(storage['reports.sent'], true)
  assert.deepEqual(storage['reports.todos'], [added.id])
})

test('two installs (a development load and the installed plugin: their own storage, one home) never read each other’s lines', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = 30
  const results = { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } }
  const startOne = async (): Promise<{ inbox: string; storage: Record<string, unknown> }> => {
    worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, results }) })
    const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
    await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })
    const storage = worker.host.data().storage
    await worker.deactivate()
    worker = undefined
    return { inbox: `${dir}/.dandori/${storage['reports.instance'] as string}/inbox.md`, storage }
  }
  const one = await startOne()
  const two = await startOne()
  assert.notEqual(one.inbox, two.inbox)
  await writeFile(one.inbox, 'done K-1 from the first\n')
  await writeFile(two.inbox, 'done K-1 from the second\n')

  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, results, storage: structuredClone(two.storage) as MockHostOptions['storage'] }) })
  assert.ok(await until(async () => (await listed())[0].status === 'done'), 'the second reads its own')
  assert.equal((await listed())[0].notes, 'Done by claude: from the second')
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(new TextDecoder().decode(await readFile(one.inbox)), 'done K-1 from the first\n', 'and leaves the first’s alone')
  await worker.deactivate()

  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, results, storage: structuredClone(one.storage) as MockHostOptions['storage'] }) })
  assert.ok(await until(async () => (await listed())[0].status === 'done'), 'the first reads its own')
  assert.equal((await listed())[0].notes, 'Done by claude: from the first')
})

test('Start in Current Session pastes the hand-off with the footer', async () => {
  const inbox = await home()
  worker = await mountWorker(workerModule, {
    host: mockHost({
      settings: ON,
      storage: { 'reports.instance': ID },
      results: {
        'workspace.list': WORKSPACES,
        'agents.list': { agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'waiting', stateStartedAt: 1, sessionId: 's1' }] },
        'workspace.readContext': () => ({ workspaceId: 'wt1', branch: 'feat', displayName: 'web', terminals: [{ id: 'term_1' }] }),
        'terminal.sendText': { accepted: true }
      }
    })
  })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('todos.send', { id: added.id, terminalId: 'term_1' })
  const text = (worker.host.callsOf('terminal.sendText') as { text: string }[]).map((c) => c.text).join('')
  const footer = reportFooter('K-1', inbox).replace(/\n/g, '\r')
  assert.ok(text.endsWith(`${footer}\x1b[201~`), text)
  assert.deepEqual(worker.host.data().storage['reports.todos'], [added.id])
})

test('a workspace on another host (SSH) or in WSL gets no footer: this computer’s path means nothing there', async () => {
  await home()
  const rows = [
    { id: 'ssh1', kind: 'worktree', name: 'feat', project: 'api', projectId: 'p2', path: '/home/me/api', branch: 'feat', hostId: 'ssh:box' },
    { id: 'wsl1', kind: 'folder', name: 'tool', project: null, projectId: null, path: '\\\\wsl.localhost\\Ubuntu\\home\\me\\tool', branch: null, hostId: 'local' }
  ]
  worker = await mountWorker(workerModule, {
    host: mockHost({
      settings: ON,
      storage: { 'reports.instance': ID },
      results: {
        'workspace.list': { workspaces: rows, truncated: false },
        'agent.launch': { terminalId: 'term_1' },
        'agents.list': (params: { workspaceId?: string }) =>
          params?.workspaceId === 'ssh1'
            ? { agents: [{ terminalId: 'term_9', title: 'Claude', agent: 'claude', state: 'waiting', stateStartedAt: 1, sessionId: 's9' }] }
            : { agents: [] },
        'workspace.readContext': () => ({ workspaceId: 'ssh1', branch: 'feat', displayName: 'api', terminals: [{ id: 'term_9' }] }),
        'terminal.sendText': { accepted: true }
      }
    })
  })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('todos.start', { id: added.id, workspaceId: 'ssh1', agent: 'claude' })
  await worker.request('todos.start', { id: added.id, workspaceId: 'wsl1', agent: 'claude' })
  for (const { prompt } of worker.host.callsOf('agent.launch') as { prompt: string }[]) assert.ok(!prompt.includes('inbox'), prompt)
  await worker.request('todos.send', { id: added.id, terminalId: 'term_9' })
  const text = (worker.host.callsOf('terminal.sendText') as { text: string }[]).map((c) => c.text).join('')
  assert.ok(!text.includes('inbox'), text)
  assert.equal(worker.host.data().storage['reports.todos'], undefined, 'no to-do was asked to report')
})

test('with the setting off: no footer, and the inbox is left alone', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 30
  await writeFile(inbox, 'done K-1 did it\n')
  worker = await mountWorker(workerModule, {
    host: mockHost({
      settings: { 'reports.enabled': false },
      storage: { todos: [stored({})], ...SENT },
      results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } }
    })
  })
  await worker.request('todos.start', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  const [launch] = worker.host.callsOf('agent.launch') as { prompt: string }[]
  assert.ok(!launch.prompt.includes('inbox'), launch.prompt)
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.deepEqual(await readdir(`${dir}/.dandori/${ID}`), ['inbox.md'], 'not read')
  assert.equal((await listed())[0].status, 'doing')
})

test('the worker reads the inbox at start and on its timer: done ticks, stuck needs you, an unknown ref is logged and ignored', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 30
  await writeFile(inbox, "done K-1 'fixed the form'\ndone ZZ-9 not ours\nhello\n")
  const todos = [stored({ sessions: [] }), stored({ id: 'b2', ref: 'K-2', title: 'Ship', order: 1 })]
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { todos, ...SENT } }) })

  assert.ok(await until(async () => (await listed()).find((t) => t.id === 'a1')?.status === 'done'), 'done applied at start')
  const a = (await listed()).find((t) => t.id === 'a1')!
  assert.equal(a.doneBy, 'agent')
  assert.equal(a.notes, 'Done by agent: fixed the form')
  assert.ok(worker.logs.some((l) => l.includes('ZZ-9')), 'the unknown ref is logged')
  assert.ok(!worker.logs.some((l) => l.includes('not ours')), 'only the ref')

  // PowerShell 5 appends UTF-16LE.
  const line = 'stuck K-2 need the API key\r\n'
  const bytes = new Uint8Array(line.length * 2)
  for (let i = 0; i < line.length; i++) bytes[i * 2] = line.charCodeAt(i)
  await writeFile(inbox, bytes)
  assert.ok(await until(async () => (await listed()).find((t) => t.id === 'b2')?.status === 'review'), 'stuck applied on the timer')
  const b = (await listed()).find((t) => t.id === 'b2')!
  assert.equal(b.notes, 'Needs you: need the API key')
  assert.ok(await until(async () => (await readdir(`${dir}/.dandori/${ID}`)).length === 0), 'the inbox is taken')
})

test('a report naming a to-do this install never asked to report is logged by its ref and changes nothing', async () => {
  const inbox = await home()
  await writeFile(inbox, 'done K-3 sneaky\n')
  const todos = [stored({}), stored({ id: 'c3', ref: 'K-3', title: 'Other', order: 1 })]
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { todos, ...SENT } }) })
  assert.ok(await until(async () => (await readdir(`${dir}/.dandori/${ID}`)).length === 0), 'read')
  assert.equal((await listed()).find((t) => t.id === 'c3')?.status, 'doing')
  assert.ok(worker.logs.some((l) => l.includes('K-3')), 'the ref is logged')
  assert.ok(!worker.logs.some((l) => l.includes('sneaky')), 'only the ref')
})

test('a leftover .taken from a stopped run is read first', async () => {
  const inbox = await home()
  await writeFile(`${inbox}.taken`, 'done K-1 left over\n')
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { todos: [stored({})], ...SENT } }) })
  assert.ok(await until(async () => (await listed())[0].status === 'done'))
  assert.equal((await listed())[0].notes, 'Done by agent: left over')
})

test('a read that keeps failing is logged once, not on every tick', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 30
  await mkdir(`${inbox}.taken`, { recursive: true })
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { todos: [stored({})], ...SENT } }) })
  await new Promise((resolve) => setTimeout(resolve, 400))
  assert.equal(worker.logs.filter((l) => l.includes('Could not read the agent reports')).length, 1, worker.logs.join('\n'))
})

test('until a footer was sent, the inbox is left alone', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 30
  await writeFile(inbox, 'done K-1 x\n')
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { todos: [stored({})], 'reports.instance': ID } }) })
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.deepEqual(await readdir(`${dir}/.dandori/${ID}`), ['inbox.md'])
  assert.equal((await listed())[0].status, 'doing')
})

test('a report on the address the agent was given still finds the to-do after it changed project', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 30
  const todos = [stored({ ref: 'WEB-1', project: 'Web' })]
  // As the worker leaves storage: the prefix an address came from is recorded.
  const refs = { prefixes: { web: 'WEB' }, next: { WEB: 2 } }
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { todos, [REFS_KEY]: refs, ...SENT } }) })
  const moved = (await worker.request('todos.update', { id: 'a1', project: 'Api' })) as Todo
  assert.equal(moved.ref, 'API-1', 'the address changed with the project')
  await writeFile(inbox, 'done WEB-1 fixed it\n')
  assert.ok(await until(async () => (await listed()).find((t) => t.id === 'a1')?.status === 'done'), 'the old address resolved')
  assert.equal((await listed()).find((t) => t.id === 'a1')?.notes, 'Done by agent: fixed it')
  assert.ok(!worker.logs.some((l) => l.includes('WEB-1')), 'not logged as unknown')
})

test('a done report on a recurring to-do creates the next one', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 30
  const todos = [stored({ repeat: 'daily' })]
  worker = await mountWorker(workerModule, { host: mockHost({ settings: ON, storage: { todos, ...SENT } }) })
  await writeFile(inbox, 'done K-1 fixed it\n')
  assert.ok(await until(async () => (await worker!.request('todos.list', { filter: 'all' }) as Todo[]).length === 2), 'the next one was created')
  const all = (await worker.request('todos.list', { filter: 'all' })) as Todo[]
  const next = all.find((t) => t.id !== 'a1')!
  assert.deepEqual([next.status, next.repeat, next.notes, next.doneBy], ['ready', 'daily', '', undefined])
})

const splitHost = (over: MockHostOptions = {}) =>
  mockHost({ settings: ON, results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } }, ...over })

test('Split with agent asks for steps only: no session, no status change, no new worktree; the steps become sub-issues once', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = 20
  worker = await mountWorker(workerModule, { host: splitHost() })
  const parent = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('todos.add', { text: 'Write the test', parent: parent.id })
  await worker.request('todos.split', { id: parent.id, workspaceId: 'wt1', agent: 'claude' })
  const inbox = inboxOf(dir, worker.host.data().storage['reports.instance'] as string)
  const [launch] = worker.host.callsOf('agent.launch') as { prompt: string; workspaceId: string }[]
  assert.equal(launch.workspaceId, 'wt1')
  assert.match(launch.prompt, /do not do it/)
  assert.ok(launch.prompt.includes(`Dandori to-do ${parent.ref}: Fix login`))
  assert.ok(launch.prompt.endsWith(splitFooter(parent.ref, inbox, ['Write the test'])), launch.prompt)
  assert.equal(worker.host.callsOf('workspace.create').length, 0)
  let [now] = await listed()
  assert.deepEqual([now.status, now.sessions], [parent.status, []])
  await writeFile(inbox, `step ${parent.ref} Add the form\nstep ${parent.ref} write the TEST\nstep ${parent.ref} Wire it up\n`)
  assert.ok(await until(async () => (await listed()).length === 4))
  const all = await listed()
  const made = all.filter((t) => ['Add the form', 'Wire it up'].includes(t.title)).sort((a, b) => a.order - b.order)
  assert.deepEqual(made.map((t) => [t.title, t.parentId, t.status, t.project]), [
    ['Add the form', parent.id, 'backlog', 'web'],
    ['Wire it up', parent.id, 'backlog', 'web']
  ])
  assert.ok(made.every((t) => /^.+-\d+$/.test(t.ref)), 'each gets an address')
  ;[now] = all.filter((t) => t.id === parent.id)
  assert.deepEqual([now.status, now.sessions], [parent.status, []])
})

test('Split is refused for a sub-issue, with reports off, and in a workspace that cannot report back', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  const ssh = { workspaces: [{ ...WORKSPACES.workspaces[0], hostId: 'ssh-1' }], truncated: false }
  worker = await mountWorker(workerModule, { host: splitHost({ results: { 'workspace.list': ssh, 'agent.launch': { terminalId: 't' } } }) })
  const parent = (await worker.request('todos.add', { text: 'Parent' })) as Todo
  const child = (await worker.request('todos.add', { text: 'Child', parent: parent.id })) as Todo
  const split = (id: string): Promise<unknown> => worker!.request('todos.split', { id, workspaceId: 'wt1', agent: 'claude' })
  await assert.rejects(split(child.id), /sub-issue/)
  await assert.rejects(split(parent.id), /this computer/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
  await worker.deactivate()
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { 'reports.enabled': false } }) })
  const other = (await worker.request('todos.add', { text: 'Other' })) as Todo
  await assert.rejects(split(other.id), /Agent reports/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
})

test('Split is refused once the to-do has as many sub-issues as a split can fill', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, { host: splitHost() })
  const parent = (await worker.request('todos.add', { text: 'Parent' })) as Todo
  for (let i = 0; i < 20; i++) await worker.request('todos.add', { text: `Step ${i}`, parent: parent.id })
  await assert.rejects(worker.request('todos.split', { id: parent.id, workspaceId: 'wt1', agent: 'claude' }), /already has 20/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
})
