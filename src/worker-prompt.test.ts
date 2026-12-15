import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { agentPrompt, type Todo } from './model'
import { fillTemplate, parseTemplates } from './templates'
import * as workerModule from './worker'

// Every test points the home folder at a temp folder: never the real ~/.dandori.
let worker: TestWorker | undefined
let dir: string | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = undefined
})

async function mount(settings: Record<string, boolean> = {}): Promise<TestWorker> {
  dir = await mkdtemp(`${tmpdir()}/dandori-prompt-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, {
    host: mockHost({
      settings,
      results: {
        'workspace.list': { workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: '/w/wt1', branch: 'main', hostId: null }], truncated: false },
        'agent.launch': { terminalId: 'term_1' }
      }
    })
  })
  return worker
}
const prompts = (): string[] => (worker!.host.callsOf('agent.launch') as { prompt: string }[]).map((c) => c.prompt)

test('Start sends the to-do’s own prompt, or what you typed over it', async () => {
  const w = await mount()
  const todo = (await w.request('todos.add', { text: 'Fix the login page' })) as Todo
  await w.request('todos.start', { id: todo.id, workspaceId: 'wt1', agent: 'claude' })
  assert.equal(prompts()[0], agentPrompt(todo))
  await w.request('todos.start', { id: todo.id, workspaceId: 'wt1', agent: 'claude', prompt: 'Only the\u0007 button' })
  assert.equal(prompts()[1], 'Only the button')
  await assert.rejects(w.request('todos.start', { id: todo.id, workspaceId: 'wt1', agent: 'claude', prompt: '  ' }))
  assert.equal(prompts().length, 2)
})

test('the footer offers ticks only for items the prompt shows', async () => {
  const w = await mount({ 'reports.enabled': true })
  const { id } = (await w.request('todos.add', { text: 'Ship' })) as Todo
  await w.request('todos.update', { id, description: '- [ ] one' })
  await w.request('todos.start', { id, workspaceId: 'wt1', agent: 'claude' })
  assert.ok(prompts()[0].includes("'tick "))
  await w.request('todos.start', { id, workspaceId: 'wt1', agent: 'claude', prompt: 'Only look' })
  assert.ok(!prompts()[1].includes("'tick "))
})

test('a template is filled from the to-do, and a broken record is left out', () => {
  const todo = { id: 'a', ref: 'K-1', title: 'One', description: 'Why', notes: '' } as Todo
  assert.equal(fillTemplate('{ref}: {title}. {description}{notes} {other}', todo), 'K-1: One. Why {other}')
  assert.deepEqual(parseTemplates([{ name: 'a', text: 'b' }, { name: 1 }, null]), [{ name: 'a', text: 'b' }])
})
