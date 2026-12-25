import { assert, test } from 'orca/testing'
import { evidenceSummary, parseEvidence, parsePrJson, parseShortstat, parseUntracked, prLabel, safeRef, type Evidence } from './evidence'

test('parseShortstat handles clean diffs, insertions/deletions and invalid output', () => {
  assert.deepEqual(parseShortstat(''), { files: 0, added: 0, removed: 0 })
  assert.deepEqual(parseShortstat('   \n'), { files: 0, added: 0, removed: 0 })
  assert.deepEqual(parseShortstat(' 3 files changed, 42 insertions(+), 10 deletions(-)\n'), { files: 3, added: 42, removed: 10 })
  assert.deepEqual(parseShortstat(' 1 file changed, 5 insertions(+)\n'), { files: 1, added: 5, removed: 0 })
  assert.deepEqual(parseShortstat(' 2 files changed, 7 deletions(-)\n'), { files: 2, added: 0, removed: 7 })
  assert.equal(parseShortstat('fatal: not a git repository'), null)
})

test('parseUntracked counts non-empty paths', () => {
  assert.equal(parseUntracked(''), 0)
  assert.equal(parseUntracked('a.ts\nb/c.ts\n'), 2)
})

test('safeRef rejects flags, ranges, whitespace and control characters', () => {
  assert.equal(safeRef('origin/main'), 'origin/main')
  assert.equal(safeRef('release/1.7.0'), 'release/1.7.0')
  for (const bad of ['', '-n', '--option', 'a..b', 'main@{1}', 'a b', 'main\nfoo', 'a~1']) assert.equal(safeRef(bad), null, bad)
})

test('parsePrJson validates protocol, number and state while omitting title', () => {
  assert.deepEqual(parsePrJson('{"number":42,"url":"https://github.com/a/b/pull/42","state":"OPEN","isDraft":true,"title":"evil"}'), {
    number: 42,
    url: 'https://github.com/a/b/pull/42',
    state: 'OPEN',
    isDraft: true
  })
  assert.equal(parsePrJson('{"number":42,"url":"javascript:alert(1)","state":"OPEN"}'), null)
  assert.equal(parsePrJson('{"number":0,"url":"https://github.com/a/b/pull/0","state":"OPEN"}'), null)
  assert.equal(parsePrJson('not json'), null)
})

test('evidenceSummary, prLabel and parseEvidence format and round-trip cleanly', () => {
  const base: Evidence = { files: 3, added: 42, removed: 10, untracked: 2, dirty: true, branch: 'feat/x', base: 'main', pr: { number: 42, url: 'https://github.com/a/b/pull/42', state: 'OPEN', isDraft: true }, prChecked: true, checkedAt: 100 }
  assert.equal(evidenceSummary(base), '3 files changed (+42 / −10), 2 new')
  assert.equal(evidenceSummary({ ...base, files: 0, added: 0, removed: 0, untracked: 1 }), '1 new file')
  assert.equal(evidenceSummary({ ...base, files: 0, added: 0, removed: 0, untracked: 0 }), 'Working tree clean')
  assert.equal(prLabel(base.pr!), 'PR #42 · Draft')
  assert.equal(prLabel({ ...base.pr!, isDraft: false }), 'PR #42 · Open')
  assert.equal(prLabel({ ...base.pr!, state: 'MERGED', isDraft: false }), 'PR #42 · Merged')
  assert.deepEqual(parseEvidence(base), base)
  assert.equal(parseEvidence({ files: -1 }), null)
})
