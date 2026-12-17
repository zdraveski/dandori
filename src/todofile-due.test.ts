// `due` in the to-do files: what upgrading must leave alone, and what is read and written.
import { assert, test } from 'orca/testing'
import type { Todo } from './model'
import { fileHash, mergeFiles, parseTodoFile, planWrites, serializeTodo, shouldWrite, textHash, unchangedFile, type Folders, type Synced } from './todofile'

const T0 = Date.parse('2026-12-01T10:00:00.000Z')
const DIR = '/r/.dandori/todos'
const PATH = `${DIR}/WEB-1.md`
const folders: Folders = new Map([['web', { name: 'Web', root: '/r', dir: DIR }]])

const todo = (over: Partial<Todo> = {}): Todo => ({
  id: 'a1',
  ref: 'WEB-1',
  title: 'Fix login',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: 'Web',
  parentId: null,
  order: 0,
  createdAt: T0,
  updatedAt: T0,
  doneAt: null,
  ...over
})

/** A file as the version before due dates wrote it, with `lines` it did not know. */
const oldFile = (...lines: string[]): string =>
  [
    '---',
    'id: a1',
    'ref: WEB-1',
    'title: Fix login',
    'status: ready',
    'priority:',
    'labels: []',
    'links: []',
    'created: 2026-12-01T10:00:00.000Z',
    'updated: 2026-12-01T10:00:00.000Z',
    'completed:',
    ...lines,
    '---',
    '',
    '## Notes',
    ''
  ].join('\n')

/** The record that version kept for `text`: the hash left unknown keys out. */
const oldRecord = (text: string, lines: string[]): Synced => ({
  [PATH]: { id: 'a1', hash: fileHash(parseTodoFile(oldFile()) as never), project: 'web', raw: textHash(text), ...(lines.length ? { extra: lines.join('\n') } : {}) }
})

const read = (text: string) => {
  const parsed = parseTodoFile(text, 'WEB-1.md')
  if (typeof parsed === 'string') throw new Error(parsed)
  return parsed
}

test('a to-do without a due date keeps the file text and hash it had', () => {
  const text = serializeTodo(todo())
  assert.equal(text, oldFile())
  // The hash the version before this one stored for the same to-do.
  assert.equal(fileHash(todo()), 'ffc0e3c9')
  assert.equal(text.includes('due'), false)
  const plan = planWrites([todo()], folders, oldRecord(text, []), new Set([PATH]))
  assert.deepEqual(plan, { write: [], remove: [] })
})

test('a due date is written to the front matter and read back', () => {
  const text = serializeTodo(todo({ due: '2027-01-20' }))
  assert.ok(text.includes('\ndue: 2027-01-20\n'))
  const parsed = read(text)
  assert.equal(parsed.due, '2027-01-20')
  assert.equal(parsed.extra, undefined)
  assert.equal(read(oldFile('due: "2027-01-20"')).due, '2027-01-20')
  assert.notEqual(fileHash(parsed), fileHash(todo()))
})

const OTHER_FORMS: string[][] = [
  ['due: 2027-01-20T09:00:00Z'],
  ['due: next Friday'],
  ['due: 2027-02-30'],
  ['due:'],
  ['due: "unclosed'],
  ['Due: 2027-01-20'],
  ['due: 2027-01-20 # rent'],
  ['due:', '  - 2027-01-20'],
  ['due: 2027-01-20', '  or later'],
  ['due: soon', '# a comment'],
  ['due: soon', '', '# below a blank line'],
  ['repeat: soon', '', '# below a blank line'],
  ['due: 2027-01-20', '# between', '  or later'],
  ['due: 2027-01-20', 'due: 2027-01-21']
]

test('a due: line in any other form stays as it stood, and the to-do has no due date', () => {
  for (const lines of OTHER_FORMS) {
    const text = oldFile(...lines)
    const parsed = read(text)
    assert.equal(parsed.due, undefined, lines.join('|'))
    assert.equal(parsed.extra, lines.join('\n'), lines.join('|'))
    assert.equal(fileHash(parsed), fileHash(todo()), lines.join('|'))
    // Unsynced by upgrading: nothing to write, and a change made in Dandori keeps the lines.
    const synced = oldRecord(text, lines)
    assert.deepEqual(planWrites([todo()], folders, synced, new Set([PATH])), { write: [], remove: [] })
    const [w] = planWrites([todo({ title: 'Fix sign-in' })], folders, synced, new Set([PATH])).write
    assert.ok(w.text.includes(`\n${lines.join('\n')}\n---`), w.text)
    assert.equal(shouldWrite(text, w.todo, synced[PATH], PATH), true)
    const merged = mergeFiles([todo()], [{ path: PATH, project: 'Web', text }], [DIR], synced, T0 + 1000, () => 'n')
    assert.deepEqual(merged.copies, [])
    assert.equal(merged.summary.updated, 0)
  }
})

test('setting a due date over one Dandori could not read keeps the old value in a comment', () => {
  const text = oldFile('due: next Friday', 'mine: kept')
  const synced = oldRecord(text, ['due: next Friday', 'mine: kept'])
  const [w] = planWrites([todo({ due: '2027-01-20' })], folders, synced, new Set([PATH])).write
  assert.ok(w.text.includes('\ndue: 2027-01-20\n'), w.text)
  assert.ok(w.text.includes('\n# was due: next Friday\nmine: kept\n---'), w.text)
  const back = read(w.text)
  assert.equal(back.due, '2027-01-20')
  assert.equal(back.extra, '# was due: next Friday\nmine: kept')
  assert.equal(serializeTodo(back), w.text)
})

/** What a change made in Dandori writes, before any Refresh, over a file whose `lines` the old build did not know. */
const writtenOver = (lines: string[], set: Partial<Todo>) => {
  const text = oldFile(...lines)
  // The record is what that build really kept for this file.
  const before = parseTodoFile(text, 'WEB-1.md', true)
  assert.equal(typeof before === 'string' ? before : before.extra, lines.join('\n'))
  const [w] = planWrites([todo(set)], folders, oldRecord(text, lines), new Set([PATH])).write
  return w
}

test('setting a key over a line Dandori can read drops that line and no other', () => {
  for (const [set, key, ...rest] of [
    [{ due: '2027-02-01' }, 'due: 2027-01-20', '# reminder: ask the landlord'],
    [{ due: '2027-02-01' }, 'due: 2027-01-20', 'Remind Me: call landlord'],
    [{ due: '2027-02-01' }, 'due: 2027-01-20', '', '# below a blank line'],
    [{ due: '2027-02-01' }, 'due: 2027-01-20', 'Remind Me: call landlord', '  before noon', '# c', 'see the folder'],
    [{ repeat: 'daily' }, 'repeat: weekly', '# c', 'Remind Me: call landlord']
  ] as [Partial<Todo>, string, ...string[]][]) {
    const w = writtenOver([key, ...rest], set)
    assert.ok(w.text.includes(`\n${rest.join('\n')}\n---`), w.text)
    assert.equal(w.text.includes(key), false, w.text)
    assert.equal(w.record.extra, rest.join('\n'))
  }
})

test('two lines of one key, or a value over several lines, are all kept in comments', () => {
  for (const [set, lines] of [
    [{ due: '2027-02-01' }, ['due: 2027-01-20', 'due: 2027-01-21']],
    [{ repeat: 'daily' }, ['repeat: weekly', 'repeat: monthly']],
    [{ due: '2027-02-01' }, ['due: 2027-01-20', '  or later']]
  ] as [Partial<Todo>, string[]][]) {
    const w = writtenOver([...lines, 'mine: kept'], set)
    const was = lines.map((l) => `# was ${l}`).join('\n')
    assert.ok(w.text.includes(`\n${was}\nmine: kept\n---`), w.text)
  }
})

test('only the lines of an unreadable key are turned into comments', () => {
  const w = writtenOver(
    ['due: next friday', 'Some Key: v', '  its own', '- and this', 'repeat:', '- often', '# c', '  - more', 'plain text'],
    { due: '2027-02-01', repeat: 'daily' }
  )
  const extra = [
    '# was due: next friday',
    'Some Key: v',
    '  its own',
    '- and this',
    '# was repeat:',
    '# was - often',
    '# c',
    '# was   - more',
    'plain text'
  ].join('\n')
  assert.equal(w.record.extra, extra)
  assert.ok(w.text.includes(`\n${extra}\n---`), w.text)
})

test('a set wait key drops its own lines only', () => {
  const w = writtenOver(['until: next sprint', '# c', 'Remind Me: call landlord'], { wait: { until: '2027-02-01T00:00:00.000Z' } })
  assert.equal(w.record.extra, '# c\nRemind Me: call landlord')
  const folded = writtenOver(['until: |', '  next', '', '  sprint', 'mine: kept'], { wait: { until: '2027-02-01T00:00:00.000Z' } })
  assert.equal(folded.record.extra, 'mine: kept')
})

test('a comment under a plain date stays when the date is read', () => {
  const text = oldFile('due: 2027-01-20', '', '# rent')
  const parsed = read(text)
  assert.equal(parsed.due, '2027-01-20')
  assert.equal(parsed.extra, '# rent')
  // A record from before `raw` still knows the file as unchanged, blank line and all.
  const { raw: _raw, ...rec } = oldRecord(text, ['due: 2027-01-20', '', '# rent'])[PATH]
  assert.equal(unchangedFile(PATH, text, rec), true)
})

test('a plain date that was an unknown key before is taken up at Refresh, with no copy', () => {
  const text = oldFile('due: 2027-01-20')
  const synced = oldRecord(text, ['due: 2027-01-20'])
  assert.deepEqual(planWrites([todo()], folders, synced, new Set([PATH])).write, [])
  const merged = mergeFiles([todo()], [{ path: PATH, project: 'Web', text }], [DIR], synced, T0 + 1000, () => 'n')
  assert.deepEqual(merged.copies, [])
  assert.equal(merged.todos[0].due, '2027-01-20')
  assert.equal(merged.summary.kept, undefined)
  // A record from before `raw` still knows the file as unchanged.
  const { raw: _raw, ...rec } = synced[PATH]
  assert.equal(unchangedFile(PATH, text, rec), true)
})

test('a change made in Dandori before that Refresh writes one due: line', () => {
  const text = oldFile('due: 2027-01-20')
  const [w] = planWrites([todo({ due: '2027-03-01' })], folders, oldRecord(text, ['due: 2027-01-20']), new Set([PATH])).write
  assert.equal(w.text.match(/due/g)?.length, 1)
  assert.ok(w.text.includes('due: 2027-03-01'))
})

test('a repeat rule is written only when set, and any other form stays as it stood', () => {
  const text = serializeTodo(todo({ repeat: '2w' }))
  assert.ok(text.includes('\nrepeat: 2w\n'))
  assert.equal(read(text).repeat, '2w')
  assert.equal(serializeTodo(todo()).includes('repeat'), false)
  for (const line of ['repeat: Weekly', 'repeat: every other week', 'repeat: 0d', 'repeat:']) {
    const parsed = read(oldFile(line))
    assert.equal(parsed.repeat, undefined, line)
    assert.equal(parsed.extra, line)
    assert.equal(fileHash(parsed), fileHash(todo()))
    const [w] = planWrites([todo({ repeat: 'daily' })], folders, oldRecord(oldFile(line), [line]), new Set([PATH])).write
    assert.ok(w.text.includes('\nrepeat: daily\n') && w.text.includes(`\n# was ${line}\n`), w.text)
  }
})

test('a repeat line removed from the file ends the repeating', () => {
  const local = todo({ repeat: 'weekly' })
  const [w] = planWrites([local], folders, {}, new Set()).write
  const edited = w.text.replace('repeat: weekly\n', '')
  const merged = mergeFiles([local], [{ path: PATH, project: 'Web', text: edited }], [DIR], { [PATH]: w.record }, T0 + 1000, () => 'n')
  assert.equal('repeat' in merged.todos[0], false)
})

test('a due line removed or made unreadable in the file clears the date', () => {
  const local = todo({ due: '2027-01-20' })
  const [w] = planWrites([local], folders, {}, new Set()).write
  for (const [edited, extra] of [
    [w.text.replace('due: 2027-01-20\n', ''), undefined],
    [w.text.replace('due: 2027-01-20', 'due: whenever'), 'due: whenever']
  ] as const) {
    const merged = mergeFiles([local], [{ path: PATH, project: 'Web', text: edited }], [DIR], { [PATH]: w.record }, T0 + 1000, () => 'n')
    assert.equal('due' in merged.todos[0], false)
    assert.equal(merged.synced[PATH].extra, extra)
    assert.deepEqual(planWrites(merged.todos, folders, merged.synced, new Set([PATH])).write, [])
  }
  const added = mergeFiles([], [{ path: PATH, project: 'Web', text: w.text }], [DIR], {}, T0, () => 'n')
  assert.equal(added.todos[0].due, '2027-01-20')
})
