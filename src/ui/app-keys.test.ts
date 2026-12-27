import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'

test('app: a project record reads its folder status and code-folder flag by own key, so a project named constructor or __proto__ gets none of Object.prototype', async () => {
  const app = await readUiApp()
  const from = app.indexOf('const infos = (): ProjectInfo[] =>')
  assert.ok(from > 0, 'found infos')
  const part = app.slice(from, from + 700)
  assert.match(part, /Object\.hasOwn\(codeFound, key\)/)
  assert.match(part, /Object\.hasOwn\(statuses, key\)/)
})

test('app: Esc during IME composition is left alone in the add field, search, title and editor', async () => {
  const app = await readUiApp()
  assert.match(app, /event\.key === 'Escape' && !event\.isComposing\) addInput\.value = ''/)
  assert.match(app, /event\.key !== 'Escape' \|\| event\.isComposing\) return\s+openSearch\(false\)/)
  const title = app.indexOf("field.id === 'd-title'")
  assert.ok(/event\.key === 'Escape' && !event\.isComposing\) \{\s+event\.stopPropagation\(\)/.test(app.slice(title, title + 400)), 'title')
  const editor = app.indexOf('if (field instanceof HTMLTextAreaElement) {', title)
  assert.ok(/\(event\.key === 'Escape' && !event\.isComposing\)/.test(app.slice(editor, editor + 200)), 'editor')
})

test('app: search from a to-do or a page brings the list back; only the board drawer covers it', async () => {
  const app = await readUiApp()
  assert.match(app, /const covered = mode === 'board' && !detailsView\.hidden/)
  assert.match(app, /const searchCovered = \(\): boolean => mode === 'panel' && Boolean\(selectedId \|\| page\(\)\)/)
  assert.match(app, /function showSearch\(\): void \{\s+if \(searchCovered\(\)\) closeDetails\(\)\s+openSearch\(true\)/)
  assert.match(app, /if \(searchCovered\(\)\) showSearch\(\)\s+else openSearch\(!getSearching\(\)\)/)
})

test('app: a refused quick-add or sub-issue add puts the typed text back, only if the field is still empty', async () => {
  const app = await readUiApp()
  assert.match(app, /function run\(request: Promise<unknown>, then\?: \(\) => void, failed\?: \(\) => void\)/)
  const add = app.indexOf("addInput.addEventListener('keydown'")
  assert.match(app.slice(add, add + 900), /if \(!addInput\.value\) addInput\.value = text/)
  const sub = app.indexOf('function addSubIssue(')
  assert.match(app.slice(sub, sub + 800), /field\.isConnected && !field\.value\) field\.value = text/)
})

test('app: Esc in the prefix, Default folder and Code folder fields puts the saved value back before anything can save it', async () => {
  const app = await readUiApp()
  const keys = app.indexOf("detailsView.addEventListener('keydown'")
  const part = app.slice(keys, keys + 3200)
  // The saved value goes back first: a blur or a redraw then has nothing typed to save.
  assert.match(part, /const saved = projSettings\.cancelPrefix\(name\)\s+if \(name\) field\.value = saved\s+field\.blur\(\)\s+render\(\)/, 'prefix')
  assert.match(app, /cancelPrefix:[\s\S]*?refState\.prefixes\[name\.toLowerCase\(\)\] \?\? ''/, 'cancelPrefix restores saved prefix')
  assert.match(part, /field\.value = projSettings\.getDefaultFolder\(\) \?\? ''\s+field\.blur\(\)/, 'default folder')
  assert.match(part, /classList\.contains\('proj-path'\)[^]*?field\.value = getProjects\(\)\.find[^]*?field\.blur\(\)/, 'code folder')
})

test('app: a refused colour change reloads the colours', async () => {
  const app = await readUiApp()
  const c = app.indexOf("case 'tag-color'")
  assert.match(app.slice(c, c + 600), /void loadColors\(\)/)
})

test('app: a refused project rename puts the focus back on the old name, if the focus is still on the new one', async () => {
  const app = await readUiApp()
  const r = app.indexOf('function changeProject(')
  assert.match(app.slice(r, r + 1400), /getUi\(\)\.scope === `project:\$\{patch\.rename\}`\) saveUi\(\{ scope: `project:\$\{p\.name\}` \}\)/)
})

test('app: the arrow keys walk each toolbar menu’s own items', async () => {
  const app = await readUiApp()
  const of = app.slice(app.indexOf('function menuOf('), app.indexOf('// Project suggestions, narrowed by what is typed.'))
  for (const [name, items] of [['priority', 'priorityItems'], ['due-filter', 'dueItems'], ['sort', 'sortItems']]) assert.ok(of.includes(`name === '${name}') return { items: ${items}(`), name)
})

test('app: the tabs, the list and its counts leave out agents whose terminal is gone', async () => {
  const app = await readUiApp()
  assert.match(app, /tabsHtml\(inScope, ui\.filter, stale\(\)\)/)
  assert.match(app, /const inTab = [^\n]*listFilter\(\) === 'needs' \? withoutStale\(list, stale\(\)\) : list/)
  assert.match(app, /memo\.visible\(inTab\(inScope\), filter, query, narrow\(\)\)/)
  assert.match(app, /listGroups\(inTab\(all\), listFilter\(\)/)
  assert.match(app, /visibleTodos\(inTab\(\), 'needs', getQuery\(\), narrow\(\)\)/)
})

test('notes: the Edit button of an open note is not skipped as just another button', async () => {
  const notes = await readFile('src/ui/notes.ts', 'utf8')
  assert.match(notes, /const button = target\.closest\('button\[data-note-action="edit"\]'\)\s+if \(!note \|\| \(!button &&/)
})
