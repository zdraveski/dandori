import { readUiApp, readUiCss, readUiView } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { emptyQueue } from '../queue-state'
import { dueMenuHtml, queueHtml } from './view'

// Fixes from the panel's UI audit. The tests run from the plugin folder.
const file = async (path: string): Promise<string> => path === 'src/ui/app.ts' ? readUiApp() : (await readFile(path, 'utf8')).replace(/\r/g, '')

const busy = { ...emptyQueue(), items: [{ id: 'gone', agent: 'claude' }] } as ReturnType<typeof emptyQueue>

test('queue: folds like the other sections, asked only when it shows', () => {
  let asked = 0
  const shut = (key: string): boolean => (asked++, key === 'queue')
  assert.equal(queueHtml(emptyQueue(), [], shut), '')
  assert.equal(asked, 0)
  const html = queueHtml(busy, [], shut)
  assert.match(html, /<section class="sec queue is-shut" data-key="queue"/)
  assert.match(html, /class="sec-head" type="button" data-action="section-fold" data-key="queue" aria-expanded="false" aria-controls="sec-queue"/)
  assert.match(html, /<div class="sec-body" id="sec-queue" inert><div class="sec-in"><div class="queue-row">/)
  assert.ok(html.indexOf('queue-start') < html.indexOf('sec-body'), 'Start stays in reach when folded')
  assert.match(queueHtml(busy, []), /aria-expanded="true"/)
})

test('queue: Pause and Start carry their marks', () => {
  assert.match(queueHtml({ ...busy, on: true }, []), /data-action="queue-pause"><svg [^>]*>.*?<\/svg>Pause<\/button>/)
  assert.match(queueHtml(busy, []), /data-action="queue-start"[^>]*><svg [^>]*>.*?<\/svg>Start<\/button>/)
})

test('queue: the paused reason wraps, and each Remove names its to-do', async () => {
  assert.match(queueHtml({ ...busy, why: 'Claude hit its usage limit' }, []), /class="queue-state is-paused"/)
  assert.ok(!queueHtml(busy, []).includes('is-paused'))
  const both = queueHtml({ ...busy, active: [{ id: 'x', agent: 'claude', terminalId: null }] as typeof busy.active }, [])
  assert.equal(both.match(/aria-label="Remove A deleted to-do from the queue"/g)?.length, 2)
  assert.match(await readUiCss(), /\.queue-state\.is-paused \{[^}]*white-space: normal/)
})

test('due filter menu opens from its left edge', async () => {
  assert.match(dueMenuHtml([], 'active', 'any', true, 0), /priority due-menu/)
  assert.match(await readUiCss(), /\.due-menu \.menu-list \{\n {2}right: auto;\n {2}left: 0;/)
})

test('css: prompt and reply fields, forced colours, long notes and the agent chip', async () => {
  const css = await readUiCss()
  const fields = css.match(/\n\.d-prompt textarea,\n\.d-prompt select,\n\.d-prompt input,\n\.d-reply textarea \{\n([^}]*)\}/)?.[1] ?? ''
  for (const want of ['border: 1px solid var(--field)','border-radius: var(--radius)', 'background: var(--bg)', 'color: var(--text)', 'padding:', 'min-height: 26px'])
    assert.ok(fields.includes(want), want)
  assert.match(css.slice(css.indexOf('@media (forced-colors: active)')), /\.menu-item\.is-active \{\s*outline: 2px solid Highlight/)
  assert.ok(!/\.send-note \{[^}]*max-height/.test(css), 'a long error shows whole')
  assert.match(css, /\.send-note\.is-leaving \{\s*height: 0;/)
  assert.match(css, /\n\.ag-chip \{[^}]*font-size: (11px|0\.6875rem)/)
})

test('app: the reply button names the agent, every menu scrolls into view, and a send note is announced once', async () => {
  const app = await file('src/ui/app.ts')
  assert.match(app, /`Send to \$\{agentName\(target\.agent\)\} in /)
  assert.match(app, /const list = getMenu\(\) \? shownAll\('\.menu-list:not\(\.is-closing\)'\)\[0\] \?\? null : null[\s\S]{0,60}list\.scrollIntoView/)
  assert.match(app.slice(app.indexOf('function say(')), /^function say\([^\n]*\n(?:[^\n]*\n){0,4}?\s*announce\(text\)/)
  // announce() speaks it; a live region on the line itself would say it twice.
  assert.ok(!/send-note[^\n]*role="status"/.test(await readUiView()))
})

test('app: reviewer picks are a per-to-do map in memory, dropped with the to-do or an agent no longer a choice', async () => {
  const app = await file('src/ui/app.ts')
  assert.match(app, /const reviewPicks = new Map<string, string>\(\)/)
  assert.match(app, /setReviewPick\(todo\.id, value\)/)
  assert.match(app, /reviewPicks\.set\(todoId, agent\)/)
  assert.match(app, /reviewPicks\.get\(todo\.id\)/)
  assert.match(app, /function render\(typing = false\): void \{\n {4}pruneReviewPicks\(\)/)
  assert.match(app.slice(app.indexOf('function pruneReviewPicks')), /!ids\.has\(id\) \|\| !\(\(ui\.agents \?\? AGENTS\)\.some\(\(a\) => a === agent\) \|\| isSeen\(seen, agent\)\)\) reviewPicks\.delete\(id\)/)
  assert.ok(!app.includes('reviewPick '), 'no single slot left')
})
