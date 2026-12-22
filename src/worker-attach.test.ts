import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir: string | undefined
workerModule.filesDebounce.ms = 20

afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const invalid = (message: RegExp) => (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params' && message.test(e.message)

/** The first bytes of a PNG, then anything: the worker writes what it is given. */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'

const mounted = async (hostId = 'local'): Promise<TestWorker> => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const results = {
    'workspace.list': { workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: dir, branch: 'main', hostId: 'local' }, { id: 'wt2', kind: 'worktree', name: 'far', project: 'web', projectId: 'p1', path: '/srv/web', branch: 'main', hostId }], truncated: false },
    'agents.list': (params?: { workspaceId?: string }) => {
      const n = params?.workspaceId === 'wt2' ? 2 : 1
      return { agents: [{ terminalId: `term_${n}`, title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: `s${n}` }] }
    },
    'workspace.readContext': { workspaceId: 'wt1', branch: 'main', displayName: 'web', terminals: [{ id: 'term_1' }] },
    'terminal.sendText': { accepted: true },
    'editor.open': { opened: true },
    'workspace.open': { opened: true }
  }
  return (worker = await mountWorker(workerModule, { host: mockHost({ results }) }))
}

const part = (id: string, data: string, at = 0, parts = 1, extra: object = {}) => ({ id, upload: 'u1', part: at, parts, type: 'image/png', data, ...extra })

test('a pasted image is put together from its parts, saved next to the to-do files, and sent to an agent by its full path', async () => {
  const w = await mounted()
  const todo = (await w.request('todos.add', { text: 'Broken header +web' })) as Todo
  await w.request('projects.connect', { name: 'web' })

  assert.deepEqual(await w.request('todos.attach', part(todo.id, PNG.slice(0, 10), 0, 2)), {})
  const { path } = (await w.request('todos.attach', part(todo.id, PNG.slice(10), 1, 2))) as { path: string }
  assert.match(path, /^\/\.dandori\/images\/WEB-1-[\w-]+\.png$/)
  assert.equal(await readFile(`${dir}${path}`, 'base64'), PNG)

  // A second image never writes over the first.
  const again = (await w.request('todos.attach', part(todo.id, PNG))) as { path: string }
  assert.notEqual(again.path, path)
  assert.equal((await readdir(`${dir}/.dandori/images`)).length, 2)

  await w.request('todos.update', { id: todo.id, description: `See ![screenshot](${path})` })
  await w.request('todos.send', { id: todo.id, terminalId: 'term_1' })
  const sent = w.host.callsOf('terminal.sendText').map((call) => JSON.stringify(call)).join('')
  assert.ok(sent.includes(JSON.stringify(`](${dir}${path})`).slice(1, -1)), sent.slice(0, 600))
  assert.equal(((await w.request('todos.get', { id: todo.id })) as Todo).description, `See ![screenshot](${path})`, 'the stored link stays short')
})

test('an agent on another computer is sent neither the image nor the file path of this one', async () => {
  const w = await mounted('ssh-1')
  const todo = (await w.request('todos.add', { text: 'Broken header +web' })) as Todo
  await w.request('projects.connect', { name: 'web' })
  await w.request('todos.update', { id: todo.id, description: 'See ![s](/.dandori/images/WEB-1-a.png)' })
  const sentTo = async (terminalId: string): Promise<string> => {
    const before = w.host.callsOf('terminal.sendText').length
    await w.request('todos.send', { id: todo.id, terminalId })
    return (w.host.callsOf('terminal.sendText') as { text: string }[]).slice(before).map((c) => c.text).join('')
  }
  const far = await sentTo('term_2')
  assert.ok(far.includes('](/.dandori/images/WEB-1-a.png)') && !far.includes(dir!) && !far.includes('File: '), far)
  const here = await sentTo('term_1')
  assert.ok(here.includes(`](${dir}/.dandori/images/WEB-1-a.png)`) && here.includes('File: '), here)
})

test('an images folder that links outside the repo is neither read nor written', async () => {
  const w = await mounted()
  const todo = (await w.request('todos.add', { text: 'Broken header +web' })) as Todo
  await w.request('projects.connect', { name: 'web' })
  const outside = await mkdtemp(`${tmpdir()}/dandori-outside-`)
  try {
    await writeFile(`${outside}/private.png`, 'secret bytes')
    await mkdir(`${dir}/.dandori`, { recursive: true })
    await symlink(outside, `${dir}/.dandori/images`, 'junction')
    await assert.rejects(w.request('todos.image', { id: todo.id, name: 'private.png', part: 0 }), invalid(/outside the repo/))
    await assert.rejects(w.request('todos.openImage', { id: todo.id, name: 'private.png' }), invalid(/outside the repo/))
    await assert.rejects(w.request('todos.attach', part(todo.id, PNG)), invalid(/outside the repo/))
    assert.deepEqual(await readdir(outside), ['private.png'])
  } finally {
    await rm(outside, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('a pasted image is read back in parts and opened in a tab; no other file is', async () => {
  const w = await mounted()
  const todo = (await w.request('todos.add', { text: 'Broken header +web' })) as Todo
  await w.request('projects.connect', { name: 'web' })
  const big = PNG + 'A'.repeat(60_000)
  await w.request('todos.attach', part(todo.id, big.slice(0, 48_000), 0, 2))
  const { path } = (await w.request('todos.attach', part(todo.id, big.slice(48_000), 1, 2))) as { path: string }
  const name = path.slice(path.lastIndexOf('/') + 1)

  type Part = { type: string; parts: number; data: string }
  const first = (await w.request('todos.image', { id: todo.id, name, part: 0 })) as Part
  const rest = (await w.request('todos.image', { id: todo.id, name, part: 1 })) as Part
  assert.equal(first.type, 'image/png')
  assert.equal(first.parts, 2)
  assert.equal(first.data + rest.data, await readFile(`${dir}${path}`, 'base64'))

  await w.request('todos.openImage', { id: todo.id, name })
  assert.deepEqual(w.host.callsOf('editor.open').length, 1)
  assert.equal(w.host.callsOf('workspace.open').length, 1, 'the workspace is brought to the screen')
  assert.ok(JSON.stringify(w.host.callsOf('editor.open')).includes(path.slice(1)))

  for (const bad of ['../secret.png', 'sub/x.png', '.hidden.png', 'notes.md']) {
    await assert.rejects(w.request('todos.openImage', { id: todo.id, name: bad }), invalid(/must be an image/))
  }
  await assert.rejects(w.request('todos.image', { id: todo.id, name: 'gone.png', part: 0 }), invalid(/is not in/))
})

test('an image is refused without a connected project, with bytes that are not its type, out of order, or too big', async () => {
  const w = await mounted()
  const loose = (await w.request('todos.add', { text: 'No project' })) as Todo
  const todo = (await w.request('todos.add', { text: 'Broken header +web' })) as Todo
  await assert.rejects(w.request('todos.attach', part(todo.id, PNG)), invalid(/connect/i))
  await w.request('projects.connect', { name: 'web' })
  await assert.rejects(w.request('todos.attach', part(loose.id, PNG)), invalid(/project/i))
  await assert.rejects(w.request('todos.attach', part(todo.id, 'PHNjcmlwdD4=')), invalid(/not a PNG/))
  await assert.rejects(w.request('todos.attach', part(todo.id, PNG, 0, 1, { type: 'image/svg+xml' })), invalid(/PNG, JPEG/))
  await assert.rejects(w.request('todos.attach', part(todo.id, PNG, 1, 2, { upload: 'never-started' })), invalid(/again/))
  await assert.rejects(w.request('todos.attach', part(todo.id, PNG, 0, 5000)), invalid(/too big/))
  await assert.rejects(readdir(`${dir}/.dandori/images`), /ENOENT/)
})

test('a RIFF file that is not a WebP is refused, and a slow paste is not dropped for newer ones', async () => {
  const w = await mounted()
  const todo = (await w.request('todos.add', { text: 'Broken header +web' })) as Todo
  await w.request('projects.connect', { name: 'web' })
  const webp = { type: 'image/webp' }
  await assert.rejects(w.request('todos.attach', part(todo.id, btoa('RIFF\x24\x10\x00\x00WAVEfmt '), 0, 1, webp)), invalid(/not a WebP/))
  const real = (await w.request('todos.attach', part(todo.id, btoa('RIFF\x24\x10\x00\x00WEBPVP8 '), 0, 1, webp))) as { path: string }
  assert.match(real.path, /\.webp$/)

  const at = (upload: string, index: number) => part(todo.id, index ? 'AAAA' : PNG, index, 3, { upload })
  for (const upload of ['slow', 'b', 'c', 'd']) await w.request('todos.attach', at(upload, 0))
  await w.request('todos.attach', at('slow', 1))
  await w.request('todos.attach', at('e', 0))
  assert.ok(((await w.request('todos.attach', at('slow', 2))) as { path?: string }).path)
})
