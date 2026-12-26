import { readUiApp, readUiCss, readUiView } from './test-css'
// Findings from the UI critique: what the narrow panel shows, and what changes when.
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import type { Queue } from '../queue-state'
import { boardHtml, drawerHtml, listHtml, parseUi, sessionChip, type LiveChips } from './view'

const source = (name: string): Promise<string> => name === 'app.ts' ? readUiApp() : readFile(`src/ui/${name}`, 'utf8')

/** The body of the `@media` block whose header is `head`, braces matched. */
function block(css: string, head: string): string {
  const start = css.indexOf(`${head} {`)
  assert.ok(start >= 0, `no ${head}`)
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(start, i)
  }
  return ''
}

test('the summary bar’s wrapper is not the board drawer, which is fixed over the whole page and would take every click', async () => {
  const todos = [todo('a', { status: 'done', doneAt: NOW })]
  const html = drawerHtml(idle, todos, null, todos, { tools: {}, stale: new Set<string>() }, NOW, () => false, false)
  assert.match(html, /^<div class="below">/)
})

test('focusing the composer in a narrow panel moves nothing: the syntax hint floats below the input, never over the header', async () => {
  const narrow = block(await readUiCss(), '@media (max-width: 440px)')
  const hint = /\.composer \.hint \{([^}]*)\}/.exec(narrow)?.[1] ?? ''
  for (const need of [/position: absolute;/, /top: calc\(100% \+ 4px\);/, /pointer-events: none;/]) assert.match(hint, need)
  assert.ok(!/flex-wrap: wrap|height: auto/.test(/\.composer \{([^}]*)\}/.exec(narrow)?.[1] ?? ''), 'the composer keeps one height')
})

test('Clear done is held for Undo, as every other delete is, and its question says so', async () => {
  const app = await source('app.ts')
  const confirm = /case 'clear-confirm': \{[^]*?break\n {6}\}/.exec(app)?.[0] ?? ''
  assert.match(confirm, /holdMany\(ids, \{ delete: true \}, event\.detail === 0\)/)
  assert.ok(!confirm.includes('todos.clearDone'), 'nothing is sent before the Undo window ends')
  assert.match(await readUiView(), /Delete \$\{v\.done\} done \$\{v\.done === 1 \? 'to-do' : 'to-dos'\}\$\{fileNote\(v\.doneFiles\)\}\? You can undo it\./)
})

test('the composer hint names the due date too', async () => {
  for (const page of ['panel.html', 'board.html']) assert.match(await source(page), /<kbd id="add-hint" class="hint">#tag&nbsp;!high&nbsp;\+project&nbsp;due:today<\/kbd>|<kbd class="hint" id="add-hint">#tag&nbsp;!high&nbsp;\+project&nbsp;due:today<\/kbd>/)
})

const NOW = new Date(2026, 0, 15, 12, 0).getTime()
const session = (state: 'working' | 'blocked', terminalId: string): unknown => ({ workspaceId: 'ws1', workspace: 'web', branch: '', agent: 'claude', terminalId, sessionId: null, state, at: 0, startedAt: 0 })
const todo = (id: string, over: Record<string, unknown>): Todo =>
  ({ id, ref: '', title: id, status: 'doing', priority: null, tags: [], description: '', notes: '', links: [], sessions: [], project: null, order: 0, createdAt: 0, updatedAt: 0, doneAt: null, ...over }) as unknown as Todo
const idle = { on: false, why: null, limit: 8, started: 0, items: [], active: [] } as unknown as Queue

test('the sections under the list are one bar that says only what is there, closed until opened', () => {
  const todos = [
    todo('a', { sessions: [session('working', 't1')] }),
    todo('b', { sessions: [session('blocked', 't2')] }),
    todo('c', { sessions: [session('working', 't3')] }),
    todo('d', { status: 'done', doneAt: NOW })
  ]
  const working = { asked: NOW, since: { t1: NOW - 60_000, t3: NOW - 45 * 60_000 } }
  const html = drawerHtml(idle, todos, null, todos, { tools: {}, stale: new Set<string>(), working }, NOW, () => false, false)
  const bar = /<button class="sum-bar[^"]*"[^>]*aria-expanded="false" aria-controls="sum-body">([^]*?)<\/button>/.exec(html)?.[1] ?? ''
  assert.equal(bar.replace(/<span class="sum-cue">[^<]*<\/span>/g, '').replace(/<svg[^]*?<\/svg>/g, '').replace(/<[^>]+>/g, ''), '1 needs you · 1 stuck · 1 working · 1 done today')
  assert.match(html, /class="sum-cue">Show<\/span>/)
  assert.match(html, /class="sum-bar has-alert"/)
  assert.match(html, /class="sum-needs is-stuck"><svg/)
  assert.match(html, /<div class="sum-body" id="sum-body" hidden>.*data-key="agents".*data-key="today"/s)
  assert.match(drawerHtml(idle, todos, null, todos, { tools: {}, stale: new Set<string>() }, NOW, () => false, true), /aria-expanded="true"[^]*<div class="sum-body" id="sum-body">/)
  assert.equal(drawerHtml(idle, [], null, [], { tools: {}, stale: new Set<string>() }, NOW, () => false, false), '', 'nothing to say: no bar')
})

test('a queue that is paused or waiting is said in the bar', () => {
  const queue = { ...idle, why: 'usage limit', items: [{ id: 'a', agent: 'claude' }] } as unknown as Queue
  const html = drawerHtml(queue, [todo('a', {})], null, [], { tools: {}, stale: new Set<string>() }, NOW, () => false, false)
  assert.match(html, /1 queued[^<]*(<[^>]+>)*[^<]*queue paused|queue paused/)
})

test('whether the bar is open is remembered, closed by default', () => {
  assert.ok(!parseUi({}).drawer)
  assert.ok(!parseUi({ drawer: false }).drawer)
  assert.equal(parseUi({ drawer: true }).drawer, true)
})

test('an agent’s state is said in words on a row’s chip, and one working too long says stuck', () => {
  const said = (over: Record<string, unknown>, live?: LiveChips): string => {
    const t = todo('a', { sessions: [{ ...(session('working', 't1') as object), ...over }] })
    return /<span class="session-where[^"]*">· ([^<]*)<\/span>/.exec(sessionChip(t, live, NOW))?.[1] ?? ''
  }
  const since = (ms: number): LiveChips => ({ working: { asked: NOW, since: { t1: NOW - ms } }, stale: new Set() })
  assert.equal(said({}), 'working')
  assert.equal(said({ state: 'blocked' }), 'needs you')
  assert.equal(said({ state: 'waiting' }), 'needs you')
  assert.equal(said({}, since(34 * 60_000)), 'stuck 34m')
  assert.equal(said({}, since(5 * 60_000)), 'working')
  assert.equal(said({ state: 'done' }), 'web')
  assert.equal(said({}, { working: { asked: 0, since: {} }, stale: new Set(['t1']) }), 'agent gone', 'an agent Orca no longer lists is not said to work: it says it is gone')
  const stuck = todo('a', { sessions: [session('working', 't1')] })
  assert.match(boardHtml([stuck], '', 'any', {}, true, new Map(), {}, [stuck], NOW, new Map(), since(34 * 60_000)), /stuck 34m/)
  assert.match(listHtml([stuck], 'active', '', 'any', {}, true, new Map(), {}, false, [stuck], null, NOW, null, new Map(), null, since(34 * 60_000)), /stuck 34m/)
})

test('a narrow row wraps chips cleanly without clipping labels mid-pill', async () => {
  const rows = block(await readUiCss(), '@container (min-width: 251px) and (max-width: 440px)')
  assert.match(rows, /\.row \.title-text \{[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/)
  assert.match(rows, /flex-wrap: wrap;\s*row-gap: 3px;\s*overflow: visible;/)
  const order = ['.meta-ref', '.title-chips .due', '.title-chips .session-chip', '.title-chips .project'].map((s) => Number(new RegExp(`\\.row ${s.replace(/\./g, '\\.')} \\{[^}]*order: (-\\d)`).exec(rows)?.[1]))
  assert.deepEqual(order, [-4, -3, -2, -1])
  assert.match(rows, /\.row \.title-chips > \*,\s+\.row \.title-chips \.title-meta > \* \{[^}]*flex: none;/)
  const html = listHtml([todo('a', { ref: 'WEB-7', updatedAt: Date.now() })], 'active', '', 'any', {})
  assert.match(html, /<span class="title-chips is-ref-only"><span class="meta-ref" aria-hidden="true">WEB-7<\/span><\/span>/)
})

test('an Actions item presses the button its action had, and the lists it opens give the focus back to the menu', async () => {
  const app = await source('app.ts')
  assert.match(app, /if \(value === 'send-session' \|\| value === 'link-session'\) return toggleMenu\(value\)/)
  assert.match(app, /button\.dataset\.action = value\s+button\.dataset\.id = todo\.id\s+detailsView\.append\(button\)\s+button\.click\(\)\s+button\.remove\(\)/)
  assert.match(app, /name === 'send-session' \|\| name === 'link-session' \? trigger\('agent-actions'\) : null/)
  assert.match(app, /element\('#d-reply \.d-reply-chips', detailsView\)\.hidden = target\?\.state === 'working'/)
})

test('neither page asks for the light theme before its code runs', async () => {
  for (const page of ['panel.html', 'board.html']) assert.match(await source(page), /data-appearance="auto"/)
})
