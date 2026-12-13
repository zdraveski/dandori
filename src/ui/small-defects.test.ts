// Small defects found by driving the panel: what each one needs of the styles, the markup and the controller.
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { setPrefix, type RefState } from '../refs'
import { projectRowsHtml, type ProjectsView } from './view'

const rule = (css: string, selector: string): string => css.match(new RegExp(`\\n${selector.replaceAll('.', '\\.')} \\{([^}]*)\\}`))?.[1] ?? ''
const css = (): Promise<string> => readFile('src/ui/app.css', 'utf8')
const app = (): Promise<string> => readFile('src/ui/app.ts', 'utf8')
/** The click's own branch, to the next one. */
const branch = (source: string, name: string): string => {
  const from = source.indexOf(`case '${name}':`)
  return source.slice(from, source.indexOf('break', from))
}

test('a refused prefix and the problems bar show their whole text, on as many lines as it takes', async () => {
  const sheet = await css()
  for (const selector of ['.proj-prefix-error', '.problems-text', '.problem-msg']) {
    const body = sheet.match(new RegExp(`\\n${selector.replaceAll('.', '\\.')} \\{[^}]*white-space: normal;[^}]*\\}`))
    assert.ok(body, selector)
    assert.ok(!rule(sheet, selector).includes('ellipsis'), selector)
  }
})

test('the prefix editor holds what was typed, not the stored prefix, over a redraw', () => {
  const view = {
    projects: [{ name: 'Web', color: 'blue', repo: null, folder: null, createdAt: 1 }],
    todos: [],
    menu: null,
    renaming: null,
    prefixing: 'web',
    palette: null,
    confirming: null,
    prefixes: { web: { prefix: 'WEB', next: 3 } }
  } as unknown as ProjectsView
  assert.match(projectRowsHtml({ ...view, prefixDraft: '1X' }), /class="proj-prefix-input" value="1X"/)
  assert.match(projectRowsHtml({ ...view, prefixDraft: '' }), /class="proj-prefix-input" value=""/)
  assert.match(projectRowsHtml(view), /class="proj-prefix-input" value="WEB"/)
})

test('app: a prefix refused on Enter gets the field’s focus back', async () => {
  const source = await app()
  const save = source.slice(source.indexOf('function savePrefix('), source.indexOf('async function readSettings('))
  assert.equal(save.match(/refusePrefix\(/g)?.length, 3, 'empty and refused both go through it')
  assert.match(save, /prefixDraft = typed/)
  assert.match(save, /\.proj-prefix-input'\)\?\.focus\(\)/)
})

test('a prefix taken by another project names it as it is written', () => {
  const state: RefState = { prefixes: { api: 'API' }, next: {} }
  const used = setPrefix(state, 'Web', 'API', ['Web', 'Api'])
  assert.equal('error' in used && used.error, 'prefix API is used by Api')
})

test('app: a failed Open says what failed, and its message goes away on opening a to-do', async () => {
  const source = await app()
  for (const name of ['problem-open', 'file-open']) assert.match(branch(source, name), /openIt\(/, name)
  assert.match(source, /Could not open \$\{what\}\./)
  const show = source.slice(source.indexOf('function showNext('), source.indexOf('function showNext(') + 1600)
  assert.match(show, /if \(openFailed\) showError\(null\)/)
})

test('app: Delete all is held with Undo like the other deletes, and Esc closes its question', async () => {
  const source = await app()
  assert.ok(!source.includes('todos.removeAll'), 'nothing deletes without saying what it saw')
  assert.match(branch(source, 'delete-none-confirm'), /holdMany\(ids, \{ delete: true \}, event\.detail === 0\)/)
  assert.match(source, /else if \(confirmingDeleteAll\) \{\s+confirmingDeleteAll = false\s+render\(\)/)
})

test('app: focus is put somewhere after a conflict is settled and after the offers are dismissed', async () => {
  const source = await app()
  const settled = source.slice(source.indexOf("case 'conflict-file':"), source.indexOf("case 'file-move':"))
  assert.match(settled, /detailsView\.focus\(\)/)
  assert.match(source.slice(source.indexOf('function dismissOffers('), source.indexOf('async function loadDefaultFolder(')), /addInput\.focus\(\)/)
})
