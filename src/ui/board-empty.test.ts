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

test('a board that shows a card has no hint', () => {
  assert.equal(boardHintHtml([todo('a')], '', 'any'), '')
  assert.equal(boardHintHtml([todo('a')], 'T a', 'any'), '')
})

test('the board and the panel have a place for the hint, and draw fills it only on the board', async () => {
  for (const page of ['src/ui/board.html', 'src/ui/panel.html']) assert.match(await readFile(page, 'utf8'), /<p id="board-hint" class="filter-note" hidden><\/p>/)
  assert.match(await readFile('src/ui/app.ts', 'utf8'), /const hint = asBoard \? boardHintHtml\(inScope, query, narrow\(\), todos\.length\) : ''/)
})

test('an empty focus on a list that has to-dos is not called a first run', () => {
  const hint = boardHintHtml([], '', 'any', 3)
  assert.match(hint, /^<span>Nothing in this focus yet\. Add a to-do above, or pick another focus\.<\/span>$/)
  assert.ok(!hint.includes('No to-dos yet'))
})
