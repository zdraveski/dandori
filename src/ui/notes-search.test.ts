import { assert, test } from 'orca/testing'
import { foldChar } from '../fold'
import { makeNote, type Note } from '../notes'
import { createSearchIndex, foundText, foldText, markHtml, noMatchHtml, QUERY_MAX, searchNotes, SNIPPET_MAX, SNIPPET_WINDOW, snippetOf, TOKENS_MAX, tokensOf } from './notes-search'

const note = (id: string, body: string, title?: string): Note => makeNote({ body, title }, id, 1)
const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

test('snippetOf: marks stripped, title line and code fences skipped, lines joined', () => {
  const body = '# Release plan\n\n- [ ] **ship** the [site](https://x.dev)\n> quoted `code`\n```js\nconst a = 1\n```\n---\n1. one\n| a | b |\n|---|---|'
  assert.equal(snippetOf(body), 'ship the site · quoted code · const a = 1 · one · a b')
  assert.equal(snippetOf('# Only a title'), '', 'nothing but the title: no snippet')
  assert.equal(snippetOf('Same\nSame again'), 'Same again', 'only the first repeat of the title is left out')
  assert.equal(snippetOf('intro\n## Release plan\ntext', '', 'Release plan'), 'intro · text', 'a hand-set or later title is left out wherever it is')
  assert.equal(snippetOf('snake_case_name and _em_', '', 'x'), 'snake_case_name and em')
  assert.equal(snippetOf('![alt text](a.png) after', '', 'x'), 'alt text after')
  assert.equal(snippetOf('a [wiki](https://x.org/A_(b)) link', '', 'x'), 'a wiki link')
  assert.equal(snippetOf(''), '')
})

test('snippetOf: only marks that form emphasis go, and code stays as written', () => {
  assert.equal(snippetOf('T\nBuy ~10 apples, 2 * 3 * 4\nuse `**kwargs` **now**'), 'Buy ~10 apples, 2 * 3 * 4 · use **kwargs now')
  assert.equal(snippetOf('Buy ~10 apples\nmore', '', 'Buy 10 apples'), 'more', 'a title stored by the older rule still counts as the first line')
})

test('snippetOf: cut by character with an ellipsis, never inside an emoji', () => {
  const long = `T\n${'word '.repeat(100)}`
  const cut = snippetOf(long)
  assert.ok(cut.endsWith('…') && [...cut].length <= SNIPPET_MAX + 1)
  const emoji = snippetOf(`T\n${'\u{1F600}'.repeat(400)}`)
  assert.ok(!lone.test(emoji), 'no half of a surrogate pair')
  assert.equal([...emoji].length, SNIPPET_MAX + 1)
  const family = '\u{1F468}‍\u{1F469}‍\u{1F467}'
  const joined = snippetOf(`T\n${family.repeat(200)}`)
  assert.ok(!lone.test(joined))
  assert.equal(joined.slice(0, -1).split(family).join(''), '', 'only whole family emoji, no joiner left over')
  assert.equal(snippetOf('T\n漢字'.repeat(1)), '漢字')
})

test('snippetOf: with a search the snippet starts before the first match, and the match is in it', () => {
  const body = `T\n${'filler '.repeat(60)}the needle is here ${'tail '.repeat(60)}`
  const s = snippetOf(body, 'NEEDLE')
  assert.ok(s.startsWith('…') && s.endsWith('…'))
  assert.ok(s.includes('needle'))
  assert.equal(snippetOf(body, 'zzz'), snippetOf(body), 'no match: the start, as without a search')
  assert.equal(snippetOf(body, '   '), snippetOf(body))
  assert.equal(snippetOf('T\nshort needle line', 'needle'), 'short needle line', 'near the start nothing is cut off')
  const accent = snippetOf(`T\n${'x '.repeat(80)}café au lait`, 'CAFE')
  assert.ok(accent.includes('café'))
})

test('search: every word must be found in the title or the text, any case, accents ignored', () => {
  const a = note('a', '# Café plan\nbuy MILK and eggs')
  const b = note('b', '# Other\nmilk only')
  const c = note('c', 'x', 'Title with milk')
  const all = [a, b, c]
  assert.deepEqual(searchNotes(all, 'milk').map((n) => n.id), ['a', 'b', 'c'])
  assert.deepEqual(searchNotes(all, 'cafe milk').map((n) => n.id), ['a'])
  assert.deepEqual(searchNotes(all, 'CAFÉ').map((n) => n.id), ['a'])
  assert.deepEqual(searchNotes(all, 'eggs   milk\t').map((n) => n.id), ['a'], 'words in any order, any spacing')
  assert.deepEqual(searchNotes(all, 'title milk').map((n) => n.id), ['c'], 'a word in the title, one in the text of another is not a match')
  assert.deepEqual(searchNotes(all, 'nope'), [])
  assert.deepEqual(searchNotes(all, '').map((n) => n.id), ['a', 'b', 'c'], 'empty: all, in order')
  assert.deepEqual(searchNotes(all, '  \n ').map((n) => n.id), ['a', 'b', 'c'])
  assert.equal(foldText('Ångström İ'), 'angstrom i')
})

test('search: queries with regex characters, emoji, CJK and no end are plain text', () => {
  const a = note('a', 'cost (a+b)* [x] ^$ \\d? .*')
  assert.deepEqual(searchNotes([a], '(a+b)*').map((n) => n.id), ['a'])
  assert.deepEqual(searchNotes([a], '[x] ^$').map((n) => n.id), ['a'])
  assert.deepEqual(searchNotes([a], '\\d?').map((n) => n.id), ['a'])
  assert.deepEqual(searchNotes([a], '.*').map((n) => n.id), ['a'])
  assert.deepEqual(searchNotes([a], 'a.b'), [], '. is a dot, not any character')
  const e = note('e', 'party \u{1F389} time 漢字 é')
  assert.deepEqual(searchNotes([e], '\u{1F389}').map((n) => n.id), ['e'])
  assert.deepEqual(searchNotes([e], '漢字').map((n) => n.id), ['e'])
  // Half of a pair (a pasted fragment) matches the emoji it belongs to, and the mark takes the whole emoji.
  assert.equal(searchNotes([e], '\ud83c').length, 1)
  assert.equal(markHtml('a \u{1F389} b', ['\ud83c']), 'a <mark>\u{1F389}</mark> b')
  assert.equal(searchNotes([e], '\udf89 🎉').length, 1)
  assert.deepEqual(tokensOf('a a  b'), ['a', 'b'], 'repeated and empty words dropped')
  assert.equal(tokensOf('x '.repeat(100).replace(/x/g, (m, i) => String(i))).length, TOKENS_MAX, 'at most 20 words count')
  assert.equal(TOKENS_MAX, 20)
  const nine = Array.from({ length: 9 }, (_, i) => `w${i}`)
  assert.deepEqual(searchNotes([note('n', nine.join(' '))], nine.join(' ')).map((n) => n.id), ['n'], 'nine words are all looked for')
  assert.deepEqual(searchNotes([note('n', nine.slice(0, 8).join(' '))], nine.join(' ')), [], 'the ninth word counts: it is not in the note')
  const huge = 'q'.repeat(QUERY_MAX * 50)
  assert.equal(tokensOf(huge)[0].length, QUERY_MAX, 'a very long search text is cut')
  assert.deepEqual(searchNotes([a], huge), [])
})

test('highlights: matches in <mark>, everything else escaped first, nothing injected', () => {
  assert.equal(markHtml('Plan the Plan', ['plan']), '<mark>Plan</mark> the <mark>Plan</mark>')
  assert.equal(markHtml('a <b>x</b> & "q"', ['x']), 'a &lt;b&gt;<mark>x</mark>&lt;/b&gt; &amp; &quot;q&quot;')
  assert.equal(markHtml('<script>alert(1)</script>', ['script']), '&lt;<mark>script</mark>&gt;alert(1)&lt;/<mark>script</mark>&gt;')
  assert.equal(markHtml('a &lt; b', ['lt']), 'a &amp;<mark>lt</mark>; b', 'an entity typed in a note is shown as typed, and a search for its letters cannot reach into the escape')
  assert.equal(markHtml('x < y', ['<']), 'x <mark>&lt;</mark> y', 'a query of markup characters marks the escaped text')
  assert.equal(markHtml('x & y', ['amp']), 'x &amp; y', 'the escape is not searched')
  assert.equal(markHtml('Café CAFE', ['cafe']), '<mark>Café</mark> <mark>CAFE</mark>', 'a mark covers the whole accented letter')
  assert.equal(markHtml('cafe\u0301', ['cafe']), '<mark>cafe\u0301</mark>', 'NFD combining accent stays inside </mark>')
  assert.equal(markHtml('e\u0302\u0323x', ['e']), '<mark>e\u0302\u0323</mark>x', 'stacked combining marks stay attached to their base')
  assert.equal(markHtml('\u0301a', ['a']), '\u0301<mark>a</mark>', 'leading combining mark stays outside the match')
  assert.equal(markHtml('plain', []), 'plain')
  assert.equal(markHtml('abc abd', ['ab', 'abc']), '<mark>abc</mark> <mark>ab</mark>d', 'overlapping words merge')
  assert.equal(markHtml('\u{1F389} go', ['go']), '\u{1F389} <mark>go</mark>')
  const out = markHtml('<img src=x onerror=alert(1)> "><svg/onload=1>', tokensOf('img svg onload'))
  assert.ok(!/<(?!\/?mark>)/.test(out), 'the only tags are <mark> and </mark>')
})

test('foundText and the empty result', () => {
  assert.equal(foundText(3, 12, 'a'), '3 of 12 notes')
  assert.equal(foundText(1, 1, 'a'), '1 of 1 note')
  assert.equal(foundText(0, 12, 'a'), 'No notes match')
  assert.equal(foundText(12, 12, ''), '12 notes')
  assert.equal(foundText(5, 5, '  '), '5 notes')
  assert.equal(noMatchHtml('<b>x</b>'), '<p class="notes-empty">No notes match “&lt;b&gt;x&lt;/b&gt;”.</p>')
  const long = noMatchHtml('w'.repeat(200))
  assert.ok(long.includes('…') && long.length < 120)
})

// The reference for foldText: one character at a time, as the search has always folded.
const foldEach = (text: string): string => {
  let out = ''
  for (const ch of text) out += foldChar(ch)
  return out
}

test('foldText gives what folding one character at a time gives: ASCII, accents, Greek, Hangul, CJK, half pairs', () => {
  const samples = ['', 'Plain ASCII 123', 'Ångström İstanbul ΚΕΛΒΙΝ K ﬁ ǅ', 'ΟΔΟΣ Σ σ ς ΑΣ ΑΣ.', '한국어 漢字 かな', 'é ạ̈ x', '\ud83c lone \udf89 pair \u{1F389}', 'Mixed é and É and ASCII Z', 'Kİ ẞ ß', 'x\u0000y\n\t']
  for (const text of samples) assert.equal(foldText(text), foldEach(text), JSON.stringify(text))
})

test('the search index finds what searchNotes finds, folds a note once, and folds again only a note whose text changed', () => {
  let calls = 0
  const index = createSearchIndex((text) => (calls++, foldText(text)))
  const notes = [note('a', '# Café plan\nbuy MILK'), note('b', '# Other\nmilk only'), note('c', 'x', 'Title with milk')]
  for (const query of ['milk', 'cafe milk', 'nope', 'title milk']) assert.deepEqual(index.search(notes, query), searchNotes(notes, query), query)
  assert.equal(calls, 3, 'each of the 3 notes was folded once, for 4 searches')
  calls = 0
  index.search(notes, 'milk plan')
  index.search(notes, 'cafe')
  assert.equal(calls, 0, 'more words over the same notes: nothing is folded again')
  const read = notes.map((n) => ({ ...n }))
  index.search(read, 'milk')
  assert.equal(calls, 0, 'a reload gives new objects with the same text: still nothing')
  assert.equal(index.size(), 3, 'a hit keeps one entry per note')
  const edited = read.map((n) => (n.id === 'b' ? { ...n, body: '# Other\nsilk only' } : n))
  assert.deepEqual(index.search(edited, 'milk').map((n) => n.id), ['a', 'c'], 'an edit that keeps the length and the time is seen: the cache compares the text')
  assert.equal(calls, 1, 'only the changed note is folded again')
  index.search([edited[0]], 'milk')
  index.search(edited, 'milk')
  assert.equal(calls, 3, 'a note that was not in a search is dropped from the cache, and folded again when it is back')
})

test('the search index keeps nothing after a search with no words, and nothing after clear', () => {
  let calls = 0
  const index = createSearchIndex((t) => (calls++, foldText(t)))
  const notes = [note('a', 'milk'), note('b', 'silk')]
  index.search(notes, 'milk')
  assert.equal(index.size(), 2)
  assert.deepEqual(index.search(notes, '   ').map((n) => n.id), ['a', 'b'], 'no words: all notes, none folded')
  assert.equal(calls, 2)
  assert.equal(index.size(), 0, 'an empty query prunes the cache')
  index.search(notes.map((n) => ({ ...n })), 'milk')
  assert.equal(calls, 4, 'folded again after the prune')
  assert.equal(index.size(), 2)
  index.search(notes.map((n) => ({ ...n })), 'milk')
  assert.equal(calls, 4, 'a hit folds nothing')
  assert.equal(index.size(), 2, 'a hit keeps one entry per note')
  index.clear()
  assert.equal(index.size(), 0)
})

test('a large corpus: 200 notes of 200 KB are folded once, the next search reuses them and is quick', () => {
  const line = 'The quick brown fox jumps over the lazy dog, café and 漢字 notes.\n'
  const text = line.repeat(Math.ceil(200_000 / line.length)).slice(0, 200_000)
  const notes = Array.from({ length: 200 }, (_, i) => note(`n${i}`, `# Note ${i}\n${text}needle${i % 7}`))
  let calls = 0
  const index = createSearchIndex((t) => (calls++, foldText(t)))
  const first = performance.now()
  const found = index.search(notes, 'needle3 FOX')
  const firstMs = performance.now() - first
  assert.equal(found.length, notes.filter((_, i) => i % 7 === 3).length, 'a word found at the very end of a 200 KB note still lists it')
  assert.equal(calls, 200)
  const second = performance.now()
  index.search(notes, 'needle3 fox lazy')
  index.search(notes, 'needle4')
  const secondMs = performance.now() - second
  assert.equal(calls, 200, 'the second and third search fold nothing')
  assert.ok(secondMs < 2000, `two searches over 40 MB took ${secondMs} ms`)
  assert.ok(firstMs < 20_000, `the first search over 40 MB took ${firstMs} ms`)
  // The rows: a snippet reads a bounded part of each note (here a word that is not in that part, the longest read), so 200 rows of such notes stay quick too.
  const rows = performance.now()
  for (const n of notes) snippetOf(n.body, 'needle3', n.title)
  const rowsMs = performance.now() - rows
  assert.ok(rowsMs < 5000, `200 snippets took ${rowsMs} ms`)
})

test('snippets look in the first SNIPPET_WINDOW characters; a word found only further down still lists the note', () => {
  assert.equal(SNIPPET_WINDOW, 20_000)
  const deep = `T\n${'filler '.repeat(4000)}the needle is deep`
  assert.ok(deep.length > SNIPPET_WINDOW + 1000)
  assert.deepEqual(searchNotes([note('d', deep)], 'needle').map((n) => n.id), ['d'], 'the whole text is searched')
  assert.equal(snippetOf(deep, 'needle'), snippetOf(deep), 'its snippet is the start of the text, nothing to mark')
  assert.ok(!snippetOf(deep, 'needle').includes('needle'))
  const inside = `T\n${'filler '.repeat(2500)}the needle is here ${'tail '.repeat(60)}`
  const s = snippetOf(inside, 'needle')
  assert.ok(s.startsWith('…') && s.includes('needle'), 'a match inside the window shows')
  const cut = snippetOf(`T\nshort\n${'\n'.repeat(SNIPPET_WINDOW)}tail`)
  assert.equal(cut, 'short…', 'text beyond the window is not read, and the ellipsis says there may be more')
  const edge = snippetOf(`T\n${'a '.repeat(9990)}needle ${'\u{1F600}'.repeat(50)}`, 'needle')
  assert.ok(edge.includes('needle') && edge.includes('\u{1F600}'), 'a match just inside the window shows with what follows it')
  assert.ok(!lone.test(edge), 'the window ends between two emoji, never inside one')
})
