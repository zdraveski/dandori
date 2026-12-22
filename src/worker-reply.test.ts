import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import * as workerModule from './worker'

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

const todo = (over: Partial<Todo> = {}): Todo => ({
  id: 'a',
  ref: 'K-1',
  title: 'One',
  status: 'review',
  priority: null,
  tags: [],
  description: '',
  notes: 'Needs you: which colour?',
  links: [],
  sessions: [{ workspaceId: 'wt1', workspace: 'main', branch: 'main', agent: 'claude', terminalId: 'term_1', sessionId: null, state: 'done', at: 1, startedAt: 1 }],
  project: null,
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  doneAt: null,
  parentId: null,
  ...over
})

async function mount(state: string | null, over: Partial<Todo> = {}): Promise<TestWorker> {
  dir = await mkdtemp(`${tmpdir()}/dandori-reply-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: { todos: [todo(over)] } as never,
      results: {
        'workspace.list': { workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: '/w/wt1', branch: 'main', hostId: null }], truncated: false },
        'agents.list': { agents: state === null ? [] : [{ terminalId: 'term_1', state, title: 'Claude', agent: 'claude', stateStartedAt: 1 }] },
        'terminal.sendText': { accepted: true },
        'terminal.focus': {},
        'terminal.close': { closed: true }
      }
    })
  })
  return worker
}
const sent = (): { terminalId: string; text: string; enter: boolean }[] => worker!.host.callsOf('terminal.sendText') as { terminalId: string; text: string; enter: boolean }[]

test('a reply goes to the to-do’s own agent, and the to-do is in progress again', async () => {
  const w = await mount('done', { status: 'done', doneAt: 2 })
  const after = (await w.request('todos.reply', { id: 'a', text: 'blue\u0003' })) as Todo
  assert.equal(sent().length, 1)
  assert.equal(sent()[0].terminalId, 'term_1')
  assert.ok(sent()[0].text.startsWith('About the Dandori to-do K-1: ') && sent()[0].text.includes('blue') && !sent()[0].text.includes('\u0003'))
  assert.equal(after.status, 'doing')
  assert.ok(!after.notes.startsWith('Needs you:'))
})

for (const [what, over, then] of [
  ['puts the to-do back In review', {}, 'review'],
  ['does not tick a Done to-do it reopened again', { status: 'done', doneAt: 2 }, 'doing']
] as [string, Partial<Todo>, string][]) {
  test(`Stop after a reply ${what}`, async () => {
    const w = await mount('done', over)
    await w.request('todos.reply', { id: 'a', text: 'blue' })
    assert.equal(((await w.request('todos.stopSession', { id: 'a', key: 'term_1' })) as Todo).status, then)
  })
}

test('a named terminal that is not this to-do’s gets nothing', async () => {
  const w = await mount('done')
  await assert.rejects(w.request('todos.reply', { id: 'a', text: 'blue', terminalId: 'term_other' }))
  assert.equal(sent().length, 0)
})

for (const state of ['working', 'waiting', 'blocked', null]) {
  test(`no reply is typed while the agent is ${state ?? 'gone'}`, async () => {
    const w = await mount(state)
    await assert.rejects(w.request('todos.reply', { id: 'a', text: 'blue' }))
    assert.equal(sent().length, 0)
  })
}

test('todos.reply rejects while an agent for the same to-do is already starting', async () => {
  let releaseLaunch!: () => void
  const launchHeld = new Promise<void>((r) => (releaseLaunch = r))
  dir = await mkdtemp(`${tmpdir()}/dandori-reply-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: { todos: [todo()] } as never,
      results: {
        'workspace.list': { workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: '/w/wt1', branch: 'main', hostId: null }], truncated: false },
        'agents.list': { agents: [{ terminalId: 'term_1', state: 'done', title: 'Claude', agent: 'claude', stateStartedAt: 1 }] },
        'agent.launch': async () => {
          await launchHeld
          return { terminalId: 'term_2' }
        },
        'terminal.sendText': { accepted: true },
        'terminal.focus': {}
      }
    })
  })
  const starting = worker.request('todos.start', { id: 'a', workspaceId: 'wt1', agent: 'claude' })
  await new Promise((r) => setTimeout(r, 20))
  await assert.rejects(worker.request('todos.reply', { id: 'a', text: 'blue' }), /already starting/)
  releaseLaunch()
  await starting
})
