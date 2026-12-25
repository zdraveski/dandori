import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, beforeEach, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import { DATA_NOTE } from './untrusted'
import type { ProjectInfo } from './projects'
import { type RefreshSummary, textHash, Conflict } from './todofile'
import * as workerModule from './worker'

/** The folder's files once the debounced writes match `want`, or as they are after 5 s. */
async function settledFiles(folder: string, want: string[]): Promise<string[]> {
  const deadline = Date.now() + 5000
  for (;;) {
    const have = (await readdir(folder).catch(() => [] as string[])).sort()
    if (have.join() === want.join() || Date.now() > deadline) return have
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

const wait = (ms: number): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits for `done` to hold, at most 8 s: the real poller and debounced writes, as mountWorker has no fake clock. */
async function until(done: () => Promise<boolean> | boolean, why: string): Promise<void> {
  const deadline = Date.now() + 8000
  while (!(await done())) {
    if (Date.now() > deadline) assert.fail(`timed out: ${why}`)
    await wait(50)
  }
}

const defaultDebounce = workerModule.filesDebounce.ms

let worker: TestWorker | undefined
let dir: string | undefined

beforeEach(() => {
  workerModule.filesDebounce.ms = 20
})

afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.filesDebounce.ms = defaultDebounce
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'

const conflicts = (): Record<string, Conflict> =>
  (worker!.host.data().storage['folders.conflicts'] as Record<string, Conflict> | undefined) ?? {}

const listing = (path: string, project = 'web') => ({
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project, projectId: 'p1', path, branch: 'main', hostId: 'local' }],
  truncated: false
})

test('every to-do gets a per-project ref; old ones are migrated oldest first; todos.get finds either way', async () => {
  const stored = [
    { id: 'b', title: 'Newer', project: 'web', createdAt: 2 },
    { id: 'a', title: 'Older', project: 'web', createdAt: 1 }
  ]
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: stored } }) })
  const added = (await worker.request('todos.add', { text: 'Third +Web' })) as Todo
  const loose = (await worker.request('todos.add', { text: 'Loose' })) as Todo
  assert.equal(added.ref, 'WEB-3')
  assert.equal(loose.ref, 'K-1')
  const list = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(Object.fromEntries(list.map((t) => [t.id, t.ref])), { a: 'WEB-1', b: 'WEB-2', [added.id]: 'WEB-3', [loose.id]: 'K-1' })

  assert.equal(((await worker.request('todos.get', { ref: 'web-2' })) as Todo).id, 'b')
  assert.equal(((await worker.request('todos.get', { id: 'a' })) as Todo).ref, 'WEB-1')
  assert.equal('file' in ((await worker.request('todos.get', { ref: 'WEB-1' })) as object), false)
  const moved = (await worker.request('todos.update', { id: 'a', project: 'api' })) as Todo
  assert.equal(moved.ref, 'API-1')
  assert.equal(((await worker.request('todos.get', { ref: 'WEB-1' })) as Todo).id, 'a', 'the address it gave up still finds it')
  const bad: Record<string, string>[] = [{}, { ref: 'WEB-9' }, { id: 'missing' }]
  for (const input of bad) await assert.rejects(worker.request('todos.get', input), invalid)
  await assert.rejects(worker.request('todos.refresh'), invalid)
})

test('send to session names an earlier agent’s work, but not the terminal it sends to', async () => {
  const mk = (terminalId: string, agent: string, at: number) => ({ workspaceId: 'wt1', workspace: 'web', branch: 'main', agent, terminalId, sessionId: null, state: 'done', at, startedAt: at })
  const sent = async (sessions: Record<string, string | number | null>[]): Promise<string> => {
    worker = await mountWorker(workerModule, {
      host: mockHost({
        storage: { todos: [{ id: 'a', title: 'Fix login', project: 'web', createdAt: 1, sessions }] },
        results: {
          'workspace.list': listing('/src/web'),
          'agents.list': { agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 's1' }] },
          'workspace.readContext': () => ({ workspaceId: 'wt1', branch: 'main', displayName: 'web', terminals: [{ id: 'term_1' }] }),
          'terminal.focus': { focused: true },
          'terminal.sendText': { accepted: true }
        }
      })
    })
    await worker.request('todos.send', { id: 'a', terminalId: 'term_1' })
    const [call] = worker.host.callsOf('terminal.sendText') as { text: string }[]
    await worker.deactivate()
    return call.text
  }
  const other = await sent([mk('term_0', 'codex', 5)])
  assert.ok(other.includes('Earlier work on this to-do: Codex worked on it in web · main'), other)
  assert.ok(other.includes('run git status and git diff first'), 'the target is in the same workspace')
  const own = await sent([mk('term_1', 'claude', 9)])
  assert.ok(!own.includes('Earlier work on this to-do'), 'the target terminal’s own session is skipped')
})

test('send to session: lists running agents everywhere, pastes the hand-off (showing another workspace first), links the session', async () => {
  const agents = (p: { workspaceId: string }) => ({
    agents:
      p.workspaceId === 'wt1'
        ? [
            { terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 's1' },
            { terminalId: null, title: null, agent: 'codex', state: 'done', stateStartedAt: 1 }
          ]
        : []
  })
  let focused = ['term_1']
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': listing('/src/web'),
        'agents.list': agents,
        'workspace.readContext': () => ({ workspaceId: 'wt1', branch: 'main', displayName: 'web', terminals: focused.map((id) => ({ id })) }),
        'terminal.focus': { focused: true },
        'terminal.sendText': { accepted: true }
      }
    })
  })
  assert.deepEqual(await worker.request('agents.running'), [
    { terminalId: 'term_1', agent: 'claude', title: 'Claude', state: 'done', workspaceId: 'wt1', workspace: 'web', branch: 'main' }
  ])
  const a = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('todos.update', { id: a.id, description: 'Line one\nLine two' })
  const sent = (await worker.request('todos.send', { id: a.id, terminalId: 'term_1' })) as Todo
  assert.deepEqual(worker.host.callsOf('terminal.sendText'), [
    { terminalId: 'term_1', text: `Work on this to-do: \x1b[200~${['Dandori to-do WEB-1: Fix login', DATA_NOTE, '<dandori-data part="description">\nLine one\nLine two\n</dandori-data>'].join('\n\n').replace(/\n/g, '\r')}\x1b[201~`, enter: true }
  ])
  assert.deepEqual(worker.host.callsOf('terminal.focus'), [], 'already in the focused workspace')
  assert.equal(sent.status, 'doing')
  assert.deepEqual(
    sent.sessions.map(({ at: _, startedAt: _start, ...s }) => s),
    [{ workspaceId: 'wt1', workspace: 'web', branch: 'main', agent: 'claude', terminalId: 'term_1', sessionId: 's1', state: 'working', from: 'ready' }]
  )
  focused = []
  await worker.request('todos.send', { id: a.id, terminalId: 'term_1' })
  assert.deepEqual(worker.host.callsOf('terminal.focus'), [{ terminalId: 'term_1' }], 'another workspace is shown first')
  await assert.rejects(worker.request('todos.send', { id: a.id, terminalId: 'term_x' }), invalid)
  await assert.rejects(worker.request('todos.send', { id: a.id }), invalid)
  assert.deepEqual(worker.refusals, [])
})

test('nothing is pasted into an agent that waits for the user: Enter could answer its prompt', async () => {
  let state = 'waiting'
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': listing('/src/web'),
        'agents.list': () => ({ agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state, stateStartedAt: 1, sessionId: 's1' }] }),
        'workspace.readContext': () => ({ workspaceId: 'wt1', branch: 'main', displayName: 'web', terminals: [{ id: 'term_1' }] }),
        'terminal.sendText': { accepted: true }
      }
    })
  })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  for (state of ['waiting', 'blocked']) {
    await assert.rejects(worker.request('todos.send', { id: added.id, terminalId: 'term_1' }), (e: unknown) => invalid(e) && /waits for you/.test((e as Error).message))
  }
  assert.deepEqual(worker.host.callsOf('terminal.sendText'), [])
  assert.deepEqual(((await worker.request('todos.get', { id: added.id })) as Todo).sessions ?? [], [])
})

test('a connected project writes <REF>.md in its folder, Refresh reads edits and deletions back, and file names are kept', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const todos = `${dir}/.dandori/todos`
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const a = (await worker.request('todos.add', { text: 'Fix: login #auth +web' })) as Todo
  await worker.request('todos.add', { text: 'Second +web' })
  await worker.request('todos.add', { text: 'Not in a repo' })
  const connected = (await worker.request('projects.connect', { name: 'web' })) as { project: ProjectInfo; read: RefreshSummary; written: number }
  assert.deepEqual([connected.project.repo, connected.project.folder, connected.project.sync?.state, connected.written], ['web', '.dandori/todos', 'ok', 2])
  assert.deepEqual(connected.read, { added: 0, updated: 0, removed: 0, errors: [] })
  assert.deepEqual((await readdir(todos)).sort(), ['WEB-1.md', 'WEB-2.md'])
  const text = await readFile(`${todos}/WEB-1.md`, 'utf8')
  assert.match(text, /^---\nid: .+\nref: WEB-1\ntitle: "Fix: login"\nstatus: ready\npriority:\nlabels: \[auth\]\n/)
  assert.equal(((await worker.request('todos.get', { ref: 'WEB-1' })) as { file?: string }).file, `${todos}/WEB-1.md`)

  await writeFile(
    `${todos}/WEB-1.md`,
    `${text.replace('status: ready', 'status: review').replace('## Notes\n', 'Repro steps\n\n## Notes\n\nfrom the file\n')}`
  )
  await rm(`${todos}/WEB-2.md`)
  await writeFile(`${todos}/idea.md`, '---\ntitle: From an agent\n---\n')
  assert.deepEqual(await worker.request('todos.refresh'), { added: 1, updated: 1, removed: 1, errors: [] })
  const list = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(list.map((t) => [t.ref, t.title, t.status]).sort(), [
    ['K-1', 'Not in a repo', 'ready'],
    ['WEB-1', 'Fix: login', 'review'],
    ['WEB-3', 'From an agent', 'ready']
  ])
  const updated = list.find((t) => t.id === a.id)!
  assert.equal(updated.description, 'Repro steps')
  assert.equal(updated.notes, 'from the file')
  // The agent's file keeps its name and its bytes until it changes in Dandori.
  assert.deepEqual(await settledFiles(todos, ['WEB-1.md', 'idea.md']), ['WEB-1.md', 'idea.md'])
  assert.equal(await readFile(`${todos}/idea.md`, 'utf8'), '---\ntitle: From an agent\n---\n')
  const idea = list.find((t) => t.ref === 'WEB-3')!
  assert.equal(((await worker.request('todos.get', { id: idea.id })) as { file?: string }).file, `${todos}/idea.md`)

  await worker.request('todos.update', { id: a.id, project: null })
  await worker.request('todos.refresh')
  assert.deepEqual(await settledFiles(todos, ['idea.md']), ['idea.md'])
  assert.deepEqual(await worker.request('todos.refresh'), { added: 0, updated: 0, removed: 0, errors: [] })
  assert.deepEqual(worker.refusals, [])
})

test('connecting never rewrites files already in the folder; a Dandori edit writes only that file', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const docs = `${dir}/docs`
  await mkdir(docs, { recursive: true })
  const plain = '# Launch checklist\n\nBook the venue first.\n'
  const fronted = '---\ntitle: Ship docs\nowner: sam\n---\nWrite the guide.\n'
  await writeFile(`${docs}/launch-checklist.md`, plain)
  await writeFile(`${docs}/ship-docs.md`, fronted)
  const unchanged = async (why: string, files = ['launch-checklist.md', 'ship-docs.md']): Promise<void> => {
    for (const name of files) assert.equal(await readFile(`${docs}/${name}`, 'utf8'), name === 'ship-docs.md' ? fronted : plain, `${name} ${why}`)
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const own = (await worker.request('todos.add', { text: 'Release notes +web' })) as Todo
  const connected = (await worker.request('projects.connect', { name: 'web', folder: 'docs' })) as { project: ProjectInfo; read: RefreshSummary; written: number }
  assert.deepEqual(connected.read, { added: 2, updated: 0, removed: 0, errors: [] })
  assert.deepEqual([connected.written, connected.project.sync?.state, connected.project.sync?.files], [1, 'ok', 3])
  await unchanged('after connect')
  assert.deepEqual((await readdir(docs)).sort(), ['WEB-1.md', 'launch-checklist.md', 'ship-docs.md'])
  const list = (await worker.request('todos.list')) as Todo[]
  const launch = list.find((t) => t.title === 'Launch checklist')!
  const ship = list.find((t) => t.title === 'Ship docs')!
  assert.match(launch.ref, /^WEB-[23]$/)
  assert.match(ship.ref, /^WEB-[23]$/)
  assert.equal(launch.description, 'Book the venue first.')
  assert.equal(((await worker.request('todos.get', { id: launch.id })) as { file?: string }).file, `${docs}/launch-checklist.md`)

  assert.deepEqual(await worker.request('todos.refresh'), { added: 0, updated: 0, removed: 0, errors: [] })
  await unchanged('after Refresh')
  await worker.request('todos.update', { id: own.id, title: 'Release notes v2' })
  const added = (await worker.request('todos.add', { text: 'Plan the launch +web' })) as Todo
  assert.equal(added.ref, 'WEB-4')
  assert.deepEqual(await settledFiles(docs, ['WEB-1.md', 'WEB-4.md', 'launch-checklist.md', 'ship-docs.md']), ['WEB-1.md', 'WEB-4.md', 'launch-checklist.md', 'ship-docs.md'])
  assert.match(await readFile(`${docs}/WEB-1.md`, 'utf8'), /\ntitle: Release notes v2\n/)
  await unchanged('after a sync pass')

  await worker.request('todos.update', { id: ship.id, status: 'doing' })
  await worker.request('todos.refresh')
  const text = await readFile(`${docs}/ship-docs.md`, 'utf8')
  assert.match(text, new RegExp(`^---\\nid: .+\\nref: ${ship.ref}\\ntitle: Ship docs\\nstatus: doing\\n`))
  assert.match(text, /\nowner: sam\n---\n\nWrite the guide\.\n/)
  await unchanged('when another to-do is edited', ['launch-checklist.md'])
  assert.deepEqual(worker.refusals, [])
})

test('a file edited outside is read before its to-do is written: its edits stay and its status wins', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const todos = `${dir}/.dandori/todos`
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': listing(dir), 'agent.launch': { terminalId: 'term_1' } } })
  })
  const a = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  await worker.request('todos.start', { id: a.id, workspaceId: 'wt1', agent: 'claude' })
  const file = ((await worker.request('todos.get', { id: a.id })) as { file: string }).file
  await until(async () => (await readFile(file, 'utf8')).includes('status: doing'), 'the doing status is written')
  // The agent edits the file on disk: description, a checked box, notes and `status: review`, with an `updated` older than the event that follows.
  const outside = [
    '---',
    `id: ${a.id}`,
    `ref: ${a.ref}`,
    'title: Fix login',
    'status: review',
    'priority:',
    'labels: []',
    'links: []',
    'created: 2020-01-01T00:00:00.000Z',
    'updated: 2020-01-01T00:00:00.000Z',
    'completed:',
    '---',
    '',
    'Check the callback URL on Safari.',
    '',
    '- [x] Reproduce the bug',
    '',
    '## Notes',
    '',
    'From the agent, with an older updated.',
    ''
  ].join('\n')
  await writeFile(file, outside)
  await worker.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'pane-1',
    terminalId: 'term_1',
    state: 'done',
    receivedAt: 1,
    mainAgent: { state: 'done', stateStartedAt: 1, outcome: 'success' }
  })
  await until(
    async () => ((await worker!.request('todos.list')) as Todo[]).find((t) => t.id === a.id)?.description === 'Check the callback URL on Safari.\n\n- [x] Reproduce the bug',
    'the outside description is read'
  )
  // The agent event's write lands within the debounce: the file must keep every outside edit.
  await wait(1000)
  const text = await readFile(file, 'utf8')
  assert.match(text, /^status: review$/m)
  assert.match(text, /Check the callback URL on Safari\./)
  assert.match(text, /- \[x\] Reproduce the bug/)
  assert.match(text, /From the agent, with an older updated\./)
  const todo = (await worker.request('todos.get', { id: a.id })) as Todo
  assert.equal(todo.status, 'review')
  assert.equal(todo.description, 'Check the callback URL on Safari.\n\n- [x] Reproduce the bug')
  assert.equal(todo.notes, 'From the agent, with an older updated.')
  assert.deepEqual(conflicts(), {}, 'both sides set review: nothing to resolve')
  assert.deepEqual(await readdir(todos), ['WEB-1.md'])
  assert.deepEqual(worker.refusals, [])
})

test('an outside edit and a Dandori edit of another field are both kept; the same field keeps the file and a conflict', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const a = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  const file = ((await worker.request('todos.get', { id: a.id })) as { file: string }).file
  await until(async () => (await readFile(file, 'utf8')).includes('title: Fix login'), 'the file is written')
  await worker.request('todos.update', { id: a.id, priority: 'med' })
  await until(async () => (await readFile(file, 'utf8')).includes('priority: med'), 'an edit to an unchanged file is written')
  assert.deepEqual(conflicts(), {})

  const outside = (await readFile(file, 'utf8'))
    .replace('title: Fix login', 'title: Fix login on Safari')
    .replace(/^updated: .*$/m, 'updated: 2020-01-01T00:00:00.000Z')
  await writeFile(file, outside)
  await worker.request('todos.update', { id: a.id, priority: 'low' })
  await until(async () => (await readFile(file, 'utf8')).includes('priority: low'), 'the priority is written over the read file')
  const text = await readFile(file, 'utf8')
  assert.match(text, /^title: Fix login on Safari$/m, 'the outside title stays')
  assert.match(text, /^priority: low$/m, 'the Dandori priority is written')
  assert.deepEqual(conflicts(), {}, 'the file did not change the priority: no conflict')
  const todo = (await worker.request('todos.get', { id: a.id })) as Todo
  assert.deepEqual([todo.title, todo.priority], ['Fix login on Safari', 'low'])

  await writeFile(file, (await readFile(file, 'utf8')).replace('title: Fix login on Safari', 'title: Fix login on Safari 17'))
  await worker.request('todos.update', { id: a.id, title: 'Fix the login' })
  await until(() => a.id in conflicts(), 'the conflict is recorded')
  assert.deepEqual([conflicts()[a.id].file, conflicts()[a.id].fields, conflicts()[a.id].mine.title], [file, ['title'], 'Fix the login'])
  await until(async () => ((await worker!.request('todos.get', { id: a.id })) as Todo).title === 'Fix login on Safari 17', 'the file wins')
  assert.match(await readFile(file, 'utf8'), /^title: Fix login on Safari 17$/m, 'the same field on both sides keeps the file')
})

test('a file renamed outside is not recreated by a write; its to-do follows the new name', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const todos = `${dir}/.dandori/todos`
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const a = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  const file = ((await worker.request('todos.get', { id: a.id })) as { file: string }).file
  await until(async () => (await readFile(file, 'utf8')).includes('title: Fix login'), 'the file is written')
  const renamed = `${todos}/renamed.md`
  await rename(file, renamed)
  await worker.request('todos.update', { id: a.id, priority: 'low' })
  await wait(700)
  assert.equal(await readFile(file, 'utf8').catch(() => null), null, 'the old name is not recreated')
  await until(async () => ((await worker!.request('todos.get', { id: a.id })) as { file?: string }).file === renamed, 'the to-do follows the new name')
  assert.deepEqual(await readdir(todos), ['renamed.md'])
  assert.match(await readFile(renamed, 'utf8'), /^title: Fix login$/m)
})

test('an outside rewrite without priority or dates keeps the Dandori edit and the body', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const a = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  const file = ((await worker.request('todos.get', { id: a.id })) as { file: string }).file
  await until(async () => (await readFile(file, 'utf8')).includes('title: Fix login'), 'the file is written')
  // The agent rewrites the file: no priority line, no dates, a new body.
  await writeFile(file, `---\nid: ${a.id}\nref: ${a.ref}\ntitle: Fix login\nstatus: doing\n---\n\nAgent edit 2\n`)
  await worker.request('todos.update', { id: a.id, priority: 'low' })
  await until(async () => (await readFile(file, 'utf8')).includes('priority: low'), 'the Dandori priority is written over the read file')
  await wait(700)
  const text = await readFile(file, 'utf8')
  assert.match(text, /^priority: low$/m, 'the file did not change the priority: Dandori keeps its own')
  assert.match(text, /Agent edit 2/)
  assert.equal(/1970-01-01/.test(text), false, 'never the epoch')
  assert.match(text, /^## Notes$/m, 'the heading is written even with empty notes')
  const todo = (await worker.request('todos.get', { id: a.id })) as Todo
  assert.deepEqual([todo.priority, todo.description], ['low', 'Agent edit 2'])
  assert.ok(todo.createdAt > 0)
})

test('reading a file without created keeps Dandori’s creation date and writes no epoch date', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const todos = `${dir}/.dandori/todos`
  await mkdir(todos, { recursive: true })
  await writeFile(`${todos}/WEB-1.md`, '---\nref: WEB-1\ntitle: Fix login\nstatus: doing\n---\n\nBody from the agent\n')
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  await worker.request('projects.add', { name: 'web' })
  await worker.request('projects.connect', { name: 'web' })
  const [read] = (await worker.request('todos.list')) as Todo[]
  assert.ok(read.createdAt > 0, 'reading a file without created gives the to-do Dandori’s creation date')
  // An outside edit, then a Dandori one: the merge reads the file first and writes once.
  await writeFile(`${todos}/WEB-1.md`, `---\nid: ${read.id}\nref: WEB-1\ntitle: Fix login\nstatus: doing\n---\n\nBody from the agent, longer.\n`)
  await worker.request('todos.update', { id: read.id, title: 'Fix login on Safari' })
  await until(async () => (await readFile(`${todos}/WEB-1.md`, 'utf8')).includes('title: Fix login on Safari'), 'the Dandori title is written over the read file')
  const text = await readFile(`${todos}/WEB-1.md`, 'utf8')
  assert.equal(/1970-01-01/.test(text), false, 'a file without created is not given the epoch')
  assert.match(text, /^created: \d{4}-\d{2}-\d{2}/m)
  assert.match(text, /Body from the agent, longer\./)
  const after = (await worker.request('todos.get', { id: read.id })) as Todo
  assert.equal(after.createdAt, read.createdAt)
  assert.ok(after.createdAt > 0)
})

test('a Dandori edit pending when the folder is read again survives the read', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const a = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  const file = ((await worker.request('todos.get', { id: a.id })) as { file: string }).file
  await until(async () => (await readFile(file, 'utf8')).includes('title: Fix login'), 'the file is written')
  const outside = (await readFile(file, 'utf8'))
    .replace('title: Fix login', 'title: Fix login on Safari')
    .replace(/^updated: .*$/m, 'updated: 2020-01-01T00:00:00.000Z')
  await writeFile(file, outside)
  await worker.request('todos.update', { id: a.id, priority: 'low' })
  // Refresh reads the folder before the debounced write: the read must not drop the pending edit.
  await worker.request('todos.refresh')
  await until(async () => (await readFile(file, 'utf8')).includes('priority: low'), 'the Dandori priority is written after the read')
  const text = await readFile(file, 'utf8')
  assert.match(text, /^title: Fix login on Safari$/m, 'the outside title stays')
  assert.match(text, /^priority: low$/m, 'the Dandori edit survives the read')
  assert.deepEqual(conflicts(), {})
  const todo = (await worker.request('todos.get', { id: a.id })) as Todo
  assert.deepEqual([todo.title, todo.priority], ['Fix login on Safari', 'low'])
})

/** A connected `web` with three to-dos in files, and a wait for the write pass to leave just `want`. */
async function threeFiles(others: string[] = []) {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const folder = `${dir}/.dandori/todos`
  // `others`: more repositories open in Orca, each a folder of that name below `dir`.
  const workspaces = [...listing(dir).workspaces, ...others.flatMap((name) => listing(`${dir}/${name}`, name).workspaces)]
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': { workspaces, truncated: false } } }) })
  const [a, b, c] = [] as Todo[]
  const added: Todo[] = [a, b, c]
  for (const [i, title] of ['One', 'Two', 'Three'].entries()) added[i] = (await worker.request('todos.add', { text: `${title} +web` })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  const edit = async (name: string, line: string): Promise<string> => {
    const text = `${await readFile(`${folder}/${name}`, 'utf8')}${line}\n`
    await writeFile(`${folder}/${name}`, text)
    return text
  }
  return { folder, added, edit, host: worker }
}

test('a removed to-do whose file was edited outside keeps the file; an unedited one is deleted', async () => {
  const { folder, added: [one, two], edit, host } = await threeFiles()
  const edited = await edit('WEB-1.md', 'typed in an editor')
  // A line ending rewrite (git) is not an edit.
  await writeFile(`${folder}/WEB-2.md`, (await readFile(`${folder}/WEB-2.md`, 'utf8')).replace(/\n/g, '\r\n'))
  await host.request('todos.remove', { id: one.id })
  await host.request('todos.remove', { id: two.id })
  assert.deepEqual(await settledFiles(folder, ['WEB-1.md', 'WEB-3.md']), ['WEB-1.md', 'WEB-3.md'])
  assert.equal(await readFile(`${folder}/WEB-1.md`, 'utf8'), edited)
  assert.deepEqual(host.refusals, [])
})

test('Refresh reports a to-do that came back from a kept file, and deleting it again removes the file', async () => {
  const { folder, added: [one], edit, host } = await threeFiles()
  await edit('WEB-1.md', 'typed in an editor')
  await host.request('todos.remove', { id: one.id })
  await host.request('todos.remove', { id: 'WEB-2' })
  await settledFiles(folder, ['WEB-1.md', 'WEB-3.md'])
  assert.deepEqual(await host.request('todos.refresh'), {
    added: 1,
    updated: 0,
    removed: 0,
    errors: [],
    kept: [{ file: `${folder}/WEB-1.md`, note: 'WEB-1 was deleted in Dandori; its file was still there, so it is back. Delete it again to remove both' }]
  })
  await host.request('todos.remove', { id: 'WEB-1' })
  assert.deepEqual(await settledFiles(folder, ['WEB-3.md']), ['WEB-3.md'])
})

test('Clear done keeps a file edited outside, even one with only a new front matter key', async () => {
  const { folder, added: [one, two], host } = await threeFiles()
  await host.request('todos.update', { id: one.id, status: 'done' })
  await host.request('todos.update', { id: two.id, status: 'done' })
  const read = (name: string): Promise<string> => readFile(`${folder}/${name}`, 'utf8')
  for (let i = 0; i < 100 && !(await read('WEB-2.md')).includes('status: done'); i++) await new Promise((r) => setTimeout(r, 50))
  const edited = (await read('WEB-1.md')).replace('ref: WEB-1\n', 'ref: WEB-1\nowner: sam\n')
  await writeFile(`${folder}/WEB-1.md`, edited)
  await host.request('todos.clearDone')
  assert.deepEqual(await settledFiles(folder, ['WEB-1.md', 'WEB-3.md']), ['WEB-1.md', 'WEB-3.md'])
  assert.equal(await read('WEB-1.md'), edited)
})

test('a moved to-do leaves its edited file: Refresh neither moves it back nor reads it, moving back never writes over it', async () => {
  const { folder, added: [one, two], edit, host } = await threeFiles()
  const edited = await edit('WEB-1.md', 'typed in an editor')
  await host.request('todos.update', { id: one.id, project: null })
  await host.request('todos.update', { id: two.id, project: null })
  await settledFiles(folder, ['WEB-1.md', 'WEB-3.md'])
  const note = `K-1 moved to No project; this edited file was kept and is not read. Delete it if you no longer need it`
  const where = async () => ((await host.request('todos.get', { id: one.id })) as Todo).project
  for (let pass = 0; pass < 2; pass++) {
    const summary = (await host.request('todos.refresh')) as RefreshSummary
    assert.deepEqual([summary.added, summary.updated, summary.removed, summary.kept], [0, 0, 0, [{ file: `${folder}/WEB-1.md`, note }]])
    assert.equal(await where(), null)
    assert.equal(await readFile(`${folder}/WEB-1.md`, 'utf8'), edited)
  }

  await host.request('todos.update', { id: one.id, project: 'web' })
  await host.request('todos.add', { text: 'Signal +web' })
  // WEB-1.md is taken by the edited file, so the new to-do's file shows that the write pass has run.
  assert.deepEqual(await settledFiles(folder, ['WEB-1.md', 'WEB-3.md', 'WEB-5.md']), ['WEB-1.md', 'WEB-3.md', 'WEB-5.md'])
  assert.equal(await readFile(`${folder}/WEB-1.md`, 'utf8'), edited, 'not written over')
  const read = (await host.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([read.updated, read.kept], [1, undefined])
  assert.equal(((await host.request('todos.get', { id: one.id })) as Todo).notes, 'typed in an editor')
})

test('deleting the kept file of a moved to-do never removes the to-do', async () => {
  const { folder, added: [one, two], edit, host } = await threeFiles()
  await edit('WEB-1.md', 'typed in an editor')
  await host.request('todos.update', { id: one.id, project: null })
  await host.request('todos.update', { id: two.id, project: null })
  await settledFiles(folder, ['WEB-1.md', 'WEB-3.md'])
  await host.request('todos.update', { id: one.id, project: 'web' })
  await rm(`${folder}/WEB-1.md`)
  const read = (await host.request('todos.refresh')) as RefreshSummary
  assert.equal(read.removed, 0)
  assert.equal(((await host.request('todos.get', { id: one.id })) as Todo).project, 'web')
})

test('board.open opens the large view on .dandori/To-dos of the focused workspace, kept out of git and reused', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  let context: unknown = { workspaceId: 'wt1', branch: 'main', displayName: 'web', terminals: [] }
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': listing(dir), 'workspace.readContext': () => context, 'editor.open': { opened: true } } })
  })
  assert.deepEqual(await worker.request('board.open'), { opened: true })
  assert.deepEqual(worker.host.callsOf('editor.open'), [{ workspaceId: 'wt1', path: '.dandori/To-dos' }])
  assert.match(await readFile(`${dir}/.dandori/To-dos`, 'utf8'), /^This file only opens the Dandori board/)
  assert.match(await readFile(`${dir}/.dandori/.gitignore`, 'utf8'), /\nTo-dos\n\.gitignore\n$/)

  await writeFile(`${dir}/.dandori/.gitignore`, 'mine\n')
  await worker.request('board.open')
  assert.equal(await readFile(`${dir}/.dandori/.gitignore`, 'utf8'), 'mine\n', 'an existing file is never overwritten')
  assert.deepEqual((await readdir(`${dir}/.dandori`)).sort(), ['.gitignore', 'To-dos'])
  assert.equal(worker.host.callsOf('editor.open').length, 2)

  context = null
  await assert.rejects(worker.request('board.open'), invalid)
  assert.deepEqual(worker.refusals, [])
})

test('disconnect and connect again keeps the edited file of a moved to-do, and says a deleted one came back', async () => {
  const { folder, added: [one, two], edit, host } = await threeFiles()
  const moved = await edit('WEB-1.md', 'typed in an editor')
  await edit('WEB-2.md', 'typed in an editor')
  await host.request('todos.update', { id: one.id, project: null })
  await host.request('todos.remove', { id: two.id })
  await host.request('projects.disconnect', { name: 'web' })
  const { read } = (await host.request('projects.connect', { name: 'web' })) as { read: RefreshSummary }
  assert.deepEqual(read.kept?.map((k) => k.note).sort(), [
    'K-1 moved to No project; this edited file was kept and is not read. Delete it if you no longer need it',
    'WEB-2 was deleted in Dandori; its file was still there, so it is back. Delete it again to remove both'
  ])
  await host.request('todos.add', { text: 'Signal +web' })
  await settledFiles(folder, ['WEB-1.md', 'WEB-2.md', 'WEB-3.md', 'WEB-4.md'])
  assert.equal(await readFile(`${folder}/WEB-1.md`, 'utf8'), moved)
  assert.equal(((await host.request('todos.get', { id: one.id })) as Todo).project, null)
})

test('a to-do moved while its project was disconnected keeps its edited file', async () => {
  const { folder, added: [one], edit, host } = await threeFiles()
  const edited = await edit('WEB-1.md', 'typed in an editor')
  await host.request('projects.disconnect', { name: 'web' })
  await host.request('todos.update', { id: one.id, project: null })
  await host.request('projects.connect', { name: 'web' })
  await host.request('todos.add', { text: 'Signal +web' })
  await settledFiles(folder, ['WEB-1.md', 'WEB-2.md', 'WEB-3.md', 'WEB-4.md'])
  assert.equal(await readFile(`${folder}/WEB-1.md`, 'utf8'), edited)
})

test('relinking to a repository that holds the edited file of a moved to-do keeps it', async () => {
  const { folder, added: [one], edit, host } = await threeFiles(['web2'])
  const edited = await edit('WEB-1.md', 'typed in an editor')
  const other = `${dir}/web2`
  await mkdir(`${other}/.dandori/todos`, { recursive: true })
  await writeFile(`${other}/.dandori/todos/WEB-1.md`, edited)
  await host.request('todos.update', { id: one.id, project: null })
  await host.request('projects.update', { name: 'web', repo: 'web2' })
  await host.request('todos.add', { text: 'Signal +web' })
  await settledFiles(`${other}/.dandori/todos`, ['WEB-1.md', 'WEB-2.md', 'WEB-3.md', 'WEB-4.md'])
  assert.equal(await readFile(`${other}/.dandori/todos/WEB-1.md`, 'utf8'), edited)
  assert.equal(await readFile(`${folder}/WEB-1.md`, 'utf8'), edited)
})

test('an untouched file of a to-do moved and renamed while disconnected never replaces the newer to-do, nor brings it back unsaid', async () => {
  const { folder, added: [one, two], host } = await threeFiles()
  const before = await readFile(`${folder}/WEB-1.md`, 'utf8')
  await host.request('projects.disconnect', { name: 'web' })
  await host.request('todos.update', { id: one.id, project: null, title: 'One renamed' })
  await host.request('todos.update', { id: two.id, project: null, title: 'Two renamed' })
  const { read } = (await host.request('projects.connect', { name: 'web' })) as { read: RefreshSummary }
  assert.ok(read.kept?.length === 2 && read.kept.every((k) => !k.note.includes('edited')), JSON.stringify(read.kept))
  const get = async (id: string): Promise<Todo | null> => (await host.request('todos.get', { id }).catch(() => null)) as Todo | null

  await host.request('todos.update', { id: one.id, project: 'web' })
  await host.request('todos.remove', { id: two.id })
  // Back in web it has a new address, so a new file; the old one stays as it was.
  const files = await settledFiles(folder, ['WEB-1.md', 'WEB-2.md', 'WEB-3.md', 'WEB-4.md'])
  assert.deepEqual(files, ['WEB-1.md', 'WEB-2.md', 'WEB-3.md', 'WEB-4.md'])
  assert.equal(await readFile(`${folder}/WEB-1.md`, 'utf8'), before, 'never written over')
  assert.match(await readFile(`${folder}/WEB-4.md`, 'utf8'), /title: One renamed/)
  const refreshed = (await host.request('todos.refresh')) as RefreshSummary
  assert.equal((await get(one.id))?.title, 'One renamed')
  assert.equal(refreshed.added, 1)
  assert.ok(refreshed.kept?.every((k) => !k.note.includes('edited')), JSON.stringify(refreshed.kept))
  assert.ok(refreshed.kept?.some((k) => k.note.startsWith('WEB-2 was deleted in Dandori; an older file of it')), JSON.stringify(refreshed.kept))
  const back = ((await host.request('todos.list')) as Todo[]).find((t) => t.title === 'Two')
  await host.request('todos.remove', { id: back!.id })
  assert.deepEqual(await settledFiles(folder, ['WEB-1.md', 'WEB-3.md', 'WEB-4.md']), ['WEB-1.md', 'WEB-3.md', 'WEB-4.md'])
})

test('the folder status lists an edited file a moved-back to-do has not been written over, until Refresh reads it', async () => {
  // Held off: auto-reload would read the file by itself, as Refresh does here.
  const every = workerModule.folderPoll.ms
  workerModule.folderPoll.ms = 600_000
  const { folder, added: [one, two], edit, host } = await threeFiles()
  workerModule.folderPoll.ms = every
  await edit('WEB-1.md', 'typed in an editor')
  await host.request('todos.update', { id: one.id, project: null })
  await host.request('todos.update', { id: two.id, project: null })
  await settledFiles(folder, ['WEB-1.md', 'WEB-3.md'])
  await host.request('todos.update', { id: one.id, project: 'web' })
  await host.request('todos.add', { text: 'Signal +web' })
  // WEB-1.md is taken by the edited file, so the new to-do's file shows that the write pass has run.
  assert.deepEqual(await settledFiles(folder, ['WEB-1.md', 'WEB-3.md', 'WEB-5.md']), ['WEB-1.md', 'WEB-3.md', 'WEB-5.md'])
  const unread = async (): Promise<string[] | undefined> => ((await host.request('projects.list')) as ProjectInfo[]).find((p) => p.name === 'web')!.sync?.unread
  let got = await unread()
  for (let i = 0; i < 100 && !got; i++, got = await unread()) await new Promise((r) => setTimeout(r, 50))
  assert.deepEqual(got, ['WEB-1.md'])
  await host.request('todos.refresh')
  assert.equal(await unread(), undefined)
})

/** The folder status's unread files of `web`, once a write pass lists some (or as they are after 5 s). */
async function unreadOf(host: TestWorker): Promise<string[] | undefined> {
  const unread = async (): Promise<string[] | undefined> => ((await host.request('projects.list')) as ProjectInfo[]).find((p) => p.name === 'web')!.sync?.unread
  let got = await unread()
  for (let i = 0; i < 100 && !got; i++, got = await unread()) await new Promise((r) => setTimeout(r, 50))
  return got
}

const copiesIn = async (folder: string): Promise<string[]> => (await readdir(folder)).filter((name) => name.startsWith('_') && name.endsWith('.md'))

/** The file's text once a write pass made it match (or as it is after 5 s). */
async function written(path: string, pattern: RegExp): Promise<string> {
  let text = await readFile(path, 'utf8')
  for (let i = 0; i < 100 && !pattern.test(text); i++) {
    await new Promise((r) => setTimeout(r, 50))
    text = await readFile(path, 'utf8')
  }
  return text
}

test('a file edited without a new `updated` is not written over: it is read first, and the Dandori edit is applied on top', async () => {
  const { folder, added: [one], edit, host } = await threeFiles()
  await edit('WEB-1.md', 'typed in an editor')
  await host.request('todos.update', { id: one.id, title: 'One renamed' })
  const text = await written(`${folder}/WEB-1.md`, /title: One renamed/)
  assert.match(text, /title: One renamed/)
  assert.match(text, /typed in an editor/, 'the file keeps what was typed in it')
  // Appended to the file, so below its `## Notes` heading.
  assert.match(((await host.request('todos.get', { id: one.id })) as Todo).notes, /typed in an editor/)
  assert.deepEqual(await copiesIn(folder), [], 'nothing was replaced, so no copy')
})

test('a field changed in Dandori and in the file keeps the file’s value, and what Dandori had is saved beside it', async () => {
  const { folder, added: [one], host } = await threeFiles()
  await writeFile(`${folder}/WEB-1.md`, (await readFile(`${folder}/WEB-1.md`, 'utf8')).replace('title: One', 'title: Typed title'))
  await host.request('todos.update', { id: one.id, title: 'One renamed' })
  for (let i = 0; i < 100 && (await copiesIn(folder)).length === 0; i++) await new Promise((r) => setTimeout(r, 50))
  const [copy] = await copiesIn(folder)
  assert.match(await readFile(`${folder}/${copy}`, 'utf8'), /title: One renamed/)
  assert.match(await readFile(`${folder}/WEB-1.md`, 'utf8'), /title: Typed title/)
  assert.equal(((await host.request('todos.get', { id: one.id })) as Todo).title, 'Typed title')
})

test('Refresh merges a pending edit the same way: the file’s value stays, and Dandori’s is saved and reported', async () => {
  const { folder, added: [one], host } = await threeFiles()
  await writeFile(`${folder}/WEB-1.md`, (await readFile(`${folder}/WEB-1.md`, 'utf8')).replace('title: One', 'title: Typed title'))
  await host.request('todos.update', { id: one.id, title: 'One renamed', priority: 'low' })
  const read = (await host.request('todos.refresh')) as RefreshSummary
  const [copy, ...more] = await copiesIn(folder)
  assert.deepEqual(more, [])
  assert.match(await readFile(`${folder}/${copy}`, 'utf8'), /title: One renamed/)
  assert.deepEqual(read.kept, [{ file: `${folder}/WEB-1.md`, note: `WEB-1 changed in Dandori and in this file; the file's title stays, and Dandori's version is saved in ${copy}` }])
  const text = await written(`${folder}/WEB-1.md`, /priority: low/)
  assert.match(text, /title: Typed title/)
  assert.match(text, /priority: low/, 'a field the file did not change keeps the Dandori edit')
})

test('a key added by hand is not dropped by the next write: the file is read first', async () => {
  const { folder, added: [one], host } = await threeFiles()
  const edited = (await readFile(`${folder}/WEB-1.md`, 'utf8')).replace('ref: WEB-1\n', 'ref: WEB-1\nowner: sam\n')
  await writeFile(`${folder}/WEB-1.md`, edited)
  await host.request('todos.update', { id: one.id, title: 'One renamed' })
  const text = await written(`${folder}/WEB-1.md`, /title: One renamed/)
  assert.match(text, /\nowner: sam\n/)
  assert.match(text, /title: One renamed/)
})

test('a file that is newer than the to-do wins at Refresh, and what Dandori had is saved beside it', async () => {
  const { folder, added: [one], host } = await threeFiles()
  const edited = (await readFile(`${folder}/WEB-1.md`, 'utf8'))
    .replace('title: One', 'title: Typed title')
    .replace(/\nupdated: .*\n/, '\nupdated: 2999-01-01T00:00:00.000Z\n')
  await writeFile(`${folder}/WEB-1.md`, edited)
  await host.request('todos.update', { id: one.id, title: 'One renamed' })
  for (let i = 0; i < 100 && (await copiesIn(folder)).length === 0; i++) await new Promise((r) => setTimeout(r, 50))
  await host.request('todos.refresh')
  assert.equal(((await host.request('todos.get', { id: one.id })) as Todo).title, 'Typed title')
  const [copy] = await copiesIn(folder)
  assert.match(await readFile(`${folder}/${copy}`, 'utf8'), /title: One renamed/)
})

test('an older file read at connect has its text saved, then matches its to-do', async () => {
  const { folder, added: [one], host } = await threeFiles()
  const before = await readFile(`${folder}/WEB-1.md`, 'utf8')
  await host.request('projects.disconnect', { name: 'web' })
  await host.request('todos.update', { id: one.id, title: 'One renamed' })
  await host.request('projects.connect', { name: 'web' })
  const [copy] = await copiesIn(folder)
  assert.equal(await readFile(`${folder}/${copy}`, 'utf8'), before)
  assert.match(await readFile(`${folder}/WEB-1.md`, 'utf8'), /title: One renamed/)
  // The next edit is written, not refused as a change in the file.
  await host.request('todos.update', { id: one.id, priority: 'high' })
  await host.request('todos.refresh')
  // Read once: `unreadOf` would wait 5 s for an entry that must not come.
  assert.equal(((await host.request('projects.list')) as ProjectInfo[]).find((p) => p.name === 'web')!.sync?.unread, undefined)
  assert.match(await readFile(`${folder}/WEB-1.md`, 'utf8'), /priority: high/)
})

test('a file `.dandoriignore` lists is never written over by a new to-do of its name', async () => {
  const { folder, host } = await threeFiles()
  await writeFile(`${folder}/.dandoriignore`, 'WEB-4.md\n')
  await writeFile(`${folder}/WEB-4.md`, 'my own notes\n')
  await host.request('todos.add', { text: 'Four +web' })
  const files = await settledFiles(folder, ['.dandoriignore', 'WEB-1.md', 'WEB-2.md', 'WEB-3.md', 'WEB-4-2.md', 'WEB-4.md'])
  assert.ok(files.includes('WEB-4-2.md'), files.join(', '))
  assert.equal(await readFile(`${folder}/WEB-4.md`, 'utf8'), 'my own notes\n')
})

test('a file holding another to-do\'s text is saved in a copy at Refresh, then written as its own to-do again', async () => {
  const { folder, added: [one, two], host } = await threeFiles()
  const pasted = await readFile(`${folder}/WEB-2.md`, 'utf8')
  await writeFile(`${folder}/WEB-1.md`, pasted)
  await host.request('todos.update', { id: two.id, title: 'Two renamed' })
  await host.request('todos.update', { id: one.id, title: 'One renamed' })
  assert.deepEqual(await unreadOf(host), ['WEB-1.md'])

  const read = (await host.request('todos.refresh')) as RefreshSummary
  const [copy, ...more] = await copiesIn(folder)
  assert.deepEqual([copy.startsWith('_WEB-1-'), more], [true, []])
  assert.equal(await readFile(`${folder}/${copy}`, 'utf8'), pasted)
  assert.deepEqual(read.kept, [{ file: `${folder}/WEB-1.md`, note: `WEB-1.md held WEB-2's id, and WEB-2 is newer in Dandori; the file's text is saved in ${copy}, and the file is WEB-1 again` }])
  assert.match(await readFile(`${folder}/WEB-1.md`, 'utf8'), /title: One renamed/)
  assert.match(await readFile(`${folder}/WEB-2.md`, 'utf8'), /title: Two renamed/)
  assert.equal(((await host.request('projects.list')) as ProjectInfo[]).find((p) => p.name === 'web')!.sync?.unread, undefined)
  const again = (await host.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([again.added, again.updated, again.removed, again.kept], [0, 0, 0, undefined])
})

test('a `_` file of the same name with other text is left alone: the copy gets another name, which is reported', async () => {
  const { folder, added: [one], edit, host } = await threeFiles()
  const edited = await edit('WEB-1.md', 'typed in an editor')
  const taken = `_WEB-1-${textHash(edited)}`
  await writeFile(`${folder}/${taken}.md`, 'my own notes\n')
  // Disconnected, the edit has no file to merge with: connecting again, the newer to-do replaces the file's text.
  const reconnect = async (title: string): Promise<RefreshSummary> => {
    await host.request('projects.disconnect', { name: 'web' })
    await host.request('todos.update', { id: one.id, title })
    return ((await host.request('projects.connect', { name: 'web' })) as { read: RefreshSummary }).read
  }
  const read = await reconnect('One renamed')
  assert.equal(await readFile(`${folder}/${taken}.md`, 'utf8'), 'my own notes\n')
  assert.equal(await readFile(`${folder}/${taken}-2.md`, 'utf8'), edited)
  assert.match(read.kept![0].note, new RegExp(`saved in ${taken}-2\\.md$`))

  // The same text is not saved twice.
  await writeFile(`${folder}/WEB-1.md`, edited)
  const again = await reconnect('One again')
  assert.match(again.kept![0].note, new RegExp(`saved in ${taken}-2\\.md$`))
  assert.deepEqual(await copiesIn(folder), [`${taken}-2.md`, `${taken}.md`].sort())
})

test('a renamed and edited file is not written again under its old name: it is read, then written under its new one', async () => {
  const { folder, added: [one], host } = await threeFiles()
  const edited = `${await readFile(`${folder}/WEB-1.md`, 'utf8')}long notes typed in the renamed file\n`
  await writeFile(`${folder}/login.md`, edited)
  await rm(`${folder}/WEB-1.md`)
  await host.request('todos.update', { id: one.id, priority: 'high' })
  const text = await written(`${folder}/login.md`, /priority: high/)
  assert.match(text, /priority: high/)
  assert.match(text, /long notes typed in the renamed file/)
  assert.deepEqual((await readdir(folder)).sort(), ['WEB-2.md', 'WEB-3.md', 'login.md'])

  const again = (await host.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([again.added, again.removed, again.kept], [0, 0, undefined])
  assert.deepEqual((await readdir(folder)).sort(), ['WEB-2.md', 'WEB-3.md', 'login.md'])
})

test('a renamed file is written, or removed with its to-do, under its new name', async () => {
  const { folder, added: [one, two], host } = await threeFiles()
  await rename(`${folder}/WEB-1.md`, `${folder}/login.md`)
  await host.request('todos.update', { id: one.id, title: 'One renamed' })
  await rename(`${folder}/WEB-2.md`, `${folder}/gone.md`)
  await host.request('todos.remove', { id: two.id })
  assert.deepEqual(await settledFiles(folder, ['WEB-3.md', 'login.md']), ['WEB-3.md', 'login.md'])
  for (let i = 0; i < 100 && !(await readFile(`${folder}/login.md`, 'utf8')).includes('One renamed'); i++) await new Promise((r) => setTimeout(r, 50))
  assert.match(await readFile(`${folder}/login.md`, 'utf8'), /title: One renamed/)
  const read = (await host.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([read.added, read.updated, read.removed, read.kept], [0, 0, 0, undefined])
})

/** A worker with the project `web` connected to `folder`, holding one to-do written as WEB-1.md, and a quick poller. */
async function oneWritten(): Promise<{ folder: string; id: string }> {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const folder = `${dir}/web/.dandori/todos`
  await mkdir(folder, { recursive: true })
  workerModule.folderPoll.ms = 100
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(`${dir}/web`) } }) })
  await worker.request('projects.add', { name: 'web' })
  await worker.request('projects.connect', { name: 'web' })
  const { id } = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await settledFiles(folder, ['WEB-1.md'])
  return { folder, id }
}
const folderState = (): string | undefined => (worker!.host.data().storage['folders.status'] as { web?: { state: string } } | undefined)?.web?.state

test('a folder that goes away is said to be missing with no other change', async () => {
  const { folder } = await oneWritten()
  await wait(700)
  await rename(folder, `${dir}/away`)
  try {
    await until(() => folderState() === 'no-folder', 'the status says the folder is missing')
  } finally {
    workerModule.folderPoll.ms = 2000
  }
})

test('an edit made while the folder was away is written when it is back', async () => {
  const { folder, id } = await oneWritten()
  try {
    await wait(700)
    await rename(folder, `${dir}/away`)
    await worker!.request('todos.update', { id, status: 'done' })
    await until(() => folderState() === 'no-folder', 'the status says the folder is missing')
    await wait(400)
    await rename(`${dir}/away`, folder)
    await until(async () => /status: done/.test(await readFile(`${folder}/WEB-1.md`, 'utf8')), 'the file takes the edit')
  } finally {
    workerModule.folderPoll.ms = 2000
  }
})

/** A worker with one agent in term_1 that takes each paste `accepts` says yes to. */
async function agentTaking(accepts: (nth: number) => boolean): Promise<TestWorker> {
  let n = 0
  return mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': listing('/src/web'),
        'agents.list': () => ({ agents: [{ terminalId: 'term_1', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 's1' }] }),
        'workspace.readContext': () => ({ workspaceId: 'wt1', branch: 'main', displayName: 'web', terminals: [{ id: 'term_1' }] }),
        'terminal.sendText': () => ({ accepted: accepts(++n) })
      }
    })
  })
}

test('a paste that fails part way closes the bracketed paste, unsubmitted', async () => {
  worker = await agentTaking((nth) => nth !== 2)
  const { id } = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('todos.update', { id, description: 'x'.repeat(9000) })
  await assert.rejects(worker.request('todos.send', { id, terminalId: 'term_1' }))
  assert.deepEqual(worker.host.callsOf('terminal.sendText').at(-1), { terminalId: 'term_1', text: '\x1b[201~', enter: false })
})

test('a to-do sent to a running agent leaves the queue', async () => {
  worker = await agentTaking(() => true)
  const { id } = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('queue.add', { id, agent: 'claude' })
  await worker.request('todos.send', { id, terminalId: 'term_1' })
  assert.deepEqual((worker.host.data().storage.queue as { items: unknown[] }).items, [])
})

test('an .md file too big to store is reported and skipped; the rest of its folder is read', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const todos = `${dir}/.dandori/todos`
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  await worker.request('todos.add', { text: 'Seed +web' })
  await worker.request('projects.connect', { name: 'web' })
  await writeFile(`${todos}/big.md`, `---\ntitle: Big\n---\n${'x'.repeat(300_000)}\n`)
  await writeFile(`${todos}/small.md`, '---\ntitle: Small\n---\n')
  const read = (await worker.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([read.added, read.removed], [1, 0])
  assert.match(read.errors.map((e) => `${e.file}: ${e.error}`).join('\n'), /big\.md: too big/)
  assert.deepEqual(((await worker.request('todos.list')) as Todo[]).map((t) => t.title).sort(), ['Seed', 'Small'])
  const projects = (await worker.request('projects.list')) as ProjectInfo[]
  assert.deepEqual(projects[0].sync?.problems.map((p) => p.file), ['big.md'])

  // One that was read and then grew keeps its to-do.
  await writeFile(`${todos}/small.md`, `---\ntitle: Small\n---\n${'x'.repeat(300_000)}\n`)
  const again = (await worker.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([again.added, again.removed], [0, 0])
  assert.equal(((await worker.request('todos.list')) as Todo[]).length, 2)
})

test('an edit made just after the project moved to another worktree goes into the files that are there, with no second file per to-do', async () => {
  dir = (await mkdtemp(`${tmpdir()}/dandori-test-`)).replace(/\\/g, '/')
  const [a, b] = [`${dir}/a/.dandori/todos`, `${dir}/b/.dandori/todos`]
  let at = `${dir}/a`
  await mkdir(at, { recursive: true })
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': () => listing(at) } }) })
  const first = (await worker.request('todos.add', { text: 'First +web' })) as Todo
  await worker.request('todos.add', { text: 'Second +web' })
  await worker.request('todos.add', { text: 'Third +web' })
  await worker.request('projects.connect', { name: 'web' })
  assert.deepEqual(await settledFiles(a, ['WEB-1.md', 'WEB-2.md', 'WEB-3.md']), ['WEB-1.md', 'WEB-2.md', 'WEB-3.md'])
  // The other worktree has two of them, one with text of its branch.
  await mkdir(b, { recursive: true })
  await writeFile(`${b}/WEB-1.md`, (await readFile(`${a}/WEB-1.md`, 'utf8')).replace('labels: []', 'labels: [branch]'))
  await writeFile(`${b}/WEB-2.md`, await readFile(`${a}/WEB-2.md`, 'utf8'))
  at = `${dir}/b`
  await worker.request('todos.update', { id: first.id, priority: 'high' })
  const names = ['WEB-1.md', 'WEB-2.md', 'WEB-3.md']
  await until(async () => (await readFile(`${b}/WEB-1.md`, 'utf8')).includes('priority: high'), 'the edit reaches the file that was there')
  await until(async () => (await readdir(b)).includes('WEB-3.md'), 'the one it did not have is written')
  // What the file held there is saved beside it: Dandori's version is newer.
  const copies = (await readdir(b)).filter((name) => name.startsWith('_'))
  assert.equal(copies.length, 1)
  assert.match(await readFile(`${b}/${copies[0]}`, 'utf8'), /labels: \[branch\]/)
  assert.deepEqual((await readdir(b)).filter((name) => !name.startsWith('_')).sort(), names)
  assert.match(await readFile(`${b}/WEB-1.md`, 'utf8'), /priority: high/)
  assert.deepEqual(((await worker.request('todos.list')) as Todo[]).map((t) => t.ref).sort(), ['WEB-1', 'WEB-2', 'WEB-3'])
  assert.deepEqual(await readdir(a), names, 'the folder left behind is not touched')
})

test('a to-do whose file vanished in another worktree is still in the first: an edit there first, or a reload, does not delete it', async () => {
  dir = (await mkdtemp(`${tmpdir()}/dandori-test-`)).replace(/\\/g, '/')
  const [a, b] = [`${dir}/a/.dandori/todos`, `${dir}/b/.dandori/todos`]
  let at = `${dir}/a`
  await mkdir(at, { recursive: true })
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': () => listing(at) } }) })
  const first = (await worker.request('todos.add', { text: 'First +web' })) as Todo
  const second = (await worker.request('todos.add', { text: 'Second +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  await mkdir(b, { recursive: true })
  for (const name of ['WEB-1.md', 'WEB-2.md']) await writeFile(`${b}/${name}`, await readFile(`${a}/${name}`, 'utf8'))
  at = `${dir}/b`
  await worker.request('todos.refresh')
  await rm(`${b}/WEB-1.md`)
  assert.equal(((await worker.request('todos.refresh')) as RefreshSummary).removed, 1)
  at = `${dir}/a`
  await worker.request('todos.update', { id: second.id, priority: 'high' })
  await until(async () => (await readFile(`${a}/WEB-2.md`, 'utf8')).includes('priority: high'), 'the edit is written')
  await wait(100)
  assert.deepEqual((await readdir(a)).sort(), ['WEB-1.md', 'WEB-2.md'])
  assert.deepEqual(await worker.request('todos.refresh'), { added: 1, updated: 0, removed: 0, errors: [] })
  assert.deepEqual(((await worker.request('todos.list')) as Todo[]).map((t) => t.id).sort(), [first.id, second.id].sort())
  await wait(100)
  assert.deepEqual((await readdir(a)).sort(), ['WEB-1.md', 'WEB-2.md'])
})

test('a to-do whose file vanished, brought back by Restore and then deleted, stays deleted', async () => {
  const { folder, id } = await oneWritten()
  workerModule.reportInbox.home = dir!
  try {
    await worker!.request('todos.add', { text: 'Second +web' })
    await settledFiles(folder, ['WEB-1.md', 'WEB-2.md'])
    const out = (await worker!.request('data.export')) as { path: string }
    await rm(`${folder}/WEB-1.md`)
    await worker!.request('todos.refresh')
    assert.deepEqual(((await worker!.request('todos.list')) as Todo[]).map((t) => t.ref), ['WEB-2'])
    await worker!.request('data.restore', { path: out.path })
    await settledFiles(folder, ['WEB-1.md', 'WEB-2.md'])
    await worker!.request('todos.remove', { id })
    assert.deepEqual(await settledFiles(folder, ['WEB-2.md']), ['WEB-2.md'])
    assert.equal(((await worker!.request('todos.refresh')) as RefreshSummary).added, 0)
    assert.deepEqual(((await worker!.request('todos.list')) as Todo[]).map((t) => t.ref), ['WEB-2'])
  } finally {
    workerModule.reportInbox.home = null
  }
})

test('a conflict found on connecting again names the to-do’s file', async () => {
  dir = (await mkdtemp(`${tmpdir()}/dandori-test-`)).replace(/\\/g, '/')
  const file = `${dir}/.dandori/todos/WEB-1.md`
  await mkdir(`${dir}/.dandori/todos`, { recursive: true })
  const text = '---\nid: x\nref: WEB-1\ntitle: Fix login\nstatus: ready\nupdated: 2026-12-01T10:00:00.000Z\n---\n'
  await writeFile(file, text)
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  await worker.request('projects.add', { name: 'web' })
  await worker.request('projects.connect', { name: 'web' })
  await worker.request('projects.disconnect', { name: 'web' })
  await worker.request('todos.update', { id: 'x', title: 'Mine' })
  await writeFile(file, text.replace('Fix login', 'Theirs').replace('2026-12-01', '2099-12-01'))
  await worker.request('projects.connect', { name: 'web' })
  assert.deepEqual([conflicts().x?.file, conflicts().x?.fields], [file, ['title']])
})

test('a copy saved by the write just before a read of the folder is still told in its status after that read', async () => {
  const { folder, id } = await oneWritten()
  const warnings = async (): Promise<string[]> =>
    ((await worker!.request('projects.list')) as ProjectInfo[])[0].sync?.problems.filter((p) => p.level === 'warning').map((p) => p.error) ?? []
  try {
    // The edit is not written until the poller, which sees the file changed, writes it and then reads the folder.
    workerModule.filesDebounce.ms = 60_000
    const text = await readFile(`${folder}/WEB-1.md`, 'utf8')
    await worker!.request('todos.update', { id, title: 'Mine' })
    await writeFile(`${folder}/WEB-1.md`, text.replace('title: Fix login', 'title: Theirs'))
    await until(() => conflicts()[id] !== undefined, 'the conflict')
    // The read that follows is over once the worker answers.
    await wait(300)
    const told = await warnings()
    assert.equal(told.length, 1, told.join('\n'))
    assert.match(told[0], /changed in Dandori and in this file; the file's title stays, and Dandori's version is saved in _WEB-1-/)
    // The next read, with nothing to say, clears it as before.
    await worker!.request('todos.refresh')
    assert.deepEqual(await warnings(), [])
  } finally {
    workerModule.filesDebounce.ms = 20
    workerModule.folderPoll.ms = 2000
  }
})

test('a write that restores an emptied file clears its problem', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const file = `${dir}/.dandori/todos/WEB-1.md`
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const todo = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  await worker.request('todos.add', { text: 'Second +web' })
  await worker.request('projects.connect', { name: 'web' })
  const problems = async (): Promise<string[]> => ((await worker!.request('projects.list')) as ProjectInfo[])[0].sync?.problems.map((p) => `${p.file}: ${p.error}`) ?? []
  await writeFile(file, '')
  await writeFile(`${dir}/.dandori/todos/WEB-2.md`, '')
  await worker.request('todos.refresh')
  assert.match((await problems()).join('\n'), /^WEB-1\.md: the file is empty.*\nWEB-2\.md: the file is empty/)
  await worker.request('todos.update', { id: todo.id, title: 'Fix the login' })
  await until(async () => (await readFile(file, 'utf8')).includes('title: Fix the login'), 'the file is written again')
  await until(async () => (await problems()).length < 2, 'the problem goes')
  assert.match((await problems()).join('\n'), /^WEB-2\.md: the file is empty[^\n]*$/, 'the other file still has its own')
})

test('a to-do deleted in Dandori stays deleted: a refresh at once, a folder that was away, a repo that was closed', async () => {
  dir = (await mkdtemp(`${tmpdir()}/dandori-test-`)).replace(/\\/g, '/')
  const folder = `${dir}/.dandori/todos`
  let open = true
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': () => (open ? listing(dir!) : { workspaces: [], truncated: false }) } }) })
  const ids: string[] = []
  for (const text of ['One', 'Two', 'Three', 'Four']) ids.push(((await worker.request('todos.add', { text: `${text} +web` })) as Todo).id)
  await worker.request('projects.connect', { name: 'web' })
  const refs = async (): Promise<string[]> => ((await worker!.request('todos.list')) as Todo[]).map((t) => t.ref).sort()

  await worker.request('todos.remove', { id: ids[0] })
  const read = (await worker.request('todos.refresh')) as RefreshSummary
  assert.deepEqual([read.added, read.kept], [0, undefined])
  assert.deepEqual(await refs(), ['WEB-2', 'WEB-3', 'WEB-4'])
  assert.deepEqual((await readdir(folder)).sort(), ['WEB-2.md', 'WEB-3.md', 'WEB-4.md'])

  await rename(folder, `${dir}/away`)
  await worker.request('todos.remove', { id: ids[1] })
  await wait(200)
  await rename(`${dir}/away`, folder)
  await worker.request('todos.refresh')
  assert.deepEqual(await refs(), ['WEB-3', 'WEB-4'])

  open = false
  await worker.request('todos.remove', { id: ids[2] })
  await wait(200)
  open = true
  await worker.request('todos.refresh')
  assert.deepEqual(await refs(), ['WEB-4'])
  await worker.request('todos.refresh')
  assert.deepEqual(await refs(), ['WEB-4'])
})

test('a to-do whose file goes away and comes back has its estimate and Activity again', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-test-`)
  const file = `${dir}/.dandori/todos/WEB-1.md`
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const todo = (await worker.request('todos.add', { text: 'Fix login +web' })) as Todo
  const other = (await worker.request('todos.add', { text: 'Second +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  await worker.request('todos.estimate', { id: todo.id, estimate: '2h' })
  await worker.request('todos.update', { id: todo.id, priority: 'high' })
  await until(async () => (await readFile(file, 'utf8')).includes('priority: high'), 'the edit is written')
  const activity = async (): Promise<unknown> => await worker!.request('todos.activity', { id: todo.id })
  const before = await activity()
  await rename(file, `${dir}/WEB-1.md`)
  assert.equal(((await worker.request('todos.refresh')) as RefreshSummary).removed, 1)
  // Saves while it is away, a removal among them, keep what is held for it.
  await worker.request('todos.update', { id: other.id, priority: 'low' })
  await worker.request('todos.remove', { id: other.id })
  await wait(200)
  await rename(`${dir}/WEB-1.md`, file)
  assert.equal(((await worker.request('todos.refresh')) as RefreshSummary).added, 1)
  const list = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(list.map((t) => [t.id, t.ref]), [[todo.id, 'WEB-1']])
  assert.deepEqual(await activity(), before)
  // Deleted for good, it takes them along.
  await worker.request('todos.remove', { id: todo.id })
  await wait(200)
  const stored = worker.host.data().storage as Record<string, Record<string, unknown>>
  assert.deepEqual([Object.keys(stored.activity), Object.keys(stored.effort)], [[], []])
})

test('writeFiles stores the hash of the serialized file in files so refresh sees no false diff', async () => {
  dir = (await mkdtemp(`${tmpdir()}/dandori-test-`)).replace(/\\/g, '/')
  const file = `${dir}/.dandori/todos/WEB-1.md`
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': listing(dir) } }) })
  const todo = (await worker.request('todos.add', { text: 'Check raw hash +web' })) as Todo
  await worker.request('projects.connect', { name: 'web' })
  await worker.request('todos.update', { id: todo.id, description: 'Body text' })
  await until(async () => (await readFile(file, 'utf8')).includes('Body text'), 'file written')
  const onDisk = await readFile(file, 'utf8')
  const expected = textHash(onDisk)
  await until(() => {
    const synced = (worker!.host.data().storage['files'] ?? {}) as Record<string, { raw?: string }>
    const key = Object.keys(synced).find((k) => k.endsWith('/WEB-1.md'))
    return !!key && synced[key].raw === expected
  }, 'SyncRecord.raw matches hash of serialized file on disk')
})
