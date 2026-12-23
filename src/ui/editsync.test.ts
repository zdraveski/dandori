import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { holdRefused, openEdit, syncEditor, typedEdit, type EditState } from './editsync'

test('a text the save refused is what the next editor of that field opens with, until one is saved', () => {
  const held = new Map<string, EditState>()
  holdRefused(held, 'a:description', { typed: 'x'.repeat(20_800), base: 'old' })
  assert.deepEqual(openEdit(held, 'a:description', 'old'), { typed: 'x'.repeat(20_800), base: 'old' })
  assert.deepEqual(openEdit(held, 'b:description', 'b’s own'), { typed: 'b’s own', base: 'b’s own' })
  holdRefused(held, 'a:description', null)
  assert.deepEqual(openEdit(held, 'a:description', 'old'), { typed: 'old', base: 'old' })
})

test('app: an over-long description is not counted as saved, and its text opens again', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const save = app.slice(app.indexOf('function saveEditor('), app.indexOf('function closeEditor('))
  assert.ok(save.indexOf('parsePatch(') > 0 && save.indexOf('parsePatch(') < save.indexOf('editBase = typed'), 'checked before the text counts as saved')
  assert.match(save, /holdRefused\(refusedEdits, key, \{ typed, base: editBase \}\)/)
  const field = app.slice(app.indexOf('function renderField('), app.indexOf('function autosize('))
  assert.match(field, /openEdit\(refusedEdits, `\$\{todo\.id\}:\$\{field\}`, todo\[field\]\)/)
})

test('an editor opened and left alone sends nothing, even when the stored text changed meanwhile', () => {
  const opened = { typed: '', base: '' }
  assert.equal(typedEdit(opened), null)
  const after = syncEditor(opened, 'Agent wrote this plan')
  assert.deepEqual(after, { typed: 'Agent wrote this plan', base: 'Agent wrote this plan' })
  assert.equal(typedEdit(after), null)
})

test('an unchanged editor takes a newer stored text, and the same text again changes nothing', () => {
  const state = { typed: 'old', base: 'old' }
  assert.deepEqual(syncEditor(state, 'new'), { typed: 'new', base: 'new' })
  assert.deepEqual(syncEditor(state, 'old'), state)
})

test('typed text is sent, and stays when the stored text changed too', () => {
  const state = { typed: 'mine', base: 'old' }
  assert.equal(typedEdit(state), 'mine')
  assert.equal(syncEditor(state, 'theirs'), state)
  assert.equal(typedEdit(syncEditor(state, 'theirs')), 'mine')
})

test('typing the text back to what it was opened with sends nothing', () => {
  assert.equal(typedEdit({ typed: 'old', base: 'old' }), null)
})

// The page's wiring of the two functions above (app.ts): nothing else tells that the editors really use them.
const part = (app: string, from: string, to: string): string => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)))

test('app: the description and notes editor saves only what was typed since it matched storage', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const save = part(app, 'function saveEditor(', 'function closeEditor(')
  assert.ok(save.length > 200, 'found saveEditor')
  assert.match(save, /typedEdit\(\{ typed: area\.value, base: editBase \}\)/, 'what was typed since the editor matched storage')
  assert.match(save, /if \(typed === null\) return/, 'nothing typed: nothing is sent, the stored text may be newer')
  assert.match(save, /const base = editBase\s*editBase = typed\s*update\(todo\.id, \{ \[field\]: typed, \[`\$\{field\}Base`\]: base \}/, 'what was typed is sent, with what it was typed over, so the worker keeps lines added meanwhile')
  assert.ok(!/area\.value !== todo\[field\]/.test(save), 'the editor’s text is never compared with the stored text alone')
})

test('app: the title saves only what was typed since it matched storage', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const save = part(app, 'function saveTitle(', 'function addLinks(')
  assert.ok(save.length > 200, 'found saveTitle')
  assert.match(save, /if \(typedEdit\(\{ typed: area\.value, base: titleBase \}\) === null\) return/, 'untouched, a rename made elsewhere stays')
})

test('app: an open editor and a focused title follow a change made elsewhere unless something was typed in them', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const field = part(app, 'function renderField(', 'function autosize(')
  assert.ok(field.length > 400, 'found renderField')
  assert.match(field, /syncEditor\(\{ typed: open\.value, base: editBase \}, todo\[field\]\)/, 'the open editor follows the stored text')
  assert.match(field, /if \(open\.value !== synced\.typed\) \{[\s\S]*?open\.value = synced\.typed/, 'and shows it')
  assert.match(field, /editBase = synced\.base/, 'and remembers what it now matches')
  assert.match(field, /editBase = todo\[field\]\s*\/\/ A text the save refused/, 'a fresh editor matches the stored text it opens with')
  const details = part(app, 'if (document.activeElement !== title) {', 'autosize(title)')
  assert.match(details, /syncEditor\(\{ typed: title\.value, base: titleBase \}, todo\.title\)/, 'the focused title follows a rename made elsewhere')
  assert.match(details, /titleBase = synced\.base/, 'and remembers what it now matches')
  assert.match(details, /titleBase = todo\.title/, 'an unfocused title matches the stored one')
})

test('app: retrying a refused editor save clears refusedEdits when it succeeds', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const save = part(app, 'function saveEditor(', 'function closeEditor(')
  const upd = part(app, 'function update(', 'const BEAT_MS')
  assert.match(upd, /retriable\(\(\) => own\(orca\.plugin\.request\('todos\.update', \{ id, \.\.\.patch \}\)\), \(\) => \{[^}]*onOk\?\.\(\)[^}]*\}, onFail\)/)
  assert.match(save, /if \(saved && saved\.typed === typed && saved\.base === base\) holdRefused\(refusedEdits, key, null\)/)
})
