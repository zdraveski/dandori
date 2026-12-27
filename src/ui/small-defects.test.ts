// Small defects found by driving the panel: what each one needs of the styles, the markup and the controller.
import { readUiApp, readUiCss, readUiView } from './test-css'
import { assert, test } from 'orca/testing'
import { setPrefix, type RefState } from '../refs'
import { projectRowsHtml, type ProjectsView } from './view'

const rule = (css: string, selector: string): string => css.match(new RegExp(`\\n${selector.replaceAll('.', '\\.')} \\{([^}]*)\\}`))?.[1] ?? ''
const css = (): Promise<string> => readUiCss()
const app = (): Promise<string> => readUiApp()
/** The click's own branch, to the next one. */
const branch = (source: string, name: string): string => {
  const from = source.indexOf(`case '${name}':`)
  return source.slice(from, source.indexOf('break', from))
}
/** `app.ts` from `from` to the next `to`. */
const between = (source: string, from: string, to: string): string => {
  const start = source.indexOf(from)
  assert.ok(start >= 0, `missing start marker: ${from}`)
  const end = source.indexOf(to, start + from.length)
  assert.ok(end > start, `missing end marker: ${to}`)
  return source.slice(start, end)
}

test('app: a right-click menu goes to the drawn copy of its row, and focus to a shown trigger', async () => {
  const source = await app()
  assert.match(between(source, 'function placeMenu(', 'function revealMenu('), /querySelectorAll<HTMLElement>\(`\.row-actions[\s\S]*?\.find\(\(h\) => h\.querySelector\(':scope > \.menu-list:not\(\.is-closing\)'\)\)/)
  assert.match(between(source, 'function focusTrigger(', 'function toggleMenu('), /shownAll\(`\.menu\[data-menu=/)
})

test('app: Space picks the highlighted option as Enter does, except in a text field', async () => {
  assert.match(between(await app(), 'function menuKey(', "// Pressing an item must not"), /\(event\.key === 'Enter' \|\| \(event\.key === ' ' && !inField\)\) && items\[active\]/)
})

test('app: closing an editor by keyboard, Enter in the title and a project picked by keyboard keep focus in place', async () => {
  const source = await app()
  assert.match(between(source, 'function closeEditorByKey(', 'function saveTitle('), /closeEditor\(\)\s+(\/\/[^\n]*\s+)?detailsView\.querySelector<HTMLElement>\(`#d-\$\{field\} \.md-edit, #d-\$\{field\} \.md-empty`\)\?\.focus\(\)/)
  assert.equal(between(source, "detailsView.addEventListener('keydown'", "detailsView.addEventListener('paste'").match(/closeEditorByKey\(\)/g)?.length, 2)
  assert.match(between(source, "field.id === 'd-title') {\n      if (event.key === 'Enter'", "event.key === 'Escape'"), /field\.blur\(\)\s+field\.focus\(\)/)
  assert.match(between(source, "if (name === 'project') {\n      const field = projectInput()", "} else if (name === 'scope'"), /if \(!byKey\) field\.blur\(\)/)
})

test('app: Escape in the label palette closes the palette alone, back to its label', async () => {
  const source = await app()
  assert.match(between(source, 'function closePalette(', '\n  }'), /data-action="tag-palette"\]\[data-tag=[\s\S]*?\.focus\(\)/)
  const chain = between(source, "if (event.key === 'Escape' && !typing", '// Alt+Up and Alt+Down on an open to-do:')
  assert.ok(chain.indexOf('closePalette()') > 0 && chain.indexOf('closePalette()') < chain.indexOf('leaveDetails()'))
})

test('app: the Clear done question takes focus, and Esc and Cancel give it back to Clear done', async () => {
  const source = await app()
  assert.match(between(source, "case 'clear':", "case 'clear-cancel':"), /shownAll\('\[data-action="clear-cancel"\]'\)\[0\]\?\.focus\(\)/)
  assert.match(between(source, "case 'clear-cancel':", "case 'clear-confirm':"), /cancelClear\(\)/)
  assert.match(between(source, 'function cancelClear(', '\n  }'), /confirmingClear = false\s+render\(\)\s+shownAll\('\[data-action="clear"\]'\)\[0\]\?\.focus\(\)/)
  assert.match(source, /else if \(isConfirmingClear\(\)\) cancelClear\(\)/)
})

test('app: Esc in a to-do’s Code folder puts the saved folder back before leaving it', async () => {
  assert.match(between(await app(), "detailsView.addEventListener('keydown'", "detailsView.addEventListener('paste'"), /field\.id === 'd-code-folder'\) \{\s+if \(event\.key === 'Escape'\) \{\s+projSettings\.deleteBadFolder\(`todo:\$\{todo\.id\}`\)\s+field\.value = todo\.codeFolder \?\? ''\s+field\.blur\(\)/)
})

test('app: nothing starts in the focused workspace while the to-do’s folder is still being looked up', async () => {
  const source = await app()
  assert.match(between(source, 'function startWorkspace(', 'const folderStamp'), /if \(!workspaceList \|\| folderPending\(\)\) return null/)
  assert.match(between(source, 'function agentPanelOf(', 'agent: ui.agent,'), /workspaces: folderPending\(\) \? null : /)
  assert.equal(between(source, 'function loadFolder(', 'function loadWorkspaces(').match(/folderAnswered = stamp/g)?.length, 2, 'found or failed, Start comes back')
  assert.match(between(source, 'function loadRecent(', 'parseRecent(result)'), /workspaceId !== null && workspaceId !== startWorkspace\(\)/, 'past sessions asked meanwhile still arrive')
})

test('app: a start still pending does not hold back another to-do’s Start', async () => {
  const source = await app()
  assert.ok(!source.includes('startingId '))
  assert.match(between(source, "case 'session-start':", "case 'session-split':"), /startingIds\.has\(todo\.id\)/)
})

test('app: copying the address, the brief for an agent and the conversion brief is announced, failures too', async () => {
  const source = await app()
  assert.match(between(source, "case 'copy-ref':", "case 'copy-brief':"), /announce\(ok \? 'Address copied\.' : 'Could not copy the address\.'\)/)
  assert.match(between(source, "case 'copy-handoff':", '\n  })'), /announce\(ok \? 'Copied for agent\.' : 'Could not copy for the agent\.'\)/)
  assert.match(between(source, 'function copyConvert(', 'function loadRepos('), /announce\(ok \? 'Brief copied\.' : 'Could not copy the brief\.'\)/)
})

test('app: a Default folder changed by Restore or the other view is read again', async () => {
  assert.match(await app(), /if \(key === DEFAULT_FOLDER_KEY\) void loadDefaultFolder\(\)/)
})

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
  assert.match(source, /else if \(isConfirmingDeleteAll\(\)\) \{\s+clearDeleteAll\(\)\s+render\(\)/)
})

test('app: focus is put somewhere after a conflict is settled and after the offers are dismissed', async () => {
  const source = await app()
  const settled = source.slice(source.indexOf("case 'conflict-file':"), source.indexOf("case 'file-move':"))
  assert.match(settled, /detailsView\.focus\(\)/)
  assert.match(source.slice(source.indexOf('function dismissOffers('), source.indexOf('async function loadDefaultFolder(')), /addInput\.focus\(\)/)
})

// What these do is tested in connect-folder.test.ts and announcer.test.ts; this only checks app.ts and view.ts use them.
test('app: the Connect folder field and the status region go through their modules', async () => {
  const source = await app()
  for (const call of ['openFolderField(', 'typeFolder(', 'escapeField(', 'commitFolder(', 'folderToConnect(', 'createAnnouncer(', "announcer.unsay('Undo is available.')"]) assert.ok(source.includes(call), call)
  for (const name of ['function connectGo(', 'function setup(']) assert.match(source.slice(source.indexOf(name), source.indexOf(name) + 700), /typedFolder\(/, name)
  assert.match(await readUiView(), /connectReady\(/)
})

test('the CLI command keeps its double spaces when selected and copied', async () => {
  assert.match(rule(await css(), '.setting-command'), /white-space: pre-wrap;/)
})

test('forced colors: each progress status has a pattern of its own, in the bar and the legend', async () => {
  const sheet = await css()
  const forced = sheet.slice(sheet.lastIndexOf('@media (forced-colors: active)'))
  const patterns = ['done', 'review', 'doing', 'ready', 'backlog'].map((s) => {
    const body = forced.match(new RegExp(`\\.seg\\[data-status='${s}'\\],\\s*\\.legend-item\\[data-status='${s}'\\] \\.legend-dot \\{([^}]*)\\}`))?.[1]
    assert.ok(body, s)
    return body.replace(/\s+/g, ' ').trim()
  })
  assert.equal(new Set(patterns).size, 5)
})
