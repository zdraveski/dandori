import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import { inboxFiles, readInbox } from './inbox'
import { TEXT_MAX, type Todo } from './model'
import { fleshFooter, inboxOf, reportFooter, reviewFooter, splitFooter } from './reports'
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
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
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
        'agents.list': { agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 's1' }] },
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
            ? { agents: [{ terminalId: 'term_9', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 's9' }] }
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
  const inbox = inboxOf(dir, worker.host.data().storage['reports.instance'] as string, 'split')
  assert.match(inbox, /\/split\.md$/)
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

const reviewed = (over: Partial<Todo> = {}): Todo => {
  const session = { workspaceId: 'w0', workspace: 'old', branch: 'feat/login', agent: 'codex', terminalId: null, sessionId: 's', state: 'done' as const, at: 1, startedAt: 1 }
  return stored({ status: 'review', notes: '- [x] form', sessions: [session, { ...session, sessionId: 's2' }, { ...session, sessionId: 's3', branch: null }], ...over })
}

test('Review with agent hands over the to-do and its branches, links nothing, and adds the findings as notes', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: [reviewed()], ...SENT, 'reports.todos': [] } }) })
  await worker.request('todos.review', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  const [launch] = worker.host.callsOf('agent.launch') as { prompt: string; workspaceId: string }[]
  assert.equal(launch.workspaceId, 'wt1')
  assert.match(launch.prompt, /^Review the work done for this Dandori to-do/)
  assert.ok(launch.prompt.includes('<dandori-data part="notes">\n- [x] form\n</dandori-data>'), launch.prompt)
  const findings = inboxOf(dir!, ID, 'review')
  assert.match(findings, /\/review\.md$/)
  assert.ok(launch.prompt.endsWith(reviewFooter('K-1', findings, ['feat/login'])), launch.prompt)
  assert.ok(!launch.prompt.includes(inbox), 'not the file that ticks')
  assert.equal(worker.host.callsOf('workspace.create').length, 0)
  await writeFile(findings, 'note K-1 No test for a blank name\n')
  assert.ok(await until(async () => (await listed())[0].notes.includes('Review:')))
  const [now] = await listed()
  assert.deepEqual([now.status, now.notes, now.sessions.length], ['review', '- [x] form\n\nReview: No test for a blank name', 3])
})

test('Review with agent launches exactly the agent asked for, the builder or one the picker does not list', async () => {
  await home()
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: [reviewed()], ...SENT, 'reports.todos': [] } }) })
  for (const agent of ['codex', 'gemini']) await worker.request('todos.review', { id: 'a1', workspaceId: 'wt1', agent })
  assert.deepEqual((worker.host.callsOf('agent.launch') as { agent: string }[]).map((c) => c.agent), ['codex', 'gemini'])
  await assert.rejects(worker.request('todos.review', { id: 'a1', workspaceId: 'wt1' }), /agent/)
})

test('a review finding that does not fit the notes shows a notification', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  const todos = [reviewed({ notes: 'x'.repeat(19_999), sessions: [] })]
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos, ...SENT } }) })
  await writeFile(inbox, 'note K-1 lost finding\n')
  const shown = (): { body: string }[] => worker!.host.callsOf('notifications.show') as { body: string }[]
  assert.ok(await until(() => shown().length > 0), 'told')
  assert.match(shown()[0].body, /K-1.*full.*lost finding/)
})

/** Notes with no room left for a finding, on two to-dos the install handed a footer. */
const fullTodos = (): Todo[] => [reviewed({ notes: 'x'.repeat(19_999), sessions: [] }), reviewed({ id: 'b2', ref: 'K-2', notes: 'x'.repeat(19_999), sessions: [] })]
/** A finding as long as a report may be. */
const finding = (i: number): string => `finding ${i} `.padEnd(300, '.')
const bodies = (): string[] => (worker!.host.callsOf('notifications.show') as { body: string }[]).map((n) => n.body)
const logged = (text: string): boolean => worker!.logs.some((l) => l.includes(text))

test('with notifications off, every finding that does not fit is written whole to the plugin log, within Orca’s limits', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  await writeFile(inbox, Array.from({ length: 250 }, (_, i) => `note K-1 ${finding(i)}\n`).join(''))
  const settings = { ...ON, 'notifications.enabled': false }
  worker = await mountWorker(workerModule, { host: splitHost({ settings, storage: { todos: fullTodos(), ...SENT } }) })
  assert.ok(await until(() => logged(finding(249))), 'logged')
  for (let i = 0; i < 250; i++) assert.ok(logged(finding(i)), `finding ${i} is in the log`)
  // Orca cuts an entry at 8192 characters and keeps the last 200.
  assert.ok(worker.logs.every((l) => l.length <= 8192), 'no entry is cut')
  assert.ok(worker.logs.length < 20, `${worker.logs.length} entries`)
  assert.deepEqual(bodies(), [])
})

test('one notification for each to-do per inbox read, with the count, a leftover included', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  await writeFile(`${inbox}.taken`, 'note K-1 first\n')
  await writeFile(inbox, 'note K-1 second\nnote K-1 third\nnote K-1 third\nnote K-2 other\n')
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: fullTodos(), ...SENT } }) })
  assert.ok(await until(() => bodies().length >= 2), 'told')
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.deepEqual(bodies(), [
    'K-1 notes are full, 3 review findings not saved. Their text is in the plugin log.',
    'K-2 notes are full, review finding not saved: other'
  ])
  for (const text of ['first', 'second', 'third', 'other']) assert.ok(logged(`- ${text}`), text)
})

test('a finding too long for the notification is said to be whole in the plugin log', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  await writeFile(inbox, `note K-1 ${finding(1)}\n`)
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: fullTodos(), ...SENT } }) })
  assert.ok(await until(() => bodies().length > 0), 'told')
  assert.ok(bodies()[0].length <= 200, bodies()[0])
  assert.match(bodies()[0], /^K-1 notes are full, review finding not saved \(whole text in the plugin log\): finding 1 /)
  assert.ok(logged(finding(1)))
})

test('the notification for an applied leftover still shows when the inbox after it cannot be read', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  await writeFile(`${inbox}.taken`, 'note K-1 first\n')
  await writeFile(inbox, 'note K-1 second\n')
  const read = inboxFiles.read
  let reads = 0
  inboxFiles.read = (path, max) => (++reads === 2 ? Promise.reject(new Error('locked')) : read(path, max))
  try {
    worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: fullTodos(), ...SENT } }) })
    assert.ok(await until(() => bodies().some((b) => b.includes('not saved: first'))), bodies().join('\n'))
  } finally {
    inboxFiles.read = read
  }
})

test('Review is refused out of review, with reports off, and in a workspace that cannot report back', async () => {
  await home()
  const ssh = { workspaces: [{ ...WORKSPACES.workspaces[0], hostId: 'ssh-1' }], truncated: false }
  const todos = [reviewed(), reviewed({ id: 'b2', ref: 'K-2', status: 'doing' })]
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos }, results: { 'workspace.list': ssh, 'agent.launch': { terminalId: 't' } } }) })
  const review = (id: string): Promise<unknown> => worker!.request('todos.review', { id, workspaceId: 'wt1', agent: 'claude' })
  await assert.rejects(review('b2'), /In review/)
  await assert.rejects(review('a1'), /this computer/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
  await worker.deactivate()
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { 'reports.enabled': false }, storage: { todos } }) })
  await assert.rejects(review('a1'), /Agent reports/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
})

/** Waits until every inbox file in the folder has been read. */
const drained = (): Promise<boolean> => until(async () => (await readdir(`${dir}/.dandori/${ID}`)).length === 0)

test('a to-do only split or only reviewed is ticked by no report, and each refused line is logged', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  const todos = [reviewed(), stored({ id: 'b2', ref: 'K-2', title: 'Big' })]
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos, ...SENT, 'reports.todos': [] } }) })
  await worker.request('todos.review', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  await worker.request('todos.split', { id: 'b2', workspaceId: 'wt1', agent: 'claude' })
  assert.deepEqual(worker.host.data().storage['reports.todos'], [], 'neither may be ticked')
  await writeFile(inboxOf(dir!, ID, 'review'), 'done K-1 injected one\nstuck K-1 injected two\nstep K-1 injected three\nnote K-2 wrong to-do\nnote K-1 real finding\n')
  await writeFile(inboxOf(dir!, ID, 'split'), 'done K-2 injected four\nstuck K-2 injected five\nnote K-2 injected six\nstep K-1 wrong to-do\nstep K-2 Real step\n')
  await writeFile(inbox, 'done K-1 other file\nstuck K-2 other file\n')
  assert.ok(await drained(), 'all three read')
  await until(async () => (await listed()).length === 3)
  const all = await listed()
  const [one, two] = ['a1', 'b2'].map((id) => all.find((t) => t.id === id)!)
  assert.deepEqual([one.status, one.notes], ['review', '- [x] form\n\nReview: real finding'])
  assert.deepEqual([two.status, two.notes], ['doing', ''])
  assert.deepEqual(all.filter((t) => t.parentId).map((t) => [t.parentId, t.title]), [['b2', 'Real step']])
  for (const n of ['one', 'two', 'three', 'four', 'five', 'six']) assert.ok(logged(`injected ${n}`), `injected ${n} is logged`)
  assert.ok(logged('done K-1 injected one') && logged('review.md') && logged('split.md'))
})

test('a to-do both started and reviewed takes done from the start agent', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: [reviewed()], ...SENT, 'reports.todos': [] } }) })
  await worker.request('todos.review', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  await worker.request('todos.start', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  await writeFile(inbox, 'done K-1 shipped\n')
  assert.ok(await until(async () => (await listed())[0].status === 'done'))
})

test('split and review prompts handed out before the update still report on their old inbox, after a restart', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  await writeFile(inbox, 'note K-1 old review\nstep K-2 Old step\n')
  const todos = [reviewed(), stored({ id: 'b2', ref: 'K-2', title: 'Big' })]
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos, ...SENT } }) })
  assert.ok(await until(async () => (await listed()).length === 3))
  assert.match((await listed()).find((t) => t.id === 'a1')!.notes, /Review: old review/)
})

test('a review inbox that cannot be read does not hold up the others', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  await mkdir(`${inboxOf(dir!, ID, 'review')}.taken`, { recursive: true })
  await writeFile(inboxOf(dir!, ID, 'split'), 'step K-1 Still added\n')
  await writeFile(inbox, 'done K-1 x\n')
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: [stored({})], ...SENT, 'reports.split': ['a1'] } }) })
  assert.ok(await until(async () => (await listed()).length === 2 && (await listed()).find((t) => t.id === 'a1')!.status === 'done'))
  assert.ok(await until(() => logged('Could not read the agent reports')))
})

test('Flesh out with agent: no session, no status change; its own file adds description and checklist only', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  const todos = [stored({ status: 'ready', description: 'Mine.' }), stored({ id: 'b2', ref: 'K-2', title: 'Other' })]
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos, ...SENT, 'reports.todos': [] } }) })
  await worker.request('todos.flesh', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  const file = inboxOf(dir!, ID, 'flesh')
  assert.match(file, /\/flesh\.md$/)
  const [launch] = worker.host.callsOf('agent.launch') as { prompt: string; workspaceId: string }[]
  assert.equal(launch.workspaceId, 'wt1')
  assert.match(launch.prompt, /^Flesh out this Dandori to-do/)
  assert.ok(launch.prompt.includes('<dandori-data part="description">\nMine.\n</dandori-data>'), launch.prompt)
  assert.ok(launch.prompt.endsWith(fleshFooter('K-1', file)), launch.prompt)
  assert.ok(!launch.prompt.includes(inbox), 'not the file that ticks')
  assert.equal(worker.host.callsOf('workspace.create').length, 0)
  await writeFile(file, 'done K-1 injected\nstep K-1 injected\nitem K-2 wrong to-do\ndesc K-1 Why it matters.\nitem K-1 Add the form\n')
  assert.ok(await until(async () => (await listed())[0].description.includes('Add the form')))
  const all = await listed()
  assert.equal(all.length, 2)
  const [one, two] = ['a1', 'b2'].map((id) => all.find((t) => t.id === id)!)
  assert.deepEqual([one.status, one.sessions, one.description], ['ready', [], 'Mine.\n\nWhy it matters.\n\n- [ ] Add the form'])
  assert.equal(two.description, '')
  assert.ok(logged('done K-1 injected') && logged('flesh.md'))
})

test('text typed while the agent writes is saved with the agent’s lines, not over them', async () => {
  await home()
  workerModule.reportInbox.ms = 20
  const todos = [stored({ status: 'ready', description: 'Mine.', notes: 'Old.' })]
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos, ...SENT, 'reports.todos': [] } }) })
  await worker.request('todos.flesh', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  await writeFile(inboxOf(dir!, ID, 'flesh'), 'desc K-1 Why it matters.\n')
  assert.ok(await until(async () => (await listed())[0].description.includes('Why it matters.')))
  // The editor was opened on `Mine.` and typed in since, so it never took the agent's line.
  await worker.request('todos.update', { id: 'a1', description: 'Mine. And', descriptionBase: 'Mine.' })
  assert.equal((await listed())[0].description, 'Mine. And\n\nWhy it matters.')
  // The next save starts from what was sent before.
  await worker.request('todos.update', { id: 'a1', description: 'Mine. And more', descriptionBase: 'Mine. And' })
  assert.equal((await listed())[0].description, 'Mine. And more\n\nWhy it matters.')
  // Notes likewise; without a base the text replaces, as the CLI's does.
  await worker.request('todos.update', { id: 'a1', notes: 'Old.\nDone by claude: x' })
  await worker.request('todos.update', { id: 'a1', notes: 'Old, edited.', notesBase: 'Old.' })
  assert.equal((await listed())[0].notes, 'Old, edited.\nDone by claude: x')
  await worker.request('todos.update', { id: 'a1', description: 'New.' })
  assert.equal((await listed())[0].description, 'New.')
})

test('Flesh is refused with reports off and in a workspace that cannot report back', async () => {
  await home()
  const ssh = { workspaces: [{ ...WORKSPACES.workspaces[0], hostId: 'ssh-1' }], truncated: false }
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { todos: [stored({})] }, results: { 'workspace.list': ssh, 'agent.launch': { terminalId: 't' } } }) })
  const flesh = (): Promise<unknown> => worker!.request('todos.flesh', { id: 'a1', workspaceId: 'wt1', agent: 'claude' })
  await assert.rejects(flesh(), /this computer/)
  await worker.deactivate()
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { 'reports.enabled': false }, storage: { todos: [stored({})] } }) })
  await assert.rejects(flesh(), /Agent reports/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
})

const autoSession = (agent: string, at: number) => ({ workspaceId: 'wt1', workspace: 'feat', branch: 'feat', agent, terminalId: null, sessionId: `s-${agent}`, state: 'working' as const, at, startedAt: at })

test('Review by another agent: a done report starts a different agent in the builder’s workspace, only while the setting is on, and a finding reopens it', async () => {
  for (const on of [false, true]) {
    const inbox = await home()
    workerModule.reportInbox.ms = 20
    const todos = [stored({ sessions: [autoSession('codex', 5)] }), stored({ id: 'b2', ref: 'K-2', title: 'Other', sessions: [autoSession('claude', 9)] })]
    worker = await mountWorker(workerModule, { host: splitHost({ settings: { ...ON, 'reports.autoReview': on }, storage: { todos, ...SENT } }) })
    await writeFile(inbox, 'done K-1 all there\n')
    assert.ok(await until(async () => (await listed()).find((t) => t.id === 'a1')?.status === 'done'))
    if (on) assert.ok(await until(() => worker!.host.callsOf('agent.launch').length === 1), 'a review was started')
    else await new Promise((resolve) => setTimeout(resolve, 200))
    const launches = worker.host.callsOf('agent.launch') as { prompt: string; workspaceId: string; agent: string }[]
    if (on) {
      assert.deepEqual([launches[0].agent, launches[0].workspaceId], ['claude', 'wt1'])
      assert.match(launches[0].prompt, /^Review the work done for this Dandori to-do/)
      await writeFile(inboxOf(dir!, ID, 'review'), 'note K-1 No test for a blank name\n')
      assert.ok(await until(async () => (await listed()).find((t) => t.id === 'a1')?.status === 'review'), 'a finding takes it back to review')
      assert.match((await listed()).find((t) => t.id === 'a1')!.notes, /Needs you: Auto-review found something/)
    } else assert.equal(launches.length, 0, 'off by default')
    await worker.deactivate()
    worker = undefined
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    dir = undefined
  }
})

test('Review by another agent: a finding on a to-do whose notes are full is logged whole, and so is the move back to review', async () => {
  await home()
  workerModule.reportInbox.ms = 20
  const notes = 'n'.repeat(TEXT_MAX - 40)
  const todos = [stored({ notes, sessions: [autoSession('codex', 5)] }), stored({ id: 'b2', ref: 'K-2', title: 'Other', sessions: [autoSession('claude', 9)] })]
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { ...ON, 'reports.autoReview': true }, storage: { todos, ...SENT } }) })
  await writeFile(inboxOf(dir!, ID), 'done K-1 all there\n')
  assert.ok(await until(() => worker!.host.callsOf('agent.launch').length === 1), 'a review was started')
  await writeFile(inboxOf(dir!, ID, 'review'), 'note K-1 No test for a blank name, and none for one of spaces only\n')
  assert.ok(await until(async () => (await listed()).find((t) => t.id === 'a1')?.status === 'review'))
  const logged = worker.logs.join('\n')
  assert.ok(logged.includes('No test for a blank name, and none for one of spaces only') && /Auto-review found something in K-1/.test(logged), logged)
})

test('Review by another agent: Found nothing clears autoPending so a later review note never reopens the done to-do', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  const todos = [stored({ sessions: [autoSession('codex', 5)] }), stored({ id: 'b2', ref: 'K-2', title: 'Other', sessions: [autoSession('claude', 9)] })]
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { ...ON, 'reports.autoReview': true }, storage: { todos, ...SENT } }) })
  await writeFile(inbox, 'done K-1 all there\n')
  assert.ok(await until(() => worker!.host.callsOf('agent.launch').length === 1), 'a review was started')
  await writeFile(inboxOf(dir!, ID, 'review'), 'note K-1 Found nothing.\n')
  assert.ok(await until(async () => (await listed()).find((t) => t.id === 'a1')!.notes.includes('Found nothing.')))
  assert.equal((await listed()).find((t) => t.id === 'a1')?.status, 'done')
  await writeFile(inboxOf(dir!, ID, 'review'), 'note K-1 Follow-up comment later\n')
  assert.ok(await until(async () => (await listed()).find((t) => t.id === 'a1')!.notes.includes('Follow-up comment later')))
  assert.equal((await listed()).find((t) => t.id === 'a1')?.status, 'done', 'second note after Found nothing must not reopen')
})

test('Review by another agent: past two reviews the notice names steps that lead to Review with agent', async () => {
  const inbox = await home()
  workerModule.reportInbox.ms = 20
  const ids = ['a1', 'b2', 'c3']
  const todos = [...ids.map((id, i) => stored({ id, ref: `K-${i + 1}`, sessions: [autoSession('codex', 5)] })), stored({ id: 'd4', ref: 'K-4', title: 'Other', sessions: [autoSession('claude', 9)] })]
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { ...ON, 'reports.autoReview': true }, storage: { todos, ...SENT, 'reports.todos': ids } }) })
  await writeFile(inbox, 'done K-1 a\ndone K-2 b\ndone K-3 c\n')
  assert.ok(await until(() => bodies().some((b) => b.includes('Two reviews'))))
  const body = bodies().find((b) => b.includes('Two reviews'))!
  assert.match(body, /set it to In review, then choose Actions › Review with agent\./)
  const id = ids[Number(/K-(\d)/.exec(body)![1]) - 1]
  await worker.request('todos.update', { id, status: 'review' })
  await worker.request('todos.review', { id, workspaceId: 'wt1', agent: 'claude' })
})

test('Triage with agent keeps suggestions, applies none, and Dismiss drops one', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = 20
  worker = await mountWorker(workerModule, { host: splitHost({ storage: { projects: [{ name: 'web', color: 'blue', repo: null, folder: null, createdAt: 1 }] } }) })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('todos.triage', { id: added.id, workspaceId: 'wt1', agent: 'claude' })
  const [launch] = worker.host.callsOf('agent.launch') as { prompt: string }[]
  assert.match(launch.prompt, /^Triage this Dandori to-do/)
  const id = worker.host.data().storage['reports.instance'] as string
  const inbox = inboxOf(dir, id, 'triage')
  assert.match(inbox, /\/triage\.md$/)
  assert.ok(launch.prompt.includes(`>> "${inbox}"`), launch.prompt)
  assert.ok(launch.prompt.includes('Projects to choose from: web.'), launch.prompt)
  await writeFile(inbox, `suggest K-1 priority=high\nsuggest K-1 tag=bug\nsuggest K-1 project=web\nsuggest K-1 project=nowhere\ndone K-1 sneaky\n`)
  const stored = (): { field: string; value: string }[] => ((worker!.host.data().storage['triage.suggestions'] ?? {}) as Record<string, { field: string; value: string }[]>)[added.id] ?? []
  assert.ok(await until(() => stored().length === 3), 'three suggestions, the unknown project dropped')
  assert.deepEqual(stored().map((s) => `${s.field}=${s.value}`), ['priority=high', 'tag=bug', 'project=web'])
  const [now] = await listed()
  assert.deepEqual([now.priority, now.tags, now.project, now.status], [null, [], null, 'ready'], 'nothing was applied')
  await worker.request('triage.dismiss', { id: added.id, field: 'tag', value: 'bug' })
  assert.deepEqual(stored().map((s) => s.field), ['priority', 'project'])
  await assert.rejects(worker.request('triage.dismiss', { id: added.id, field: 'due', value: 'x' }), /field must be/)
})

test('Triage with agent is refused with Agent reports off, and for a done to-do', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { 'reports.enabled': false } }) })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await assert.rejects(worker.request('todos.triage', { id: added.id, workspaceId: 'wt1', agent: 'claude' }), /needs Agent reports/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
})

test('Notes with agent keeps results from the notes inbox, changes no note or to-do, and Dismiss drops one', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = 20
  worker = await mountWorker(workerModule, { host: splitHost() })
  const made = (await worker.request('notes.add', { body: '# Plan\nWrite the notes\nTest it' })) as { id: string }
  await assert.rejects(worker.request('notes.agent', { id: made.id, action: 'tidy', agent: 'claude', workspaceId: 'wt1' }), /action must be/)
  await worker.request('notes.agent', { id: made.id, action: 'todos', agent: 'claude', workspaceId: 'wt1' })
  const [launch] = worker.host.callsOf('agent.launch') as { prompt: string }[]
  assert.match(launch.prompt, /^Turn this Dandori note into to-dos/)
  const id = worker.host.data().storage['reports.instance'] as string
  const inbox = inboxOf(dir, id, 'notes')
  assert.match(inbox, /\/notes\.md$/)
  assert.ok(launch.prompt.includes(`>> "${inbox}"`), launch.prompt)
  await writeFile(inbox, `todo ${made.id} Write the notes\ntodo ${made.id} Test it\ntodo nosuchnote Nope\ndone ${made.id} sneaky\nsummary ${made.id} A short plan.\n`)
  const stored = (): { kind: string; text: string }[] => ((worker!.host.data().storage['notes.ideas'] ?? {}) as Record<string, { kind: string; text: string }[]>)[made.id] ?? []
  assert.ok(await until(() => stored().length === 3), 'two to-dos and a summary')
  assert.deepEqual(stored().map((i) => `${i.kind}:${i.text}`), ['todo:Write the notes', 'todo:Test it', 'summary:A short plan.'])
  assert.equal((await listed()).length, 0, 'no to-do was added')
  const [after] = (await worker.request('notes.list', {})) as { body: string }[]
  assert.equal(after.body, '# Plan\nWrite the notes\nTest it', 'the note is as it was')
  await worker.request('notes.idea.dismiss', { id: made.id, kind: 'todo', text: 'Test it' })
  assert.deepEqual(stored().map((i) => i.text), ['Write the notes', 'A short plan.'])
  await assert.rejects(worker.request('notes.idea.dismiss', { id: made.id, kind: 'x', text: 'a' }), /kind must be/)
})

test('Notes with agent is refused for a missing note, and with Agent reports off', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, { host: splitHost({ settings: { 'reports.enabled': false } }) })
  const made = (await worker.request('notes.add', { body: 'Some text' })) as { id: string }
  await assert.rejects(worker.request('notes.agent', { id: made.id, action: 'summary', agent: 'claude', workspaceId: 'wt1' }), /needs Agent reports/)
  await assert.rejects(worker.request('notes.agent', { id: 'nope', action: 'summary', agent: 'claude', workspaceId: 'wt1' }), /no note/)
  assert.equal(worker.host.callsOf('agent.launch').length, 0)
})

test('readInbox refuses a directory or symlink inbox instead of opening it', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-reports-`)
  const asDir = `${dir}/as-dir.md`
  await mkdir(`${asDir}.taken`, { recursive: true })
  await assert.rejects(readInbox(asDir, async () => {}), /not a regular file/)
  const secret = `${dir}/secret.txt`
  await writeFile(secret, 'done K-1 secret\n')
  const asLink = `${dir}/as-link.md`
  const linked = await symlink(secret, `${asLink}.taken`, 'file').then(
    () => true,
    (error: { code?: string }) => (error.code === 'EPERM' ? false : Promise.reject(error))
  )
  if (linked) await assert.rejects(readInbox(asLink, async () => {}), /not a regular file/)
})
