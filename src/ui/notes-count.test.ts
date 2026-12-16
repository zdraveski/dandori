import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { countText, statsLine } from './notes-count'

test('countText: words and characters as a reader sees them', () => {
  assert.deepEqual(countText(''), { words: 0, chars: 0 })
  assert.deepEqual(countText('one two,  three.'), { words: 3, chars: 16 })
  assert.deepEqual(countText('a\nb\r\nc'), { words: 3, chars: 3 }, 'line breaks are not characters')
  assert.deepEqual(countText('# Hi\n- **you**'), { words: 2, chars: 13 }, 'markdown marks are characters, not words')
})

test('countText: an emoji is one character and no word; CJK text counts words without spaces', () => {
  assert.deepEqual(countText('👨‍👩‍👧‍👦🇲🇰é'), { words: 1, chars: 3 })
  assert.deepEqual(countText('👍'), { words: 0, chars: 1 })
  const cjk = countText('我喜欢读书')
  assert.equal(cjk.chars, 5)
  assert.ok(cjk.words >= 2 && cjk.words <= 4, `words: ${cjk.words}`)
})

test('countText: a long line counts the same as its parts, with no surrogate pair split', () => {
  assert.deepEqual(countText('word '.repeat(2000)), { words: 2000, chars: 10000 })
  assert.deepEqual(countText('x' + '😀'.repeat(5000)), { words: 1, chars: 5001 })
})

test('countText: a note at the size limit is counted quickly', () => {
  for (const big of ['lorem ipsum dolor sit amet\n'.repeat(8800), '字'.repeat(80_000), 'é '.repeat(60_000)]) {
    const start = Date.now()
    countText(big)
    assert.ok(Date.now() - start < 1500, `${Date.now() - start} ms`)
  }
})

test('statsLine: singular, plural, grouped', () => {
  assert.equal(statsLine('one'), '1 word · 3 characters')
  assert.equal(statsLine('a'), '1 word · 1 character')
  assert.equal(statsLine(''), '0 words · 0 characters')
})

test('wiring: the editor has a labelled title field, a quiet count line, and no Tab handling', async () => {
  const pane = await readFile('src/ui/notes.ts', 'utf8')
  for (const call of [/'aria-label', 'Note title'/, /maxLength = TITLE_MAX/, /statsLine\(/, /drafts\.setTitle\(/, /handTitle\(/]) assert.match(pane, call)
  assert.ok(!/['"]Tab['"]/.test(pane), 'Tab keeps its native focus move')
  assert.ok(!/stats\.setAttribute\('aria-live'/.test(pane), 'the count is not announced')
})
