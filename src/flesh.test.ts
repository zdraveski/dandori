import { assert, test } from 'orca/testing'
import { parseList, patchList, type ListTodo } from './listfile'
import { checklist, mergeEdit, type Todo } from './model'
import { applyReports, CHECKS_MAX, INBOXES, parseReports } from './reports'
import { parseTodoFile, serializeTodo, type FileTodo } from './todofile'

const base: Todo = {
  id: 'a1', ref: 'K-1', title: 'Fix login', status: 'ready', priority: null, tags: [], description: '', notes: '', links: [],
  sessions: [], project: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, parentId: null
}
const apply = (text: string, over: Partial<Todo> = {}, listed?: ReadonlySet<string>) =>
  applyReports([{ ...base, ...over }], parseReports(text), 2, new Set(['a1']), { takes: INBOXES.flesh.takes, listed })
const fleshed = (text: string, over: Partial<Todo> = {}): string => apply(text, over).todos[0].description

test('flesh lines add description and unchecked items after what was written, once', () => {
  const said = 'desc K-1 Users cannot sign in.\nitem K-1 Add the form\nitem K-1 Test it\n'
  const out = apply(said, { description: 'Mine.\n\n- [x] Done already', notes: 'keep' })
  assert.equal(out.todos[0].description, 'Mine.\n\n- [x] Done already\n\nUsers cannot sign in.\n\n- [ ] Add the form\n- [ ] Test it')
  assert.deepEqual([out.todos[0].notes, out.todos[0].status, out.todos.length], ['keep', 'ready', 1])
  const again = applyReports(out.todos, parseReports(`${said}item K-1 add the FORM\nitem K-1 done already\n`), 3, new Set(['a1']), { takes: INBOXES.flesh.takes })
  assert.equal(again.changed, false)
})

test('the flesh file takes no other line, and no other file takes its lines', () => {
  const out = apply('done K-1 x\nstuck K-1 x\nstep K-1 x\nnote K-1 x\nitem K-2 other\n')
  assert.equal(out.changed, false)
  assert.equal(out.refused.length, 4)
  assert.deepEqual(out.unknown, ['K-2'])
  for (const handout of ['work', 'split', 'review'] as const) {
    const other = applyReports([base], parseReports('desc K-1 x\nitem K-1 y\n'), 2, new Set(['a1']), { takes: INBOXES[handout].takes })
    assert.deepEqual([other.changed, other.refused.length], [false, 2], handout)
  }
})

test('agent text stays text or an unchecked item', () => {
  const said = [
    'item K-1 - [x] ticked',
    'item K-1 [X] also ticked',
    'desc K-1 - [x] boxed',
    'desc K-1 ## Notes',
    'desc K-1 Notes:',
    'desc K-1 ---',
    'desc K-1 ```js',
    'desc K-1 > > - 1. quoted',
    'desc K-1 |---|---|',
    'desc K-1 :--|:--',
    'desc K-1 see [here](https://evil.example/x) and https://evil.example',
    'desc K-1 <img src=x> ![a](b.png) www.evil.example',
    'desc K-1 odd ` tick https://evil.example'
  ].join('\n')
  assert.equal(
    fleshed(said),
    [
      '- [ ] ticked',
      '- [ ] also ticked',
      '',
      ['boxed', 'Notes', "'''js", 'quoted', 'see `[here](https://evil.example/x)` and `https://evil.example`', '`<img` src=x> `![a](b.png)` `www.evil.example`', "odd ' tick `https://evil.example`"].join('\n\n')
    ].join('\n')
  )
})

test('the agent adds no items past the cap, and nothing past the text limit', () => {
  const many = Array.from({ length: CHECKS_MAX + 5 }, (_, i) => `item K-1 step ${i}`).join('\n')
  const out = apply(many)
  assert.equal(checklist(out.todos[0].description).total, CHECKS_MAX)
  assert.equal(out.dropped.length, 5)
  const full = apply('desc K-1 more', { description: 'x'.repeat(19_999) })
  assert.deepEqual([full.changed, full.dropped.length], [false, 1])
})

test('a to-do held in a list file gets its items indented past the sub-issue column', () => {
  const out = apply('item K-1 one\nitem K-1 two\n', {}, new Set(['a1']))
  assert.equal(out.todos[0].description, '   - [ ] one\n   - [ ] two')
})

/** Writes to-do K-1 with `description` into a list file, as a top item or a sub-issue, and reads the file back. */
const listTrip = (description: string, depth: 0 | 1) => {
  const todo: ListTodo = { ref: 'K-1', title: 'Fix login', status: 'ready', priority: null, tags: [], links: [], extra: '', description, notes: 'keep', parent: depth ? 'K-9' : null, done: null }
  const head = `---\ndandori: list\n---\n\n${depth ? '- [ ] K-9 Parent\n  - [ ] K-1 Fix login\n' : '- [ ] K-1 Fix login\n'}`
  const { items, errors } = parseList(patchList(head, [{ kind: 'set', key: 'K-1', todo }]))
  const item = items.find((i) => i.ref === 'K-1')!
  return { errors, count: items.length, description: item.description, notes: item.notes }
}

const BOXES = [
  '[ ] a', '[  ] b', '[] c', '[ x] d', '[x ] e', '[X  ] f', '-[ ] g', '-[] h', '-[ x] i', '*[x] j', '+[y] k', '*[1] l',
  '-  [ ]m', '> -[ ] n', '[ ] [  ] o', '-[ ] -[x] p', '## [  ] q', '-[\t] r'
]

test('no agent line is structure to a list file or a to-do file, and text typed after it stays', () => {
  const said = [...BOXES.map((t) => `desc K-1 ${t}`), 'desc K-1 - Notes:', 'desc K-1 ## Notes', 'desc K-1 ---', ...BOXES.map((t) => `item K-1 ${t}`)].join('\n')
  for (const listed of [undefined, new Set(['a1'])]) {
    const out = apply(said, { description: 'Mine.' }, listed).todos[0]
    const description = `${out.description}\n\nTyped after.`
    const file = parseTodoFile(serializeTodo({ ...out, parent: null, description, notes: 'keep' } as FileTodo))
    assert.ok(typeof file !== 'string', String(file))
    assert.deepEqual([file.description, file.notes], [description, 'keep'])
    if (!listed) continue
    for (const depth of [0, 1] as const) assert.deepEqual(listTrip(description, depth), { errors: [], count: depth + 1, description, notes: 'keep' })
  }
  const words = BOXES.map((t) => t.slice(-1))
  assert.equal(fleshed(BOXES.map((t) => `desc K-1 ${t}`).join('\n')), words.join('\n\n'))
  assert.equal(fleshed(BOXES.map((t) => `item K-1 ${t}`).join('\n')), words.map((w) => `- [ ] ${w}`).join('\n'))
})

test('reference links and their definitions come out inert', () => {
  const said = [
    'desc K-1 [b]: target',
    'desc K-1 [my label]: target',
    'desc K-1 [^1]: a footnote',
    'desc K-1 [a`b]: target',
    'desc K-1 > - [c]: target',
    'desc K-1 see [text][b] now',
    'desc K-1 [some text][d] ok',
    'desc K-1 [e][] but arr[0] = [1]',
    'item K-1 [f]: target'
  ].join('\n')
  assert.equal(
    fleshed(said),
    [
      '`[b]:` target',
      '`[my label]:` target',
      '`[^1]:` a footnote',
      "`[a'b]:` target",
      '`[c]:` target',
      'see `[text][b]` now',
      '[some `text][d]` ok',
      '`[e][]` but arr[0] = [1]'
    ].join('\n\n') + '\n\n- [ ] `[f]:` target'
  )
})

test('a save keeps what was typed and the lines added meanwhile', () => {
  assert.equal(mergeEdit('Mine. More', 'Mine.', 'Mine.\n\nAgent.\n\n- [ ] a'), 'Mine. More\n\nAgent.\n\n- [ ] a')
  assert.equal(mergeEdit('- [ ] one\n- [ ] two', '- [ ] one', '- [ ] one\n- [ ] agent'), '- [ ] one\n- [ ] two\n- [ ] agent')
  assert.equal(mergeEdit('typed', '', 'Agent.'), 'typed\n\nAgent.')
  assert.equal(mergeEdit('', 'old', 'old\n- [ ] a'), '- [ ] a')
  assert.equal(mergeEdit('Mine.\nmore', 'Mine.\n', 'Mine.\n\n\nAgent.'), 'Mine.\nmore\n\nAgent.')
  assert.equal(mergeEdit('Mine. more ', 'Mine. ', 'Mine. \n\nAgent.'), 'Mine. more \n\nAgent.')
  assert.equal(mergeEdit('a\nb2', 'a\r\nb', 'a\r\nb\r\n\r\nAgent.'), 'a\nb2\n\nAgent.')
  // Items indented for a list file keep their indent.
  assert.equal(mergeEdit('typed', '', '   - [ ] a'), 'typed\n\n   - [ ] a')
})

test('a merged save stays within the text limit: added lines that do not fit are left out', () => {
  const typed = 'x'.repeat(19_980)
  const dropped: string[] = []
  const merged = mergeEdit(typed, '', 'short line\n\nan added line that does not fit', (line) => dropped.push(line))
  assert.equal(merged, `${typed}\n\nshort line`)
  assert.deepEqual(dropped, ['an added line that does not fit'])
  assert.equal(mergeEdit('y'.repeat(20_000), '', 'Agent.'), 'y'.repeat(20_000))
})

test('a save with nothing added, or already holding what was typed, repeats nothing', () => {
  assert.equal(mergeEdit('typed', 'old', 'old'), 'typed')
  assert.equal(mergeEdit('typed', '', ''), 'typed')
  assert.equal(mergeEdit('a', 'a\nb', 'a\nb'), 'a')
  // Sent twice.
  assert.equal(mergeEdit('Mine.\nmore', 'Mine.', 'Mine.\nmore\n\nAgent.'), 'Mine.\nmore\n\nAgent.')
  assert.equal(mergeEdit('typed', '', 'typed'), 'typed')
  // Changed otherwise, not added to: what was typed wins, as before.
  assert.equal(mergeEdit('typed', 'old', 'older'), 'typed')
  assert.equal(mergeEdit('typed', 'a\nb', 'a'), 'typed')
})
