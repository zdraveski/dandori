import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { blocksHtml, detailsHtml } from './view'

const todo = (id: string, extra: Partial<Todo> = {}): Todo => ({
  id,
  ref: `AR-${id}`,
  title: `Task ${id}`,
  status: 'ready',
  priority: null,
  tags: [],
  links: [],
  description: '',
  notes: '',
  project: null,
  parentId: null,
  sessions: [],
  codeFolder: null,
  createdAt: 1,
  updatedAt: 1,
  ...extra
} as Todo)

const ids = (html: string): string[] => [...html.matchAll(/data-id="([^"]*)"/g)].map((m) => m[1]!)

test('a to-do lists the open ones waiting on it, by id or by address, and opens them', () => {
  const all = [todo('1'), todo('2', { wait: { by: '1' } }), todo('3', { wait: { by: 'ar-1' } }), todo('4', { wait: { by: '2' } }), todo('5')]
  const html = blocksHtml(all[0]!, all)
  assert.deepEqual(ids(html), ['2', '3'])
  assert.ok(html.includes('data-action="open"'))
})

test('nothing is held up by a done to-do, and a done one no longer waits', () => {
  const done = todo('1', { status: 'done' })
  assert.equal(blocksHtml(done, [done, todo('2', { wait: { by: '1' } })]), '')
  const open = todo('1')
  assert.equal(blocksHtml(open, [open, todo('2', { status: 'done', wait: { by: '1' } })]), '')
  assert.equal(blocksHtml(open, [open, todo('2')]), '')
})

test('the details have the row, hidden until something waits, and fill it', async () => {
  assert.ok(detailsHtml(todo('1'), 'panel').includes('<div class="prop prop-top" id="d-blocks-row" hidden>'))
  const app = await readUiApp()
  assert.match(app, /blocksHtml\(todo, todos\)/)
})
