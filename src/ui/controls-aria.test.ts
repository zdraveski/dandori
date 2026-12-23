import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { splitAria } from './notes-view'
import { detailsHtml, detailsPriorityHtml, detailsStatusHtml } from './view'

const todo = { id: 'a', ref: '', title: 't', status: 'doing', priority: null, sessions: [] } as never

const stops = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((m) => `${/data-value="([^"]+)"/.exec(m[0])?.[1]}:${/tabindex="(-?\d)"/.exec(m[0])?.[1]}`)

test('a radio group is one tab stop: the checked choice', () => {
  assert.deepEqual(stops(detailsStatusHtml(todo)), ['backlog:-1', 'ready:-1', 'doing:0', 'review:-1', 'done:-1'])
  assert.deepEqual(stops(detailsPriorityHtml(todo)), ['high:-1', 'med:-1', 'low:-1', 'none:0'])
})

test('app: arrows, Home and End move along a radio group and choose; the settings segments keep focus', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const keys = app.slice(app.indexOf('function radioKey('), app.indexOf('function tabKey('))
  assert.match(keys, /\[role="radiogroup"\]/)
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End']) assert.ok(keys.includes(`'${key}'`), key)
  assert.match(keys, /\.click\(\)/)
  assert.match(app, /if \(radioKey\(event\)\) return/)
  assert.match(app, /case 'set-subs':\s*keepFocus\(target,/)
  assert.match(app, /case 'set-theme':\s*keepFocus\(target,/)
})

test('the scratchpad divider says where it stands', async () => {
  assert.deepEqual(splitAria(0.351), { 'aria-valuemin': '15', 'aria-valuemax': '85', 'aria-valuenow': '35', 'aria-valuetext': 'Scratchpad 35%' })
  const notes = await readFile('src/ui/notes.ts', 'utf8')
  assert.equal(notes.match(/showSplit\(/g)?.length, 2, 'on render and on every move')
})

test('the Until field keeps a half-typed time when the whole window loses focus', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /field\.id === 'd-wait-until'\) \{\s*(\/\/[^\n]*\n\s*)?if \(document\.hasFocus\(\)\) saveWaitUntil\(field\)/)
})

test('the blocker field’s name starts with the word it shows', () => {
  assert.match(detailsHtml(todo, 'panel'), /<span class="wait-name" aria-hidden="true">After<\/span>[^\n]*aria-label="After another to-do"/)
})

test('the button that sends to a running agent says so', async () => {
  const view = await readFile('src/ui/view.ts', 'utf8')
  assert.match(view, /'Send to running agent'/)
  for (const file of ['src/ui/view.ts', 'src/ui/guide.ts', 'docs/guide.md']) assert.ok(!(await readFile(file, 'utf8')).includes('Start in Current Session'), file)
})

test('app: on Status the arrows only move the focus, since each choice is saved at once', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const keys = app.slice(app.indexOf('function radioKey('), app.indexOf('function tabKey('))
  assert.match(keys, /next\.dataset\.action !== 'set-status'\) next\.click\(\)/)
})

test('app: a retried project rename moves the view to the new name', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const change = app.slice(app.indexOf('function changeProject('), app.indexOf('function commitRename('))
  assert.match(change, /const follow = [\s\S]*retriable\([^\n]*follow,/)
})
