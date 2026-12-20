import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { removedScope, renamedScope, viewSettings } from './view-settings'

test('renamedScope: a focus on a project renamed elsewhere goes to its new name', () => {
  const web = { name: 'Web', createdAt: 1 }
  const api = { name: 'Api', createdAt: 2 }
  assert.equal(renamedScope('project:web', [web, api], [{ name: 'Website', createdAt: 1 }, api]), 'project:Website')
  assert.equal(renamedScope('project:Web', [web, api], [api]), null, 'removed, not renamed')
  assert.equal(renamedScope('project:Web', [web], [web]), null)
  assert.equal(renamedScope('project:Api', [web, api], [{ name: 'Website', createdAt: 1 }, api]), null)
  assert.equal(renamedScope('all', [web], [{ name: 'Website', createdAt: 1 }]), null)
  assert.equal(renamedScope('project:Web', [web], [{ name: 'X', createdAt: 1 }, { name: 'Y', createdAt: 1 }]), null, 'no telling which')
})

test('removedScope: a focus on a project removed elsewhere is given up', () => {
  const web = { name: 'Web', createdAt: 1 }
  const api = { name: 'Api', createdAt: 2 }
  assert.equal(removedScope('project:web', [web, api], [api], []), true)
  assert.equal(removedScope('project:Web', [web], [], [{ project: 'Web' }]), true, 'its to-dos are written after its record')
  assert.equal(removedScope('project:Web', [web], [web], []), false, 'still there')
  assert.equal(removedScope('project:Web', [api], [api], []), false, 'never had a record here')
  assert.equal(removedScope('project:Web', null, [api], []), true, 'removed while the view was closed')
  assert.equal(removedScope('project:Web', null, [api], [{ project: 'web' }]), false, 'a to-do still names it')
  assert.equal(removedScope('all', [web], [], []), false)
  assert.equal(removedScope('repo:acme/web', null, [], []), false)
})

test('app: a reload gives up the focus on a removed project', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app.slice(app.indexOf('async function readTodos('), app.indexOf('const reloadTodos')), /removedScope\(ui\.scope, projectsRead \? before : null, projects, todos\)/)
})

test('app: a reload follows a rename, and a rename here moves the stored focus too', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app.slice(app.indexOf('async function readTodos('), app.indexOf('const reloadTodos')), /renamedScope\(ui\.scope, before, projects\)/)
  const change = app.slice(app.indexOf('function followRename('), app.indexOf('function commitRename('))
  assert.match(change, /settings\s*\.read\(\)[\s\S]*?settings\.save\(\{ scope: `project:\$\{to\}` \}\)/)
  assert.match(change, /followRename\(p\.name, patch\.rename\)/)
})

interface Ui {
  appearance: string
  filter: string
}

const parse = (value: unknown): Ui => ({ appearance: 'auto', filter: 'active', ...(value as Partial<Ui> | undefined) })

/** One stored object that both views read and write. */
function shared() {
  let stored: unknown
  return {
    get: async () => stored,
    set: async (_key: string, value: unknown) => void (stored = value),
    now: () => stored
  }
}

test('each view writes only what was picked, so the other view\'s change stays', async () => {
  const storage = shared()
  const panel = viewSettings(storage, 'ui', parse)
  const tab = viewSettings(storage, 'ui', parse)
  await tab.save({ appearance: 'light' })
  await panel.save({ filter: 'done' })
  assert.deepEqual(storage.now(), { appearance: 'light', filter: 'done' })
})

test('two quick saves of one view both stay', async () => {
  const storage = shared()
  const panel = viewSettings(storage, 'ui', parse)
  await Promise.all([panel.save({ appearance: 'light' }), panel.save({ filter: 'done' })])
  assert.deepEqual(storage.now(), { appearance: 'light', filter: 'done' })
})

test('a read after another view\'s change gives it, and nothing when this view has saved since it asked', async () => {
  const storage = shared()
  const panel = viewSettings(storage, 'ui', parse)
  await viewSettings(storage, 'ui', parse).save({ appearance: 'light' })
  assert.equal((await panel.read())?.appearance, 'light')
  const read = panel.read()
  await panel.save({ appearance: 'auto' })
  assert.equal(await read, null)
})

test('a failed save does not stop the next one', async () => {
  const storage = shared()
  let fail = true
  const panel = viewSettings(
    { get: storage.get, set: (key, value) => (fail ? Promise.reject(new Error('no')) : storage.set(key, value)) },
    'ui',
    parse
  )
  await panel.save({ filter: 'done' }).catch(() => undefined)
  fail = false
  await panel.save({ appearance: 'light' })
  assert.deepEqual(storage.now(), { appearance: 'light', filter: 'active' })
})

test('app: settings are saved through it, and theme and grouping follow the other view', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.ok(!app.includes('storage.set(UI_KEY'), 'nothing writes the whole object')
  assert.match(app, /settings\.save\(next\)/)
  assert.match(app, /if \(key === UI_KEY\) void followSettings\(\)/)
  assert.match(app, /const \{ appearance, subs, agents, agent, agentPicked \} = stored/)
})

test('no panel save is left as an uncaught rejection when the host refuses it', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /settings\.save\(next\)\.catch\(/)
  assert.ok(!/void settings\.save\(/.test(app))
  assert.match(await readFile('src/ui/notes.ts', 'utf8'), /orca\.storage\.set\(NOTES_UI_KEY, ui\)\.catch\(/)
})
