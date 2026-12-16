import { assert, test } from 'orca/testing'
import { makeNote, parseNotes, setPinned, updateNote } from './notes'
import * as old from './notes-v081-fixture'

// Rollback: version 0.8.1 must keep working on notes this build wrote. Its code (the fixture) is run on them here.
const pinned = setPinned(makeNote({ body: '# Plan\n- [ ] one', source: 'plan.md' }, 'a', 1000), true)
const plain = makeNote({ body: 'Plain' }, 'b', 2000)
const stored = JSON.parse(JSON.stringify([pinned, plain])) as unknown

test('0.8.1 reads notes with a pinned field: none is dropped, the field stays', () => {
  const read = old.parseNotes(stored)
  assert.equal(read.length, 2, 'isNote ignores the extra field, so no note is filtered out')
  assert.deepEqual(read[0], { ...pinned }, 'the note is whole, pinned included')
  assert.equal((read[0] as { pinned?: boolean }).pinned, true)
})

test('0.8.1 edits a pinned note: the text changes, the pin is kept (it spreads the note)', () => {
  const [first] = old.parseNotes(stored)
  const edited = old.updateNote(first, { body: '# Plan B\n- [x] one' }, 5000)
  assert.equal(edited.title, 'Plan B')
  assert.equal(edited.updatedAt, 5000)
  assert.equal((edited as { pinned?: boolean }).pinned, true, 'a downgrade then an edit does not lose the pin')
  // And what it writes back, this build reads again.
  const again = parseNotes(JSON.parse(JSON.stringify([edited, ...old.parseNotes(stored).slice(1)])))
  assert.equal(again[0].pinned, true)
  assert.equal(again[0].body, '# Plan B\n- [x] one')
})

test('0.8.1 notes (no field) read in this build as not pinned, and this build edits them without adding one', () => {
  const written = JSON.parse(JSON.stringify([old.makeNote({ body: 'Old note' }, 'o', 10)])) as unknown
  const [note] = parseNotes(written)
  assert.equal(note.pinned, undefined)
  assert.ok(!('pinned' in updateNote(note, { body: 'Newer' }, 20)), 'an edit of an unpinned note writes no pinned key')
  assert.ok(!('pinned' in setPinned(setPinned(note, true), false)), 'unpinned is absent, not false')
})

test('a stored pinned that is not true is dropped on read, and the rest of the note stays', () => {
  const odd = [{ ...plain, pinned: 'yes' }, { ...plain, id: 'c', pinned: false }, { ...plain, id: 'd', pinned: true }]
  const read = parseNotes(odd)
  assert.deepEqual(read.map((n) => n.pinned), [undefined, undefined, true])
  assert.deepEqual(read.map((n) => n.id), ['b', 'c', 'd'])
  assert.ok(read.every((n) => n.body === 'Plain'))
})
