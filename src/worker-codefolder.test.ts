import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import type { ProjectInfo } from './projects'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'
const HOME = 'Q:\\Users\\Sam Lee'
// On no real drive, so `found` is false on every computer.
const CODE = 'Q:\\Users\\Sam Lee\\Documents\\Projects\\todo-dandori'
const WORKSPACES = {
  workspaces: [
    { id: 'home', kind: 'folder', name: '~', project: null, path: HOME, branch: null, hostId: null },
    { id: 'own', kind: 'worktree', name: 'main', project: 'todo-dandori', projectId: 'p1', path: CODE, branch: 'main', hostId: 'local' }
  ],
  truncated: false
}
type Folder = { folder: string | null; from: string | null; workspaceId: string | null; found: boolean | null }
/** The `todos.folder` answer without its `worktree` (worker-worktree.test.ts tests that). */
const placeOf = (answer: unknown): Folder => {
  const { worktree: _, ...place } = answer as Folder & { worktree?: unknown }
  return place
}

test('a to-do’s folder is set and cleared with todos.update; a part path is refused', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  const set = (await worker.request('todos.update', { id: added.id, codeFolder: `${CODE}\\` })) as Todo
  assert.equal(set.codeFolder, CODE)
  await assert.rejects(worker.request('todos.update', { id: added.id, codeFolder: 'src/web' }), invalid)
  const cleared = (await worker.request('todos.update', { id: added.id, codeFolder: null })) as Todo
  assert.ok(!('codeFolder' in cleared))
})

test('a project’s folder is set with projects.update, listed, and said whether it is found on this computer', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-code-`)
  worker = await mountWorker(workerModule, { host: mockHost() })
  await worker.request('projects.add', { name: 'Web' })
  const found = (await worker.request('projects.update', { name: 'web', codeFolder: dir })) as ProjectInfo
  assert.deepEqual([found.codeFolder, found.codeFolderFound], [dir, true])
  const missing = (await worker.request('projects.update', { name: 'Web', codeFolder: 'Q:\\nowhere\\at all' })) as ProjectInfo
  assert.deepEqual([missing.codeFolder, missing.codeFolderFound], ['Q:\\nowhere\\at all', false], 'kept, only warned')
  const [listed] = (await worker.request('projects.list')) as ProjectInfo[]
  assert.equal(listed.codeFolderFound, false)
  await assert.rejects(worker.request('projects.update', { name: 'Web', codeFolder: '~/web' }), invalid)
  const cleared = (await worker.request('projects.update', { name: 'Web', codeFolder: '' })) as ProjectInfo
  assert.ok(!('codeFolder' in cleared) && !('codeFolderFound' in cleared))
})

test('Start tells the agent the folder first: a sub-task without its own uses its parent’s; todos.folder names the workspace that holds it', async () => {
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } } })
  })
  const parent = (await worker.request('todos.add', { text: 'Ship folders' })) as Todo
  await worker.request('todos.update', { id: parent.id, codeFolder: CODE })
  const child = (await worker.request('todos.add', { text: 'Write tests', parent: parent.id })) as Todo
  const where = placeOf(await worker.request('todos.folder', { id: child.id }))
  assert.deepEqual(where, { folder: CODE, from: 'parent', workspaceId: 'own', found: false })
  await worker.request('todos.start', { id: child.id, workspaceId: 'home', agent: 'claude' })
  const [launch] = worker.host.callsOf('agent.launch') as { workspaceId: string; prompt: string }[]
  assert.equal(launch.workspaceId, 'home', 'the picked workspace stays the one used')
  assert.equal(launch.prompt, `Work in "${CODE}": change to that folder before anything else.\n\nDandori to-do K-2: Write tests`)
})

test('Start in a workspace on another computer leaves the local folder out of the prompt', async () => {
  const remote = { id: 'box', kind: 'folder', name: 'box', project: null, path: '/home/sam', branch: null, hostId: 'ssh:box' }
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': { ...WORKSPACES, workspaces: [...WORKSPACES.workspaces, remote] }, 'agent.launch': { terminalId: 'term_1' } } })
  })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('todos.update', { id: added.id, codeFolder: CODE })
  await worker.request('todos.start', { id: added.id, workspaceId: 'box', agent: 'claude' })
  await worker.request('todos.start', { id: added.id, workspaceId: 'own', agent: 'claude' })
  const [onBox, here] = worker.host.callsOf('agent.launch') as { prompt: string }[]
  assert.equal(onBox.prompt, 'Dandori to-do K-1: Fix login')
  const lead = `Work in "${CODE}": change to that folder before anything else.\n\nDandori to-do K-1: Fix login`
  assert.ok(here.prompt.startsWith(`${lead}\n\nEarlier work on this to-do: Claude worked on it in box`), 'the first start on the box is an earlier session now')
  assert.ok(here.prompt.endsWith('not in your workspace.'))
})

test('the found check runs outside the write queue: a slow folder never holds up a save', async () => {
  const saved = { ...workerModule.folderCheck }
  let release: (found: boolean) => void = () => {}
  workerModule.folderCheck.timeoutMs = 60_000
  workerModule.folderCheck.stat = () => new Promise((resolve) => (release = (found) => resolve({ isDirectory: () => found })))
  try {
    worker = await mountWorker(workerModule, { host: mockHost() })
    await worker.request('projects.add', { name: 'Web' })
    const pending = worker.request('projects.update', { name: 'Web', codeFolder: '\\\\nas\\code' }) as Promise<ProjectInfo>
    let done = false
    void pending.then(() => (done = true))
    const added = (await worker.request('todos.add', { text: 'Saved while the share is slow' })) as Todo
    assert.equal(added.title, 'Saved while the share is slow')
    assert.ok(!done, 'still checking the share')
    release(true)
    assert.equal((await pending).codeFolderFound, true)
  } finally {
    Object.assign(workerModule.folderCheck, saved)
  }
})

test('a folder that does not answer within the time limit is left unknown: no codeFolderFound, found null', async () => {
  const saved = { ...workerModule.folderCheck }
  workerModule.folderCheck.timeoutMs = 20
  workerModule.folderCheck.stat = () => new Promise(() => {})
  try {
    worker = await mountWorker(workerModule, { host: mockHost() })
    await worker.request('projects.add', { name: 'Web' })
    const info = (await worker.request('projects.update', { name: 'Web', codeFolder: '\\\\nas\\code' })) as ProjectInfo
    assert.equal(info.codeFolder, '\\\\nas\\code')
    assert.ok(!('codeFolderFound' in info), 'unknown, so no warning')
    const [listed] = (await worker.request('projects.list')) as ProjectInfo[]
    assert.ok(!('codeFolderFound' in listed))
    const added = (await worker.request('todos.add', { text: 'Tidy +web' })) as Todo
    assert.equal(((await worker.request('todos.folder', { id: added.id })) as Folder).found, null)
  } finally {
    Object.assign(workerModule.folderCheck, saved)
  }
})

test('a project linked to a repo works in that repo’s folder by default; with no folder Start is as before', async () => {
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } } })
  })
  await worker.request('projects.add', { name: 'Dandori', repo: 'todo-dandori' })
  const linked = (await worker.request('todos.add', { text: 'Tidy +dandori' })) as Todo
  assert.deepEqual(placeOf(await worker.request('todos.folder', { id: linked.id })), { folder: CODE, from: 'repo', workspaceId: 'own', found: false })
  const loose = (await worker.request('todos.add', { text: 'Loose' })) as Todo
  assert.deepEqual(placeOf(await worker.request('todos.folder', { id: loose.id })), { folder: null, from: null, workspaceId: null, found: null })
  await worker.request('todos.start', { id: loose.id, workspaceId: 'home', agent: 'claude' })
  assert.equal((worker.host.callsOf('agent.launch')[0] as { prompt: string }).prompt, 'Dandori to-do K-1: Loose')
})
