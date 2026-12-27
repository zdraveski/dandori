import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { makeNote, setPinned } from '../notes'
import { escClearsSearch, focusMarkOf, heldPins, heldSelector, holdsEditor, pageFocus, overlayPins, pinStatus, PRESSABLE, refocusPlan, searchHidden, searchOutdated, toastHiddenFromReaders, type FocusMark, type Present } from './notes-pane'

test('a press on empty space in the pane keeps the note editor, and an empty note with it', async () => {
  assert.equal(holdsEditor({ closest: () => null }), true, 'nothing to press there: focus stays in the text')
  assert.equal(holdsEditor({ closest: () => ({}) }), false, 'a control takes its press')
  assert.match(PRESSABLE, /button:not\(:disabled\):not\(\[aria-disabled="true"\]\)/, 'a disabled agent button is empty space')
  assert.ok(!PRESSABLE.includes('tabindex'), 'the note’s scroll box has one, and is empty space')
  const notes = (await readFile('src/ui/notes.ts', 'utf8')).replace(/\r/g, '')
  assert.match(notes, /pane\.addEventListener\('mousedown', [^\n]*\n?[^\n]*editing && event\.target instanceof Element && holdsEditor\(event\.target\)\) event\.preventDefault\(\)/)
  assert.match(notes, /if \(editing && action && action\.getAttribute\('aria-disabled'\) !== 'true' && name !== 'copy'/, 'nor does its click close the editor')
})

const none = { inSearch: false, inBody: false, action: null, id: null, selection: null }

test('focus mark: the row pin, the open note’s pin, the open button and the search box are kept; anything else is not', () => {
  assert.deepEqual(focusMarkOf({ ...none, inBody: true, action: 'pin', id: 'a' }), { kind: 'action', action: 'pin', id: 'a' }, 'a row pin, or the pin in the toolbar of an open note')
  assert.deepEqual(focusMarkOf({ ...none, inBody: true, action: 'open', id: 'b' }), { kind: 'action', action: 'open', id: 'b' })
  assert.deepEqual(focusMarkOf({ ...none, inSearch: true, selection: { start: 2, end: 5, direction: 'backward' } }), { kind: 'search', start: 2, end: 5, direction: 'backward' }, 'the caret and the selection come back too')
  assert.deepEqual(focusMarkOf({ ...none, inSearch: true }), { kind: 'search', start: null, end: null, direction: 'none' }, 'no selection known: the caret goes to the end')
  assert.equal(focusMarkOf(none), null, 'focus outside the pane: nothing is taken')
  assert.equal(focusMarkOf({ ...none, inBody: true, action: 'copy-code', id: null }), null, 'several buttons share this action: it cannot be found again')
  assert.equal(focusMarkOf({ ...none, inBody: true, action: 'pin', id: null }), null, 'a pin with no note is not a spot')
  assert.equal(focusMarkOf({ ...none, inBody: true, action: null, id: null }), null)
})

const rows = (...ids: string[]): Present['rows'] => ids.flatMap((id) => [{ action: 'open', id }, { action: 'pin', id }])

test('refocus: the same pin or open button after a repaint, the search box with its caret', () => {
  const pin: FocusMark = { kind: 'action', action: 'pin', id: 'a' }
  assert.deepEqual(refocusPlan(pin, { rows: rows('b', 'a'), search: true }), pin, 'the row moved, its pin is the same one')
  assert.deepEqual(refocusPlan(pin, { rows: [{ action: 'pin', id: 'a' }], search: false }), pin, 'the pin of the open note')
  const open: FocusMark = { kind: 'action', action: 'open', id: 'b' }
  assert.deepEqual(refocusPlan(open, { rows: rows('a', 'b'), search: false }), open)
  const search: FocusMark = { kind: 'search', start: 3, end: 3, direction: 'none' }
  assert.deepEqual(refocusPlan(search, { rows: rows('a'), search: true }), search)
  assert.equal(refocusPlan(null, { rows: rows('a'), search: true }), null, 'the pane did not have focus: none is taken')
})

test('refocus: an element that is gone falls back to the open button of the same row, then the search box, else nothing', () => {
  const pin: FocusMark = { kind: 'action', action: 'pin', id: 'a' }
  assert.deepEqual(refocusPlan(pin, { rows: [{ action: 'open', id: 'a' }], search: true }), { kind: 'action', action: 'open', id: 'a' }, 'the pin is gone, its row stays')
  assert.deepEqual(refocusPlan(pin, { rows: rows('b'), search: true }), { kind: 'search', start: null, end: null, direction: 'none' }, 'the note is gone: the search box, caret at the end')
  assert.equal(refocusPlan(pin, { rows: rows('b'), search: false }), null, 'no box either: focus is left where the page puts it')
  const open: FocusMark = { kind: 'action', action: 'open', id: 'a' }
  assert.deepEqual(refocusPlan(open, { rows: rows('b'), search: true }), { kind: 'search', start: null, end: null, direction: 'none' }, 'its note deleted elsewhere')
  assert.equal(refocusPlan(open, { rows: [{ action: 'pin', id: 'a' }], search: false }), null, 'a note opened from its row: the box is gone with the list, nothing to take')
  const search: FocusMark = { kind: 'search', start: 1, end: 1, direction: 'none' }
  assert.equal(refocusPlan(search, { rows: rows('a'), search: false }), null, 'the box went away (the last note, or a note opened)')
})

test('the search box: shown on the bars only, hidden while off, collapsed, empty, not loaded, editing or a note is open', () => {
  const at = { enabled: true, collapsed: false, empty: false, loaded: true, count: 3, editing: false, noteOpen: false }
  assert.equal(searchHidden(at), false)
  for (const change of [{ enabled: false }, { collapsed: true }, { empty: true }, { loaded: false }, { count: 0 }, { editing: true }, { noteOpen: true }]) {
    assert.equal(searchHidden({ ...at, ...change }), true, JSON.stringify(change))
  }
})

test('a search is cleared when the last note goes, not before the notes have loaded and not when it is empty', () => {
  assert.equal(searchOutdated({ loaded: true, count: 0, query: 'milk' }), true)
  assert.equal(searchOutdated({ loaded: false, count: 0, query: 'milk' }), false, 'nothing is known yet')
  assert.equal(searchOutdated({ loaded: true, count: 2, query: 'milk' }), false)
  assert.equal(searchOutdated({ loaded: true, count: 0, query: '' }), false)
})

test('Esc in the search box clears only a box with text, outside a composition', () => {
  assert.equal(escClearsSearch({ key: 'Escape', composing: false, value: 'milk' }), true)
  assert.equal(escClearsSearch({ key: 'Escape', composing: false, value: '' }), false, 'an empty box leaves Esc to its usual job')
  assert.equal(escClearsSearch({ key: 'Escape', composing: true, value: 'milk' }), false, 'Esc ends an IME composition first')
  assert.equal(escClearsSearch({ key: 'a', composing: false, value: 'milk' }), false)
  assert.equal(escClearsSearch({ key: 'Escape', composing: false, value: '  ' }), true, 'spaces are text: they are cleared too')
})

test('pending pins: shown over what is stored until the request settles; other notes are the same objects', () => {
  const a = makeNote({ body: 'A' }, 'a', 1)
  const b = setPinned(makeNote({ body: 'B' }, 'b', 2), true)
  const c = makeNote({ body: 'C' }, 'c', 3)
  const stored = [a, b, c]
  assert.deepEqual(overlayPins(stored, new Map()), stored)
  const shown = overlayPins(stored, new Map([['a', true], ['b', false]]))
  assert.equal(shown[0].pinned, true, 'the pin the user asked for shows before the store has it')
  assert.ok(!('pinned' in shown[1]), 'an unpin as well')
  assert.equal(shown[2], c, 'a note with nothing pending is the very object that was stored')
  assert.equal(shown[0].updatedAt, 1, 'a pin is not an edit')
  assert.equal(overlayPins(stored, new Map([['b', true]]))[1], b, 'stored already as asked: untouched')
  assert.equal(overlayPins(stored, new Map([['gone', true]])).length, 3, 'a note that is not there is ignored')
  assert.equal(stored[0].pinned, undefined, 'the stored notes are not changed')
})

test('held pins: kept until a read that started after the answer lands', () => {
  const pending = new Map([['a', true], ['b', false]])
  assert.deepEqual([...heldPins(pending, new Map(), 5)], [['a', true], ['b', false]], 'not answered: always held, whatever read it is')
  const answered = new Map([['a', 3]])
  assert.ok(heldPins(pending, answered, 2).has('a'), 'a read that started before the answer may have missed the write')
  assert.ok(heldPins(pending, answered, 3).has('a'), 'a read that was the last started at the answer too')
  assert.ok(!heldPins(pending, answered, 4).has('a'), 'a read that started after the answer saw the write: released')
  assert.ok(heldPins(pending, answered, 4).has('b'), 'another pin, not answered, stays')
  assert.equal(pending.size, 2, 'the input is not changed')
})

test('the toast is hidden from readers only when the words were said elsewhere', () => {
  assert.equal(toastHiddenFromReaders(true), true)
  assert.equal(toastHiddenFromReaders(false), false)
})

test('the pin status: said after the answer, and the reason said when it was refused', () => {
  assert.equal(pinStatus(true, 'Plan', null), 'Pinned: Plan')
  assert.equal(pinStatus(false, 'Plan', null), 'Unpinned: Plan')
  assert.equal(pinStatus(true, 'Plan', 'the note is too big'), 'Could not pin Plan: the note is too big')
  assert.equal(pinStatus(false, 'Plan', 'storage is full'), 'Could not unpin Plan: storage is full')
})

// The DOM glue of notes.ts cannot run here (no page): these read its source for the order of the calls that carry the decisions above.
const between = (code: string, from: string, to: string): string => {
  const start = code.indexOf(from)
  const end = code.indexOf(to, start)
  assert.ok(start >= 0 && end > start, `${from} … ${to} not found`)
  return code.slice(start, end)
}

test('notes.ts wires them: focus is noted before a repaint and put back after, a read keeps a pending pin, typing waits, a pin is told after its answer', async () => {
  const code = (await readFile('src/ui/notes.ts', 'utf8')).replace(/\r/g, '')
  const render = between(code, 'function render(leavingPage = false): void', 'function navigate(')
  assert.ok(render.indexOf('focusMark()') < render.indexOf('body.innerHTML') && render.lastIndexOf('body.innerHTML') < render.indexOf('restoreFocus(mark)'), 'noted first, restored after the last replacement')
  assert.match(render, /searchOutdated\(\{ loaded, count: shown\(\)\.length, query \}\)/)
  assert.match(code, /overlayPins\(stored, held\)/, 'a read lays the pending pins over the store')
  assert.match(code, /searchBox\.addEventListener\('input', \(\) => \{\s*clearTimeout\(searchRender\)\s*searchRender = setTimeout\(applySearch, SEARCH_MS\)\s*\}\)/, 'typing sets a timer and does not repaint')
  assert.match(code, /escClearsSearch\(\{ key: event\.key, composing: event\.isComposing, value: searchBox\.value \}\)/)
  assert.match(between(code, 'function clearSearch(', 'function announceFound'), /clearTimeout\(searchRender\)/, 'a cleared box drops the waiting words')
  assert.match(between(code, 'function navigate(', 'const openNote'), /flushSearch\(\)/, 'a page change shows the waiting words first')
  assert.match(between(code, "pane.addEventListener('click'", 'switch (name)'), /if \(name\) flushSearch\(\)/, 'so does a note action')
  const pin = between(code, 'async function pin(', '/** Puts the note back')
  assert.ok(pin.indexOf('pendingPins.set') < pin.indexOf('render()'), 'the pin shows as asked at once')
  assert.ok(pin.indexOf('await orca.plugin.request') < pin.indexOf('announcer.say(pinStatus'), 'said after the answer, not before')
  assert.ok(pin.indexOf('pinAnswered.set') < pin.indexOf('void load()'), 'the answer is noted before the note is read again')
  assert.ok(!pin.includes('pendingPins.delete'), 'the pin is not dropped by the answer: a read that started later drops it (or the timer)')
  assert.match(pin, /say\(`[^`]*`, 6000, true\)/, 'the refusal toast is not read out: the announcer has said it')
  assert.match(between(code, 'async function loadNow', 'const reloadNotes'), /heldPins\(pendingPins, pinAnswered, started\)/, 'a read lays over only the pins it may have missed')
  const nav = between(code, 'function navigate(', 'const openNote')
  assert.match(nav, /clearTimeout\(searchTimer\)/, 'a page change drops the count not yet spoken')
  assert.match(between(code, 'function clearSearch(', 'function announceFound'), /clearTimeout\(searchTimer\)[\s\S]*searchIndex\.clear\(\)/, 'a cleared box drops the count and the cache')
  assert.match(between(code, 'function announceFound', 'function applySearch'), /if \(!searchRow\.hidden\) announcer\.say/, 'the count is said only while the box shows')
  assert.ok(!/announcer\.say\(.*Pinned/.test(code), 'no other place says it')
})

test('a repaint finds a focused checklist box or Send button again', () => {
  const plain = (value: string): string => value
  assert.equal(heldSelector({ action: 'check-item', index: '1' }, plain), '[data-action="check-item"][data-index="1"]')
  assert.equal(heldSelector({ noteAction: 'send-running', terminal: 't1' }, plain), '[data-note-action="send-running"][data-terminal="t1"]')
  assert.equal(heldSelector({ noteAction: 'idea-dismiss', kind: 'todo', text: 'Ship it' }, plain), '[data-note-action="idea-dismiss"][data-kind="todo"][data-text="Ship it"]', 'a suggestion by its words')
})

test('a page change from inside the pane takes focus along: to Back in an opened note, to the row of the note just left', () => {
  const plain = (value: string): string => value
  assert.equal(pageFocus('b', null, plain), '[data-note-action="back"]')
  assert.equal(pageFocus(null, 'a', plain), '[data-note-action="open"][data-id="a"]')
  assert.equal(pageFocus(null, null, plain), null)
})

test('the pane uses them; Esc that cancels an input-method composition keeps the editor; a title alone is saved as such', async () => {
  const source = (await readFile('src/ui/notes.ts', 'utf8')).replace(/\r/g, '')
  assert.match(source, /heldSelector\(held\.dataset, CSS\.escape\)/)
  assert.match(source, /pageFocus\(id, from, CSS\.escape\)/)
  const escapes = source.match(/event\.key === 'Escape'[^)\n]*/g) ?? []
  assert.deepEqual(escapes, Array(3).fill("event.key === 'Escape' && !event.isComposing"))
  assert.match(source, /send\(id, text, true, unchanged\)/)
})

test('Turn into sub-issue keeps the checklist line as written', async () => {
  const app = (await readUiApp()).replace(/\r/g, '')
  assert.match(app, /\.request\('todos\.add', \{ text, parent: id, literal: true \}\)/)
})
