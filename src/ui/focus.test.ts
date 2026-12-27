import { readFile } from 'node:fs/promises'
import { readUiApp, readUiCss } from './test-css'
import { assert, test } from 'orca/testing'
import { FIRST_TODO, FOCUS_FALLBACKS, focusClass, focusSelector, holdFocus, inMenu, leaveField, refocus, refocusOr, showView, VIEW_FALLBACKS, viewFocus, viewName, type FocusMark, type FocusPage } from './focus'
import { guideHtml } from './guide'
import { projectsPageHtml, settingsHtml } from './view'

const appSource = (): Promise<string> => readUiApp()
/** `app.ts` from `from` to the next `to`. */
const between = (app: string, from: string, to: string): string => {
  const start = app.indexOf(from)
  assert.ok(start >= 0, `missing start marker: ${from}`)
  const end = app.indexOf(to, start + from.length)
  assert.ok(end > start, `missing end marker: ${to}`)
  return app.slice(start, end)
}

test('leaveField: a field typed in, in the view about to change, is left first; nothing else is', () => {
  const left: string[] = []
  const el = (name: string, tagName: string) => ({ name, tagName, blur: () => void left.push(name) })
  const view = { contains: (e: { name: string }) => e.name !== 'note' }
  for (const f of [el('project', 'INPUT'), el('code', 'INPUT'), el('title', 'TEXTAREA'), el('button', 'BUTTON'), el('note', 'TEXTAREA')]) leaveField(f, view)
  leaveField(null, view)
  assert.deepEqual(left, ['project', 'code', 'title'])
})

test('app: showNext leaves a field of the details view before the history changes', async () => {
  const show = between(await appSource(), 'function showNext(', 'function ghost(')
  const leave = show.indexOf('leaveField(document.activeElement')
  assert.ok(leave > 0 && leave < show.indexOf('history = next'), 'saved while its to-do is still the open one')
})

test('a control that removed itself in the details view or a page leaves focus in the view', async () => {
  const held = { selector: 'button[data-action="parent-detach"]', index: 0 }
  const page = (selector: string): string[] => (selector === '#details-view .page-title' ? ['title'] : selector === '#details-view' ? ['view'] : [])
  assert.equal(refocusOr(held, page), 'title')
  assert.equal(refocusOr(held, (s: string) => (s === '#details-view' ? ['view'] : [])), 'view')
  assert.equal(refocusOr(held, (s: string) => (s === '#d-tag-add' ? ['add label'] : page(s)), ['#d-tag-add']), 'add label', 'the caller’s own comes first')
  assert.deepEqual(VIEW_FALLBACKS, ['#details-view .page-title', '#details-view'])
})

test('inMenu: only the open menu’s own trigger or list, not another menu’s trigger', async () => {
  const target = (menu: string | null) => ({ closest: () => (menu === null ? null : { dataset: { menu } }) })
  assert.equal(inMenu(target('pick:status'), 'pick:status'), true)
  assert.equal(inMenu(target('pick:priority'), 'pick:status'), false)
  assert.equal(inMenu(target(null), 'pick:status'), false)
  assert.match(between(await appSource(), '// Focus leaving a header menu closes it.', '// A right-click on a row opens its actions menu'), /if \(event\.target instanceof Element && inMenu\(event\.target, menu\.name\)\) return/)
})

test('focusSelector: a row title finds its button again, not the wait line with the same id', () => {
  assert.equal(focusSelector({ tag: 'button', action: 'open', dataId: 'c' }), 'button[data-action="open"][data-id="c"]')
})

test('focusSelector: an id wins over the data attributes', () => {
  assert.equal(focusSelector({ tag: 'input', id: 'add', action: 'x' }), '[id="add"]')
})

test('focusSelector: a header button with a value', () => {
  assert.equal(focusSelector({ tag: 'button', action: 'menu', value: 'scope' }), 'button[data-action="menu"][data-value="scope"]')
})

test('focusSelector: quotes and backslashes in a value are escaped', () => {
  assert.equal(focusSelector({ tag: 'button', action: 'open', dataId: 'a"b\\c' }), 'button[data-action="open"][data-id="a\\"b\\\\c"]')
})

test("focusSelector: a row's parent chip is told from its title, which has the same tag and data attributes", () => {
  const chip: string | null = focusSelector({ tag: 'button', action: 'open', dataId: 'k', cls: 'row-kin' })
  const title: string | null = focusSelector({ tag: 'button', action: 'open', dataId: 'k' })
  assert.ok(chip !== title, 'the chip and the title do not share a selector')
  assert.equal(chip, 'button.row-kin[data-action="open"][data-id="k"]')
  assert.equal(title, 'button[data-action="open"][data-id="k"]')
})

test("focusSelector: a Done-today row is told from the list title of the same to-do, which has the same tag and data attributes", () => {
  const done: string | null = focusSelector({ tag: 'button', action: 'open', dataId: 'k', cls: 'dn-row' })
  const title: string | null = focusSelector({ tag: 'button', action: 'open', dataId: 'k' })
  assert.ok(done !== title, 'the Done-today row and the title do not share a selector')
  assert.equal(done, 'button.dn-row[data-action="open"][data-id="k"]')
})

test("focusSelector: a row's session chip is told from the Agents-now row of the same to-do, which has the same tag and data attributes", () => {
  const chip: string | null = focusSelector({ tag: 'button', action: 'session-open', dataId: 'k', cls: 'session-chip' })
  const agent: string | null = focusSelector({ tag: 'button', action: 'session-open', dataId: 'k' })
  assert.ok(chip !== agent, 'the session chip and the Agents-now row do not share a selector')
  assert.equal(chip, 'button.session-chip[data-action="session-open"][data-id="k"]')
})

const classes = (...names: string[]): { contains(name: string): boolean } => ({ contains: (name) => names.includes(name) })

test('focusSelector: only the listed classes are kept; any other class would change with state and lose the control', () => {
  assert.equal(focusSelector({ tag: 'button', action: 'open', dataId: 'k', cls: 'is-open' }), 'button[data-action="open"][data-id="k"]')
  assert.equal(focusClass(classes('title', 'row-kin')), 'row-kin')
  assert.equal(focusClass(classes('dn-row')), 'dn-row')
  assert.equal(focusClass(classes('title', 'is-open')), undefined)
})

test('focusSelector: nothing that survives a redraw gives null', () => {
  assert.equal(focusSelector({ tag: 'div' }), null)
})

test('viewName: the details and each page have a plain name', () => {
  assert.equal(viewName('details'), 'To-do details')
  assert.equal(viewName('settings'), 'Settings')
  assert.equal(viewName('projects'), 'Projects')
  assert.equal(viewName('guide'), 'Guide')
  assert.equal(viewName('connect'), 'Connect a folder')
})

test('the board drawer is a modal dialog that can take focus', async () => {
  const html = await readFile('src/ui/board.html', 'utf8')
  const aside = /<aside id="details-view"[^>]*>/.exec(html)?.[0] ?? ''
  assert.match(aside, /role="dialog"/)
  assert.match(aside, /aria-modal="true"/)
  assert.match(aside, /aria-label="To-do details"/)
  assert.match(aside, /tabindex="-1"/)
})

test('the panel details view can take focus', async () => {
  const html = await readFile('src/ui/panel.html', 'utf8')
  assert.match(/<section id="details-view"[^>]*>/.exec(html)?.[0] ?? '', /tabindex="-1"/)
})

test('page titles and guide headings can take focus when their view opens', () => {
  assert.match(settingsHtml({ notes: false, projects: 0 }, ''), /<h1 class="page-title" tabindex="-1">Settings<\/h1>/)
  assert.match(projectsPageHtml(''), /<h1 class="page-title" tabindex="-1">Projects<\/h1>/)
  const guide = guideHtml('', null)
  assert.match(guide, /<h1 class="page-title" tabindex="-1">Guide<\/h1>/)
  assert.match(guide, /<h2 class="guide-h" id="g-keys-h" tabindex="-1">/)
})

/** A stand-in for an element: shown unless it or a parent is hidden or gone; a browser does not move focus into a hidden or inert one. */
class Fake {
  hidden = false
  inert = false
  gone = false
  readonly attrs = new Map<string, string>()
  constructor(
    readonly page: FakePage,
    readonly parent: Fake | null,
    readonly mark: FocusMark | null = null,
    readonly todo = false
  ) {
    page.all.push(this)
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }
  /** In a hidden view, or taken out of the page. */
  get unseen(): boolean {
    for (let n: Fake | null = this; n; n = n.parent) if (n.hidden || n.gone) return true
    return false
  }
  get blocked(): boolean {
    for (let n: Fake | null = this; n; n = n.parent) if (n.hidden || n.inert || n.gone) return true
    return false
  }
  focus(): void {
    if (!this.blocked) this.page.focused = this
  }
}

class FakePage {
  readonly all: Fake[] = []
  focused: Fake | null = null
  readonly headings = new Map<string, Fake>()
  view: Fake | null = null
  /** What viewFocus reads, the way app.ts reads the real page. */
  port(): FocusPage<Fake> {
    return {
      // A control taken out of the page leaves focus on the page itself.
      active: () => (this.focused && !this.focused.gone ? this.focused : null),
      mark: (el) => el.mark,
      shown: (selector) => this.all.find((el) => !el.blocked && (selector === FIRST_TODO ? el.todo : el.mark !== null && focusSelector(el.mark) === selector)) ?? null,
      hidden: (el) => el.unseen,
      opened: (section) => (section ? this.headings.get(section) : undefined) ?? this.view ?? new Fake(this, null)
    }
  }
}

/** The board: two cards in main.app, and the drawer over it with a Delete button inside. */
function board() {
  const page = new FakePage()
  const app = new Fake(page, null)
  const cards = ['a', 'b'].map((id) => new Fake(page, app, { tag: 'article', action: 'open', dataId: id }, true))
  const scrim = new Fake(page, null)
  const drawer = new Fake(page, null)
  scrim.hidden = drawer.hidden = true
  page.view = drawer
  const remove = new Fake(page, drawer, { tag: 'button', action: 'delete' })
  const go = viewFocus(page.port())
  /** What draw does for the drawer on the way to `to`: shown for a to-do's details, hidden for the list. */
  const show = (to: string) => () => showView({ view: drawer, scrim, under: app }, to === 'list' ? null : 'details', true)
  return { page, app, cards, scrim, drawer, remove, go, show }
}

/** The panel: three rows in the list view, which the details view replaces; a Delete button and a theme switch inside it. */
function panel() {
  const page = new FakePage()
  const list = new Fake(page, null)
  const rows = ['a', 'b', 'c'].map((id) => new Fake(page, list, { tag: 'button', action: 'open', dataId: id }, true))
  const details = new Fake(page, null)
  details.hidden = true
  page.view = details
  const remove = new Fake(page, details, { tag: 'button', action: 'delete' })
  const theme = new Fake(page, details, { tag: 'button', action: 'appearance', value: 'dark' })
  const go = viewFocus(page.port())
  const show = (to: string) => () => {
    showView({ view: details, scrim: null, under: null }, to === 'list' ? null : to.startsWith('details:') ? 'details' : (to as 'settings' | 'guide'), false)
    list.hidden = !details.hidden
  }
  return { page, list, rows, details, remove, theme, go, show }
}

test('showView: the board drawer open makes the board under it inert, and closed gives it back; the panel never is', () => {
  const b = board()
  b.show('details:a')()
  assert.equal(b.drawer.hidden, false)
  assert.equal(b.scrim.hidden, false)
  assert.equal(b.app.inert, true)
  assert.equal(b.drawer.attrs.get('aria-label'), 'To-do details')
  b.show('list')()
  assert.deepEqual([b.drawer.hidden, b.scrim.hidden, b.app.inert], [true, true, false])
  const under = { inert: false }
  showView({ view: new Fake(new FakePage(), null), scrim: null, under }, 'settings', false)
  assert.equal(under.inert, false, 'not modal: nothing goes inert')
})

test('board: Esc closes the drawer; the board is no longer inert and focus is back on the card that opened it', () => {
  const b = board()
  b.cards[1].focus()
  b.go('list', 'details:b', null, b.show('details:b'))
  assert.equal(b.app.inert, true, 'the board under the open drawer is inert')
  assert.equal(b.page.focused, b.drawer, 'focus moves into the drawer')
  b.remove.focus()
  b.go('details:b', 'list', null, b.show('list'))
  assert.equal(b.app.inert, false)
  assert.equal(b.page.focused, b.cards[1])
})

test('board: the open to-do deleted (pruned) closes the drawer; the board is no longer inert and focus goes to the first card', () => {
  const b = board()
  b.cards[1].focus()
  b.go('list', 'details:b', null, b.show('details:b'))
  b.remove.focus()
  // draw prunes the deleted to-do: its card leaves and the drawer closes in the same redraw.
  b.go('details:b', 'list', null, () => {
    b.cards[1].gone = true
    b.show('list')()
  })
  assert.equal(b.app.inert, false)
  assert.equal(b.page.focused, b.cards[0])
})

test('panel: the opener deleted, focus goes to the first to-do rather than being lost', () => {
  const p = panel()
  p.rows[1].focus()
  p.go('list', 'details:b', null, p.show('details:b'))
  assert.equal(p.page.focused, p.details)
  p.remove.focus()
  p.go('details:b', 'list', null, () => {
    p.rows[1].gone = true
    p.show('list')()
  })
  assert.equal(p.page.focused, p.rows[0])
})

test('panel: back to the list puts focus on the row that opened the details', () => {
  const p = panel()
  p.rows[2].focus()
  p.go('list', 'details:c', null, p.show('details:c'))
  p.go('details:c', 'list', null, p.show('list'))
  assert.equal(p.page.focused, p.rows[2])
})

test('a to-do’s details open on the details, not on the control last used in them', () => {
  const b = board()
  b.cards[0].focus()
  b.go('list', 'details:a', null, b.show('details:a'))
  b.remove.focus()
  b.go('details:a', 'list', null, b.show('list'))
  assert.equal(b.page.focused, b.cards[0])
  b.go('list', 'details:a', null, b.show('details:a'))
  assert.equal(b.page.focused, b.drawer, 'not the Delete button it left from')
  // Forward into another to-do's details and forward back again (a parent link): the same.
  b.remove.focus()
  b.go('details:a', 'details:p', null, b.show('details:p'))
  b.remove.focus()
  b.go('details:p', 'details:a', null, b.show('details:a'))
  assert.equal(b.page.focused, b.drawer)
})

test('Back from a sub-issue’s details puts focus on the link in its parent’s details that opened it', () => {
  const b = board()
  const sub = new Fake(b.page, b.drawer, { tag: 'a', action: 'open', dataId: 's' })
  b.cards[0].focus()
  b.go('list', 'details:p', null, b.show('details:p'))
  sub.focus()
  b.go('details:p', 'details:s', null, b.show('details:s'))
  assert.equal(b.page.focused, b.drawer, 'forward into the sub-issue: its details')
  b.remove.focus()
  b.go('details:s', 'details:p', null, b.show('details:p'), true)
  assert.equal(b.page.focused, sub, 'Back: the sub-issue link')
  b.go('details:p', 'list', null, b.show('list'), true)
  assert.equal(b.page.focused, b.cards[0], 'Back again: the card')
})

test('a page keeps where focus was: back to Settings from the Guide puts focus on the control that left it', () => {
  const p = panel()
  p.rows[0].focus()
  p.go('list', 'settings', null, p.show('settings'))
  p.theme.focus()
  p.go('settings', 'guide', null, p.show('guide'))
  assert.equal(p.page.focused, p.details, 'the Guide opens on its view')
  p.go('guide', 'settings', null, p.show('settings'))
  assert.equal(p.page.focused, p.theme)
  p.go('settings', 'list', null, p.show('list'))
  assert.equal(p.page.focused, p.rows[0], 'the list kept its row through both pages')
})

test('a Guide section asked for takes focus on its heading', () => {
  const p = panel()
  const keys = new Fake(p.page, p.details)
  p.page.headings.set('keys', keys)
  p.rows[0].focus()
  p.go('list', 'guide', 'keys', p.show('guide'))
  assert.equal(p.page.focused, keys)
})

test('board: the error banner sits outside main.app, beside the announcer, so the open drawer does not silence or cover it', async () => {
  const html = await readFile('src/ui/board.html', 'utf8')
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  assert.ok(!main.includes('id="error"'), 'not inside main.app, which goes inert under the drawer')
  assert.match(html, /<\/main>[^]*<div id="error" class="error" role="alert" hidden><\/div>\s*<p id="announce"/)
})

test('board: the error banner floats above the drawer and its scrim, on a solid ground', async () => {
  const css = await readUiCss()
  const rule = (selector: string): string => {
    const at = css.indexOf(`\n${selector} {`)
    assert.ok(at >= 0, `no ${selector} rule`)
    return css.slice(at, css.indexOf('}', at))
  }
  const z = (body: string): number => Number(/z-index:\s*(\d+)/.exec(body)?.[1] ?? NaN)
  const banner = rule('.mode-board > .error')
  assert.match(banner, /position:\s*fixed/)
  assert.ok(z(banner) > z(rule('.drawer')) && z(banner) > z(rule('.scrim')), 'above the drawer and the scrim')
  assert.match(banner, /background:[^;]*var\(--bg\)/, 'the soft red laid on the page colour, so nothing shows through')
  assert.match(banner, /pointer-events:\s*none/, 'clicks pass through to the cards under it')
})

test('panel: the error banner stays in main.app, which the panel never makes inert', async () => {
  const html = await readFile('src/ui/panel.html', 'utf8')
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  assert.match(main, /<div id="error" class="error" role="alert" hidden><\/div>/)
  const app = await readUiApp()
  assert.match(app, /showView\(\{ view: detailsView, scrim, under: app \}, [^,]+, mode === 'board'\)/, 'only the board drawer is modal')
})

test('holdFocus and refocus: the redrawn control, or the one that took its place, gets focus back', () => {
  // Three remove buttons (one mark finds them all): the second is held, removed, and the third slides into its place.
  const before = ['a', 'b', 'c']
  const mark: FocusMark = { tag: 'button', action: 'tag-remove' }
  const held = holdFocus(mark, 'b', () => before)
  assert.deepEqual(held, { selector: 'button[data-action="tag-remove"]', index: 1 })
  assert.equal(held && refocus(held, () => ['a', 'c']), 'c')
  assert.equal(held && refocus(held, () => ['a']), 'a', 'the last one gone: the one before')
  assert.equal(held && refocus(held, () => []), null, 'none left')
  // A chip a mark tells apart on its own: redrawn in place, index 0.
  const chip = holdFocus({ tag: 'button', action: 'set-status', value: 'ready' }, 'x', () => ['x'])
  assert.equal(chip && refocus(chip, () => ['y']), 'y')
  assert.equal(holdFocus(null, 'x', () => ['x']), null, 'no mark')
  assert.equal(holdFocus(mark, 'z', () => before), null, 'not among them')
  assert.equal(holdFocus({ tag: 'div' }, 'x', () => ['x']), null, 'a mark that finds nothing')
})

test('refocusOr: the control at its place, else the caller’s own fallback, else the first to-do, else the search box, else the add box', () => {
  // A row's priority chip was held; the priority filter is on, so the cycle takes the whole row out of the list.
  const held = { selector: 'button[data-action="cycle"]', index: 0 }
  const page = (shown: Record<string, string[]>) => (selector: string): string[] => shown[selector] ?? []
  assert.equal(refocusOr(held, page({ [held.selector]: ['chip'], [FIRST_TODO]: ['title'] })), 'chip', 'the redrawn control wins')
  assert.deepEqual(FOCUS_FALLBACKS, [FIRST_TODO, '#search', '#add'], 'the first to-do, then the search box, then the add box')
  const left = { [FIRST_TODO]: ['title', 'next title'], '#search': ['search'], '#add': ['add'] }
  assert.equal(refocusOr(held, page(left)), 'title', 'the first row title')
  assert.equal(refocusOr(held, page({ '#search': ['search'], '#add': ['add'] })), 'search', 'no row left, the search box is open')
  assert.equal(refocusOr(held, page({ '#add': ['add'] })), 'add', 'no row left, no search box')
  assert.equal(refocusOr(held, page({})), null, 'nothing shown: nothing to focus')
  assert.equal(refocusOr(held, page({ ...left, '#d-tag-add': ['tag box'] }), ['#d-tag-add']), 'tag box', 'the caller’s own fallback comes first')
  assert.equal(refocusOr(held, page(left), ['#d-tag-add']), 'title', 'and when it is not shown either, the same chain')
})

// The page's wiring of holdFocus and refocusOr (app.ts): nothing else tells that the clicks really use them.
test('app: keepFocus holds the focused control, runs the click’s work, and focuses the one that took its place, else a fallback', async () => {
  const app = await readUiApp()
  const keep = app.slice(app.indexOf('function keepFocus('), app.indexOf('/** Focus across view changes'))
  assert.ok(keep.length > 300, 'found keepFocus')
  assert.match(keep, /document\.activeElement === target \? holdFocus\(markOf\(target\), target, shownAll\) : null/, 'only a control that has focus is held')
  assert.match(keep, /act\(\)/, 'the click’s work runs')
  assert.match(keep, /refocusOr\(held, shownAll, fallback \? \[fallback\] : \[\]\)/, 'the control at its place takes focus, else the caller’s fallback, else the first to-do or the search or add box')
  assert.match(keep, /next\?\.focus\(\{ preventScroll: true \}\)/, 'and gets it')
})

test('app: the clicks that redraw the control they came from keep focus on the redrawn one', async () => {
  const app = await readUiApp()
  const click = app.slice(app.indexOf("document.addEventListener('click'"), app.indexOf("case 'delete':"))
  const caseOf = (name: string): string => {
    const at = click.indexOf(`case '${name}':`)
    assert.ok(at >= 0, `found case ${name}`)
    return click.slice(at, click.indexOf('break', at))
  }
  assert.match(caseOf('set-status'), /keepFocus\(target, \(\) => update\(current\.id, \{ status: value \}\)\)/, 'a status chip in the details')
  assert.match(caseOf('set-priority'), /keepFocus\(target, \(\) => update\(current\.id, \{ priority: /, 'a priority chip in the details')
  assert.match(caseOf('check-item'), /keepFocus\(target, \(\) => update\(current\.id, \{ \[field\]: toggleChecklistItem\(current\[field\], index\), \[`\$\{field\}Base`\]: current\[field\] \}\)\)/, 'a checklist box')
  assert.match(caseOf('tag-remove'), /keepFocus\(target, \(\) => update\(current\.id, \{ tags: [^\n]*\}\), '#d-tag-add'\)/, 'a label’s remove button, and the label box when it was the last')
  assert.match(caseOf('link-remove'), /keepFocus\(target, \(\) => update\(current\.id, \{ links: [^\n]*\}\), '#d-link-add'\)/, 'a link’s remove button, and the link box when it was the last')
})
