import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { viewSettings } from './ui/view-settings'
import { parseUi } from './ui/view'
import { parseViews, VIEW_NAME_MAX, VIEW_QUERY_MAX, VIEWS_KEY, VIEWS_MAX, type SavedView } from './views'
import * as workerModule from './worker'

let worker: TestWorker | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
})

const filters = { filter: 'all', scope: 'project:Web', priority: 'high', due: 'week', sort: 'newest', query: '#auth' }
const stored = (): SavedView[] => parseViews(worker!.host.data().storage[VIEWS_KEY])
const save = (input: Record<string, unknown>): Promise<SavedView> => worker!.request('views.save', input as never) as Promise<SavedView>
const refused = (words: RegExp) => (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'invalid_params' && words.test(e.message)
const mount = async (storage: Record<string, unknown> = {}): Promise<void> => {
  worker = await mountWorker(workerModule, { host: mockHost({ storage: storage as never }) })
}

test('save, overwrite, rename, remove and restore a view', async () => {
  await mount()
  const made = await save({ name: '  Mine  ', ...filters })
  assert.deepEqual(stored(), [{ id: made.id, name: 'Mine', ...filters }])
  const second = await save({ name: 'Other', ...filters, due: 'any' })
  // Overwrite keeps the name and the place.
  await save({ id: made.id, ...filters, priority: 'low' })
  assert.deepEqual(stored().map((v) => [v.name, v.priority]), [['Mine', 'low'], ['Other', 'high']])
  await worker!.request('views.rename', { id: made.id, name: 'Renamed' })
  assert.deepEqual(stored().map((v) => v.name), ['Renamed', 'Other'])
  const removed = (await worker!.request('views.remove', { id: made.id })) as { view: SavedView; index: number }
  assert.deepEqual([removed.view.name, removed.index, stored().map((v) => v.id)], ['Renamed', 0, [second.id]])
  await worker!.request('views.restore', removed as never)
  assert.deepEqual(stored().map((v) => v.name), ['Renamed', 'Other'])
})

test('two saves at once lose neither', async () => {
  await mount()
  await Promise.all([save({ name: 'A', ...filters }), save({ name: 'B', ...filters })])
  assert.deepEqual(stored().map((v) => v.name), ['A', 'B'])
})

test('a view is refused with a message: no name, a long name, a taken name, too many, a long search, Today, an unknown id', async () => {
  await mount()
  const made = await save({ name: 'Mine', ...filters })
  await assert.rejects(save({ name: '  ', ...filters }), refused(/name/))
  await assert.rejects(save({ name: 'x'.repeat(VIEW_NAME_MAX + 1), ...filters }), refused(/40 characters/))
  await assert.rejects(save({ name: 'mine', ...filters }), refused(/already/))
  await assert.rejects(save({ name: 'today', ...filters }), refused(/already/))
  await assert.rejects(save({ name: 'Long', ...filters, query: 'q'.repeat(VIEW_QUERY_MAX + 1) }), refused(/search/))
  await assert.rejects(save({ id: 'today', ...filters }), refused(/no saved view/))
  await assert.rejects(worker!.request('views.rename', { id: 'today', name: 'Later' }), refused(/no saved view/))
  await assert.rejects(worker!.request('views.remove', { id: 'today' }), refused(/no saved view/))
  await assert.rejects(worker!.request('views.rename', { id: made.id, name: 'Today' }), refused(/already/))
  await assert.rejects(worker!.request('views.restore', { view: {} }), refused(/view/))
  await assert.rejects(worker!.request('views.restore', { view: stored()[0], index: 0 }), refused(/already/))
  // The same name in another case is its own rename.
  await worker!.request('views.rename', { id: made.id, name: 'MINE' })
  for (let i = 1; i < VIEWS_MAX; i++) await save({ name: `v${i}`, ...filters })
  await assert.rejects(save({ name: 'one more', ...filters }), refused(/20 views/))
  assert.equal(stored().length, VIEWS_MAX)
})

test('junk under the key does not crash a save', async () => {
  await mount({ [VIEWS_KEY]: { not: 'a list' } })
  await save({ name: 'Mine', ...filters })
  assert.equal(stored().length, 1)
})

// Rollback: 0.8.1 and 0.9.0 save view settings with this same `viewSettings` code, to the `ui` key only.
test('views live under their own key: a views request writes nothing else, and an older ui save leaves them alone', async () => {
  const ui = { filter: 'done', scope: 'all', sort: 'due', somethingNewer: 1 }
  const todos = [{ id: 'a', title: 'A' }]
  await mount({ ui, todos })
  // The worker's own writes at load (migrations, the notify plan) are done first.
  await new Promise((resolve) => setTimeout(resolve, 100))
  const rest = (): Record<string, unknown> => {
    const { [VIEWS_KEY]: _, ...others } = worker!.host.data().storage
    return structuredClone(others)
  }
  const untouched = rest()
  const made = await save({ name: 'Mine', ...filters })
  await worker!.request('views.rename', { id: made.id, name: 'Two' })
  await worker!.request('views.remove', { id: made.id })
  assert.deepEqual(rest(), untouched)
  assert.deepEqual(worker!.host.data().storage.ui, ui)

  await save({ name: 'Kept', ...filters })
  const before = worker!.host.data().storage[VIEWS_KEY]
  const map = new Map<string, unknown>([['ui', ui], [VIEWS_KEY, before]])
  const old = viewSettings({ get: async (k) => map.get(k), set: async (k, v) => void map.set(k, v) }, 'ui', parseUi)
  await old.save({ filter: 'all' })
  assert.deepEqual(map.get(VIEWS_KEY), before)
  assert.ok(!('views' in (map.get('ui') as object)))
  assert.equal((map.get('ui') as { sort: string }).sort, 'due')
})

test('renaming a project renames it in the views that name it, in any case', async () => {
  await mount()
  await worker!.request('projects.add', { name: 'Web' })
  await worker!.request('projects.add', { name: 'API' })
  await save({ name: 'Web only', ...filters, scope: 'project:web' })
  await save({ name: 'API only', ...filters, scope: 'project:API' })
  await save({ name: 'Everything', ...filters, scope: 'all' })
  await worker!.request('projects.update', { name: 'Web', rename: 'Site' })
  assert.deepEqual(stored().map((v) => v.scope), ['project:Site', 'project:API', 'all'])
  // A change of case only is a rename too: the list matches a view's focus exactly.
  await worker!.request('projects.update', { name: 'Site', rename: 'SITE' })
  assert.deepEqual(stored().map((v) => v.scope), ['project:SITE', 'project:API', 'all'])
})

// Rollback: an older build never reads `views`, and a rename leaves every other key as it did before views.
test('a rename writes `views` only for a view that names the project, and nothing else differs for it', async () => {
  const todos = [{ id: 'a', title: 'A', project: 'Web', status: 'ready', createdAt: 5 }]
  const projects = [{ name: 'Web', color: 'teal', repo: null, folder: null, createdAt: 5 }]
  const view = { id: 'v1', name: 'Web only', ...filters }
  const renamed = async (views?: unknown): Promise<{ views: unknown; rest: string }> => {
    await worker?.deactivate()
    await mount({ todos, projects, ...(views === undefined ? {} : { [VIEWS_KEY]: views }) })
    await new Promise((resolve) => setTimeout(resolve, 100))
    await worker!.request('projects.update', { name: 'Web', rename: 'Site' })
    const { [VIEWS_KEY]: after, ...others } = worker!.host.data().storage
    return { views: after, rest: JSON.stringify(others).replace(/\d{12,}/g, 'T') }
  }
  const none = await renamed()
  assert.equal(none.views, undefined)
  const named = await renamed([view])
  assert.deepEqual(named.views, [{ ...view, scope: 'project:Site' }])
  assert.equal(named.rest, none.rest)
  // Nothing names it: the stored value is left as it is, not rewritten tidied.
  const other = [{ ...view, scope: 'project:API', extra: 1 }]
  assert.deepEqual((await renamed(other)).views, other)
})
