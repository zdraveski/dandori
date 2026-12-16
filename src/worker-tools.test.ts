import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(() => worker?.deactivate())

const call = { agent: 'claude', workspaceId: 'ws1', terminalId: 'term_a', tool: 'Bash', input: { command: 'secret --token abc' }, callId: 'c1' }
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, workerModule.toolPostTiming.ms + 30))

test('the tool hooks are declared in the manifest, and before goes on untouched with no host call', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await settle() // the worker's own start-up calls land first
  const calls = worker.host.calls.length
  const decision = await worker.hooks.fire('agent.tool.before', call)
  assert.deepEqual(decision, { kind: 'continue', event: call }, 'the handler returns nothing: the call goes on unchanged')
  assert.deepEqual(worker.host.calls.slice(calls).map((c) => c.method), [], 'no storage or host call')
  assert.equal(worker.posts.length, 0, 'nothing posted while Claude waits')
  assert.deepEqual(worker.logs.filter((l) => /hook|tool/i.test(l)), [], 'the handler did not throw')
})

test('the panel hears the newest open tool by terminal, only the name, and can ask for it', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await worker.hooks.fire('agent.tool.before', call)
  await worker.hooks.fire('agent.tool.before', { ...call, tool: 'Read', callId: 'c2' })
  await settle()
  assert.deepEqual(worker.posts.at(-1), { event: 'agents.tools', payload: { term_a: 'Read' } })
  assert.ok(!JSON.stringify(worker.posts).includes('secret'), 'the tool input is never posted')
  assert.deepEqual(await worker.request('agents.tools'), { term_a: 'Read' })

  await worker.hooks.fire('agent.tool.after', { ...call, tool: 'Read', callId: 'c2', output: 'ok' })
  await settle()
  assert.deepEqual(worker.posts.at(-1)?.payload, { term_a: 'Bash' })
  await worker.hooks.fire('agent.tool.after', { ...call, output: 'ok' })
  await settle()
  assert.deepEqual(worker.posts.at(-1)?.payload, {})
  const posts = worker.posts.length
  await worker.hooks.fire('agent.tool.after', { ...call, output: 'ok' })
  await settle()
  assert.equal(worker.posts.length, posts, 'a second after posts nothing')
  assert.ok(!JSON.stringify(worker.host.data().storage).includes('Bash'), 'never stored')
})

test('agents.live: agent terminals in every workspace, and the workspaces whose list failed', async () => {
  const workspaces = {
    workspaces: [
      { id: 'w1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: '/src/web', branch: 'main', hostId: 'local' },
      { id: 'w2', kind: 'worktree', name: 'main', project: 'api', projectId: 'p2', path: '/src/api', branch: 'main', hostId: 'local' }
    ],
    truncated: false
  }
  const agents = (p: { workspaceId: string }) => {
    if (p.workspaceId === 'w2') throw hostError('unavailable', 'no list')
    // Orca lists the newest start first: a second row left on the same terminal is the older one.
    return { agents: [{ terminalId: 'term_a', title: 'Claude', agent: 'claude', state: 'working', stateStartedAt: 2 }, { terminalId: 'term_a', title: 'Claude', agent: 'claude', state: 'working', stateStartedAt: 1 }, { terminalId: null, title: null, agent: 'codex', state: 'done', stateStartedAt: 1 }] }
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': workspaces, 'agents.list': agents } }) })
  const { agents: _, ...live } = (await worker.request('agents.live')) as Record<string, unknown>
  assert.deepEqual(live, { terminals: ['term_a', 'term_a'], failed: ['w2'], working: { term_a: 2 } })
  assert.deepEqual(
    ((await worker.request('agents.running')) as { terminalId: string }[]).map((a) => a.terminalId),
    ['term_a', 'term_a'],
    'agents.running still skips a workspace it cannot list'
  )
})

test('a tool hook after the worker stopped arms no timer and posts nothing', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await settle()
  await workerModule.deactivate()
  await worker.hooks.fire('agent.tool.before', call)
  await worker.emit('agent.status.changed', { workspaceId: 'ws1', paneKey: 'p', terminalId: 'term_a', state: 'done', receivedAt: 1 })
  await settle()
  assert.deepEqual(worker.posts, [])
})

test('an agent that finishes drops its open tools', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await worker.hooks.fire('agent.tool.before', call)
  await worker.emit('agent.status.changed', { workspaceId: 'ws1', paneKey: 'p', terminalId: 'term_a', state: 'done', receivedAt: 1 })
  await settle()
  assert.deepEqual(await worker.request('agents.tools'), {})
})
