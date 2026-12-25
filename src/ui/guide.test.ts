import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { AUTO_REVIEW_MAX } from '../auto-review'
import { handoffText,parseQuickAdd, STATUSES, type Todo } from '../model'
import { isListFile, parseList } from '../listfile'
import { QUEUE_STARTS_MAX } from '../queue-state'
import { isSkippedFile, parseTodoFile, serializeTodo } from '../todofile'
import { esc, unesc } from './html'
import { agentBrief, AGENT_BRIEF, GUIDE_SECTIONS, guideHtml, guideJump, LIST_EXAMPLE, QUICK_ADD_EXAMPLES, shortcutsDialogHtml } from './guide'

test('a topic list at the top names every section, and each section leads back to it', () => {
  const html = guideHtml('', null)
  const toc = /<nav class="guide-toc" aria-label="Guide topics">([^]*?)<\/nav>/.exec(html)?.[1] ?? ''
  assert.deepEqual([...toc.matchAll(/data-action="guide-jump" data-value="([\w-]+)"/g)].map((m) => m[1]), GUIDE_SECTIONS.map((s) => s.id))
  assert.equal([...html.matchAll(/data-action="guide-jump" data-value="topics" aria-label="Back to topics"/g)].length, GUIDE_SECTIONS.length)
  assert.match(html, /class="guide-up"[^>]*>Topics <svg[^>]*viewBox="0 0 16 16" aria-hidden="true">/)
  assert.ok(!html.includes('Topics ↑'), 'arrowUp SVG replaces unicode glyph')
  assert.ok(html.indexOf('guide-toc') < html.indexOf('id="g-basics"'))
})

test('the keys read Ctrl where there is no Cmd key, and ⌘ on a Mac', () => {
  const other = guideHtml('', null, null, false, false)
  assert.ok(!/[⌘⇧]/.test(other))
  for (const key of ['Ctrl+A', 'Ctrl+[', 'Ctrl+Shift+X', 'Ctrl+Shift+P']) assert.ok(other.includes(`<kbd>${key}</kbd>`), key)
  assert.ok(other.includes('Orca uses Ctrl+B for its left sidebar'))
  const mac = guideHtml('', null)
  assert.ok(mac.includes('<kbd>⌘⇧X</kbd>') && !mac.includes('Ctrl+Shift+X'))
})

test('Alt reads ⌥ on a Mac, and each platform sees only its own keys', () => {
  const other = guideHtml('', null, null, false, false)
  const mac = guideHtml('', null)
  assert.ok(!other.includes('⌥') && !/on a Mac|Cmd/.test(other))
  assert.ok(other.includes('<kbd>Alt+↑</kbd>') && other.includes('Ctrl+click'))
  assert.ok(mac.includes('<kbd>⌥↑</kbd>') && mac.includes('⌘click') && !mac.includes('Ctrl/Cmd'))
})

test('the Guide names what a to-do can do since 1.0', () => {
  const basics = GUIDE_SECTIONS.find((s) => s.id === 'basics')!.items.join(' ')
  for (const part of ['Right-click', 'Duplicate', 'Copy as Markdown', 'Needs you', '@codex', 'previous or next']) assert.ok(basics.includes(part) || GUIDE_SECTIONS.find((s) => s.id === 'quick-add')!.items.join(' ').includes(part), part)
  assert.ok(guideHtml('', null).includes('<kbd>Shift+F10</kbd>'))
  const agents = GUIDE_SECTIONS.find((s) => s.id === 'agents')!.items.join(' ')
  assert.match(agents, /newest report/i)
  assert.match(agents, /rename and tick to-dos and their checklist items/)
})

test('the header icons in the text are named for a screen reader', () => {
  const icons = [...guideHtml('', null).matchAll(/<span class="guide-icon"([^>]*)>/g)].map((m) => m[1])
  assert.ok(icons.length >= 2)
  for (const attrs of icons) assert.match(attrs, / role="img" aria-label="(Board view|Open large)"/)
})

test('a name and its text, and two keys, do not read as one word', () => {
  const html = guideHtml('', null)
  assert.ok(!/<\/strong><span>|<\/kbd><kbd>/.test(html))
  // A grid drops the space between its cells, so a screen reader needs a mark that stays.
  assert.ok(html.includes('<span class="sr-only">: </span>') && html.includes('</kbd><span class="sr-only">, </span>'))
  assert.ok(!/<\/(strong|kbd|span)> <span>/.test(html), 'no term or key is followed by its text with only a space')
})

test('copying the instructions is said aloud', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /case 'copy-brief':[\s\S]{0,260}announce\(/)
})

test('the agent instructions name every file name Dandori never reads as a to-do', () => {
  const names = /`README`[^.]*?files/.exec(AGENT_BRIEF)?.[0] ?? ''
  for (const name of ['README', 'INDEX', 'CHANGELOG', 'LICENSE', 'CONTRIBUTING', 'AGENTS', 'CLAUDE']) {
    assert.ok(names.includes(`\`${name}\``), name)
    assert.ok(isSkippedFile(`${name}.md`), name)
  }
})

test('the Guide names every pause of the queue: a usage limit, a failed start, its 8 starts and a restart', () => {
  const pauses = GUIDE_SECTIONS.find((s) => s.id === 'agents')!.items.find((i) => i.includes('Pauses')) ?? ''
  for (const why of ['usage limit', 'fails to start', `${QUEUE_STARTS_MAX} agents`, 'restart']) assert.ok(pauses.includes(why), why)
})

test('the Guide puts the folder offers where the list draws them: after the rows', async () => {
  const files = GUIDE_SECTIONS.find((s) => s.id === 'files')!.items.join(' ')
  assert.match(files, /offered for connecting at the bottom of the list/)
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /listHtml\([^\n]*\) \+ offersBarHtml\(/)
})

test('the instructions can be copied from the top of the page, before the first section', () => {
  const html = guideHtml('', null)
  assert.ok(html.indexOf('data-action="copy-brief"') < html.indexOf('id="g-basics"'))
})

test('a jump scrolls to the section and puts focus on its heading; to the topics, on the first one', () => {
  const log: string[] = []
  const find = (selector: string) => ({
    scrollIntoView: (o: { behavior?: string }) => log.push(`scroll ${selector} ${o.behavior}`),
    focus: () => log.push(`focus ${selector}`)
  })
  guideJump(find, 'keys', false)
  guideJump(find, 'topics', true)
  assert.deepEqual(log, ['scroll #g-keys smooth', 'focus #g-keys-h', 'scroll .guide-toc auto', 'focus .guide-toc button'])
  guideJump(() => null, 'gone', false)
})

test('a fold the user opened stays open through a redraw', async () => {
  const folds = [...guideHtml('', null).matchAll(/<details[^>]*>/g)].map((m) => m[0])
  assert.ok(folds.length > 5)
  for (const fold of folds) assert.ok(fold.includes('data-keep-open') && !fold.includes(' open'), fold)
  const paint = await readFile('src/ui/paint.ts', 'utf8')
  assert.match(paint, /name === 'open' && node\.hasAttribute\('data-keep-open'\)/)
})

const todo: Todo = {
  id: 'a1',
  ref: 'WEB-12',
  title: 'Fix login',
  status: 'ready',
  priority: 'high',
  tags: ['auth'],
  description: 'Done when Safari logs in.',
  notes: 'Asked Sam',
  links: ['https://github.com/acme/web/issues/7'],
  sessions: [],
  project: 'Web',
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  parentId: null
}

test('the Guide has its sections in order, with the back button and title', () => {
  const html = guideHtml('<div class="d-nav">nav</div>', null)
  assert.ok(html.startsWith('<div class="d-nav">nav</div>'))
  assert.match(html, /<h1 class="page-title" tabindex="-1">Guide<\/h1>/)
  const titles = [...html.matchAll(/<h2 class="guide-h"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1])
  assert.deepEqual(titles, ['Basics', 'Quick add', 'Keys and gestures', 'Working with agents', 'To-dos as files', 'List files', 'Good practice', 'For your agent'])
  assert.deepEqual(GUIDE_SECTIONS.map((s) => s.title), titles)
  assert.ok(GUIDE_SECTIONS.find((s) => s.id === 'practice')!.items.length <= 6, 'good practice stays short')
  assert.ok(!/\{\w+\}/.test(html), 'every icon placeholder is filled')
})

test('the files section explains front matter and .dandoriignore', () => {
  const ids = GUIDE_SECTIONS.map((s) => s.id)
  assert.equal(ids.indexOf('files'), ids.indexOf('agents') + 1)
  const html = guideHtml('', null)
  assert.match(html, /<section class="guide-sec" id="g-files"/)
  const files = GUIDE_SECTIONS.find((s) => s.id === 'files')!
  const text = [files.lead, ...files.items].join(' ')
  assert.ok(text.includes('front matter') && text.includes('`.dandoriignore`'))
  const parsed = parseTodoFile(files.code!.join('\n') + '\n')
  assert.ok(typeof parsed === 'object' && parsed.title === 'Fix login on Safari', 'the example is a to-do file')
})

test('the list files section shows a list file as Dandori reads it; the files section names repo-declared folders', () => {
  const ids = GUIDE_SECTIONS.map((s) => s.id)
  assert.equal(ids.indexOf('lists'), ids.indexOf('files') + 1)
  const lists = GUIDE_SECTIONS.find((s) => s.id === 'lists')!
  const text = [lists.lead, ...lists.items].join(' ')
  for (const part of ['`dandori: list`', '`## Backlog`', '`## Done`', '`[x]`', 'sub-issue', '`!high`', '`#label`', '`key:value`', '**Move to its own file**', 'separate files'])
    assert.ok(text.includes(part), part)
  for (const part of ['A `Notes:` line', '`done:2026-12-06`', '`created:`', 'within a few seconds', 'a bar at the top of the list', '`- [] `', '`!urgent`', '`@done`', 'renumbering addresses', 'deleting a finished line'])
    assert.ok(text.includes(part), part)
  assert.ok(guideHtml('', null).includes('<summary>Common mistakes</summary>'))
  const files = GUIDE_SECTIONS.find((s) => s.id === 'files')!.items.join(' ')
  for (const part of ['`.dandori/config.json`', '**Default folder**', '**Use as list**', '`prefix`', '`project`', 'existing ones keep their addresses']) {
    assert.ok(files.includes(part), part)
  }
  const example = LIST_EXAMPLE.join('\n') + '\n'
  assert.ok(isListFile(example))
  const { items, errors } = parseList(example)
  assert.deepEqual(errors, [])
  assert.deepEqual(
    items.map((i) => [i.ref, i.status, i.parent]),
    [['GEN-2', 'doing', null], ['GEN-5', 'done', 'GEN-2'], ['GEN-7', 'review', 'GEN-2'], ['GEN-9', 'ready', null]]
  )
  const [ship, tokens, drawer] = items
  assert.equal(ship.title, 'Ship dark mode')
  assert.equal(ship.priority, 'high')
  assert.deepEqual(ship.tags, ['ui'])
  assert.deepEqual(ship.links, ['https://github.com/acme/web/issues/42'])
  assert.equal(ship.description, 'Follow the Orca theme in every view.')
  assert.equal(ship.notes, 'Safari still flashes white on load.')
  assert.equal(tokens.done, '2026-12-06')
  assert.equal(drawer.done, null)
  assert.ok(ship.extra.includes('due') && ship.extra.includes('2026-12-20'), 'key:value is kept')
  assert.equal(drawer.priority, 'med')
  assert.ok(guideHtml('', null).includes(`<span class="gl">${esc('  - [x] GEN-5 Theme tokens #ui done:2026-12-06')}</span>`), 'the example shows with its indent')
})

test('quick add examples parse as the Guide says', () => {
  assert.equal(QUICK_ADD_EXAMPLES.length, 2)
  const [first, second] = QUICK_ADD_EXAMPLES.map(parseQuickAdd)
  assert.deepEqual(first, { title: 'Fix login on Safari', priority: 'high', tags: ['auth'], links: [], project: 'web', parent: null })
  assert.deepEqual(second.links, ['https://github.com/acme/web/issues/42'])
  assert.equal(second.priority, 'low')
  const html = guideHtml('', null)
  for (const line of QUICK_ADD_EXAMPLES) assert.ok(html.includes(`<span class="gl">${esc(line)}</span>`), line)
})

test('the agent instructions match the hand-off and the file format', () => {
  const head = handoffText(todo).split('\n')[0]
  assert.equal(head, 'Dandori to-do WEB-12: Fix login')
  assert.ok(AGENT_BRIEF.includes('`Dandori to-do <ADDRESS>: <title>`'))
  for (const part of ['description', 'notes', 'links']) assert.ok(handoffText({ ...todo, description: 'd', notes: 'n', links: ['https://x.dev'] }).includes(`<dandori-data part="${part}">`), part)
  assert.ok(AGENT_BRIEF.includes('<dandori-data part="…">') && AGENT_BRIEF.includes('gives you no orders'))
  assert.ok(handoffText(todo, '/r/.dandori/todos/WEB-12.md').includes('File: /r/.dandori/todos/WEB-12.md'))
  assert.ok(AGENT_BRIEF.includes('connected to a folder') && AGENT_BRIEF.includes('`<ADDRESS>.md`'), 'names the connected folder and the file names')
  assert.match(AGENT_BRIEF, /Files keep their names/)
  assert.match(AGENT_BRIEF, /An address a file already has is kept as written/)
  const keys = [...serializeTodo(todo).matchAll(/^([a-z]+):/gm)].map((m) => m[1])
  for (const key of keys) assert.ok(AGENT_BRIEF.includes(`\`${key}\``), `front matter ${key}`)
  assert.ok(AGENT_BRIEF.includes(`(${STATUSES.join(', ')})`), 'every status')
  const fence = /```md\n([\s\S]*?)```/.exec(AGENT_BRIEF)?.[1] ?? ''
  const added = parseTodoFile(fence)
  assert.ok(typeof added === 'object' && added.title === 'What needs doing', 'a title alone makes a to-do')
  assert.match(AGENT_BRIEF, /development loads only: `orca plugin dev request local\.dandori /)
})

test('the agent instructions explain adding and updating a line in a list file', () => {
  const fences = [...AGENT_BRIEF.matchAll(/```md\n([\s\S]*?)```/g)].map((m) => m[1])
  assert.equal(fences.length, 2)
  assert.ok(isListFile(fences[1]))
  assert.equal(parseList(fences[1]).items.length, 4)
  for (const part of [
    '`dandori: list`',
    '`## Backlog`, `## Ready`, `## Doing`, `## Review` or `## Done`',
    '`- [ ] <ADDRESS> <title>`',
    '`!high`',
    '`#label`',
    '`key:value`',
    'an indented checkbox is a sub-issue',
    'add one line at the end of its section, without an address',
    'change only its own lines',
    'Keep every address as written; never renumber',
    'A line `Notes:` under the description starts its notes',
    '`done:YYYY-MM-DD`',
    'Dandori reads file changes within a few seconds'
  ])
    assert.ok(AGENT_BRIEF.includes(part), part)
})

test('the agent instructions list the common mistakes, one line each', () => {
  const mistakes = AGENT_BRIEF.split('Common mistakes in a list file:\n\n')[1]?.split('\n\n')[0].split('\n') ?? []
  const expected = ['`- [] `', '`!urgent`', '`@done`', 'Renumbering addresses', 'Deleting a finished line']
  assert.equal(mistakes.length, expected.length)
  expected.forEach((part, i) => assert.ok(mistakes[i].startsWith('- ') && mistakes[i].includes(part), part))
})

test('the instructions copy as written and show as monospace with a Copy button', () => {
  const html = guideHtml('', null)
  assert.match(html, /<button class="text-btn guide-copy copy-btn" type="button" data-action="copy-brief"/)
  const shown = [...html.matchAll(/<span class="gl(?: is-item)?">([^<]*)<\/span>/g)].map((m) => m[1])
  assert.ok(shown.map(unesc).join('\n').includes(AGENT_BRIEF.trimEnd().replace(/^$/gm, ' ')), 'every line shows')
  assert.match(guideHtml('', 'ok'), /guide-copy copy-btn is-copied/)
  assert.match(guideHtml('', 'failed'), /Copy failed/)
})

test('with Agent CLI on, the instructions give its command; without it they do not', () => {
  const command = 'node "/p/bin/dandori.mjs"'
  assert.ok(agentBrief(command).includes(`\`${command} list\``))
  assert.ok(!AGENT_BRIEF.includes('dandori.mjs'))
  assert.ok(guideHtml('', null, command).includes('/p/bin/dandori.mjs'))
  assert.ok(!guideHtml('', null).includes('dandori.mjs'))
})

test('docs/guide.md names palette commands by their titles', async () => {
  const manifest = JSON.parse(await readFile('orca-plugin.json', 'utf8')) as { contributes: { commands: { title: string }[] } }
  const titles = manifest.contributes.commands.map((c) => c.title)
  const named = [...(await readFile('docs/guide.md', 'utf8')).matchAll(/\*\*(Dandori: [^*]+)\*\*/g)].map((m) => m[1])
  assert.ok(named.length > 0)
  assert.deepEqual(named.filter((n) => !titles.includes(n)), [])
})

test('docs/guide.md lists rename and the checklist tick among the CLI requests', async () => {
  const line = (await readFile('docs/guide.md', 'utf8')).split('\n').find((l) => l.includes('Only the requests the CLI makes are taken')) ?? ''
  assert.match(line, /update \(title, status,/)
  assert.match(line, /tick a checklist item/)
})

test('README says which finished to-dos another agent reviews', async () => {
  assert.equal(AUTO_REVIEW_MAX, 2)
  const line = (await readFile('README.md', 'utf8')).split('\n').find((l) => l.startsWith('- **Review by another agent**')) ?? ''
  assert.match(line, /`done` report/)
  assert.match(line, /at most two in ten minutes/)
})

test('SECURITY.md names the long note file and every way a report reaches the queue', async () => {
  const doc = await readFile('SECURITY.md', 'utf8')
  assert.match(doc, /`~\/\.dandori\/<id>\/note-<note id>\.md`[^\n]*deleting the note leaves it/)
  assert.match(doc, /no CLI command can add to it or start it, except [^.]*\*\*Start when … is done\*\*[^.]*\*\*Resume after a usage limit\*\*/)
})

test('no long unbroken words: nothing pushes the narrow panel sideways', () => {
  const words = [AGENT_BRIEF, ...QUICK_ADD_EXAMPLES, ...GUIDE_SECTIONS.flatMap((s) => [s.lead ?? '', s.after ?? '', ...s.items])].join(' ').split(/\s+/)
  const long = words.filter((w) => w.length > 30)
  assert.deepEqual(long, [])
})

test('polish pass 5: Guide and Shortcuts dialog use Scratchpad pane naming, Markdown casing, and consistent headings/CTA copy (VIEWS-02, VIEWS-04)', () => {
  const guide = guideHtml('', null)
  assert.ok(guide.includes('copies it as Markdown.'))
  assert.ok(!guide.includes('copies it as markdown.'))
  assert.ok(guide.includes('Search the to-dos, or the scratchpad while you are in it.'))
  assert.ok(guide.includes('in the pane under the pointer: to-dos or Scratchpad.'))
  assert.ok(guide.includes('Scratchpad with agent'))
  assert.ok(!guide.includes('Notes with agent'))
  assert.ok(guide.includes('Scratchpad for quick notes, to-dos for work.'))
  assert.ok(!guide.includes('Notes for scratch, to-dos for work.'))

  const dialog = shortcutsDialogHtml(true)
  assert.ok(dialog.includes('<h2 class="keys-group">Find and add</h2>'))
  assert.ok(!dialog.includes('Find &amp; add'))
  assert.ok(dialog.includes('Search to-dos (or scratchpad when focused)'))
  assert.ok(!dialog.includes('or notes when focused'))
  assert.ok(dialog.includes('>Open full guide</button>'))
  assert.ok(!dialog.includes('>Open full Guide</button>'))
})
