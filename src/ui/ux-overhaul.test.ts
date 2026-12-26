import { readUiApp, readUiCss } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Session, Todo } from '../model'
import { parseNotesUi } from '../notes'
import { brandFooterHtml, VERSION } from './brand'
import { shortcutsDialogHtml } from './guide'
import { linkChip } from './links'
import { notesHeadHtml, undoHtml as notesUndoHtml } from './notes-view'
import { UNDO_MS } from './pending-delete'
import { agentActionItems, boardHtml, codeFolderPlaceholder, detailsAgentHtml, detailsHtml, drawerHtml, filterTriggerHtml, headerHtml, listHtml, problemsBarHtml, rowActionsHtml, sessionChip, settingsHtml, spentHtml, tabsHtml, type AgentPanel, type LiveChips } from './view'

const todo = (id: string, over: Partial<Todo> = {}): Todo => ({
  id,
  ref: `WEB-${id}`,
  parentId: null,
  title: `Task ${id}`,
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

test('F4: stuck session chip uses warning icon, is-stuck class, and pauses healthy working pulse', () => {
  const now = 10_000_000
  const s: Session = { workspaceId: 'w', workspace: 'web', branch: null, agent: 'codex', terminalId: 't1', sessionId: null, state: 'working', at: 0, startedAt: 0 }
  const live: LiveChips = { working: { asked: now, since: { t1: now - 34 * 60_000 } }, stale: new Set() }
  const html = sessionChip(todo('1', { sessions: [s] }), live, now)
  assert.match(html, /class="session-chip is-stuck"/)
  assert.match(html, /class="stuck-icon"/)
  assert.match(html, /stuck 34m/)
  assert.ok(!html.includes('data-working'), 'stuck chip stops calm working pulse')
})

test('F5: board drawer nav orders ref left, stepper, divider, and Close at far top-right', () => {
  const html = detailsHtml(todo('1'), 'board')
  const nav = /<div class="d-nav">([^]*?)<\/div>/.exec(html)?.[1] ?? ''
  const refAt = nav.indexOf('id="d-ref"')
  const stepAt = nav.indexOf('id="d-step"')
  const sepAt = nav.indexOf('class="d-nav-sep"')
  const closeAt = nav.indexOf('data-action="close"')
  assert.ok(refAt >= 0 && refAt < stepAt && stepAt < sepAt && sepAt < closeAt, nav)
})

test('F6 & F9: board supports Clear done in Done header, bulk-select cards, and caps card labels to 2 + +N', () => {
  const doneTodo = todo('1', { status: 'done', doneAt: 10, tags: ['a', 'b', 'c', 'd'] })
  const html = boardHtml([doneTodo], '', 'any', {})
  assert.match(html, /data-action="clear">Clear done<\/button>/)
  assert.match(html, /class="label-more" title="c, d">\+2<\/span>/)
  const picking = boardHtml([doneTodo], '', 'any', {}, true, new Map(), {}, [doneTodo], 0, new Map(), undefined, null, new Set(['1']))
  assert.match(picking, /class="pick-row pick-card"[^>]*aria-checked="true"/)
})

test('F1 & F7: narrow Filter trigger reports active filter count', () => {
  assert.ok(!filterTriggerHtml('any', 'any', '', false).includes('filter-count'))
  assert.match(filterTriggerHtml('high', 'overdue', '#auth @codex', true), /class="filter-count">4<\/span>/)
})

test('F12: undo window is extended to 8 seconds and undo bar has dismiss control', async () => {
  assert.equal(UNDO_MS, 8000)
  for (const page of ['src/ui/panel.html', 'src/ui/board.html']) {
    const html = await readFile(page, 'utf8')
    assert.match(html, /data-action="undo-dismiss"/)
    assert.match(html, /<dialog id="confirm-dialog"/)
    assert.match(html, /<dialog id="keys-dialog"/)
  }
})

test('F13: ? shortcut dialog lists arrow and j/k navigation and opens full Guide', () => {
  const html = shortcutsDialogHtml(false)
  assert.match(html, /Keyboard shortcuts/)
  assert.match(html, /j \/ k/)
  assert.match(html, /data-action="keys-open-guide"/)
  assert.ok(!html.includes('⌘'), 'Windows uses Ctrl')
})

test('F14: 0-todo empty state renders inline 3-step starter card with clickable sample pills', () => {
  const html = listHtml([], 'active', '', 'any', {})
  assert.match(html, /class="empty starter"/)
  assert.match(html, /class="starter-steps"/)
  assert.match(html, /data-action="starter-sample"/)
})

test('F15: problems bar includes warning icon and overrun effort highlights provenance when unlinked', () => {
  const bar = problemsBarHtml([{ project: 'Web', file: 'todo.md', error: 'bad syntax', level: 'error' }])
  assert.match(bar, /<div class="problems-head"><svg/)
  const over = spentHtml(80 * 60_000, 60, false)
  assert.match(over, /class="effort-over"/)
  assert.match(over, /Previous agent time 1h 20m, over the 1h estimate/)
})

test('F2 & F21: About footer stays in More/Settings/Guide and small targets expand to 24px', async () => {
  assert.match(brandFooterHtml(), new RegExp(`v<b>${VERSION.replaceAll('.', '\\.')}</b>`))
  const css = await readUiCss()
  assert.match(css, /\.check\.sm::before \{\s*content: '';\s*position: absolute;\s*inset: -6px;/)
  assert.match(css, /\.session-chip\.is-stuck::before \{\s*inset: -3px -1px;/)
  assert.match(css, /\.sum-bar > svg \{/)
  assert.match(css, /\.menu-button\.filter-toggle \{\s*display: none;/)
  assert.match(css, /\.problems-head \.link-btn \{[^}]*min-height: 24px;/)
})

test('P1 pass 2: Scratchpad collapses by default, avoids Notes name collision, and matches 8s undo with dismiss', async () => {
  assert.equal(parseNotesUi(null).collapsed, true)
  assert.equal(parseNotesUi({ collapsed: false }).collapsed, false)
  assert.match(notesHeadHtml(3, true), /<span class="notes-title">Scratchpad<\/span>/)
  assert.match(notesHeadHtml(3, true), /title="Import \.md file"/)
  assert.match(notesUndoHtml(), /data-note-action="undo-dismiss"/)
  const notesCode = await readFile('src/ui/notes.ts', 'utf8')
  assert.match(notesCode, /const UNDO_MS = 8000/)
})

test('P1 pass 2: empty-state fleet bar labels unlinked Orca agents clearly and hides empty On hold tab', () => {
  const idle = { on: false, why: null, limit: 8, started: 0, items: [], active: [] } as never
  const bar = drawerHtml(
    idle,
    [],
    null,
    [],
    { tools: {}, stale: new Set(), loose: [{ terminalId: 't1', agent: 'claude', workspace: 'web', state: 'working', title: '' }] as never },
    10_000,
    () => false,
    false
  )
  assert.match(bar, /1 Orca agent working/)
  assert.match(bar, /class="sum-cue">Show<\/span>/)
  assert.ok(!tabsHtml([todo('1')], 'active').includes('On hold'))
  assert.match(tabsHtml([todo('1', { wait: { for: 'Alice' } })], 'active'), /On hold/)
})

test('P1 pass 2: In review promotes Review to primary CTA, deduplicates Actions, and adapts Code folder path by platform', () => {
  const t = todo('1', { status: 'review' })
  const p: AgentPanel = {
    workspaces: [{ id: 'w1', name: 'web', branch: 'main' }],
    workspaceId: 'w1',
    agent: 'claude',
    starting: false,
    recent: null,
    menu: null,
    running: null,
    sending: false,
    note: null,
    copied: null,
    review: { reports: true, busy: false, reviewer: { agent: 'codex', line: 'Reviewer: Codex (different from the builder, Claude)' } }
  }
  const html = detailsAgentHtml(t, p, 0)
  assert.match(html, /class="start-btn reviewer-go"[^>]*>.*Review with Codex<\/button>/)
  const actions = agentActionItems(t, p).map((i) => i.value)
  assert.ok(actions.includes('session-start'), 'Start in new session steps into Actions')
  assert.ok(!actions.includes('session-review'), 'no duplicate Review in Actions when inline primary CTA is shown')
  assert.equal(codeFolderPlaceholder(null, false), 'Where its code is, such as /home/you/code/web')
  assert.equal(codeFolderPlaceholder(null, true), 'Where its code is, such as C:\\Code\\web')
})

test('P0+P1 pass 3: F1 Review icon stroke, F3 linkChip aria-label, F5 ARIA command menus, F6 upload icon & Show cue, F8 interactive board priority, F10 declarative Settings agent filter', async () => {
  const css = await readUiCss()
  const app = await readUiApp()

  // F1: Review eye SVG uses stroke (not filled oval) and drops stale margin-left
  assert.match(css, /\.start-btn\.reviewer-go svg \{[^}]*fill: none;[^}]*stroke: currentColor;/s)
  assert.ok(!/\.props \.reviewer-go\s*\{/.test(css), 'stale reviewer-go offset removed')

  // F2: 260px narrow row right-aligns row-actions and folds secondary chips into Details
  assert.match(css, /\.row > \.row-actions \{\s*margin-top: 0;\s*margin-bottom: 6px;\s*margin-left: auto;/)

  // F3: linkChip exposes accessible label containing visible short text
  const chip = linkChip('https://github.com/org/repo/pull/42', 'short')
  assert.match(chip, /aria-label="Open pull request: repo#42"/)

  // F4: Board fleet bar pins sticky to viewport bottom
  assert.match(css, /\.board-sections \{[^}]*position: sticky;[^}]*bottom: 0;/s)

  // F5: Command menus use ARIA menu-button roles instead of combobox/listbox
  const moreOpen = headerHtml([], 'light', false, '<h1>x</h1>', null, 'off', null, false, { name: 'more', active: 0 })
  assert.match(moreOpen, /aria-haspopup="menu"/)
  assert.match(moreOpen, /role="menu"/)
  assert.match(moreOpen, /role="menuitem"/)
  assert.ok(!moreOpen.includes('role="combobox"'))
  const rowOpen = rowActionsHtml(todo('1'), { name: 'row:1', active: 0 })
  assert.match(rowOpen, /aria-haspopup="menu"/)
  assert.match(rowOpen, /role="menu"/)
  assert.match(rowOpen, /role="menuitem"/)

  // F6: Import .md icon depicts a document with an entering arrow and collapsed fleet bar rotates -90deg
  assert.match(notesHeadHtml(1, true), /M5\.5 6V2\.5H10L13\.5 6v7\.5h-8V12M10 2\.5V6h3\.5M2 9h7\.5M7\.5 7 9\.5 9 7\.5 11/)
  assert.match(css, /\.sum-bar > svg \{[^}]*transform: rotate\(-90deg\);/s)

  // F7: starter-sample prefills composer instead of immediately creating a real to-do
  const sampleCase = app.slice(app.indexOf("case 'starter-sample':"), app.indexOf("case 'show-added':"))
  assert.match(sampleCase, /addInput\.value = value/)
  assert.ok(!sampleCase.includes("'todos.add'"), 'starter pill prefills instead of committing immediately')

  // F8: Board cards render interactive priority menu trigger
  const boardCard = boardHtml([todo('b1', { priority: 'high' })], '', 'any', {})
  assert.match(boardCard, /data-menu="prio:b1"/)
  assert.match(boardCard, /data-action="menu" data-value="prio:b1"/)

  // F10: Settings agent filter renders declaratively and shows zero-match state
  const filtered = settingsHtml({ notes: true, projects: 0, agentsOpen: true, agentFilter: 'codex' }, '')
  assert.match(filtered, /id="s-agent-filter"[^>]*value="codex"/)
  assert.match(filtered, /data-value="codex"/)
  assert.ok(!filtered.includes('data-value="claude"'))
  const emptyFilter = settingsHtml({ notes: true, projects: 0, agentsOpen: true, agentFilter: 'zzzz-no-agent' }, '')
  assert.match(emptyFilter, /class="agent-filter-empty"[^>]*>No agents match “zzzz-no-agent”\.<\/p>/)

  // Pony Round 1 regressions
  const notesCode = await readFile('src/ui/notes.ts', 'utf8')
  assert.match(notesCode, /case 'undo-dismiss':[\s\S]*?hideBar\(\)\s*if \(removing\) armRemovalTimer\(\)/)
  assert.match(app, /if \(confirmDialog\?\.open \|\| keysDialog\?\.open \|\| paletteDialog\?\.open\)/)
  assert.match(app, /if \(confirmDialog\.open\) return/)
  assert.match(app, /event\.key\.toLowerCase\(\) === 'z' && deletion\.id\(\) !== null && !busy/)
  assert.match(app, /if \(event\.target instanceof Element && event\.target\.closest\('\.menu-foot, a\[href\]'\)\) return false/)
  assert.match(settingsHtml({ notes: true, projects: 0, agentsOpen: true }, ''), /<details class="agents-more" data-keep-open>/)
  assert.match(moreOpen, /<div class="menu-list"><div id="menu-more-list" role="menu"[^>]*>[\s\S]*<\/div><div class="menu-foot" role="presentation">/)
  assert.match(css, /\.card:has\(\.row-actions\.is-open, \.prio\.is-open\) \{[^}]*z-index: 6;/s)
  assert.match(css, /\.board \.card-meta \.prio \.menu-list \{[^}]*position: fixed;/s)
  assert.match(css, /\.menu-list:not\(:has\(\[aria-selected='true'\], \[aria-checked='true'\]\)\) \.menu-tick \{/)
})
