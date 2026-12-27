import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { rankFolders } from '../folders'
import type { Scope } from '../model'
import { TAG_COLORS, parseQuickAdd, tagColor, type Session, type Status, type Todo } from '../model'
import type { FileTodo } from '../todofile'
import { MARK } from './icons'
import { linkIcon } from './links'
import { REPLY_CHIPS } from '../reply-chips'
import { renderMarkdown } from './markdown'
import {
  ago,
  shortDate,
  activityHtml,
  boardHintHtml,
  boardHtml,
  labelHtml,
  queueHtml,
  CONNECT_AGENT,
  CONNECT_REPO,
  canNest,
  parentItems,
  parentLabelHtml,
  parentLinkHtml,
  subChipHtml,
  subIssuesHtml,
  agentActionItems,
  detailsStartHtml,
  detailsAgentHtml,
  reviewerItems,
  agentItems,
  agentName,
  detailsDatesHtml,
  detailsHtml,
  detailsLabelsHtml,
  detailsLinksHtml,
  detailsPriorityHtml,
  detailsStatusHtml,
  evidenceHtml,
  exactTime,
  filterNoteHtml,
  footHtml,
  headerHtml,
  listHtml,
  markdownViewHtml,
  newProjectHtml,
  pageNavHtml,
  paletteHtml,
  parseTagInput,
  projectChip,
  menuHtml,
  priorityItems,
  priorityMenuHtml,
  scopeItems,
  scopePickerHtml,
  sectionHtml,
  spentHtml,
  spentText,
  doneToday,
  doneTodayHtml,
  agentsNow,
  agentsNowHtml,
  onTask,
  pinnedSectionsHtml,
  staleTerminals,
  nextStale,
  NO_STALE,
  sessionChip,
  stillStale,
  toolChangeShows,
  toolLabel,
  projectActions,
  connectAgentItems,
  connectFolderFor,
  connectFolderItems,
  connectPageHtml,
  connectProjectFor,
  connectProjectItems,
  connectProjectPick,
  connectRepoFor,
  connectRepoItems,
  connectResultLine,
  detailsFileHtml,
  folderHint,
  projectsPageHtml,
  type ConnectView,
  projectStatusHtml,
  keptText,
  refreshProblemText,
  refreshOf,
  CONVERT_MENU,
  projectMark,
  projectRowsHtml,
  refChipHtml,
  repoItems,
  runningItems,
  settingsHtml,
  tabsHtml,
  waitCountdown,
  waitGroups,
  waitParts,
  waitWhen,
  codeFolderExample,
  codeFolderPlaceholder,
  shortPath,
  type AgentPanel,
  type RunningAgent,
  FOLLOW_WORKSPACE,
  parseUi,
  pickScope,
  detailsProblemHtml,
  conflictNoticeHtml,
  problemsBarHtml,
  offersBarHtml,
  parseSuggestions,
  dueItems,
  dueMenuHtml,
  headItems,
  menuListHtml,
  rowActionItems,
  rowActionsHtml,
  sortItems,
  sortMenuHtml,
  termMenuHtml
} from './view'

const todo = (over: Partial<Todo>): Todo => ({
  id: 'x',
  ref: '',
  title: 'x',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  parentId: null,
  ...over
})

const actions = (html: string): string[] => [...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1])

const colorsIn = (html: string): string[] => [...html.matchAll(/data-color="([^"]+)"/g)].map((m) => m[1])

const dropZones = (html: string): string[] => [...html.matchAll(/data-drop-status="([^"]+)"/g)].map((m) => m[1])

const picks = (html: string): string[] =>
  [...html.matchAll(/data-action="menu-pick" data-menu="([^"]+)" data-value="([^"]*)"/g)].map((m) => `${m[1]}:${m[2]}`)

const selectedPicks = (html: string): string[] =>
  [...html.matchAll(/aria-selected="true" data-action="menu-pick" data-menu="[^"]+" data-value="([^"]*)"/g)].map((m) => m[1])

test('links show as chips that open on a click: one on a row, all in the details', () => {
  const links = ['https://github.com/acme/web/pull/7', 'https://github.com/acme/web', 'https://docs.dev/guide']
  const row = listHtml([todo({ id: 'a', links })], 'active', '', 'any', {})
  assert.deepEqual(actions(row), ['toggle', 'open', 'link', 'menu', 'menu'])
  assert.match(row, /data-action="link" data-href="https:\/\/github.com\/acme\/web\/pull\/7"[^>]*>.*<span>web#7<\/span>/)
  assert.match(row, /class="more"[^>]*>\+2</)
  assert.equal(actions(detailsLinksHtml(todo({ links }))).filter((a) => a === 'link-remove').length, 3)
  assert.match(detailsLinksHtml(todo({ links })), /<span>acme\/web#7<\/span>/)
  assert.match(boardHtml([todo({ links })], '', 'any', {}), /data-action="link"/)
})

test('a board card has the row menu, and says what its agent asks and the next checklist item', () => {
  const session: Session = { workspaceId: 'w', workspace: 'w', branch: null, agent: 'claude', terminalId: 't', sessionId: null, state: 'blocked', at: 0, startedAt: 0 }
  const asked = todo({ id: 'a', status: 'review', sessions: [session], notes: 'Needs you: which <db>?', description: '- [x] one\n- [ ] two' })
  const html = boardHtml([asked], '', 'any', {})
  assert.match(html, /data-action="menu" data-value="row:a"/)
  assert.match(html, /<p class="card-ask"[^>]*><svg[^>]*>.*<\/svg><span>Needs you: which &lt;db&gt;\?<\/span><\/p>/)
  assert.match(html, />Next: two<\/p>/)
  assert.match(html, /aria-describedby="card-ask-a card-next-a /)
  const live = { working: { asked: 0, since: {} }, stale: new Set<string>(), tools: { t: 'Bash' } }
  const blocked = boardHtml([todo({ id: 'b', sessions: [session] })], '', 'any', {}, true, new Map(), {}, [], 0, new Map(), live)
  assert.match(blocked, />Asks to run Bash<\/span><\/p>/)
  const done = boardHtml([todo({ id: 'c', status: 'done', description: '- [ ] left' })], '', 'any', {})
  assert.ok(!/card-next|card-ask/.test(done))
})

test('a row ticks only from its box, opens details from its title, drags, and has no delete', () => {
  const html = listHtml([todo({ id: 'a', title: 'Fix login', tags: ['auth'], priority: 'high' })], 'active', '', 'any', {})
  assert.deepEqual(actions(html), ['toggle', 'open', 'menu', 'menu'])
  assert.match(html, /class="row" draggable="true" data-drag-id="a"/)
  assert.match(html, /role="checkbox" aria-checked="false" data-status="ready" aria-label="Fix login, Ready"/)
  assert.match(html, /data-action="open"[^>]*><span class="title-text">Fix login<\/span>/)
})

test('Active groups In review, In progress, Ready; Backlog and Done have tabs of their own', () => {
  const list = [
    todo({ id: 'a', status: 'doing' }),
    todo({ id: 'b' }),
    todo({ id: 'r', status: 'review' }),
    todo({ id: 'k', status: 'backlog' }),
    todo({ id: 'c', status: 'done', doneAt: 1 })
  ]
  const active = listHtml(list, 'active', '', 'any', {})
  assert.deepEqual(dropZones(active), ['review', 'doing', 'ready'])
  assert.match(active, /aria-checked="mixed" data-status="review"/)
  assert.match(active, /aria-checked="mixed" data-status="doing"/)
  assert.deepEqual(dropZones(listHtml(list, 'backlog', '', 'any', {})), ['backlog'])
  assert.deepEqual(dropZones(listHtml(list, 'all', '', 'any', {})), ['review', 'doing', 'ready', 'backlog', 'done'])
  assert.ok(!listHtml([todo({})], 'active', '', 'any', {}).includes('class="group"'), 'one status, no headers')
})

test('the status icon is a checkbox per status, on rows and on cards', () => {
  const list = (['backlog', 'ready', 'doing', 'review', 'done'] as const).map((status) => todo({ id: status, title: status, status, doneAt: status === 'done' ? 1 : null }))
  const states = (html: string): string[] =>
    [...html.matchAll(/class="status-icon" type="button" role="checkbox" aria-checked="([a-z]+)" data-status="([a-z]+)"/g)].map((m) => `${m[2]}:${m[1]}`)
  const rows = listHtml(list, 'all', '', 'any', {})
  assert.deepEqual(states(rows), ['review:mixed', 'doing:mixed', 'ready:false', 'backlog:false', 'done:true'])
  assert.match(rows, /data-status="done" aria-label="done, Done" title="Done: click to mark ready" data-action="toggle" data-id="done"><svg viewBox="0 0 14 14"/)
  assert.match(rows, /data-status="doing" aria-label="doing, In progress" title="In progress: click to mark done"/)
  const board = boardHtml(list, '', 'any', {})
  assert.deepEqual(states(board), ['backlog:false', 'ready:false', 'doing:mixed', 'review:mixed', 'done:true'])
  assert.match(board, /<div class="card-head"><button class="status-icon"[^>]*data-action="toggle" data-id="doing">.*<\/button><button class="card-open" type="button" data-action="open" data-id="doing"[^>]*><span class="card-title" id="card-title-doing"><span>doing<\/span><\/span><\/button>/)
})

test('a to-do ticked done a moment ago stays where it was, drawn done, until it is let go', () => {
  const list = [todo({ id: 'a', status: 'done', doneAt: 1 }), todo({ id: 'b' })]
  const leaving = new Map<string, Status>([['a', 'doing']])
  const active = listHtml(list, 'active', '', 'any', {}, true, leaving)
  assert.deepEqual(dropZones(active), ['doing', 'ready'])
  assert.match(active, /data-drop-status="doing"><div class="row is-done is-leaving" draggable="true" data-drag-id="a">\s*<button class="status-icon"[^>]*aria-checked="true" data-status="done"/)
  assert.ok(!listHtml(list, 'active', '', 'any', {}).includes('data-drag-id="a"'), 'let go: it leaves Active')
  assert.match(boardHtml(list, '', 'any', {}, true, leaving), /data-drop-status="doing"><article class="card is-done is-leaving"[^>]*data-drag-id="a"/)
  assert.ok(!listHtml([todo({ id: 'a' })], 'active', '', 'any', {}, true, leaving).includes('is-leaving'), 'reopened meanwhile: drawn as it is')
})

test('a to-do ticked done keeps its place among its old group for the beat, though done gave it a new order', () => {
  // Ticking done orders it first among the done ones (-1); held at its old order (between b and c) it stays there, not on top.
  const list = [todo({ id: 'a', status: 'done', doneAt: 1, order: -1 }), todo({ id: 'b', order: 1 }), todo({ id: 'c', order: 3 })]
  const at = (html: string, id: string): number => html.indexOf(`data-drag-id="${id}"`)
  const held = listHtml(list, 'all', '', 'any', {}, true, new Map([['a', { status: 'ready', order: 2 }]]))
  assert.ok(at(held, 'b') < at(held, 'a') && at(held, 'a') < at(held, 'c'), 'b, a, c')
  const card = boardHtml(list, '', 'any', {}, true, new Map([['a', { status: 'ready', order: 9 }]]))
  assert.ok(at(card, 'b') < at(card, 'c') && at(card, 'c') < at(card, 'a'), 'held last: b, c, a')
})

test('a leaving to-do plays its done moment on the first draw only; later draws in the beat hold the end state', () => {
  const list = [todo({ id: 'a', status: 'done', doneAt: 1 }), todo({ id: 'b' })]
  const fresh = new Map([['a', { status: 'ready' as const, order: 0 }]])
  const held = new Map([['a', { status: 'ready' as const, order: 0, held: true }]])
  assert.match(listHtml(list, 'all', '', 'any', {}, true, fresh), /class="row is-done is-leaving"/)
  assert.match(listHtml(list, 'all', '', 'any', {}, true, held), /class="row is-done is-leaving is-held"/)
  assert.match(boardHtml(list, '', 'any', {}, true, fresh), /class="card is-done is-leaving"/)
  assert.match(boardHtml(list, '', 'any', {}, true, held), /class="card is-done is-leaving is-held"/)
})

test('labels are a hairline pill with a dot and the name without #, projects a square and a name, priority a coloured pill, checklists show progress', () => {
  const html = listHtml(
    [todo({ tags: ['auth', 'web'], priority: 'high', description: '- [x] a\n- [ ] b', notes: '- [ ] c' })],
    'active',
    '',
    'any',
    { web: 'green' }
  )
  assert.ok(!html.includes('#auth'), 'no hashtag')
  assert.match(html, /<span class="label" data-color="[a-z]+" title="auth">auth<\/span><span class="label" data-color="green" title="web">web<\/span>/)
  assert.match(listHtml([todo({ project: 'Web' })], 'active', '', 'any', {}), /<span class="project" data-color="[a-z]+" title="Project: Web"><span class="dot"><\/span><span class="project-name">Web<\/span><\/span>/)
  assert.match(html, /<span class="chip" data-color="red">High<\/span>/)
  assert.match(html, /class="progress"[^>]*>.*1\/3<\/span>/)
  assert.ok(colorsIn(html).every((c) => TAG_COLORS.some((p) => p === c)), 'only pastel palette colours')
})

test('a label with a capital or a digit is centred on its capitals; a lowercase one on its small letters', () => {
  assert.match(labelHtml('1.9.4', {}), /^<span class="label has-caps" /)
  assert.match(labelHtml('Q4', {}), /^<span class="label has-caps" /)
  assert.match(labelHtml('release', {}), /^<span class="label" /)
})

test('the board has a drop column per status with draggable cards that open details', () => {
  const html = boardHtml([todo({ id: 'a', status: 'doing', title: 'Card' }), todo({ id: 'b' })], '', 'any', {})
  assert.deepEqual(dropZones(html), ['backlog', 'ready', 'doing', 'review', 'done'])
  assert.match(html, /class="card" draggable="true" data-drag-id="a"[\s\S]*class="card-open" type="button" data-action="open" data-id="a"/)
  assert.match(html, /In progress<span class="n">1<\/span>/)
  assert.match(html, /Drop here/)
})

test('details: status and priority pills, description, notes, labels, palette and delete', () => {
  const t = todo({ id: 'a', status: 'doing', priority: 'low', tags: ['auth'] })
  const page = detailsHtml(t, 'panel')
  assert.ok(actions(page).includes('delete'))
  assert.match(page, /<div class="d-nav"><button class="back" type="button" data-action="close"[^>]*><svg[^>]*>.*<\/svg>To-dos<\/button><span id="d-saved" class="d-saved" aria-live="polite"><\/span><span id="d-ref" class="d-ref"><\/span><span id="d-step" class="d-step"[^>]*><\/span><\/div>/)
  assert.ok(page.indexOf('id="d-description"') < page.indexOf('id="d-notes"'), 'notes sit below')
  assert.match(detailsStatusHtml(t), /aria-checked="true" tabindex="0" data-color="yellow" data-action="set-status" data-value="doing">In progress/)
  assert.match(detailsPriorityHtml(t), /aria-checked="true" tabindex="0" data-color="blue"[^>]*>Low</)
  assert.deepEqual(actions(detailsLabelsHtml(t, {}, null)), ['tag-palette', 'tag-remove'])
  assert.deepEqual(colorsIn(paletteHtml('auth', 'teal')), [...TAG_COLORS])
  assert.match(paletteHtml('auth', 'teal'), /<button class="text-btn palette-clear" type="button" data-action="tag-color" data-tag="auth" data-value="">Clear colour<\/button>/)
  assert.ok(!paletteHtml('web', 'teal', 'project-color').includes('Clear colour'), 'a project always has a colour')
  assert.match(detailsHtml(t, 'board'), /data-action="close" aria-label="Close"/)
})

test('an empty description or notes field invites editing; a filled one renders markdown', () => {
  assert.match(markdownViewHtml('notes', ' '), /data-action="edit-field" data-field="notes">Add notes…/)
  const html = markdownViewHtml('description', '- [ ] step')
  assert.match(html, /data-action="check-item" data-field="description" data-index="0"/)
  // A single click on filled text opens nothing; a double-click or the pencil does.
  assert.match(html, /<div class="md" data-click-edit="edit-field" data-dblclick="edit-field" data-field="description" title="Click to edit">/)
  assert.match(html, /<button class="md-edit" type="button" data-action="edit-field" data-field="description" aria-label="Edit description" title="Edit">/)
  assert.equal(html.match(/data-action="edit-field"/g)?.length, 1, 'only the pencil opens the editor on a click')
})

test('clearing done asks first', () => {
  assert.deepEqual(actions(footHtml({ done: 2, clearing: false })), ['clear'])
  assert.deepEqual(actions(footHtml({ done: 2, clearing: true })), ['clear-cancel', 'clear-confirm'])
  assert.equal(footHtml({ done: 0, clearing: false }), '')
})

test('the No project scope offers Delete all next to Clear done, after a confirm', () => {
  const foot = footHtml({ done: 1, clearing: false, none: 3, confirmingNone: false })
  assert.deepEqual(actions(foot), ['clear', 'delete-none'])
  assert.match(foot, /1 done · 3 in No project/)
  assert.match(foot, /data-action="delete-none">Delete all<\/button>/)
  const confirm = footHtml({ done: 1, clearing: false, none: 3, confirmingNone: true })
  assert.deepEqual(actions(confirm), ['delete-none-cancel', 'delete-none-confirm'])
  assert.match(confirm, /Delete all 3 to-dos\? You can undo it\./)
  assert.match(confirm, /class="text-btn danger" type="button" data-action="delete-none-confirm">Delete/)
})

test('titles and labels are escaped, not injected', () => {
  const html = listHtml([todo({ title: '<img src=x onerror=alert(1)>', tags: ['"x'] })], 'all', '', 'any', {})
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img'))
  assert.ok(!boardHtml([todo({ title: '<b>' })], '', 'any', {}).includes('<b>'))
  assert.ok(!detailsHtml(todo({ title: '"><script>' }), 'panel').includes('<script>'))
  assert.ok(!detailsLabelsHtml(todo({ tags: ['<b>'] }), {}, null).includes('<b>'))
})

test('the tabs, header and footer agree; a priority filter only narrows the list, and says so', () => {
  const list = [
    todo({ id: 'a', priority: 'high', status: 'doing' }),
    todo({ id: 'b', priority: 'high', status: 'done', doneAt: 1 }),
    todo({ id: 'c', priority: 'low' })
  ]
  assert.match(headerHtml(list, 'light', false), /1 of 3 done · 33%/)
  assert.match(
    tabsHtml(list, 'active'),
    /Active<span class="n">2<\/span>.*Backlog<span class="n">0<\/span>.*Done<span class="n">1<\/span>.*All<span class="n">3<\/span>/s
  )
  assert.ok(!tabsHtml(list, 'active').includes('On hold'), 'empty On hold tab stays hidden until needed')
  assert.deepEqual(
    priorityItems(list, 'active').map((o) => [o.value, o.label, o.hint]),
    [
      ['any', 'Any priority', undefined],
      ['high', 'High', '1'],
      ['med', 'Medium', '0'],
      ['low', 'Low', '1'],
      ['none', 'No priority', '0']
    ]
  )
  const off = priorityMenuHtml(list, 'active', 'any', false, -1)
  assert.match(off, /^<div class="menu priority" data-menu="priority"><button class="menu-button"[^>]*aria-expanded="false"[^>]*><span class="menu-button-label">Priority<\/span>/)
  assert.ok(!off.includes('menu-list'), 'closed: no list')
  const on = priorityMenuHtml(list, 'active', 'high', true, 0)
  assert.match(on, /class="menu priority is-on"[^>]*>.*aria-expanded="true"[^>]*><span class="menu-button-label"><span class="chip" data-color="red">High<\/span><\/span>/s)
  assert.deepEqual(picks(on), ['priority:any', 'priority:high', 'priority:med', 'priority:low', 'priority:none'])
  assert.deepEqual(selectedPicks(on), ['high'])
  assert.match(on, /class="menu-item is-active"[^>]*data-value="any"/)
  assert.match(
    on,
    /data-value="high"><span class="menu-tick"><svg[^>]*>.*<\/svg><\/span><span class="menu-mark" aria-hidden="true"><span class="menu-dot" data-color="red"><\/span><\/span><span class="menu-label">High<\/span><span class="menu-hint">1<\/span>/
  )
  assert.match(on, /data-value="med"><span class="menu-tick"><\/span>/, 'a tick only on the current item')
  assert.deepEqual([...on.matchAll(/class="menu-dot" data-color="([a-z]+)"/g)].map((m) => m[1]), ['red', 'orange', 'blue', 'gray'])
  assert.match(on, /data-value="any"><span class="menu-tick"><\/span><span class="menu-mark" aria-hidden="true"><\/span><span class="menu-label">/, 'Any keeps the labels lined up')
  assert.match(priorityMenuHtml(list, 'active', 'none', false, -1), /<span class="chip" data-color="gray">No priority<\/span>/)
  assert.equal(filterNoteHtml(2, 2, 'any'), '')
  assert.match(filterNoteHtml(1, 2, 'none'), /Only <strong>No priority<\/strong> · 1 of 2.*data-action="clear-priority"/)
})

test('the header shows progress: a bar split by status, n of m done and a legend, without priority counts', () => {
  const list = [
    todo({ id: 'a', status: 'done', doneAt: 1 }),
    todo({ id: 'b', status: 'done', doneAt: 1 }),
    todo({ id: 'c', status: 'review', priority: 'high' }),
    todo({ id: 'd', status: 'doing', priority: 'low' }),
    todo({ id: 'e' })
  ]
  const html = headerHtml(list, 'light', false)
  const segments = [...html.matchAll(/class="seg" data-status="([a-z]+)" data-n="(\d+)"/g)].map((m) => `${m[1]}:${m[2]}`)
  assert.deepEqual(segments, ['done:2', 'review:1', 'doing:1', 'ready:1'], 'status order, empty statuses left out')
  assert.match(html, /role="progressbar" aria-label="Done" aria-valuemin="0" aria-valuemax="5" aria-valuenow="2" aria-valuetext="2 of 5 done \(1 in review, 1 in progress, 1 ready\)"/)
  assert.match(html, /<span class="summary-count">2 of 5 done · 40%<\/span>/)
  const legend = [...html.matchAll(/class="legend-item" data-status="([a-z]+)" title="(\d+) [^"]+"/g)].map((m) => `${m[1]}:${m[2]}`)
  assert.deepEqual(legend, segments)
  assert.match(html, /<span class="legend-name"> in review<\/span>/)
  assert.match(html, /<span class="legend-name"> in progress<\/span>/)
  assert.ok(!/high|low|med/.test(html), 'no priority counts')
  const empty = headerHtml([], 'light', false)
  assert.match(empty, /aria-valuemax="0" aria-valuenow="0" aria-valuetext="0 of 0 done"><\/div>/, 'an empty bar')
  assert.match(empty, /Nothing to do yet/)
  assert.ok(!empty.includes('class="legend"'))
})

test('the header toggles between list and board; only the panel offers the large view, after the toggle', () => {
  assert.match(headerHtml([], 'light', false, '<h1>x</h1>', 'list'), /data-action="layout" data-value="board" aria-label="Board view"/)
  assert.match(headerHtml([], 'light', false, '<h1>x</h1>', 'board'), /data-action="layout" data-value="list" aria-label="List view"/)
  assert.ok(!headerHtml([], 'light', false).includes('data-action="layout"'))
  const panel = headerHtml([], 'light', false, '<h1>x</h1>', 'list', 'off', null, true)
  assert.match(panel, /data-action="layout"[^>]*>.*<\/button>\n  <button class="icon-btn expand-btn" type="button" data-action="expand" aria-label="Open large" title="Open large"><svg/)
  assert.ok(!headerHtml([], 'light', false, '<h1>x</h1>', 'board').includes('data-action="expand"'))
})

test('empty states say why the list is empty', () => {
  assert.match(listHtml([todo({ status: 'done' })], 'active', '', 'any', {}), /All clear/)
  assert.match(listHtml([todo({})], 'active', 'zzz', 'any', {}), /No matches/)
  assert.match(listHtml([todo({})], 'active', '', 'med', {}), /No to-dos with Medium priority.*Clear the filter/s)
  assert.match(listHtml([todo({ priority: 'med' })], 'all', '', 'none', {}), /No to-dos without a priority/)
})

test('an empty, unconnected project offers to connect a folder; one with to-dos or a search does not', () => {
  const offer = listHtml([], 'active', '', 'any', {}, true, new Map(), {}, false, [todo({ status: 'done' })], 'Web')
  assert.match(offer, /No to-dos yet.*Keep this project's to-dos in a repo\? <button class="link-btn" type="button" data-action="connect" data-tag="Web">Connect a folder<\/button>/s)
  assert.match(listHtml([], 'done', '', 'any', {}, true, new Map(), {}, false, [], 'Web'), /data-action="connect"/)
  assert.ok(!listHtml([], 'active', '', 'any', {}).includes('data-tag='), 'no project to offer')
  assert.ok(!listHtml([todo({ status: 'done' })], 'active', '', 'any', {}, true, new Map(), {}, false, [todo({ status: 'done' })], 'Web').includes('data-action="connect"'), 'it has to-dos')
  assert.ok(!listHtml([], 'active', 'zzz', 'any', {}, true, new Map(), {}, false, [], 'Web').includes('data-action="connect"'), 'a search says no matches')
})

test('typed tags and relative times', () => {
  assert.deepEqual(parseTagInput('#Backend, urgent  #backend #'), ['backend', 'urgent'])
  assert.equal(ago(0, 30_000), 'just now')
  assert.equal(ago(0, 5 * 60_000), '5m ago')
  assert.equal(ago(0, 3 * 3_600_000), '3h ago')
  assert.equal(ago(0, 2 * 86_400_000), '2d ago')
})

test('details show created, updated when it differs, and completed, each with the exact time and its age', () => {
  const created = new Date(2026, 11, 3, 0, 12).getTime()
  const now = created + 3 * 86_400_000
  const names = (html: string): string[] => [...html.matchAll(/prop-name">([^<]+)/g)].map((m) => m[1])
  assert.equal(exactTime(created), '3 Dec 2026, 00:12')
  const fresh = detailsDatesHtml(todo({ createdAt: created, updatedAt: created + 30_000 }), now)
  assert.deepEqual(names(fresh), ['Created'])
  assert.match(fresh, /<time datetime="[^"]+">3 Dec 2026, 00:12 · 3d ago<\/time>/)
  const edited = detailsDatesHtml(todo({ createdAt: created, updatedAt: now - 5 * 60_000 }), now)
  assert.deepEqual(names(edited), ['Created', 'Updated'])
  assert.match(edited, / · 5m ago</)
  const old = (days: number): string => detailsDatesHtml(todo({ createdAt: created, updatedAt: created }), created + days * 86_400_000)
  assert.match(old(45), /3 Dec 2026, 00:12 · 1mo ago</)
  assert.match(old(800), /3 Dec 2026, 00:12 · 2y ago</)
  const done = todo({ status: 'done', createdAt: created, updatedAt: now - 60_000, doneAt: now - 60_000 })
  assert.deepEqual(names(detailsDatesHtml(done, now)), ['Created', 'Completed'], 'updated by completing says it once')
  assert.deepEqual(names(detailsDatesHtml({ ...done, updatedAt: now }, now)), ['Created', 'Updated', 'Completed'])
})

test('projects show as a dot and name unless the view is focused on one; the picker lists projects and repos', () => {
  const t = todo({ project: 'Nova', links: ['https://github.com/acme/web/pull/7'] })
  assert.match(listHtml([t], 'active', '', 'any', {}), /class="project" data-color="[a-z]+"[^>]*><span class="dot"><\/span><span class="project-name">Nova<\/span></)
  assert.ok(!listHtml([t], 'active', '', 'any', {}, false).includes('class="project"'))
  assert.match(boardHtml([t], '', 'any', {}), /Nova/)
  const items = scopeItems([t, todo({ project: 'Atlas' })], 'project:Nova')
  assert.deepEqual(
    items.map((i) => [i.value, i.label, i.group, i.hint]),
    [
      ['all', 'All work', undefined, '2 open'],
      ['follow', 'Follow workspace', undefined, 'the open repo'],
      ['project:Atlas', 'Atlas', 'Projects', '1 open'],
      ['project:Nova', 'Nova', 'Projects', '1 open'],
      ['none', 'No project', 'Projects', '0 open'],
      ['repo:acme/web', 'acme/web', 'Repositories', '1 open'],
      ['manage-projects', 'Manage projects…', undefined, undefined]
    ]
  )
  assert.equal(items[0].mark, MARK.allWork)
  assert.equal(items[3].mark, projectMark('Nova'))
  assert.match(items[3].mark ?? '', new RegExp(`class="project" data-color="${tagColor('nova', {})}"`), 'the colour of its row chip')
  assert.match(items[4].mark ?? '', /class="project is-none"/)
  assert.equal(items[5].mark, linkIcon('repo'))
  const closed = scopePickerHtml([t, todo({ project: 'Atlas' })], 'project:Nova')
  assert.match(closed, /class="menu scope"[^>]*><button class="menu-button" type="button" data-action="menu" data-value="scope" aria-haspopup="listbox" aria-expanded="false"/)
  assert.match(closed, /<span class="menu-button-label">Nova<\/span>/)
  assert.ok(!closed.includes('menu-list'))
  const open = scopePickerHtml([t, todo({ project: 'Atlas' })], 'project:Nova', true, 2)
  assert.deepEqual(picks(open), ['scope:all', 'scope:follow', 'scope:project:Atlas', 'scope:project:Nova', 'scope:none', 'scope:repo:acme/web', 'scope:manage-projects'])
  assert.match(open, /<div class="menu-sep" role="presentation"><\/div><button class="menu-item"[^>]*data-value="manage-projects">/, 'last, under a hairline')
  assert.deepEqual(selectedPicks(open), ['project:Nova'])
  assert.match(open, /All work.*<div class="menu-group" role="presentation">Projects<\/div>.*Atlas.*No project.*<div class="menu-group" role="presentation">Repositories<\/div>.*acme\/web/s)
  assert.match(open, /class="menu-item is-active"[^>]*data-value="project:Atlas"/)
  assert.match(open, /data-value="project:Nova"><span class="menu-tick"><svg[^>]*>.*?<\/svg><\/span><span class="menu-mark" aria-hidden="true"><span class="project"[^>]*><span class="dot"><\/span><\/span><\/span><span class="menu-label">Nova<\/span><span class="menu-hint">1 open<\/span>/)
  assert.deepEqual(
    scopeItems([], 'project:Gone').map((i) => [i.value, i.label, i.group, i.hint]),
    [
      ['all', 'All work', undefined, '0 open'],
      ['follow', 'Follow workspace', undefined, 'the open repo'],
      ['project:Gone', 'Gone', 'Projects', '0 open'],
      ['none', 'No project', 'Projects', '0 open'],
      ['manage-projects', 'Manage projects…', undefined, undefined]
    ],
    'a focused project stays listed'
  )
  assert.match(scopePickerHtml([], 'repo:acme/gone'), /menu-button-label">acme\/gone</, 'so does a focused repo')
  // Records: a project without to-dos is listed with its own colour; a linked repo is a repo focus.
  const records = [
    { name: 'Docs', color: 'teal' as const, repo: 'acme/docs', folder: null, createdAt: 0 },
    { name: 'Nova', color: 'pink' as const, repo: null, folder: null, createdAt: 0 }
  ]
  const withRecords = scopeItems([t], 'all', records)
  assert.deepEqual(withRecords.map((i) => [i.value, i.hint]), [
    ['all', '1 open'],
    ['follow', 'the open repo'],
    ['project:Docs', '0 open'],
    ['project:Nova', '1 open'],
    ['none', '0 open'],
    ['repo:acme/docs', '0 open'],
    ['repo:acme/web', '1 open'],
    ['manage-projects', undefined]
  ])
  assert.match(withRecords[3].mark ?? '', /data-color="pink"/)
  assert.match(listHtml([t], 'active', '', 'any', {}, true, new Map(), { nova: 'pink' }), /class="project" data-color="pink" title="Project: Nova"/)
})

test('Follow workspace follows over the picked scope; any other pick turns it off; the title shows a mark only while following', () => {
  assert.deepEqual(pickScope(FOLLOW_WORKSPACE), { follow: true })
  assert.deepEqual(pickScope('project:Web'), { follow: false, scope: 'project:Web' })
  assert.deepEqual(pickScope('all'), { follow: false, scope: 'all' })
  assert.deepEqual(pickScope('none'), { follow: false, scope: 'none' })
  assert.equal(parseUi({ filter: 'done', scope: 'repo:acme/web' }).follow, false, 'stored before following existed')
  assert.equal(parseUi({ scope: 'all', follow: true }).follow, true)
  const list = [todo({ project: 'Web' })]
  const following = scopePickerHtml(list, 'project:Web', false, -1, [], true)
  assert.match(following, /class="menu scope is-following"/)
  assert.match(following, /title="Web — Follows the open workspace"><span class="menu-button-label"><span class="scope-name">Web<\/span><span class="follow-mark"><svg/)
  assert.match(headerHtml(list, 'light', false, following), /class="follow-mark"/)
  assert.match(scopePickerHtml(list, 'all', false, -1, [], true), /<span class="scope-name">All work<\/span><span class="follow-mark">/, 'no repo to follow: all work, still marked')
  assert.deepEqual(selectedPicks(scopePickerHtml(list, 'project:Web', true, -1, [], true)), ['follow'], 'the menu ticks Follow workspace')
  const fixed = scopePickerHtml(list, 'project:Web')
  assert.ok(!headerHtml(list, 'light', false, fixed).includes('follow-mark'))
  assert.match(fixed, /title="Web"><span class="menu-button-label">Web<\/span>/)
  assert.match(scopePickerHtml([todo({ project: 'A & B' })], 'project:A & B'), /title="A &amp; B">/)
  assert.deepEqual(selectedPicks(scopePickerHtml(list, 'project:Web', true)), ['project:Web'])
})

test('the picker drops repos only done to-dos link to, keeps linked or focused ones, and shortens local paths', () => {
  const done = todo({ status: 'done', links: ['https://github.com/acme/old/pull/1'] })
  const open = todo({ project: 'Tools', links: ['https://github.com/acme/web/pull/2'] })
  const records = [{ name: 'Tools', color: 'teal' as const, repo: '/Users/sam/Workspaces/agent-monitor', folder: null, createdAt: 0 }]
  const repos = (scope: 'all' | `repo:${string}`) =>
    scopeItems([done, open], scope, records).filter((i) => i.group === 'Repositories').map((i) => [i.value, i.label, i.hint, i.title])
  assert.deepEqual(repos('all'), [
    ['repo:/Users/sam/Workspaces/agent-monitor', 'agent-monitor', '1 open', '/Users/sam/Workspaces/agent-monitor'],
    ['repo:acme/web', 'acme/web', '1 open', undefined]
  ])
  assert.deepEqual(repos('repo:acme/old').map((r) => r[0]), ['repo:/Users/sam/Workspaces/agent-monitor', 'repo:acme/old', 'repo:acme/web'], 'kept while in focus')
  const linkedOnly = scopeItems([], 'all', records).filter((i) => i.group === 'Repositories')
  assert.deepEqual(linkedOnly.map((i) => i.hint), ['0 open'], 'a project still links it')
  const html = menuHtml('scope', 'x', scopeItems([done, open], 'all', records), 'all', true, -1)
  assert.match(html, /title="\/Users\/sam\/Workspaces\/agent-monitor"><span class="menu-tick">/)
  assert.match(projectRowsHtml({ projects: [{ ...records[0], open: 1, total: 1, sync: null }], menu: null, renaming: null, palette: null, confirming: null }), /<span class="proj-repo" title="\/Users\/sam\/Workspaces\/agent-monitor">agent-monitor<\/span>/)
})

test('menus escape their labels and values', () => {
  const html = menuHtml('x', 'X', [{ value: '"><b>', label: '<i>', group: '<g>' }], '', true, -1)
  assert.ok(!html.includes('<b>') && !html.includes('<i>') && !html.includes('<g>'))
})

const session = (over: Partial<Session>): Session => ({
  workspaceId: 'ws1',
  workspace: 'web',
  branch: 'feat/login',
  agent: 'claude',
  terminalId: 'term_1',
  sessionId: null,
  state: 'working',
  at: 0,
  startedAt: 0,
  ...over
})

const panel = (over: Partial<AgentPanel>): AgentPanel => ({
  workspaces: [
    { id: 'ws1', name: 'web', branch: 'feat/login' },
    { id: 'ws2', name: 'api', branch: 'main' }
  ],
  workspaceId: 'ws1',
  agent: 'omp',
  starting: false,
  recent: null,
  menu: null,
  running: null,
  sending: false,
  note: null,
  copied: null,
  ...over
})

test('the newest session shows as a button chip that opens it, beside the row title and on cards', () => {
  const t = todo({ id: 'a', sessions: [session({}), session({ terminalId: 'term_0', state: 'done' })] })
  const row = listHtml([t], 'active', '', 'any', {})
  assert.deepEqual(actions(row), ['toggle', 'open', 'session-open', 'menu', 'menu'])
  assert.match(row, /<span class="title-text">x<\/span><\/button><span class="title-chips"><button class="session-chip" type="button" data-action="session-open" data-id="a" data-key="term_1"/)
  assert.match(row, /aria-label="Open Claude session in web · feat\/login, Working"/, 'the row chip is named for what it does')
  assert.match(row, /<span class="agent-dot is-working"[^>]*><\/span><span class="session-agent">Claude<\/span><span class="session-where">· working<\/span>/)
  assert.match(row, /title="Claude: Working in web · feat\/login\. Click to open\."/)
  const card = boardHtml([t], '', 'any', {})
  assert.match(card, /<div class="card-foot" id="card-foot-a"><button class="session-chip" type="button" data-action="session-open" data-id="a" data-key="term_1"/)
  assert.match(listHtml([todo({ sessions: [session({ state: null, terminalId: null, sessionId: 's9', agent: null })] })], 'active', '', 'any', {}), /data-key="s9"[^>]*><span class="agent-dot is-idle"[^>]*><\/span><span class="session-agent">Agent</)
  assert.ok(!boardHtml([todo({})], '', 'any', {}).includes('card-foot'), 'no sessions, no chip')
})

test('details: New worktree shows only when Orca can create one, is off by default, and when on starts without a workspace', () => {
  const t = todo({ id: 'a' })
  const folder = { path: 'C:\\Code\\web', from: 'repo' as const }
  assert.ok(!detailsAgentHtml(t, panel({ folder }), 0).includes('worktree'), 'hidden without workspace.create')
  const off = detailsAgentHtml(t, panel({ folder, worktree: { projectId: 'p1', project: 'web', reason: null, on: false } }), 0)
  assert.match(off, /role="checkbox" aria-checked="false" data-action="worktree-toggle" data-id="a" title="Start in a new branch and worktree of web, from its default branch">/)
  assert.match(off, /Start in new session<\/button>/)
  assert.match(off, /agent-folder/, 'off: the code folder line stays')
  const on = detailsAgentHtml(t, panel({ folder, workspaceId: null, worktree: { projectId: 'p1', project: 'web', reason: null, on: true } }), 0)
  assert.match(on, /aria-checked="true" data-action="worktree-toggle"/)
  assert.match(on, /in a new worktree of<\/span><span class="agent-worktree-project">web<\/span>/)
  assert.match(on, /data-action="session-start" data-id="a">.*Start in new worktree<\/button>/, 'enabled with no workspace picked')
  assert.ok(!on.includes('workspace-pick') && !on.includes('agent-folder'), 'no workspace menu, no code folder line')
  const none = detailsAgentHtml(t, panel({ worktree: { projectId: null, project: null, reason: 'No Git project for this to-do.', on: true } }), 0)
  assert.match(none, /aria-checked="false" data-action="worktree-toggle" data-id="a" aria-disabled="true" aria-describedby="wt-why" title="No Git project for this to-do\.">/)
  assert.match(none, /<span class="agent-worktree-why" id="wt-why">No Git project for this to-do\.<\/span>/, 'the reason shows as text')
  assert.ok(!off.includes('agent-worktree-why'), 'no reason line when it can be used')
  assert.match(none, /Start in new session<\/button>/, 'a stored choice without a project starts as before')
})

test('details: the Agent section lists sessions with Open and unlink, then Start and Link menus', () => {
  const t = todo({ id: 'a', sessions: [session({ at: 0 }), session({ terminalId: null, sessionId: 's2', state: 'waiting', agent: 'codex', branch: null })] })
  assert.match(detailsHtml(t, 'panel'), /<span class="prop-name">Agent<\/span><div class="prop-value agent-edit"><div id="d-evidence"><\/div><div id="d-sessions"><\/div><div class="d-reply" id="d-reply" hidden>.*<div class="agent-next" id="d-agent"><\/div><\/div>/s)
  const html = detailsAgentHtml(t, panel({}), 5 * 60_000)
  assert.match(html, /<\/ul><button class="text-btn session-checks" type="button" data-action="session-checks" data-id="a" data-key="term_1"[^>]*>Show or hide checks<\/button>/, 'one button, for the newest session')
  assert.deepEqual(actions(html), ['session-open', 'stop-ask', 'session-unlink', 'session-open', 'session-unlink', 'session-checks', 'menu','menu', 'session-start', 'menu'])
  assert.match(html, /agent-dot is-working.*Claude<\/span><span class="session-state">Working<\/span><\/span><span class="session-sub"><span>web<\/span><span> · feat\/login<\/span><span class="session-ago"> · 5m ago</)
  assert.match(html, /agent-dot is-waiting.*Codex<\/span><span class="session-state">Needs you<\/span><\/span><span class="session-sub"><span>web<\/span><span class="session-ago"> · 5m ago</)
  assert.match(html, /data-action="session-unlink" data-id="a" data-key="s2"/)
  assert.match(html, /class="menu agent-pick" data-menu="agent">.*<span class="menu-button-label">omp<\/span>/)
  assert.match(html, /class="menu workspace-pick" data-menu="workspace">.*<span class="menu-button-label"><span class="workspace-name">web<\/span> <span class="workspace-branch">· feat\/login<\/span><\/span>/)
  assert.match(html, /data-action="session-start" data-id="a">.*Start in new session<\/button>/)
  assert.match(html, /data-menu="agent-actions"/)
  assert.ok(!html.includes('menu-list'), 'menus closed')
  assert.ok(!/<select|<datalist/.test(html), 'no native controls')

  const workspaceMenu = detailsAgentHtml(t, panel({ menu: { name: 'workspace', active: 1 } }), 0)
  assert.deepEqual(picks(workspaceMenu), ['workspace:ws1', 'workspace:ws2'])
  assert.deepEqual(selectedPicks(workspaceMenu), ['ws1'])
  assert.match(workspaceMenu, /<span class="menu-label">api<\/span><span class="menu-hint">main<\/span>/)
  assert.deepEqual(picks(detailsAgentHtml(t, panel({ menu: { name: 'agent', active: 0 } }), 0)), ['agent:claude', 'agent:codex', 'agent:cursor', 'agent:antigravity', 'agent:gemini', 'agent:grok', 'agent:hermes', 'agent:openclaw', 'agent:pi'])

  const recent = [
    { sessionId: 's2', agent: 'codex', title: 'Already linked', updatedAt: 0, running: false },
    { sessionId: 's3', agent: 'claude', title: 'Fix the login form', updatedAt: 0, running: false },
    { sessionId: 's4', agent: 'omp', title: ' ', updatedAt: 0, running: true }
  ]
  const linkMenu = detailsAgentHtml(t, panel({ recent, menu: { name: 'link-session', active: -1 } }), 2 * 3_600_000)
  assert.deepEqual(picks(linkMenu), ['link-session:s3', 'link-session:s4'], 'linked ones left out')
  assert.match(linkMenu, /Fix the login form<\/span><span class="menu-hint">Claude · 2h ago<\/span>/)
  assert.match(linkMenu, /Untitled session<\/span><span class="menu-hint">omp · running<\/span>/)
  assert.match(detailsAgentHtml(t, panel({ menu: { name: 'link-session', active: -1 } }), 0), /<div class="menu-empty">Loading…<\/div>/)
  assert.match(detailsAgentHtml(t, panel({ recent: [], menu: { name: 'link-session', active: -1 } }), 0), /<div class="menu-empty">No past sessions here<\/div>/)
})

test('details: the workspace picker names each branch, also one named like its project', () => {
  const t = todo({ id: 'a' })
  const workspaces = [
    { id: 'ws1', name: 'app', branch: 'app' },
    { id: 'ws2', name: 'app', branch: 'fix/login' },
    { id: 'ws3', name: 'notes', branch: null }
  ]
  const html = detailsAgentHtml(t, panel({ workspaces, menu: { name: 'workspace', active: 0 } }), 0)
  assert.match(html, /<span class="menu-label">app<\/span><span class="menu-hint">app<\/span>/)
  assert.match(html, /<span class="menu-label">app<\/span><span class="menu-hint">fix\/login<\/span>/)
  assert.match(html, /<span class="menu-label">notes<\/span><\/button>/)
  assert.match(html, /<span class="menu-button-label"><span class="workspace-name">app<\/span> <span class="workspace-branch">· app<\/span><\/span>/)
  // Either part may be cut short on screen, so the button and each row say both whole on hover.
  assert.match(html, /aria-label="Workspace: app · app" title="app · app"/)
  assert.match(html, /data-value="ws2" title="app · fix\/login"/)
})

test('details: Start waits for a workspace and is disabled while starting; no sessions is a quiet line', () => {
  const t = todo({ id: 'a' })
  assert.match(detailsAgentHtml(t, panel({}), 0), /<p class="agent-empty">No agent on this yet\.<\/p>/)
  // Done by an agent with no session left: its report stands in for the empty line.
  const byAgent = detailsAgentHtml(todo({ id: 'b', status: 'done', doneBy: 'codex', notes: 'Done by codex: fine' }), panel({}), 0)
  assert.ok(!byAgent.includes('agent-empty'))
  assert.match(byAgent, /agent-report/)
  assert.match(detailsAgentHtml(t, panel({ starting: true }), 0), /data-action="session-start" data-id="a" disabled>.*Starting…/)
  const loading = detailsAgentHtml(t, panel({ workspaces: null, workspaceId: null }), 0)
  assert.match(loading, /data-menu="workspace">.*<span class="menu-button-label">Loading…<\/span>/)
  assert.match(loading, /data-action="session-start" data-id="a" disabled>/)
  assert.match(detailsAgentHtml(t, panel({ workspaces: [], workspaceId: null }), 0), /<span class="menu-button-label">No workspace<\/span>/)
})

test('details: Send to running agent lists running agents with their state and place; Copy for agent copies', () => {
  const t = todo({ id: 'a' })
  const running: RunningAgent[] = [
    { terminalId: 'term_1', agent: 'claude', title: 'Claude', state: 'working', workspace: 'web', branch: 'feat/login' },
    { terminalId: 'term_2', agent: 'codex', title: null, state: 'waiting', workspace: 'api', branch: 'api' }
  ]
  const closed = detailsAgentHtml(t, panel({}), 0)
  assert.ok(!closed.includes('agent-handoff'), 'the pickers and Copy are in the Actions menu until used')
  assert.ok(!closed.includes('send-note'), 'nothing said yet')

  const open = detailsAgentHtml(t, panel({ running, menu: { name: 'send-session', active: -1 } }), 0)
  assert.deepEqual(picks(open), ['send-session:term_1', 'send-session:term_2'])
  assert.match(open, /<span class="agent-dot is-working"><\/span><\/span><span class="menu-label">Claude<\/span><span class="menu-hint">web · feat\/login<\/span>/)
  assert.match(open, /<span class="agent-dot is-waiting"><\/span><\/span><span class="menu-label">Codex<\/span><span class="menu-hint">api<\/span>/)
  assert.match(detailsAgentHtml(t, panel({ running: [], menu: { name: 'send-session', active: -1 } }), 0), /<div class="menu-empty">No agents running<\/div>/)
  assert.match(detailsAgentHtml(t, panel({ menu: { name: 'send-session', active: -1 } }), 0), /<div class="menu-empty">Loading…<\/div>/)
  assert.match(detailsAgentHtml(t, panel({ sending: true }), 0), /Sending…<\/span>/)

  assert.match(detailsAgentHtml(t, panel({ note: { text: 'Sent to Claude', error: false, leaving: false } }), 0), /<p class="send-note">Sent to Claude<\/p>$/)
  assert.match(detailsAgentHtml(t, panel({ note: { text: '<b>no</b>', error: true, leaving: true } }), 0), /<p class="send-note is-error is-leaving">&lt;b&gt;no/)
  assert.match(detailsAgentHtml(t, panel({ copied: 'ok' }), 0), /class="text-btn copy-handoff copy-btn is-copied"[^>]*>.*<span class="copy-done" aria-hidden="true"><svg[^>]*>.*<\/svg>Copied<\/span>/)
  assert.match(detailsAgentHtml(t, panel({ copied: 'failed' }), 0), /copy-btn is-failed"[^>]*>.*Copy failed<\/span>/)
  assert.deepEqual(runningItems([]), [])
})

test('refs: muted on rows and cards, a copy chip in the details', () => {
  const t = todo({ id: 'a', ref: 'WEB-12', title: 'Fix login' })
  assert.match(listHtml([t], 'active', '', 'any', {}), /<\/div><span class="row-ref">WEB-12<\/span>\n  <span class="menu prio"/)
  assert.match(boardHtml([t], '', 'any', {}), /<span class="card-title" id="card-title-[^"]+"><span>Fix login<\/span><\/span><\/button><span class="menu row-actions"[\s\S]*<div class="card-foot"[^>]*><span class="card-ref">WEB-12<\/span>/)
  assert.ok(!listHtml([todo({})], 'active', '', 'any', {}).includes('row-ref'), 'no ref yet, nothing shown')
  assert.match(detailsHtml(t, 'panel'), /<div class="d-nav"><button class="back"[^]*<\/button><span id="d-saved" class="d-saved" aria-live="polite"><\/span><span id="d-ref" class="d-ref"><\/span><span id="d-step" class="d-step"[^>]*><\/span><\/div>/)
  assert.match(refChipHtml('WEB-12', null), /^<button class="ref-chip copy-btn" type="button" data-action="copy-ref" title="Copy WEB-12" aria-label="Copy WEB-12"><span class="copy-idle">WEB-12<\/span><span class="copy-done" aria-hidden="true">/)
  assert.match(refChipHtml('WEB-12', 'ok'), /class="ref-chip copy-btn is-copied"/)
  assert.equal(refChipHtml('', null), '')
})

test('the header shows Refresh only when a project is connected, turning while it reads', () => {
  const menu = { name: 'more', active: 0 }
  const items = (refresh: 'off' | 'idle' | 'busy'): string => headerHtml([], 'light', false, '<h1>x</h1>', null, refresh, null, false, menu)
  assert.ok(!items('off').includes('data-value="refresh"'))
  assert.match(items('idle'), /data-value="refresh"[^>]*>.*Reload from files/)
  assert.match(items('busy'), /head-more is-busy[^]*Reloading…/)
  const linked = { name: 'Web', color: 'teal' as const, repo: 'acme/web', folder: null, createdAt: 0 }
  assert.equal(refreshOf([linked], false), 'off', 'a repo alone is not connected')
  assert.equal(refreshOf([linked, { ...linked, name: 'Docs', folder: 'agent/todos' }], false), 'idle')
  assert.equal(refreshOf([{ ...linked, folder: 'agent/todos' }], true), 'busy')
})

test('the focus menu lists workspaces with linked to-dos and names the focused one', () => {
  const list = [
    todo({ sessions: [session({ workspaceId: 'ws2', workspace: 'api' })] }),
    todo({ sessions: [session({})], project: 'Nova' })
  ]
  const items = scopeItems(list, 'all')
  assert.deepEqual(
    items.slice(-3, -1).map((i) => [i.value, i.label, i.group, i.hint]),
    [
      ['workspace:ws2', 'api', 'Workspaces', '1 open'],
      ['workspace:ws1', 'web', 'Workspaces', '1 open']
    ]
  )
  assert.match(items.at(-2)?.mark ?? '', /^<svg/, 'a workspace icon')
  const open = scopePickerHtml(list, 'workspace:ws1', true, -1)
  assert.match(open, /<span class="menu-button-label">web<\/span>/)
  assert.match(open, /<div class="menu-group" role="presentation">Workspaces<\/div>.*data-value="workspace:ws2".*data-value="workspace:ws1"/s)
  assert.deepEqual(selectedPicks(open), ['workspace:ws1'])
  assert.match(scopePickerHtml([], 'workspace:gone'), /menu-button-label">Workspace</, 'a focused workspace stays listed')
})

test('the header keeps a More menu for the rest, lit while a page of its own is open', () => {
  const html = headerHtml([], 'light', false)
  assert.match(html, /<div class="menu head-more" data-menu="more"><button class="menu-button" type="button" data-action="menu" data-value="more" aria-haspopup="menu" aria-expanded="false" aria-label="More" title="More">/)
  assert.ok(!/data-action="(theme|connect)"/.test(html), 'they are menu items now')
  assert.ok(!/data-action="(guide|settings)"/.test(html), 'menu items too')
  const open = headerHtml([], 'light', false, '<h1>x</h1>', null, 'off', null, false, { name: 'more', active: 0 })
  assert.deepEqual([...open.matchAll(/data-action="menu-pick" data-menu="more" data-value="(\w+)"/g)].map((m) => m[1]), ['palette', 'report', 'calendar', 'connect', 'theme', 'shortcuts', 'guide', 'settings'])
  assert.match(open, /class="menu-foot"[^]*Star us on GitHub/)
  assert.match(open, /Connect a folder[^]*Match Orca theme[^]*Guide[^]*Settings/)
  assert.match(open, /<div class="menu-sep" role="presentation"><\/div><button[^>]*data-value="connect"[^]*<div class="menu-sep" role="presentation"><\/div><button[^>]*data-value="shortcuts"/)
  assert.match(headerHtml([], 'auto', false, '<h1>x</h1>', null, 'off', null, false, { name: 'more', active: 0 }), /Use light theme/)
  for (const page of ['connect', 'report'] as const) assert.match(headerHtml([], 'light', false, '<h1>x</h1>', null, 'off', page), /class="menu head-more is-on"/)
  assert.match(headerHtml([], 'light', false, '<h1>x</h1>', null, 'off', 'settings'), /class="menu head-more is-on"/)
})

test('settings: one row each with a hint and its control; a page goes back to the list or to Settings', () => {
  const html = settingsHtml({ notes: false, projects: 3 }, pageNavHtml('panel', null))
  assert.deepEqual(actions(html), ['close', 'set-notes', 'set-notify', 'test-notify', 'open-projects', 'guide', 'set-reports', 'set-tick', 'set-gate', 'set-review', 'set-resume', 'set-cli', 'agents-fold', 'set-theme', 'set-theme', 'set-subs', 'set-subs', 'data-export', 'restore-fold', 'link', 'link'])
  assert.match(html, /Notifications<\/span><span class="setting-hint">[^<]+<\/span><\/span>\n    <button class="switch"[^>]*role="switch" aria-checked="true"[^>]*data-action="set-notify"/, 'on by default')
  assert.match(settingsHtml({ notes: true, notify: false, projects: 0 }, ''), /aria-checked="false" aria-labelledby="s-notify"/)
  assert.match(html, /Agent reports<\/span><span class="setting-hint">[^<]+<\/span><\/span>\n    <button class="switch"[^>]*role="switch" aria-checked="true"[^>]*data-action="set-reports"/, 'on by default')
  assert.match(settingsHtml({ notes: true, reports: false, projects: 0 }, ''), /aria-checked="false" aria-labelledby="s-reports"/)
  assert.match(html, /aria-checked="false" aria-labelledby="s-cli"/, 'off by default')
  const command = 'node "/p/bin/dandori.mjs"'
  assert.ok(!settingsHtml({ notes: true, cli: false, cliCommand: command, projects: 0 }, '').includes('dandori.mjs'), 'no command while off')
  assert.match(settingsHtml({ notes: true, cli: true, cliCommand: command, projects: 0 }, ''), /<code class="setting-command">node &quot;\/p\/bin\/dandori\.mjs&quot; list<\/code>/)
  assert.match(html, /id="s-theme">Theme<\/span><span class="setting-hint">Follow Orca, or always light\.<\/span>/)
  assert.match(html, /aria-checked="true" tabindex="0" data-action="set-theme" data-value="auto">Match Orca<.*aria-checked="false" tabindex="-1" data-action="set-theme" data-value="light">Light</s)
  const light = settingsHtml({ notes: false, projects: 0, appearance: 'light' }, '')
  assert.match(light, /aria-checked="false" tabindex="-1" data-action="set-theme" data-value="auto">.*aria-checked="true" tabindex="0" data-action="set-theme" data-value="light">/s)
  assert.match(html, /Scratchpad pane<\/span><span class="setting-hint">[^<]+<\/span><\/span>\n    <button class="switch"[^>]*role="switch" aria-checked="false"/)
  assert.ok(!html.includes('Storage'), 'no Storage setting')
  assert.match(html, /Names, colours, repos and folders\./)
  assert.match(html, /<span class="setting-value">3<svg/)
  assert.match(pageNavHtml('panel', 'Settings'), /data-action="page-back"[^>]*><svg[^>]*>.*<\/svg>Settings<\/button><\/div>$/)
  assert.match(pageNavHtml('panel', 'Projects'), /title="Back to Projects \(Esc\)"><svg[^>]*>.*<\/svg>Projects<\/button>/)
  assert.deepEqual(actions(pageNavHtml('board', 'Settings')), ['page-back', 'close'])
  assert.deepEqual(actions(pageNavHtml('board', null)), ['close'])
})

test('manage projects: a row each with its mark, repo or a dash, open count and ⋯ menu; inline rename, palette and delete', () => {
  const web = { name: 'Web', color: 'teal' as const, repo: 'acme/web', folder: null, createdAt: 0, open: 2, total: 3, sync: null }
  const docs = { name: 'Docs', color: 'pink' as const, repo: null, folder: null, createdAt: 0, open: 0, total: 0, sync: null }
  const view = { projects: [docs, web], menu: null, renaming: null, palette: null, confirming: null }
  const rows = projectRowsHtml(view)
  assert.match(rows, /<div class="proj-row"><span class="project" data-color="pink">.*<span class="proj-name">Docs<\/span><span class="proj-repo is-none">—<\/span><span class="proj-n"[^>]*>0 open<\/span><div class="menu proj-more" data-menu="proj:Docs">/)
  assert.match(rows, /<span class="proj-repo"[^>]*>acme\/web<\/span><span class="proj-n">2 open</)
  assert.ok(!rows.includes('menu-list'))
  assert.match(projectRowsHtml({ ...view, projects: [] }), /No projects yet/)

  const menu = projectRowsHtml({ ...view, menu: { name: 'proj:Web', active: 0, items: projectActions(web), current: '' } })
  assert.deepEqual(picks(menu), ['proj:Web:rename', 'proj:Web:prefix', 'proj:Web:color', 'proj:Web:repo', 'proj:Web:folder', 'proj:Web:delete'])
  assert.match(menu, /<span class="menu-label">Folder<\/span><span class="menu-hint">In Dandori<\/span>/)
  assert.match(projectActions({ ...web, folder: 'agent/todos' }).find((i) => i.value === 'folder')?.hint ?? '', /^agent\/todos$/)
  assert.deepEqual(projectActions({ ...web, folder: 'agent/todos' }).map((i) => i.value), ['rename', 'prefix', 'color', 'repo', 'folder', 'disconnect', 'delete'], 'a connected project can disconnect')
  assert.match(projectsPageHtml(''), /<h1 class="page-title" tabindex="-1">Projects<\/h1><button class="text-btn page-action" type="button" data-action="connect"><svg[^>]*>.*<\/svg>Connect folder<\/button>/)
  assert.match(menu, /<div class="menu-sep" role="presentation"><\/div><button class="menu-item is-danger"/)
  assert.match(menu, /<span class="menu-label">Repository<\/span><span class="menu-hint">acme\/web<\/span>/)

  const items = repoItems(docs, ['acme/api', 'acme/web'], [docs, web])
  assert.deepEqual(items.map((i) => [i.value, i.hint]), [['repo:', undefined], ['repo:acme/api', undefined], ['repo:acme/web', 'Web']])
  assert.deepEqual(repoItems(web, null, [web]).map((i) => i.value), ['repo:', 'repo:acme/web'], 'its own repo while loading')

  assert.match(projectRowsHtml({ ...view, renaming: 'web' }), /<input id="p-rename" class="proj-input" value="Web" data-tag="Web"/)
  assert.match(projectRowsHtml({ ...view, palette: 'web' }), /<div class="proj-row is-picking">.*<\/div><div class="palette"[^>]*><button class="swatch"[^>]*data-action="project-color" data-tag="Web"/s)
  const confirm = projectRowsHtml({ ...view, confirming: 'web' })
  assert.match(confirm, /Delete Web\? Its 3 to-dos \(2 open\) move to No project\./)
  const connected = projectRowsHtml({ ...view, projects: [docs, { ...web, folder: 'agent/todos' }], confirming: 'web' })
  assert.match(connected, /Delete Web\? Its 3 to-dos \(2 open\) move to No project\./,'connected or not, none is deleted')
  assert.deepEqual(actions(confirm).slice(-2), ['project-delete-cancel', 'project-delete'])
  assert.match(projectRowsHtml({ ...view, confirming: 'docs' }), /Delete Docs\?<\/span>/)

  assert.match(newProjectHtml(null), /data-action="project-new">.*New project<\/button>/)
  assert.match(newProjectHtml('green'), /<span class="project" data-color="green">.*<input id="p-new"[^>]*placeholder="Project name"/)
})

test('manage projects: a prefix is a quiet tag in the row, edited from its menu for that project only', () => {
  const web = { name: 'Web', color: 'teal' as const, repo: 'acme/web', folder: null, createdAt: 0, open: 2, total: 3, sync: null }
  const docs = { name: 'Docs', color: 'pink' as const, repo: null, folder: null, createdAt: 0, open: 0, total: 0, sync: null }
  const view = { projects: [docs, web], menu: null, renaming: null, palette: null, confirming: null }
  const prefixes = { web: { prefix: 'WEB', next: 13 }, docs: { prefix: 'DOC', next: 2 } }
  const rows = projectRowsHtml({ ...view, prefixes })
  assert.match(rows, /<span class="proj-name">Web<\/span><span class="proj-prefix-tag" title="Prefix">WEB<\/span><span class="proj-repo"/)
  assert.ok(!rows.includes('proj-prefix-input'))
  assert.ok(!rows.includes('New to-dos only'))

  const open = projectRowsHtml({ ...view, prefixes, prefixing: 'web', prefixErrors: { docs: 'not shown' } })
  assert.match(open, /<input id="p-prefix" class="proj-prefix-input" value="WEB" data-tag="Web"[^>]*\/><span class="proj-prefix-next">Next: WEB-13<\/span>/)
  assert.match(open, /New to-dos only; existing keep theirs/)
  assert.equal([...open.matchAll(/id="p-prefix"/g)].length, 1, 'one editor, in that row')
  assert.ok(!open.includes('proj-prefix-error'), 'a refusal shows only in the project being edited')

  const failed = projectRowsHtml({ ...view, prefixes, prefixing: 'web', prefixErrors: { web: 'Prefix WEB is used by web' } })
  assert.match(failed, /<div class="proj-prefix-error" id="p-prefix-error" role="alert">Prefix WEB is used by web<\/div>/)
  assert.match(failed, /aria-describedby="p-prefix-error p-prefix-hint" aria-invalid="true"/)
  assert.match(failed, /class="proj-prefix-input" value="WEB"/)
  assert.ok(!projectRowsHtml(view).includes('proj-prefix'), 'nothing without prefixes')
})

const suggestion = (path: string, files: number, todos: number, convert = 0) => ({ path, files, todos, own: 0, convert })

type Problem = { file: string; error: string; level?: 'error' | 'warning'; line?: number; ref?: string; tasks?: number }

const sync = (state: 'ok' | 'no-repo' | 'no-folder', problems: Problem[] = []) => ({ state, files: 9, problems: problems.map((p) => ({ level: 'error' as const, ...p })), at: 0 })

test('folder hints: what a suggested folder holds', () => {
  assert.equal(folderHint(suggestion('a', 12, 12)), '12 to-dos')
  assert.equal(folderHint(suggestion('a', 1, 1)), '1 to-do')
  assert.equal(folderHint(suggestion('a', 8, 5, 3)), '8 files · 3 need converting')
  assert.equal(folderHint(suggestion('a', 2, 1, 1)), '2 files · 1 needs converting')
  assert.equal(folderHint(suggestion('a', 0, 0)), 'Empty — new folder')
  assert.equal(folderHint({ ...suggestion('a', 19, 12), sampled: 12 }), '19 files', 'unread files are not claimed as conversions')
  assert.equal(folderHint({ ...suggestion('a', 19, 10, 2), sampled: 12 }), '19 files · some need converting')
})

test('connect: the page opens on the given project, else the focused one; repo and folder prefill from it', () => {
  const web = { name: 'Web', color: 'teal' as const, repo: null, folder: null, createdAt: 0 }
  const api = { ...web, name: 'Api', repo: '/r/api', folder: 'agent/todos' }
  assert.equal(connectProjectFor([web, api], 'web', 'project:Api')?.name, 'Web', 'the one it was opened for')
  assert.equal(connectProjectFor([web, api], null, 'project:api')?.name, 'Api', 'else the focused one')
  assert.equal(connectProjectFor([web, api], null, 'all'), null)
  assert.equal(connectProjectFor([web], 'gone', 'all'), null)

  assert.equal(connectRepoFor(api), '/r/api', 'its linked repo')
  assert.equal(connectRepoFor(web), null, 'none yet: Choose a repo')
  assert.equal(connectRepoFor(null), null)
  assert.equal(connectProjectPick([web, api], '/r/API', web)?.name, 'Api', 'the project linked to the repo')
  assert.equal(connectProjectPick([web, api], '/r/new', web)?.name, 'Web', 'else the opened one without a repo')
  assert.equal(connectProjectPick([web, api], '/r/new', api), null, 'else a new project')

  const found = [suggestion('notes', 3, 0, 3), suggestion('todos', 12, 12)]
  assert.equal(connectFolderFor(api, '/r/api', null), 'agent/todos', 'its own folder, even while scanning')
  assert.equal(connectFolderFor(api, '/r/other', found), 'todos', 'another repo: the first with to-dos')
  assert.equal(connectFolderFor(web, '/r/web', null), null, 'scanning')
  assert.equal(connectFolderFor(web, '/r/web', [suggestion('notes', 3, 0, 3)]), '.dandori/todos', 'none with to-dos: the default')
})

test('connect: menu items for projects, repos, folders and agents', () => {
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: null, createdAt: 0 }
  const docs = { ...web, name: 'Docs', repo: '/r/web', folder: 'docs/todos' }
  assert.deepEqual(connectProjectItems([web, docs]).map((i) => [i.value, i.label]), [['Web', 'Web'], ['Docs', 'Docs'], ['+new', 'New project…']])
  assert.deepEqual(connectRepoItems(['/r/web', '/r/api', '/r/web'], docs, [web, docs]).map((i) => [i.value, i.label, i.hint]), [['/r/web', 'web', 'Web'], ['/r/api', 'api', undefined]])

  const items = connectFolderItems([suggestion('agent/todos', 12, 12), suggestion('notes', 8, 5, 3), suggestion('docs/todos', 2, 2)], 'tasks', web, '/r/web', [web, docs])
  assert.deepEqual(items.map((i) => [i.value, i.hint]), [
    ['tasks', 'Empty — new folder'],
    ['agent/todos', '12 to-dos'],
    ['notes', '8 files · 3 need converting'],
    ['docs/todos', 'Docs'],
    ['+other', undefined]
  ])
  assert.equal(items.at(-1)?.label, 'Other folder…')
  assert.deepEqual(connectFolderItems(null, null, web, '/r/web', [web]), [], 'nothing while scanning')
  assert.equal(connectFolderItems([suggestion('docs/todos', 2, 2)], null, docs, '/r/web', [docs])[0].hint, 'Connected')

  const agents = connectAgentItems([{ terminalId: 't1', agent: 'claude', title: null, state: 'waiting', workspace: 'web', branch: null }])
  assert.deepEqual(agents.map((i) => i.value), ['t1', '+copy'])
  assert.equal(agents[1].label, 'Copy prompt')
})

const connectView = (over: Partial<ConnectView> = {}): ConnectView => {
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: null, createdAt: 0 }
  return {
    projects: [web],
    project: { ...web, open: 0, total: 0, sync: null },
    naming: false,
    repo: '/r/web',
    repos: ['/r/web'],
    folder: 'agent/todos',
    suggestions: [suggestion('agent/todos', 12, 12)],
    scanError: null,
    newProject: null,
    otherField: false,
    menu: null,
    running: null,
    busy: null,
    result: null,
    convert: null,
    note: null,
    ...over
  }
}

test('connect page: a line on how it works, three prefilled rows with hints, Connect and Let an agent set it up', () => {
  const html = connectPageHtml(connectView(), '<nav></nav>')
  assert.match(html, /<h1 class="page-title" tabindex="-1">Connect a folder<\/h1>/)
  assert.match(html, /Each <code>\.md<\/code> file in the folder is one to-do; Dandori keeps them in sync\. <button class="link-btn" type="button" data-action="guide-files">How it works<\/button>/)
  assert.deepEqual([...html.matchAll(/<span class="setting-name">([^<]+)<\/span>/g)].map((m) => m[1]), ['Repo', 'Folder', 'Project'])
  assert.deepEqual([...html.matchAll(/data-menu="(connect-[a-z]+)"><button class="menu-button"[^>]*><span class="menu-button-label">([^<]*)</g)].map((m) => `${m[1]}=${m[2]}`), [
    'connect-repo=web',
    'connect-folder=agent/todos',
    'connect-project=Web',
    'connect-agent='
  ])
  assert.match(html, /<span class="setting-name">Repo<\/span><span class="setting-hint">Open in Orca\.<\/span>/)
  assert.match(html, /<span class="setting-name">Folder<\/span><span class="setting-hint">Each \.md file here is one to-do\.<\/span>/)
  assert.match(html, /<span class="setting-name">Project<\/span><span class="setting-hint">Where its to-dos show in Dandori\.<\/span>/)
  assert.match(html, /<button class="start-btn connect-go" type="button" data-action="connect-go">Connect<\/button>/)
  assert.match(html, /Let an agent set it up<\/span>/)
  assert.ok(!html.includes('<select'), 'custom menus only')

  const scanning = connectPageHtml(connectView({ folder: null, suggestions: null }), '')
  assert.match(scanning, /menu-button-label">Scanning…</)
  assert.match(scanning, /data-action="connect-go" disabled>/, 'nothing to connect yet')
  assert.match(connectPageHtml(connectView({ busy: 'connect' }), ''), /data-action="connect-go" disabled>Connecting…</)
  assert.match(connectPageHtml(connectView({ naming: true }), ''), /<input id="c-new"[^>]*placeholder="Project name"/)
  assert.match(connectPageHtml(connectView({ otherField: true }), ''), /<input id="c-folder"[^>]*value="agent\/todos"/)
})

test('connect page: no repo disables Folder and Connect; a repo with no project offers New project: <repo>', () => {
  const none = connectPageHtml(connectView({ project: null, folder: null, repo: null, suggestions: null }), '')
  assert.match(none, /data-menu="connect-repo"><button[^>]*><span class="menu-button-label">Choose a repo</)
  assert.match(none, /data-menu="connect-folder"><button class="menu-button" type="button" disabled[^>]*><span class="menu-button-label">Choose a repo first</)
  assert.match(none, /data-action="connect-go" disabled>/)
  assert.match(none, /data-menu="connect-agent"><button class="menu-button" type="button" disabled/)
  const fresh = connectPageHtml(connectView({ project: null, newProject: 'api', repo: '/r/api' }), '')
  assert.match(fresh, /data-menu="connect-project"><button[^>]*><span class="menu-button-label">New project: api</)
  assert.match(fresh, /data-action="connect-go">Connect</, 'a new project still connects')
  assert.match(connectPageHtml(connectView({ folder: null }), ''), /data-action="connect-go" disabled>/, 'no folder, no Connect')
})

test('connect page: a failed scan shows its message and Retry, not Scanning…', () => {
  const html = connectPageHtml(connectView({ folder: null, suggestions: null, scanError: 'Repo is not open on this computer.' }), '')
  assert.match(html, /<span class="setting-name">Folder<\/span><span class="setting-hint is-error" role="alert">Repo is not open on this computer\.<\/span>/)
  assert.match(html, /<button class="text-btn connect-retry" type="button" data-action="connect-retry">Retry<\/button>/)
  assert.ok(!html.includes('Scanning…'))
  assert.match(html, /data-action="connect-go" disabled>/)
})

test('header: five controls including Open large and Shortcuts/Help', () => {
  const html = headerHtml([], 'light', false, '<h1>x</h1>', 'list', 'idle', null, true)
  assert.equal([...html.matchAll(/<button class="(icon-btn|menu-button)/g)].length, 5)
  assert.match(html, /class="icon-btn expand-btn" type="button" data-action="expand"/)
  assert.match(html, /class="icon-btn help-btn" type="button" data-action="shortcuts"/)
})

test('connect page: no project and no repo name means Choose a project and no Connect', () => {
  const none = connectPageHtml(connectView({ project: null }), '')
  assert.match(none, /data-menu="connect-project"><button[^>]*><span class="menu-button-label">Choose a project</)
  assert.match(none, /data-action="connect-go" disabled>/)
})

test('connect page: after Connect, what it read, the files to convert and Done', () => {
  const read = { added: 10, updated: 2, removed: 0, errors: [{ file: 'agent/todos/plan.md', error: 'no title' }, { file: 'agent/todos/x.md', error: 'no title' }, { file: 'agent/todos/y.md', error: 'no title' }] }
  assert.equal(connectResultLine(read, 0), 'Read 12 to-dos · 3 files need converting')
  assert.equal(connectResultLine({ added: 0, updated: 0, removed: 0, errors: [] }, 5), 'Connected · wrote 5 to-dos')
  assert.equal(connectResultLine({ added: 1, updated: 0, removed: 0, errors: [{ file: 'a.md', error: 'x' }] }, 0), 'Read 1 to-do · 1 file needs converting')
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 12, total: 12, sync: sync('ok', read.errors) }
  const html = connectPageHtml(connectView({ project: web, result: { read, written: 0 }, convert: { open: true, running: [], active: null, sending: false, copied: null, note: null } }), '')
  assert.match(html, /<p class="connect-result" role="status">Read 12 to-dos · 3 files need converting<\/p>/)
  assert.ok(!html.includes('project-problems'), 'no toggle repeating the result line')
  assert.match(html, /<p class="connect-result"[^>]*>[^<]*<\/p><div class="connect-status"><div class="proj-status is-open"><ul class="convert-files"><li class="convert-file"><span class="convert-name" title="agent\/todos\/plan\.md">/, 'the files, listed under the result line')
  assert.match(html, /<button class="start-btn" type="button" data-action="connect-done">Done<\/button>/)
  const fewer = connectPageHtml(connectView({ project: { ...web, sync: sync('ok', []) }, result: { read, written: 0 }, convert: { open: true, running: [], active: null, sending: false, copied: null, note: null } }), '')
  assert.equal([...fewer.matchAll(/class="convert-file"/g)].length, 3, 'counts come from the connect result, not the stored status')
  assert.ok(!html.includes('connect-go'), 'the rows give way to the result')
})

test('details: a File row with Open for a connected to-do only', () => {
  const t = todo({ id: 'a', project: 'Web', ref: 'WEB-1' })
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0 }
  const html = detailsFileHtml(t, web, '/Users/sam/acme/web/agent/todos/fix-login.md')
  assert.match(html, /<span class="file-path" title="agent\/todos\/fix-login\.md"><bdi>agent\/todos\/fix-login\.md<\/bdi><\/span>/)
  assert.match(html, /data-action="file-open" data-id="a">Open<\/button>/)
  assert.equal(detailsFileHtml(t, { ...web, folder: null }, '/x/fix-login.md'), '', 'kept only in Dandori')
  assert.equal(detailsFileHtml(t, undefined, null), '', 'no project')
  assert.equal(detailsFileHtml(t, web, null), '', 'no file yet')
  assert.match(detailsHtml(t, 'panel'), /<div class="prop" id="d-file-row" hidden><span class="prop-name">File<\/span>/)
})

test('manage projects: a connected row shows its folder and a status line', () => {
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 2, total: 5, sync: sync('ok') }
  const view = { projects: [web], menu: null, renaming: null, palette: null, confirming: null }
  const rows = projectRowsHtml(view)
  assert.match(rows, /<span class="proj-repo" title="web\/agent\/todos">agent\/todos<\/span>/)
  assert.ok(!rows.includes('proj-status'), 'nothing to say, no line')
  assert.match(projectRowsHtml({ ...view, projects: [{ ...web, sync: sync('no-folder') }] }), /<div class="proj-status">Folder not found · <button[^>]*data-action="project-reconnect" data-tag="Web">Reconnect<\/button><\/div>/)
  assert.match(projectRowsHtml({ ...view, projects: [{ ...web, sync: sync('no-repo') }] }), /<div class="proj-status">web is not open in Orca<\/div>/)
  assert.equal(projectStatusHtml({ ...web, folder: null, sync: sync('no-folder') }, null), '', 'only connected projects')
})

test('a config problem is a folder error, not a file to convert', () => {
  const web = {
    name: 'Web',
    color: 'teal' as const,
    repo: '/r/web',
    folder: 'agent/todos',
    createdAt: 0,
    open: 0,
    total: 0,
    sync: sync('ok', [{ file: '.dandori/config.json', error: '.dandori/config.json: prefix: 2 to 6 uppercase letters or digits' }])
  }
  const html = projectStatusHtml(web, null)
  assert.match(html, />1 file not read</)
  assert.ok(!html.includes('converting'))
  assert.ok(!html.includes('convert-list'))
})

test('convert with agent: files to convert open into the list with Send to agent and Copy brief; gone with no problems', () => {
  const problems = [
    { file: 'agent/todos/plan.md', error: 'no title' },
    { file: 'agent/todos/list.md', error: 'status: maybe is not a status' }
  ]
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 0, total: 0, sync: sync('ok', problems) }
  const convert = { open: true, running: [], active: null, sending: false, copied: null, note: null }
  const closed = projectStatusHtml(web, null)
  assert.match(closed, /<button class="link-btn proj-problems" type="button" data-action="project-problems" data-tag="Web" aria-expanded="false">2 files need converting<\/button>/)
  assert.ok(!closed.includes('convert-files'))
  assert.match(projectStatusHtml({ ...web, sync: sync('ok', problems.slice(0, 1)) }, null), />1 file needs converting</)

  const open = projectStatusHtml(web, convert)
  assert.match(open, /aria-expanded="true"/)
  const files = [...open.matchAll(/<span class="convert-name"[^>]*>([^<]+)<\/span><span class="convert-error"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]])
  assert.deepEqual(files, problems.map((p) => [p.file, p.error]))
  assert.match(open, new RegExp(`data-menu="${CONVERT_MENU}"[^]*Send to agent`))
  assert.match(open, /data-action="copy-convert"[^]*Copy brief/)
  assert.ok(!open.includes('menu-list'), 'Send menu closed')

  const agents: RunningAgent[] = [{ terminalId: 't1', agent: 'claude', title: null, state: 'waiting', workspace: 'web', branch: null }]
  const menu = projectStatusHtml(web, { ...convert, running: agents, active: 0 })
  assert.match(menu, new RegExp(`data-menu="${CONVERT_MENU}" data-value="t1"`))
  assert.match(projectStatusHtml(web, { ...convert, running: null, active: -1 }), /<div class="menu-empty">Loading…<\/div>/)
  assert.match(projectStatusHtml(web, { ...convert, sending: true }), /Sending…/)
  assert.match(projectStatusHtml(web, { ...convert, copied: 'ok' }), /copy-handoff copy-btn is-copied/)

  assert.equal(projectStatusHtml({ ...web, sync: sync('ok') }, convert), '', 'no problems, no line')
  const rows = projectRowsHtml({ projects: [web], menu: null, renaming: null, palette: null, confirming: null, problems: 'web', convert })
  assert.match(rows, /<\/div><div class="proj-status is-open">/)
})

test('sub-issue chip, parent label, details section and parent property', () => {
  assert.equal(subChipHtml({ done: 0, total: 0 }), '')
  assert.match(subChipHtml({ done: 2, total: 4 }), /^<span class="sub-chip" title="2 of 4 sub-issues done"><svg[^]*<\/svg>2\/4<\/span>$/)
  assert.ok(!subChipHtml({ done: 2, total: 4 }).includes('M2.6 6.3'), 'its mark is not the checklist tick')
  assert.match(subChipHtml({ done: 3, total: 3 }), /class="sub-chip is-complete"/)

  const parent = todo({ id: 'p', ref: 'WEB-12', title: 'Ship <dark> mode' })
  const a = todo({ id: 'a', ref: 'WEB-15', title: 'Tokens', parentId: 'p', status: 'done' })
  const b = todo({ id: 'b', ref: 'WEB-16', title: 'Toggle', parentId: 'p' })
  assert.equal(parentLabelHtml(null), '')
  assert.equal(parentLabelHtml(parent), `<span class="parent-label" title="Sub-issue of Ship &lt;dark&gt; mode">${MARK.subIssue}WEB-12</span>`)

  const all = [parent, a, b]
  const list = listHtml(all, 'all', '', 'any', {})
  assert.match(list, /data-drag-id="p">[^]*?<\/div><button class="row-kin" type="button" data-action="open" data-id="p" aria-label="Open [^"]*, 1 of 2 sub-issues done"><span class="sub-chip"[^>]*>[^]*?1\/2<\/span><\/button>/, 'parent row shows its chip')
  assert.match(list, /data-drag-id="b">.*<span class="parent-label"[^>]*><svg[^>]*>.*<\/svg>WEB-12<\/span>/s, 'child row names its parent')
  assert.ok(!(list.split('data-drag-id="a"')[1] ?? '').split('data-drag-id')[0].includes('sub-chip'), 'a child has no chip')
  assert.match(boardHtml(all, '', 'any', {}), /data-drag-id="b"[^]*?<div class="card-meta" id="card-meta-b"><span class="parent-label"/)

  assert.equal(subIssuesHtml(parent, []), '')
  const section = subIssuesHtml(parent, [a, b])
  assert.match(section, /Sub-issues<span class="n">1\/2<\/span><\/h2>/)
  assert.match(section, /<div class="sub-row is-done"><button class="status-icon"[^>]*data-action="toggle" data-id="a">/)
  assert.match(section, /data-action="open" data-id="b"[^>]*><span class="title-text">Toggle<\/span><\/button><span class="row-ref">WEB-16<\/span>/)
  assert.match(subIssuesHtml(parent, [a]), /<span class="subs-done">All sub-issues done<\/span>/)
  assert.ok(!/All sub-issues done/.test(subIssuesHtml({ ...parent, status: 'done' }, [a])), 'not once the parent is done too')

  const link = parentLinkHtml(parent)
  assert.match(link, /data-action="open" data-id="p"[^>]*><span class="parent-ref">WEB-12<\/span><span class="parent-title">Ship &lt;dark&gt; mode<\/span>/)
  assert.match(link, /data-action="parent-detach"/)

  const plain = todo({ id: 'c', ref: 'WEB-20', title: 'Docs' })
  const lone = todo({ id: 'd', ref: 'API-3', title: 'Dark API' })
  const shipped = todo({ id: 'e', ref: 'API-4', title: 'Shipped', status: 'done' })
  const items = parentItems([...all, plain, lone, shipped], plain, '')
  assert.deepEqual(items.map((i) => i.value), ['p', 'd'], 'open ones only, no sub-issues, never itself')
  assert.deepEqual(parentItems([...all, plain, lone], plain, 'api').map((i) => i.value), ['d'], 'matches the address')
  assert.deepEqual(parentItems([...all, plain, lone], parent, ''), [], 'a parent cannot become a sub-issue')
  assert.equal(canNest(all, 'b', 'p'), false, 'already its sub-issue')
  assert.equal(canNest([...all, plain], 'c', 'b'), false, 'one level deep')
  assert.equal(canNest([...all, plain], 'c', 'p'), true)

  const md = markdownViewHtml('description', '- [ ] one\n- [x] two', true)
  assert.match(md, /data-action="promote-item" data-field="description" data-index="0"[^]*data-action="promote-item" data-field="description" data-index="1"/)
  assert.ok(!/promote-item/.test(markdownViewHtml('description', '- [ ] one')), 'no promote buttons unless asked')
})

test('nested list: sub-issues sit under their parent', () => {
  const parent = todo({ id: 'p', ref: 'WEB-1', title: 'Parent', status: 'doing' })
  const kid = todo({ id: 'k', ref: 'WEB-2', title: 'Kid', status: 'ready', parentId: 'p' })
  const other = todo({ id: 'o', title: 'Other', status: 'ready' })
  const flat = listHtml([parent, kid, other], 'all', '', 'any', {})
  assert.match(flat, /data-drop-status="ready">[^]*data-drag-id="k"/, 'in its status by default')

  const nested = listHtml([parent, kid, other], 'all', '', 'any', {}, true, new Map(), {}, true)
  assert.match(nested, /data-drop-status="doing"><div class="row"[^>]*data-drag-id="p">[^]*?<div class="row is-child"[^>]*data-drag-id="k">/)
  assert.match(nested, /In progress<span class="n">2<\/span>/, 'the group counts every row it shows, sub-issues included')
  assert.ok(!/data-drag-id="k"/.test(nested.split('data-drop-status="ready"')[1] ?? ''), 'not in its own status group')
  assert.ok(!/class="parent-label"/.test(nested), 'indented under its parent, it drops the parent label')

  const alone = listHtml([parent, kid], 'all', 'Kid', 'any', {}, true, new Map(), {}, true)
  assert.match(alone, /<div class="row"[^>]*data-drag-id="k">[^]*<span class="parent-label"[^>]*><svg[^>]*>.*<\/svg>WEB-1<\/span>/, 'a hidden parent leaves it in its own group')
})

test('rows: the parent label and sub-issue chip stay outside the title, whose chips give way first; nested rows are flat rows indented, without the parent label', () => {
  const parent = todo({ id: 'p', ref: 'WEB-1', title: 'Parent', status: 'doing', project: 'Web', tags: ['ui'], links: ['https://github.com/a/b/pull/1'] })
  const kid = todo({ id: 'k', ref: 'WEB-2', title: 'Kid', status: 'doing', parentId: 'p', project: 'Web', tags: ['ui'] })
  const flat = listHtml([parent, kid], 'all', '', 'any', {})
  const rowOf = (html: string, id: string): string => html.match(new RegExp(`<div class="row[^"]*"[^>]*data-drag-id="${id}">[^]*?\\n</div>`))?.[0] ?? ''
  const parentRow = rowOf(flat, 'p')
  const title = parentRow.match(/<div class="title-box">[^]*?<\/div>/)?.[0] ?? ''
  assert.match(title, /class="project"[^]*class="label"/, 'project and labels wrap away inside the title box')
  assert.ok(!title.includes('sub-chip') && !title.includes('parent-label'), 'kept chips are not in the title')
  assert.match(parentRow, /<\/div><button class="row-kin"[^>]*><span class="sub-chip"[^]*<span class="links">[^]*<span class="row-ref">WEB-1<\/span>/, 'then the links (dropped when narrow), then the ref')
  assert.match(rowOf(flat, 'k'), /<span class="sr-only">Sub-issue of <\/span><span class="parent-label"[^>]*><svg[^>]*>.*<\/svg>WEB-1<\/span>/, 'the parent is on the meta line')
  assert.ok(!rowOf(flat, 'k').includes('row-kin'), 'the right column holds the ref alone')

  const nested = listHtml([parent, kid], 'all', '', 'any', {}, true, new Map(), {}, true)
  const flatKid = rowOf(flat, 'k').replace('class="row"', 'class="row is-child"').replace(/<span class="sr-only">Sub-issue of <\/span><span class="parent-label"[^>]*>[\s\S]*?<\/span>/, '')
  assert.equal(rowOf(nested, 'k'), flatKid)
})

test('a row title: the title button holding the text, then one box of chips (session, project, labels, checklist) beside it that keeps them to its first line; no chips, no box', () => {
  const busy = todo({ id: 'a', title: 'Fix login', project: 'Web', tags: ['ui', 'auth'], description: '- [ ] one', sessions: [session({})] })
  const box = listHtml([busy], 'active', '', 'any', {}).match(/<div class="title-box">[^]*?<\/div>/)?.[0] ?? ''
  assert.match(
    box,
    /^<div class="title-box"><button class="title" type="button" data-action="open" data-id="a" title="Open details" aria-describedby="meta-a"><span class="title-text">Fix login<\/span><\/button><span class="title-chips"><button class="session-chip"[^]*<\/button><span class="title-meta" id="meta-a"><span class="project"[^]*<span class="labels"><span class="label"[^]*<span class="progress"[^]*<\/span><\/span><\/span><\/div>$/
  )
  const sessOnly = listHtml([todo({ id: 'c', title: 'Only session', sessions: [session({})] })], 'active', '', 'any', {})
  assert.ok(!/title-meta|aria-describedby/.test(sessOnly), 'no project, labels or checklist: nothing to describe')
  assert.ok(/aria-describedby="meta-d"[^]*<span class="title-chips"><span class="title-meta" id="meta-d">/.test(listHtml([todo({ id: 'd', title: 'Tagged', tags: ['x'] })], 'active', '', 'any', {})), 'the group holds no session chip, so a screen reader hears the title, then the labels')
  assert.match(listHtml([todo({ id: 'b', title: 'Plain' })], 'active', '', 'any', {}), /<span class="title-text">Plain<\/span><\/button><\/div>/)
})

test('settings: sub-issues placement', () => {
  const html = settingsHtml({ notes: true, projects: 0, subs: 'parent' }, '')
  assert.match(html, /data-value="parent"><button class="segment"[^>]*aria-checked="false" tabindex="-1" data-action="set-subs" data-value="status">In their status<\/button><button class="segment"[^>]*aria-checked="true" tabindex="0" data-action="set-subs" data-value="parent">Under their parent/)
})

test('todo.txt import: one line per file with its count and Import; busy while running; none without imports', () => {
  const base = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 0, total: 0 }
  const imports = [
    { file: 'todo.txt', tasks: 3 },
    { file: 'agent/todos/done.txt', tasks: 1 }
  ]
  const web = { ...base, sync: { ...sync('ok'), imports } }
  const html = projectStatusHtml(web, null)
  const lines = [...html.matchAll(/<span class="import-file"[^>]*>([^<]+)<\/span><span class="import-n">· ([^<]+)<\/span><button[^>]*data-action="project-import" data-tag="Web" data-value="([^"]+)">Import</g)].map((m) => [m[1], m[2], m[3]])
  assert.deepEqual(lines, [
    ['todo.txt', '3 tasks', 'todo.txt'],
    ['agent/todos/done.txt', '1 task', 'agent/todos/done.txt']
  ])
  const busy = projectStatusHtml(web, null, { busy: 'todo.txt', note: null })
  assert.match(busy, /data-value="todo.txt" disabled>Importing…</)
  assert.match(busy, /data-value="agent\/todos\/done.txt" disabled>Import</)
  assert.match(projectStatusHtml({ ...base, sync: sync('ok') }, null, { busy: null, note: { text: 'Imported 3 to-dos', error: false, leaving: false } }), /send-note">Imported 3 to-dos</)
  assert.ok(!projectStatusHtml({ ...base, sync: sync('ok') }, null).includes('project-import'), 'hidden without imports')
  assert.match(projectStatusHtml({ ...web, sync: { ...web.sync, problems: [{ file: 'todo.md', error: 'holds 4 tasks; Dandori reads one to-do per file', level: 'error' as const }] } }, null), /project-import[^]*proj-problems/)
})

test('offers bar: one quiet line naming the repo or the count and the folder, with Connect and dismiss', () => {
  const web = { repo: '/Users/sam/acme/web', folder: 'agent/todos', project: 'Web', source: 'config' as const }
  const api = { repo: '/Users/sam/acme/api', folder: 'agent/todos', project: 'api', source: 'default' as const }
  assert.equal(offersBarHtml([]), '', 'nothing to offer, no bar')
  const one = offersBarHtml([web])
  assert.match(one, /<span class="offers-text"[^>]*>web keeps to-dos in agent\/todos<\/span>/)
  assert.deepEqual(actions(one), ['offers-connect', 'offers-dismiss'])
  assert.match(one, /data-action="offers-connect">Connect<\/button>/)
  assert.match(one, /data-action="offers-dismiss"[^>]*>Dismiss<\/button>/)
  assert.match(one, /<\/span><span class="offers-actions"><button/, "the actions are on their own line, with no dots between")
  assert.ok(!one.includes("offers-sep"))
  const two = offersBarHtml([web, api])
  assert.match(two, />2 repos keep to-dos in agent\/todos</)
  assert.match(two, /title="web\/agent\/todos → Web\napi\/agent\/todos → api"/, 'each repo, its folder and project on hover')
  assert.match(offersBarHtml([web, { ...api, folder: '.dandori/todos' }]), />2 repos keep to-do folders</, 'different folders')
  const busy = offersBarHtml([web, api], true)
  assert.match(busy, /data-action="offers-connect" disabled>Connecting…</)
  assert.match(busy, /data-action="offers-dismiss"[^>]* disabled>/)
})

test('problems bar: lines not read and warnings with Show; hidden without problems', () => {
  const bad = { project: 'Web', file: 'todo-list.md', level: 'error' as const }
  const errors = [
    { ...bad, line: 4, error: 'write `- [ ] ` for a to-do', ref: 'WEB-3' },
    { ...bad, line: 9, error: 'duplicate address WEB-5', ref: 'WEB-5' }
  ]
  const warning = { ...bad, level: 'warning' as const, line: 12, error: 'parent WEB-99 not found', ref: 'WEB-12' }
  const text = (html: string): string => html.match(/<span class="problems-text"[^>]*>([^<]*)<\/span>/)?.[1] ?? ''
  assert.equal(problemsBarHtml([]), '', 'nothing to say, no bar')
  assert.equal(text(problemsBarHtml(errors)), 'todo-list.md: 2 lines not read')
  assert.equal(text(problemsBarHtml([warning])), 'todo-list.md: 1 warning')
  assert.equal(text(problemsBarHtml([...errors, warning])), 'todo-list.md: 2 lines not read · 1 warning')
  assert.equal(text(problemsBarHtml([{ project: 'Web', file: 'plan.md', level: 'error', error: 'title is missing' }, { ...warning, project: 'api' }])), '1 file not read · 1 warning', 'several files: no file name')
  const closed = problemsBarHtml([...errors, warning])
  assert.deepEqual(actions(closed), ['problems-show'])
  assert.match(closed, /aria-expanded="false">Show<\/button>/)
  assert.ok(!closed.includes('problem-list'), 'the lines wait for Show')
})

test('problems bar: Show lists file:line — message, each with Open', () => {
  const html = problemsBarHtml(
    [
      { project: 'Web', file: 'todo-list.md', level: 'error', line: 4, error: 'write `- [ ] ` for a to-do' },
      { project: 'Web', file: 'plan.md', level: 'error', error: 'title is missing' },
      { project: 'Web', file: 'todo-list.md', level: 'warning', line: 12, error: 'priority is !high, !med or !low' }
    ],
    true
  )
  assert.match(html, /aria-expanded="true">Hide<\/button>/)
  assert.match(html, /data-action="refresh">Reload<\/button><span class="offers-sep" aria-hidden="true">·<\/span><button class="link-btn problems-projects" type="button" data-action="open-projects">Fix in Projects<\/button>/)
  const lineOnly = problemsBarHtml(
    [
      { project: 'Web', file: 'todo-list.md', level: 'error', line: 4, error: 'write `- [ ] ` for a to-do' },
      { project: 'Web', file: 'plan.md', level: 'warning', error: 'ignored note' }
    ],
    true
  )
  assert.ok(!lineOnly.includes('data-action="open-projects"'), 'Fix in Projects only renders for whole-file errors')
  const collapsedWhole = problemsBarHtml([{ project: 'Web', file: 'plan.md', level: 'error', error: 'title is missing' }], false)
  assert.deepEqual(actions(collapsedWhole), ['problems-show'])
  const rows = [...html.matchAll(/<li class="problem-row([^"]*)"><span class="problem-where"[^>]*>([^<]+)<\/span><span class="problem-msg" title="([^"]*)">(.*?)<\/span><button[^>]*data-action="problem-open" data-tag="Web" data-value="([^"]+)">Open<\/button><\/li>/g)].map((m) => [m[1], m[2], m[3], m[4], m[5]])
  assert.deepEqual(rows, [
    ['', 'todo-list.md:4', 'write - [ ]  for a to-do', '— write <code class="msg-code">- [ ] </code> for a to-do', 'todo-list.md'],
    ['', 'plan.md', 'title is missing', '— title is missing', 'plan.md'],
    [' is-warning', 'todo-list.md:12', 'priority is !high, !med or !low', '— priority is !high, !med or !low', 'todo-list.md']
  ])
  assert.match(html, /<span class="problems-text" title="todo-list\.md:4 — write - \[ \]  for a to-do\n/, 'tooltips are plain text')
})

test('problem messages: each backtick span is escaped inline code; an unpaired backtick stays', () => {
  const one = (error: string): string => problemsBarHtml([{ project: 'Web', file: 'a.md', level: 'error', line: 1, error }], true).match(/<span class="problem-msg"[^>]*>(.*?)<\/span><button/)?.[1] ?? ''
  assert.equal(one('`!urgent` is not a priority'), '— <code class="msg-code">!urgent</code> is not a priority')
  assert.equal(one('write `- [ ] ` (or `- [x] `) then the title'), '— write <code class="msg-code">- [ ] </code> (or <code class="msg-code">- [x] </code>) then the title')
  assert.equal(one('`<b>` & more'), '— <code class="msg-code">&lt;b&gt;</code> &amp; more')
  assert.equal(one('a ` b'), '— a ` b')
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 0, total: 0, sync: sync('ok', [{ file: 'a.md', line: 2, error: '`@done` is not a status' }]) }
  const block = projectStatusHtml(web, { open: true, running: [], active: null, sending: false, copied: null, note: null })
  assert.match(block, /<span class="convert-error" title="@done is not a status"><code class="msg-code">@done<\/code> is not a status<\/span>/)
})

test('details: a problem line when a problem names the to-do address', () => {
  const t = todo({ id: 'a', ref: 'WEB-12' })
  const problems = [
    { file: 'todo-list.md', level: 'warning' as const, line: 12, ref: 'WEB-12', error: 'parent WEB-99 not found' },
    { file: 'todo-list.md', level: 'error' as const, line: 4, ref: 'WEB-3', error: 'write `- [ ] ` for a to-do' },
    { file: 'todo-list.md', level: 'error' as const, line: 20, error: 'item without a title' }
  ]
  assert.equal(detailsProblemHtml(t, problems), '<p class="d-problem is-warning" title="Line 12 in todo-list.md: parent WEB-99 not found">Line 12 in todo-list.md: parent WEB-99 not found</p>')
  assert.equal(
    detailsProblemHtml(todo({ ref: 'web-3' }), problems),
    '<p class="d-problem" title="Line 4 in todo-list.md: write - [ ]  for a to-do">Line 4 in todo-list.md: write <code class="msg-code">- [ ] </code> for a to-do</p>'
  )
  assert.equal(detailsProblemHtml(todo({ ref: 'WEB-7' }), problems), '', 'no problem names it')
  assert.equal(detailsProblemHtml(todo({ ref: '' }), problems), '', 'no address')
  assert.match(detailsHtml(t, 'panel'), /<\/textarea>\n<div id="d-sync" class="d-sync"><\/div>/)
})

test('details: a conflict notice with Use mine and Keep file', () => {
  const mine = { ...todo({ id: 'a', ref: 'WEB-1', title: 'Fix login', status: 'doing', priority: 'med' }), parent: null }
  const html = conflictNoticeHtml('a', { file: 'todo-list.md', mine })
  assert.match(html, /<div class="d-conflict" role="alert">/)
  assert.match(html, />Changed in the file while you were editing; your edit was not saved\.</)
  assert.match(html, /data-action="conflict-mine" data-id="a">Use mine<\/button>/)
  assert.match(html, /data-action="conflict-file" data-id="a">Keep file<\/button>/)
  assert.deepEqual(actions(html), ['conflict-mine', 'conflict-file'])
  assert.ok(!html.includes('conflict-edit'), 'no fields, no edit line')
  assert.equal(conflictNoticeHtml('a', null), '', 'no conflict, no notice')
})

test('details: the conflict notice names the unsaved edit from its fields', () => {
  const mine = { ...todo({ id: 'a', ref: 'WEB-1', title: 'Fix <login>', status: 'doing', priority: 'med', tags: ['auth', 'web'] }), parent: 'WEB-0' }
  const parts = (fields: (keyof FileTodo)[], over: Partial<FileTodo> = {}): string[] =>
    [...conflictNoticeHtml('a', { file: 'todo-list.md', mine: { ...mine, ...over }, fields }).matchAll(/<span class="conflict-part([^"]*)">([^<]*)<\/span>/g)].map((m) => `${m[1]}|${m[2]}`)
  assert.deepEqual(parts(['priority', 'status', 'title']), ['|priority Medium', '|status In progress', ' is-title|title “Fix &lt;login&gt;”'])
  assert.deepEqual(parts(['notes', 'description', 'tags', 'parent', 'links']), ['|notes changed', '|description changed', '|labels auth, web', '|parent WEB-0', '|links changed'])
  assert.deepEqual(parts(['priority', 'tags', 'parent'], { priority: null, tags: [], parent: null }), ['|priority No priority', '|no labels', '|no parent'])
  assert.deepEqual(parts(['updatedAt', 'status', 'status']), ['|status In progress'], 'unnamed fields skipped, each once')
  const html = conflictNoticeHtml('a', { file: 'todo-list.md', mine, fields: ['priority', 'status'] })
  assert.match(html, /your edit was not saved\.<\/span><span class="conflict-edit"><span class="conflict-lead">Your edit:<\/span><span class="conflict-part">priority Medium<\/span><span class="offers-sep" aria-hidden="true">·<\/span><span class="conflict-part">status In progress<\/span><\/span><\/span><span class="conflict-actions">/)
  assert.ok(!conflictNoticeHtml('a', { file: 'todo-list.md', mine, fields: ['updatedAt'] }).includes('conflict-edit'), 'nothing to name, no line')
})

test('manage projects: line problems count as lines and warnings, apart from files to convert', () => {
  const problems = [
    { file: 'plan.md', error: 'no title' },
    { file: 'todo-list.md', error: 'write `- [ ] ` for a to-do', line: 4 },
    { file: 'todo-list.md', error: 'use [x] for done', line: 7, level: 'warning' as const }
  ]
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 0, total: 0, sync: sync('ok', problems) }
  assert.match(projectStatusHtml(web, null), />1 file needs converting · 1 line not read · 1 warning<\/button>/)
  const open = projectStatusHtml(web, { open: true, running: [], active: null, sending: false, copied: null, note: null })
  const names = [...open.matchAll(/<span class="convert-name"[^>]*>([^<]+)<\/span>/g)].map((m) => m[1])
  assert.deepEqual(names, ['plan.md', 'todo-list.md:4', 'todo-list.md:7'])
})

test('settings: the default folder field shows the saved folder, or a placeholder', () => {
  const html = settingsHtml({ notes: true, projects: 0, folder: 'agent/todos' }, '')
  assert.match(html, /id="s-folder-name">Default folder<\/span><span class="setting-hint" id="s-folder-hint">Repos with this folder are offered to connect\. Saves automatically\.<\/span>/)
  assert.match(html, /<span class="setting-control"><input id="s-folder" class="setting-input" value="agent\/todos" placeholder="agent\/todos"[^>]*aria-describedby="s-folder-hint"[^>]*\/><span class="setting-status" id="s-folder-status" role="status"><\/span><\/span>/)
  assert.match(settingsHtml({ notes: true, projects: 0, folder: 'agent/todos', folderSaved: true }, ''), /<span class="setting-status" id="s-folder-status" role="status">Saved\.<\/span><\/span>/)
  assert.match(settingsHtml({ notes: true, projects: 0, folder: null }, ''), /id="s-folder" class="setting-input" value="" placeholder="agent\/todos"/)
  assert.match(settingsHtml({ notes: true, projects: 0, folder: 'a"b' }, ''), /value="a&quot;b"/, 'escaped')
})

test('details: a list item’s File row names its list and address, with Open and Move to its own file', () => {
  const t = todo({ id: 'a', project: 'Web', ref: 'GEN-4' })
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0 }
  const html = detailsFileHtml(t, web, '/Users/sam/acme/web/agent/todos/todo-list.md', true)
  assert.match(html, /<span class="file-path" title="agent\/todos\/todo-list\.md › GEN-4"><bdi>agent\/todos\/todo-list\.md › GEN-4<\/bdi><\/span>/)
  assert.deepEqual(actions(html), ['file-open', 'file-move'])
  assert.match(html, /<\/span><span class="file-actions"><button class="text-btn file-open" type="button" data-action="file-open" data-id="a">Open<\/button><button class="text-btn file-move" type="button" data-action="file-move" data-id="a">Move to its own file<\/button><\/span>$/, 'file-open and file-move share consistent text-btn class')
  const single = detailsFileHtml(t, web, '/Users/sam/acme/web/agent/todos/GEN-4.md')
  assert.ok(!single.includes('›') && !single.includes('file-move') && !single.includes('file-actions'), 'a single file has neither')
})

test('convert block: Use as list only for a file read as several tasks', () => {
  const problems = [
    { file: 'plan.md', error: 'holds 4 tasks; add "dandori: list" to its front matter to read it as a list, or split it into files', tasks: 4 },
    { file: 'notes.md', error: 'no title' }
  ]
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 0, total: 0, sync: sync('ok', problems) }
  const open = projectStatusHtml(web, { open: true, running: [], active: null, sending: false, copied: null, note: null })
  const rows = [...open.matchAll(/<li class="convert-file">([^]*?)<\/li>/g)].map((m) => m[1])
  assert.match(rows[0], /<button class="link-btn convert-list" type="button" data-action="make-list" data-tag="Web" data-value="plan\.md" aria-label="Use as list: plan\.md">Use as list<\/button>$/)
  assert.ok(!rows[1].includes('make-list'), 'not for other problems')
  assert.ok(!projectStatusHtml(web, null).includes('make-list'), 'closed: only the count')
  assert.match(projectStatusHtml(web, null), />1 file needs converting · 1 can be a list<\/button>/, 'a file that only needs the marker is not counted as converting')
  assert.match(projectStatusHtml({ ...web, sync: sync('ok', problems.slice(0, 1)) }, null), />1 can be a list<\/button>/)
  assert.match(projectStatusHtml({ ...web, sync: sync('ok', [problems[0], { ...problems[0], file: 'b.md' }]) }, null), />2 can be lists<\/button>/)
})

test('folder hints: list files count their items', () => {
  assert.equal(folderHint({ ...suggestion('a', 1, 12), lists: 1 }), '1 list · 12 to-dos')
  assert.equal(folderHint({ ...suggestion('a', 5, 20), lists: 2 }), '2 lists · 20 to-dos')
  assert.equal(folderHint({ ...suggestion('a', 3, 9, 1), lists: 1 }), '1 list · 9 to-dos · 1 needs converting')
  assert.equal(folderHint({ ...suggestion('a', 3, 9), lists: 0 }), '9 to-dos', 'no lists, as before')
})

test('folder suggestions parse: lists and sampled survive, malformed entries go', () => {
  const parsed = parseSuggestions([
    { path: 'agent/todos', files: 1, todos: 12, own: 0, convert: 0, lists: 1 },
    { path: 'docs', files: 19, todos: 10, own: 0, convert: 2, sampled: 12 },
    { path: 'plain', files: 'x' },
    { files: 3 },
    null
  ])
  assert.deepEqual(parsed, [
    { path: 'agent/todos', files: 1, todos: 12, own: 0, convert: 0, lists: 1 },
    { path: 'docs', files: 19, todos: 10, own: 0, convert: 2, sampled: 12 },
    { path: 'plain', files: 0, todos: 0, own: 0, convert: 0 }
  ])
  assert.deepEqual(parsed.map(folderHint), ['1 list · 12 to-dos', '19 files · some need converting', 'Empty — new folder'])
  assert.deepEqual(parseSuggestions('nope'), [])
})

// Local times, so the wording holds in any time zone: Friday 11 Dec 2026, 06:00.
const NOW = new Date(2026, 11, 11, 6, 0).getTime()

const at = (day: number, hour: number, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString()

test('a timed wait counts down in minutes, hours and days, and says when it is due', () => {
  assert.equal(waitCountdown(at(11, 9), NOW), 'in 3 h')
  assert.equal(waitCountdown(at(11, 11, 38), NOW), 'in 5 h 38 m')
  assert.equal(waitCountdown(at(11, 6, 12), NOW), 'in 12 m')
  assert.equal(waitCountdown(new Date(NOW + 30_000).toISOString(), NOW), 'in 1 m', 'part of a minute rounds up')
  assert.equal(waitCountdown(at(13, 10), NOW), 'in 2 d 4 h')
  assert.equal(waitCountdown(at(14, 6), NOW), 'in 3 d')
  assert.equal(waitCountdown(at(11, 6), NOW), 'due now')
  assert.equal(waitCountdown(at(10, 6), NOW), 'due now')
})

test('a wait time names the weekday within a week, the date further out', () => {
  assert.equal(waitWhen(at(11, 9), NOW), 'Fri 09:00')
  assert.equal(waitWhen(at(14, 17, 5), NOW), 'Mon 17:05')
  assert.equal(waitWhen(at(20, 9), NOW), '20 Dec 09:00')
})

test('waits group by the part that holds longest: a person, then another task, then a time; soonest time first', () => {
  const list = [
    todo({ id: 'late', wait: { until: at(12, 9) } }),
    todo({ id: 'soon', wait: { until: at(11, 9) } }),
    todo({ id: 'after', wait: { by: 'b', until: at(11, 7) } }),
    todo({ id: 'who', wait: { for: 'Sam', by: 'b' } }),
    todo({ id: 'gone', status: 'done', wait: { for: 'Sam' } }),
    todo({ id: 'plain' })
  ]
  assert.deepEqual(
    waitGroups(list).map((g) => [g.name, g.items.map((t) => t.id)]),
    [
      ['Snoozed', ['soon', 'late']],
      ['After another to-do', ['after']],
      ['Needs a person', ['who']]
    ]
  )
  assert.deepEqual(waitGroups([todo({ wait: { for: 'x' } })]).map((g) => g.name), ['Needs a person'], 'empty groups drop out')
})

test('the reason line says until when, after which task and who is on it, and for whom', () => {
  const blocker = todo({ id: 'b', ref: 'AR-17', title: 'Ship it', sessions: [session({ state: 'working' })] })
  const quiet = todo({ id: 'q', ref: 'AR-18', title: 'Quiet', sessions: [session({ state: 'done' })] })
  const text = (t: Todo, all: Todo[]): string[] => waitParts(t, all, NOW).map((p) => p.text)
  assert.deepEqual(text(todo({ wait: { until: at(11, 9) } }), []), ['Snoozed until Fri 09:00 · in 3 h'])
  assert.deepEqual(text(todo({ wait: { by: 'b' } }), [blocker]), ['after AR-17 Ship it · Claude working'])
  assert.deepEqual(text(todo({ wait: { by: 'AR-18' } }), [quiet]), ['after AR-18 Quiet'], 'found by its address; a done session names nobody')
  assert.deepEqual(text(todo({ wait: { by: 'zz' } }), []), ['after zz'], 'a blocker not loaded keeps its id')
  assert.deepEqual(text(todo({ wait: { for: 'Sam', until: at(11, 9) } }), []), ['for Sam', 'until Fri 09:00 · in 3 h'])
  const needs = todo({ id: 'n', ref: 'AR-2', title: 'Ask', sessions: [session({ state: 'waiting', agent: 'codex' })] })
  assert.deepEqual(text(todo({ wait: { by: 'n' } }), [needs]), ['after AR-2 Ask · Codex needs you'])
})

test('a waiting row has a dashed circle and its reason under the title, in every tab', () => {
  const list = [todo({ id: 'w', status: 'doing', wait: { until: at(11, 9), for: 'Sam' } }), todo({ id: 'p' })]
  const active = listHtml(list, 'active', '', 'any', {}, true, new Map(), {}, false, list, null, NOW)
  assert.match(active, /<div class="row is-waiting"[^>]*data-drag-id="w">\s*<button class="status-icon"[^>]*data-status="doing" data-wait="true"/)
  assert.match(active, /title="Waiting · In progress: click to mark done"/)
  assert.match(active, /<span class="row-wait" data-action="open" data-id="w"><span class="wait-part" data-kind="for">for Sam<\/span><span class="wait-part" data-kind="until">until Fri 09:00 · <span class="wait-left" data-until="[^"]+">in 3 h<\/span><\/span><\/span>/)
  assert.ok(!/data-drag-id="p"[^]*row-wait/.test(active), 'a plain row has no reason line')
  assert.ok(!/data-drag-id="p">\s*<button[^>]*data-wait/.test(active), 'nor a dashed circle')
})

test('the Waiting tab groups its rows under their kind, with no status drop zones', () => {
  const list = [todo({ id: 't', wait: { until: at(11, 9) } }), todo({ id: 'b', wait: { by: 'x' } }), todo({ id: 'f', status: 'backlog', wait: { for: 'Sam' } }), todo({ id: 'x' })]
  const html = listHtml(list, 'waiting', '', 'any', {}, true, new Map(), {}, false, list, null, NOW)
  assert.deepEqual([...html.matchAll(/<h2 class="group wait-group"[^>]*><span class="wait-mark"><svg.*?<\/svg><\/span>([^<]+)<span class="n">(\d+)/g)].map((m) => `${m[1]} ${m[2]}`), [
    'Snoozed 1',
    'After another to-do 1',
    'Needs a person 1'
  ])
  assert.deepEqual(dropZones(html), [])
  assert.deepEqual([...html.matchAll(/data-drag-id="([^"]+)"/g)].map((m) => m[1]), ['t', 'b', 'f'])
  assert.match(tabsHtml(list, 'waiting'), /aria-selected="true" data-action="filter" data-value="waiting">On hold<span class="n">3</)
  assert.match(listHtml([todo({})], 'waiting', '', 'any', {}), /Nothing is waiting/)
})

test('a pinned section shows at most 3 rows and a "+N more" line, never a scrollbar; its header folds it', () => {
  const rows = ['<p>1</p>', '<p>2</p>', '<p>3</p>', '<p>4</p>', '<p>5</p>']
  const open = sectionHtml('agents', 'Agents now', rows, false)
  assert.match(open, /^<section class="sec" data-key="agents" aria-label="Agents now"><button class="sec-head" type="button" data-action="section-fold" data-key="agents" aria-expanded="true" aria-controls="sec-agents">Agents now<span class="n">5<\/span>/)
  assert.match(open, /<div class="sec-body" id="sec-agents"><div class="sec-in"><p>1<\/p><p>2<\/p><p>3<\/p><p class="sec-more">\+2 more<\/p><\/div><\/div><\/section>$/)
  assert.ok(!sectionHtml('agents', 'Agents now', rows.slice(0, 3), false).includes('sec-more'), 'three rows: no more line')
  const shut = sectionHtml('today', 'Done today', rows, true, { action: 'filter', value: 'done', label: 'in Done' })
  assert.match(shut, /<section class="sec is-shut" data-key="today"/)
  assert.match(shut, /aria-expanded="false"/)
  assert.match(shut, /<div class="sec-body" id="sec-today" inert>/, 'folded rows take no focus')
  assert.match(shut, /<button class="sec-more" type="button" data-action="filter" data-value="done">\+2 more in Done<\/button>/)
  assert.equal(sectionHtml('x', 'X', [], false), '', 'nothing to show: no section')
  assert.ok(!sectionHtml('<k>', '<b>', ['r'], false).includes('<b>'), 'the title is escaped')
})

test('Done today: done on the local calendar day of now, newest first, rolls over at local midnight', () => {
  const at = (h: number, m: number, day = 11): number => new Date(2026, 11, day, h, m).getTime()
  const list = [
    todo({ id: 'y', status: 'done', doneAt: at(23, 59, 10) }),
    todo({ id: 'a', status: 'done', doneAt: at(0, 0) }),
    todo({ id: 'b', status: 'done', doneAt: at(9, 5) }),
    todo({ id: 'open', status: 'ready', doneAt: null }),
    todo({ id: 'c', status: 'done', doneAt: at(14, 30) }),
    todo({ id: 'z', status: 'done', doneAt: at(0, 0, 12) })
  ]
  assert.deepEqual(doneToday(list, at(23, 59)).map((t) => t.id), ['c', 'b', 'a'])
  assert.deepEqual(doneToday(list, at(0, 0)).map((t) => t.id), ['c', 'b', 'a'], 'from the first minute of the day')
  assert.deepEqual(doneToday(list, at(23, 59, 10)).map((t) => t.id), ['y'], 'the day before')
  assert.deepEqual(doneToday(list, at(0, 0, 12)).map((t) => t.id), ['z'], 'past midnight: a new day')
})

test('Done today: to-dos done in the same millisecond keep their stored order', () => {
  const at = new Date(2026, 11, 11, 9, 0).getTime()
  const list = ['a', 'b', 'c'].map((id) => todo({ id, status: 'done', doneAt: at }))
  assert.deepEqual(doneToday(list, at).map((t) => t.id), ['a', 'b', 'c'])
})

test('a to-do opened from the report has a back button that says so', () => {
  assert.match(detailsHtml(todo({}), 'panel', 'Standup report'), /data-action="page-back" title="Back to Standup report \(Esc\)">.*Standup report<\/button>/)
  assert.match(detailsHtml(todo({}), 'panel', 'Calendar'), /data-action="page-back" title="Back to Calendar \(Esc\)">.*Calendar<\/button>/)
  assert.match(detailsHtml(todo({}), 'panel'), /data-action="close" title="Back to the list \(Esc\)">.*To-dos<\/button>/)
})

test('Done today section: ref, title, HH:MM and who only when recorded; 3 rows and "+N more in Done"; none: nothing', () => {
  const at = (h: number, m: number): number => new Date(2026, 11, 11, h, m).getTime()
  const one = [todo({ id: 'a', ref: 'AR-1', title: 'Ship <it>', status: 'done', doneAt: at(9, 5), doneBy: 'Claude' })]
  const html = doneTodayHtml(one, at(12, 0), false)
  assert.match(html, /^<section class="sec" data-key="today" aria-label="Done today">/)
  assert.match(html, /Done today<span class="n">1<\/span>/)
  assert.match(html, /<button class="dn-row" type="button" data-action="open" data-id="a">/)
  assert.match(html, /<span class="dn-ref">AR-1<\/span> Ship &lt;it&gt;/)
  assert.match(html, /<span class="dn-when">09:05 · Claude<\/span>/)
  assert.ok(!html.includes('sec-more'))
  const nobody = doneTodayHtml([todo({ id: 'b', status: 'done', doneAt: at(17, 45) })], at(18, 0), false)
  assert.match(nobody, /<span class="dn-when">17:45<\/span>/, 'a tick in Dandori: no name')
  assert.ok(!nobody.includes('dn-ref'), 'no address: no ref')
  const five = [1, 2, 3, 4, 5].map((n) => todo({ id: `t${n}`, ref: `AR-${n}`, status: 'done', doneAt: at(8 + n, 0) }))
  const many = doneTodayHtml(five, at(20, 0), true)
  assert.deepEqual([...many.matchAll(/data-id="(t\d)"/g)].map((m) => m[1]), ['t5', 't4', 't3'])
  assert.match(many, /Done today<span class="n">5<\/span>/)
  assert.match(many, /<button class="sec-more" type="button" data-action="filter" data-value="done">\+2 more in Done<\/button>/)
  assert.match(many, /class="sec is-shut"/)
  assert.equal(doneTodayHtml(five, new Date(2026, 11, 12, 8, 0).getTime(), false), '', 'none today: hidden')
})

const MIN = 60_000

const agentList = (): Todo[] => [
  todo({ id: 'w', ref: 'AR-3', title: 'Per-session <CPU>', status: 'doing', sessions: [session({ terminalId: 'tw', startedAt: 2 * MIN, at: 5 })] }),
  todo({ id: 'n', ref: 'AR-4', title: 'Needs a yes', status: 'doing', sessions: [session({ terminalId: 'tn', state: 'blocked', startedAt: 10 * MIN, at: 9 })] }),
  todo({ id: 'q', title: 'Asks a question', status: 'doing', sessions: [session({ terminalId: 'tq', state: 'waiting', startedAt: 0, at: 1 })] }),
  todo({ id: 'd', title: 'Agent done', status: 'review', sessions: [session({ terminalId: 'td', state: 'done' })] }),
  todo({ id: 'i', title: 'Not running', sessions: [session({ terminalId: null, sessionId: 's', state: null })] }),
  todo({ id: 'x', title: 'Ticked done', status: 'done', doneAt: 1, sessions: [session({ terminalId: 'tx' })] })
]

test('Agents now: live sessions on open to-dos, needs-you first then newest; stale terminals dropped', () => {
  const rows = agentsNow(agentList(), {}, new Set())
  assert.deepEqual(rows.map((r) => [r.todo.id, r.needsYou]), [['n', true], ['q', true], ['w', false]])
  assert.deepEqual(agentsNow(agentList(), {}, new Set(['tn'])).map((r) => r.todo.id), ['q', 'w'], 'a stale terminal has no row')
  assert.deepEqual(rows.map((r) => r.tool), [null, null, null])
  assert.equal(agentsNow(agentList(), { tw: 'Bash' }, new Set()).at(-1)!.tool, 'Bash')
})

test('a tools post changes Agents now only when a row it shows gets another tool', () => {
  const none = new Set<string>()
  assert.equal(toolChangeShows(agentList(), none, {}, { tw: 'Bash' }), true, 'a shown terminal starts a tool')
  assert.equal(toolChangeShows(agentList(), none, { tw: 'Bash' }, {}), true, 'a shown terminal is between tools again')
  assert.equal(toolChangeShows(agentList(), none, { tw: 'Bash' }, { tw: 'Read' }), true)
  assert.equal(toolChangeShows(agentList(), none, { tw: 'Bash' }, { tw: 'Bash' }), false, 'the same tool: nothing to repaint')
  assert.equal(toolChangeShows(agentList(), none, {}, { elsewhere: 'Bash' }), false, 'an agent on no to-do')
  assert.equal(toolChangeShows(agentList(), none, {}, { td: 'Bash', tx: 'Bash' }), false, 'a done agent or a ticked to-do shows no row')
  assert.equal(toolChangeShows(agentList(), new Set(['tw']), {}, { tw: 'Bash' }), false, 'a stale terminal shows no row')
  const many = [1, 2, 3, 4, 5].map((n) => todo({ id: `a${n}`, status: 'doing', sessions: [session({ terminalId: `t${n}`, at: n })] }))
  assert.equal(toolChangeShows(many, none, {}, { t1: 'Bash' }), false, 'a row under "+N more" is not shown')
  assert.equal(toolChangeShows(many, none, {}, { t5: 'Bash' }), true)
  assert.equal(toolChangeShows(agentList(), none, {}, { tw: 'Bash' }, true), false, 'a board card says nothing of a working agent’s tool')
  assert.equal(toolChangeShows(agentList(), none, {}, { tn: 'Bash' }, true), true, 'it does of one that needs you')
})

test('reconcile with agents.list: live-state sessions whose terminal is gone are stale', () => {
  assert.deepEqual([...staleTerminals(agentList(), { terminals: ['tw', 'other'], failed: [] })].sort(), ['tn', 'tq'])
  assert.deepEqual([...staleTerminals(agentList(), { terminals: ['tw', 'tn', 'tq'], failed: [] })], [])
})

test('a stale terminal comes back once a session on it changes after the reconcile', () => {
  const stale = new Set(['tn', 'tq'])
  assert.equal(stillStale(stale, agentList(), 100), stale, 'nothing newer: the same set')
  const relaunched = agentList().map((t) => (t.id === 'n' ? { ...t, sessions: [{ ...t.sessions[0], at: 101 }] } : t))
  const left = stillStale(stale, relaunched, 100)
  assert.deepEqual([...left], ['tq'], 'the agent relaunched in tn')
  assert.deepEqual(agentsNow(relaunched, {}, left).map((r) => r.todo.id), ['n', 'w'], 'its row is back')
  assert.equal(stillStale(stale, agentList().map((t) => (t.id === 'n' ? { ...t, sessions: [{ ...t.sessions[0], at: 100 }] } : t)), 100), stale, 'at the reconcile time: still stale')
})

test('reconcile: a workspace whose agents.list failed loses no row', () => {
  const list = [
    ...agentList(),
    todo({ id: 'o', status: 'doing', sessions: [session({ workspaceId: 'ws2', terminalId: 'to', state: 'working' })] })
  ]
  assert.deepEqual([...staleTerminals(list, { terminals: ['tw'], failed: ['ws2'] })].sort(), ['tn', 'tq'], 'only the listed workspace is reconciled')
  assert.deepEqual([...staleTerminals(list, { terminals: [], failed: ['ws1', 'ws2'] })], [], 'every list failed: nothing is stale')
})

test('a terminal is gone only after two answers in a row miss it, both asked after its session last changed', () => {
  const at = 100
  const open = [todo({ id: 'a', status: 'doing', sessions: [session({ terminalId: 't1', state: 'working', at })] })]
  const none = { terminals: [] as string[], failed: [] as string[] }
  const first = nextStale(NO_STALE, open, none, 200, false)
  assert.deepEqual([...first.stale], [], 'one miss after opening marks nothing')
  assert.equal(first.missed.get('t1'), 200)
  const second = nextStale(first, open, none, 300, false)
  assert.deepEqual([...second.stale], ['t1'], 'a second miss in a row does')
  assert.deepEqual([...nextStale(second, open, { terminals: ['t1'], failed: [] }, 400, false).stale], [], 'listed again: back')
  assert.equal(nextStale(first, open, { terminals: ['t1'], failed: [] }, 300, false).missed.size, 0, 'listed again: the miss is forgotten')
  assert.deepEqual([...nextStale(NO_STALE, open, none, 200, true).stale], ['t1'], 'the first answer after opening marks on one miss')
  const failed = { terminals: [] as string[], failed: ['ws1'] }
  assert.deepEqual([...nextStale(nextStale(NO_STALE, open, failed, 200, false), open, failed, 300, false).stale], [], 'a failed list marks nothing')
  const changed = [todo({ id: 'a', status: 'doing', sessions: [session({ terminalId: 't1', state: 'working', at: 250 })] })]
  const late = nextStale(first, changed, none, 300, false)
  assert.deepEqual([...late.stale], [], 'the session changed after the first miss')
  assert.equal(late.missed.get('t1'), 300, 'and the miss counts from this answer')
  assert.equal(nextStale(NO_STALE, [todo({ id: 'a', status: 'doing', sessions: [session({ terminalId: 't1', at: 400 })] })], none, 300, false).missed.size, 0, 'a session newer than the question is no miss')
  assert.deepEqual([...nextStale({ stale: new Set(['t1']), missed: new Map() }, open, none, 500, false).stale], ['t1'], 'a gone terminal stays gone while it stays missing')
})

test('the chip of a gone agent says agent gone, muted, with the way back', () => {
  const t = todo({ id: 'a', ref: 'WEB-1', status: 'doing', sessions: [session({ terminalId: 't1', state: 'working' })] })
  const live = { working: { asked: 0, since: {} }, stale: new Set(['t1']) }
  const html = sessionChip(t, live, 1000)
  assert.match(html, /<span class="session-where is-gone">· agent gone<\/span>/)
  assert.match(html, /title="Claude&#39;s terminal in web · feat\/login is gone: it was closed, or Orca restarted\. Start an agent again from the details\."/)
  assert.ok(!html.includes('data-working'))
  const fine = sessionChip(t, { ...live, stale: new Set() }, 1000)
  assert.ok(!fine.includes('agent gone') && fine.includes('data-working'))
})

test('time on task reads in minutes and hours', () => {
  assert.equal(onTask(0), '<1m')
  assert.equal(onTask(59_999), '<1m')
  assert.equal(onTask(12 * MIN), '12m')
  assert.equal(onTask(60 * MIN), '1h')
  assert.equal(onTask(125 * MIN), '2h 5m')
  assert.equal(onTask(-5), '<1m', 'a clock behind the start: not negative')
})

test('Agents now rows: chip, ref and title, time on task, the running tool, and a click opens the terminal', () => {
  const now = 44 * MIN
  const html = agentsNowHtml(agentList(), { tw: 'Bash', tn: 'Edit' }, new Set(), now, false)
  assert.match(html, /^<section class="sec" data-key="agents" aria-label="Agents now">/)
  assert.match(html, /Agents now<span class="n">3<\/span>/)
  const row = (id: string): string => html.split('<button class="ag-row').find((r) => r.includes(`data-id="${id}"`)) ?? ''
  assert.match(row('w'), /^" type="button" data-action="session-open" data-id="w" data-key="tw" data-row="w tw"/)
  assert.match(row('w'), /<span class="ag-chip is-working">Working<\/span>/)
  assert.match(row('w'), /<span class="ag-ref">AR-3<\/span> Per-session &lt;CPU&gt;/)
  assert.match(row('w'), /<span class="ag-time">42m<\/span>/)
  assert.match(row('w'), /<span class="ag-tool">Bash<\/span>/)
  assert.match(row('n'), /<span class="ag-chip is-needs">Needs you<\/span>/)
  assert.match(row('n'), /<span class="ag-time">34m<\/span>/)
  assert.match(row('n'), /<span class="ag-tool">asks to run Edit<\/span>/)
  assert.ok(!row('q').includes('ag-tool'), 'between tools: no tool chip')
  assert.ok(!row('q').includes('ag-ref'), 'no address: no ref')
  assert.ok(!agentsNowHtml(agentList(), {}, new Set(), now, false).includes('ag-tool'))
  assert.equal(agentsNowHtml([], {}, new Set(), now, false), '', 'no agent: no section')
  assert.ok(!agentsNowHtml(agentList(), { tw: '<img>' }, new Set(), now, false).includes('<img>'), 'the tool name is escaped')
})

test('an MCP tool shows as server · tool', () => {
  assert.equal(toolLabel('mcp__github__create_issue'), 'github · create_issue')
  assert.equal(toolLabel('mcp__plugin_context-mode_context-mode__ctx_execute'), 'plugin_context-mode_context-mode · ctx_execute')
  assert.equal(toolLabel('Bash'), 'Bash')
  assert.equal(toolLabel('mcp__broken'), 'mcp__broken', 'not server and tool: as given')
  const html = agentsNowHtml(agentList(), { tw: 'mcp__github__create_issue', tn: 'mcp__github__merge' }, new Set(), 44 * MIN, false)
  assert.match(html, /<span class="ag-tool">github · create_issue<\/span>/)
  assert.match(html, /<span class="ag-tool">asks to run github · merge<\/span>/)
})

test('Agents now hides a time on task with no start, or one more than 7 days old', () => {
  const DAY = 24 * 60 * MIN
  const now = 30 * DAY
  const rowOf = (startedAt: number): string =>
    agentsNowHtml([todo({ id: 'a', status: 'doing', sessions: [session({ terminalId: 't', startedAt })] })], {}, new Set(), now, false)
  assert.ok(!rowOf(0).includes('ag-time'), 'a stored record with no time')
  assert.ok(!rowOf(Number.NaN).includes('ag-time'))
  assert.ok(!rowOf(now - 7 * DAY - 1).includes('ag-time'), 'more than 7 days: not a live run')
  assert.match(rowOf(now - 7 * DAY), /<span class="ag-time">168h<\/span>/)
  assert.match(rowOf(now - 5 * MIN), /<span class="ag-time">5m<\/span>/)
})

test('Agents now rows: time working without a stop, and "too long" in words; none when waiting or unknown', () => {
  const now = 100 * MIN
  const rowOf = (over: Partial<Session>, since: number): string =>
    agentsNowHtml([todo({ id: 'a', status: 'doing', sessions: [session({ terminalId: 't', ...over })] })], {}, new Set(), now, false, { asked: now, since: { t: since } })
  assert.match(rowOf({}, now - 12 * MIN), /<span class="ag-work">working 12m<\/span>/)
  assert.match(rowOf({}, now - 45 * MIN), /<span class="ag-work is-long"><svg[^>]*aria-hidden="true">.*?<\/svg>Working too long: 45m<\/span>/)
  assert.ok(!rowOf({ state: 'waiting' }, now - 45 * MIN).includes('ag-work'))
  assert.ok(!rowOf({}, Number.NaN).includes('ag-work'))
  assert.ok(!agentsNowHtml(agentList(), {}, new Set(), now, false).includes('ag-work'), 'nothing read yet')
})

test('Agents now shows 3 rows and a quiet "+N more"', () => {
  const many = [1, 2, 3, 4, 5].map((n) => todo({ id: `a${n}`, status: 'doing', sessions: [session({ terminalId: `t${n}`, at: n })] }))
  const html = agentsNowHtml(many, {}, new Set(), 0, false)
  assert.equal([...html.matchAll(/class="ag-row/g)].length, 3)
  assert.match(html, /<p class="sec-more">\+2 more<\/p>/)
})

test('the pinned sections: Agents now above Done today', () => {
  const now = new Date(2026, 11, 11, 12, 0).getTime()
  const list = [...agentList(), todo({ id: 'dt', status: 'done', doneAt: now - MIN })]
  const html = pinnedSectionsHtml(list, { tools: {}, stale: new Set() }, now, () => false)
  assert.ok(html.indexOf('data-key="agents"') >= 0 && html.indexOf('data-key="agents"') < html.indexOf('data-key="today"'))
  const asked: string[] = []
  assert.equal(pinnedSectionsHtml([todo({})], { tools: {}, stale: new Set() }, now, (k) => (asked.push(k), false)), '')
  assert.deepEqual(asked, [], 'a section with no row is never asked whether it is shut')
  assert.match(pinnedSectionsHtml(list, { tools: {}, stale: new Set() }, now, (k) => k === 'agents'), /class="sec is-shut" data-key="agents"/)
})

test('details: a Code folder field below Project, its placeholder naming the folder it uses otherwise', () => {
  const html = detailsHtml(todo({}), 'panel')
  assert.match(html, /<span class="prop-name">Project<\/span>.*<span class="prop-name">Code folder<\/span><span class="prop-value folder-edit"><input id="d-code-folder" class="tag-add folder-input"[^>]* aria-label="Code folder"[^>]*\/><p id="d-code-folder-error" class="error" role="alert" hidden><\/p><\/span><\/div>/s)
  assert.equal(codeFolderPlaceholder(null, true), 'Where its code is, such as C:\\Code\\web')
  assert.equal(codeFolderPlaceholder(null, false), 'Where its code is, such as /home/you/code/web')
  assert.equal(codeFolderPlaceholder({ path: 'C:\\Code\\web', from: 'parent' }), 'From its parent: C:\\Code\\web')
  assert.equal(codeFolderPlaceholder({ path: 'C:\\Code\\web', from: 'project' }), 'From its project: C:\\Code\\web')
  assert.equal(codeFolderPlaceholder({ path: 'C:\\Code\\web', from: 'repo' }), 'From its project’s repository: C:\\Code\\web')
})

test('details: under Start, where the agent opens and the folder it works in', () => {
  const t = todo({ id: 'a' })
  const path = 'C:\\Users\\Sam Lee\\Documents\\Projects\\todo-dandori'
  const html = detailsAgentHtml(t, panel({ folder: { path, from: 'project' } }), 0)
  // The path stays on one line; when it is still too wide it loses its start (dir="rtl"), never its last folder.
  assert.match(
    html,
    /<div class="agent-actions">.*<\/div><p class="agent-folder" title="C:\\Users\\Sam Lee\\Documents\\Projects\\todo-dandori"><span class="agent-folder-label">Opens in web · works in<\/span> <span class="agent-folder-path" dir="rtl"><bdi>C:\\…\\Projects\\todo-dandori<\/bdi><\/span><\/p>/s
  )
  assert.equal(shortPath(path), 'C:\\…\\Projects\\todo-dandori')
  assert.equal(shortPath('/src/web'), '/src/web', 'short paths stay whole')
  assert.ok(!detailsAgentHtml(t, panel({}), 0).includes('agent-folder'), 'no folder, no line')
  assert.ok(!detailsAgentHtml(t, panel({ folder: { path: '<b>', from: 'todo' } }), 0).includes('<b>'), 'escaped')
})

test('projects page: each project has a Code folder field with a hint, and a warning when the folder is not found', () => {
  assert.match(projectsPageHtml(''), /<p class="page-hint">Code folder: where a project’s code is on this computer\. Agents you start on its to-dos work there\.<\/p>/)
  const base = { name: 'Web', color: 'blue' as const, repo: null, folder: null, createdAt: 0, open: 0, total: 0, sync: null }
  const rows = (p: object): string => projectRowsHtml({ projects: [{ ...base, ...p }], menu: null, renaming: null, palette: null, confirming: null })
  assert.ok(rows({}).includes(`<div class="proj-code"><input class="proj-path" data-tag="Web" value="" placeholder="Code folder, such as ${codeFolderExample()}" aria-label="Web: code folder" autocomplete="off" spellcheck="false" maxlength="400" /></div>`))
  assert.match(rows({ repo: 'acme/web' }), /placeholder="Code folder: uses acme\/web’s folder"/)
  assert.match(rows({ codeFolder: 'C:\\Code\\web', codeFolderFound: true }), /value="C:\\Code\\web"[^>]*\/><\/div>(?!<p class="proj-warn")/)
  assert.match(rows({ codeFolder: 'Q:\\gone', codeFolderFound: false }), /<p id="proj-path-warn-menu-web" class="proj-warn">This folder is not on this computer\. Check the path\.<\/p>/)
})

test('a long inherited folder shows short in the placeholder', () => {
  assert.equal(codeFolderPlaceholder({ path: 'C:\\Users\\Sam Lee\\Documents\\Projects\\todo-dandori', from: 'project' }), 'From its project: C:\\…\\Projects\\todo-dandori')
})

test('a stored link with a bad % escape still renders in the list, the details and markdown', () => {
  for (const href of ['https://example.com/sale-100%', 'https://example.com/a%E0%A4%A']) {
    const t = todo({ id: 'a', links: [href], description: `see ${href}` })
    assert.ok(listHtml([t], 'active', '', 'any', {}).includes('data-action="link"'), href)
    assert.equal(actions(detailsLinksHtml(t)).filter((a) => a === 'link-remove').length, 1, 'it can still be removed')
    assert.ok(renderMarkdown(t.description, 'description').includes('data-action="link"'), href)
  }
})

test('a label or project named like an Object property still renders, in its default colour', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.ok(TAG_COLORS.includes(tagColor(name, {})), name)
    const html = listHtml([todo({ id: 'a', tags: [name], project: name })], 'active', '', 'any', {})
    assert.ok(html.includes(`>${name}</span>`), name)
    assert.ok(detailsLabelsHtml(todo({ tags: [name] }), {}, null).includes(name), name)
    assert.ok(projectChip(name, {}).includes('class="project"'), name)
  }
  const quick = parseQuickAdd('Fix ctor #constructor +__proto__')
  assert.deepEqual(quick.tags, ['constructor'])
  assert.equal(quick.project, '__proto__')
})

test('a connected project says which edited files are not read yet', () => {
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 0, total: 0, sync: { ...sync('ok'), unread: ['WEB-1.md'] } }
  assert.equal(projectStatusHtml(web, null), '<div class="proj-status" title="WEB-1.md">1 edited file not read yet: More › Reload from files</div>')
})

test('the notes a read gives on kept files are shown after Refresh, Connect and Import', () => {
  assert.equal(keptText({ kept: [{ file: 'a.md', note: 'One' }, { file: 'b.md', note: 'Two' }] }), 'One. Two')
  for (const none of [{}, null, { kept: 'x' }]) assert.equal(keptText(none), '')
})

test('Refresh counts only the files that need converting; bad lines are said only when nothing else shows them', () => {
  const file = (name: string): { file: string; error: string } => ({ file: `/r/todos/${name}`, error: 'title is missing' })
  const line = (n: number): { file: string; error: string } => ({ file: '/r/todos/list.md', error: `line ${n}: bad` })
  const tasks = { file: '/r/todos/many.md', error: 'several tasks', tasks: 3 }
  const both = [file('a.md'), file('b.md'), line(2), line(5)]
  assert.equal(refreshProblemText(both, ' in todos', true), '2 files in todos need converting: see Projects')
  assert.equal(refreshProblemText(both, ' in todos', false), '2 files in todos need converting · 2 lines not read: see Projects')
  assert.equal(refreshProblemText([file('a.md')], '', true), '1 file needs converting: see Projects')
  assert.equal(refreshProblemText([line(2), tasks], '', true), '', 'the problems bar says these')
  assert.equal(refreshProblemText([line(2), tasks], ' in todos', false), '1 line not read · 1 file in todos can be a list: see Projects')
  assert.equal(refreshProblemText([{ file: '/r/todos', error: 'EACCES' }], '', false), '1 folder not read: see Projects')
  assert.equal(refreshProblemText([], '', false), '')
  // A parent or blocker that cannot be set is not a file to convert, and no bar says it.
  const item = { file: '/r/todos/todo-list.md', error: 'GEN-4: blocked_by GEN-99: no to-do has that address' }
  const own = { file: '/r/todos/a.md', error: 'parent WEB-9: no to-do has that address' }
  assert.equal(refreshProblemText([item], ' in todos', true), '1 parent or blocker not set: see Projects')
  assert.equal(refreshProblemText([item, own, file('b.md')], '', true), '1 file needs converting · 2 parents or blockers not set: see Projects')
})

test('the details have a Waiting on property with named fields and Clear', () => {
  const html = detailsHtml(todo({}), 'panel')
  assert.match(html, /<div class="prop prop-top" id="d-wait-row"><span class="prop-name">Waiting on<\/span><div class="prop-value wait-edit" role="group" aria-label="Waiting on">/)
  assert.match(html, /id="d-wait-for"[^>]*aria-label="Waiting for: who or what"/)
  assert.match(html, /id="d-wait-until"[^>]*type="datetime-local"[^>]*aria-label="Waiting until"/)
  assert.match(html, /id="d-wait-find"[^>]*role="combobox"[^>]*aria-label="After another to-do"/)
  assert.match(html, /data-action="wait-clear"[^>]*>Clear wait<\/button>/)
  assert.match(html, /<p id="d-wait-error" class="error" role="alert" hidden><\/p>/)
})

test('connect page: an open Other folder… field keeps what was typed, even nothing, and Connect stays to say why', () => {
  const html = connectPageHtml(connectView({ otherField: true, folder: '' }), '')
  assert.match(html, /<input id="c-folder"[^>]*value=""/)
  assert.match(html, /data-action="connect-go">Connect</)
})

test('running agents are told apart by their terminal titles', () => {
  const one = { terminalId: 't1', agent: 'claude', title: 'Fix <login>', state: 'working' as const, workspace: 'dandori', branch: null }
  const items = runningItems([one, { ...one, terminalId: 't2', title: null }])
  assert.equal(items[0].hint, 'Fix <login> · dandori')
  assert.equal(items[0].title, 'Fix <login> · dandori')
  assert.equal(items[1].hint, 'dandori')
})

test('details: a code folder this computer does not have says so', () => {
  const t = todo({ id: 'a' })
  const path = 'C:\\zz-none\\nope'
  assert.match(detailsAgentHtml(t, panel({ folder: { path, from: 'todo', found: false } }), 0), /<p class="proj-warn">This folder is not on this computer\. Check the path\.<\/p>/)
  assert.ok(!detailsAgentHtml(t, panel({ folder: { path, from: 'todo' } }), 0).includes('proj-warn'))
})

test('board: a waiting card says what it waits for, as its row does', () => {
  const html = boardHtml([todo({ id: 'a', wait: { for: 'legal sign off' } })], '', 'any', {})
  assert.match(html, /<span class="row-wait" id="card-wait-a"[^>]*>.*legal sign off/s)
  assert.match(html, /aria-describedby="[^"]*card-wait-a/)
  assert.ok(!boardHtml([todo({ id: 'b' })], '', 'any', {}).includes('row-wait'))
})

test('focus menu: one repo spelled two ways is listed once; two repos of one name are told apart', () => {
  const rec = (name: string, repo: string) => ({ name, color: 'blue' as const, repo, folder: null, createdAt: 0 })
  const repos = (records: ReturnType<typeof rec>[], scope: Scope = 'all') => scopeItems([], scope, records).filter((i) => i.group === 'Repositories')
  const same = [rec('A', 'C:/x/dandori'), rec('B', 'C:\\x\\Dandori\\')]
  assert.equal(repos(same).length, 1)
  const kept: Scope = 'repo:C:\\x\\dandori'
  assert.deepEqual(repos(same, kept).map((i) => i.value), [kept])
  assert.deepEqual(repos([rec('A', 'C:/x/dandori'), rec('B', 'C:/y/dandori')]).map((i) => i.label), ['x/dandori', 'y/dandori'])
})

test('the review line and picker show beside Review, and the chips sit in the reply box', () => {
  const t = todo({ status: 'review' })
  const on = detailsAgentHtml(t, panel({ review: { reports: true, busy: false, reviewer: { agent: 'codex', line: 'Reviewer: Codex (different from the builder, Claude)' } } }), 0)
  assert.match(on, /id="reviewer-line">Reviewer <span class="muted">\(different from the builder, Claude\)<\/span><\/p>/)
  assert.match(on, /class="start-btn reviewer-go" type="button" data-action="session-review"/)
  assert.match(on, /Review with Codex<\/button>/)
  assert.match(on, /data-menu="agent-actions"/)
  assert.match(on, /data-menu="reviewer"/)
  assert.match(on, /aria-label="Reviewing agent: Codex"/)
  assert.ok(!detailsAgentHtml(t, panel({ review: { reports: false, busy: false, reviewer: { agent: 'codex', line: 'x' } } }), 0).includes('reviewer-line'), 'off with reports')
  assert.ok(!detailsAgentHtml(t, panel({ review: { reports: true, busy: false } }), 0).includes('reviewer-line'), 'no builder, no line')
  assert.ok(reviewerItems('aider').some((i) => i.value === 'aider'))
  assert.equal(reviewerItems('claude').length, agentItems().length)
  assert.equal(reviewerItems('Claude Code').length, agentItems().length, 'a free-text built-in name adds no second entry')
  assert.equal(reviewerItems(' Codex ').length, agentItems().length)
  assert.deepEqual(reviewerItems('  Aider ').at(-1), { value: 'Aider', label: 'Aider' }, 'an unticked name is trimmed')
  assert.equal(agentName('Codex'), 'Codex')
  assert.equal(agentName(' codex '), 'Codex')
  assert.equal(agentName('Claude Code'), 'Claude')
  assert.equal(agentName(' My Agent '), 'My Agent')
  assert.equal(agentName(null), 'Agent')
  const html = detailsHtml(t, 'panel')
  for (const chip of REPLY_CHIPS) assert.match(html, new RegExp(`<button class="text-btn reply-chip" type="button" data-action="reply-chip" data-value="${chip}">${chip}</button>`))
  assert.ok(html.indexOf('id="d-reply"') < html.indexOf('reply-chip') && html.indexOf('reply-chip') < html.indexOf('id="d-file-row"'), 'inside the reply box, which hides them')
})

test('Retry with another agent: the line and button, off and busy states, the agent menu, and everything escaped', () => {
  const t = todo({ id: 'a<1', sessions: [] })
  const retry = { agent: 'codex', line: 'Retry with Codex (Claude stopped: usage limit until 14:30)', key: 'term<1', stoppedAgent: 'claude', busy: false, gone: null, canResume: false, blocked: null, confirming: false }
  assert.ok(!detailsAgentHtml(t, panel({}), 0).includes('agent-retry'), 'absent unless the newest session is stopped')
  const on = detailsAgentHtml(t, panel({ retry }), 0)
  assert.match(on, /id="retry-line">Retry with Codex \(Claude stopped: usage limit until 14:30\)</)
  assert.match(on, /<button class="split-btn" type="button" data-action="session-retry" data-id="a&lt;1" data-key="term&lt;1" aria-describedby="retry-line">Retry with Codex<\/button>/)
  assert.match(on, /data-menu="retry-agent"/)
  assert.match(on, /aria-label="Retrying agent: Codex"/)
  assert.ok(!on.includes('retry-warn'), 'no warning when the old session cannot be resumed')
  const busy = detailsAgentHtml(t, panel({ retry: { ...retry, busy: true } }), 0)
  assert.match(busy, /data-action="session-retry"[^>]*aria-describedby="retry-line" aria-disabled="true">Retrying…</)
  assert.ok(!/data-action="session-retry"[^>]* disabled[ >]/.test(busy), 'aria-disabled, not disabled: the button keeps the focus the click gave it')
  const gone = detailsAgentHtml(t, panel({ retry: { ...retry, gone: 'we<b>b' } }), 0)
  assert.match(gone, /data-action="session-retry"[^>]*aria-disabled="true" aria-describedby="retry-why">Retry with Codex</)
  assert.match(gone, /id="retry-why">we&lt;b&gt;b is not open in Orca any more/)
  assert.ok(!gone.includes('we<b>'), 'the workspace name is escaped')
  const odd = detailsAgentHtml(t, panel({ retry: { ...retry, agent: '<x>', line: 'a<b' } }), 0)
  assert.ok(!odd.includes('<x>') && !odd.includes('a<b'))
})

test('Retry warning: plain text, a group named by it, and three real buttons that name the agents', () => {
  const t = todo({ id: 'a1', sessions: [] })
  const retry = { agent: 'codex', line: 'x', key: 'term_1', stoppedAgent: 'claude', busy: false, gone: null, canResume: true, blocked: null, confirming: true }
  const html = detailsAgentHtml(t, panel({ retry }), 0)
  assert.match(html, /<div class="agent-run is-confirm" role="group" aria-labelledby="retry-warn">/)
  assert.match(html, /id="retry-warn">Claude(?:'|&#39;|&apos;)s session here may still be open or can be resumed\. A second agent in the same worktree may edit the same files\.</)
  assert.match(html, /<button class="text-btn" type="button" data-action="retry-cancel" data-id="a1">Cancel<\/button>/)
  assert.match(html, /<button class="text-btn" type="button" data-action="retry-resume" data-id="a1" data-key="term_1">Resume Claude instead<\/button>/)
  assert.match(html, /<button class="text-btn" type="button" data-action="retry-confirm" data-id="a1" data-key="term_1">Retry with Codex anyway<\/button>/)
  assert.ok(!html.includes('data-action="session-retry"'), 'the button is replaced while the warning is up, so nothing starts without it')
  const unknown = detailsAgentHtml(t, panel({ retry: { ...retry, stoppedAgent: '' } }), 0)
  assert.match(unknown, /The agent(?:'|&#39;|&apos;)s session here/)
  assert.match(unknown, />Resume it instead</)
})

test('Retry blocked by another agent in the same workspace: a plain reason line, no button, no menu, no warning', () => {
  const t = todo({ id: 'a1', sessions: [] })
  const retry = { agent: 'codex', line: 'x', key: 'term_1', stoppedAgent: 'claude', busy: false, gone: null, canResume: true, blocked: 'another agent is still working on this to-do in we<b>b', confirming: false }
  const html = detailsAgentHtml(t, panel({ retry }), 0)
  assert.match(html, /<p class="agent-split-why" id="retry-why">Retry with another agent is off: another agent is still working on this to-do in we&lt;b&gt;b\. Wait for it, stop it, or unlink its session first\.<\/p>/)
  assert.ok(!html.includes('data-action="session-retry"') && !html.includes('retry-agent') && !html.includes('retry-line'), 'nothing to click')
  assert.ok(!html.includes('we<b>'), 'escaped')
  const warned = detailsAgentHtml(t, panel({ retry: { ...retry, confirming: true } }), 0)
  assert.ok(!warned.includes('retry-warn') && !warned.includes('data-action="retry-confirm"'), 'a block beats a warning that was up')
})

test('a linked session whose terminal is gone: said so, no working dot, no Stop, and Retry says to unlink it', () => {
  const session = { workspaceId: 'w1', workspace: 'web', branch: 'main', agent: 'claude', terminalId: 'term_1', sessionId: null, state: 'working' as const, startedAt: 0, at: 0 }
  const t = todo({ id: 'a1', status: 'doing', sessions: [session] })
  const live = detailsAgentHtml(t, panel({ stale: new Set(['term_2']) }), 0)
  assert.match(live, /class="session-state">Working</)
  assert.match(live, /data-action="stop-ask"/)
  const gone = detailsAgentHtml(t, panel({ stale: new Set(['term_1']), stopAsked: 'term_1' }), 0)
  assert.match(gone, /class="session-state"[^>]*>Agent gone</)
  assert.ok(!gone.includes('is-working') && !gone.includes('stop-ask') && !gone.includes('stop-warn'))
  assert.ok(gone.includes('data-action="session-open"') && gone.includes('data-action="session-unlink"'))
})

const values = (t: Todo, over: Partial<AgentPanel>): string[] => agentActionItems(t, panel(over)).map((i) => i.value)

test('details: one primary button, and an Actions menu holding only what applies now', () => {
  const t = todo({ id: 'a' })
  const html = detailsAgentHtml(t, panel({ split: { reports: true, busy: false } }), 0)
  assert.match(html, /<div class="agent-actions"><button class="start-btn" type="button" data-action="session-start"[^]*?Start in new session<\/button><div class="menu agent-more" data-menu="agent-actions">/)
  assert.ok(!html.includes('data-action="session-split"'), 'in the menu, not a button of its own')
  assert.match(detailsAgentHtml(t, panel({ replying: true }), 0), /<div class="agent-actions"><button class="split-btn" type="button" data-action="session-start"/, 'an agent waiting for an answer makes Send the primary one')
  assert.deepEqual(values(t, {}), ['send-session', 'copy-handoff', 'copy-markdown', 'link-session'])
  const on = { reports: true, busy: false }
  assert.deepEqual(values(t, { split: on, flesh: on, triage: { ...on, suggestions: [] }, queue: { reports: true, queued: false } }).slice(0, 4), ['session-split', 'session-flesh', 'session-triage', 'queue-add'])
  const open = detailsAgentHtml(t, panel({ split: on, menu: { name: 'agent-actions', active: 0 } }), 0)
  assert.deepEqual(picks(open), ['agent-actions:session-split', 'agent-actions:send-session', 'agent-actions:copy-handoff', 'agent-actions:copy-markdown', 'agent-actions:link-session'])
})

test('details: actions that cannot run now are left out, and reports being off is said with the way to turn them on', () => {
  const t = todo({ id: 'a', status: 'review' })
  const on = { reports: true, busy: false }
  const all = { split: on, review: on, flesh: on }
  assert.ok(values(t, all).includes('session-review'))
  assert.ok(!values(todo({ id: 'a', status: 'doing' }), all).includes('session-review'))
  for (const over of [{ workspaceId: null }, { worktree: { projectId: 'p1', project: 'web', reason: null, on: true } }])
    assert.ok(!values(t, { ...all, ...over }).some((v) => v.startsWith('session-')), 'no workspace to run in')
  assert.ok(!values(t, { split: { reports: true, busy: true } }).includes('session-split'))
  assert.deepEqual(values(t, { split: { reports: false, busy: false }, queue: { reports: false, queued: false } }), ['send-session', 'copy-handoff', 'copy-markdown', 'link-session', 'settings'])
  assert.ok(values(t, { queue: { reports: false, queued: true } }).includes('queue-remove'))
})

test('details: Run steps is in the menu with open sub-issues, confirms in the line, and shows the run', () => {
  const t = todo({ id: 'a' })
  const run = (over: Partial<NonNullable<AgentPanel['run']>> = {}): NonNullable<AgentPanel['run']> => ({ reports: true, busy: false, open: 3, view: null, confirming: null, ...over })
  const view = { state: 'on' as const, agent: 'codex', workspaceId: 'ws2', workspace: 'api', limit: 5, started: 2, step: { id: 's2', ref: 'K-3' }, why: null, at: 0 }
  assert.ok(values(t, { run: run() }).includes('run-ask'))
  assert.ok(!values(t, {}).includes('run-ask'), 'no sub-issues')
  for (const over of [{ open: 0 }, { reports: false }, { view }, { confirming: { agent: 'codex', workspaceId: 'ws2', limit: 3 } }]) assert.ok(!values(t, { run: run(over) }).includes('run-ask'))
  const asked = detailsAgentHtml(t, panel({ run: run({ confirming: { agent: 'codex', workspaceId: 'ws2', limit: 3 } }) }), 0)
  assert.match(asked, /class="confirm-text">[^<]*Codex[^<]*api[^<]*at most 3 steps[^<]*</, 'which agent, which workspace, how many')
  assert.match(asked, /data-action="run-cancel"/)
  assert.match(asked, /data-action="run-confirm" data-id="a"/)
  const on = detailsAgentHtml(t, panel({ run: run({ view }) }), 0)
  assert.match(on, /K-3[^<]*step 2 of at most 5[^<]*Codex[^<]*api/)
  assert.match(on, /data-action="run-stop" data-id="a">Stop<\/button>/)
  assert.match(on, /does not stop the agent/)
  const over = detailsAgentHtml(t, panel({ run: run({ view: { ...view, state: 'ended', why: 'K-3 is <stuck>' } }) }), 0)
  assert.match(over, /Run ended: K-3 is &lt;stuck&gt;/)
  assert.ok(values(t, { run: run({ view: { ...view, state: 'ended', why: 'x' } }) }).includes('run-ask'), 'and it can be run again')
})

test('New worktree takes actions out of the menu, and the details say how to get them back', () => {
  const over = { split: { reports: true, busy: false }, worktree: { on: true, project: 'web', projectId: 'p1', reason: null } } as unknown as Partial<AgentPanel>
  assert.ok(detailsStartHtml(todo({}), panel(over), 0).includes('Untick New worktree to split'))
  assert.ok(!detailsStartHtml(todo({}), panel({}), 0).includes('Untick New worktree to split'))
})

test('a row’s menu offers Snooze on an open to-do that waits for no one, and Unsnooze on a snoozed one', () => {
  const group = (t: Todo): string[] => rowActionItems(t, NOW).filter((i) => i.group === 'Snooze').map((i) => i.value)
  assert.deepEqual(group(todo({})), ['snooze:hour', 'snooze:tomorrow', 'snooze:monday'])
  assert.deepEqual(group(todo({ wait: { until: at(11, 9) } })), ['snooze:hour', 'snooze:tomorrow', 'snooze:monday', 'snooze:none'])
  assert.deepEqual(group(todo({ status: 'done' })), [], 'a done to-do')
  assert.deepEqual(group(todo({ wait: { for: 'Sam' } })), [], 'it waits for a person')
  assert.deepEqual(group(todo({ wait: { by: 'b' } })), [], 'it waits for another to-do')
  const [hour, tomorrow, monday] = rowActionItems(todo({}), NOW).filter((i) => i.group === 'Snooze')
  assert.deepEqual([hour.label, tomorrow.label, monday.label], ['1 hour', 'Tomorrow 9:00', 'Monday 9:00'])
  assert.deepEqual([hour.hint, tomorrow.hint, monday.hint], ['Fri 07:00', 'Sat 09:00', 'Mon 09:00'])
  assert.ok([hour, tomorrow, monday].every((i) => i.mark))
})

test('the footer says how many snoozed to-dos are out of sight, with a way to see them', () => {
  const html = footHtml({ done: 0, clearing: false, snoozed: 2 })
  assert.match(html, /2 snoozed/)
  assert.deepEqual(actions(html), ['show-snoozed'])
  assert.deepEqual(actions(footHtml({ done: 1, clearing: false, snoozed: 1 })), ['clear', 'show-snoozed'])
  assert.equal(footHtml({ done: 0, clearing: false, snoozed: 0 }), '')
})

test('menus: every item carries a small icon', () => {
  const t = todo({ id: 'a', status: 'review', priority: 'high', due: '2026-12-20' })
  const q = { reports: true, busy: false }
  const lists = [
    rowActionItems(t),
    headItems('auto', 'idle'),
    sortItems(),
    dueItems([t], 'all'),
    agentActionItems(t, panel({ split: q, review: q, flesh: q, triage: q, queue: { reports: true, queued: false }, worktree: false, workspaceId: 'w', workspaces: [{ id: 'w' }] } as unknown as Partial<AgentPanel>))
  ]
  for (const items of lists) assert.deepEqual(items.filter((i) => !i.mark).map((i) => i.value), [])
})

test('connect page: a docs folder that is mostly prose is not preselected over .dandori/todos', () => {
  const page = (name: string, text: string) => ({ name, text })
  const prose = ['api', 'deploy', 'design', 'faq', 'install'].map((n) => page(`${n}.md`, `# ${n}\n`))
  const samples = [page('intro.md', '---\ntags: [a]\n---\nIntro\n'), ...prose]
  const found = rankFolders([{ path: 'docs', md: samples.map((s) => s.name), samples }], null)
  assert.equal(found.find((s) => s.path === 'docs')?.todos, 1, 'the scan still offers it')
  assert.equal(connectFolderFor(null, '/r', found), '.dandori/todos')
  // A large to-do folder is read only in part: its share is of the files read.
  assert.equal(connectFolderFor(null, '/r', [suggestion('.dandori/todos', 0, 0), { ...suggestion('todos', 40, 12), sampled: 12 }]), 'todos')
  // A folder Dandori wrote to is its own, whatever else lies in it.
  assert.equal(connectFolderFor(null, '/r', [{ ...suggestion('notes', 9, 2), own: 2 }]), 'notes')
})

test('needs you: an agent whose terminal is gone is not counted in the tab or listed under it', () => {
  const stale = new Set(['gone'])
  const dead = todo({ id: 'a', title: 'Dead wait', status: 'doing', sessions: [session({ state: 'waiting', terminalId: 'gone' })] })
  assert.ok(tabsHtml([dead], 'active').includes('tab-needs'), 'counted while its terminal is there')
  assert.ok(!tabsHtml([dead], 'active', stale).includes('tab-needs'))
  const list = (current: 'needs' | 'active') => listHtml([dead], current, '', 'any', {}, true, new Map(), {}, false, [dead], null, NOW, null, new Map(), null, { working: {} as never, stale })
  assert.ok(list('needs').includes('Nothing needs you'))
  assert.ok(list('active').includes('Dead wait'), 'the other tabs still list it')
  // A live agent on the same to-do still needs you.
  const both = todo({ ...dead, sessions: [...dead.sessions, session({ state: 'blocked', terminalId: 'here' })] })
  assert.match(tabsHtml([both], 'active', stale), />Needs you<span class="n">1</)
})

test('colour swatches say which colour is selected', () => {
  const html = paletteHtml('auth', 'teal')
  assert.match(html, /data-value="teal" aria-label="teal" title="teal" aria-pressed="true"/)
  assert.equal([...html.matchAll(/aria-pressed="true"/g)].length, 1)
  assert.equal([...html.matchAll(/aria-pressed="false"/g)].length, TAG_COLORS.length - 1)
})

test('spentText/spentHtml show tokens beside agent time (outside overrun warning), evidenceHtml renders diff and PR states, and createdBy shows in dates and Backlog/Ready rows', () => {
  assert.equal(spentText(80 * 60_000, 60, 48_000), 'Agent time 1h 20m, over the 1h estimate · ~48k tokens')
  assert.equal(spentText(0, null, 12_000), '~12k tokens')
  const overrun = spentHtml(80 * 60_000, 60, true, 48_000)
  assert.match(overrun, /<span class="effort-over">[^]*<\/span><span class="effort-tokens"> · ~48k tokens<\/span>/)
  assert.equal(evidenceHtml('a', null), '')
  const checkBtn = evidenceHtml('a', { files: 2, added: 10, removed: 3, untracked: 1, dirty: true, branch: 'feat/x', base: 'main', pr: null, prChecked: false, checkedAt: 1 })
  assert.ok(checkBtn.includes('2 files changed (+10 / −3), 1 new') && checkBtn.includes('data-action="evidence-pr"'))
  const withPr = evidenceHtml('a', { files: 2, added: 10, removed: 3, untracked: 0, dirty: false, branch: 'feat/x', base: 'main', pr: { number: 7, url: 'https://github.com/a/b/pull/7', state: 'OPEN', isDraft: true }, prChecked: true, checkedAt: 1 })
  assert.ok(withPr.includes('PR #7 · Draft') && withPr.includes('https://github.com/a/b/pull/7'))
  const filed = todo({ id: 'f1', status: 'ready', createdBy: 'claude' })
  assert.match(detailsDatesHtml(filed, NOW), /Created.*by Claude/)
  assert.ok(listHtml([filed], 'active', '', 'any', {}).includes('from Claude'))
  assert.ok(!listHtml([{ ...filed, status: 'doing' }], 'active', '', 'any', {}).includes('from Claude'))
})

test('project and waiting list groups emit data-group and stable non-positional heading IDs', () => {
  const alpha = todo({ id: 'a', project: 'Alpha' })
  const beta = todo({ id: 'b', project: 'Beta' })
  const both = listHtml([alpha, beta], 'all', '', 'any', {}, true, new Map(), {}, false, [alpha, beta], null, NOW, null, new Map(), null, undefined, true)
  const onlyBeta = listHtml([beta], 'all', '', 'any', {}, true, new Map(), {}, false, [beta], null, NOW, null, new Map(), null, undefined, true)
  const betaId = `group-proj-${encodeURIComponent('proj:beta')}`
  assert.ok(both.includes(`id="${betaId}"`) && both.includes(`aria-labelledby="${betaId}" data-group="proj:beta"`), both)
  assert.ok(onlyBeta.includes(`id="${betaId}"`) && onlyBeta.includes(`aria-labelledby="${betaId}" data-group="proj:beta"`), onlyBeta)
  assert.ok(!/id="group-proj-\d+"/.test(both), 'no positional project heading ids')

  const waiting = todo({ id: 'w', wait: { for: 'Sam' } })
  const waitHtml = listHtml([waiting], 'waiting', '', 'any', {}, true, new Map(), {}, false, [waiting], null, NOW)
  assert.ok(waitHtml.includes('aria-labelledby="group-wait-for" data-group="wait-for"'), waitHtml)
})

test('cardHtml preserves $` and $$ sequences in waiting todo ids without String.replace expansion', () => {
  const tricky = todo({ id: 'a$`b$$c', title: 'Waiter', wait: { for: 'Sam' } })
  const html = boardHtml([tricky], '', 'any', {}, true, new Map(), {}, [tricky], NOW)
  assert.ok(html.includes('aria-describedby="card-wait-a$`b$$c"'), html)
  assert.ok(html.includes('class="row-wait" id="card-wait-a$`b$$c"'), html)
  assert.ok(!html.includes('<span b'), html)
})

test('multi-select listbox menus emit aria-multiselectable="true" while single-select listboxes and menus omit it', () => {
  const sortList = sortMenuHtml('manual', true, 0, 'status')
  assert.match(sortList, /<div class="menu-list"[^>]*role="listbox" aria-multiselectable="true"/)
  const t = todo({ id: 't1', tags: ['bug'], doneBy: 'claude' })
  const termsList = termMenuHtml([t], 'all', '@claude #bug', true, 0)
  assert.match(termsList, /<div class="menu-list"[^>]*role="listbox" aria-multiselectable="true"/)

  const sortBoard = sortMenuHtml('manual', true, 0)
  assert.ok(!sortBoard.includes('aria-multiselectable'), 'board sort has no group toggles')
  const scope = scopePickerHtml([t], 'all', true, 0)
  assert.ok(!scope.includes('aria-multiselectable'), 'scope picker is single-select')
  const cmdMenu = menuListHtml('more', [{ value: 'a', label: 'A', on: true }], '', 0, '', 'More', '', 'menu')
  assert.ok(!cmdMenu.includes('aria-multiselectable'), 'role="menu" omits aria-multiselectable')
})

test('audit pass 1: combobox triggers include selected values, copy/send buttons keep visible text first, and details always renders h1', () => {
  const t = todo({ id: 'a', title: 'Ship', tags: ['ui'], links: ['https://github.com/acme/web/issues/9'], sessions: [session({})] })
  assert.match(scopePickerHtml([t], 'all'), /aria-label="Focus: All work"/)
  assert.match(priorityMenuHtml([t], 'active', 'high', false, -1), /aria-label="Priority filter: High"/)
  assert.match(termMenuHtml([t], 'active', '#ui', false, -1), /aria-label="Agent and label filter: #ui"/)
  assert.match(sortMenuHtml('due', false, -1), /aria-label="Sort: Due date"/)
  assert.match(connectPageHtml(connectView({ repo: null }), ''), /aria-label="Repo: Choose a repo"/)
  assert.match(connectPageHtml(connectView({ repo: '/r/web' }), ''), /aria-label="Repo: web"/)

  const agentHtml = detailsAgentHtml(t, panel({ agent: 'claude', menu: { name: 'send-session', active: -1 }, copied: 'ok' }), 0)
  assert.match(agentHtml, /aria-label="Agent: Claude"/)
  assert.match(agentHtml, /aria-label="Workspace: web · feat\/login"/)
  assert.match(agentHtml, /aria-label="Send to running agent"/)
  assert.match(agentHtml, /data-action="copy-handoff"[^>]*aria-label="Copy for agent/)
  assert.match(agentHtml, /data-action="session-open"[^>]*aria-label="Open Claude in web"/)
  assert.match(agentHtml, /data-action="stop-ask"[^>]*aria-label="Stop Claude in web"/)

  assert.match(detailsHtml(t, 'panel'), /<h1 id="d-heading" class="sr-only">Ship<\/h1>/)
  assert.match(detailsHtml(t, 'board'), /<h1 id="d-heading" class="sr-only">Ship<\/h1>/)

  assert.match(detailsLinksHtml(t), /data-action="link-remove"[^>]*aria-label="Remove link acme\/web#9"/)
  assert.match(detailsLabelsHtml(t, {}, 'ui'), /class="label-name"[^>]*aria-expanded="true" aria-label="ui, change colour"/)
  assert.match(detailsLabelsHtml(t, {}, null), /class="label-name"[^>]*aria-expanded="false" aria-label="ui, change colour"/)
  assert.match(markdownViewHtml('description', '- [ ] Ship **dark** mode', true), /data-action="promote-item"[^>]*aria-label="Turn into sub-issue: Ship dark mode"/)

  const sErr = settingsHtml({ notes: true, projects: 0, folderError: { typed: '../bad', why: 'Must stay inside the repo.' }, data: { open: true, error: 'Bad file.' }, agentsOpen: true, agents: ['claude'] }, '')
  assert.match(sErr, /id="s-folder"[^>]*aria-describedby="s-folder-error s-folder-hint" aria-invalid="true"/)
  assert.match(sErr, /<p id="s-folder-error" class="error" role="alert">Must stay inside the repo\.<\/p>/)
  assert.match(sErr, /id="s-restore"[^>]*aria-invalid="true" aria-describedby="s-restore-error"/)
  assert.match(sErr, /<p id="s-restore-error" class="setting-hint setting-note is-error" role="alert">Bad file\.<\/p>/)
  assert.match(sErr, /class="pick-chip"[^>]*data-value="claude" aria-pressed="true"[^>]*><svg[^>]*>.*<\/svg>Claude<\/button>/)
  assert.match(sErr, /class="pick-chip"[^>]*data-value="codex" aria-pressed="false">Codex<\/button>/)

  const pErr = projectRowsHtml({
    projects: [{ name: 'Web', color: 'blue', repo: null, folder: null, createdAt: 0, open: 0, total: 0, sync: null }],
    menu: null,
    renaming: null,
    palette: null,
    confirming: null,
    folderErrors: { Web: { typed: 'bad', why: 'Not an absolute path.' } }
  })
  assert.match(pErr, /class="proj-path"[^>]*aria-invalid="true" aria-describedby="proj-path-error-menu-web"/)
  assert.match(pErr, /<p id="proj-path-error-menu-web" class="error proj-code-error" role="alert">Not an absolute path\.<\/p>/)

  assert.match(dueMenuHtml([t], 'active', 'overdue', false, -1), /aria-label="Due date filter: Overdue"/)
  assert.match(dueMenuHtml([t], 'active', 'any', false, -1), /aria-label="Due date filter: Any due date"/)
  const web = { name: 'Web', color: 'teal' as const, repo: '/r/web', folder: 'agent/todos', createdAt: 0, open: 0, total: 0, sync: { ...sync('ok', [{ file: 'plan.md', error: 'no title' }]), imports: [{ file: 'todo.txt', tasks: 2 }] } }
  const statusOpen = projectStatusHtml(web, { open: true, running: [], active: null, sending: false, copied: null, note: null })
  assert.match(statusOpen, /aria-label="Import todo\.txt"/)
  assert.match(statusOpen, /aria-label="Send to agent: conversion brief"/)
  assert.match(statusOpen, /data-action="copy-convert"[^>]*aria-label="Copy brief for an agent"/)
})

test('audit pass 1: panel/board HTML hints & scratchpad search icon, notes perf & toolbar classes, shared icons', async () => {
  const panelHtml = await readFile('src/ui/panel.html', 'utf8')
  const boardPage = await readFile('src/ui/board.html', 'utf8')
  for (const html of [panelHtml, boardPage]) {
    assert.match(html, /<input id="add"[^>]*aria-describedby="add-hint"/)
    assert.match(html, /<kbd id="add-hint" class="hint">/)
  }
  assert.match(panelHtml, /<div id="notes-search-row" class="notes-search" hidden>\s*<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4\.5" \/><path d="m10\.5 10\.5 3 3" \/><\/svg>\s*<input id="notes-search"/)

  const notesCode = await readFile('src/ui/notes.ts', 'utf8')
  assert.ok(!notesCode.includes("document.body.style.setProperty('--notes-split'"), '--notes-split scoped to pane')
  assert.match(notesCode, /pane\.style\.setProperty\('--notes-split'/)
  assert.match(notesCode, /requestAnimationFrame\(/)
  assert.match(notesCode, /function patchNotesList\(/)
  assert.ok(!notesCode.includes('pane.animate(height'), 'fold uses compositor-only glide, not height animation')

  const notesView = await readFile('src/ui/notes-view.ts', 'utf8')
  assert.match(notesView, /const EXACT_FORMAT = new Intl\.DateTimeFormat/)
  assert.match(notesView, /class="text-btn note-action"[^>]*data-note-action="copy"/)
  assert.match(notesView, /class="text-btn note-action danger"[^>]*data-note-action="delete"/)

  for (const key of ['close', 'chevronLeft', 'chevronRight', 'chevronDown', 'plus', 'trash', 'search', 'subIssue', 'arrowUp', 'check'] as const) {
    assert.match(MARK[key], /^<svg viewBox="0 0 16 16" aria-hidden="true">/, key)
  }
})

test('rowActionItems and rowActionsHtml emit optional Move up / Move down before Duplicate without changing default callers', () => {
  const t = todo({ id: 'a', status: 'ready', priority: 'high' })
  const base = rowActionItems(t).map((i) => i.value)
  assert.ok(!base.includes('move:up') && !base.includes('move:down'))
  assert.deepEqual(base.slice(-3), ['duplicate', 'markdown', 'delete'])
  assert.deepEqual(rowActionItems(t, 0, {}).map((i) => i.value), base)
  assert.deepEqual(rowActionItems(t, 0, { up: false, down: false }).map((i) => i.value), base)

  const both = rowActionItems(t, 0, { up: true, down: true })
  const dupAt = both.findIndex((i) => i.value === 'duplicate')
  assert.deepEqual(both.slice(dupAt - 2, dupAt), [
    { value: 'move:up', label: 'Move up', group: 'Reorder', mark: MARK.sortNewest },
    { value: 'move:down', label: 'Move down', group: 'Reorder', mark: MARK.sortOldest }
  ])
  assert.deepEqual(both.map((i) => i.value).slice(-3), ['duplicate', 'markdown', 'delete'])

  const upOnly = rowActionItems(t, 0, { up: true, down: false }).map((i) => i.value)
  assert.ok(upOnly.includes('move:up') && !upOnly.includes('move:down'))
  assert.equal(upOnly[upOnly.indexOf('duplicate') - 1], 'move:up')

  const downOnly = rowActionItems(t, 0, { up: false, down: true }).map((i) => i.value)
  assert.ok(!downOnly.includes('move:up') && downOnly.includes('move:down'))
  assert.equal(downOnly[downOnly.indexOf('duplicate') - 1], 'move:down')

  const html = rowActionsHtml(t, { name: 'row:a', active: 0 }, { up: true, down: true })
  assert.match(html, /<div class="menu-group" role="presentation">Reorder<\/div>/)
  assert.ok(picks(html).includes('row:a:move:up') && picks(html).includes('row:a:move:down'))
})

test('listHtml and boardHtml show Move up / Move down in row actions only for manually ordered status peers', () => {
  const moveValues = (html: string, id: string): string[] =>
    picks(html)
      .filter((p) => p.startsWith(`row:${id}:move:`))
      .map((p) => p.slice(`row:${id}:`.length))

  const rows = [
    todo({ id: 'a', order: 0, status: 'ready', project: 'Web' }),
    todo({ id: 'b', order: 1, status: 'ready', project: 'Web' }),
    todo({ id: 'c', order: 2, status: 'ready', project: 'Web' }),
    todo({ id: 'solo', order: 0, status: 'doing', project: 'Web' })
  ]
  const listMenu = (id: string, narrow: Parameters<typeof listHtml>[3] = 'any', byProject = false) =>
    moveValues(listHtml(rows, 'active', '', narrow, {}, true, new Map(), {}, false, rows, null, 0, { name: `row:${id}`, active: 0 }, new Map(), null, undefined, byProject), id)

  assert.deepEqual(listMenu('a'), ['move:down'], 'first row moves down only')
  assert.deepEqual(listMenu('b'), ['move:up', 'move:down'], 'middle row moves both ways')
  assert.deepEqual(listMenu('c'), ['move:up'], 'last row moves up only')
  assert.deepEqual(listMenu('solo'), [], 'single row in group has no reorder actions')
  assert.deepEqual(listMenu('b', { priority: 'any', due: 'any', sort: 'priority' }), [], 'non-manual sort omits reorder actions')
  assert.deepEqual(listMenu('b', 'any', true), [], 'byProject grouping omits reorder actions')

  const waiting = [
    todo({ id: 'w1', order: 0, status: 'ready', wait: { for: 'Alice' } }),
    todo({ id: 'w2', order: 1, status: 'ready', wait: { for: 'Bob' } })
  ]
  assert.deepEqual(
    moveValues(listHtml(waiting, 'waiting', '', 'any', {}, true, new Map(), {}, false, waiting, null, 0, { name: 'row:w1', active: 0 }), 'w1'),
    [],
    'Waiting tab omits reorder actions'
  )

  const leavingList = [
    todo({ id: 'a', order: 0, status: 'done', doneAt: 1 }),
    todo({ id: 'b', order: 1, status: 'ready' }),
    todo({ id: 'c', order: 2, status: 'ready' })
  ]
  const leaving = new Map([['a', { status: 'ready' as const, order: 0 }]])
  assert.deepEqual(
    moveValues(listHtml(leavingList, 'active', '', 'any', {}, true, leaving, {}, false, leavingList, null, 0, { name: 'row:b', active: 0 }), 'b'),
    ['move:down'],
    'leaving peer is ignored when computing move bounds'
  )
  assert.deepEqual(
    moveValues(listHtml(leavingList, 'active', '', 'any', {}, true, leaving, {}, false, leavingList, null, 0, { name: 'row:a', active: 0 }), 'a'),
    [],
    'leaving row itself gets no reorder actions'
  )

  const nestedTodos = [
    todo({ id: 'p1', order: 0, status: 'doing' }),
    todo({ id: 'c1', order: 0, status: 'ready', parentId: 'p1' }),
    todo({ id: 'c2', order: 1, status: 'doing', parentId: 'p1' }),
    todo({ id: 'c3', order: 2, status: 'ready', parentId: 'p1' }),
    todo({ id: 'p2', order: 1, status: 'doing' }),
    todo({ id: 'd1', order: 0, status: 'ready', parentId: 'p2' })
  ]
  const nestedMenu = (id: string) =>
    moveValues(listHtml(nestedTodos, 'active', '', 'any', {}, true, new Map(), {}, true, nestedTodos, null, 0, { name: `row:${id}`, active: 0 }), id)
  assert.deepEqual(nestedMenu('p1'), ['move:down'], 'top row peers exclude nested children')
  assert.deepEqual(nestedMenu('p2'), ['move:up'])
  assert.deepEqual(nestedMenu('c1'), ['move:down'], 'nested child peers share parentId and status')
  assert.deepEqual(nestedMenu('c2'), [], 'nested child with unique status under parent cannot reorder')
  assert.deepEqual(nestedMenu('c3'), ['move:up'])
  assert.deepEqual(nestedMenu('d1'), [], 'nested child under different parent is not a peer')

  const boardMenu = (id: string, narrow: Parameters<typeof boardHtml>[2] = 'any', list = rows, leave = new Map()) =>
    moveValues(boardHtml(list, '', narrow, {}, true, leave, {}, list, 0, new Map(), undefined, { name: `row:${id}`, active: 0 }), id)
  assert.deepEqual(boardMenu('a'), ['move:down'])
  assert.deepEqual(boardMenu('b'), ['move:up', 'move:down'])
  assert.deepEqual(boardMenu('c'), ['move:up'])
  assert.deepEqual(boardMenu('solo'), [])
  assert.deepEqual(boardMenu('b', { priority: 'any', due: 'any', sort: 'newest' }), [], 'non-manual board sort omits reorder actions')
  assert.deepEqual(boardMenu('b', 'any', leavingList, leaving), ['move:down'], 'board ignores leaving peer')
  assert.deepEqual(boardMenu('a', 'any', leavingList, leaving), [], 'leaving board card gets no reorder actions')
})

test('harden pass 4: project group heading truncates via .group-name with title tooltip (VIEW-02)', () => {
  const longName = 'ProjectWithSixtyUnbrokenCharactersForOverflowHardening123456'
  const items = [todo({ id: 'a', project: longName, status: 'ready' })]
  const html = listHtml(items, 'all', '', 'any', {}, true, new Map(), {}, false, items, null, 0, null, new Map(), null, undefined, true)
  assert.match(html, new RegExp(`<span class="group-name" title="${longName}">${longName}</span><span class="n">0/1</span>`))
})

test('harden pass 4: connectPageHtml shows reposError, Retry + Other folder… on scanError, and Loading… in CONNECT_AGENT (VIEW-03)', () => {
  const repoErr = connectPageHtml(
    connectView({ repo: null, repos: [], reposError: 'Could not list repos.', menu: { name: CONNECT_REPO, active: -1 } }),
    ''
  )
  assert.match(repoErr, /<div class="menu-empty">Could not list repos\.<\/div>/)
  assert.ok(!repoErr.includes('No repos open in Orca'))

  const scanNoFolder = connectPageHtml(connectView({ folder: null, suggestions: null, scanError: 'Scan failed.' }), '')
  assert.match(scanNoFolder, /data-action="connect-retry">Retry<\/button>/)
  assert.match(scanNoFolder, /data-action="menu-pick" data-menu="connect-folder" data-value="\+other">Other folder…<\/button>/)

  const scanWithFolder = connectPageHtml(connectView({ folder: 'agent/todos', suggestions: null, scanError: 'Scan failed.' }), '')
  assert.match(scanWithFolder, /data-action="connect-retry">Retry<\/button>/)
  assert.match(scanWithFolder, /data-action="menu-pick" data-menu="connect-folder" data-value="\+other">Other folder…<\/button>/)

  const loadingAgents = connectPageHtml(connectView({ running: null, menu: { name: CONNECT_AGENT, active: 0 } }), '')
  assert.match(loadingAgents, /data-menu="connect-agent"[\s\S]*Loading…/)
  const loadedAgents = connectPageHtml(connectView({ running: [], menu: { name: CONNECT_AGENT, active: 0 } }), '')
  assert.ok(!loadedAgents.includes('Loading…'))
})

test('harden pass 4: parseTagInput splits on Persian, Japanese, and fullwidth CJK commas (VIEW-04)', () => {
  assert.deepEqual(parseTagInput('فوری،مهم، #فوری'), ['فوری', 'مهم'])
  assert.deepEqual(parseTagInput('バグ、UI、設計'), ['バグ', 'ui', '設計'])
  assert.deepEqual(parseTagInput('前端，后端，#测试'), ['前端', '后端', '测试'])
  assert.deepEqual(parseTagInput('#Backend, urgent  #backend'), ['backend', 'urgent'])
})

test('harden pass 4: non-ASCII label has-caps, label/footer titles, and isolated ref in queueHtml (VIEW-05)', () => {
  for (const tag of ['設計', 'فوری', '🚀launch', 'café']) {
    assert.match(labelHtml(tag, {}), /^<span class="label has-caps" /, tag)
  }
  assert.match(labelHtml('backend', {}), /^<span class="label" data-color="[^"]+" title="backend">backend<\/span>$/)
  assert.match(labelHtml('a<b>', {}), /title="a&lt;b&gt;"/)

  const rtl = todo({ id: 'q1', ref: 'WEB-9', title: 'رفع خطا' })
  const qHtml = queueHtml({ on: false, why: null, limit: 2, started: 0, items: [{ id: 'q1', agent: 'claude' }], active: [], after: [] }, [rtl])
  assert.match(qHtml, /<span class="queue-name" title="WEB-9 رفع خطا"><span class="dn-ref">WEB-9<\/span> رفع خطا<\/span>/)

  const fHtml = footHtml({ done: 2, clearing: false, snoozed: 1 })
  assert.match(fHtml, /<span class="muted" title="2 done · 1 snoozed">2 done · 1 snoozed<\/span>/)
})

test('harden pass 4: activityHtml failed state renders inline Retry button (VIEW-07)', () => {
  const html = activityHtml([], 0, true)
  assert.match(html, /Could not read the activity\./)
  assert.match(html, /<button class="text-btn" type="button" data-action="activity-retry">Retry<\/button>/)
})

test('harden pass 4: Details Send menu renders runningError + Retry instead of No agents running (VIEW-08)', () => {
  const t = todo({ id: 's1' })
  const html = detailsAgentHtml(t, panel({ running: [], runningError: 'Agents unavailable.', menu: { name: 'send-session', active: -1 } }), 0)
  assert.match(html, /<div class="menu-empty">Agents unavailable\.<\/div>/)
  assert.match(html, /<button class="text-btn" type="button" data-action="send-retry">Retry<\/button>/)
  assert.ok(!html.includes('No agents running'))
})

test('harden pass 4: listHtml and boardHintHtml zero-match search include Clear search button (VIEW-09)', () => {
  const items = [todo({ id: 'a', title: 'Fix login' })]
  const lHtml = listHtml(items, 'active', 'zzz', 'any', {})
  assert.match(lHtml, /Nothing matches “zzz”\./)
  assert.match(lHtml, /<button class="text-btn" type="button" data-action="clear-search">Clear search<\/button>/)

  const bHtml = boardHintHtml(items, 'zzz', 'any')
  assert.match(bHtml, /Nothing matches “zzz”\./)
  assert.match(bHtml, /<button class="text-btn" type="button" data-action="clear-search">Clear search<\/button>/)
})

test('harden pass 4: busy flags disable and label duplicate, queue, run-stop, session stop, and make-list buttons (VIEW-10)', () => {
  const t = todo({
    id: 'b1',
    status: 'doing',
    sessions: [
      { agent: 'claude', terminalId: 'term-1', sessionId: null, workspaceId: 'ws1', workspace: 'web', branch: null, at: 0, startedAt: 0, state: 'working' }
    ]
  })

  const dupIdle = detailsHtml(t, 'panel')
  assert.match(dupIdle, /data-action="duplicate" data-id="b1">[^]*Duplicate<\/button>/)
  assert.ok(!/data-action="duplicate"[^>]*disabled/.test(dupIdle))
  const dupBusy = detailsHtml(t, 'panel', null, true)
  assert.match(dupBusy, /data-action="duplicate" data-id="b1" disabled aria-disabled="true">[^]*Duplicating…<\/button>/)

  const q = { on: false, why: null, limit: 2, started: 0, items: [{ id: 'b1', agent: 'claude' as const }], active: [], after: [] }
  assert.match(queueHtml(q, [t]), /data-action="queue-start"[^>]*>[^]*Start<\/button>/)
  assert.match(queueHtml(q, [t], () => false, null, 'start'), /data-action="queue-start"[^>]*disabled aria-disabled="true">[^]*Starting…<\/button>/)
  assert.match(queueHtml({ ...q, on: true }, [t], () => false, null, 'pause'), /data-action="queue-pause" disabled aria-disabled="true">[^]*Pausing…<\/button>/)

  const runOn = { state: 'on' as const, agent: 'claude' as const, workspaceId: 'ws1', workspace: 'web', started: 1, limit: 3, step: { id: 'c1', ref: 'WEB-2' }, why: null, at: 0 }
  const runIdle = detailsAgentHtml(t, panel({ run: { reports: true, busy: false, open: 1, view: runOn, confirming: null } }), 0)
  assert.match(runIdle, /data-action="run-stop" data-id="b1">Stop<\/button>/)
  const runBusy = detailsAgentHtml(t, panel({ run: { reports: true, busy: false, stopping: true, open: 1, view: runOn, confirming: null } }), 0)
  assert.match(runBusy, /data-action="run-stop" data-id="b1" disabled aria-disabled="true">Stopping…<\/button>/)

  const stopBusy = detailsAgentHtml(t, panel({ stopAsked: 'term-1', stopping: 'term-1' }), 0)
  assert.match(stopBusy, /data-action="stop-ask"[^>]*disabled aria-disabled="true">Stopping…<\/button>/)
  assert.match(stopBusy, /data-action="stop-confirm"[^>]*disabled aria-disabled="true">Stopping…<\/button>/)

  const web = {
    name: 'Web',
    color: 'teal' as const,
    repo: '/r/web',
    folder: 'agent/todos',
    createdAt: 0,
    open: 1,
    total: 1,
    sync: sync('ok', [{ file: 'todo-list.md', error: 'checklist', tasks: 3 }])
  }
  const listIdle = projectStatusHtml(web, { open: true, running: [], active: null, sending: false, copied: null, note: null })
  assert.match(listIdle, /data-action="make-list"[^>]*>Use as list<\/button>/)
  const listBusy = projectStatusHtml(web, { open: true, running: [], active: null, sending: false, makingList: 'todo-list.md', copied: null, note: null })
  assert.match(listBusy, /data-action="make-list"[^>]*disabled aria-disabled="true">Converting…<\/button>/)
})

test('polish pass 5: Settings Export button shows Saving… and aria-disabled="true" while exporting (VIEWS-01)', () => {
  const idle = settingsHtml({ notes: true, projects: 0 }, '')
  assert.match(idle, /<button class="setting setting-link" type="button" data-action="data-export">[\s\S]*?<span class="setting-value">Save file<\/span>/)
  assert.ok(!/data-action="data-export"[^>]*aria-disabled/.test(idle))

  const exporting = settingsHtml({ notes: true, projects: 0, data: { exporting: true } }, '')
  assert.match(exporting, /<button class="setting setting-link" type="button" data-action="data-export" aria-disabled="true">[\s\S]*?<span class="setting-value">Saving…<\/span>/)
})

test('polish pass 5: panel.html and board.html wire confirm-dialog aria-describedby and align #add/#search aria-labels (VIEWS-03)', async () => {
  for (const page of ['src/ui/panel.html', 'src/ui/board.html']) {
    const html = await readFile(page, 'utf8')
    assert.match(html, /<dialog id="confirm-dialog"[^>]*aria-labelledby="confirm-title"[^>]*aria-describedby="confirm-body"/, page)
    assert.match(html, /<input id="add"[^>]*placeholder="Add a to-do"[^>]*aria-label="Add a to-do"/, page)
    assert.match(html, /<input id="search"[^>]*placeholder="Search to-dos"[^>]*aria-label="Search to-dos"/, page)
  }
})

test('polish pass 5: shortDate, ago >=30d fallback, and waitWhen use day-first D Mon (and D Mon YYYY across years) (VIEWS-05)', () => {
  const jan5 = new Date(2026, 0, 5, 9, 0).getTime()
  const dec25 = new Date(2026, 11, 25, 12, 0).getTime()
  const nov3Prev = new Date(2025, 10, 3, 9, 0).getTime()
  const jan5Next = new Date(2027, 0, 5, 9, 0).toISOString()

  assert.equal(shortDate(dec25), '25 Dec')
  assert.equal(shortDate(jan5, dec25), '5 Jan')
  assert.equal(shortDate(nov3Prev, dec25), '3 Nov 2025')
  assert.equal(ago(jan5, dec25), '5 Jan')
  assert.equal(ago(nov3Prev, dec25), '3 Nov 2025')
  assert.equal(waitWhen(jan5Next, dec25), '5 Jan 2027 09:00')
})
