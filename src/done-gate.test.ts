import { assert, test } from 'orca/testing'
import { doneGate, GATE_LIST_MAX, heldCount, openItems } from './done-gate'
import { NEEDS_YOU_LINE, TEXT_MAX, type Todo } from './model'
import { applyReports, parseReports } from './reports'

const todo = (description: string, over: Partial<Todo> = {}): Todo =>
  ({ id: 'a', ref: 'K-1', title: 'One', status: 'doing', description, notes: '', sessions: [], ...over }) as unknown as Todo

test('open items are the unchecked boxes of the checklist, not code or plain text', () => {
  assert.deepEqual(openItems('- [x] a\n- [ ] b\n   * [ ] c\nplain [ ] d\n```\n- [ ] e\n```\n- [X] f'), ['b', 'c'])
  assert.deepEqual(openItems('- [ ] a\r\n- [ ]'), ['a', ''])
  assert.deepEqual(openItems(''), [])
})

test('the gate holds an agent’s done while an item is open, and says which', () => {
  const held = doneGate(todo('- [x] a\n- [ ] b\n- [ ] c'), true, 'agent')
  assert.deepEqual(held, { hold: true, open: 2, items: ['b', 'c'], line: '2 checklist items still open: b; c' })
  const one = doneGate(todo('- [ ] only'), true, 'agent')
  assert.ok(one.hold && one.line === '1 checklist item still open: only')
})

test('the gate lets a done through when it is off, a person’s, without a checklist, or fully checked', () => {
  const open = todo('- [ ] b')
  assert.deepEqual(doneGate(open, false, 'agent'), { hold: false })
  assert.deepEqual(doneGate(open, true, 'person'), { hold: false })
  assert.deepEqual(doneGate(todo('no boxes here'), true, 'agent'), { hold: false })
  assert.deepEqual(doneGate(todo(''), true, 'agent'), { hold: false })
  assert.deepEqual(doneGate(todo('- [x] a\n- [X] b'), true, 'agent'), { hold: false })
  // Sub-issues are not part of the gate.
  assert.deepEqual(doneGate(todo('- [x] a', { parentId: null }), true, 'agent'), { hold: false })
})

test('the gate names the first items and counts the rest, cutting a long one', () => {
  const items = Array.from({ length: GATE_LIST_MAX + 3 }, (_, i) => `- [ ] item ${i}`).join('\n')
  const held = doneGate(todo(items), true, 'agent')
  assert.ok(held.hold)
  assert.equal(held.hold && held.items.length, GATE_LIST_MAX)
  assert.equal(held.hold && held.line, `${GATE_LIST_MAX + 3} checklist items still open: item 0; item 1; item 2; item 3; item 4; and 3 more`)
  const long = doneGate(todo(`- [ ] ${'x'.repeat(200)}`), true, 'agent')
  assert.ok(long.hold && long.items[0].length === 80 && long.items[0].endsWith('…'))
})

test('heldCount reads the gate’s newest Needs you line, and nothing else', () => {
  assert.equal(heldCount(`${NEEDS_YOU_LINE} 3 checklist items still open: a; b; c`), 3)
  assert.equal(heldCount(`${NEEDS_YOU_LINE} 1 checklist item still open: a`), 1)
  assert.equal(heldCount(`${NEEDS_YOU_LINE} 2 checklist items still open: a; b\n\n${NEEDS_YOU_LINE} the check failed`), 0)
  assert.equal(heldCount('Answered: 2 checklist items still open: a'), 0)
  assert.equal(heldCount(''), 0)
})

const apply = (t: Todo, gate: boolean, line = 'done K-1 finished'): Todo =>
  applyReports([t], parseReports(line), 5, new Set([t.id]), { gate }).todos[0]

test('a held done report goes to review with the Needs you line and keeps the agent’s text', () => {
  const after = apply(todo('- [x] a\n- [ ] b'), true)
  assert.equal(after.status, 'review')
  assert.equal(after.doneBy, undefined)
  assert.equal(after.doneAt, null)
  assert.match(after.notes, /^Needs you: 1 checklist item still open: b\n\nReported done by agent: finished$/)
})

test('a second held done does not repeat the line', () => {
  const once = apply(todo('- [ ] b'), true)
  const again = applyReports([once], parseReports('done K-1 finished'), 6, new Set(['a']), { gate: true })
  assert.equal(again.changed, false)
  assert.equal(again.todos[0].notes.split('\n').filter((l) => l.startsWith(NEEDS_YOU_LINE)).length, 1)
})

test('with the gate off, or nothing open, a done report ticks as before', () => {
  assert.equal(apply(todo('- [ ] b'), false).status, 'done')
  assert.equal(apply(todo('- [x] b'), true).status, 'done')
  assert.equal(apply(todo('no list'), true).status, 'done')
  assert.equal(apply(todo('- [ ] b', { status: 'done' }), true).status, 'done')
})

test('a tick line in the same read lets the done through', () => {
  const after = applyReports([todo('- [ ] b')], parseReports('tick K-1 b\ndone K-1'), 5, new Set(['a']), { gate: true }).todos[0]
  assert.equal(after.status, 'done')
})

const LONE_HALF = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

test('a long item is cut by character, never inside an emoji', () => {
  // The emoji is the 79th character, the last one kept before the dots.
  const held = doneGate(todo(`- [ ] ${'x'.repeat(78)}😀${'y'.repeat(20)}`), true, 'agent')
  assert.ok(held.hold)
  const shown = held.hold ? held.items[0] : ''
  assert.equal(shown, `${'x'.repeat(78)}😀…`)
  assert.ok(!LONE_HALF.test(shown))
  // The emoji starts as the 80th character: it is cut whole, not in half.
  const next = doneGate(todo(`- [ ] ${'x'.repeat(79)}😀${'y'.repeat(20)}`), true, 'agent')
  assert.ok(next.hold && next.items[0] === `${'x'.repeat(79)}…` && !LONE_HALF.test(next.items[0]))
  // Short enough: left as it is.
  const fits = doneGate(todo(`- [ ] ${'😀'.repeat(80)}`), true, 'agent')
  assert.ok(fits.hold && fits.items[0] === '😀'.repeat(80))
})

const FILL = (n: number): string => `${'n'.repeat(n - 1)}\n`

/** The first line a cut puts in the notes. */
const MARK = /^\((\d+) characters of older notes moved to the plugin log\)\n\n/
const held = (notes: string, line = 'done K-1', description = '- [x] a\n- [ ] b') =>
  applyReports([todo(description, { notes })], parseReports(line), 5, new Set(['a']), { gate: true })
const NEED_B = `${NEEDS_YOU_LINE} 1 checklist item still open: b`

/** Checks what every cut must hold: the marker counts exactly what went, and what went plus what stayed is the old notes. */
function checkCut(before: string, result: ReturnType<typeof held>): { after: string; cut: string; kept: string } {
  const after = result.todos[0].notes
  assert.ok(after.length <= TEXT_MAX, `${after.length}`)
  const mark = MARK.exec(after)
  assert.ok(mark, after.slice(0, 80))
  assert.equal(result.trimmed.length, 1)
  const cut = result.trimmed[0].text
  assert.equal(Number(mark![1]), [...cut].length, 'the marker counts the characters that went')
  assert.ok(after.endsWith(`\n\n${NEED_B}`), after.slice(-80))
  const kept = after.slice(mark![0].length, after.length - NEED_B.length - 2)
  assert.equal(heldCount(after), 1)
  return { after, cut, kept }
}

test('a held done with full notes cuts the head of the oldest line, no more than needed, and says so first', () => {
  const full = `first note\n${FILL(TEXT_MAX - 60)}last note`
  assert.equal(full.length, TEXT_MAX - 40)
  const result = held(full)
  assert.equal(result.todos[0].status, 'review')
  const { cut, kept } = checkCut(full, result)
  // The marker and the Needs you line take room too: the first line, then the head of the next, go.
  assert.ok(cut.startsWith('first note\n'))
  assert.equal(cut + kept, full, 'nothing else changed')
  assert.ok(cut.length < 120, `${cut.length} cut, only as much as needed`)
  assert.equal(result.todos[0].notes.length, TEXT_MAX, 'exactly at the limit: no more went than needed')
  assert.deepEqual(result.trimmed.map((t) => t.ref), ['K-1'])
})

test('scenario A: one long pasted line loses only its head, its tail stays', () => {
  const pasted = `${'h'.repeat(500)}${'t'.repeat(TEXT_MAX - 510)}`
  const result = held(pasted)
  const { cut, kept } = checkCut(pasted, result)
  assert.equal(cut + kept, pasted)
  assert.ok(kept.length > TEXT_MAX - 200, 'almost all of it stays')
  assert.ok(kept.endsWith('t'.repeat(1000)))
  assert.ok(/^h+$/.test(cut))
})

test('agent-written lines go first, oldest first, before any of yours', () => {
  const yours = Array.from({ length: 60 }, (_, i) => `your line ${i} `.padEnd(300, '.')).join('\n\n')
  const agent = ['Done by agent: an old summary '.padEnd(200, '-'), 'Review: a finding '.padEnd(200, '-'), 'Reported done by agent: x '.padEnd(200, '-')]
  const notes = `${agent[0]}\n\n${yours.slice(0, 5000)}\n\n${agent[1]}\n\n${yours.slice(5000)}\n\n${agent[2]}`
  const padded = `${notes}\n\n${'z'.repeat(TEXT_MAX - notes.length - 40)}`
  const result = held(padded)
  const { after, cut } = checkCut(padded, result)
  assert.ok(!after.includes('Done by agent: an old summary'), 'the oldest agent line went')
  assert.ok(cut.startsWith('Done by agent: an old summary'))
  assert.ok(after.includes('Review: a finding'), 'only as many as needed')
  for (let i = 0; i < 60; i++) assert.ok(after.includes(`your line ${i} `), `your line ${i} is kept`)
})

test('protected lines (Needs you, Answered) are never cut; with nothing else to cut the notes stay as they were', () => {
  const asked = `${NEEDS_YOU_LINE} the old question\r\n${'m'.repeat(TEXT_MAX - 60)}\r\nkept tail`
  const after = checkCut(asked, held(asked)).after
  assert.ok(after.includes(`${NEEDS_YOU_LINE} the old question\r\n`), 'the older Needs you line stays')
  assert.ok(after.endsWith(`kept tail\n\n${NEED_B}`))
  // Only protected lines: nothing is cut, and the to-do still moves.
  const only = Array.from({ length: 80 }, (_, i) => (i % 2 ? `${NEEDS_YOU_LINE} q${i} ` : `Answered: a${i} `).padEnd(249, '.')).join('\n')
  const result = held(only)
  assert.equal(result.todos[0].notes, only)
  assert.equal(result.todos[0].status, 'review')
  assert.deepEqual(result.trimmed, [])
})

test('an Answered line survives the cut, so an answered stuck read again from a leftover stays answered', () => {
  const notes = `Answered: need the key\r\n${'y'.repeat(TEXT_MAX - 40)}`
  const once = held(notes)
  const { after } = checkCut(notes, once)
  assert.ok(after.includes('Answered: need the key\r\n'))
  const again = applyReports(once.todos, parseReports('stuck K-1 need the key'), 6, new Set(['a']), { leftover: true })
  assert.equal(again.changed, false)
})

test('CRLF line ends of the kept lines are kept', () => {
  const notes = Array.from({ length: 90 }, (_, i) => `line ${i} `.padEnd(220, '.')).join('\r\n')
  const { cut, kept } = checkCut(notes, held(notes))
  assert.equal(cut + kept, notes)
  assert.ok(kept.includes('\r\nline 89 '))
  assert.ok(!/(^|[^\r])\n/.test(kept), 'no bare LF in what stayed')
})

test('scenario B: an agent that repeats its done cannot cut twice in one held episode', () => {
  const notes = Array.from({ length: 90 }, (_, i) => `your line ${i} `.padEnd(221, '.')).join('\n')
  const first = held(notes, 'done K-1', '- [ ] a\n- [ ] b\n- [ ] c')
  assert.equal(first.trimmed.length, 1)
  const yours = (n: string): string[] => n.split('\n').filter((l) => l.startsWith('your line'))
  const left = yours(first.todos[0].notes)
  let todos = first.todos
  // The same done again, then a done after a tick changed the open items (a different gate line): no more cuts.
  for (const line of ['done K-1', 'done K-1 again', 'tick K-1 a\ndone K-1', 'done K-1 still']) {
    const next = applyReports(todos, parseReports(line), 7, new Set(['a']), { gate: true })
    assert.deepEqual(next.trimmed, [], line)
    assert.deepEqual(yours(next.todos[0].notes), left, `${line}: none of your lines went`)
    todos = next.todos
  }
})

test('a held done whose own text has no room hands it back as dropped, so it reaches the log', () => {
  const notes = 'n'.repeat(TEXT_MAX - 60)
  const result = held(notes, 'done K-1 the agent’s summary')
  assert.deepEqual(result.dropped, [{ kind: 'done', ref: 'K-1', text: 'the agent’s summary' }])
  // With room it is kept and not dropped.
  assert.deepEqual(held('short', 'done K-1 fine').dropped, [])
})

test('a held done with notes that have room cuts nothing', () => {
  const result = applyReports([todo('- [ ] b', { notes: 'a note' })], parseReports('done K-1 finished'), 5, new Set(['a']), { gate: true })
  assert.equal(result.todos[0].notes, 'a note\n\nNeeds you: 1 checklist item still open: b\n\nReported done by agent: finished')
  assert.deepEqual(result.trimmed, [])
})
