import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { GUIDE_SECTIONS } from './guide'
import { letterKey, slashSearch } from './keys'

test('keys: / opens the notes’ search from the notes, else the to-dos’, never a covered one', () => {
  const run = (inNotes: boolean, hasNotes: boolean, covered: boolean): [boolean, string[]] => {
    const opened: string[] = []
    const notes = (): boolean => {
      if (hasNotes) opened.push('notes')
      return hasNotes
    }
    const used = slashSearch(inNotes, notes, covered, () => void opened.push('todos'))
    return [used, opened]
  }
  assert.deepEqual(run(true, true, false), [true, ['notes']])
  assert.deepEqual(run(true, true, true), [true, ['notes']])
  assert.deepEqual(run(true, false, false), [true, ['todos']])
  assert.deepEqual(run(false, true, false), [true, ['todos']])
  assert.deepEqual(run(false, true, true), [false, []])
})

const press = (key: string, more: Partial<Parameters<typeof letterKey>[0]> = {}): Parameters<typeof letterKey>[0] => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  repeat: false,
  isComposing: false,
  ...more
})

test('keys: n, s and p are new to-do, status and priority', () => {
  assert.equal(letterKey(press('n'), false), 'new')
  assert.equal(letterKey(press('s'), false), 'status')
  assert.equal(letterKey(press('p'), false), 'priority')
  assert.equal(letterKey(press('x'), false), 'select')
  assert.equal(letterKey(press('q'), false), null)
})

test('keys: n, s and p do nothing while busy, with a modifier, held down or composing', () => {
  for (const key of ['n', 's', 'p']) {
    assert.equal(letterKey(press(key), true), null)
    for (const more of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { repeat: true }, { isComposing: true }])
      assert.equal(letterKey(press(key, more), false), null)
  }
})

test('keys: the app counts typing, a menu, a list, the colour palette, a page and the Notes pane as busy', async () => {
  const app = await readUiApp()
  const from = app.indexOf('const busy =')
  const part = app.slice(from, from + 400)
  for (const wanted of [/typing/, /menu !== null/, /\.menu-list/, /\[role="listbox"\]/, /\.palette/, /getPage\(\) !== null/, /keyPane === 'notes'/]) assert.match(part, wanted)
  assert.match(app, /letterKey\(event, busy\)/)
})

test('keys: n, s and p are listed in the Guide and in docs/guide.md', async () => {
  const keys = GUIDE_SECTIONS.flatMap((s) => s.keys ?? []).flatMap((k) => k.keys)
  const docs = await readFile('docs/guide.md', 'utf8')
  for (const key of ['n', 's', 'p']) {
    assert.ok(keys.includes(key), key)
    assert.ok(docs.includes(`| \`${key}\` |`), key)
  }
})
