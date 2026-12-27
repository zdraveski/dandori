import { readUiApp, readUiCss } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { TODAY_VIEW, VIEW_NAME_MAX, type SavedView, type ViewFilters } from '../views'
import { GUIDE_SECTIONS } from './guide'
import { oneAtATime, updatedFilters, viewItems, viewNoteHtml, viewsMenuHtml } from './views-view'

const now: ViewFilters = { filter: 'all', scope: 'all', priority: 'high', due: 'any', sort: 'manual', query: '' }
const mine: SavedView = { id: 'v1', name: 'My <b>', ...now }
const values = (views: SavedView[], current: ViewFilters, applied = ''): string[] => viewItems(views, current, applied, false).map((i) => i.value)

test('the menu lists Today, then your views, then what you can do; Today has no rename or delete', () => {
  assert.deepEqual(values([mine], now), ['view:today', 'view:v1', 'save'])
  assert.deepEqual(values([mine], now, TODAY_VIEW.id), ['view:today', 'view:v1', 'save'])
  assert.deepEqual(values([mine], now, 'v1'), ['view:today', 'view:v1', 'save', 'rename', 'delete'])
  // Changed since it was applied: the view stays as saved until you say so.
  assert.deepEqual(values([mine], { ...now, priority: 'low' }, 'v1'), ['view:today', 'view:v1', 'save', 'update', 'rename', 'delete'])
  assert.deepEqual(values([mine], now, 'gone'), ['view:today', 'view:v1', 'save'])
})

test('the button names the view in effect and is lit for it; names are escaped', () => {
  const on = viewsMenuHtml([mine], now, '', false, false, -1)
  assert.ok(on.includes('aria-label="Views: My &lt;b&gt;"') && on.includes('menu views-menu is-on'), on)
  const off = viewsMenuHtml([mine], { ...now, priority: 'low' }, '', false, false, -1)
  assert.ok(off.includes('aria-label="Views"') && !off.includes('is-on'), off)
  const open = viewsMenuHtml([mine], now, 'v1', false, true, 0)
  assert.ok(open.includes('My &lt;b&gt;') && !open.includes('<b>'), open)
  assert.ok(open.includes('aria-selected="true" data-action="menu-pick" data-menu="views" data-value="view:v1"'), open)
})

test('the note asks for a name, offers Undo, or says what is gone', () => {
  assert.equal(viewNoteHtml(null), '')
  const ask = viewNoteHtml({ kind: 'name', id: '', name: 'a"b' })
  assert.ok(ask.includes('id="view-name"') && ask.includes(`maxlength="${VIEW_NAME_MAX}"`) && ask.includes('aria-label="View name"') && ask.includes('value="a&quot;b"'), ask)
  assert.ok(ask.includes('data-action="view-name-save"') && ask.includes('data-action="view-note-close"'))
  const gone = viewNoteHtml({ kind: 'text', text: 'Project <x> is gone.' })
  assert.ok(gone.includes('Project &lt;x&gt; is gone.') && gone.includes('view-note-close'), gone)
  const undo = viewNoteHtml({ kind: 'deleted', view: mine, index: 0 })
  assert.ok(undo.includes('data-action="view-undo"') && undo.includes('My &lt;b&gt;'), undo)
})

// No harness starts the app (it needs a whole page), so how it uses these is checked in its source.
const source = (): Promise<string> => readUiApp()
const between = (text: string, from: string, to: string): string => text.slice(text.indexOf(from), text.indexOf(to))

test('what is typed in the name box stays in the field: the note is not rewritten, so no redraw swaps the input', async () => {
  const app = await source()
  assert.ok(!/viewNote\.name\s*=[^=]/.test(app), 'typed text is copied into the note')
  assert.ok(!app.includes("viewNoteBox.addEventListener('input'"), 'the box has no input listener')
  assert.match(between(app, 'function saveViewName(', 'function undoViewDelete('), /const name = field\.value\.trim\(\)/)
})

test('a view applied before the followed workspace is listed keeps its filters, and is counted once it is', async () => {
  const app = await source()
  const apply = between(app, 'function applyView(', 'function saveViewName(')
  assert.match(apply, /const say = \(\): void => \{\s*const count = visibleTodos\(scoped\(\), getFilter\(\), getQuery\(\), narrow\(\)\)\.length/)
  assert.match(apply, /followSay = getUi\(\)\.follow && \(focusKey === undefined \|\| getFollowedKey\(\) !== focusKey\) \? say : null\s*loadFollow\(\)/)
  assert.match(apply, /if \(!followSay\) say\(\)/)
  const follow = between(app, 'function loadFollow(', 'function watchAgents(')
  assert.match(follow, /const say = viewsCtrl\.takeFollowSay\(\)/)
  assert.match(app, /takeFollowSay: \(\) => \{\s*const say = followSay\s*followSay = null\s*return say/)
  assert.match(follow, /if \(!say && scopeNow\(\) !== before\) \{\s*priority = 'any'\s*due = 'any'/)
  assert.match(follow, /render\(\)\s*say\?\.\(\)/)
  // A focus picked meanwhile, here or in the other view, gives the wait up.
  assert.match(app, /clearFollowSay\(\)\s*saveUi\(pickScope\(value\)\)/)
  assert.match(app, /if \(moved\) \{\s*viewsCtrl\.clearFollowSay\(\)\s*loadFollow\(\)/)
})

test('Update from the board keeps the view’s own status tab', async () => {
  const board: ViewFilters = { ...now, filter: 'all', priority: 'low' }
  const waiting: SavedView = { ...mine, filter: 'waiting' }
  assert.deepEqual(updatedFilters(waiting, board, true), { ...board, filter: 'waiting' })
  assert.deepEqual(updatedFilters(waiting, board, false), board)
  assert.match(await source(), /request\('views\.save', \{ id: mine\.id, \.\.\.updatedFilters\(mine, viewNow\(\), isBoard\(\)\) \}\)/)
})

test('a second save while one is on its way is dropped; after it, done or refused, the next is sent', async () => {
  const once = oneAtATime()
  let sent = 0
  let finish = (): void => {}
  const send = (): Promise<void> => {
    sent++
    return new Promise<void>((resolve) => (finish = resolve))
  }
  const first = once(send)
  assert.equal(once(send), null)
  assert.equal(sent, 1)
  finish()
  await first
  await assert.rejects(once(() => Promise.reject(new Error('refused')))!, /refused/)
  assert.ok(once(send))
  assert.equal(sent, 2)
  finish()
  assert.match(between(await source(), 'function saveViewName(', 'function undoViewDelete('), /const request = sendName\(\(\) =>[^\n]*\n\s*if \(!request\) return/)
})

test('the filter line wraps its menus rather than clipping them, and the Guide names saved views', async () => {
  const css = await readUiCss()
  const rule = between(css, '.toolbar .priority-menu {', '.toolbar:has(')
  assert.match(rule, /flex-wrap: wrap;/)
  assert.match(rule, /justify-content: flex-end;/)
  // Narrow: a list beside its own button would run off the panel, so it opens from the line's right edge.
  assert.match(rule, /@media \(max-width: 360px\) \{[^@]*\.toolbar \.priority-menu \{\s*position: relative;/)
  assert.match(rule, /\.toolbar \.priority-menu \.menu \{\s*position: static;/)
  assert.match(rule, /\.toolbar \.priority-menu \.menu-list \{\s*right: 0;\s*left: auto;\s*max-width: min\(260px, calc\(100vw - 28px\)\);/)
  assert.ok(GUIDE_SECTIONS.find((s) => s.id === 'quick-add')!.items.some((item) => item.startsWith('**Views**') && item.includes('**Today**')))
})

test('both surfaces hold the note, the app wires the menu and the storage change, and forced colours mark the button', async () => {
  for (const page of ['panel', 'board']) assert.ok((await readFile(`src/ui/${page}.html`, 'utf8')).includes('<div id="view-note" class="filter-note view-note" hidden></div>'), page)
  const app = await readUiApp()
  const of = app.slice(app.indexOf('function menuOf('), app.indexOf('// Project suggestions, narrowed by what is typed.'))
  assert.ok(of.includes("name === 'views') return viewsCtrl.menuItems()"))
  assert.ok(app.includes("menuItems: () => ({ items: viewItems("))
  assert.match(app, /if \(key === VIEWS_KEY\) void loadViews\(\)/)
  assert.match(app, /event\.key === 'Escape' && !event\.isComposing\) closeViewNote\(\)/)
  const css = await readUiCss()
  assert.match(css, /@media \(forced-colors: active\) \{[^@]*\.views-menu\.is-on \.menu-button/)
})
