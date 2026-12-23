import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { boardHtml, listHtml, tabsHtml } from './view'

// Roles and names for the status tabs, the group and column headings and the board cards; and the narrow-width rules (WCAG 1.4.4, 1.4.10).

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

const two = [todo({ id: 'a', status: 'doing', title: 'Wire it', updatedAt: Date.now() }), todo({ id: 'b', status: 'ready', title: 'Write docs' }), todo({ id: 'c', status: 'ready', title: 'Ship' })]

test('the status tabs name the list they show; only the chosen one is in the tab order', () => {
  const html = tabsHtml(two, 'backlog')
  const tabs = [...html.matchAll(/<button class="tab"[^>]*>/g)].map((m) => m[0])
  assert.equal(tabs.length, 4, 'empty On hold tab is hidden until non-empty or selected')
  for (const t of tabs) {
    assert.ok(/role="tab"/.test(t) && /aria-controls="list"/.test(t) && /id="tab-\w+"/.test(t), t)
  }
  assert.ok(/id="tab-backlog"[^>]*tabindex="0"[^>]*aria-selected="true"/.test(html), 'the chosen tab is tabbable and selected')
  assert.equal([...html.matchAll(/tabindex="-1"[^>]*aria-selected="false"/g)].length, 3)
})

test('a group heading is a real heading whose name holds its count, and it labels its items', () => {
  const html = listHtml(two, 'all', '', 'any', {})
  assert.match(html, /<h2 class="group" id="group-doing" data-color="[^"]+" aria-label="In progress, 1 to-do">/)
  assert.match(html, /<h2 class="group" id="group-ready" data-color="[^"]+" aria-label="Ready, 2 to-dos">/)
  assert.match(html, /<div class="group-items" role="group" aria-labelledby="group-ready" data-drop-status="ready">/)
  const one = listHtml([todo({})], 'all', '', 'any', {})
  assert.ok(!one.includes('<h2') && !one.includes('role="group"'), 'one status: no heading, no group')
})

test('a board column is a region named by its heading, with the count', () => {
  const html = boardHtml(two, '', 'any', {})
  assert.match(html, /<section class="column" aria-labelledby="column-ready">\s*<div class="column-top"><h2 class="column-head" id="column-ready" data-color="[^"]+" aria-label="Ready, 2 to-dos">/)
  assert.match(html, /aria-labelledby="column-backlog">\s*<div class="column-top"><h2 class="column-head" id="column-backlog"[^>]*aria-label="Backlog, 0 to-dos">/)
})

test('a card opens from a sibling title button (no nested interactive controls), named by title then status', () => {
  const html = boardHtml(two, '', 'any', {})
  assert.match(html, /<article class="card" draggable="true" data-drag-id="b">/)
  assert.ok(!/<article[^>]*tabindex=/.test(html), 'article is not interactive: no nested buttons')
  assert.match(html, /<button class="card-open" type="button" data-action="open" data-id="b" aria-labelledby="card-title-b card-status-b">/)
  assert.match(html, /<button class="card-open" type="button" data-action="open" data-id="a" aria-labelledby="card-title-a card-status-a">/)
  assert.ok(!/<article[^>]*aria-label=/.test(html), 'the card name is built from its parts, not a flat label')
  assert.match(html, /<span class="card-title" id="card-title-b"><span>Write docs<\/span><\/span>/)
  assert.match(html, /<span class="sr-only" id="card-status-b">, Ready<\/span>/)
  assert.match(html, /<span class="sr-only" id="card-status-a">, In progress<\/span>/)
  const odd = boardHtml([todo({ title: 'Say "hi" <b>' })], '', 'any', {})
  assert.match(odd, /<span>Say &quot;hi&quot; &lt;b&gt;<\/span>/)
})

test('a waiting card says it waits; the meta and foot lines are described, and only when they exist', () => {
  const plain = boardHtml([todo({ id: 'p', title: 'Plain' })], '', 'any', {})
  assert.ok(!/aria-describedby/.test(plain), 'nothing to describe: no description')
  const rich = boardHtml([todo({ id: 'w', title: 'Hold on', priority: 'high', tags: ['api'], project: 'proj', wait: { for: 'Sam' } })], '', 'any', {})
  assert.match(rich, /<span class="sr-only" id="card-status-w">, Waiting, Ready<\/span>/)
  assert.match(rich, /class="card-open" type="button" data-action="open" data-id="w" aria-labelledby="card-title-w card-status-w" aria-describedby="card-wait-w card-meta-w">/)
  assert.match(rich, /<div class="card-meta" id="card-meta-w">/)
  const foot = boardHtml([todo({ id: 'f', notes: '- [x] a\n- [ ] b' })], '', 'any', {})
  assert.match(foot, /class="card-open" type="button" data-action="open" data-id="f" aria-labelledby="card-title-f card-status-f" aria-describedby="card-next-f card-foot-f">/)
  assert.match(foot, /<div class="card-foot" id="card-foot-f">/)
})

const css = (): Promise<string> => readFile('src/ui/app.css', 'utf8')

/** The body of the first at-rule whose head is exactly `head`, braces balanced. */
function block(source: string, head: string): string {
  const at = source.lastIndexOf(`${head} {`)
  assert.ok(at >= 0, `no ${head} block`)
  let depth = 0
  for (let i = source.indexOf('{', at); i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}' && --depth === 0) return source.slice(at, i + 1)
  }
  throw new Error('unbalanced')
}

test('a very narrow list gives a row title the whole line: it wraps, the chips and ref go under it, nothing is cut', async () => {
  const rows = block(await css(), '@container (max-width: 250px)')
  assert.ok(/\.row \{[^}]*flex-wrap: wrap/.test(rows), 'the row wraps')
  assert.ok(/\.row > \.title-box,\s*\.row\.is-waiting > \.title-box \{[^}]*flex: 1 1 calc\(100% - 30px\)[^}]*max-height: none/.test(rows), 'the title takes the line')
  assert.ok(/\.title-box > \.title \{[^}]*flex: 1 1 100%[^}]*min-width: 0/.test(rows), 'the title button takes its line')
  assert.ok(/\.title-text \{[^}]*display: block[^}]*max-height: none/.test(rows), 'no two-line clamp')
  assert.ok(/\.title-chips \{[^}]*height: auto[^}]*overflow: visible/.test(rows), 'chips wrap whole under the title')
  assert.ok(/\.is-done \.title-text \{[^}]*line-through/.test(rows), 'a done title is struck on every line')
  // The pill sits mid-row here, so its menu hangs from the row and cannot leave the page.
  assert.ok(/\.row > \.prio \{[^}]*position: static/.test(rows), 'the menu is placed against the row')
  assert.ok(/\.prio \.menu-list \{[^}]*right: auto[^}]*left: 30px/.test(rows), 'from the title’s edge')
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /if \(menu\) document\.querySelector\('\.menu-list:not\(\.is-closing\)'\)\?\.scrollIntoView\(\{ block: 'nearest' \}\)/, 'a menu under the last row scrolls into sight')
})

test('at any width a row’s chips wrap under the title when they do not fit beside it: nothing is clipped', async () => {
  const source = await css()
  const rule = (selector: string): string => new RegExp(`\\n\\${selector} \\{([^}]*)\\}`).exec(source)?.[1] ?? ''
  assert.match(rule('.title-box'), /flex-wrap: wrap/)
  assert.ok(!/max-height|overflow/.test(rule('.title-box')), 'the box grows with its lines')
  assert.match(rule('.title-chips'), /flex: 1 1 auto/)
  assert.ok(!/\bheight:|overflow/.test(rule('.title-chips')), 'every line of chips shows')
})

test('a narrow page stacks details labels, wraps the settings choices and the composer hint, and stacks the board tab', async () => {
  const source = await css()
  const small = block(source, '@media (max-width: 280px)')
  assert.ok(/\.prop \{[^}]*grid-template-columns: minmax\(0, 1fr\)/.test(small), 'label over value')
  assert.ok(/\.card-title \{[^}]*display: block/.test(small), 'a card title is not clamped')
  const phone = block(source, '@media (max-width: 360px)')
  assert.ok(/\.segmented \{[^}]*max-width: 100%/.test(phone), 'a choice never leaves the page')
  assert.ok(/\.segmented\.is-wide \.segment \{[^}]*white-space: normal/.test(phone), 'its labels wrap')
  assert.ok(/\.composer:not\(:focus-within\) \.hint \{[^}]*display: none/.test(block(source, '@media (max-width: 440px)')), 'the hint takes no room until the composer has focus')
  assert.ok(/\.mode-board \.board \{[^}]*grid-auto-flow: row/.test(block(source, '@media (max-width: 480px)')), 'board tab stacks')
})

test("a row's session and parent chips are real buttons beside the title button, never inside it, and say what they open", async () => {
  const run = { workspaceId: 'w', workspace: 'web', branch: null, agent: 'codex', terminalId: 't1', sessionId: null, state: 'waiting' as const, at: 0, startedAt: 0 }
  const parent = todo({ id: 'p', title: 'Parent', ref: 'DAN-5' })
  const kid = todo({ id: 'k', title: 'Sub', parentId: 'p', sessions: [run] })
  const list = listHtml([parent, kid], 'active', '', 'any', {}, false, new Map(), {}, false, [parent, kid])
  assert.ok(/<button class="session-chip" type="button" data-action="session-open"[^>]*aria-label="Open Codex session in web, Needs you"/.test(list), 'session chip: a button with a name')
  assert.ok(!/role="button"|tabindex=/.test(list), 'no span posing as a button, no extra tab stop')
  assert.ok(/<span class="sr-only">Sub-issue of <\/span><span class="parent-label"/.test(list), 'the parent is said on the meta line')
  assert.ok(!/class="row-kin"[^>]*data-id="k"/.test(list), 'no second button that only opens the same row')
  // axe nested-interactive: the title button holds its text only, so its name is the title and Shift or Ctrl + Enter on the chip cannot fall through to it.
  const title = /<button class="title"[^]*?<\/button>/.exec(list)?.[0] ?? ''
  assert.ok(title.length > 0 && !/aria-label|data-action="session-open"|session-chip|<button[^]*<button/.test(title), 'nothing interactive inside the title button')
  assert.ok(/<\/button><span class="title-chips"><button class="session-chip"/.test(list), 'the chip is a sibling of the title button')
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.ok(!/span\.session-chip/.test(app), 'no key handler for a span chip any more: a button answers Enter and Space itself')
})

test("the row's whole title area still opens the details: the title button stretches over its box, the session chip rises above it", async () => {
  const source = await css()
  assert.ok(/\.title-box \{[^}]*position: relative/.test(source), 'the box is the stretch area')
  assert.ok(/\.title::after \{[^}]*content: ''[^}]*position: absolute[^}]*inset: 0/.test(source), 'the title button stretches over the box')
  assert.ok(/\.session-chip \{[^}]*position: relative/.test(source), 'the chip is positioned, so z-index applies')
  assert.ok(/\.title-chips \.session-chip \{[^}]*z-index: 1/.test(source), 'the chip is clickable above the stretched button')
})

test("a row's hover chips (project, labels, checklist count) rise above the stretched title button so their tooltips and hover show, and a click on them still opens the row", async () => {
  const source = await css()
  assert.ok(/\.title-chips \.project,\s*\.title-chips \.progress,\s*\.title-chips \.label \{[^}]*position: relative[^}]*z-index: 1/.test(source), 'chips are positioned above the ::after')
  assert.ok(/\.title-chips \.title-meta \{[^}]*display: contents/.test(source), 'the description group takes no box')
  const app = await readFile('src/ui/app.ts', 'utf8')
  // No DOM harness for app.ts: the click rule is checked in its source; Edge was driven with real mouse events (see the commit).
  assert.ok(/\.title-chips \.label \{[^}]*cursor: pointer/.test(source), 'the chips show the pointer, as the rest of the row does')
  assert.ok(/button\.title\[data-action="open"\]'\)\s*target\?\.focus\(/.test(app), 'the click gives the title button focus, as a click on it would')
  assert.ok(/closest\('\.title-box'\)/.test(app) && /button\.title\[data-action="open"\]/.test(app), 'a click inside the title box with no action of its own opens that row')
})

// There is no DOM harness for app.ts, so this reads the source; the real keys were sent to Edge by hand (see the commit).
test('a board card opens on Enter and on Space, Space only on the card itself, and a card keeps no button role', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const at = app.indexOf("event.target.matches('.card')")
  assert.ok(at > 0, 'no card key handler')
  const handler = app.slice(app.lastIndexOf('\n    if (', at), app.indexOf('openDetails(id)', at))
  assert.ok(/event\.key === ' '/.test(handler), 'Space is handled')
  assert.ok(/!typing/.test(handler), 'not while typing')
  assert.ok(/event\.target\.matches\('\.card'\)/.test(handler), 'only when the target is the card, not a button or menu inside it')
  assert.ok(/if \(event\.key === ' '\) event\.preventDefault\(\)/.test(handler), 'Space does not scroll the board')
  const view = await readFile('src/ui/view.ts', 'utf8')
  const tag = /<article class="card[^>]*>/.exec(view)?.[0] ?? ''
  assert.ok(tag.length > 0 && !/role=/.test(tag), 'the card is not given a role (it holds buttons)')
})
