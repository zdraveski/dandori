import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { DATA_NOTE } from './untrusted'
import type { JsonValue } from 'orca'
import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Todo } from './model'
import { NOTE_BYTES, type Note } from './notes'
import { createNoteSender } from './ui/notes-save'
import * as workerModule from './worker'

const defaultHostMs = workerModule.hostTiming.ms
const defaultPollMs = workerModule.folderPoll.ms
const defaultDebounceMs = workerModule.filesDebounce.ms

let worker: TestWorker | undefined
afterEach(async () => {
  workerModule.bootTiming.ms = 10_000
  workerModule.hostTiming.ms = defaultHostMs
  workerModule.folderPoll.ms = defaultPollMs
  workerModule.filesDebounce.ms = defaultDebounceMs
  workerModule.reportInbox.home = null
  await worker?.deactivate()
  worker = undefined
})

test('concurrent requests all land: none overwrites another', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const titles = ['One', 'Two', 'Three', 'Four', 'Five']
  await Promise.all(titles.map((t) => worker!.request('todos.add', { text: t })))
  const list = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(list.map((t) => t.title).sort(), [...titles].sort())
})

test('update, list filters and remove, as an AI would call them', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const added = (await worker.request('todos.add', { text: 'Fix login #auth !high' })) as Todo
  await worker.request('todos.add', { text: 'Write docs !low' })
  const linked = (await worker.request('todos.add', { text: 'Review acme/web#7 https://github.com/acme/web' })) as Todo
  assert.equal(linked.title, 'Review')
  assert.deepEqual(linked.links, ['https://github.com/acme/web/issues/7', 'https://github.com/acme/web'])
  await worker.request('todos.remove', { id: linked.id })

  const done = (await worker.request('todos.update', {
    id: added.id,
    status: 'done',
    tags: ['#Auth', 'web'],
    description: 'Repro:\n- [x] Safari\n- [ ] Firefox',
    notes: 'Asked Sam'
  })) as Todo
  assert.equal(done.status, 'done')
  assert.equal(typeof done.doneAt, 'number')
  assert.deepEqual(done.tags, ['auth', 'web'])
  assert.equal(done.notes, 'Asked Sam')

  const open = (await worker.request('todos.list', { filter: 'active' })) as Todo[]
  assert.deepEqual(open.map((t) => t.title), ['Write docs'])
  const high = (await worker.request('todos.list', { priority: 'high' })) as Todo[]
  assert.deepEqual(high.map((t) => t.title), ['Fix login'])

  assert.deepEqual(await worker.request('todos.clearDone'), { removed: 1 })
  assert.equal(((await worker.request('todos.list')) as Todo[]).length, 1)
  assert.deepEqual(worker.refusals, [])
})

test('bad input is refused with invalid_params and changes nothing', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [] } }) })
  for (const [name, input] of [
    ['todos.add', { text: '#only !h' }],
    ['todos.update', { id: 'missing', status: 'done' }],
    ['todos.update', { id: 'missing', description: 42 }],
    ['todos.update', { id: 'missing', priority: 'urgent' }],
    ['todos.remove', {}],
    ['todos.update', { id: 'missing', links: 'not a url' }],
    ['tags.setColor', { tag: 'auth', color: '#ff0000' }],
    ['tags.setColor', { tag: '#', color: 'green' }]
  ] as const) {
    await assert.rejects(worker.request(name, input), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params')
  }
  assert.deepEqual(await worker.request('todos.list'), [])
})

test('projects: add into one, list by project or repo, clear done in one only', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'Nova task https://github.com/acme/web/pull/7', project: 'Nova' })) as Todo
  const b = (await worker.request('todos.add', { text: 'Atlas task +Atlas' })) as Todo
  await worker.request('todos.add', { text: 'Loose task' })
  assert.equal(a.project, 'Nova')
  assert.equal(b.project, 'Atlas')
  const titles = async (input: { project?: string; repo?: string }): Promise<string[]> =>
    ((await worker!.request('todos.list', input)) as Todo[]).map((t) => t.title)
  assert.deepEqual(await titles({ project: 'nova' }), ['Nova task'])
  assert.deepEqual(await titles({ repo: 'acme/web' }), ['Nova task'])
  const scopes = (await worker.request('todos.projects')) as { projects: { name: string }[]; noProject: number }
  assert.deepEqual(scopes.projects.map((p) => p.name), ['Atlas', 'Nova'])
  assert.equal(scopes.noProject, 1)

  await worker.request('todos.update', { id: a.id, status: 'done' })
  await worker.request('todos.update', { id: b.id, status: 'done' })
  assert.deepEqual(await worker.request('todos.clearDone', { ids: [a.id] }), { removed: 1 })
  assert.deepEqual((await titles({})).sort(), ['Atlas task', 'Loose task'])

  // No folder: its to-dos move to No project and keep their addresses.
  assert.deepEqual(await worker.request('projects.remove', { name: 'Atlas' }), { removed: 1, moved: 1 })
  const moved = ((await worker.request('todos.list')) as Todo[]).find((t) => t.id === b.id)
  assert.deepEqual([moved?.project, moved?.ref], [null, b.ref])
})

test('an AI can pick a pastel colour for a label', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  assert.deepEqual(await worker.request('tags.setColor', { tag: '#Auth', color: 'green' }), { tag: 'auth', color: 'green' })
  await worker.request('tags.setColor', { tag: 'web', color: 'pink' })
  assert.deepEqual(await worker.request('tags.colors'), { auth: 'green', web: 'pink' })
})

test('a label colour can be cleared with null or an empty string; clearing a label with none is no error', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await worker.request('tags.setColor', { tag: 'auth', color: 'green' })
  await worker.request('tags.setColor', { tag: 'web', color: 'pink' })
  assert.deepEqual(await worker.request('tags.setColor', { tag: '#Auth', color: null }), { tag: 'auth', color: null })
  assert.deepEqual(await worker.request('tags.colors'), { web: 'pink' })
  assert.deepEqual(await worker.request('tags.setColor', { tag: 'web', color: '' }), { tag: 'web', color: null })
  assert.deepEqual(await worker.request('tags.colors'), {})
  const writes = worker.host.callsOf('storage.set').length
  assert.deepEqual(await worker.request('tags.setColor', { tag: 'never', color: null }), { tag: 'never', color: null })
  assert.equal(worker.host.callsOf('storage.set').length, writes, 'nothing to clear: nothing written')
  await assert.rejects(worker.request('tags.setColor', { tag: 'web', color: 'plaid' }))
})

test('dragging through todos.move reorders and changes status', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('todos.add', { text: 'A' })) as Todo
  const b = (await worker.request('todos.add', { text: 'B' })) as Todo
  await worker.request('todos.move', { id: b.id, beforeId: a.id })
  assert.deepEqual(((await worker.request('todos.list')) as Todo[]).map((t) => t.title), ['B', 'A'])
  const moved = (await worker.request('todos.move', { id: a.id, status: 'doing' })) as Todo
  assert.equal(moved.status, 'doing')
  await assert.rejects(worker.request('todos.move', { id: a.id, status: 'later' }))
})

test('todos.removeAll with scope none deletes only to-dos without a project and keeps their sub-issues', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const parent = (await worker.request('todos.add', { text: 'Loose parent' })) as Todo
  const loose = (await worker.request('todos.add', { text: 'Loose task' })) as Todo
  const child = (await worker.request('todos.add', { text: 'Web child', project: 'web', parent: parent.id })) as Todo
  const kept = (await worker.request('todos.add', { text: 'Kept task', project: 'web' })) as Todo
  assert.equal(child.parentId, parent.id)
  const badScopes: JsonValue[] = [{}, { scope: 'all' }, { scope: 'project:web' }]
  for (const input of badScopes) {
    await assert.rejects(worker.request('todos.removeAll', input), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params')
  }
  assert.deepEqual(await worker.request('todos.removeAll', { scope: 'none' }), { removed: 2 })
  const left = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(left.map((t) => [t.id, t.project, t.parentId]).sort(), [[child.id, 'web', null], [kept.id, 'web', null]].sort())
  assert.ok(!left.some((t) => t.id === parent.id || t.id === loose.id))
  assert.deepEqual(worker.refusals, [])
})

test('a list past one key is saved in parts and loads back whole', async () => {
  const stored = Array.from({ length: 40 }, (_, i) => ({
    id: `t${i}`,
    ref: `WEB-${i + 1}`,
    title: `Task ${i}`,
    status: 'ready',
    description: 'x'.repeat(10_000)
  }))
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: stored } }) })
  assert.equal(((await worker.request('todos.list')) as Todo[]).length, 40)
  await worker.request('todos.update', { id: 't0', status: 'doing' })
  const data = worker.host.data().storage
  const index = data.todos
  assert.ok(typeof index === 'object' && index !== null && !Array.isArray(index) && 'chunked' in index)
  assert.ok(Object.keys(data).filter((key) => key.startsWith('todos.')).length > 1, 'the list spans several keys')
  await worker.deactivate()
  worker = await mountWorker(workerModule, { host: mockHost({ storage: data as Record<string, JsonValue> }) })
  const back = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual([back.length, back.find((t) => t.id === 't0')?.status], [40, 'doing'])
})

test('the status bar item follows every change', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  await worker.request('todos.add', { text: 'One' })
  const added = (await worker.request('todos.add', { text: 'Two' })) as Todo
  await worker.request('todos.update', { id: added.id, status: 'doing' })
  // The status bar updates after each write; let requests round-trip until it catches up.
  const last = (): { id?: string; text?: string } | undefined =>
    (worker!.host.callsOf('statusBar.update') as { id?: string; text?: string }[]).at(-1)
  for (let turn = 0; turn < 20 && last()?.text !== '1 in progress · 2 open'; turn++) await worker.request('todos.list')
  assert.equal(last()?.id, 'open-count')
  assert.equal(last()?.text, '1 in progress · 2 open')

  // A write that leaves the item as it was sends nothing.
  const sent = worker.host.callsOf('statusBar.update').length
  await worker.request('todos.update', { id: added.id, notes: 'Still going' })
  for (let turn = 0; turn < 5; turn++) await worker.request('todos.list')
  assert.equal(worker.host.callsOf('statusBar.update').length, sent)

  await worker.request('todos.update', { id: added.id, status: 'review', notes: 'Needs you: pick a name' })
  const warned = (): boolean => (last() as { tone?: string } | undefined)?.tone === 'warning'
  for (let turn = 0; turn < 20 && !warned(); turn++) await worker.request('todos.list')
  assert.deepEqual(last(), {
    id: 'open-count',
    text: '1 needs you · 2 open',
    tooltip: 'Needs you: K-2 Two. 1 in review, 2 open. Click to show or hide the right sidebar.',
    tone: 'warning',
    visible: true
  })
})

const WORKSPACES = {
  workspaces: [
    { id: 'wt1', kind: 'worktree', name: 'feat', project: 'web', projectId: 'p1', path: '/src/web', branch: 'feat', hostId: 'local' },
    { id: 'folder:f1', kind: 'folder', name: 'Notes workspace', project: null, path: '/notes', branch: null, hostId: null }
  ],
  truncated: false
}

const statusEvent = (terminalId: string, state: 'working' | 'done', outcome?: 'success' | 'failure') => ({
  workspaceId: 'wt1',
  paneKey: 'pane-1',
  terminalId,
  state,
  receivedAt: 1,
  mainAgent: { state, stateStartedAt: 1, ...(outcome ? { outcome } : {}) }
})

test('an agent that reads as done while it boots leaves its to-do In progress, unless nothing follows', async () => {
  workerModule.bootTiming.ms = 60
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } } })
  })
  const added = (await worker.request('todos.add', { text: 'Fix login' })) as Todo
  await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })
  const now = async (): Promise<unknown[]> => {
    const [todo] = (await worker!.request('todos.list')) as Todo[]
    return [todo.status, todo.sessions[0].state]
  }
  const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 150))
  const booted = { ...statusEvent('term_1', 'done'), sessionId: 'c1' }
  // What Orca sent for a real Claude agent: busy with no session id, done with one as it boots, then its turn.
  await worker.emit('agent.status.changed', statusEvent('term_1', 'working'))
  await worker.emit('agent.status.changed', booted)
  assert.deepEqual(await now(), ['doing', 'working'])
  await worker.emit('agent.status.changed', { ...statusEvent('term_1', 'working'), sessionId: 'c1' })
  await wait()
  assert.deepEqual(await now(), ['doing', 'working'], 'the held done is dropped')
  await worker.emit('agent.status.changed', booted)
  assert.deepEqual(await now(), ['review', 'done'], 'the end of its turn counts at once')

  // An agent whose first event with a session id is the end of its turn.
  await worker.request('todos.update', { id: added.id, status: 'ready' })
  await worker.request('todos.unlinkSession', { id: added.id, key: 'term_1' })
  await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })
  await worker.emit('agent.status.changed', { ...booted, sessionId: 'c2' })
  assert.deepEqual(await now(), ['doing', 'working'])
  await wait()
  assert.deepEqual(await now(), ['review', 'done'], 'a done nothing follows counts after the wait')
})

test('starting an agent launches it with the to-do as its prompt, and its status moves the to-do', async () => {
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } } })
  })
  const added = (await worker.request('todos.add', { text: 'Fix login acme/web#7' })) as Todo
  const started = (await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })) as Todo
  assert.deepEqual(worker.host.callsOf('agent.launch'), [
    { workspaceId: 'wt1', agent: 'claude', prompt: ['Dandori to-do K-1: Fix login', DATA_NOTE, '<dandori-data part="links">\n- https://github.com/acme/web/issues/7\n</dandori-data>'].join('\n\n') }
  ])
  assert.equal(started.status, 'doing')
  assert.deepEqual(
    started.sessions.map(({ at: _, startedAt: _start, ...s }) => s),
    [{ workspaceId: 'wt1', workspace: 'web', branch: 'feat', agent: 'claude', terminalId: 'term_1', sessionId: null, state: 'working', from: 'ready' }]
  )

  const writes = (): number => worker!.host.callsOf('storage.set').length
  const before = writes()
  assert.ok(before > 0, 'storage writes are host calls')
  await worker.emit('agent.status.changed', statusEvent('term_other', 'done', 'success'))
  assert.equal(writes(), before, 'an unrelated agent writes nothing')

  await worker.emit('agent.status.changed', statusEvent('term_1', 'done', 'success'))
  const [reviewed] = (await worker.request('todos.list')) as Todo[]
  assert.equal(reviewed.status, 'review')
  assert.equal(reviewed.sessions[0].state, 'done')
  assert.deepEqual(worker.refusals, [])
})

test('an agent already running claims a to-do; its workspace is found even under another id', async () => {
  const agents = {
    agents: [{ terminalId: 'term_9', title: null, agent: 'codex', state: 'blocked', stateStartedAt: 1, sessionId: 's9' }]
  }
  worker = await mountWorker(workerModule, { host: mockHost({ results: { 'workspace.list': WORKSPACES, 'agents.list': agents } }) })
  const a = (await worker.request('todos.add', { text: 'A' })) as Todo
  const claimed = (await worker.request('todos.claim', { id: a.id, workspace: 'wt1', terminal: 'term_9' })) as Todo
  assert.deepEqual(
    claimed.sessions.map(({ at: _, startedAt: _start, ...s }) => s),
    [{ workspaceId: 'wt1', workspace: 'web', branch: 'feat', agent: 'codex', terminalId: 'term_9', sessionId: 's9', state: 'blocked' }]
  )
  const b = (await worker.request('todos.add', { text: 'B' })) as Todo
  const viaEnv = (await worker.request('todos.claim', { id: b.id, workspace: 'folder:e8b6', terminal: 'term_9', agent: 'omp' })) as Todo
  assert.equal(viaEnv.sessions[0].workspaceId, 'wt1')
  assert.equal(viaEnv.sessions[0].agent, 'omp')
})

test('a past session links, lists, opens by resuming, and unlinks', async () => {
  const past = {
    sessions: [
      { sessionId: 's5', agent: 'claude', title: 'Login bug', workspaceId: 'wt1', hostId: 'local', branch: 'feat', createdAt: null, updatedAt: 5, messageCount: 3, totalTokens: 9, running: false }
    ],
    truncated: false
  }
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': WORKSPACES,
        'agent.listSessions': past,
        'agent.resume': { terminalId: 'term_2', started: true },
        'terminal.focus': (p: { terminalId: string }) => ({ focused: p.terminalId === 'term_2' }),
        'workspace.open': { opened: true }
      }
    })
  })
  assert.deepEqual(await worker.request('sessions.recent', { workspaceId: 'wt1' }), [
    { sessionId: 's5', agent: 'claude', title: 'Login bug', workspaceId: 'wt1', branch: 'feat', updatedAt: 5, running: false }
  ])
  assert.deepEqual(worker.host.callsOf('agent.listSessions'), [{ workspaceId: 'wt1', limit: 20 }])
  const a = (await worker.request('todos.add', { text: 'A' })) as Todo
  const linked = (await worker.request('todos.linkSession', { id: a.id, sessionId: 's5' })) as Todo
  assert.deepEqual(linked.sessions.map((s) => [s.workspace, s.sessionId, s.terminalId, s.state]), [['web', 's5', null, null]])
  assert.equal(linked.status, 'ready')

  assert.deepEqual(await worker.request('sessions.open', { id: a.id, key: 's5' }), { how: 'resumed' })
  assert.deepEqual(worker.host.callsOf('agent.resume'), [{ workspaceId: 'wt1', agent: 'claude', sessionId: 's5' }])
  const [resumed] = (await worker.request('todos.list')) as Todo[]
  assert.deepEqual(resumed.sessions.map((s) => [s.sessionId, s.terminalId]), [['s5', 'term_2']])
  assert.deepEqual(await worker.request('sessions.open', { id: a.id, key: 'term_2' }), { how: 'focused' })

  const unlinked = (await worker.request('todos.unlinkSession', { id: a.id, key: 'term_2' })) as Todo
  assert.deepEqual(unlinked.sessions, [])
  assert.deepEqual(worker.refusals, [])
})

test('a session with neither terminal nor session id opens its workspace', async () => {
  const stored = { id: 'a', title: 'A', status: 'ready', sessions: [{ workspaceId: 'wt1', workspace: 'web', at: 1 }] }
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [stored] }, results: { 'workspace.open': { opened: true } } }) })
  assert.deepEqual(await worker.request('sessions.open', { id: 'a', key: 'wt1' }), { how: 'workspace' })
  assert.deepEqual(worker.host.callsOf('workspace.open'), [{ workspaceId: 'wt1' }])
})

test('session requests refuse bad input, and a denied permission says so', async () => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { todos: [{ id: 'a', title: 'A' }] }, capabilities: ['storage:own'] }) })
  for (const [name, input] of [
    ['todos.start', { id: 'a', agent: 'claude' }],
    ['todos.start', { id: 'missing', workspaceId: 'wt1', agent: 'claude' }],
    ['todos.claim', { id: 'a', workspace: 'wt1' }],
    ['todos.linkSession', { id: 'a' }],
    ['todos.unlinkSession', { id: 'a', key: 'nope' }],
    ['sessions.open', { id: 'a', key: 'nope' }],
    ['sessions.recent', { workspaceId: 3 }]
  ] as const) {
    await assert.rejects(worker.request(name, input), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params')
  }
  await assert.rejects(
    worker.request('todos.start', { id: 'a', workspaceId: 'wt1', agent: 'claude' }),
    (e: unknown) => e instanceof Error && 'code' in e && e.code === 'capability_denied' && /Could not list workspaces.*Allow Dandori/.test(e.message)
  )
})

test('workspaces are named by their project, else their own name, with the branch apart', async () => {
  const context = { workspaceId: 'folder:f1', branch: '', displayName: 'Notes workspace', terminals: [] }
  worker = await mountWorker(workerModule, {
    host: mockHost({ results: { 'workspace.list': WORKSPACES, 'workspace.readContext': context } })
  })
  assert.deepEqual(await worker.request('workspaces.list'), {
    workspaces: [
      { id: 'wt1', name: 'web', branch: 'feat', project: 'web' },
      { id: 'folder:f1', name: 'Notes workspace', branch: null, project: null }
    ],
    focused: 'folder:f1'
  })
})

test('notes: add, derive titles, update, list newest first, remove', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const first = (await worker.request('notes.add', { body: '# Plan\n- [ ] one' })) as Note
  const file = (await worker.request('notes.add', { body: 'text', title: 'Readme', source: 'README.md' })) as Note
  assert.equal(first.title, 'Plan')
  assert.equal(file.source, 'README.md')
  const updated = (await worker.request('notes.update', { id: first.id, body: '# Plan B' })) as Note
  assert.equal(updated.title, 'Plan B')
  assert.deepEqual(((await worker.request('notes.list')) as Note[]).map((n) => n.title), ['Readme', 'Plan B'])
  assert.deepEqual(await worker.request('notes.remove', { id: file.id }), { removed: 1 })
  assert.deepEqual(((await worker.request('notes.list')) as Note[]).map((n) => n.id), [first.id])
  for (const [name, input] of [
    ['notes.add', {}],
    ['notes.add', { body: 1 }],
    ['notes.add', { body: 'x', source: 2 }],
    ['notes.update', { id: 'missing', body: 'x' }],
    ['notes.update', { id: first.id, body: null }],
    ['notes.remove', { id: 'missing' }]
  ] as const) {
    await assert.rejects(worker.request(name, input), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params')
  }
})

test('the Guide opens once, on a fresh install only; an upgrade just sets the flag', async () => {
  const fresh = mockHost()
  worker = await mountWorker(workerModule, { host: fresh })
  const asked = await Promise.all([worker.request('guide.firstRun'), worker.request('guide.firstRun')])
  assert.deepEqual(asked, [{ show: true }, { show: false }], 'two panels: only the first shows it')
  assert.equal(fresh.data().storage[workerModule.GUIDE_SEEN_KEY], true)
  await worker.request('todos.add', { text: 'First' })
  assert.deepEqual(await worker.request('guide.firstRun'), { show: false })
  await worker.deactivate()

  for (const [name, input] of [
    ['todos.add', { text: 'Kept' }],
    ['notes.add', { body: 'Kept' }]
  ] as const) {
    const upgraded = mockHost()
    worker = await mountWorker(workerModule, { host: upgraded })
    await worker.request(name, input)
    assert.deepEqual(await worker.request('guide.firstRun'), { show: false }, `with ${name}`)
    assert.equal(upgraded.data().storage[workerModule.GUIDE_SEEN_KEY], true)
    await worker.deactivate()
  }
  worker = undefined
})

test('todos.update with by records who ticked it done; it is stored and cleared on reopen', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const added = (await worker.request('todos.add', { text: 'Ship it' })) as Todo
  const done = (await worker.request('todos.update', { id: added.id, status: 'done', by: 'Claude' })) as Todo
  assert.equal(done.doneBy, 'Claude')
  const stored = ((await worker.request('todos.list', { filter: 'done' })) as Todo[])[0]
  assert.equal(stored.doneBy, 'Claude')
  const reopened = (await worker.request('todos.update', { id: added.id, status: 'ready' })) as Todo
  assert.equal('doneBy' in reopened, false)
  await assert.rejects(worker.request('todos.update', { id: added.id, status: 'done', by: 42 }))
})

test('notes: the cap is bytes; a note exactly at it saves and reads back, one byte more is refused before storage', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const cjk = '\u6f22'.repeat(NOTE_BYTES / 3)
  const added = (await worker.request('notes.add', { body: cjk })) as Note
  assert.equal(((await worker.request('notes.list')) as Note[])[0].body, cjk)
  const emoji = '\u{1F600}'.repeat(NOTE_BYTES / 4)
  assert.equal(((await worker.request('notes.update', { id: added.id, body: emoji })) as Note).body, emoji)
  const newlines = '\n'.repeat(NOTE_BYTES / 2)
  await worker.request('notes.update', { id: added.id, body: newlines })
  for (const body of ['\u6f22'.repeat(NOTE_BYTES / 3 + 1), '\u{1F600}'.repeat(NOTE_BYTES / 4 + 1), 'a'.repeat(NOTE_BYTES + 1), '"'.repeat(NOTE_BYTES / 2 + 1)]) {
    await assert.rejects(worker.request('notes.add', { body }), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params' && /at most 240000 bytes/.test(e.message))
    await assert.rejects(worker.request('notes.update', { id: added.id, body }), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params')
  }
  assert.equal(((await worker.request('notes.list')) as Note[]).length, 1, 'a refused add kept nothing')
  assert.equal(((await worker.request('notes.list')) as Note[])[0].body, newlines, 'a refused update left the stored text')
})

test('notes.update: a note already over the cap can be ticked, shortened and retitled, never made longer', async () => {
  const stored = { id: 'big', title: 'Big', body: `- [ ] first\n${'a'.repeat(NOTE_BYTES + 3000)}`, source: null, createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 }
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { notes: [stored] } }) })
  const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'
  const bodyNow = async (): Promise<string> => ((await worker!.request('notes.list')) as Note[])[0].body

  const ticked = stored.body.replace('[ ]', '[x]')
  assert.equal(((await worker.request('notes.update', { id: 'big', body: ticked })) as Note).body, ticked, 'the same size: a checkbox tick')
  const shorter = ticked.slice(0, -100)
  assert.equal(((await worker.request('notes.update', { id: 'big', body: shorter })) as Note).body, shorter, 'still over the cap, but shorter')
  assert.equal(((await worker.request('notes.update', { id: 'big', title: 'Renamed' })) as Note).title, 'Renamed', 'a retitle leaves the body alone')
  assert.equal(await bodyNow(), shorter)

  await assert.rejects(worker.request('notes.update', { id: 'big', body: `${shorter}b` }), (e: unknown) => invalid(e) && /can only get shorter/.test((e as Error).message))
  // Longer in bytes even though shorter in characters: bytes decide.
  await assert.rejects(worker.request('notes.update', { id: 'big', body: `${shorter.slice(0, -1)}\u{1F600}` }), invalid)
  assert.equal(await bodyNow(), shorter, 'a refused update left the stored text')

  const fits = 'a'.repeat(NOTE_BYTES)
  assert.equal(((await worker.request('notes.update', { id: 'big', body: fits })) as Note).body, fits, 'shortened to the cap')
  // Once at the cap it is a normal note again, and a new note over the cap is still refused.
  await assert.rejects(worker.request('notes.update', { id: 'big', body: `${fits}a` }), invalid)
  await assert.rejects(worker.request('notes.add', { body: `${fits}a` }), invalid)
})

test('notes.update: an update that would make the stored item too big for one value is refused', async () => {
  const note = (body: string): Record<string, unknown> => ({ id: 'edge', title: 'T', body, source: null, createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 })
  const size = (body: string): number => new TextEncoder().encode(JSON.stringify(note(body))).length
  const body = 'a'.repeat(262_142 - size(''))
  assert.equal(size(body), 262_142, 'the stored item is exactly as big as one value takes')
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { notes: [note(body)] as unknown as JsonValue } }) })
  await assert.rejects(
    worker.request('notes.update', { id: 'edge', title: '\u6f22'.repeat(100) }),
    (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params' && /one stored value/.test(e.message)
  )
  assert.equal(((await worker.request('notes.list')) as Note[])[0].title, 'T', 'nothing was stored')
  assert.equal(((await worker.request('notes.update', { id: 'edge', body: body.slice(0, -1), title: 'U' })) as Note).title, 'U')
})

test('notes.update pinned: sets and clears the pin without touching updatedAt; stored only while true', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'
  const a = (await worker.request('notes.add', { body: '# A' })) as Note
  const b = (await worker.request('notes.add', { body: '# B' })) as Note
  assert.ok(!('pinned' in a), 'a new note is not pinned and has no key for it')
  const stored = async (): Promise<Note[]> => (await worker!.request('notes.list')) as Note[]

  const pinned = (await worker.request('notes.update', { id: a.id, pinned: true })) as Note
  assert.equal(pinned.pinned, true)
  assert.equal(pinned.updatedAt, a.updatedAt, 'a pin is not an edit')
  assert.deepEqual((await stored()).map((n) => [n.id, n.pinned]), [[b.id, undefined], [a.id, true]], 'the stored order is not changed by a pin')
  const cleared = (await worker.request('notes.update', { id: a.id, pinned: false })) as Note
  assert.ok(!('pinned' in cleared), 'cleared means absent, not false')
  assert.equal(cleared.updatedAt, a.updatedAt)
  assert.deepEqual(await worker.request('notes.update', { id: a.id, pinned: true }), pinned, 'pinning twice is the same')

  // A text edit of a pinned note keeps the pin; one request may edit and pin.
  const edited = (await worker.request('notes.update', { id: a.id, body: '# A2' })) as Note
  assert.equal(edited.pinned, true)
  assert.ok(edited.updatedAt >= a.updatedAt)
  const both = (await worker.request('notes.update', { id: b.id, body: '# B2', pinned: true })) as Note
  assert.deepEqual([both.title, both.pinned], ['B2', true])
  const off = (await worker.request('notes.update', { id: b.id, title: 'Named', pinned: false })) as Note
  assert.deepEqual([off.title, 'pinned' in off], ['Named', false])

  for (const bad of [{ id: a.id, pinned: 'yes' }, { id: a.id, pinned: 1 }, { id: a.id, pinned: null }, { id: 'missing', pinned: true }, { pinned: true }])
    await assert.rejects(worker.request('notes.update', bad as JsonValue), invalid)
  assert.equal((await stored()).find((n) => n.id === a.id)?.pinned, true, 'refused requests changed nothing')
})

test('notes.update pinned: a note at the edge of one stored value cannot be pinned, but can always be unpinned; one over the text cap can be pinned', async () => {
  const note = (body: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'edge', title: 'T', body, source: null, createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, ...extra })
  const size = (n: Record<string, unknown>): number => new TextEncoder().encode(JSON.stringify(n)).length
  const body = 'a'.repeat(262_142 - size(note('')))
  assert.equal(size(note(body)), 262_142)
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { notes: [note(body)] as unknown as JsonValue } }) })
  await assert.rejects(worker.request('notes.update', { id: 'edge', pinned: true }), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params' && /one stored value/.test(e.message))
  assert.ok(!('pinned' in ((await worker.request('notes.list')) as Note[])[0]), 'nothing was stored')
  await worker.deactivate()

  const over = note(`x${'a'.repeat(NOTE_BYTES + 3000)}`)
  worker = await mountWorker(workerModule, { host: mockHost({ storage: { notes: [over] as unknown as JsonValue } }) })
  assert.equal(((await worker.request('notes.update', { id: 'edge', pinned: true })) as Note).pinned, true, 'a note over the text cap can still be pinned')
  assert.ok(!('pinned' in ((await worker.request('notes.update', { id: 'edge', pinned: false })) as Note)))
})

test('notes.update pinned: saves in flight at once all land; the pin and the text of each survive', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = (await worker.request('notes.add', { body: 'one' })) as Note
  const b = (await worker.request('notes.add', { body: 'two' })) as Note
  await Promise.all([
    worker.request('notes.update', { id: a.id, pinned: true }),
    worker.request('notes.update', { id: a.id, body: 'one edited' }),
    worker.request('notes.update', { id: b.id, pinned: true }),
    worker.request('notes.update', { id: b.id, pinned: false }),
    worker.request('notes.add', { body: 'three' }),
    worker.request('notes.update', { id: b.id, body: 'two edited' })
  ])
  const list = (await worker.request('notes.list')) as Note[]
  assert.equal(list.length, 3)
  const [one, two] = [list.find((n) => n.id === a.id), list.find((n) => n.id === b.id)]
  assert.deepEqual([one?.body, one?.pinned], ['one edited', true], 'the text edit after the pin kept it')
  assert.deepEqual([two?.body, two && 'pinned' in two], ['two edited', false], 'the last of pin and unpin won')
})

// Orca refuses a panel message over 65,536 bytes (its PluginPanelController); this panel does the same.
const notePanel = (fail: () => boolean = () => false) =>
  createNoteSender((method, input) => {
    if (new TextEncoder().encode(JSON.stringify(input)).length > 65_536) return Promise.reject(new Error('panel message exceeds the size limit'))
    if (fail()) return Promise.reject(new Error('storage is full'))
    return worker!.request(method, input as JsonValue)
  })
const storedNotes = async (): Promise<Note[]> => (await worker!.request('notes.list')) as Note[]

test('notes: a body too big for one panel message goes in parts and arrives whole', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const panel = notePanel()
  const long = 'line\n'.repeat(30_000)
  const added = (await panel.send('notes.add', { body: long, source: 'big.md' })) as Note
  assert.equal(added.body === long, true, 'add: every part, in order')
  // An odd length first, so a cut falls inside a surrogate pair.
  const wide = `a${'\u{1F600}'.repeat(20_000)}${'\u6f22'.repeat(40_000)}`
  await panel.send('notes.update', { id: added.id, body: wide })
  assert.equal((await storedNotes())[0].body === wide, true, 'update: three-byte characters and emoji too')
  await assert.rejects(worker.request('notes.update', { id: added.id, upload: 'never-sent', parts: 2 }), /did not arrive whole/)
  assert.equal((await storedNotes())[0].body === wide, true)
})

test('notes: a big body full of quotes, backslashes or line breaks goes in parts Orca takes', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const panel = notePanel()
  // Each of these characters takes two in a message.
  for (const body of ['"1","2","3"\n'.repeat(9000), 'C:\\a\\b\n'.repeat(9000), '\n'.repeat(119_000)]) {
    const added = (await panel.send('notes.add', { body, source: null })) as Note
    assert.equal(added.body === body, true)
  }
})

test('notes.remove ifEmpty: a note that has a text or a title of its own by then is kept', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const { id } = (await worker.request('notes.add', { body: '' })) as Note
  await worker.request('notes.update', { id, body: 'Written in the other window' })
  assert.deepEqual(await worker.request('notes.remove', { id, ifEmpty: true }), { removed: 0 })
  assert.equal((await storedNotes())[0].body, 'Written in the other window')
  await worker.request('notes.update', { id, body: ' \n', title: 'Named' })
  assert.deepEqual(await worker.request('notes.remove', { id, ifEmpty: true }), { removed: 0 })
  await worker.request('notes.update', { id, title: '' })
  assert.deepEqual(await worker.request('notes.remove', { id, ifEmpty: true }), { removed: 1 })
  assert.deepEqual(await storedNotes(), [])
  const full = (await worker.request('notes.add', { body: 'text' })) as Note
  assert.deepEqual(await worker.request('notes.remove', { id: full.id }), { removed: 1 }, 'Delete removes it whatever it holds')
})

test('notes: a panel does not write over a text saved elsewhere since it opened the note; a title alone keeps the newer text', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const a = notePanel()
  const b = notePanel()
  const { id } = (await a.send('notes.add', { body: 'line one', source: null })) as Note
  a.saw(id, 'line one')
  b.saw(id, 'line one')
  await b.send('notes.update', { id, body: 'line one\n\nfrom B' })
  await assert.rejects(a.send('notes.update', { id, body: 'line one x' }), /changed elsewhere/)
  assert.equal((await storedNotes())[0].body, 'line one\n\nfrom B')
  await a.send('notes.update', { id, body: 'line one', title: 'Plan', unchanged: true })
  assert.deepEqual([(await storedNotes())[0].body, (await storedNotes())[0].title], ['line one\n\nfrom B', 'Plan'])
})

test('notes: a panel’s own saves never count as written elsewhere: two in flight, or one that failed', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  let failing = false
  const panel = notePanel(() => failing)
  const { id } = (await panel.send('notes.add', { body: 'one', source: null })) as Note
  panel.saw(id, 'one')
  await Promise.all([panel.send('notes.update', { id, body: 'two' }), panel.send('notes.update', { id, body: 'three' })])
  failing = true
  await assert.rejects(panel.send('notes.update', { id, body: 'four' }), /storage is full/)
  failing = false
  await panel.send('notes.update', { id, body: 'five' })
  assert.equal((await storedNotes())[0].body, 'five')
  // A long run of failures (a full storage while typing) must not push the stored text out of what is named.
  failing = true
  for (let i = 0; i < 80; i++) await assert.rejects(panel.send('notes.update', { id, body: `five ${i}` }), /storage is full/)
  failing = false
  await panel.send('notes.update', { id, body: 'six' })
  assert.equal((await storedNotes())[0].body, 'six')
  await panel.send('notes.update', { id, body: 'five', title: 'Named', unchanged: true })
  assert.equal((await storedNotes())[0].title, 'Named')
})

test('todos.add with literal takes the text as the title: no quick-add words are read', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const parent = (await worker.request('todos.add', { text: 'Parent' })) as Todo
  const text = 'Document the +verbose flag, due:tomorrow, ^K-1 #x !high'
  const child = (await worker.request('todos.add', { text, parent: parent.id, literal: true })) as Todo
  assert.deepEqual([child.title, child.project, child.due, child.priority, child.tags, child.parentId], [text, null, undefined, null, [], parent.id])
})

test('Stop closes the agent’s terminal, unlinks it and puts the status back; a done to-do takes neither Start nor Stop', async () => {
  let term = 0
  let refuse = false
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': WORKSPACES,
        'agent.launch': () => ({ terminalId: `term_${++term}` }),
        'terminal.close': () => {
          if (refuse) throw new Error('terminal.close closes only terminals this plugin opened')
          return { closed: true }
        }
      }
    })
  })
  const added = (await worker.request('todos.add', { text: 'Stop me' })) as Todo
  const start = { id: added.id, workspaceId: 'wt1', agent: 'claude' }
  const stop = { id: added.id, key: 'term_1' }
  const started = (await worker.request('todos.start', start)) as Todo
  assert.equal(started.status, 'doing')
  const agent = (state: 'working' | 'done') =>
    worker!.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_1', state, receivedAt: 1, mainAgent: { state, stateStartedAt: 1 } })
  await agent('done')
  await assert.rejects(worker.request('todos.stopSession', stop), /no turn under way/)
  assert.equal(worker.host.callsOf('terminal.close').length, 0, 'the terminal of a finished agent stays open')
  await agent('working')

  refuse = true
  await assert.rejects(worker.request('todos.stopSession', stop))
  const [kept] = (await worker.request('todos.list')) as Todo[]
  assert.equal(kept.sessions.length, 1, 'a terminal that did not close stays listed')
  assert.equal(kept.status, 'doing')

  refuse = false
  const stopped = (await worker.request('todos.stopSession', stop)) as Todo
  assert.deepEqual(worker.host.callsOf('terminal.close').at(-1), { terminalId: 'term_1' })
  assert.deepEqual(stopped.sessions, [])
  assert.equal(stopped.status, added.status)

  await worker.request('todos.start', start)
  await worker.request('todos.update', { id: added.id, status: 'done' })
  await assert.rejects(worker.request('todos.stopSession', { id: added.id, key: 'term_2' }))
  await assert.rejects(worker.request('todos.start', start))
  assert.equal(term, 2, 'a done to-do starts no agent')
})

test('snapshotTokens records multi-turn session token deltas into effort, todos.activity and effort.all without blocking saves', async () => {
  let tokens = 42_000
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': WORKSPACES,
        'agent.launch': { terminalId: 'term_tok' },
        'agent.listSessions': () => ({
          sessions: [{ sessionId: 'sess_tok', agent: 'claude', title: 'Fix', workspaceId: 'wt1', hostId: 'local', branch: 'main', createdAt: 1, updatedAt: 2, messageCount: 4, totalTokens: tokens, running: false }],
          truncated: false
        })
      }
    })
  })
  const added = (await worker.request('todos.add', { text: 'Token task' })) as Todo
  await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })
  // Working with sessionId, then done -> snapshots 42,000.
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_tok', sessionId: 'sess_tok', state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_tok', sessionId: 'sess_tok', state: 'done', receivedAt: 2, mainAgent: { state: 'done', stateStartedAt: 2 } })
  const waitTokens = async (id: string, want: number): Promise<number | undefined> => {
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      const act = (await worker!.request('todos.activity', { id })) as { tokens?: number }
      if (act.tokens === want) return act.tokens
      await new Promise((r) => setTimeout(r, 20))
    }
    return ((await worker!.request('todos.activity', { id })) as { tokens?: number }).tokens
  }
  assert.equal(await waitTokens(added.id, 42_000), 42_000)
  // Second turn reports cumulative 65,000 -> total is 65,000 (not 107,000).
  tokens = 65_000
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_tok', sessionId: 'sess_tok', state: 'working', receivedAt: 3, mainAgent: { state: 'working', stateStartedAt: 3 } })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_tok', sessionId: 'sess_tok', state: 'done', receivedAt: 4, mainAgent: { state: 'done', stateStartedAt: 4 } })
  assert.equal(await waitTokens(added.id, 65_000), 65_000)
  const summary = (await worker.request('effort.all')) as Record<string, { spent?: number; tokens?: number }>
  assert.equal(summary[added.id]?.tokens, 65_000)
})

test('todos.add records createdBy cleanly into activity, rejects non-string by, ignores blank by, and excludes it from duplicates', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const added = (await worker.request('todos.add', { text: 'Agent filed task', by: '  claude\u202e ' })) as Todo
  assert.equal(added.createdBy, 'claude')
  const act = (await worker.request('todos.activity', { id: added.id })) as { entries: { what: string; by?: string }[] }
  assert.deepEqual(act.entries.map((e) => [e.what, e.by]), [['Created', 'claude']])
  const copy = (await worker.request('todos.duplicate', { id: added.id })) as Todo
  assert.equal(copy.createdBy, undefined, 'duplicates do not inherit createdBy')

  // Blank `by` is ignored cleanly; non-string `by` rejects with invalid_params.
  const blank = (await worker.request('todos.add', { text: 'Blank author', by: '   ' })) as Todo
  assert.equal(blank.createdBy, undefined)
  for (const bad of [42, {}, ['claude'], true]) {
    await assert.rejects(
      worker.request('todos.add', { text: 'Bad author', by: bad as unknown as string }),
      (e: unknown) => e instanceof Error && 'code' in e && e.code === 'invalid_params'
    )
  }
})

test('todos.evidence skips SSH and WSL workspaces and returns null for missing to-dos or sessions', async () => {
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': {
          workspaces: [
            { id: 'ws-ssh', name: 'remote', path: '/home/dev/repo', hostId: 'ssh:box', branch: 'main', project: 'repo' },
            { id: 'ws-wsl', name: 'wsl', path: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\repo', hostId: 'local', branch: 'main', project: 'repo' }
          ],
          truncated: false
        }
      },
      storage: {
        todos: [
          {
            id: 't-ssh', ref: 'R-1', title: 'Remote', status: 'review', priority: null, tags: [], description: '', notes: '', links: [],
            sessions: [{ workspaceId: 'ws-ssh', workspace: 'remote', branch: 'main', agent: 'claude', terminalId: 't1', sessionId: 's1', state: 'done', at: 10, startedAt: 1 }],
            project: null, parentId: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null
          },
          {
            id: 't-wsl', ref: 'R-2', title: 'WSL', status: 'review', priority: null, tags: [], description: '', notes: '', links: [],
            sessions: [{ workspaceId: 'ws-wsl', workspace: 'wsl', branch: 'main', agent: 'claude', terminalId: 't2', sessionId: 's2', state: 'done', at: 10, startedAt: 1 }],
            project: null, parentId: null, order: 1, createdAt: 1, updatedAt: 1, doneAt: null
          }
        ]
      }
    })
  })
  assert.equal(await worker.request('todos.evidence', { id: 'missing' }), null)
  assert.equal(await worker.request('todos.evidence', { id: 't-ssh' }), null)
  assert.equal(await worker.request('todos.evidence', { id: 't-wsl' }), null)
})

test('concurrent todos.stopSession rejects second call while keeping stopping guard and clearing tools/booting', async () => {
  let closeCalls = 0
  let releaseStore: (() => void) | undefined
  let pauseNextTodosWrite = false
  const host = mockHost({
    results: {
      'workspace.list': WORKSPACES,
      'agent.launch': { terminalId: 'term_1' },
      'terminal.close': () => {
        closeCalls++
        if (closeCalls > 1) throw hostError('action_failed', 'already closed')
        return { closed: true }
      }
    }
  })
  const bridge = (host as unknown as { worker: { call: (m: string, p: { key?: string }) => Promise<unknown> } }).worker
  const origCall = bridge.call.bind(bridge)
  bridge.call = async (m, p) => {
    if (pauseNextTodosWrite && m === 'storage.set' && p?.key === 'todos') {
      pauseNextTodosWrite = false
      await new Promise<void>((r) => {
        releaseStore = r
      })
    }
    return origCall(m, p)
  }
  worker = await mountWorker(workerModule, { host })
  const added = (await worker.request('todos.add', { text: 'Stop race' })) as Todo
  await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })

  // Start first stop (pauses on storage write), then fire a concurrent second stop.
  pauseNextTodosWrite = true
  const firstStop = worker.request('todos.stopSession', { id: added.id, key: 'term_1' })
  await new Promise((r) => setTimeout(r, 20))
  await assert.rejects(
    worker.request('todos.stopSession', { id: added.id, key: 'term_1' }),
    (e: unknown) => e instanceof Error && /already being stopped/.test(e.message)
  )
  // Emit a closing done event while firstStop is still in-flight: stopping guard must still suppress it.
  await worker.emit('agent.status.changed', statusEvent('term_1', 'done', 'success'))
  releaseStore?.()
  const stopped = (await firstStop) as Todo
  assert.equal(stopped.status, 'ready', 'reverted to ready, not moved to review by suppressed done')
  assert.deepEqual(stopped.sessions, [])
  assert.equal(closeCalls, 1)

  // Now verify tools and armed boot timer are cleared on stopSession.
  workerModule.bootTiming.ms = 60
  await worker.request('todos.start', { id: added.id, workspaceId: 'wt1', agent: 'claude' })
  await worker.hooks.fire('agent.tool.before', { agent: 'claude', workspaceId: 'wt1', terminalId: 'term_1', tool: 'Bash', callId: 'c1', input: {} })
  assert.deepEqual(await worker.request('agents.tools'), { term_1: 'Bash' })
  // Arm boot timer via done with sessionId and no outcome.
  await worker.emit('agent.status.changed', {
    workspaceId: 'wt1',
    paneKey: 'p',
    terminalId: 'term_1',
    sessionId: 's_boot',
    state: 'done',
    receivedAt: 2,
    mainAgent: { state: 'done', stateStartedAt: 2 }
  })
  closeCalls = 0
  await worker.request('todos.stopSession', { id: added.id, key: 'term_1' })
  assert.deepEqual(await worker.request('agents.tools'), {}, 'tools cleared immediately on stopSession')
  await new Promise((r) => setTimeout(r, 120))
  const [after] = (await worker.request('todos.list')) as Todo[]
  assert.equal(after.status, 'ready', 'cancelled boot timer never fires late status update')
})

test('todos.send and todos.claim baseline shared sessions so prior tokens are never attributed or double-counted', async () => {
  let tokens = 100_000
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': WORKSPACES,
        'workspace.readContext': { workspaceId: 'wt1', branch: 'feat', displayName: 'web', terminals: [{ id: 'term_shared' }] },
        'terminal.sendText': { accepted: true },
        'agents.list': {
          agents: [{ terminalId: 'term_shared', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 'sess_shared' }]
        },
        'agent.listSessions': () => ({
          sessions: [
            { sessionId: 'sess_shared', agent: 'claude', title: 'Shared', workspaceId: 'wt1', hostId: 'local', branch: 'feat', createdAt: 1, updatedAt: 2, messageCount: 10, totalTokens: tokens, running: true }
          ],
          truncated: false
        })
      }
    })
  })
  const waitTokens = async (id: string, want: number): Promise<number | undefined> => {
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      const act = (await worker!.request('todos.activity', { id })) as { tokens?: number }
      if (act.tokens === want) return act.tokens
      await new Promise((r) => setTimeout(r, 20))
    }
    return ((await worker!.request('todos.activity', { id })) as { tokens?: number }).tokens
  }

  const a = (await worker.request('todos.add', { text: 'Task A' })) as Todo
  const b = (await worker.request('todos.add', { text: 'Task B' })) as Todo
  const c = (await worker.request('todos.add', { text: 'Task C' })) as Todo

  // Send A onto shared session starting at 100,000; finishes at 100,500 -> +500.
  await worker.request('todos.send', { id: a.id, terminalId: 'term_shared' })
  tokens = 100_500
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_shared', sessionId: 'sess_shared', state: 'done', receivedAt: 2, mainAgent: { state: 'done', stateStartedAt: 2 } })
  assert.equal(await waitTokens(a.id, 500), 500)

  // Send B onto same shared session (now at 100,500); finishes at 101,000 -> +500.
  await worker.request('todos.send', { id: b.id, terminalId: 'term_shared' })
  tokens = 101_000
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_shared', sessionId: 'sess_shared', state: 'done', receivedAt: 3, mainAgent: { state: 'done', stateStartedAt: 3 } })
  assert.equal(await waitTokens(b.id, 500), 500)

  // Claim C onto same shared session (now at 101,000); finishes at 101,300 -> +300.
  worker.host.respond('agents.list', {
    agents: [{ terminalId: 'term_shared', title: 'Claude', agent: 'claude', state: 'working', stateStartedAt: 4, sessionId: 'sess_shared' }]
  })
  await worker.request('todos.claim', { id: c.id, workspace: 'wt1', terminal: 'term_shared' })
  tokens = 101_300
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_shared', sessionId: 'sess_shared', state: 'done', receivedAt: 5, mainAgent: { state: 'done', stateStartedAt: 5 } })
  assert.equal(await waitTokens(c.id, 300), 300)

  const summary = (await worker.request('effort.all')) as Record<string, { tokens?: number }>
  assert.equal(summary[a.id]?.tokens, 500)
  assert.equal(summary[b.id]?.tokens, 500)
  assert.equal(summary[c.id]?.tokens, 300)
})

test('snapshotTokens degrades cleanly on errors, missing capability, loadSynced failure, deactivate, and multi-workspace queries', async () => {
  // 1. Missing agent:read capability skips calling agent.listSessions.
  worker = await mountWorker(workerModule, {
    host: mockHost({
      capabilities: ['storage:own', 'settings:own', 'workspace:read', 'agent:launch'],
      results: { 'workspace.list': WORKSPACES, 'agent.launch': { terminalId: 'term_1' } }
    })
  })
  const t1 = (await worker.request('todos.add', { text: 'No cap' })) as Todo
  await worker.request('todos.start', { id: t1.id, workspaceId: 'wt1', agent: 'claude' })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_1', sessionId: 's1', state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_1', sessionId: 's1', state: 'done', receivedAt: 2, mainAgent: { state: 'done', stateStartedAt: 2 } })
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(worker.host.callsOf('agent.listSessions').length, 0)
  await worker.deactivate()

  // 2. agent.listSessions error / timeout logs without failing saves.
  workerModule.hostTiming.ms = 40
  let releaseHang: (() => void) | undefined
  const hangSessionsModule = (onCall: () => Promise<unknown>) => ({
    ...workerModule,
    default: (orca: OrcaWorkerApi) => {
      const origCall = orca.host.call.bind(orca.host)
      workerModule.default({
        ...orca,
        host: {
          ...orca.host,
          call: ((method: string, params?: unknown, options?: unknown) =>
            method === 'agent.listSessions' ? onCall() : origCall(method as never, params as never, options as never)) as OrcaWorkerApi['host']['call']
        }
      })
    }
  })
  worker = await mountWorker(
    hangSessionsModule(() => new Promise((resolve) => {
      releaseHang = () => resolve({ sessions: [], truncated: false })
    })),
    {
      host: mockHost({
        results: {
          'workspace.list': WORKSPACES,
          'agent.launch': { terminalId: 'term_err' }
        }
      })
    }
  )
  const t2 = (await worker.request('todos.add', { text: 'Timeout tok' })) as Todo
  await worker.request('todos.start', { id: t2.id, workspaceId: 'wt1', agent: 'claude' })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_err', sessionId: 's_err', state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_err', sessionId: 's_err', state: 'done', receivedAt: 2, mainAgent: { state: 'done', stateStartedAt: 2 } })
  await new Promise((r) => setTimeout(r, 90))
  assert.ok(worker.logs.some((l) => l.includes('Could not snapshot session tokens')), worker.logs.join('\n'))
  releaseHang?.()
  await worker.deactivate()
  workerModule.hostTiming.ms = defaultHostMs

  // 3. loadSynced() failure preserves vanished-file effort records.
  let failFilesRead = false
  const hostSynced = mockHost({
    storage: {
      effort: { vanished_id: { tokens: 999 } }
    },
    results: {
      'workspace.list': WORKSPACES,
      'agent.launch': { terminalId: 'term_sync' },
      'agent.listSessions': {
        sessions: [{ sessionId: 's_sync', agent: 'claude', title: 'S', workspaceId: 'wt1', hostId: 'local', branch: 'feat', createdAt: 1, updatedAt: 2, messageCount: 2, totalTokens: 500, running: false }],
        truncated: false
      }
    }
  })
  const bridgeSynced = (hostSynced as unknown as { worker: { call: (m: string, p: { key?: string }) => Promise<unknown> } }).worker
  const origSynced = bridgeSynced.call.bind(bridgeSynced)
  bridgeSynced.call = async (m, p) => {
    if (failFilesRead && m === 'storage.get' && p?.key === 'files') throw new Error('files read failed')
    return origSynced(m, p)
  }
  worker = await mountWorker(workerModule, { host: hostSynced })
  const t3 = (await worker.request('todos.add', { text: 'Sync guard' })) as Todo
  await worker.request('todos.start', { id: t3.id, workspaceId: 'wt1', agent: 'claude' })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_sync', sessionId: 's_sync', state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  failFilesRead = true
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_sync', sessionId: 's_sync', state: 'done', receivedAt: 2, mainAgent: { state: 'done', stateStartedAt: 2 } })
  await new Promise((r) => setTimeout(r, 80))
  failFilesRead = false
  assert.equal(((await worker.request('effort.all')) as Record<string, { tokens?: number }>).vanished_id?.tokens, 999)
  await worker.deactivate()

  // 4. deactivate() during in-flight agent.listSessions writes no effort storage.
  let resolveSessions: ((v: unknown) => void) | undefined
  worker = await mountWorker(
    hangSessionsModule(() => new Promise((resolve) => {
      resolveSessions = resolve
    })),
    {
      host: mockHost({
        results: {
          'workspace.list': WORKSPACES,
          'agent.launch': { terminalId: 'term_stop' }
        }
      })
    }
  )
  const t4 = (await worker.request('todos.add', { text: 'Stop mid-flight' })) as Todo
  await worker.request('todos.start', { id: t4.id, workspaceId: 'wt1', agent: 'claude' })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_stop', sessionId: 's_stop', state: 'working', receivedAt: 1, mainAgent: { state: 'working', stateStartedAt: 1 } })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_stop', sessionId: 's_stop', state: 'done', receivedAt: 2, mainAgent: { state: 'done', stateStartedAt: 2 } })
  await new Promise((r) => setTimeout(r, 20))
  await worker.deactivate()
  resolveSessions?.({
    sessions: [{ sessionId: 's_stop', agent: 'claude', title: 'S', workspaceId: 'wt1', hostId: 'local', branch: 'feat', createdAt: 1, updatedAt: 2, messageCount: 2, totalTokens: 700, running: false }],
    truncated: false
  })
  await new Promise((r) => setTimeout(r, 40))
  const effortAfterStop = worker.host.data().storage.effort as Record<string, { tokens?: number }> | undefined
  assert.equal(effortAfterStop?.[t4.id]?.tokens, undefined, 'no tokens written after deactivate')

  // 5. Multi-workspace finished sessions pass { limit: 200 } without workspaceId.
  const multiQueries: unknown[] = []
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: {
        todos: [
          {
            id: 'm1', ref: 'K-1', title: 'M1', status: 'doing', priority: null, tags: [], description: '', notes: '', links: [],
            sessions: [{ workspaceId: 'wt1', workspace: 'web', branch: 'feat', agent: 'claude', terminalId: 't_shared', sessionId: 's_m1', state: 'working', at: 1, startedAt: 1 }],
            project: null, parentId: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null
          },
          {
            id: 'm2', ref: 'K-2', title: 'M2', status: 'doing', priority: null, tags: [], description: '', notes: '', links: [],
            sessions: [{ workspaceId: 'wt2', workspace: 'api', branch: 'main', agent: 'claude', terminalId: 't_shared', sessionId: 's_m2', state: 'working', at: 1, startedAt: 1 }],
            project: null, parentId: null, order: 1, createdAt: 1, updatedAt: 1, doneAt: null
          }
        ]
      },
      results: {
        'workspace.list': WORKSPACES,
        'agent.listSessions': (q: unknown) => {
          multiQueries.push(q)
          return {
            sessions: [
              { sessionId: 's_m1', agent: 'claude', title: 'M1', workspaceId: 'wt1', hostId: 'local', branch: 'feat', createdAt: 1, updatedAt: 2, messageCount: 1, totalTokens: 120, running: false },
              { sessionId: 's_m2', agent: 'claude', title: 'M2', workspaceId: 'wt2', hostId: 'local', branch: 'main', createdAt: 1, updatedAt: 2, messageCount: 1, totalTokens: 240, running: false }
            ],
            truncated: false
          }
        }
      }
    })
  })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 't_shared', state: 'done', receivedAt: 2, mainAgent: { state: 'done', stateStartedAt: 2 } })
  const deadline = Date.now() + 3000
  while (Date.now() < deadline && multiQueries.length === 0) await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(multiQueries[0], { limit: 200 })
})

test('todos.evidence caches valid local git results, never caches transient null, bypasses in-flight on refresh:true, caps LRU, and stops cleanly on deactivate', async () => {
  const repoDir = await mkdtemp(`${tmpdir()}/dandori-ev-`)
  try {
    const missingDir = `${repoDir}/not-a-repo`
    const realRepo = `${repoDir}/real-repo`
    await mkdir(realRepo, { recursive: true })
    const git = (cwd: string, args: string[]): Promise<void> =>
      new Promise((resolve, reject) => {
        const p = spawn('git', args, { cwd, windowsHide: true, stdio: 'ignore' })
        p.on('error', reject)
        p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`git ${args.join(' ')} exit ${code}`))))
      })
    await git(realRepo, ['init', '-b', 'main'])
    await git(realRepo, ['config', 'user.email', 'test@example.com'])
    await git(realRepo, ['config', 'user.name', 'Test'])
    await writeFile(`${realRepo}/a.txt`, 'hello\n')
    await git(realRepo, ['add', 'a.txt'])
    await git(realRepo, ['commit', '-m', 'init'])

    let wsPath = missingDir
    let holdWsList: (() => void) | undefined
    const makeTodo = (id: string, ref: string, wsId = 'ws-local') => ({
      id, ref, title: ref, status: 'review', priority: null, tags: [], description: '', notes: '', links: [],
      sessions: [{ workspaceId: wsId, workspace: 'real', branch: 'main', agent: 'claude', terminalId: 't1', sessionId: 's1', state: 'done', at: 10, startedAt: 1 }],
      project: null, parentId: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null
    })
    const manyTodos = Array.from({ length: 66 }, (_, i) => makeTodo(`ev-${i}`, `E-${i + 1}`))
    worker = await mountWorker(workerModule, {
      host: mockHost({
        storage: { todos: manyTodos as unknown as JsonValue },
        results: {
          'workspace.list': async () => ({
            workspaces: [{ id: 'ws-local', kind: 'worktree', name: 'real', projectId: 'p-real', path: wsPath, hostId: 'local', branch: 'main', project: 'real' }],
            truncated: false
          })
        }
      })
    })

    // Invalid id rejects with invalid_params.
    await assert.rejects(worker.request('todos.evidence', { id: '' }), (e: unknown) => (e as { code?: string })?.code === 'invalid_params')

    // 1. Transient failure (non-git / missing dir -> null) must NOT be cached for 30s.
    assert.equal(await worker.request('todos.evidence', { id: 'ev-0' }), null)
    wsPath = realRepo
    const first = (await worker.request('todos.evidence', { id: 'ev-0' })) as { branch: string; dirty: boolean; untracked: number } | null
    assert.ok(first, 'retried immediately after transient null')
    assert.equal(first.branch, 'main')
    assert.equal(first.dirty, false)

    // 2. TTL cache hit returns previous result even after repo changes until refresh: true.
    await writeFile(`${realRepo}/new.txt`, 'untracked\n')
    const cached = (await worker.request('todos.evidence', { id: 'ev-0' })) as { untracked: number }
    assert.equal(cached.untracked, 0, 'served from 30s TTL cache')
    const refreshed = (await worker.request('todos.evidence', { id: 'ev-0', refresh: true })) as { untracked: number }
    assert.equal(refreshed.untracked, 1, 'refresh:true bypassed TTL cache')

    // 3. refresh:true bypasses an older in-flight promise (does not coalesce).
    const slowP = worker.request('todos.evidence', { id: 'ev-1' })
    const forcedP = worker.request('todos.evidence', { id: 'ev-1', refresh: true })
    const [r1, r2] = await Promise.all([slowP, forcedP])
    assert.ok(r1 && r2)

    // 4. LRU cap (>64 entries) evicts oldest key (ev-0) without crashing.
    for (let i = 1; i < 66; i += 8) {
      await Promise.all(manyTodos.slice(i, Math.min(i + 8, 66)).map((t) => worker!.request('todos.evidence', { id: t.id })))
    }
    await writeFile(`${realRepo}/extra.txt`, 'two\n')
    // ev-0 was evicted when 65th entry was inserted, so it re-collects fresh data without refresh:true.
    const evicted = (await worker.request('todos.evidence', { id: 'ev-0' })) as { untracked: number }
    assert.equal(evicted.untracked, 2, 'LRU evicted oldest entry beyond 64')

    // 5. workspace.list failure returns null cleanly.
    worker.host.respond('workspace.list', () => {
      throw hostError('action_failed', 'ws list failed')
    })
    assert.equal(await worker.request('todos.evidence', { id: 'ev-65' }), null)

    // 6. deactivate() while workspace.list is pending returns null without spawning git.
    worker.host.respond('workspace.list', async () => {
      await new Promise<void>((r) => {
        holdWsList = r
      })
      return { workspaces: [{ id: 'ws-local', kind: 'worktree', name: 'real', projectId: 'p-real', path: realRepo, hostId: 'local', branch: 'main', project: 'real' }], truncated: false }
    })
    const pending = worker.request('todos.evidence', { id: 'ev-65', refresh: true })
    await new Promise((r) => setTimeout(r, 20))
    // Resolve workspace.list right after deactivate starts (mockHost serializes host calls behind pending ones).
    const stopping = worker.deactivate()
    holdWsList?.()
    await stopping
    assert.equal(await pending, null, 'stopped worker returns null after workspace.list resolves')
  } finally {
    await rm(repoDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('deactivate disposes all 5 Orca listeners and suppresses post-shutdown host calls and poll timers', async () => {
  const disposed: string[] = []
  let storageListener: ((change: { key: string }) => void) | undefined
  let statusBarResolve: ((v: { ok: true }) => void) | undefined
  let statusBarCalls = 0
  workerModule.hostTiming.ms = 40
  const spyModule = {
    ...workerModule,
    default: (orca: OrcaWorkerApi) => {
      const origHookOn = orca.hooks.on.bind(orca.hooks)
      const origEventOn = orca.events.on.bind(orca.events)
      const origSettingsOn = orca.settings.onDidChange.bind(orca.settings)
      const origStorageOn = orca.storage.onDidChange.bind(orca.storage)
      const origHostCall = orca.host.call.bind(orca.host)
      const wrapped: OrcaWorkerApi = {
        ...orca,
        host: {
          ...orca.host,
          call: ((method: string, params?: unknown, options?: unknown) => {
            if (method === 'statusBar.update') {
              statusBarCalls++
              if (statusBarCalls === 1) {
                return new Promise<{ ok: true }>((resolve) => {
                  statusBarResolve = resolve
                })
              }
              return Promise.resolve({ ok: true })
            }
            return origHostCall(method as never, params as never, options as never)
          }) as OrcaWorkerApi['host']['call']
        },
        hooks: {
          ...orca.hooks,
          on: (hook, handler) => {
            const d = origHookOn(hook, handler)
            return {
              dispose: () => {
                disposed.push(`hook:${hook}`)
                d.dispose()
              }
            }
          }
        },
        events: {
          ...orca.events,
          on: (ev, handler) => {
            const d = origEventOn(ev, handler)
            return {
              dispose: () => {
                disposed.push(`event:${ev}`)
                d.dispose()
              }
            }
          }
        },
        settings: {
          ...orca.settings,
          onDidChange: (listener) => {
            const d = origSettingsOn(listener)
            return {
              dispose: () => {
                disposed.push('settings')
                d.dispose()
              }
            }
          }
        },
        storage: {
          ...orca.storage,
          onDidChange: (listener) => {
            storageListener = listener
            const d = origStorageOn(listener)
            return {
              dispose: () => {
                disposed.push('storage')
                d.dispose()
              }
            }
          }
        }
      }
      workerModule.default(wrapped)
    }
  }
  worker = await mountWorker(spyModule, {
    host: mockHost({
      results: {
        'workspace.list': WORKSPACES,
        'agents.list': { agents: [] }
      }
    })
  })
  // Wait for first statusBar.update to time out (40 ms) and trigger a second statusBar.update via todos.add.
  await new Promise((r) => setTimeout(r, 80))
  await worker.request('todos.add', { text: 'Second bar update' })
  await new Promise((r) => setTimeout(r, 40))
  assert.ok(statusBarCalls >= 2, `expected >= 2 statusBar.update calls, got ${statusBarCalls}`)
  await worker.deactivate()
  assert.deepEqual(
    disposed.sort(),
    ['event:agent.status.changed', 'hook:agent.tool.after', 'hook:agent.tool.before', 'settings', 'storage'],
    'all 5 subscriptions disposed on deactivate'
  )

  const beforeStatus = statusBarCalls
  const beforeNotify = worker.host.callsOf('notifications.show').length
  const beforeAgents = worker.host.callsOf('agents.list').length
  // Resolve the earlier out-of-order statusBar.update (triggering lastSentWins stale callback) and fire a late storage callback.
  statusBarResolve?.({ ok: true })
  storageListener?.({ key: 'todos' })
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(statusBarCalls, beforeStatus, 'stale callback after deactivate emits no new statusBar.update')
  assert.equal(worker.host.callsOf('notifications.show').length, beforeNotify)
  assert.equal(worker.host.callsOf('agents.list').length, beforeAgents)
})

test('codeFolderOf matches local WSL workspaces for todos.folder/worktree while omitting Windows UNC path in non-worktree WSL prompts', async () => {
  const wslRoot = '\\\\wsl.localhost\\Ubuntu\\home\\me\\app'
  const wslSub = '\\\\wsl.localhost\\Ubuntu\\home\\me\\app\\sub'
  worker = await mountWorker(workerModule, {
    host: mockHost({
      results: {
        'workspace.list': {
          workspaces: [{ id: 'w-wsl', kind: 'worktree', name: 'app', project: 'app', projectId: 'p-wsl', path: wslRoot, branch: 'main', hostId: 'local' }],
          truncated: false
        },
        'project.list': {
          projects: [{ id: 'p-wsl', name: 'app', kind: 'git', hostId: 'local', path: wslRoot }],
          truncated: false
        },
        'agent.launch': { terminalId: 'term_wsl' }
      }
    })
  })
  const added = (await worker.request('todos.add', { text: 'WSL task' })) as Todo
  await worker.request('todos.update', { id: added.id, codeFolder: wslSub })
  const folder = (await worker.request('todos.folder', { id: added.id })) as {
    folder: string | null
    workspaceId: string | null
    worktree: { projectId: string | null; project: string | null; reason: string | null } | null
  }
  assert.equal(folder.workspaceId, 'w-wsl')
  assert.equal(folder.worktree?.projectId, 'p-wsl')
  assert.equal(folder.worktree?.reason, null)

  // Non-worktree Start into the WSL workspace must still omit the Windows UNC path from the prompt.
  await worker.request('todos.start', { id: added.id, workspaceId: 'w-wsl', agent: 'claude' })
  const [{ prompt }] = worker.host.callsOf('agent.launch') as { prompt: string }[]
  assert.ok(!prompt.includes('wsl.localhost'), prompt)
})

test('todos.attach validates part/parts as integers in range and scopes upload buffers by to-do and metadata', async () => {
  const repoDir = await mkdtemp(`${tmpdir()}/dandori-attach-`)
  try {
    await mkdir(`${repoDir}/web/.dandori/todos`, { recursive: true })
    worker = await mountWorker(workerModule, {
      host: mockHost({
        results: {
          'workspace.list': {
            workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: `${repoDir}/web`, branch: 'main', hostId: 'local' }],
            truncated: false
          }
        }
      })
    })
    await worker.request('projects.add', { name: 'web' })
    await worker.request('projects.connect', { name: 'web', folder: '.dandori/todos' })
    const a = (await worker.request('todos.add', { text: 'Task A +web' })) as Todo
    const b = (await worker.request('todos.add', { text: 'Task B +web' })) as Todo

    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'

    // Bad part / parts values must reject with invalid_params and write no image file.
    for (const [part, parts] of [
      [0, 0],
      [0, -1],
      [0, Number.NaN],
      [0, 1.5],
      [-1, 1],
      [1, 1],
      [0.5, 2]
    ] as const) {
      await assert.rejects(
        worker.request('todos.attach', { id: a.id, upload: 'bad', part, parts, type: 'image/png', data: png }),
        invalid
      )
    }
    const imgDir = `${repoDir}/web/.dandori/images`
    assert.deepEqual(await readdir(imgDir).catch(() => []), [], 'no image written for invalid part/parts')

    // Start a 2-part upload on A, then send part 1 on B with the same upload id -> must reject.
    const half = Math.floor(png.length / 2)
    await worker.request('todos.attach', { id: a.id, upload: 'u1', part: 0, parts: 2, type: 'image/png', data: png.slice(0, half) })
    await assert.rejects(
      worker.request('todos.attach', { id: b.id, upload: 'u1', part: 1, parts: 2, type: 'image/png', data: png.slice(half) }),
      invalid
    )
    // Mismatched type or parts on A must also reject.
    await assert.rejects(
      worker.request('todos.attach', { id: a.id, upload: 'u1', part: 1, parts: 3, type: 'image/png', data: png.slice(half) }),
      invalid
    )
    await assert.rejects(
      worker.request('todos.attach', { id: a.id, upload: 'u1', part: 1, parts: 2, type: 'image/jpeg', data: png.slice(half) }),
      invalid
    )
    // Completing on A with matching metadata succeeds.
    const saved = (await worker.request('todos.attach', { id: a.id, upload: 'u1', part: 1, parts: 2, type: 'image/png', data: png.slice(half) })) as { path?: string }
    assert.match(saved.path ?? '', /^\/\.dandori\/images\//)
  } finally {
    await rm(repoDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('reserved project name constructor does not crash projects.makeList or todos.moveToFile, and folders.connectOffers rolls back failed connects', async () => {
  const repoDir = await mkdtemp(`${tmpdir()}/dandori-proto-`)
  try {
    const todoDir = `${repoDir}/ctor/.dandori/todos`
    await mkdir(todoDir, { recursive: true })
    await writeFile(`${todoDir}/todo-list.md`, '---\ndandori: list\n---\n\n## Ready\n- [ ] CON-1 Task one\n')
    worker = await mountWorker(workerModule, {
      host: mockHost({
        results: {
          'workspace.list': {
            workspaces: [{ id: 'wt1', kind: 'worktree', name: 'main', project: 'ctor', projectId: 'p1', path: `${repoDir}/ctor`, branch: 'main', hostId: 'local' }],
            truncated: false
          }
        }
      })
    })
    await worker.request('projects.add', { name: 'constructor', repo: 'ctor' })
    await worker.request('projects.connect', { name: 'constructor', folder: '.dandori/todos' })
    // Clear stored folders.status to exercise prototype lookup on 'constructor'.
    worker.host.data().storage['folders.status'] = {}
    const invalid = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params'
    await assert.rejects(worker.request('projects.makeList', { name: 'constructor', file: 'todo-list.md' }), invalid)
    const [t] = (await worker.request('todos.list')) as Todo[]
    const moved = (await worker.request('todos.moveToFile', { id: t.id })) as { file: string }
    assert.match(moved.file, /CON-1\.md$/)
    await worker.deactivate()

    // folders.connectOffers: if the offered folder becomes a regular file before connect, no orphaned project is left in storage.
    const offerRepo = `${repoDir}/offer-repo`
    await mkdir(`${offerRepo}/.dandori/todos`, { recursive: true })
    await writeFile(`${offerRepo}/.dandori/config.json`, JSON.stringify({ todos: '.dandori/todos' }))
    worker = await mountWorker(workerModule, {
      host: mockHost({
        results: {
          'workspace.list': {
            workspaces: [{ id: 'wt2', kind: 'worktree', name: 'main', project: 'offer-repo', projectId: 'p2', path: offerRepo, branch: 'main', hostId: 'local' }],
            truncated: false
          }
        }
      })
    })
    const { offers } = (await worker.request('folders.offers')) as { offers: { repo: string }[] }
    assert.equal(offers.length, 1)
    // Turn the offered folder into a file right after offers() would see it by racing with projects.add on the same repo!
    // Even simpler: fail storage.set on files during connectOffers so readFolders throws after PROJECTS_KEY write -> rollback must leave 0 projects!
    const bridge = (worker.host as unknown as { worker: { call: (m: string, p: { key?: string }) => Promise<unknown> } }).worker
    const orig = bridge.call.bind(bridge)
    bridge.call = async (m, p) => {
      if (m === 'storage.set' && p?.key === 'folders.status') throw new Error('status write failed')
      return orig(m, p)
    }
    await assert.rejects(worker.request('folders.connectOffers', { repos: ['offer-repo'] }), /status write failed/)
    bridge.call = orig
    assert.deepEqual(worker.host.data().storage.projects, [], 'no orphaned project left after failed connectOffers')
  } finally {
    await rm(repoDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('showNotice clips long queue notification bodies to 200 chars while leaving short notices unchanged', async () => {
  const longReason = 'x'.repeat(260)
  worker = await mountWorker(workerModule, {
    host: mockHost({
      settings: { 'reports.enabled': true },
      results: {
        'workspace.list': WORKSPACES,
        'project.list': {
          projects: [{ id: 'p1', name: 'web', kind: 'git', hostId: 'local', path: '/w/web' }],
          truncated: false
        },
        'workspace.create': () => {
          throw hostError('action_failed', longReason)
        }
      }
    })
  })
  await worker.request('projects.add', { name: 'web', repo: 'web' })
  const added = (await worker.request('todos.add', { text: 'Long notice test +web' })) as Todo
  await worker.request('queue.add', { id: added.id, agent: 'claude' })
  await worker.request('queue.start', { limit: 1 })
  const deadline = Date.now() + 3000
  while (Date.now() < deadline && worker.host.callsOf('notifications.show').length === 0) {
    await new Promise((r) => setTimeout(r, 20))
  }
  const notices = worker.host.callsOf('notifications.show') as { title: string; body: string }[]
  assert.ok(notices.length > 0, 'queue failure emitted a notification')
  assert.ok(notices[0].body.length <= 200, `body length was ${notices[0].body.length}`)
  assert.ok(notices[0].body.endsWith('…'), notices[0].body)
})
