// Tests for move-storage.mjs: every run works on a temporary plugins-data folder, never Orca's own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, appendFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { defaultRoot, run } from './move-storage.mjs'

const STORE = {
  'folders.migrated': true,
  projects: [{ id: 'p1', name: 'AR' }],
  todos: [
    { id: 'a', ref: 'AR-1', title: 'one' },
    { id: 'b', ref: 'AR-2', title: 'two' },
    { id: 'c', ref: 'AR-3', title: 'three' }
  ],
  refs: { prefixes: {}, next: {} }
}

/** A plugins-data folder laid out as Orca's: <appdata>/orca/plugins-data, with the source storage in it. */
const root = (target) => {
  const dir = join(mkdtempSync(join(tmpdir(), 'move-storage-')), 'orca', 'plugins-data')
  mkdirSync(join(dir, 'local.todo-kanso'), { recursive: true })
  writeFileSync(join(dir, 'local.todo-kanso', 'storage.json'), JSON.stringify(STORE))
  if (target !== undefined) {
    mkdirSync(join(dir, 'local.dandori'))
    writeFileSync(join(dir, 'local.dandori', 'storage.json'), JSON.stringify(target))
  }
  return dir
}

/** The %APPDATA% that makes `dir` Orca's own plugins-data folder. */
const appdataOf = (dir) => dirname(dirname(dir))

/** Runs the script; `plugins` stands in for Orca's list of loaded plugins (none unless a test says), `asked` counts the questions. */
const go = (args, deps = {}) => {
  const lines = []
  let asked = 0
  const loaded = deps.loaded ?? []
  const plugins = () => {
    asked++
    if (loaded instanceof Error) throw loaded
    return loaded
  }
  const { loaded: _, ...rest } = deps
  const code = run(args, { out: (s) => lines.push(s), err: (s) => lines.push(`ERR ${s}`), env: {}, plugins, ...rest })
  return { code, text: lines.join('\n'), asked }
}

const backups = (dir) => {
  const at = join(dirname(dir), 'move-storage-backup')
  return existsSync(at) ? readdirSync(at).map((n) => join(at, n)) : []
}
const ids = (file) => JSON.parse(readFileSync(file, 'utf8')).todos.map((t) => t.id)

test('dry run by default: says what it would copy and both counts, writes nothing', () => {
  const dir = root()
  const { code, text } = go(['--root', dir])
  assert.equal(code, 0)
  assert.match(text, /dry run/i)
  assert.match(text, /local\.todo-kanso: 3 to-dos/)
  assert.match(text, /local\.dandori: none \(no storage yet\)/)
  assert.match(text, /storage\.json/)
  assert.equal(existsSync(join(dir, 'local.dandori')), false)
})

test('--apply copies the storage byte for byte, keeps the source and verifies the ids', () => {
  const dir = root()
  const before = readFileSync(join(dir, 'local.todo-kanso', 'storage.json'))
  const { code, text } = go(['--root', dir, '--apply'])
  assert.equal(code, 0, text)
  assert.deepEqual(readFileSync(join(dir, 'local.dandori', 'storage.json')), before)
  assert.deepEqual(readFileSync(join(dir, 'local.todo-kanso', 'storage.json')), before, 'source untouched')
  assert.match(text, /verified: 3 to-dos, same ids/)
  assert.deepEqual(readdirSync(join(dir, 'local.dandori')), ['storage.json'], 'no temporary file left')
})

test('a list stored in parts is counted and its ids compared', () => {
  const parts = { ...STORE, todos: { chunked: 1, gen: 'abc-1', parts: 2 }, 'todos.abc-1.0': STORE.todos.slice(0, 2), 'todos.abc-1.1': STORE.todos.slice(2), 'todos.old-1.0': STORE.todos }
  const dir = root(parts)
  writeFileSync(join(dir, 'local.todo-kanso', 'storage.json'), JSON.stringify(parts))
  assert.match(go(['--root', dir]).text, /local\.todo-kanso: 3 to-dos/)
  assert.match(go(['--root', dir, '--apply']).text, /already has data \(3 to-dos\)/)
  assert.match(go(['--root', dir, '--apply', '--force']).text, /verified: 3 to-dos, same ids/)
})

test('--apply refuses when the target already has data, unless --force', () => {
  const dir = root({ todos: [{ id: 'z', title: 'new' }] })
  const refused = go(['--root', dir, '--apply'])
  assert.equal(refused.code, 1)
  assert.match(refused.text, /local\.dandori already has data \(1 to-do\).*--force/)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'local.dandori', 'storage.json'), 'utf8')).todos.map((t) => t.id), ['z'])
  const forced = go(['--root', dir, '--apply', '--force'])
  assert.equal(forced.code, 0, forced.text)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'local.dandori', 'storage.json'), 'utf8')).todos.map((t) => t.id), ['a', 'b', 'c'])
})

test('an empty target folder or an empty storage counts as no data', () => {
  const dir = root({})
  const { code, text } = go(['--root', dir, '--apply'])
  assert.equal(code, 0, text)
})

test('a missing or unreadable source stops with an error and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'move-storage-'))
  const missing = go(['--root', dir, '--apply'])
  assert.equal(missing.code, 1)
  assert.match(missing.text, /no storage at .*local\.todo-kanso/)
  mkdirSync(join(dir, 'local.todo-kanso'))
  writeFileSync(join(dir, 'local.todo-kanso', 'storage.json'), '{ not json')
  const broken = go(['--root', dir, '--apply'])
  assert.equal(broken.code, 1)
  assert.match(broken.text, /cannot read .*storage\.json/)
  assert.equal(existsSync(join(dir, 'local.dandori')), false)
})

test('--from and --to pick other keys; the same key twice is refused', () => {
  const dir = root()
  assert.equal(go(['--root', dir, '--from', 'local.todo-kanso', '--to', 'local.todo-kanso']).code, 1)
  const { code, text } = go(['--root', dir, '--to', 'local.other', '--apply'])
  assert.equal(code, 0, text)
  assert.ok(existsSync(join(dir, 'local.other', 'storage.json')))
})

test('unknown options are refused', () => {
  assert.equal(go(['--root', root(), '--aply']).code, 1)
})

test("on Orca's own plugins-data, --apply refuses while either key is loaded in Orca, and says how to unload", () => {
  for (const key of ['local.todo-kanso', 'local.dandori']) {
    const dir = root()
    const env = { APPDATA: appdataOf(dir) }
    const refused = go(['--apply'], { env, loaded: [key, 'other.plugin'] })
    assert.equal(refused.code, 1)
    assert.equal(refused.asked, 1)
    assert.match(refused.text, new RegExp(`${key.replace('.', '\\.')} is loaded in Orca.*orca plugin dev unload ${key.replace('.', '\\.')}`))
    assert.equal(existsSync(join(dir, 'local.dandori', 'storage.json')), false, 'nothing copied')
    const dry = go([], { env, loaded: [key] })
    assert.equal(dry.code, 0)
    assert.match(dry.text, /would refuse: .*is loaded in Orca/)
    assert.doesNotMatch(dry.text, /would copy/)
  }
})

test("on Orca's own plugins-data with neither key loaded, it says so and copies", () => {
  const dir = root()
  const { code, text, asked } = go(['--apply'], { env: { APPDATA: appdataOf(dir) }, loaded: ['local.other-plugin'] })
  assert.equal(code, 0, text)
  assert.equal(asked, 1)
  assert.match(text, /orca: neither local\.todo-kanso nor local\.dandori is loaded/)
  assert.match(text, /verified: 3 to-dos/)
})

test('when Orca cannot be asked, it warns and goes on', () => {
  const dir = root()
  const { code, text } = go(['--apply'], { env: { APPDATA: appdataOf(dir) }, loaded: new Error('orca not found') })
  assert.equal(code, 0, text)
  assert.match(text, /orca: could not ask which plugins are loaded \(orca not found\); make sure neither local\.todo-kanso nor local\.dandori is loaded/)
  assert.match(text, /verified: 3 to-dos/)
})

test("a --root that is not Orca's own plugins-data is not checked against Orca", () => {
  const dir = root()
  const { code, text, asked } = go(['--root', dir, '--apply'], { env: { APPDATA: join(tmpdir(), 'not-this-one') }, loaded: ['local.todo-kanso'] })
  assert.equal(code, 0, text)
  assert.equal(asked, 0)
  assert.match(text, /not Orca's plugins-data; not asking Orca/)
})

test("--force first saves the target's files to a dated backup folder and says where", () => {
  const dir = root({ todos: [{ id: 'z', title: 'new' }] })
  writeFileSync(join(dir, 'local.dandori', 'settings.json'), '{"notes.enabled":false}')
  const before = readFileSync(join(dir, 'local.dandori', 'storage.json'))
  const dry = go(['--root', dir])
  assert.match(dry.text, /would refuse: local\.dandori already has data \(1 to-do\); pass --force to overwrite it \(its files are saved first to .*move-storage-backup/)
  const { code, text } = go(['--root', dir, '--apply', '--force'])
  assert.equal(code, 0, text)
  const [saved] = backups(dir)
  assert.ok(saved, 'a backup folder')
  assert.match(saved, /local\.dandori-\d{8}-\d{6}$/)
  assert.deepEqual(readFileSync(join(saved, 'storage.json')), before)
  assert.equal(readFileSync(join(saved, 'settings.json'), 'utf8'), '{"notes.enabled":false}')
  assert.ok(text.includes(saved), `the output names ${saved}`)
  assert.match(text, /saved local\.dandori's files \(settings\.json, storage\.json\)/)
  assert.deepEqual(ids(join(dir, 'local.dandori', 'storage.json')), ['a', 'b', 'c'])
  assert.equal(existsSync(join(dir, 'move-storage-backup')), false, 'the backup is outside plugins-data')
  const again = go(['--root', dir, '--apply', '--force'])
  assert.equal(again.code, 0, again.text)
  assert.equal(backups(dir).length, 2, 'a second run never overwrites the first backup')
})

/** A copy that lets the source change right after it copies storage.json, as a plugin still writing would. */
const racyCopy = (from, to) => {
  copyFileSync(from, to)
  if (from.endsWith('storage.json')) appendFileSync(from, ' ')
}

test('a failed verify puts a new target back as it was (no storage) and says what to do', () => {
  const dir = root()
  const failed = go(['--root', dir, '--apply'], { copyFile: racyCopy })
  assert.equal(failed.code, 1)
  assert.match(failed.text, /verify failed: storage\.json differs from the source/)
  assert.match(failed.text, /local\.dandori is back as it was/)
  assert.match(failed.text, /orca plugin list/)
  assert.equal(existsSync(join(dir, 'local.dandori')), false, 'no half copy left')
  const dry = go(['--root', dir])
  assert.match(dry.text, /local\.dandori: none \(no storage yet\)/)
  assert.match(dry.text, /would copy 1 file/)
})

test('a failed verify under --force puts the old target back and names the backup', () => {
  const dir = root({ todos: [{ id: 'z', title: 'new' }] })
  const before = readFileSync(join(dir, 'local.dandori', 'storage.json'))
  const failed = go(['--root', dir, '--apply', '--force'], { copyFile: racyCopy })
  assert.equal(failed.code, 1)
  assert.match(failed.text, /verify failed/)
  assert.deepEqual(readFileSync(join(dir, 'local.dandori', 'storage.json')), before, 'the target as before the move')
  const [saved] = backups(dir)
  assert.ok(saved && failed.text.includes(saved), 'the output names the backup folder')
  assert.deepEqual(readdirSync(join(dir, 'local.dandori')), ['storage.json'], 'no temporary file left')
  const dry = go(['--root', dir])
  assert.match(dry.text, /would refuse: .*--force/)
})

test('Orca’s plugins-data folder per system, null when the environment does not say', () => {
  assert.equal(defaultRoot({ APPDATA: 'A' }, 'win32'), join('A', 'orca', 'plugins-data'))
  assert.equal(defaultRoot({ HOME: 'H' }, 'darwin'), join('H', 'Library', 'Application Support', 'orca', 'plugins-data'))
  assert.equal(defaultRoot({ HOME: 'H' }, 'linux'), join('H', '.config', 'orca', 'plugins-data'))
  assert.equal(defaultRoot({ HOME: 'H', XDG_CONFIG_HOME: 'X' }, 'linux'), join('X', 'orca', 'plugins-data'))
  for (const platform of ['win32', 'darwin', 'linux']) assert.equal(defaultRoot({}, platform), null)
})

test('on Windows, differing case between APPDATA and --root still matches Orca plugins-data and refuses when a key is loaded', () => {
  const dir = root()
  const env = { APPDATA: appdataOf(dir).toUpperCase() }
  const refused = go(['--root', dir, '--apply'], { env, loaded: ['local.dandori'], platform: 'win32' })
  assert.equal(refused.code, 1)
  assert.equal(refused.asked, 1)
  assert.match(refused.text, /local\.dandori is loaded in Orca/)
})

test('same folder under differing case (win32) or relative path is refused', () => {
  const dir = root()
  const caseOnly = go(['--root', dir, '--from', 'local.Todo-Kanso', '--to', 'local.todo-kanso', '--apply'], { platform: 'win32' })
  assert.equal(caseOnly.code, 1)
  assert.match(caseOnly.text, /same key/)
  const rel = go(['--root', dir, '--from', './local.todo-kanso', '--to', 'local.todo-kanso', '--apply'])
  assert.equal(rel.code, 1)
  assert.match(rel.text, /same key/)
})

test('on Windows, failed verify rollback matches target filenames case-insensitively and restores atomically without tmp leftovers', () => {
  const dir = root()
  const dst = join(dir, 'local.dandori')
  mkdirSync(dst)
  const original = JSON.stringify({ todos: [{ id: 'old', title: 'Keep me' }] })
  writeFileSync(join(dst, 'Storage.json'), original)
  const failed = go(['--root', dir, '--apply', '--force'], { copyFile: racyCopy, platform: 'win32' })
  assert.equal(failed.code, 1)
  assert.match(failed.text, /verify failed/)
  const restoredFiles = readdirSync(dst)
  assert.equal(restoredFiles.some((f) => f.endsWith('.move-storage.tmp')), false, 'no tmp leftovers')
  const storageName = restoredFiles.find((f) => f.toLowerCase() === 'storage.json')
  assert.ok(storageName, 'target storage file restored instead of deleted')
  assert.equal(readFileSync(join(dst, storageName), 'utf8'), original)
})
