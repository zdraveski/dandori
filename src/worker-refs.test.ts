import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'feat', project: 'web', projectId: 'p1', path: '/src/web', branch: 'feat', hostId: 'local' }],
  truncated: false
}

const refusedWith =
  (message: string) =>
  (e: unknown): boolean =>
    e instanceof Error && 'code' in e && e.code === 'invalid_params' && e.message === message

test('to-do requests take a ref (any case) as well as an id', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'Login +Web' })) as Todo
  const b = (await worker.request('todos.add', { text: 'Logout +Web' })) as Todo
  assert.ok(a.ref && b.ref)

  const renamed = (await worker.request('todos.update', { id: a.ref, title: 'Sign in' })) as Todo
  assert.equal(renamed.id, a.id)
  assert.equal(renamed.title, 'Sign in')
  const lower = (await worker.request('todos.update', { id: a.ref.toLowerCase(), priority: 'high' })) as Todo
  assert.equal(lower.id, a.id)

  const moved = (await worker.request('todos.move', { id: b.ref, status: 'doing' })) as Todo
  assert.equal(moved.id, b.id)
  assert.equal(moved.status, 'doing')

  await worker.request('todos.remove', { id: b.ref })
  const left = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(left.map((t) => t.id), [a.id])
})

test('an unknown ref or id gives the same error as before', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await worker.request('todos.add', { text: 'Login +Web' })
  for (const key of ['NOPE-9', 'missing']) {
    await assert.rejects(worker.request('todos.update', { id: key, title: 'x' }), refusedWith(`no to-do with id ${key}`))
    await assert.rejects(worker.request('todos.move', { id: key, status: 'done' }), refusedWith(`no to-do with id ${key}`))
    await assert.rejects(worker.request('todos.remove', { id: key }), refusedWith(`no to-do with id ${key}`))
  }
})

test('a key that is one to-do’s id and another’s ref names the to-do with that id', async () => {
  const stored = [
    { id: 'K-2', title: 'Has the id', ref: 'K-1', createdAt: 1 },
    { id: 'b', title: 'Has the ref', ref: 'K-2', createdAt: 2 }
  ]
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: stored } }) })
  const before = (await worker.request('todos.list')) as Todo[]
  assert.equal(before.find((t) => t.id === 'b')?.ref, 'K-2', 'fixture: b carries ref K-2')

  const updated = (await worker.request('todos.update', { id: 'K-2', title: 'Changed' })) as Todo
  assert.equal(updated.id, 'K-2')
  const moved = (await worker.request('todos.move', { id: 'K-2', status: 'done' })) as Todo
  assert.equal(moved.id, 'K-2')
  const after = (await worker.request('todos.list')) as Todo[]
  assert.equal(after.find((t) => t.id === 'b')?.title, 'Has the ref')
  assert.equal(after.find((t) => t.id === 'b')?.status, before.find((t) => t.id === 'b')?.status)
})

test('session requests take a ref as well as an id', async () => {
  const stored = { id: 'a', title: 'A', ref: 'K-1', createdAt: 1, status: 'ready', sessions: [{ workspaceId: 'wt1', workspace: 'web', at: 1 }] }
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored] }, results: { 'workspace.open': { opened: true } } }) })
  assert.deepEqual(await worker.request('sessions.open', { id: 'k-1', key: 'wt1' }), { how: 'workspace' })
  const unlinked = (await worker.request('todos.unlinkSession', { id: 'K-1', key: 'wt1' })) as Todo
  assert.equal(unlinked.id, 'a')
  assert.deepEqual(unlinked.sessions, [])
})

test('todos.get takes an address as its id, in any case', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'Login +Web' })) as Todo
  assert.equal(((await worker.request('todos.get', { id: a.ref.toLowerCase() })) as Todo).id, a.id)
  assert.equal(((await worker.request('todos.get', { id: a.id })) as Todo).id, a.id)
  await assert.rejects(worker.request('todos.get', { id: 'NOPE-9' }), refusedWith('no to-do with id NOPE-9'))
})

/** Two to-dos, so a link that lands on the wrong one shows. */
async function twoTodos(): Promise<{ a: Todo; b: Todo }> {
  const a = (await worker!.request('todos.add', { text: 'Login +Web' })) as Todo
  const b = (await worker!.request('todos.add', { text: 'Logout +Web' })) as Todo
  return { a, b }
}

/** The ids of the to-dos with a session linked. */
const linkedIds = async (): Promise<string[]> =>
  ((await worker!.request('todos.list')) as Todo[]).filter((t) => t.sessions.length).map((t) => t.id)

test('todos.start, todos.claim and todos.linkSession take a ref and link the session to the to-do it names', async () => {
  const past = {
    sessions: [{ sessionId: 's5', agent: 'claude', title: 'Login bug', workspaceId: 'wt1', hostId: 'local', branch: 'feat', createdAt: null, updatedAt: 5, messageCount: 3, totalTokens: 9, running: false }],
    truncated: false
  }
  const agents = { agents: [{ terminalId: 'term_9', title: null, agent: 'codex', state: 'working', stateStartedAt: 1, sessionId: 's9' }] }
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' }, 'agents.list': agents, 'agent.listSessions': past } })
  })

  const { a, b } = await twoTodos()
  const c = (await worker.request('todos.add', { text: 'Reset password +Web' })) as Todo
  const started = (await worker.request('todos.start', { id: b.ref.toLowerCase(), workspaceId: 'wt1', agent: 'claude' })) as Todo
  assert.equal(started.id, b.id)
  assert.deepEqual(await linkedIds(), [b.id])
  assert.match(String((worker.host.callsOf('agent.launch')[0] as { prompt: string }).prompt), /^Dandori to-do WEB-2: Logout/, 'the prompt is the named to-do, its address first')

  const claimed = (await worker.request('todos.claim', { id: c.ref, workspace: 'wt1', terminal: 'term_9' })) as Todo
  assert.equal(claimed.id, c.id)
  assert.deepEqual(claimed.sessions.map((s) => s.terminalId), ['term_9'])

  const linked = (await worker.request('todos.linkSession', { id: a.ref.toLowerCase(), sessionId: 's5' })) as Todo
  assert.equal(linked.id, a.id)
  assert.deepEqual(linked.sessions.map((s) => s.sessionId), ['s5'])
  const counts = Object.fromEntries(((await worker.request('todos.list')) as Todo[]).map((t) => [t.id, t.sessions.length]))
  assert.deepEqual(counts, { [a.id]: 1, [b.id]: 1, [c.id]: 1 }, 'one session each, none twice')
  assert.deepEqual(worker.refusals, [])
})

test('todos.send takes a ref and links the agent to the to-do it names', async () => {
  const agents = { agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 's1' }] }
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': WORKSPACES,
        'agents.list': agents,
        'workspace.readContext': { workspaceId: 'wt1', branch: 'feat', displayName: 'web', terminals: [{ id: 'term_1' }] },
        'terminal.focus': { focused: true },
        'terminal.sendText': { accepted: true }
      }
    })
  })
  const { b } = await twoTodos()
  const sent = (await worker.request('todos.send', { id: b.ref.toLowerCase(), terminalId: 'term_1' })) as Todo
  assert.equal(sent.id, b.id)
  assert.deepEqual(await linkedIds(), [b.id])
  assert.match(String((worker.host.callsOf('terminal.sendText')[0] as { text: string }).text), new RegExp(`to-do ${b.ref}: Logout`))
  assert.deepEqual(worker.refusals, [])
})

test('todos.openFile takes a ref', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  await mkdir(`${dir}/web/agent/todos`, { recursive: true })
  await writeFile(`${dir}/web/agent/todos/fix-login.md`, '---\ntitle: Fix login\n---\nSafari only.\n')
  const listing = {
    workspaces: [{ id: 'w0', kind: 'worktree', name: 'main', project: 'web', projectId: 'p0', path: `${dir}/web`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing, 'editor.open': { opened: true } } }) })
  await worker.request('projects.add', { name: 'web' })
  await worker.request('projects.connect', { name: 'web', folder: 'agent/todos' })
  const fix = ((await worker.request('todos.list')) as Todo[]).find((t) => t.title === 'Fix login')!
  assert.ok(fix.ref)
  assert.deepEqual(await worker.request('todos.openFile', { id: fix.ref.toLowerCase() }), { opened: true })
  assert.deepEqual(worker.host.callsOf('editor.open'), [{ workspaceId: 'w0', path: 'agent/todos/fix-login.md' }])
})

test('todos.get and the session requests find a to-do by the address it gave up when its project changed', async () => {
  const past = {
    sessions: [{ sessionId: 's5', agent: 'claude', title: 'Login bug', workspaceId: 'wt1', hostId: 'local', branch: 'feat', createdAt: null, updatedAt: 5, messageCount: 3, totalTokens: 9, running: false }],
    truncated: false
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': WORKSPACES, 'agent.listSessions': past } }) })
  const a = (await worker.request('todos.add', { text: 'Login +Web' })) as Todo
  const moved = (await worker.request('todos.update', { id: a.id, project: 'Api' })) as Todo
  assert.notEqual(moved.ref, a.ref)
  assert.equal(((await worker.request('todos.get', { ref: a.ref.toLowerCase() })) as Todo).id, a.id)
  assert.equal(((await worker.request('todos.get', { id: a.ref })) as Todo).id, a.id)
  assert.equal(((await worker.request('todos.get', { ref: moved.ref })) as Todo).id, a.id)
  await assert.rejects(worker.request('todos.get', { ref: 'WEB-99' }), refusedWith('no to-do with ref WEB-99'))
  const linked = (await worker.request('todos.linkSession', { id: a.ref, sessionId: 's5' })) as Todo
  assert.equal(linked.id, a.id, 'the requests that name a to-do by its address find it by the old one too')
})
