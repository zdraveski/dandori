import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { boardHintHtml } from './view'

const todo = (id: string, patch: Partial<Todo> = {}): Todo => ({
  id, ref: '', parentId: null, title: `T ${id}`, status: 'ready', priority: null, tags: [], project: null,
  description: '', notes: '', links: [], sessions: [], order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...patch
}) as Todo

test('a board with no to-dos at all says so in one line', () => {
  const hint = boardHintHtml([], '', 'any')
  assert.match(hint, /^<span>No to-dos yet\. Add one above/)
  assert.equal(hint.match(/<span>/g)?.length, 1, 'one line, not one per column')
})

test('a board whose to-dos a search or a filter hides says that, in words', () => {
  const todos = [todo('a', { priority: 'low' })]
  assert.match(boardHintHtml(todos, 'zzz', 'any'), /Nothing matches “zzz”\./)
  assert.match(boardHintHtml(todos, '', 'high'), /No to-dos match this filter\. Clear it/)
})

test('a board whose to-dos are all snoozed says that, not that a filter hides them', () => {
  const snoozed = (id: string): Todo => todo(id, { wait: { until: new Date(Date.now() + 3 * 60 * 60_000).toISOString() } } as Partial<Todo>)
  assert.equal(boardHintHtml([snoozed('a')], '', 'any'), '<span>1 to-do here is snoozed. It comes back by itself, and a search shows it.</span>')
  assert.equal(boardHintHtml([snoozed('a'), snoozed('b')], '', { priority: 'any', due: 'any', sort: 'due' }), '<span>2 to-dos here are snoozed. They come back by themselves, and a search shows them.</span>')
  assert.match(boardHintHtml([snoozed('a')], '', { priority: 'any', due: 'week' }), /No to-dos match this filter\. Clear it/)
})

test('a board that shows a card has no hint', () => {
  assert.equal(boardHintHtml([todo('a')], '', 'any'), '')
  assert.equal(boardHintHtml([todo('a')], 'T a', 'any'), '')
})

test('the board and the panel have a place for the hint, and draw fills it only on the board', async () => {
  for (const page of ['src/ui/board.html', 'src/ui/panel.html']) assert.match(await readFile(page, 'utf8'), /<p id="board-hint" class="filter-note" hidden><\/p>/)
  assert.match(await readUiApp(), /const hint = asBoard \? boardHintHtml\(inScope, query, narrow\(\), todos\.length\) : ''/)
})

test('an empty focus on a list that has to-dos is not called a first run', () => {
  const hint = boardHintHtml([], '', 'any', 3)
  assert.match(hint, /^<span>Nothing in this focus yet\. Add a to-do above, or pick another focus\.<\/span>$/)
  assert.ok(!hint.includes('No to-dos yet'))
})
