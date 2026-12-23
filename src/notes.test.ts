import { assert, test } from 'orca/testing'
import { acceptEdit, clampSplit, fitsNote, handTitle, isMarkdownFile, makeNote, NOTE_BYTES, noteBytes, parseNotes, parseNotesUi, pinnedFirst, setPinned, titleOf, updateNote, type Note } from './notes'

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

test('a code block before the heading or the first line does not hide them from the title', () => {
  assert.equal(titleOf('```\ncode\n```\n# Real title'), 'Real title')
  assert.equal(titleOf('```\n# code\n```\nplain line'), 'plain line')
  assert.equal(titleOf('```\r\ncode\r\n```\r\n# Real title'), 'Real title')
})

test('an image at the start gives its alt text, and one without any is passed over', () => {
  assert.equal(titleOf('![Diagram](https://x.com/a.png)\nHello'), 'Diagram')
  assert.equal(titleOf('![](a.png)\nHello'), 'Hello')
  assert.equal(titleOf('![](a.png)'), 'Untitled')
})

test('a title loses only the marks that form emphasis; code in it stays as written', () => {
  assert.equal(titleOf('Buy ~10 apples'), 'Buy ~10 apples')
  assert.equal(titleOf('Area = 2 * 3 * 4'), 'Area = 2 * 3 * 4')
  assert.equal(titleOf('# Use `*args` and `**kwargs`'), 'Use *args and **kwargs')
  assert.equal(titleOf('*args and **kwargs'), '*args and **kwargs')
  assert.equal(titleOf('***all*** ~~gone~~ *em* **a *b* c** **use `x_` now**'), 'all gone em a b c use x_ now')
  const started = Date.now()
  for (const mark of ['`', '*', '**a ', '~~', '`a', '![', '_']) titleOf(mark.repeat(60_000))
  assert.ok(Date.now() - started < 3000, 'long runs of marks stay quick')
})

test('a title derived by the rule before it kept code, images and lone marks still follows the body', () => {
  const stored = (title: string, body: string): Note => ({ id: 'a', title, body, source: null, createdAt: 1, updatedAt: 1 })
  for (const [title, body] of [
    ['Untitled', '```\ncode\n```\n# Real title'],
    ['!Diagram', '![Diagram](https://x.com/a.png)'],
    ['Buy 10 my_apples', 'Buy ~10 my_apples']
  ]) {
    assert.equal(handTitle(stored(title, body)), '', title)
    assert.equal(updateNote(stored(title, body), { body: '# Two' }, 2).title, 'Two', title)
  }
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
  assert.deepEqual(parseNotesUi(null), { split: 0.24, collapsed: true, selected: null })
  assert.equal(parseNotesUi({ collapsed: false }).collapsed, false)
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

test('the note cap counts UTF-8 bytes of the stored text: CJK 3, emoji 4, newline and quote 2', () => {
  assert.equal(noteBytes('abc'), 3)
  assert.equal(noteBytes('\u6f22'), 3)
  assert.equal(noteBytes('\u{1F600}'), 4)
  assert.equal(noteBytes('\n"'), 4)
  const cjk = NOTE_BYTES / 3
  assert.ok(fitsNote('\u6f22'.repeat(cjk)), 'exactly at the cap fits')
  assert.ok(!fitsNote('\u6f22'.repeat(cjk + 1)), 'one character over does not')
  assert.ok(fitsNote('\u{1F600}'.repeat(NOTE_BYTES / 4)))
  assert.ok(!fitsNote('\u{1F600}'.repeat(NOTE_BYTES / 4 + 1)))
  assert.ok(fitsNote('\n'.repeat(NOTE_BYTES / 2)) && !fitsNote('\n'.repeat(NOTE_BYTES / 2 + 1)))
  assert.ok(fitsNote('a'.repeat(NOTE_BYTES)) && !fitsNote('a'.repeat(NOTE_BYTES + 1)))
  assert.ok(fitsNote('# short note\n- [ ] one'), 'existing short notes are unchanged')
})

test('a note at the cap with its envelope stays under one stored value (262142 bytes)', () => {
  const note = makeNote({ title: 'T'.repeat(200), body: '\n'.repeat(NOTE_BYTES / 2), source: 's'.repeat(300) }, 'id-0123456789', 1)
  assert.ok(new TextEncoder().encode(JSON.stringify(note)).length <= 262_142)
})

test('acceptEdit: an edit that fits is kept; an insertion past the cap is cut and the rest is untouched', () => {
  assert.deepEqual(acceptEdit('ab', 'abc'), { text: 'abc', cut: false, caret: 3 })
  const full = 'a'.repeat(NOTE_BYTES - 3)
  const pasted = acceptEdit(full, `${full.slice(0, 10)}${'\u6f22'.repeat(100)}${full.slice(10)}`)
  assert.ok(pasted.cut && fitsNote(pasted.text))
  assert.equal(pasted.text, `${full.slice(0, 10)}\u6f22${full.slice(10)}`, 'one 3-byte character still fit; the existing text is whole')
  assert.equal(pasted.caret, 11)
  const emoji = acceptEdit('x'.repeat(NOTE_BYTES - 1), `${'x'.repeat(NOTE_BYTES - 1)}\u{1F600}`)
  assert.equal(emoji.text, 'x'.repeat(NOTE_BYTES - 1), 'half an emoji is never kept')
  assert.ok(emoji.cut)
})

test('acceptEdit: a text already over the cap may shrink but not grow', () => {
  const over = 'a'.repeat(NOTE_BYTES + 50)
  assert.equal(acceptEdit(over, over.slice(0, -1)).cut, false)
  assert.equal(acceptEdit(over, `${over}b`).text, over)
})

/** A high surrogate with no low one after it, or a low one with no high one before it. */
const loneSurrogate = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

test('acceptEdit: an edit never ends or starts on half a surrogate pair', () => {
  // U+1F600 and U+1F601 share their high surrogate (D83D): the shared head ends between the halves.
  const prev = `${'x'.repeat(NOTE_BYTES - 4)}\u{1F600}`
  const swapped = acceptEdit(prev, `${'x'.repeat(NOTE_BYTES - 4)}\u{1F601}\u{1F601}`)
  assert.equal(swapped.text, `${'x'.repeat(NOTE_BYTES - 4)}\u{1F601}`)
  assert.ok(swapped.cut && !loneSurrogate.test(swapped.text) && fitsNote(swapped.text))
  // U+1F600 and U+1FA00 share their low surrogate (DE00): the shared tail starts between the halves.
  const front = `\u{1F600}${'x'.repeat(NOTE_BYTES - 4)}`
  const before = acceptEdit(front, `\u{1FA00}\u{1FA00}${'x'.repeat(NOTE_BYTES - 4)}`)
  assert.equal(before.text, `\u{1FA00}${'x'.repeat(NOTE_BYTES - 4)}`)
  assert.ok(before.cut && !loneSurrogate.test(before.text) && fitsNote(before.text))
  assert.equal(before.caret, 2)
})

test('acceptEdit: property check, random edits at the cap always fit, keep the rest, and never leave a lone surrogate', () => {
  let seed = 20261215
  const random = (n: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * n)
  }
  const pieces = ['a', '\n', '"', '\u6f22', '\u{1F600}', '\u{1F601}', '\u{1F602}', '\u{1FA00}', '\u{1F64F}']
  const some = (max: number): string => Array.from({ length: random(max + 1) }, () => pieces[random(pieces.length)]).join('')
  for (let i = 0; i < 200; i++) {
    const cluster = some(6)
    const prev = `${'a'.repeat(NOTE_BYTES - noteBytes(cluster) - random(9))}${cluster}`
    assert.ok(fitsNote(prev))
    let start = Math.max(0, prev.length - random(14))
    let end = Math.min(prev.length, start + random(8))
    if (/[\ud800-\udbff]/.test(prev[start - 1] ?? '')) start--
    if (/[\ud800-\udbff]/.test(prev[end - 1] ?? '')) end++
    const next = `${prev.slice(0, start)}${some(6)}${prev.slice(end)}`
    const got = acceptEdit(prev, next)
    const label = `edit ${i}: ${JSON.stringify([start, end, next.slice(start, start + 12)])}`
    assert.ok(fitsNote(got.text), `${label} fits`)
    assert.ok(!loneSurrogate.test(got.text), `${label} has no lone surrogate`)
    assert.ok(got.caret >= 0 && got.caret <= got.text.length, `${label} caret`)
    assert.ok(got.text.startsWith(prev.slice(0, start)), `${label} keeps what comes before the edit`)
    assert.ok(got.caret >= start, `${label} caret is not before the edit`)
    if (!got.cut) assert.equal(got.text, next, label)
    else assert.ok(next.endsWith(got.text.slice(got.caret)), `${label} keeps what follows the edit`)
  }
})


test('pin: set and cleared without touching updatedAt; stored only while true; pinned notes sort first, stably', () => {
  const a = makeNote({ body: 'A' }, 'a', 1)
  const pinnedA = setPinned(a, true)
  assert.deepEqual(pinnedA, { ...a, pinned: true })
  assert.equal(pinnedA.updatedAt, a.updatedAt, 'a pin is not an edit')
  assert.deepEqual(setPinned(pinnedA, false), a)
  assert.ok(!('pinned' in setPinned(pinnedA, false)))
  assert.equal(updateNote(pinnedA, { body: 'A2' }, 9).pinned, true, 'an edit keeps the pin')
  const [b, c, d, e] = ['b', 'c', 'd', 'e'].map((id, i) => makeNote({ body: id }, id, i))
  assert.deepEqual(pinnedFirst([b, setPinned(c, true), d, setPinned(e, true)]).map((n) => n.id), ['c', 'e', 'b', 'd'])
  assert.deepEqual(pinnedFirst([]), [])
  const input = [b, setPinned(c, true)]
  pinnedFirst(input)
  assert.deepEqual(input.map((n) => n.id), ['b', 'c'], 'the list given is not reordered')
})

test('handTitle: empty for a derived title, else the title set by hand; clearing it derives again', () => {
  const made = makeNote({ body: '# Plan\nmore' }, 'a', 1)
  assert.equal(handTitle(made), '')
  const named = updateNote(made, { title: 'Mine' }, 2)
  assert.equal(handTitle(named), 'Mine')
  assert.equal(updateNote(named, { body: '# Other' }, 3).title, 'Mine', 'a hand-set title stays')
  const cleared = updateNote(named, { title: '' }, 4)
  assert.equal(handTitle(cleared), '')
  assert.equal(updateNote(cleared, { body: '# Other' }, 5).title, 'Other', 'derived again, follows the body')
})

test('underscores beside a combining mark stay inside their word', () => {
  for (const word of ['की_बात', 'ที่_นี่', 'cafe\u0301_x']) assert.equal(titleOf(word), word)
  assert.equal(titleOf('\u26a0\ufe0f_careful_'), '\u26a0\ufe0fcareful', 'a mark on a symbol makes no word')
})

test('a title stays quick on long runs of brackets and underscores', () => {
  const started = Date.now()
  titleOf('['.repeat(100_000))
  titleOf(`a${'_'.repeat(100_000)}a`)
  titleOf(`a${'\u0301'.repeat(100_000)}a`)
  assert.equal(titleOf('a [[b](c) [d](e)'), 'a [b d', 'links read as before')
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`)
})
