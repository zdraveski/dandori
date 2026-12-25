import { assert, test } from 'orca/testing'
import { foldChar, foldText } from './fold'

test('foldChar and foldText normalize Greek final sigma to standard sigma', () => {
  assert.equal(foldChar('ς'), 'σ')
  assert.equal(foldChar('Σ'), 'σ')
  assert.equal(foldChar('σ'), 'σ')
  assert.equal(foldText('ΛΟΓΟΣ'), foldText('λόγος'))
  assert.equal(foldText('ΟΔΟΣ'), 'οδοσ')
  assert.equal(foldText('Ο λόγος'), 'ο λογοσ')
})

test('foldText matches char-by-char foldChar across scripts and edge cases', () => {
  const samples = [
    '',
    'Plain ASCII 123',
    'Ångström İstanbul ΚΕΛΒΙΝ K ﬁ ǅ',
    'ΟΔΟΣ Σ σ ς ΑΣ ΑΣ.',
    '한국어 漢字 かな',
    'e\u0301 a\u0308\u0323 x',
    '\ud83c lone \udf89 pair \u{1F389}',
    'Mixed é and É and ASCII Z',
    'Kİ ẞ ß',
    'x\u0000y\n\t'
  ]
  for (const text of samples) {
    let each = ''
    for (const ch of text) each += foldChar(ch)
    assert.equal(foldText(text), each, JSON.stringify(text))
  }
})
