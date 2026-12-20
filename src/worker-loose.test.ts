import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(() => worker?.deactivate())

const WORKSPACES = {
  workspaces: [{ id: 'wt1', kind: 'worktree', name: 'feat', project: 'web', projectId: 'p1', path: '/src/web', branch: 'feat', hostId: 'local' }],
  truncated: false
}

type Listed = { terminalId: string; state: string; title: string | null; agent: string; stateStartedAt: number; sessionId?: string; task?: { title: string } | null }
const row = (over: Partial<Listed> = {}): Listed => ({ terminalId: 'term_1', state: 'working', title: '✳ Fix the login', agent: 'claude', stateStartedAt: 5, sessionId: 's1', ...over })

async function mount(rows: Listed[], focused = true): Promise<TestWorker> {
  return mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': WORKSPACES,
        'agents.list': () => ({ agents: rows }),
        'terminal.focus': { focused },
        'workspace.open': { opened: true }
      }
    })
  })
}
const todos = async (): Promise<Todo[]> => (await worker!.request('todos.list')) as Todo[]
type Made = { todo: Todo; created: boolean }

test('agents.live lists each agent with its title, state and workspace', async () => {
  worker = await mount([row(), row({ terminalId: 'term_2', state: 'blocked', title: 'Claude', sessionId: 's2', task: { title: 'Ship it' } })])
  const live = (await worker.request('agents.live')) as { agents: unknown[] }
  assert.deepEqual(live.agents, [
    { terminalId: 'term_1', sessionId: 's1', agent: 'claude', title: 'Fix the login', state: 'working', workspaceId: 'wt1', workspace: 'web', branch: 'feat', repo: 'web', since: 5 },
    { terminalId: 'term_2', sessionId: 's2', agent: 'claude', title: 'Ship it', state: 'blocked', workspaceId: 'wt1', workspace: 'web', branch: 'feat', repo: 'web', since: 5 }
  ])
})

test('make a to-do: linked to the agent, in progress, in the repo project; the title is taken as written', async () => {
  worker = await mount([row({ title: '⠂ Fix login #auth !high due: today' })])
  const made = (await worker.request('agents.toTodo', { terminalId: 'term_1' })) as Made
  assert.equal(made.created, true)
  // Orca refuses an answer holding `undefined`: a new to-do has no `was` at all.
  assert.ok(!('was' in made.todo), 'the answer is JSON')
  assert.equal(made.todo.title, 'Fix login #auth !high due: today')
  assert.deepEqual(made.todo.tags, [])
  assert.equal(made.todo.project, 'web')
  assert.equal(made.todo.status, 'doing')
  assert.ok(made.todo.ref, 'it has its address')
  assert.equal(made.todo.sessions.length, 1)
  const { at: _, startedAt: __, ...session } = made.todo.sessions[0]
  assert.deepEqual(session, { workspaceId: 'wt1', workspace: 'web', branch: 'feat', agent: 'claude', terminalId: 'term_1', sessionId: 's1', state: 'working' })
  assert.deepEqual(worker.refusals, [])
})

test('twice at once, or linked meanwhile, makes no second to-do', async () => {
  worker = await mount([row()])
  const [a, b] = (await Promise.all([1, 2].map(() => worker!.request('agents.toTodo', { terminalId: 'term_1' })))) as Made[]
  assert.deepEqual([a.created, b.created].sort(), [false, true])
  assert.equal(a.todo.id, b.todo.id)
  assert.equal((await todos()).length, 1)
})

test('an agent that is gone is refused and nothing is made', async () => {
  worker = await mount([row()])
  await assert.rejects(worker.request('agents.toTodo', { terminalId: 'term_9' }), /no agent runs/)
  assert.deepEqual(await todos(), [])
})

test('agents.open focuses the terminal, else shows the workspace', async () => {
  worker = await mount([row()])
  assert.deepEqual(await worker.request('agents.open', { terminalId: 'term_1' }), { how: 'focused' })
  await worker.deactivate()
  worker = await mount([row()], false)
  assert.deepEqual(await worker.request('agents.open', { terminalId: 'term_1' }), { how: 'workspace' })
})

test('a status change of an agent on no to-do tells the panel once; one on a to-do does not', async () => {
  workerModule.agentPostTiming.ms = 5
  worker = await mount([row()])
  const event = (terminalId: string, state: 'working' | 'done') => ({ workspaceId: 'wt1', paneKey: 'p', terminalId, state, receivedAt: 1 })
  const posts = () => worker!.posts.filter((p) => p.event === 'agents.changed').length
  const wait = () => new Promise((resolve) => setTimeout(resolve, 30))
  await worker.emit('agent.status.changed', event('term_1', 'working'))
  await worker.emit('agent.status.changed', event('term_1', 'done'))
  await wait()
  assert.equal(posts(), 1)
  await worker.request('agents.toTodo', { terminalId: 'term_1' })
  await worker.emit('agent.status.changed', event('term_1', 'done'))
  await wait()
  assert.equal(posts(), 1)
})

type State = 'working' | 'blocked' | 'done'
const event = (terminalId: string, state: State) => ({ workspaceId: 'wt1', paneKey: 'p', terminalId, state, receivedAt: 1 })
const posts = (): number => worker!.posts.filter((p) => p.event === 'agents.changed').length
/** Emits one status and waits out the post timer. */
const say = async (state: State, terminalId = 'term_1'): Promise<void> => {
  await worker!.emit('agent.status.changed', event(terminalId, state))
  await new Promise((resolve) => setTimeout(resolve, 30))
}

test('the same state again posts nothing: Orca repeats working on every title update', async () => {
  workerModule.agentPostTiming.ms = 5
  worker = await mount([row()])
  for (let i = 0; i < 3; i++) await say('working')
  assert.equal(posts(), 1)
  await say('blocked')
  await say('blocked')
  assert.equal(posts(), 2)
  for (let i = 0; i < 3; i++) await say('done')
  assert.equal(posts(), 3)
  await say('working')
  assert.equal(posts(), 4)
})

test('an agent that was listed and is gone is forgotten; one never listed is not', async () => {
  workerModule.agentPostTiming.ms = 5
  const rows = [row()]
  worker = await mount(rows)
  await say('working')
  await say('working', 'term_9')
  await worker.request('agents.live')
  await say('working', 'term_9')
  assert.equal(posts(), 2, 'a terminal no list shows must not post on every event')
  rows.length = 0
  await worker.request('agents.live')
  await say('working')
  assert.equal(posts(), 3)
})

test('a to-do ticked mid-turn keeps its agent until the turn ends, then new work there shows again', async () => {
  workerModule.agentPostTiming.ms = 5
  const rows = [row()]
  worker = await mount(rows)
  const first = (await worker.request('agents.toTodo', { terminalId: 'term_1' })) as Made
  await worker.request('todos.update', { id: first.todo.id, status: 'done' })
  const again = (await worker.request('agents.toTodo', { terminalId: 'term_1' })) as Made
  assert.deepEqual([again.created, again.todo.id], [false, first.todo.id])
  await say('working')
  assert.equal(posts(), 0)
  await say('done')
  assert.equal(posts(), 1, 'the turn is over: the panel reads again')
  await say('working')
  assert.equal(posts(), 2)
  const next = (await worker.request('agents.toTodo', { terminalId: 'term_1' })) as Made
  assert.equal(next.created, true)
  assert.equal((await todos()).length, 2)
})

test('two rows on one terminal: the one the panel shows is made, needs-you first then newest', async () => {
  worker = await mount([row({ title: 'Older work', sessionId: 's1' }), row({ title: 'Newer work', sessionId: 's2', stateStartedAt: 9 }), row({ title: 'Asks you', sessionId: 's3', state: 'blocked', stateStartedAt: 1 })])
  const made = (await worker.request('agents.toTodo', { terminalId: 'term_1' })) as Made
  assert.equal(made.todo.title, 'Asks you')
  assert.equal(made.todo.sessions[0].sessionId, 's3')
})

test('a row whose session a to-do has is passed over, as the panel does', async () => {
  const rows = [row({ terminalId: 'term_2', sessionId: 's2' })]
  worker = await mount(rows)
  await worker.request('agents.toTodo', { terminalId: 'term_2' })
  rows.splice(0, 1, row({ title: 'Linked', sessionId: 's2', state: 'blocked' }), row({ title: 'Loose work', sessionId: 's3' }))
  const made = (await worker.request('agents.toTodo', { terminalId: 'term_1' })) as Made
  assert.deepEqual([made.created, made.todo.title], [true, 'Loose work'])
})

test('a to-do made from an agent while its project is renamed gets the new name', async () => {
  const projects = [{ name: 'web', color: 'blue', repo: 'web', folder: null, createdAt: 1 }]
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { projects }, results: { 'workspace.list': WORKSPACES, 'agents.list': () => ({ agents: [row()] }) } }) })
  await Promise.all([worker.request('agents.toTodo', { terminalId: 'term_1' }), worker.request('projects.update', { name: 'web', rename: 'site' })])
  assert.deepEqual((await todos()).map((t) => t.project), ['site'])
  assert.deepEqual((worker.host.data().storage.projects as { name: string }[]).map((p) => p.name), ['site'])
})
