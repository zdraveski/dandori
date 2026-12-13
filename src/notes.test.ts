import { assert, test } from 'orca/testing'
import { clampSplit, isMarkdownFile, makeNote, parseNotes, parseNotesUi, titleOf, updateNote, type Note } from './notes'

test('a title comes from the first heading, else the first line, without marks', () => {
  assert.equal(titleOf('intro line\n\n## Release **plan**'), 'Release plan')
  assert.equal(titleOf('\n- [ ] Buy `milk` [here](https://x.dev)\nmore'), 'Buy milk here')
  assert.equal(titleOf('```\n# not a heading\n```'), 'Untitled')
  assert.equal(titleOf(''), 'Untitled')
  assert.ok(titleOf('x'.repeat(400)).length <= 120)
})

test('H4-9: underscores inside words stay in a title; a long title is not cut inside an emoji', () => {
  assert.equal(titleOf('snake_case_name here'), 'snake_case_name here')
  assert.equal(titleOf('_em_ and __strong__'), 'em and strong')
  const title = titleOf('a'.repeat(118) + '\u{1F600}' + 'bb')
  assert.ok(!/[\ud800-\udbff]…$/.test(title), 'no lone surrogate before the ellipsis')
})

test('a derived title follows the body; a title set by hand stays', () => {
  const note = makeNote({ body: '# One' }, 'a', 1)
  assert.deepEqual(note, { id: 'a', title: 'One', body: '# One', source: null, createdAt: 1, updatedAt: 1 })
  assert.equal(updateNote(note, { body: '# Two' }, 2).title, 'Two')
  const named = makeNote({ title: ' Mine ', body: '# One', source: ' a.md ' }, 'b', 1)
  assert.equal(named.source, 'a.md')
  assert.equal(updateNote(named, { body: '# Two' }, 2).title, 'Mine')
  assert.equal(updateNote(named, { title: '' }, 2).title, 'One', 'an empty title goes back to the derived one')
})

test('H4-9 fix round: a title stored by the old rule (underscores stripped, cut mid-emoji) still follows the body', () => {
  const stored = (title: string, body: string): Note => ({ id: 'a', title, body, source: null, createdAt: 1, updatedAt: 1 })
  // Stored before the H4-9 fix: the old rule dropped the underscore inside the word.
  const old = stored('myvar notes', '# my_var notes')
  assert.equal(titleOf(old.body), 'my_var notes')
  assert.equal(updateNote(old, { body: '# my_var notes v2' }, 2).title, 'my_var notes v2', 'the old derived title follows the body')
  // Stored before the fix: the old cut left the high half of a pair before the ellipsis.
  const body = 'a'.repeat(118) + '\u{1F600}' + 'bb'
  const lone = stored('a'.repeat(118) + '\ud83d…', body)
  assert.equal(updateNote(lone, { body: '# Two' }, 2).title, 'Two', 'a title cut by the old rule still follows the body')
  // A title set by hand never follows.
  assert.equal(updateNote(stored('Mine', '# my_var notes'), { body: '# other' }, 2).title, 'Mine')
  assert.equal(updateNote(stored('myvar', '# my_var notes'), { body: '# other' }, 2).title, 'myvar', 'only the whole old title counts as derived')
})

test('stored notes and pane prefs are read defensively', () => {
  assert.deepEqual(parseNotes([{ id: 1 }, null, makeNote({ body: 'x' }, 'a', 1)]).map((n) => n.id), ['a'])
  assert.deepEqual(parseNotes('nope'), [])
  assert.deepEqual(parseNotesUi(null), { split: 0.5, collapsed: false, selected: null })
  assert.equal(parseNotesUi({ split: 3 }).split, 0.85)
  assert.equal(clampSplit(0), 0.15)
})

test('only markdown files open as notes', () => {
  assert.ok(isMarkdownFile('README.md', ''))
  assert.ok(isMarkdownFile('notes.MARKDOWN', ''))
  assert.ok(isMarkdownFile('clip', 'text/markdown'))
  assert.ok(!isMarkdownFile('photo.png', 'image/png'))
  assert.ok(!isMarkdownFile('data.json', 'text/plain'))
})
