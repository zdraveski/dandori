import { readUiCss } from './test-css'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'
import { makeNote } from '../notes'
import { noteAgentHtml, noteViewHtml, type NoteSendPanel } from './notes-view'

const read = (name: string): Promise<string> => readFile(fileURLToPath(new URL(name, import.meta.url)), 'utf8')
const note = makeNote({ body: 'Ship it' }, 'n1', 1)
const send = (over: Partial<NoteSendPanel> = {}): NoteSendPanel => ({ open: false, busy: false, running: null, agents: ['claude', 'codex'], workspace: { id: 'wt1', name: 'web main' }, ...over })

test('an open note has a Send button, with or without the other two', () => {
  const alone = noteViewHtml(note, 1, null, send())
  assert.match(alone, /data-note-action="send-menu"[^>]*aria-expanded="false"/)
  assert.ok(!alone.includes('agent-todos'))
  const all = noteViewHtml(note, 1, { busy: null, ideas: [] }, send())
  assert.match(all, /<div class="agent-actions">.*agent-todos.*agent-summary.*send-menu.*<\/div>/s)
})

test('Send is aria-disabled for an empty note, so a press does not close the editor', () => {
  assert.match(noteAgentHtml(makeNote({ body: ' ' }, 'n2', 1), null, send()), /send-menu"[^>]*aria-disabled="true"/)
  assert.match(noteAgentHtml(note, null, send({ busy: true })), /send-menu"[^>]*aria-disabled="true"[^>]*><svg.*<\/svg>Sending…/)
})

test('while another note is being read by an agent, both buttons say they cannot be pressed, without the busy words', () => {
  const html = noteAgentHtml(note, { busy: null, waiting: true, ideas: [] })
  assert.match(html, /agent-todos"[^>]*aria-disabled="true"[^>]*>Turn into to-dos</)
  assert.match(html, /agent-summary"[^>]*aria-disabled="true"[^>]*>Summarise</)
  assert.ok(!noteAgentHtml(note, { busy: null, waiting: false, ideas: [] }).includes('aria-disabled'))
})

test('the open list offers running agents and a new session with each ticked agent', () => {
  const html = noteAgentHtml(note, null, send({ open: true, running: [{ terminalId: 't1', agent: 'claude', state: 'done', workspace: 'web', branch: 'main', title: 'Fix <x>' } as never, { terminalId: 't2', agent: 'gemini', state: 'done', workspace: 'web', branch: null, title: '' } as never] }))
  assert.match(html, /send-menu"[^>]*aria-expanded="true"/)
  assert.match(html, /data-note-action="send-running" data-terminal="t1"/)
  assert.ok(html.includes('Fix &lt;x&gt;'))
  assert.ok(!html.includes('data-terminal="t2"'), 'gemini is not ticked')
  assert.match(html, /data-note-action="send-new" data-agent="claude"/)
  assert.match(html, /data-note-action="send-new" data-agent="codex"/)
  assert.ok(html.includes('New session in web main'))
})

test('the list says when it is loading, when none runs and when there is no workspace', () => {
  assert.match(noteAgentHtml(note, null, send({ open: true })), /Loading…/)
  assert.match(noteAgentHtml(note, null, send({ open: true, running: [] })), /No agents running/)
  const nowhere = noteAgentHtml(note, null, send({ open: true, running: [], workspace: null }))
  assert.match(nowhere, /No workspace is open in Orca/)
  assert.ok(!nowhere.includes('send-new'))
})

test('the pane sends through notes.send and takes a New note request without moving focus', async () => {
  const src = await read('./notes.ts')
  assert.match(src, /request\('notes\.send', \{ id: note\.id, terminalId/)
  assert.match(src, /request\('notes\.send', \{ id: note\.id, agent/)
  assert.match(src, /request\('notes\.new\.take'\)/)
  assert.match(src, /key === NEW_NOTE_KEY/)
  assert.match(src, /add\('', null, true, false\)/)
  const app = await read('./app.ts')
  assert.match(app, /sendContext\.get = /)
  assert.match(app, /shownAgents\(ui\.agents\)/)
})

test('an edited note takes the height of the pane, never under 96px', async () => {
  const css = await readUiCss()
  assert.match(css, /\.notes-body:has\(\.note-editor\) \{[^}]*display: flex;[^}]*flex-direction: column;/)
  assert.match(css, /\.notes \.note-view:has\(\.note-editor\) \{[^}]*flex: 1 0 auto;/)
  assert.match(css, /\.notes \.note-editor \{[^}]*flex: 1 0 0px;[^}]*min-height: 96px;/)
})

test('the manifest offers Dandori: New note with no default key', async () => {
  const manifest = JSON.parse(await read('../../orca-plugin.json')) as { contributes: { commands: { id: string; title: string }[]; keybindings?: { command: string }[] } }
  assert.equal(manifest.contributes.commands.find((c) => c.id === 'dandori.newNote')?.title, 'Dandori: New note')
  assert.ok(!manifest.contributes.keybindings?.some((k) => k.command === 'dandori.newNote'))
})
