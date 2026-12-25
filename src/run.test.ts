import { afterEach, assert, test } from 'orca/testing'
import { NEEDS_YOU_LINE, TEXT_MAX, type Todo } from './model'
import { applyReports } from './reports'
import { createRunner, type RunDeps, type Runs } from './run'

let runners: ReturnType<typeof createRunner>[] = []
afterEach(() => {
  for (const r of runners) r.deactivate()
  runners = []
})

const todo = (id: string, ref: string, over: Partial<Todo> = {}): Todo => ({
  id,
  ref,
  parentId: null,
  title: ref,
  status: 'ready',
  priority: null,
  tags: [],
  project: null,
  description: '',
  notes: '',
  links: [],
  sessions: [],
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  ...over
})

function setup(initial: Todo[]) {
  let todos = initial
  let runs: Runs = {}
  const notices: { title: string; body: string }[] = []
  let chain: Promise<unknown> = Promise.resolve()
  const deps: RunDeps = {
    load: async () => todos,
    serial: (fn) => {
      const next = chain.then(fn)
      chain = next.catch(() => undefined)
      return next
    },
    read: async () => runs,
    write: async (next) => void (runs = structuredClone(next)),
    reportsOn: async () => true,
    checking: () => false,
    starting: () => false,
    freshRead: async () => undefined,
    workspace: async () => ({ name: 'web' }),
    agents: async () => [{ terminalId: 't1', state: 'working' }],
    launch: async (_step, _ws, _agent, wanted) => ((await wanted()) ? 't1' : null),
    inFile: async () => true,
    link: async (stepId, workspaceId, agent, terminalId) => {
      todos = todos.map((t) =>
        t.id === stepId
          ? { ...t, sessions: [...t.sessions, { workspaceId, workspace: 'web', branch: 'main', agent, terminalId, sessionId: null, state: 'working', at: 1, startedAt: 1 }] }
          : t
      )
    },
    notify: async (n) => void notices.push(n),
    log: () => undefined,
    timing: { ms: 5000, graceMs: 300_000, quietMs: 30_000, tickHoldMs: 5000 }
  }
  const runner = createRunner(deps)
  runners.push(runner)
  return {
    runner,
    get todos() {
      return todos
    },
    set todos(v: Todo[]) {
      todos = v
    },
    get runs() {
      return runs
    },
    notices
  }
}

test('runner.reported ends the run on done-gate hold when notes are full of protected Answered lines', async () => {
  const line = 'Answered: ' + 'a'.repeat(180)
  const fullNotes = Array.from({ length: Math.floor(TEXT_MAX / (line.length + 1)) }, () => line).join('\n')
  const parent = todo('p', 'K-1')
  const step = todo('s1', 'K-2', { parentId: 'p', description: '- [ ] unchecked item', notes: fullNotes })
  const env = setup([parent, step])

  await env.runner.start('p', 'w1', 'claude', 5)
  const before = env.todos
  const reports = [{ kind: 'done' as const, ref: 'K-2', text: 'finished' }]
  const applied = applyReports(before, reports, 100, new Set(['s1']), { gate: true })
  env.todos = applied.todos
  assert.equal(env.todos.find((t) => t.id === 's1')!.status, 'review')

  await env.runner.reported(reports, before, env.todos, undefined)
  assert.equal(env.runs.p.state, 'ended')
  assert.equal(env.runs.p.why, 'held: 1 checklist item still open')
})

test('runner.reported ends the run on done-gate hold when a prior gate line sits above a newer non-gate Needs you line', async () => {
  const parent = todo('p', 'K-1')
  const step = todo('s1', 'K-2', {
    parentId: 'p',
    description: '- [ ] unchecked item',
    notes: `${NEEDS_YOU_LINE} 1 checklist item still open: unchecked item\n\n${NEEDS_YOU_LINE} waiting for api key`
  })
  const env = setup([parent, step])

  await env.runner.start('p', 'w1', 'claude', 5)
  const before = env.todos
  const reports = [{ kind: 'done' as const, ref: 'K-2', text: 'finished' }]
  const applied = applyReports(before, reports, 100, new Set(['s1']), { gate: true })
  env.todos = applied.todos
  assert.equal(env.todos.find((t) => t.id === 's1')!.status, 'review')

  await env.runner.reported(reports, before, env.todos, undefined)
  assert.equal(env.runs.p.state, 'ended')
  assert.equal(env.runs.p.why, 'held: 1 checklist item still open')
})
