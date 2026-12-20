import { assert, test } from 'orca/testing'
import type { Todo } from './model'
import { applyReports, parseReports, reportFooter } from './reports'

const todo = (description: string): Todo => ({ id: 'a', ref: 'K-1', title: 'One', status: 'doing', description, notes: '', sessions: [] }) as unknown as Todo
const apply = (description: string, line: string): string => applyReports([todo(description)], parseReports(line), 5, new Set(['a'])).todos[0].description

test('a tick line checks the unchecked item of that text, and only checks', () => {
  const list = '```\n- [ ] Don’t stop\n```\n- [x] One\n   - [ ] Don’t stop\nplain'
  assert.equal(apply(list, 'tick K-1 dont STOP'), '```\n- [ ] Don’t stop\n```\n- [x] One\n   - [x] Don’t stop\nplain')
  assert.equal(apply(list, 'tick K-1 One'), list)
  assert.equal(apply(list, 'tick K-1 Two'), list)
  assert.equal(apply('- [ ] a\r\n- [ ] b', 'tick K-1 a'), '- [x] a\r\n- [ ] b')
})

test('a tick of an item longer than a report’s cap still checks it', () => {
  const item = 'word '.repeat(75) + 'end'
  assert.equal(apply(`- [ ] ${item}`, `tick K-1 ${item}`), `- [x] ${item}`)
})

test('the footer names the tick line only when asked', () => {
  assert.ok(!reportFooter('K-1', '/i').includes('tick'))
  assert.ok(reportFooter('K-1', '/i', true).includes("echo 'tick K-1 "))
})
