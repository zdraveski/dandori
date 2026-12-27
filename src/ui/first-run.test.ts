import { readUiApp } from './test-css'
// What someone new to Dandori meets: help that shows while there is nothing yet and goes away.
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Session, Todo } from '../model'
import { guideHtml } from './guide'
import { boardHintHtml, boardHtml, detailsAgentHtml, detailsHtml, headerHtml, listHtml, type AgentPanel } from './view'

const todo = (id: string, patch: Partial<Todo> = {}): Todo => ({
  id, ref: '', parentId: null, title: `T ${id}`, status: 'ready', priority: null, tags: [], project: null,
  description: '', notes: '', links: [], sessions: [], order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...patch
}) as Todo
const session: Session = { workspaceId: 'ws1', workspace: 'web', branch: null, agent: 'claude', terminalId: 't1', sessionId: null, state: 'working', at: 1, startedAt: 1 }
const panel = (over: Partial<AgentPanel> = {}): AgentPanel => ({
  workspaces: [{ id: 'ws1', name: 'web', branch: 'main' }], workspaceId: 'ws1', agent: 'claude', starting: false,
  recent: null, menu: null, running: null, sending: false, note: null, copied: null, ...over
}) as AgentPanel

test('the list with no to-dos yet says how to start, and where to learn more', () => {
  const html = listHtml([], 'active', '', 'any', {})
  assert.match(html, /No to-dos yet/)
  assert.ok(!html.includes('All clear'))
  assert.match(html, /Start an agent/)
  assert.match(html, /<button class="link-btn" type="button" data-action="copy-brief">Copy agent instructions<\/button>/)
  assert.match(html, /<button class="link-btn" type="button" data-action="guide">How Dandori works<\/button>/)
  assert.match(html, /<button class="link-btn" type="button" data-action="connect">Connect a repo folder<\/button>/)
})

test('with to-dos but none in this tab the list stays as it was', () => {
  const all = [todo('a', { status: 'done', doneAt: 2 })]
  const html = listHtml(all, 'active', '', 'any', {})
  assert.match(html, /All clear/)
  assert.ok(!html.includes('data-action="guide"'))
})

test('a focused project keeps its own offer of a folder, once', () => {
  const html = listHtml([], 'active', '', 'any', {}, true, new Map(), {}, false, [], 'Web')
  assert.equal(html.match(/data-action="connect"/g)?.length, 1)
  assert.match(html, /data-action="connect" data-tag="Web"/)
})

test('the only to-do says it can be opened; the line goes with a second one or a first agent', () => {
  const one = [todo('a')]
  assert.match(listHtml(one, 'active', '', 'any', {}), /<p class="first-tip">Open it to add details or hand it to an agent\.<\/p>/)
  for (const all of [[todo('a'), todo('b')], [todo('a', { sessions: [session] })], [todo('a', { status: 'done', doneAt: 2 })]])
    assert.ok(!listHtml(all, 'all', '', 'any', {}).includes('first-tip'))
  assert.ok(!listHtml(one, 'active', 'T a', 'any', {}).includes('first-tip'), 'not while searching')
  assert.ok(!listHtml(one, 'active', '', 'any', {}, true, new Map(), {}, false, one, null, 0, null, new Map(), new Set()).includes('first-tip'), 'not while selecting')
})

test('an empty board says what to do next and keeps "Drop here" for a board in use', () => {
  const hint = boardHintHtml([], '', 'any')
  assert.match(hint, /open it to hand it to an agent/)
  assert.match(hint, /data-action="guide">How Dandori works<\/button>/)
  assert.ok(!boardHtml([], '', 'any', {}).includes('Drop here'))
  assert.match(boardHtml([todo('a')], '', 'any', {}), /Drop here/)
  // A focus that hides them all is not a new board.
  assert.match(boardHtml([], '', 'any', {}, true, new Map(), {}, [todo('a')]), /Drop here/)
})

test('before the first agent, the to-do says what Start and Copy do', () => {
  const html = detailsAgentHtml(todo('a'), panel({ intro: true }), 0)
  assert.match(html, /Start opens a new agent session with this to-do as its prompt/)
  assert.match(html, /nothing runs until you press it/)
  assert.ok(!detailsAgentHtml(todo('a'), panel(), 0).includes('as its prompt'))
})

test('with no workspace open, Start says why it is off', () => {
  const html = detailsAgentHtml(todo('a'), panel({ workspaces: [], workspaceId: null }), 0)
  assert.match(html, /data-action="session-start" data-id="a" aria-describedby="start-why" disabled/)
  assert.match(html, /<p class="agent-split-why" id="start-why">No workspace is open in Orca\./)
  for (const over of [{ workspaces: null, workspaceId: null }, {}, { workspaces: [], workspaceId: null, worktree: { projectId: 'p1', project: 'web', reason: null, on: true } }])
    assert.ok(!detailsAgentHtml(todo('a'), panel(over), 0).includes('start-why'))
})

test('with workspaces open but none picked, Start says to pick one, or to tick New worktree where that can be ticked', () => {
  const picked = panel({ workspaces: [{ id: 'w1', name: 'web', branch: 'main' } as never], workspaceId: 'w1' })
  assert.ok(!detailsAgentHtml(todo('a'), picked, 0).includes('start-why'))
  const worktree = { projectId: 'p1', project: 'web', reason: null, on: false }
  const none = detailsAgentHtml(todo('a'), panel({ workspaces: picked.workspaces, workspaceId: null, worktree }), 0)
  assert.match(none, /data-action="session-start" data-id="a" aria-describedby="start-why" disabled/)
  assert.match(none, /id="start-why">Pick a workspace above, or tick New worktree, to start an agent\./)
  assert.match(detailsAgentHtml(todo('a'), panel({ workspaces: [], workspaceId: null, worktree }), 0), /id="start-why">No workspace is open in Orca\. [^<]*tick New worktree/)
  // No such box, or one that is off: it is not named.
  for (const over of [{}, { worktree: { ...worktree, projectId: null, reason: 'Add the repo to Orca first' } }])
    for (const workspaces of [picked.workspaces, []]) {
      const why = /id="start-why">([^<]*)/.exec(detailsAgentHtml(todo('a'), panel({ workspaces, workspaceId: null, ...over }), 0))?.[1] ?? ''
      assert.ok(why && !why.includes('New worktree'), why)
    }
})

test('the Agent section sits under the description, above the property rows', () => {
  const html = detailsHtml(todo('a'), 'panel')
  const at = (part: string): number => html.indexOf(part)
  assert.ok(at('id="d-description"') < at('id="d-agent"') && at('id="d-agent"') < at('id="d-status"'))
  assert.ok(!html.includes('d-to-agent'), 'no jump link is needed')
})

test('the Guide starts with three steps while there are no to-dos, and only then', () => {
  const fresh = guideHtml('', null, null, true)
  assert.match(fresh, /<h2 class="guide-first-h">Start here<\/h2>/)
  assert.match(fresh, /data-action="first-add">Add your first to-do<\/button>/)
  assert.ok(fresh.indexOf('guide-first') < fresh.indexOf('guide-toc'))
  assert.ok(!guideHtml('', null).includes('Start here'))
})

test('the Guide keeps every section at the same place when the first steps go away, so an opened fold stays on its own topic', () => {
  const place = (html: string): string[] => [...html.matchAll(/<(div class="guide-slot"|nav class="guide-toc"|section class="guide-sec" id="g-[a-z-]+")/g)].map((m) => m[1])
  assert.deepEqual(place(guideHtml('', null, null, true)), place(guideHtml('', null)))
})

test('Add your first to-do leaves the Guide for the add field', async () => {
  const app = await readUiApp()
  assert.match(app, /case 'first-add':\s+closeDetails\(\)\s+addInput\.focus\(\)/)
})

test('Guide and Settings are items of the More menu, which is lit while either page is open', () => {
  const closed = headerHtml([], 'light', false)
  assert.ok(!/data-action="(guide|settings|refresh)"/.test(closed), 'no buttons of their own')
  assert.ok(!closed.includes('head-more is-on'))
  const open = headerHtml([], 'light', false, '<h1>x</h1>', null, 'off', 'guide', false, { name: 'more', active: 0 })
  assert.match(open, /head-more is-on/)
  assert.match(open, /data-value="guide"[^]*data-value="settings"/)
})

test('a second click on the Guide button goes back', async () => {
  const app = await readUiApp()
  assert.match(app, /case 'guide':\s+if \(page\(\) !== 'guide'\) openPage\('guide'\)\s+else \{[^}]*?if \(previous\(getHistory\(\)\)\) go\('back'\)\s+else leavePage\(\)/)
  // The Guide that opened by itself has nothing to go back to: the focus goes to the More button, not lost to the page.
  assert.match(app, /leavePage\(\)\s+if \(document\.activeElement === document\.body\) focusTrigger\(HEAD_MENU\)/)
})

test('Stop is offered while an agent has a turn under way; a done to-do offers neither Stop nor Start', () => {
  const live = todo('a', { status: 'doing', sessions: [session] })
  assert.match(detailsAgentHtml(live, panel(), 0), /data-action="stop-ask"/)
  assert.match(detailsAgentHtml(live, panel({ stopAsked: 't1' }), 0), /data-action="stop-confirm"/)
  const finished = todo('a', { sessions: [{ ...session, state: 'done' }] })
  assert.ok(!detailsAgentHtml(finished, panel(), 0).includes('stop-ask'))
  const done = detailsAgentHtml(todo('a', { status: 'done', doneAt: 2, sessions: [session] }), panel({ stopAsked: 't1' }), 0)
  assert.ok(!/stop-ask|stop-confirm|session-start|agent-pick|No agent on this yet/.test(done), done)
})
