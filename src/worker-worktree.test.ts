import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, hostError, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import { inboxOf, reportFooter } from './reports'
import * as workerModule from './worker'
import { WORKTREE_PREFS_KEY } from './worktree'

// Every test points the home folder at a temp folder: never the real ~/.dandori.
let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

// On no real drive, so nothing on this computer is touched.
const CODE = 'Q:\\Code\\web'
const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: CODE, branch: 'main', hostId: 'local' }],
  truncated: false
}
const PROJECTS = {
  projects: [
    { id: 'p1', name: 'web', kind: 'git', hostId: 'local', path: CODE },
    { id: 'p2', name: 'box', kind: 'git', hostId: 'ssh:box', path: '/srv/box' },
    { id: 'p3', name: 'notes', kind: 'folder', hostId: 'local', path: 'Q:\\notes' }
  ],
  truncated: false
}
const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'
type Worktree = { projectId: string | null; project: string | null; reason: string | null; on: boolean } | null
type Folder = { worktree: Worktree }

async function mount(results: Record<string, unknown> = {}, over: MockHostOptions = {}): Promise<TestWorker> {
  dir = await mkdtemp(`${tmpdir()}/dandori-worktree-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, {
    host: mockHost({ settings: { 'reports.enabled': true }, ...over, results: { 'workspace.list': WORKSPACES, 'project.list': PROJECTS, ...results } })
  })
  return worker
}

/** A to-do with an address, in the code folder of workspace wt1 (project p1). */
async function addTodo(w: TestWorker, codeFolder: string | null = CODE): Promise<Todo> {
  const added = (await w.request('todos.add', { text: 'Fix the login page' })) as Todo
  return (await w.request('todos.update', { id: added.id, codeFolder })) as Todo
}

const listed = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]

test('todos.folder offers a new worktree in the code folder’s Git project, off until chosen', async () => {
  const w = await mount()
  const todo = await addTodo(w)
  const { worktree } = (await w.request('todos.folder', { id: todo.id })) as Folder
  assert.deepEqual(worktree, { projectId: 'p1', project: 'web', reason: null, on: false })
})

test('without workspace.create the option is hidden', async () => {
  const w = await mount({}, { capabilities: ['storage:own', 'workspace:read', 'workspace:write', 'agent:read', 'agent:launch', 'settings:own'] })
  const todo = await addTodo(w)
  const { worktree } = (await w.request('todos.folder', { id: todo.id })) as Folder
  assert.equal(worktree, null)
  await assert.rejects(w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true }), /cannot create workspaces/)
  assert.equal(w.host.callsOf('workspace.create').length, 0)
})

test('a missing permission is not called an old Orca, by Start and by the queue', async () => {
  const w = await mount({}, { capabilities: ['storage:own', 'workspace:read', 'workspace:write', 'agent:read', 'agent:launch', 'settings:own'] })
  const todo = await addTodo(w)
  await assert.rejects(w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true }), /it is not allowed to\. Start in a new worktree needs that permission/)
  await w.request('queue.add', { id: todo.id, agent: 'claude' })
  await assert.rejects(w.request('queue.start', {}), /it is not allowed to\. The queue needs that permission/)
})

test('a to-do with no Git project gets the reason instead', async () => {
  const w = await mount()
  const todo = await addTodo(w, null)
  const { worktree } = (await w.request('todos.folder', { id: todo.id })) as Folder
  assert.ok(worktree && worktree.projectId === null && /No Git project/.test(worktree.reason ?? ''), JSON.stringify(worktree))
  await assert.rejects(w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true }), invalid)
  assert.equal(w.host.callsOf('workspace.create').length, 0)
})

test('the choice is remembered per project', async () => {
  const w = await mount()
  const todo = await addTodo(w)
  await w.request('start.worktree', { projectId: 'p1', on: true })
  assert.deepEqual(w.host.data().storage[WORKTREE_PREFS_KEY], ['p1'])
  assert.equal(((await w.request('todos.folder', { id: todo.id })) as Folder).worktree?.on, true)
  await w.request('start.worktree', { projectId: 'p1', on: false })
  assert.deepEqual(w.host.data().storage[WORKTREE_PREFS_KEY], [])
  assert.equal(((await w.request('todos.folder', { id: todo.id })) as Folder).worktree?.on, false)
  await assert.rejects(w.request('start.worktree', { projectId: '', on: true }), invalid)
})

test('Start in a new worktree creates it with the address line and report footer, links the session and moves the to-do', async () => {
  const w = await mount({
    'workspace.create': (params: { name: string }) => {
      w.host.respond('workspace.list', {
        workspaces: [...WORKSPACES.workspaces, { id: 'wt_new', kind: 'worktree', name: params.name, project: 'web', projectId: 'p1', path: 'Q:\\wt\\new', branch: params.name, hostId: 'local' }],
        truncated: false
      })
      return { workspaceId: 'wt_new', terminalId: 'term_9' }
    }
  })
  const todo = await addTodo(w)
  const started = (await w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true })) as Todo
  const [create] = w.host.callsOf('workspace.create') as Record<string, unknown>[]
  const name = `${todo.ref.toLowerCase()}-fix-the-login-page`
  const id = w.host.data().storage['reports.instance'] as string
  assert.deepEqual(Object.keys(create).sort(), ['agent', 'hostId', 'name', 'projectId', 'prompt'])
  assert.deepEqual([create.projectId, create.hostId, create.name, create.agent], ['p1', 'local', name, 'claude'])
  assert.equal(create.prompt, `Dandori to-do ${todo.ref}: Fix the login page\n\n${reportFooter(todo.ref, inboxOf(dir!, id))}`, 'no folder line: the agent starts in the new worktree')
  assert.equal(started.status, 'doing')
  const [session] = started.sessions
  assert.deepEqual(
    [session.workspaceId, session.workspace, session.branch, session.agent, session.terminalId, session.state],
    ['wt_new', 'web', name, 'claude', 'term_9', 'working']
  )
  assert.equal((await listed())[0].sessions[0].terminalId, 'term_9')
})

test('a remote project gets no report footer', async () => {
  const w = await mount({ 'workspace.create': { workspaceId: 'wt_r', terminalId: 'term_r' } })
  await w.request('projects.add', { name: 'Box' })
  await w.request('projects.update', { name: 'Box', repo: 'box' })
  const added = (await w.request('todos.add', { text: 'Fix box', project: 'Box' })) as Todo
  await w.request('todos.start', { id: added.id, agent: 'claude', newWorktree: true })
  const [create] = w.host.callsOf('workspace.create') as Record<string, unknown>[]
  assert.equal(create.hostId, 'ssh:box')
  assert.equal(create.prompt, `Dandori to-do ${added.ref || added.id}: Fix box`)
})

test('a taken name is tried once more with -2', async () => {
  const w = await mount({
    'workspace.create': (params: { name: string }) => {
      if (!params.name.endsWith('-2')) throw hostError('conflict', 'a worktree with that name already exists')
      return { workspaceId: 'wt_2', terminalId: 'term_2' }
    }
  })
  const todo = await addTodo(w)
  const started = (await w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true })) as Todo
  const names = (w.host.callsOf('workspace.create') as { name: string }[]).map((c) => c.name)
  assert.equal(names.length, 2)
  assert.equal(names[1], `${names[0]}-2`)
  assert.equal(started.sessions[0].workspaceId, 'wt_2')
})

test('a failed create leaves the to-do unchanged and says why', async () => {
  const w = await mount({
    'workspace.create': () => {
      throw hostError('action_failed', 'git worktree add failed')
    }
  })
  const todo = await addTodo(w)
  const before = await listed()
  await assert.rejects(w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true }), /Could not create a worktree.*git worktree add failed/)
  assert.deepEqual(await listed(), before)
  assert.ok(!w.logs.some((l) => l.includes('Fix the login')), 'no to-do text in the log')
})

test('an agent that fails after the workspace exists: the error names the kept workspace, the to-do is unchanged', async () => {
  const w = await mount({
    'workspace.create': () => {
      throw hostError('action_failed', 'agent did not start; the workspace was created: wt_kept')
    }
  })
  const todo = await addTodo(w)
  const before = await listed()
  await assert.rejects(
    w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true }),
    (e: unknown) => e instanceof Error && /wt_kept/.test(e.message) && /kept/.test(e.message) && /agent did not start/.test(e.message)
  )
  assert.deepEqual(await listed(), before)
  assert.equal(w.host.callsOf('workspace.create').length, 1, 'no second try')
})

test('the kept workspace is named once, by its name, even when its id holds a path with spaces', async () => {
  const kept = 'r::Q:\\Users\\Sam Lee\\wt\\ar-1'
  const w = await mount({
    'workspace.create': (params: { name: string }) => {
      w.host.respond('workspace.list', {
        workspaces: [...WORKSPACES.workspaces, { id: kept, kind: 'worktree', name: params.name, project: 'web', projectId: 'p1', path: 'Q:\\wt\\x', branch: params.name, hostId: 'local' }],
        truncated: false
      })
      throw hostError('action_failed', `agent did not start; the workspace was created: ${kept}`)
    }
  })
  const todo = await addTodo(w)
  const name = `${todo.ref.toLowerCase()}-fix-the-login-page`
  const error = await w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true }).then(
    () => null,
    (e: unknown) => e as Error
  )
  assert.ok(error)
  assert.equal(error.message.split(name).length - 1, 1, error.message)
  assert.ok(!error.message.includes('the workspace was created'), error.message)
  assert.ok(!error.message.includes('Users\\Sam Lee'), error.message)
  assert.match(error.message, /agent did not start/)
})

test('a code folder no Orca workspace holds is not swapped for the repo’s project', async () => {
  const w = await mount()
  await w.request('projects.add', { name: 'Web', repo: 'web' })
  const added = (await w.request('todos.add', { text: 'Fix web', project: 'Web' })) as Todo
  await w.request('todos.update', { id: added.id, codeFolder: 'Q:\\Elsewhere\\web' })
  const { worktree } = (await w.request('todos.folder', { id: added.id })) as Folder
  assert.match(worktree?.reason ?? '', /code folder is not open in Orca/)
  await assert.rejects(w.request('todos.start', { id: added.id, agent: 'claude', newWorktree: true }), /not open in Orca/)
  assert.equal(w.host.callsOf('workspace.create').length, 0)
})

test('a failed project list says so, not that there is no Git project', async () => {
  const w = await mount({
    'project.list': () => {
      throw hostError('unavailable', 'host busy')
    }
  })
  const todo = await addTodo(w)
  const { worktree } = (await w.request('todos.folder', { id: todo.id })) as Folder
  assert.match(worktree?.reason ?? '', /Could not list your Orca projects/)
})

test('todos.folder lists the workspaces once', async () => {
  const w = await mount()
  const todo = await addTodo(w)
  const before = w.host.callsOf('workspace.list').length
  await w.request('todos.folder', { id: todo.id })
  assert.equal(w.host.callsOf('workspace.list').length - before, 1)
})

test('a code folder below the repo root is given relative to the new worktree', async () => {
  const w = await mount({ 'workspace.create': { workspaceId: 'wt_new', terminalId: 'term_9' } })
  const todo = await addTodo(w, `${CODE}\\packages\\api`)
  await w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true })
  const [create] = w.host.callsOf('workspace.create') as { prompt: string }[]
  assert.ok(create.prompt.startsWith(`Work in the "packages/api" folder of this worktree: change to it before anything else.\n\nDandori to-do ${todo.ref}: Fix the login page`), create.prompt)
})

test('a taken name is not retried when the workspace of that name now exists', async () => {
  const w = await mount({
    'workspace.create': (params: { name: string }) => {
      w.host.respond('workspace.list', {
        workspaces: [...WORKSPACES.workspaces, { id: 'wt_half', kind: 'worktree', name: params.name, project: 'web', projectId: 'p1', path: 'Q:\\wt\\h', branch: params.name, hostId: 'local' }],
        truncated: false
      })
      throw hostError('conflict', 'a worktree with that name already exists')
    }
  })
  const todo = await addTodo(w)
  const before = await listed()
  await assert.rejects(w.request('todos.start', { id: todo.id, agent: 'claude', newWorktree: true }), /now exists/)
  assert.equal(w.host.callsOf('workspace.create').length, 1, 'no -2 try')
  assert.deepEqual(await listed(), before)
})
