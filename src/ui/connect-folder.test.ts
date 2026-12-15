import { assert, test } from 'orca/testing'
import { commitFolder, connectReady, escapeField, folderToConnect, openFolderField, typeFolder, type FolderPage } from './connect-folder'

const page = (over: Partial<FolderPage> = {}): FolderPage => ({ naming: false, folder: null, otherField: false, ...over })

test('opening Other folder… remembers the pick, and Escape in it puts the pick back and closes it', () => {
  const open = openFolderField(page({ folder: 'agent/todos' }))
  assert.equal(open.otherField, true)
  assert.equal(open.folderBefore, 'agent/todos')
  const typed = typeFolder(open, 'docs/x')
  assert.equal(typed.folder, 'docs/x')
  const closed = escapeField(typed, 'c-folder')
  assert.deepEqual([closed.otherField, closed.folder, closed.naming], [false, 'agent/todos', false])
})

test('Escape in the folder field with no earlier pick leaves no folder, not the typed text', () => {
  const closed = escapeField(typeFolder(openFolderField(page()), 'typed'), 'c-folder')
  assert.equal(closed.folder, null)
  assert.equal(closed.otherField, false)
})

test('Escape in the new-project field closes only that: an open folder field and its text stay', () => {
  const open = typeFolder(openFolderField(page({ folder: 'a', naming: true })), 'docs/typed')
  const closed = escapeField(open, 'c-new')
  assert.equal(closed.naming, false)
  assert.equal(closed.otherField, true)
  assert.equal(closed.folder, 'docs/typed')
  assert.equal(closed.folderBefore, 'a')
})

test('typing keeps the text as typed, even empty', () => {
  assert.equal(typeFolder(page({ otherField: true }), '  docs ').folder, '  docs ')
  assert.equal(typeFolder(page({ otherField: true, folder: 'x' }), '').folder, '')
})

test('Connect with a closed field uses the pick as it is', () => {
  const p = page({ folder: 'agent/todos' })
  assert.deepEqual(folderToConnect(p, 'agent/todos'), { page: p, folder: 'agent/todos' })
})

test('Connect with an open field checks the typed text, closes the field and connects the cleaned folder', () => {
  const done = folderToConnect(page({ otherField: true, folder: ' docs/todos/ ' }), ' docs/todos/ ')
  assert.ok(!('error' in done))
  if ('error' in done) return
  assert.equal(done.folder, 'docs/todos')
  assert.equal(done.page.otherField, false)
  assert.equal(done.page.folder, 'docs/todos')
})

test('an empty or unusable typed folder is refused with a sentence, never swapped for the default', () => {
  for (const text of ['', '   ', '/abs', '../out', 'C:\\x']) {
    const done = folderToConnect(page({ otherField: true, folder: text }), text)
    assert.ok('error' in done, JSON.stringify(text))
    if (!('error' in done)) return
    assert.match(done.error, /^[A-Z].*\.$/, JSON.stringify(text))
  }
})

test('Enter in the field commits the same way: cleaned on success, a sentence on failure', () => {
  const ok = commitFolder(page({ otherField: true }), 'a//b')
  assert.ok(!('error' in ok))
  assert.ok('error' in commitFolder(page({ otherField: true }), '..'))
})

test('Connect is enabled with a project, a repo and a folder, and not while busy', () => {
  const v = { hasProject: true, repo: 'r', folder: 'agent/todos', otherField: false, busy: null }
  assert.equal(connectReady(v), true)
  assert.equal(connectReady({ ...v, busy: 'connect' }), false)
  assert.equal(connectReady({ ...v, hasProject: false }), false)
  assert.equal(connectReady({ ...v, repo: null }), false)
  assert.equal(connectReady({ ...v, folder: null }), false)
  assert.equal(connectReady({ ...v, folder: '' }), false, 'a closed field with no folder is not ready')
})

test('an open field keeps Connect enabled while it holds a string, even empty, so Connect can say why; no string disables it', () => {
  const v = { hasProject: true, repo: 'r', folder: '', otherField: true, busy: null }
  assert.equal(connectReady(v), true)
  assert.equal(connectReady({ ...v, folder: null }), false)
})
