// An edit made in Dandori and not yet in its file survives a failure at any point of a read or a write.
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { platform, tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import type { Conflict, RefreshSummary } from './todofile'
import * as workerModule from './worker'

const LIST = `---
dandori: list
---

## Ready
- [ ] GEN-1 Fix login
`

const every = workerModule.folderPoll.ms
const defaultDebounce = workerModule.filesDebounce.ms
const isRoot = platform() !== 'win32' && (process as { getuid?: () => number }).getuid?.() === 0
let worker: TestWorker | undefined
let dir: string | undefined
/** The file writes into which fail, as `lock` left it. */
let locked: { folder: string; file: string } | undefined
/** Says whether this storage write fails. */
let failing: ((key: string) => boolean) | null = null
/** Runs before this storage write lands. */
let beforeStore: ((key: string) => Promise<void>) | null = null
const retry = { ...workerModule.writeRetry }

async function unlock(): Promise<void> {
  if (!locked) return
  await chmod(locked.folder, 0o755)
  await chmod(locked.file, 0o644)
  locked = undefined
}

/** Writes into `file` fail, as while another program holds it open: Windows refuses the rename over a read-only file, elsewhere its folder refuses the temp file. */
async function lock(folder: string, file: string): Promise<void> {
  await chmod(file, 0o444)
  await chmod(folder, 0o555)
  locked = { folder, file }
}

async function stop(): Promise<void> {
  failing = null
  beforeStore = null
  await unlock()
  await worker?.deactivate()
  worker = undefined
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
}

afterEach(async () => {
  await stop()
  workerModule.folderPoll.ms = every
  workerModule.filesDebounce.ms = defaultDebounce
  Object.assign(workerModule.writeRetry, retry)
})

const wait = (ms: number): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, ms))
/** Past the pause before a write pass, then a request queued behind it: a queued pass has run. */
const writePass = async (): Promise<void> => {
  await wait(120)
  await worker!.request('todos.list')
}

async function until(done: () => Promise<boolean> | boolean, why: string): Promise<void> {
  const deadline = Date.now() + 8000
  while (!(await done())) {
    if (Date.now() > deadline) assert.fail(`timed out: ${why}`)
    await wait(10)
  }
}

type Project = { folder: string; file: string; id: string }

/** One to-do `Fix login` in a connected project, as a file of its own or as a list line. `poll`: how often auto-reload looks. */
async function connected(kind: 'file' | 'list', poll = 600_000): Promise<Project> {
  workerModule.filesDebounce.ms = 20
  workerModule.folderPoll.ms = poll
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const folder = `${dir}/web/agent/todos`
  await mkdir(folder, { recursive: true })
  if (kind === 'list') await writeFile(`${folder}/todo-list.md`, LIST.replace('GEN-1', 'WEB-1'))
  const listing = {
    workspaces: [{ id: 'w0', kind: 'worktree', name: 'main', project: 'web', projectId: 'p0', path: `${dir}/web`, branch: 'main', hostId: 'local' }],
    truncated: false
  }
  const host = mockHost({ results: { 'workspace.list': listing, 'editor.open': { opened: true } } })
  const bridge = (host as unknown as { worker: { call: (method: string, params: { key: string }) => Promise<unknown> } }).worker
  const call = bridge.call.bind(bridge)
  bridge.call = async (method, params) => {
    if (method === 'storage.set') {
      await beforeStore?.(params.key)
      if (failing?.(params.key)) throw new Error('storage is full')
    }
    return call(method, params)
  }
  worker = await mountWorker(workerModule, { host })
  if (kind === 'file') {
    await worker.request('todos.add', { text: 'Fix login +web' })
    await worker.request('projects.connect', { name: 'web', folder: 'agent/todos' })
  } else {
    await worker.request('projects.add', { name: 'web' })
    await worker.request('projects.connect', { name: 'web', folder: 'agent/todos' })
  }
  const [todo] = (await worker.request('todos.list')) as Todo[]
  const file = `${folder}/${kind === 'file' ? 'WEB-1.md' : 'todo-list.md'}`
  await until(async () => (await readFile(file, 'utf8').catch(() => '')).includes('Fix login'), 'the file is written')
  await writePass()
  return { folder, file, id: todo.id }
}

const get = async (id: string): Promise<Todo> => (await worker!.request('todos.get', { id })) as Todo
const conflicts = (): Record<string, Conflict> => (worker!.host.data().storage['folders.conflicts'] as Record<string, Conflict> | undefined) ?? {}
const refresh = async (): Promise<RefreshSummary> => (await worker!.request('todos.refresh')) as RefreshSummary
/**
 * A Refresh while `lock` holds. Outside Windows the folder is what refuses, so a list's copy cannot be written either
 * and the Refresh fails: there the list cases cover a failed Refresh, not a merge that could not be written.
 */
const refreshLocked = (kind: 'file' | 'list'): Promise<unknown> =>
  kind === 'list' && platform() !== 'win32' ? refresh().catch((error: unknown) => assert.match(String(error), /EACCES/)) : refresh()
const update = (id: string, fields: Record<string, unknown>): Promise<unknown> => worker!.request('todos.update', { id, ...fields })
const change = async (file: string, from: string, to: string): Promise<void> => {
  const text = await readFile(file, 'utf8')
  assert.ok(text.includes(from), `${file} has no ${from}`)
  await writeFile(file, text.replace(from, to))
}
/** Dandori's priority as the file holds it. */
const PRIORITY = { file: /^priority: low$/m, list: /WEB-1 .*!low/ }

/**
 * Edits `fields` in Dandori while the file's title is changed outside, fails the nth storage write of `during`, for
 * every n it reaches, then lets the write pass and a Refresh run; `check` what is left.
 */
async function everyFailure(
  kind: 'file' | 'list',
  fields: Record<string, unknown>,
  during: () => Promise<unknown>,
  check: (project: Project, n: number) => Promise<void>
): Promise<void> {
  let n = 1
  for (; n < 30; n++) {
    const project = await connected(kind)
    await change(project.file, 'Fix login', 'Fix login on Safari')
    await update(project.id, fields)
    let writes = 0
    let failed: string | undefined
    failing = (key) => {
      if (++writes !== n) return false
      failed = key
      return true
    }
    await during().catch(() => undefined)
    failing = null
    await writePass()
    await refresh()
    await writePass()
    if (failed !== undefined) await check(project, n)
    await stop()
    if (failed === undefined) break
  }
  assert.ok(n > 2 && n < 30, `${n - 1} storage writes`)
}

for (const kind of ['file', 'list'] as const) {
  for (const [name, during] of [
    ['a Refresh', () => refresh()],
    ['a write pass', () => writePass()]
  ] as const) {
    test(`no failed storage write during ${name} loses a pending edit of a ${kind}`, async () => {
      await everyFailure(kind, { priority: 'low' }, during, async ({ file, id }, n) => {
        const todo = await get(id)
        assert.deepEqual([todo.title, todo.priority], ['Fix login on Safari', 'low'], `failed write ${n}`)
        const text = await readFile(file, 'utf8')
        assert.match(text, PRIORITY[kind], `failed write ${n}`)
        assert.match(text, /Fix login on Safari/, `failed write ${n}`)
      })
    })
  }
}

test('a conflict stays when a failure after it makes the read run again', async () => {
  await everyFailure('file', { title: 'Renamed in Dandori', priority: 'low' }, () => refresh(), async ({ folder, id }, n) => {
    const todo = await get(id)
    assert.deepEqual([todo.title, todo.priority], ['Fix login on Safari', 'low'], `failed write ${n}`)
    assert.equal(conflicts()[id]?.mine.title, 'Renamed in Dandori', `failed write ${n}`)
    assert.ok((await readdir(folder)).some((file) => file.startsWith('_')), `failed write ${n}`)
  })
})

/** A conflict on the title: changed outside and renamed in Dandori, then read by Refresh. */
async function titleConflict(kind: 'file' | 'list'): Promise<Project> {
  const project = await connected(kind)
  await change(project.file, 'Fix login', 'Fix login on Safari')
  await update(project.id, { title: 'Renamed in Dandori' })
  await refresh()
  assert.equal(conflicts()[project.id]?.mine.title, 'Renamed in Dandori', 'the conflict is recorded')
  return project
}
const useMine = (id: string): Promise<unknown> => worker!.request('todos.resolveConflict', { id, use: 'mine' })

for (const kind of ['file', 'list'] as const) {
  test(`Use mine on a ${kind} keeps its conflict until Dandori's version is saved, whichever storage write fails`, async () => {
    let n = 1
    for (; n < 30; n++) {
      const { file, id } = await titleConflict(kind)
      let writes = 0
      let failed: string | undefined
      failing = (key) => {
        if (++writes !== n) return false
        failed = key
        return true
      }
      const done = await useMine(id).then(
        () => true,
        () => false
      )
      failing = null
      // Says `has no conflict` when the failure lost it.
      if (!done) await useMine(id)
      await writePass()
      assert.equal((await get(id)).title, 'Renamed in Dandori', `failed write ${n} (${failed})`)
      assert.match(await readFile(file, 'utf8'), /Renamed in Dandori/, `failed write ${n} (${failed})`)
      assert.equal(id in conflicts(), false, `failed write ${n} (${failed})`)
      await stop()
      if (failed === undefined) break
    }
    assert.ok(n > 2 && n < 30, `${n - 1} storage writes`)
  })

  test(`Use mine on a ${kind} that cannot be written keeps Dandori's version through the next change outside`, async () => {
    if (isRoot) return
    const { folder, file, id } = await titleConflict(kind)
    await lock(folder, file)
    await useMine(id)
    await unlock()
    assert.ok(!/Renamed in Dandori/.test(await readFile(file, 'utf8')), 'the write failed')
    await change(file, 'Fix login on Safari', 'Fix login on Firefox')
    await refresh()
    await writePass()
    assert.equal(conflicts()[id]?.mine.title, 'Renamed in Dandori')
  })
}

test('Use mine leaves no second conflict when its read finds a newer one for the same to-do', async () => {
  const { file, id } = await titleConflict('list')
  // A Dandori edit of another field, changed outside too, neither read nor written yet.
  await change(file, 'WEB-1 Fix login on Safari', 'WEB-1 Fix login on Safari !high')
  await update(id, { priority: 'low' })
  await useMine(id)
  await writePass()
  const todo = await get(id)
  assert.deepEqual([todo.title, todo.priority], ['Renamed in Dandori', 'low'])
  assert.match(await readFile(file, 'utf8'), /WEB-1 Renamed in Dandori !low/)
  assert.deepEqual(conflicts(), {})
})

test('consecutive auto-reloads clashing on different fields preserve earlier status, doneAt, and priority', async () => {
  const { file, id } = await connected('file')
  // Clash 1: file changes status to doing while Dandori marks it done (with a real doneAt timestamp).
  await change(file, 'status: ready', 'status: doing')
  await update(id, { status: 'done' })
  const savedDoneAt = (await get(id)).doneAt
  assert.equal(typeof savedDoneAt, 'number', 'doneAt recorded on local done')
  await refresh()
  await writePass()
  const c1 = conflicts()[id]
  assert.equal(c1?.mine.status, 'done')
  assert.equal(c1?.mine.doneAt, savedDoneAt)
  assert.deepEqual(c1?.fields, ['status'])

  // Clash 2: file and Dandori now clash on priority before conflict 1 is resolved.
  await change(file, 'priority:', 'priority: high')
  await update(id, { priority: 'low' })
  await refresh()
  await writePass()
  const c2 = conflicts()[id]
  assert.equal(c2?.mine.status, 'done', 'earlier status conflict kept')
  assert.equal(c2?.mine.doneAt, savedDoneAt, 'earlier doneAt preserved alongside status')
  assert.equal(c2?.mine.priority, 'low', 'new priority conflict recorded')
  assert.deepEqual([...(c2?.fields ?? [])].sort(), ['priority', 'status'])

  // Resolving with Use mine restores both status (with original doneAt) and priority.
  await useMine(id)
  await writePass()
  const resolved = await get(id)
  assert.equal(resolved.status, 'done')
  assert.equal(resolved.doneAt, savedDoneAt)
  assert.equal(resolved.priority, 'low')
  assert.deepEqual(conflicts(), {})

  // Also check Use file clears a merged multi-field conflict cleanly.
  await change(file, 'status: done', 'status: ready')
  await update(id, { status: 'backlog' })
  await refresh()
  await writePass()
  await change(file, 'priority: low', 'priority: high')
  await update(id, { priority: 'med' })
  await refresh()
  await writePass()
  assert.deepEqual([...(conflicts()[id]?.fields ?? [])].sort(), ['priority', 'status'])
  await worker!.request('todos.resolveConflict', { id, use: 'file' })
  const keptFile = await get(id)
  assert.equal(keptFile.status, 'ready')
  assert.equal(keptFile.priority, 'high')
  assert.deepEqual(conflicts(), {})
})

for (const kind of ['file', 'list'] as const) {
  test(`a ${kind} that cannot be written keeps the Dandori edit through Refresh and auto-reload, and is written after`, async () => {
    if (isRoot) return
    workerModule.writeRetry.ms = 600_000
    const { folder, file, id } = await connected(kind, 100)
    await update(id, { priority: 'low' })
    await lock(folder, file)
    await writePass()
    const before = await readFile(file, 'utf8')
    assert.ok(!PRIORITY[kind].test(before), 'the write failed')
    await refresh()
    assert.equal((await get(id)).priority, 'low')
    assert.equal(await readFile(file, 'utf8'), before)
    // Another file changing makes auto-reload read the folder, this file with it.
    await unlock()
    await writeFile(`${folder}/other.md`, '---\ntitle: Typed elsewhere\n---\n')
    await lock(folder, file)
    await until(async () => ((await worker!.request('todos.list')) as Todo[]).length === 2, 'auto-reload reads the folder')
    await writePass()
    assert.equal((await get(id)).priority, 'low')
    assert.equal(await readFile(file, 'utf8'), before)
    await unlock()
    await refresh()
    assert.match(await readFile(file, 'utf8'), PRIORITY[kind])
    assert.equal((await get(id)).priority, 'low')
  })

  test(`an edit merged into a ${kind} that could not be written survives the next change outside`, async () => {
    if (isRoot) return
    const { folder, file, id } = await connected(kind)
    await change(file, 'Fix login', 'Fix login on Safari')
    await update(id, { priority: 'low' })
    await lock(folder, file)
    await refreshLocked(kind)
    await writePass()
    assert.ok(!PRIORITY[kind].test(await readFile(file, 'utf8')), 'the write failed')
    await unlock()
    await change(file, 'on Safari', 'on Firefox')
    // A second edit in Dandori, before anything reads the file.
    await update(id, { tags: ['auth'] })
    await refresh()
    await writePass()
    const todo = await get(id)
    assert.deepEqual([todo.title, todo.priority, todo.tags], ['Fix login on Firefox', 'low', ['auth']])
    assert.match(await readFile(file, 'utf8'), PRIORITY[kind])
    assert.match(await readFile(file, 'utf8'), /Fix login on Firefox/)
  })

  test(`an edit merged into a ${kind} that could not be written survives a change outside with no other edit`, async () => {
    if (isRoot) return
    const { folder, file, id } = await connected(kind)
    await change(file, 'Fix login', 'Fix login on Safari')
    await update(id, { priority: 'low' })
    await lock(folder, file)
    await refreshLocked(kind)
    await writePass()
    await unlock()
    await change(file, 'on Safari', 'on Firefox')
    await refresh()
    await writePass()
    assert.equal((await get(id)).priority, 'low')
    assert.match(await readFile(file, 'utf8'), PRIORITY[kind])
  })
}

test('a Refresh still says an edited file of a moved to-do was kept', async () => {
  const { file, id } = await connected('file')
  await change(file, 'Fix login', 'Typed in an editor')
  await update(id, { project: null })
  // The address it has with no project.
  const { ref } = await get(id)
  const read = await refresh()
  assert.deepEqual(read.kept, [{ file, note: `${ref} moved to No project; this edited file was kept and is not read. Delete it if you no longer need it` }])
  assert.match(await readFile(file, 'utf8'), /Typed in an editor/)
})

for (const kind of ['file', 'list'] as const) {
  test(`a ${kind} write that fails is tried again by itself, logged once and with no copy or conflict`, async () => {
    if (isRoot) return
    workerModule.writeRetry.ms = 100
    const { folder, file, id } = await connected(kind, 50)
    await lock(folder, file)
    await update(id, { priority: 'low' })
    await writePass()
    await wait(600)
    assert.ok(!PRIORITY[kind].test(await readFile(file, 'utf8')), 'the write failed')
    assert.equal(worker!.logs.filter((l) => l.includes('Could not write')).length, 1, worker!.logs.join('\n'))
    await unlock()
    await until(async () => PRIORITY[kind].test(await readFile(file, 'utf8')), 'written by itself')
    assert.deepEqual(conflicts(), {})
    assert.deepEqual((await readdir(folder)).filter((name) => name.startsWith('_') || name.endsWith('.tmp')), [])
  })

  test(`a ${kind} changed outside while blocked is read before the write is tried again`, async () => {
    if (isRoot) return
    workerModule.writeRetry.ms = 100
    const { folder, file, id } = await connected(kind, 50)
    await lock(folder, file)
    await update(id, { priority: 'low' })
    await writePass()
    await unlock()
    await change(file, 'Fix login', 'Fix login on Safari')
    await until(async () => PRIORITY[kind].test(await readFile(file, 'utf8')), 'written by itself')
    await writePass()
    assert.match(await readFile(file, 'utf8'), /Fix login on Safari/)
    const todo = await get(id)
    assert.deepEqual([todo.title, todo.priority], ['Fix login on Safari', 'low'])
    assert.deepEqual(conflicts(), {})
  })
}

test('a write that stays blocked is tried less and less often, and no more after deactivate', async () => {
  if (isRoot) return
  workerModule.writeRetry.ms = 100
  workerModule.writeRetry.maxMs = 400
  const { folder, file, id } = await connected('file', 50)
  const times: number[] = []
  failing = (key) => {
    if (key === 'folders.status') times.push(Date.now())
    return false
  }
  await lock(folder, file)
  await update(id, { priority: 'low' })
  await writePass()
  times.length = 0
  await wait(2200)
  assert.ok(times.length >= 2 && times.length <= 8, `${times.length} passes in 2.2 s`)
  await worker!.deactivate()
  await unlock()
  times.length = 0
  await wait(700)
  assert.equal(times.length, 0)
  assert.ok(!PRIORITY.file.test(await readFile(file, 'utf8')))
})

test('an address that could not be written into its list is written by itself', async () => {
  if (isRoot) return
  workerModule.writeRetry.ms = 100
  const { folder, file } = await connected('list', 50)
  await change(file, 'WEB-1 Fix login', 'WEB-1 Fix login\n- [ ] Fix logout')
  await lock(folder, file)
  await refresh()
  await unlock()
  await until(async () => /WEB-2 Fix logout/.test(await readFile(file, 'utf8')), 'the address is written')
})

test('Use mine keeps what the user chose over a newer conflict its own write makes', async () => {
  const { file, id } = await titleConflict('list')
  await update(id, { priority: 'low' })
  // Changed outside as its read stores the list, then again as its write does: that write is a second conflict.
  let saves = 0
  beforeStore = async (key) => {
    if (key !== 'todos' || saves >= 2) return
    if (++saves === 1) await change(file, 'on Safari', 'on Safari #one')
    else await change(file, '#one', '#one #two')
  }
  await useMine(id)
  beforeStore = null
  await writePass()
  assert.equal(saves, 2)
  const todo = await get(id)
  assert.deepEqual([todo.title, todo.priority], ['Renamed in Dandori', 'low'])
  assert.match(await readFile(file, 'utf8'), /WEB-1 Renamed in Dandori/)
  assert.deepEqual(conflicts(), {})
})

test('Use mine keeps a newer Dandori edit that its read merged and so resolved the conflict', async () => {
  const { file, id } = await connected('list')
  await change(file, 'WEB-1 Fix login', 'WEB-1 Fix login on Safari !high')
  await update(id, { title: 'Renamed in Dandori', priority: 'low' })
  await refresh()
  assert.deepEqual([...(conflicts()[id]?.fields ?? [])].sort(), ['priority', 'title'])
  await change(file, 'Fix login on Safari', 'Fix login on Safari #one')
  await update(id, { title: 'Newest' })
  await useMine(id)
  await writePass()
  const todo = await get(id)
  assert.deepEqual([todo.title, todo.priority, todo.tags], ['Newest', 'low', ['one']])
  assert.match(await readFile(file, 'utf8'), /WEB-1 Newest .*!low/)
  assert.deepEqual(conflicts(), {})
})

for (const kind of ['file', 'list'] as const) {
  test(`Use file on a ${kind} still keeps the file's version after a Use mine that failed in storage`, async () => {
    let n = 1
    for (; n < 30; n++) {
      const { file, id } = await titleConflict(kind)
      let writes = 0
      let failed: string | undefined
      failing = (key) => {
        if (++writes !== n) return false
        failed = key
        return true
      }
      const done = await useMine(id).then(
        () => true,
        () => false
      )
      failing = null
      await writePass()
      if (!done) {
        assert.ok(id in conflicts(), `failed write ${n} (${failed})`)
        await worker!.request('todos.resolveConflict', { id, use: 'file' })
        await writePass()
        assert.equal((await get(id)).title, 'Fix login on Safari', `failed write ${n} (${failed})`)
        assert.match(await readFile(file, 'utf8'), /Fix login on Safari/, `failed write ${n} (${failed})`)
      }
      await stop()
      if (failed === undefined) break
    }
    assert.ok(n > 2 && n < 30, `${n - 1} storage writes`)
  })
}

test('an edit whose storage write failed leaves the conflict as it was; one that was stored updates it', async () => {
  const { id } = await titleConflict('list')
  failing = (key) => key === 'todos'
  await assert.rejects(update(id, { title: 'Never stored' }))
  failing = null
  await writePass()
  assert.equal(conflicts()[id]?.mine.title, 'Renamed in Dandori', 'nothing was stored: the conflict keeps its version')
  await update(id, { title: 'Newest' })
  await writePass()
  assert.equal(conflicts()[id]?.mine.title, 'Newest')
})

test('Use mine after a restart keeps a title edited again since the conflict', async () => {
  const { file, id } = await titleConflict('list')
  await update(id, { title: 'Newest' })
  await writePass()
  const { host } = worker!
  await worker!.deactivate()
  worker = await mountWorker(workerModule, { host })
  await writePass()
  await useMine(id)
  await writePass()
  assert.equal((await get(id)).title, 'Newest')
  assert.match(await readFile(file, 'utf8'), /WEB-1 Newest/)
})

test('a write that fails is shown as a problem of the folder until it lands', async () => {
  if (isRoot) return
  workerModule.writeRetry.ms = 100
  const { folder, file, id } = await connected('file', 50)
  const problems = (): string[] => ((worker!.host.data().storage['folders.status'] ?? {}) as Record<string, { problems: { file: string; error: string }[] }>).web.problems.map((p) => `${p.file}: ${p.error}`)
  await lock(folder, file)
  await update(id, { priority: 'low' })
  await writePass()
  await wait(600)
  assert.equal(problems().length, 1, problems().join('\n'))
  assert.match(problems()[0], /^WEB-1\.md: could not be written/)
  await unlock()
  await until(async () => PRIORITY.file.test(await readFile(file, 'utf8')) && !problems().length, 'written, and the problem gone')
})

test('failed STORAGE_KEY write during project rename rolls back cleanly and keeps synced files intact', async () => {
  const { folder, file } = await connected('file')
  failing = (key) => key === 'todos'
  await assert.rejects(worker!.request('projects.update', { name: 'web', rename: 'Beta' }), /storage is full/)
  failing = null
  const storage = worker!.host.data().storage
  const projects = storage.projects as { name: string }[]
  assert.deepEqual(projects.map((p) => p.name), ['web'])
  assert.equal(storage['projects.renaming'], null)
  const files = storage.files as Record<string, { project: string }>
  assert.ok(Object.values(files).every((rec) => rec.project === 'web'))
  // Trigger a writePass via a harmless edit: WEB-1.md must NOT be deleted.
  await worker!.request('todos.add', { text: 'Second +web' })
  await writePass()
  assert.ok((await readdir(folder)).includes('WEB-1.md'), 'WEB-1.md was preserved')
  assert.match(await readFile(file, 'utf8'), /Fix login/)
})

test('failed PROJECTS_KEY write whose rollback also fails completes on writePass without deleting files or duplicating projects', async () => {
  const { folder, file, id } = await connected('file')
  let todoWrites = 0
  failing = (key) => key === 'projects' || (key === 'todos' && ++todoWrites > 1)
  await assert.rejects(worker!.request('projects.update', { name: 'web', rename: 'Beta' }), /storage is full/)
  failing = null
  const beforePass = worker!.host.data().storage
  assert.ok(beforePass['projects.renaming'], 'pending rename marker is kept when todos already moved and rollback could not revert them')
  // Trigger a writePass: finishRename runs first so files are not deleted and projects has no duplicate Beta.
  await update(id, { priority: 'low' })
  await writePass()
  const storage = worker!.host.data().storage
  const projects = storage.projects as { name: string; folder: string | null }[]
  assert.deepEqual(projects.map((p) => p.name), ['Beta'])
  assert.equal(projects[0].folder, 'agent/todos')
  assert.equal(storage['projects.renaming'], null)
  assert.ok((await readdir(folder)).includes('WEB-1.md'), 'WEB-1.md was preserved')
  assert.match(await readFile(file, 'utf8'), /priority: low/)
})

test('failed PROJECTS_KEY write whose rollback also fails completes on todos.refresh before writePass without deleting files or duplicating projects', async () => {
  const { folder, file } = await connected('file')
  let todoWrites = 0
  failing = (key) => key === 'projects' || (key === 'todos' && ++todoWrites > 1)
  await assert.rejects(worker!.request('projects.update', { name: 'web', rename: 'Beta' }), /storage is full/)
  failing = null
  assert.ok(worker!.host.data().storage['projects.renaming'])
  await refresh()
  const storage = worker!.host.data().storage
  const projects = storage.projects as { name: string; folder: string | null }[]
  assert.deepEqual(projects.map((p) => p.name), ['Beta'])
  assert.equal(projects[0].folder, 'agent/todos')
  assert.equal(storage['projects.renaming'], null)
  assert.ok((await readdir(folder)).includes('WEB-1.md'), 'WEB-1.md was preserved')
  assert.match(await readFile(file, 'utf8'), /Fix login/)
})

for (const kind of ['file', 'list'] as const) {
  test(`Use mine resolves parent field conflicts on a ${kind}, including setting and clearing parent`, async () => {
    const { folder, file } = await connected(kind)
    const web1 = (await worker!.request('todos.list') as Todo[])[0]
    const web2 = (await worker!.request('todos.add', { text: 'Second +web' })) as Todo
    const web3 = (await worker!.request('todos.add', { text: 'Third +web' })) as Todo
    await writePass()

    // Concurrently reparent WEB-2 under WEB-3 in the file and under WEB-1 in Dandori.
    if (kind === 'file') {
      const f2 = `${folder}/WEB-2.md`
      const text = await readFile(f2, 'utf8')
      await writeFile(f2, text.replace(/^status:/m, 'parent: WEB-3\nstatus:'))
    } else {
      const text = await readFile(file, 'utf8')
      const line2 = text.split('\n').find((l) => l.includes('WEB-2'))!
      await writeFile(file, text.replace(`${line2}\n`, '').replace(/(WEB-3[^\n]*\n)/, `$1  ${line2}\n`))
    }
    await update(web2.id, { parent: web1.id })
    await refresh()
    assert.ok(conflicts()[web2.id]?.fields?.includes('parent'), 'parent conflict recorded')
    assert.equal(conflicts()[web2.id]?.mine.parent, 'WEB-1')

    await useMine(web2.id)
    await writePass()
    assert.equal((await get(web2.id)).parentId, web1.id)
    assert.equal(web2.id in conflicts(), false)
    if (kind === 'file') {
      assert.match(await readFile(`${folder}/WEB-2.md`, 'utf8'), /^parent: WEB-1$/m)
    } else {
      const line2 = (await readFile(file, 'utf8')).split('\n').find((l) => l.includes('WEB-2'))!
      assert.ok(line2.includes('^WEB-1'), line2)
    }

    // Now concurrently reparent WEB-2 under WEB-3 in the file and clear parent to null in Dandori.
    if (kind === 'file') {
      const f2 = `${folder}/WEB-2.md`
      await writeFile(f2, (await readFile(f2, 'utf8')).replace(/^parent: WEB-1$/m, 'parent: WEB-3'))
    } else {
      const text = await readFile(file, 'utf8')
      await writeFile(file, text.replace('^WEB-1', '^WEB-3'))
    }
    await update(web2.id, { parent: null })
    await refresh()
    assert.ok(conflicts()[web2.id]?.fields?.includes('parent'), 'clear-parent conflict recorded')
    assert.equal(conflicts()[web2.id]?.mine.parent, null)

    await useMine(web2.id)
    await writePass()
    assert.equal((await get(web2.id)).parentId, null)
    assert.equal(web2.id in conflicts(), false)
    if (kind === 'file') {
      assert.ok(!/^parent:/m.test(await readFile(`${folder}/WEB-2.md`, 'utf8')))
    } else {
      const line2 = (await readFile(file, 'utf8')).split('\n').find((l) => l.includes('WEB-2'))!
      assert.ok(line2.startsWith('- ') && !line2.includes('^WEB-'), line2)
    }
  })
}
