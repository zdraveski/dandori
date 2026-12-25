import { DATA_NOTE } from './untrusted'
import type { JsonValue } from 'orca'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Todo } from './model'
import { NOTE_BYTES, type Note } from './notes'
import { createNoteSender } from './ui/notes-save'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(async () => {
  workerModule.bootTiming.ms = 10_000
  await worker?.deactivate()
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
  for (let i = 0; i < 40; i++) {
    const act = (await worker.request('todos.activity', { id: added.id })) as { tokens?: number }
    if (act.tokens === 42_000) break
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(((await worker.request('todos.activity', { id: added.id })) as { tokens?: number }).tokens, 42_000)
  // Second turn reports cumulative 65,000 -> total is 65,000 (not 107,000).
  tokens = 65_000
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_tok', sessionId: 'sess_tok', state: 'working', receivedAt: 3, mainAgent: { state: 'working', stateStartedAt: 3 } })
  await worker.emit('agent.status.changed', { workspaceId: 'wt1', paneKey: 'p', terminalId: 'term_tok', sessionId: 'sess_tok', state: 'done', receivedAt: 4, mainAgent: { state: 'done', stateStartedAt: 4 } })
  for (let i = 0; i < 40; i++) {
    const act = (await worker.request('todos.activity', { id: added.id })) as { tokens?: number }
    if (act.tokens === 65_000) break
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(((await worker.request('todos.activity', { id: added.id })) as { tokens?: number }).tokens, 65_000)
  const summary = (await worker.request('effort.all')) as Record<string, { spent?: number; tokens?: number }>
  assert.equal(summary[added.id]?.tokens, 65_000)
})

test('todos.add records createdBy cleanly into activity and excludes it from duplicates', async () => {
  worker = await mountWorker(workerModule, { host: mockHost() })
  const added = (await worker.request('todos.add', { text: 'Agent filed task', by: '  claude\u202e ' })) as Todo
  assert.equal(added.createdBy, 'claude')
  const act = (await worker.request('todos.activity', { id: added.id })) as { entries: { what: string; by?: string }[] }
  assert.deepEqual(act.entries.map((e) => [e.what, e.by]), [['Created', 'claude']])
  const copy = (await worker.request('todos.duplicate', { id: added.id })) as Todo
  assert.equal(copy.createdBy, undefined, 'duplicates do not inherit createdBy')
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
