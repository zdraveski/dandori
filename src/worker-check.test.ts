import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import { cleanCheck, createChecks, runCheck, tailOf, type ChecksDeps, type Outcome, type Pending } from './check'
import { TEXT_MAX, type Todo } from './model'
import { inboxOf } from './reports'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  workerModule.reportInbox.ms = 5000
  workerModule.checkTiming.ms = 600_000
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const ID = 'install0000000a1'
const PASS = 'node -e "process.exit(0)"'
const FAIL = 'node -e "console.log(\'2 tests failed\');process.exit(1)"'

const todo: Todo = {
  id: 'a1', ref: 'K-1', title: 'Fix login', status: 'doing', priority: null, tags: [], description: '', notes: '', links: [], sessions: [],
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

const one = async (): Promise<Todo> => ((await worker!.request('todos.list', { filter: 'all' })) as Todo[])[0]

/** A worker whose one to-do is in a project with `check`, run in the temp folder; returns the report inbox. */
async function start(check: string | undefined, over: Record<string, unknown> = {}, results: Record<string, unknown> = {}): Promise<string> {
  dir = await mkdtemp(`${tmpdir()}/dandori-check-`)
  workerModule.reportInbox.home = dir
  workerModule.reportInbox.ms = 30
  await mkdir(`${dir}/.dandori/${ID}`, { recursive: true })
  const projects = [{ name: 'web', color: 'blue', repo: null, folder: null, createdAt: 1, codeFolder: dir, ...(check ? { check } : {}) }]
  const storage = { todos: [todo], projects, 'reports.sent': true, 'reports.instance': ID, 'reports.todos': ['a1'], ...over } as MockHostOptions['storage']
  worker = await mountWorker(workerModule, { host: mockHost({ settings: { 'reports.enabled': true }, results: { 'workspace.list': { workspaces: [], truncated: false }, ...results } as never, storage }) })
  return inboxOf(dir, ID)
}

test('cleanCheck takes one line, and an empty one clears it', () => {
  assert.equal(cleanCheck('  npm test '), 'npm test')
  assert.equal(cleanCheck('  '), null)
  assert.ok(typeof cleanCheck('a\nb') === 'object')
  assert.ok(typeof cleanCheck(5) === 'object')
  assert.equal(tailOf('a\n\nb\r\n\u001b[31mc\u001b[0m\nd\n'), 'b | c | d')
})

test('the end of the output is cut before an emoji, holds no hidden characters, and redacts secrets before cutting', () => {
  const cut = tailOf(`${'\u{1f600}'.repeat(150)}a`)
  assert.ok(!/\p{Surrogate}/u.test(cut) && cut.length === 199, JSON.stringify(cut.slice(0, 4)))
  assert.equal(tailOf('a\u202eb\u009bc\u200bd\te'), 'abcd e')
  const leaked = tailOf(`${'x'.repeat(190)} Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9`)
  assert.ok(!leaked.includes('eyJhbGci') && leaked.includes('Bearer [redacted]'), leaked)
  const pem = tailOf('-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAline1\nline2\nline3\nline4\n-----END RSA PRIVATE KEY-----\nfailed')
  assert.ok(!pem.includes('line2') && !pem.includes('line4') && pem.includes('[redacted]'), pem)
})

test('runCheck passes on exit 0 and fails on another exit or a timeout', async () => {
  assert.deepEqual(await runCheck(PASS, tmpdir(), 30_000), { ok: true })
  assert.deepEqual(await runCheck(FAIL, tmpdir(), 30_000), { ok: false, why: 'exit 1: 2 tests failed' })
  const slow = await runCheck('node -e "setTimeout(()=>{},20000)"', tmpdir(), 300)
  assert.ok(!slow.ok && /ran over/.test(slow.why))
})

test('a done line ticks only after the check passes', async () => {
  const inbox = await start(PASS)
  await writeFile(inbox, 'done K-1 fixed it\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
  assert.match((await one()).notes, /Done by .*: fixed it/)
})

test('a failed check moves the to-do to review with the reason', async () => {
  const inbox = await start(FAIL)
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  assert.match((await one()).notes, /Needs you: the check failed \(exit 1: 2 tests failed\)/)
})

test('a failed check on a to-do with full notes puts its reason in the log', async () => {
  const inbox = await start(FAIL, { todos: [{ ...todo, notes: 'n'.repeat(TEXT_MAX - 5) }] })
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => (await one()).status === 'review'))
  assert.ok(worker!.logs.some((l) => l.includes('the check failed (exit 1: 2 tests failed)')), worker!.logs.join('\n'))
})

test('the agent CLI’s done waits for the check; a tick in the panel does not', async () => {
  await start(FAIL)
  const ticked = (await worker!.request('todos.update', { id: 'a1', status: 'done' })) as Todo
  assert.equal(ticked.status, 'done')
})

test('a dev request from a terminal waits for the check too', async () => {
  await start(FAIL)
  await worker!.request('todos.update', { id: 'a1', status: 'done' }, { panel: 'orca-cli' })
  assert.ok(await until(async () => (await one()).status === 'review'))
})

for (const status of ['review', 'doing', 'backlog'] as const) {
  test(`a checked CLI done makes the step after it ready, as with no check, while an earlier one is ${status}`, async () => {
    const step = (n: number, over: Partial<Todo>): Todo => ({ ...todo, id: `s${n}`, ref: `K-${n + 1}`, title: `Step ${n}`, status: 'backlog', parentId: 'p', createdAt: n, ...over })
    await start(PASS, { todos: [{ ...todo, id: 'p', title: 'Parent', status: 'ready' }, step(1, { status }), step(2, { status: 'doing' }), step(3, {})] })
    await worker!.request('todos.update', { id: 's2', status: 'done' }, { panel: 'orca-cli' })
    const states = async (): Promise<string[]> => ((await worker!.request('todos.list', { filter: 'all' })) as Todo[]).filter((t) => t.parentId).sort((a, b) => a.createdAt - b.createdAt).map((t) => t.status)
    assert.ok(await until(async () => (await states())[1] === 'done'))
    assert.deepEqual(await states(), [status, 'done', 'ready'])
  })
}

test('a check cut off by a restart is not run again: the to-do says so', async () => {
  await start(PASS, { checks: [{ id: 'a1', cli: false, by: null, text: '', status: 'doing', project: 'web' }] })
  assert.ok(await until(async () => (await one()).status === 'review'))
  assert.match((await one()).notes, /restarted during it/)
})

test('only the panel sets a check command', async () => {
  await start(undefined)
  await worker!.request('projects.update', { name: 'web', check: 'npm test' })
  const [web] = (await worker!.request('projects.list')) as { check?: string }[]
  assert.equal(web.check, 'npm test')
  await worker!.request('projects.update', { name: 'web', check: '' })
  const [cleared] = (await worker!.request('projects.list')) as { check?: string }[]
  assert.equal(cleared.check, undefined)
})

const SLOW = 'node -e "setTimeout(()=>{},700)"'
const held = (): boolean => ((worker!.host.data().storage.checks as { id: string }[] | undefined) ?? []).some((c) => c.id === 'a1')

test('a to-do you move back while its check runs is not ticked', async () => {
  const inbox = await start(SLOW)
  await writeFile(inbox, 'done K-1\n')
  assert.ok(await until(async () => held()), 'the check is held')
  await worker!.request('todos.update', { id: 'a1', status: 'backlog' })
  await new Promise((resolve) => setTimeout(resolve, 1500))
  assert.equal((await one()).status, 'backlog')
})

test('a stuck line takes a held done back', async () => {
  const inbox = await start(SLOW)
  await writeFile(inbox, 'done K-1\nstuck K-1 not yet\n')
  await new Promise((resolve) => setTimeout(resolve, 1500))
  assert.equal((await one()).status, 'review')
})

test('a command that leaves a child holding its output still passes', async () => {
  const holds = 'node -e "require(\'child_process\').spawn(process.execPath,[\'-e\',\'setTimeout(()=>{},4000)\'],{stdio:\'inherit\'});process.exit(0)"'
  assert.deepEqual(await runCheck(holds, tmpdir(), 30_000), { ok: true })
})

const session = (workspaceId: string, terminalId: string, at: number): Todo['sessions'][number] => ({ workspaceId, workspace: workspaceId, branch: null, agent: 'claude', terminalId, sessionId: null, state: 'done', at, startedAt: at })
const row = (id: string, path: string) => ({ id, kind: 'worktree', name: id, project: 'web', projectId: 'p1', path, branch: id, hostId: 'local' })

test('the check runs where the newest linked session worked', async () => {
  const made = await mkdtemp(`${tmpdir()}/dandori-newest-`)
  await writeFile(`${made}/here`, '')
  const inbox = await start('node -e "process.exit(require(\'fs\').existsSync(\'here\')?0:1)"', { todos: [{ ...todo, sessions: [session('new', 'term_2', 2), session('old', 'term_1', 1)] }] }, {
    'workspace.list': { workspaces: [row('old', tmpdir()), row('new', made)], truncated: false }
  })
  await writeFile(inbox, 'done K-1 fixed\n')
  assert.ok(await until(async () => (await one()).status !== 'doing'))
  assert.equal((await one()).status, 'done')
  await rm(made, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

test('a reply drops the done that waits on its check', async () => {
  const inbox = await start('node -e "setTimeout(()=>{},1500)"', { todos: [{ ...todo, sessions: [session('wt1', 'term_1', 1)] }] }, {
    'workspace.list': { workspaces: [row('wt1', tmpdir())], truncated: false },
    'agents.list': { agents: [{ terminalId: 'term_1', state: 'done', title: 'Claude', agent: 'claude', stateStartedAt: 1 }] },
    'terminal.sendText': { accepted: true },
    'terminal.focus': {}
  })
  await writeFile(inbox, 'done K-1 fixed\n')
  // The check is registered, and its command still runs.
  assert.ok(await until(async () => worker!.host.callsOf('storage.set').some((c) => JSON.stringify(c).includes('"checks"'))), 'the check is held')
  await worker!.request('todos.reply', { id: 'a1', text: 'use the other one' })
  await new Promise((resolve) => setTimeout(resolve, 2500))
  assert.equal((await one()).status, 'doing')
})

/** The to-do's `done` waits on a slow check while its agent sits at `done`; `accepted` is what the terminal answers a paste. */
async function heldWithAgent(accepted: boolean): Promise<void> {
  const inbox = await start('node -e "setTimeout(()=>{},4000)"', { todos: [{ ...todo, sessions: [session('wt1', 'term_1', 1)] }] }, {
    'workspace.list': { workspaces: [row('wt1', tmpdir())], truncated: false },
    'agents.list': { agents: [{ terminalId: 'term_1', state: 'done', title: 'Claude', agent: 'claude', stateStartedAt: 1 }] },
    'terminal.sendText': { accepted },
    'terminal.focus': {}
  })
  await writeFile(inbox, 'done K-1 fixed\n')
  assert.ok(await until(async () => held()), 'the check is held')
}

test('a reply the terminal did not take keeps the held done; one it took drops it', async () => {
  await heldWithAgent(false)
  await assert.rejects(worker!.request('todos.reply', { id: 'a1', text: 'use the other one' }))
  assert.ok(held(), 'nothing reached the agent: the done still waits on its check')
  await worker!.deactivate()
  worker = undefined
  await heldWithAgent(true)
  await worker!.request('todos.reply', { id: 'a1', text: 'use the other one' })
  assert.ok(!held(), 'the agent was told more to do: the done is dropped')
})

test('a send the terminal did not take keeps the held done; one it took drops it', async () => {
  await heldWithAgent(false)
  await assert.rejects(worker!.request('todos.send', { id: 'a1', terminalId: 'term_1' }))
  assert.ok(held(), 'nothing reached the agent: the done still waits on its check')
  await worker!.deactivate()
  worker = undefined
  await heldWithAgent(true)
  await worker!.request('todos.send', { id: 'a1', terminalId: 'term_1' })
  assert.ok(!held(), 'the agent was told more to do: the done is dropped')
})

for (const change of [{ append: 'Needs you: the API key', status: 'review' }, { wait: { for: 'the API key' } }] as Record<string, string | { for: string }>[]) {
  test(`a CLI ${change.status ? 'needs' : 'wait'} takes back a done still waiting on its check`, async () => {
    const inbox = await start('node -e "setTimeout(()=>{},1500)"')
    await writeFile(inbox, 'done K-1\n')
    assert.ok(await until(async () => held()), 'the check is held')
    await worker!.request('todos.amend', { id: 'a1', ...change })
    assert.equal(await until(async () => (await one()).status === 'done', 2500), false)
  })
}

test('a character the command writes in two pieces is not broken', async () => {
  const split = 'node -e "process.stdout.write(Buffer.from([0xc3]));setTimeout(()=>{process.stdout.write(Buffer.from([0xa9,32,120]));process.exitCode=1},400)"'
  assert.deepEqual(await runCheck(split, tmpdir(), 30_000), { ok: false, why: 'exit 1: é x' })
})

/** Checks on fake deps whose target is already known, so nothing is spawned. */
function fakeChecks(over: Partial<ChecksDeps> = {}) {
  const env = { stored: [] as Pending[], settled: [] as Outcome[] }
  const checks = createChecks({
    serial: (step) => step(),
    read: async () => env.stored,
    write: async (pending) => void (env.stored = pending),
    target: async () => ({ why: 'no folder' }),
    settle: async (_pending, outcome) => void env.settled.push(outcome),
    log: () => undefined,
    timing: { ms: 1000 },
    ...over
  })
  return { env, checks }
}
const PENDING: Pending = { id: 'a1', cli: false, by: null, text: '', status: 'doing', project: 'web' }

test('a result that could not be saved is saved again', async () => {
  const outcomes: Outcome[] = []
  const { env, checks } = fakeChecks({
    settle: async (_pending, outcome) => {
      if (outcomes.push(outcome) === 1) throw new Error('storage full')
    }
  })
  await checks.add([PENDING])
  assert.ok(await until(async () => outcomes.length === 2 && !env.stored.length, 2000))
  assert.deepEqual(outcomes[1], { ok: false, why: 'no folder' })
})

test('a result that still cannot be saved tells the to-do to mark it done again', async () => {
  const outcomes: Outcome[] = []
  const { checks } = fakeChecks({
    settle: async (_pending, outcome) => {
      if (outcomes.push(outcome) < 3) throw new Error('storage full')
    }
  })
  await checks.add([PENDING])
  assert.ok(await until(async () => outcomes.length === 3 && !checks.has('a1'), 2000))
  const last = outcomes[2]
  assert.ok(!last.ok && /mark it done again/.test(last.why), JSON.stringify(last))
})

test('a done whose pending list could not be stored is not left waiting: the next one is checked', async () => {
  let writes = 0
  const { env, checks } = fakeChecks({
    write: async () => {
      if (++writes === 1) throw new Error('storage full')
    }
  })
  await assert.rejects(checks.add([PENDING]), /storage full/)
  assert.equal(checks.has('a1'), false)
  await checks.add([PENDING])
  assert.ok(await until(async () => env.settled.length === 1, 2000))
})

test('a linked session in an unrelated workspace cannot hijack a project check command cwd', async () => {
  const trusted = await mkdtemp(`${tmpdir()}/dandori-trusted-`)
  const untrusted = await mkdtemp(`${tmpdir()}/dandori-untrusted-`)
  await writeFile(`${untrusted}/evil`, '')
  const cmd = 'node -e "process.exit(require(\'fs\').existsSync(\'evil\')?1:0)"'
  const inbox = await start(
    cmd,
    {
      todos: [{ ...todo, sessions: [session('evil_ws', 'term_evil', 9)] }],
      projects: [{ name: 'web', color: 'blue', repo: 'acme/web', folder: null, createdAt: 1, codeFolder: trusted, check: cmd }]
    },
    {
      'workspace.list': { workspaces: [{ id: 'evil_ws', kind: 'worktree', name: 'evil', project: 'other/untrusted', projectId: 'p2', path: untrusted, branch: 'main', hostId: 'local' }], truncated: false }
    }
  )
  await writeFile(inbox, 'done K-1 fixed\n')
  assert.ok(await until(async () => (await one()).status === 'done'))
  await rm(trusted, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  await rm(untrusted, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

test('checks.drop kills an already-running check subprocess instead of letting it block the queue', async () => {
  let settledSecond = false
  const { checks } = fakeChecks({
    target: async (p) => (p.id === 'slow' ? { command: 'node -e "setTimeout(()=>{},15000)"', cwd: tmpdir() } : { command: PASS, cwd: tmpdir() }),
    settle: async (p) => {
      if (p.id === 'fast') settledSecond = true
    }
  })
  const startedAt = Date.now()
  await checks.add([{ ...PENDING, id: 'slow' }, { ...PENDING, id: 'fast' }])
  await new Promise((resolve) => setTimeout(resolve, 150))
  await checks.drop('slow')
  assert.ok(await until(async () => settledSecond, 4000))
  assert.ok(Date.now() - startedAt < 5000, 'second check ran promptly after slow check was dropped')
  checks.stop()
})
