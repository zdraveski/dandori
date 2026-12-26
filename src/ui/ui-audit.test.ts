import { readUiApp, readUiCss } from './test-css'
// What a UI audit found (lost clicks and focus, moving layout, unneeded motion, long content): what each fix needs of the styles,
// the markup and the controller.
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { listHtml, listGroups, type Leaving } from './view'

const source = async (file: string): Promise<string> => file === 'app.css' ? readUiCss() : file === 'app.ts' ? readUiApp() : (await readFile(`src/ui/${file}`, 'utf8')).replace(/\r/g, '')
/** Every body of the rules whose selector list is exactly `selector`, at any indent, joined. */
const rule = (css: string, selector: string): string =>
  [...css.matchAll(new RegExp(`\\n[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join('\n')
const between = (code: string, from: string, to: string): string => code.slice(code.indexOf(from), code.indexOf(to, code.indexOf(from)))

const todo = (id: string, status: 'ready' | 'done' = 'ready') =>
  ({ id, ref: '', title: `T ${id}`, status, order: 1, description: '', notes: '', tags: [], links: [], sessions: [], priority: null, project: null, parentId: null, doneAt: null, acceptance: [], plan: [] }) as unknown as Parameters<typeof listGroups>[0][number]

test('app: a redraw waits while the pointer is down on its region, and gives the focused control back', async () => {
  const app = await source('app.ts')
  const paint = between(app, 'function paint(', 'const scopeNow')
  assert.match(app, /const press = startPress\(document, \(\) => render\(\)\)/)
  assert.ok(paint.indexOf('press.holds(el)') < paint.indexOf('repaint(el, html)'))
  assert.match(paint, /holdFocus\(markOf\(active\), active, shownAll\)/)
  assert.match(paint, /refocusOr\(held, shownAll\)\?\.focus\(\{ preventScroll: true \}\)/)
  assert.match(paint, /held && document\.hasFocus\(\) &&/, 'a redraw never pulls the keyboard out of another part of Orca')
  assert.match(await source('app.ts'), /window\.addEventListener\('blur', \(\) => press\.release\(\)\)/)
  // A page redrawn in place waits too.
  assert.match(between(app, 'function renderPage(', 'projectsPageHtml(nav)'), /if \(press\.holds\(detailsView\)\) return[\s\S]*morphTo\(detailsView, html\)/)
  // A freed row glows on the redraw that shows it freed, not on the one held back.
  assert.match(between(app, 'function glowFreed(', 'function draw('), /if \(press\.pending\) return/)
})

test('a leaving to-do whose fold has begun is left out of any later redraw, so it cannot stand up again', () => {
  const todos = [todo('a', 'done'), todo('b')]
  const leaving = new Map([['a', { status: 'ready' as const, order: 1, held: true, gone: false }]])
  const ids = (l: Leaving) => listGroups(todos, 'active', '', { priority: 'any', due: 'any', sort: 'manual' }, l).flatMap((g) => g.items.map((i) => i.t.id))
  assert.ok(ids(leaving).includes('a'))
  leaving.get('a')!.gone = true
  assert.deepEqual(ids(leaving), ['b'])
  assert.ok(!listHtml(todos, 'active', '', { priority: 'any', due: 'any', sort: 'manual' }, {}, true, leaving).includes('data-drag-id="a"'))
})

test('app: a fold marks its row gone, and a storage echo does not cut it short', async () => {
  const app = await source('app.ts')
  assert.match(between(app, 'function leave(id', 'function saveUi'), /entry\.gone = true/)
  assert.match(between(app, 'function paintHeld(', 'function drawSections'), /held: false, gone: false/)
})

test('app: agents read while the pointer is over the sections or footer wait until it leaves', async () => {
  const app = await source('app.ts')
  assert.match(app, /waitWhileOver\(\(\) => \[sectionsBox, foot\]\.some\(\(el\) => el\?\.matches\(':hover'\)\)\)/)
  assert.match(app, /addEventListener\('pointerleave', \(\) => underSections\.left\(\)\)/)
  assert.match(between(app, 'function readLive(', 'function pointTo('), /underSections\.run\(/)
})

test('the offers bar, which arrives late, sits after the rows and sticks to the list’s foot', async () => {
  const app = await source('app.ts')
  assert.match(app, /picked, chips\(\), byProject\(\)\) \+ offersBarHtml\(projSettings\.getOffers\(\), projSettings\.isOffersBusy\(\)\)\)/)
  const css = await readUiCss()
  const offers = rule(css, '.offers')
  for (const need of [/position: sticky;/, /bottom: 0;/, /background: var\(--bg\);/]) assert.match(offers, need)
})

test('app: another scope, filter or layout shows at once, and nothing replays the list’s entrance', async () => {
  const app = await source('app.ts')
  const render = between(app, 'function render(typing', 'const limits')
  assert.match(render, /\$\{scopeNow\(\)\}\|\$\{listFilter\(\)\}\|\$\{priority\}\|\$\{due\}\|\$\{layoutNow\(\)\}/)
  assert.match(render, /\(typing \|\| switched\) && !calm\(\)/)
  assert.match(render, /agentRowsBefore = null/)
  assert.ok(!/swapIn|slidePill/.test(app), 'no list/board entrance and no sliding pill')
  assert.ok(!(await source('flip.ts')).includes('slidePill'))
  const css = await readUiCss()
  assert.ok(!css.includes('.mode-panel #list-view:not([hidden]) {\n    animation'), 'no entrance for the list')
  assert.ok(!css.includes('.filter-note:not([hidden]) {'), 'the filter’s own note does not move either')
})

test('long content stays inside its box', async () => {
  const css = await readUiCss()
  assert.match(rule(css, '.dn-row'), /grid-template-columns: 12px minmax\(0, 1fr\) fit-content\(45%\);/)
  assert.match(rule(css, '.dn-when'), /overflow: hidden;[^}]*text-overflow: ellipsis;/)
  assert.match(rule(css, '.title-chips .session-chip'), /min-width: 0;[^}]*max-width: 100%;/)
  assert.match(css, /\.title-chips \.session-agent,\n\.card-foot \.session-agent \{[^}]*min-width: 0;[^}]*text-overflow: ellipsis;/)
  assert.ok(!/\.card-foot \.session-agent \{\s*flex: none;/.test(css))
  assert.match(rule(css, '.note-nav'), /flex-wrap: wrap;/)
  assert.match(rule(css, '.mode-panel #list-view > .sections'), /max-height: 25vh;[^}]*overflow-y: auto;/)
  assert.match(rule(css, ".wait-part[data-kind='until']"), /flex: none;/)
  assert.match(rule(css, '.session-head'), /flex-wrap: wrap;/)
  // The session card: a narrow one gives its text the row, and the workspace and branch are each cut on their own.
  assert.match(css, /@container \(max-width: 280px\) \{\n  \.session \{\n    flex-wrap: wrap;/)
  assert.match(rule(css, '.session-sub > span'), /min-width: 0;[^}]*text-overflow: ellipsis;/)
})

test('a title takes its direction from its own text', async () => {
  const css = await readUiCss()
  const titles = ['title-text', 'card-title', 'dn-title', 'd-title', 'ag-title', 'parent-title', 'note-row-title', 'note-title']
  assert.match(css, new RegExp(`${titles.map((c) => `\\.${c}`).join(',\\n')} \\{\\n  unicode-bidi: plaintext;`))
  // The address before a title must not decide the title's direction.
  assert.match(css, /\.dn-ref,\n\.ag-ref \{\n  unicode-bidi: isolate;/)
})
