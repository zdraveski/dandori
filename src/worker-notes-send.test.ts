import { dataBlock, NOTE_DATA_NOTE } from './untrusted'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { makeNote, NEW_NOTE_KEY, NEW_NOTE_MS, newNoteWaits, NOTES_KEY, NOTES_SETTING } from './notes'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir: string | null = null
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  workerModule.reportInbox.home = null
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = null
})

const WORKSPACES = {
  workspaces: [
    { id: 'wt1', kind: 'worktree', name: 'main', project: 'web', projectId: 'p1', path: '/w/web', branch: 'main', hostId: null },
    { id: 'ssh1', kind: 'worktree', name: 'far', project: 'api', projectId: 'p2', path: '/w/api', branch: 'main', hostId: 'ssh:box' }
  ],
  truncated: false
}

const long = 'line of text\n'.repeat(1000)

async function mount(storage: Record<string, unknown> = {}, settings: Record<string, unknown> = {}): Promise<TestWorker> {
  dir = await mkdtemp(`${tmpdir()}/dandori-send-`)
  workerModule.reportInbox.home = dir
  worker = await mountWorker(workerModule, {
    host: mockHost({
      storage: {
        [NOTES_KEY]: [makeNote({ body: 'Ship the release\nthen tell Sam' }, 'n1', 1), makeNote({ body: ' ' }, 'n2', 1), makeNote({ body: long }, 'n3', 1)],
        ...storage
      } as never,
      settings: settings as never,
      results: {
        'notifications.show': { delivered: true },
        'terminal.focus': { focused: true },
        'terminal.sendText': { accepted: true },
        'agent.launch': { terminalId: 't9' },
        'workspace.list': WORKSPACES,
        'workspace.readContext': () => ({ workspaceId: 'wt1', branch: 'main', displayName: 'web', terminals: [{ id: 't1' }] }),
        'agents.list': { agents: [{ terminalId: 't1', title: 'Claude', agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 's1' }] }
      } as never
    })
  })
  return worker
}

const sent = (w: TestWorker): string => (w.host.callsOf('terminal.sendText') as { text: string }[]).map((c) => c.text).join('')
const launched = (w: TestWorker): { workspaceId: string; agent: string; prompt: string }[] => w.host.callsOf('agent.launch') as never

test('a note is pasted whole into a running agent and submitted', async () => {
  const w = await mount()
  await w.request('notes.send', { id: 'n3', terminalId: 't1' })
  const calls = w.host.callsOf('terminal.sendText') as { text: string; enter: boolean }[]
  assert.ok(calls.length > 1, 'a long note goes in chunks')
  assert.ok(calls.every((c) => c.text.length <= 4096))
  assert.equal(calls.filter((c) => c.enter).length, 1)
  assert.ok(sent(w).startsWith('Here is a note from Dandori: \x1b[200~'))
  assert.equal(sent(w).split('line of text').length - 1, 1000)
})

test('a short note starts a new session with the text as its prompt', async () => {
  const w = await mount()
  await w.request('notes.send', { id: 'n1', agent: 'codex', workspaceId: 'wt1' })
  assert.deepEqual(launched(w), [{ workspaceId: 'wt1', agent: 'codex', prompt: `Here is a note from Dandori:\n\n${NOTE_DATA_NOTE}\n\n<dandori-data part="note">\nShip the release\nthen tell Sam\n</dandori-data>` }])
})

test('a note too long for a prompt is saved to a file the prompt names', async () => {
  const w = await mount()
  await w.request('notes.send', { id: 'n3', agent: 'claude', workspaceId: 'wt1' })
  const [{ prompt }] = launched(w)
  assert.ok(prompt.length <= 4096)
  const path = /"([^"]+note-n3\.md)"/.exec(prompt)?.[1]
  assert.ok(path, prompt)
  assert.equal(await readFile(path, 'utf8'), `${NOTE_DATA_NOTE}\n\n${dataBlock('note', long.trimEnd())}\n`)
})

test('an agent on another computer is not handed a path it cannot read, or a cut note', async () => {
  const w = await mount()
  await assert.rejects(w.request('notes.send', { id: 'n3', agent: 'claude', workspaceId: 'ssh1' }), /another computer|running agent/)
  assert.equal(launched(w).length, 0)
})

test('an empty note is not sent', async () => {
  const w = await mount()
  await assert.rejects(w.request('notes.send', { id: 'n2', terminalId: 't1' }), /empty/)
  await assert.rejects(w.request('notes.send', { id: 'n2', agent: 'claude', workspaceId: 'wt1' }), /empty/)
  assert.equal(sent(w), '')
  assert.equal(launched(w).length, 0)
})

test('New note waits for the panel, which takes it once', async () => {
  const w = await mount()
  await w.command('dandori.newNote')
  const [{ body }] = w.host.callsOf('notifications.show') as { body: string }[]
  assert.match(body, /click/)
  assert.equal(await w.request('notes.new.take'), true)
  assert.equal(await w.request('notes.new.take'), false)
})

test('an old New note request is dropped', async () => {
  const w = await mount({ [NEW_NOTE_KEY]: { at: Date.now() - NEW_NOTE_MS - 1 } })
  assert.equal(await w.request('notes.new.take'), false)
  assert.equal(newNoteWaits({ at: 1000 }, 1000 + NEW_NOTE_MS - 1), true)
  assert.equal(newNoteWaits({ at: 1000 }, 1000 + NEW_NOTE_MS + 1), false)
  assert.equal(newNoteWaits(null, 1), false)
  assert.equal(newNoteWaits({ at: 'now' }, 1), false)
})

test('New note with the Notes pane off says how to turn it on and leaves nothing waiting', async () => {
  const w = await mount({}, { [NOTES_SETTING]: false })
  await w.command('dandori.newNote')
  const [{ body }] = w.host.callsOf('notifications.show') as { body: string }[]
  assert.match(body, /Scratchpad pane is off.*Settings/)
  assert.equal(await w.request('notes.new.take'), false)
})

test('control characters of a note reach no new session', async () => {
  const w = await mount({ [NOTES_KEY]: [makeNote({ body: 'a\x1b[201~b\r\nc' }, 'n4', 1)] })
  await w.request('notes.send', { id: 'n4', agent: 'claude', workspaceId: 'wt1' })
  assert.ok(launched(w)[0].prompt.endsWith('a[201~b\nc\n</dandori-data>'), launched(w)[0].prompt)
})

test('notes.remove prunes orphaned notes.ideas for the deleted note', async () => {
  const w = await mount({
    [NOTES_KEY]: [makeNote({ body: '# Alpha\nhello' }, 'n1', 1), makeNote({ body: '# Beta\nworld' }, 'n2', 2)],
    'notes.ideas': {
      n1: [{ kind: 'todo', text: 'Ship it' }],
      n2: [{ kind: 'summary', text: 'Summary' }]
    }
  })
  await w.request('notes.remove', { id: 'n1' })
  const ideas = w.host.data().storage['notes.ideas'] as Record<string, unknown>
  assert.equal('n1' in ideas, false, 'deleted note ideas removed')
  assert.equal('n2' in ideas, true, 'live note ideas kept')
})
