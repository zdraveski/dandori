import { readUiApp, readUiCss } from './test-css'
// The panel's UI findings: room for the to-dos, one line of tabs, details that start short, messages that wrap, counts that say
// what they count.
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Session, Todo } from '../model'
import { snippetOf } from './notes-search'
import { bareScope, boardHtml, detailsHtml, listHtml, menuListHtml, projectRowsHtml, scopeItems, settingsHtml, summaryHtml } from './view'

const todo = (id: string, patch: Partial<Todo> = {}): Todo => ({
  id, ref: '', parentId: null, title: `T ${id}`, status: 'ready', priority: null, tags: [], project: null,
  description: '', notes: '', links: [], sessions: [], order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...patch
}) as Todo
const source = (name: string): Promise<string> => (name === './app.ts' || name === 'app.ts') ? readUiApp() : readFile(`src/ui/${name}`, 'utf8').then((text) => text.replace(/\r/g, ''))

test('a short panel keeps about three rows: the list has a floor, the sections give way first and the counts line goes', async () => {
  const css = await readUiCss()
  assert.match(css, /\.mode-panel #list-view > #list \{\s*flex: 1 1 0;\s*min-height: 180px;/)
  assert.match(css, /\.mode-panel #list-view > \.sections \{\s*flex: 0 1 auto;\s*min-height: 30px;/)
  assert.match(css, /@media \(max-height: 560px\) \{[^@]*\.summary-line[^@]*display: none;/)
})

test('a narrow panel keeps the five tabs on one line, and Select beside the menus', async () => {
  const css = await readUiCss()
  assert.match(css, /\.toolbar > \.tabs:not\(\[hidden\]\) \{\s*flex: 1 0 100%;\s*flex-wrap: wrap;/)
})

test('unset Repeat and Waiting on sit behind one disclosure', () => {
  const html = detailsHtml(todo('a'), 'panel')
  assert.match(html, /<details class="d-more" id="d-more"><summary>Repeat and waiting<\/summary>\s*<div class="prop prop-top" id="d-repeat-row">/)
  assert.match(html, /id="d-wait-clear"[^>]*>Clear wait<\/button>\s*<\/div><\/div>\s*<\/details>/)
})

test('the disclosure opens for a to-do that has a value, and stays as left across redraws', async () => {
  const app = await source('./app.ts')
  assert.match(app, /set\.some\(\(name\) => !had\.includes\(name\)\)/)
  assert.match(app, /if \(box\.dataset\.todo !== todo\.id\) box\.open = set\.length > 0/)
})

test('file messages wrap instead of being cut', async () => {
  const css = await readUiCss()
  for (const sel of ['.convert-error', '.d-problem']) {
    const body = css.match(new RegExp(`\\n\\${sel} \\{([^}]*)\\}`))?.[1] ?? ''
    assert.ok(!body.includes('nowrap') && !body.includes('ellipsis'), sel)
    assert.match(body, /overflow-wrap: anywhere;/)
  }
})

test('counts of open to-dos say open, and the delete confirm says both', () => {
  const items = scopeItems([todo('a', { project: 'Web' }), todo('b', { project: 'Web', status: 'done', doneAt: 2 })], 'all')
  assert.equal(items.find((i) => i.value === 'project:Web')?.hint, '1 open')
  assert.equal(items[0].hint, '1 open')
  const view = { projects: [{ name: 'Web', color: 'teal', repo: null, folder: null, open: 4, total: 7 }], confirming: 'web' }
  assert.match(projectRowsHtml(view as never), /Its 7 to-dos \(4 open\) move to No project\./)
})

test('the legend names its statuses at any width, so colour is not the only key', async () => {
  assert.match(summaryHtml([todo('a')]), /1<span class="legend-name"> ready<\/span>/)
  assert.ok(!/\.legend-name \{[^}]*clip-path/.test(await readUiCss()), 'no name is hidden')
})

test('a sub-issue row names its parent on the meta line; a card leads with its priority', () => {
  const parent = todo('p', { ref: 'WEB-2' })
  const kid = todo('k', { ref: 'WEB-7', parentId: 'p', priority: 'high' })
  const list = listHtml([kid], 'active', '', 'any', {}, false, new Map(), {}, false, [parent, kid])
  assert.match(list, /<span class="title-meta" id="meta-k"><span class="sr-only">Sub-issue of <\/span><span class="parent-label"/)
  assert.ok(!list.includes('class="row-kin"'))
  assert.match(boardHtml([kid], '', 'any', {}), /<div class="card-meta" id="card-meta-k"><span class="menu prio" data-menu="prio:k"><button[^>]*><span class="chip" data-color=/)
})

test('an empty project says it has no to-dos, and offers no filters', () => {
  const html = listHtml([], 'active', '', 'any', {}, false, new Map(), {}, false, [todo('a')])
  assert.match(html, /No to-dos yet/)
  assert.ok(!html.includes('All clear'))
  assert.equal(bareScope([], 'any', 'any'), true)
  assert.equal(bareScope([], 'high', 'any'), false)
  assert.equal(bareScope([todo('a')], 'any', 'any'), false)
})

test('the theme hint names the two choices', () => {
  assert.match(settingsHtml.toString(), /Follow Orca, or always light\./)
})

test('a note preview keeps its lines apart', () => {
  assert.equal(snippetOf('Title\nfirst\nsecond'), 'first · second')
})

test('Show or hide checks looks like a button, and text fields show where to type', async () => {
  const css = await readUiCss()
  assert.match(css, /\.props \.session-checks \{\s*border: 1px solid var\(--border\);/)
  assert.match(css, /\.proj-path:not\(:focus\)[^{]*\{\s*border-bottom: 1px solid var\(--field\);/)
})

test('rest-state icons are not dimmed, and every listbox has a name', async () => {
  const css = await readUiCss()
  for (const sel of ['.label-x', '.proj-more .menu-button']) {
    const body = css.match(new RegExp(`\\n${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? ''
    assert.ok(body && !body.includes('opacity'), sel)
  }
  assert.match(menuListHtml('scope', [], 'all', -1), /role="listbox" aria-label="Scope"/)
})

test('Run steps sends focus back to the Actions menu that asked', async () => {
  assert.ok(!(await source('./app.ts')).includes('[data-action="run-ask"]'))
})

test('the Reviewer menu, at the row’s right end, opens inwards', async () => {
  assert.match(await readUiCss(), /\.props \.agent-reviewer \.menu-list \{\s+right: 0;\s+left: auto;/)
})
