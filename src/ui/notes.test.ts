// Unit and controller-wiring tests for src/ui/notes.ts hardening fixes.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'

const notesSource = (): Promise<string> => readFile(fileURLToPath(new URL('./notes.ts', import.meta.url)), 'utf8')

const between = (source: string, from: string, to: string): string => {
  const start = source.indexOf(from)
  assert.ok(start >= 0, `missing start marker: ${from}`)
  const end = source.indexOf(to, start + from.length)
  assert.ok(end >= 0, `missing end marker: ${to}`)
  return source.slice(start, end)
}

test('CTRL-02: startLoad catches NOTES_UI_KEY separately, reveals #notes with persistent reload Retry, passes loaded to notesListHtml, and catches background reloads', async () => {
  const src = await notesSource()
  const startLoad = between(src, 'function startLoad(): Promise<void> {', 'return {')
  assert.match(startLoad, /if \(startingLoad\) return startingLoad/, 'startLoad is idempotent')
  assert.match(startLoad, /NOTES_UI_KEY[\s\S]*?\} catch \{\s*ui = parseNotesUi\(null\)\s*\}/, 'NOTES_UI_KEY failure falls back to default NotesUi')
  assert.match(startLoad, /await readSetting\(\)/, 'setting is read even when NOTES_UI_KEY fails')
  assert.match(startLoad, /await load\(\)[\s\S]*?catch \(error: unknown\) \{\s*loadError = failText\(error, 'Could not load the scratchpad\.'\)\s*render\(\)/, 'readNotes failure sets persistent loadError and renders')
  assert.ok(!startLoad.includes('Could not load the scratchpad.</span>') && !startLoad.includes('Could not load the notes.'), 'startup failure uses scratchpad copy and no longer uses transient 6s toast')

  const showAlert = between(src, 'function showAlert(): void {', 'function keepDraft(')
  assert.match(showAlert, /!banner && loadError[\s\S]*?data-note-action="reload">Retry<\/button>/, 'persistent load-error banner renders reload Retry button')

  const render = between(src, 'function render(leavingPage = false): void {', 'function navigate(')
  assert.match(render, /else if \(!loaded && loadError\)/, 'failed startup does not show empty prompt or Loading…')
  assert.match(render, /notesListHtml\(list, last, Date\.now\(\), query, loaded\)/, 'passes loaded state to notesListHtml')

  assert.match(src, /case 'reload':\s*void startLoad\(\)\s*break/, 'reload action retries startLoad')

  const runFn = between(src, 'const run = <T>(', 'function paintHead(')
  assert.match(runFn, /reloadNotes\(\)/, 'run() routes reload through reloadNotes')
  const keepDraft = between(src, 'function keepDraft(', 'async function retry(')
  assert.match(keepDraft, /reloadNotes\(\)/)
  assert.ok(!keepDraft.includes('void load()'))
  const discard = between(src, 'function discard(', 'function openEditor(')
  assert.match(discard, /reloadNotes\(\)/)
  assert.ok(!discard.includes('void load()'))
  const undo = between(src, 'function undo(', 'function readFiles(')
  assert.match(undo, /reloadNotes\(\)/)
  assert.ok(!undo.includes('void load()'))
  const pin = between(src, 'async function pin(', '/** Puts the note back')
  assert.match(pin, /void load\(\)\.catch\(\(\) => undefined\)/, 'pin reload catches rejection')
})

test('CTRL-08: Retry/Discard busy state, Retrying…/Saving… copy, run() action fallbacks, and agents.running error + send-retry', async () => {
  const src = await notesSource()
  const showAlert = between(src, 'function showAlert(): void {', 'function keepDraft(')
  assert.match(showAlert, /\[data-note-action="discard"\]/)
  assert.match(showAlert, /button\.textContent = busy \? \(asNew \? 'Saving…' : 'Retrying…'\) : asNew \? 'Save as new note' : 'Retry'/)
  assert.match(showAlert, /discardBtn\?\.setAttribute\('aria-disabled', String\(busy\)\)/)

  const discardCase = between(src, "case 'discard':", "case 'edit':")
  assert.match(discardCase, /if \(banner && !drafts\.busy\(banner\.draft\.id\)\) discard\(banner\.draft\.id\)/)

  assert.match(src, /const run = <T>\(call: Promise<T>, fallback = 'The note could not be saved\.'\)/)
  assert.match(src, /'Could not start the agent on this note\.'/)
  assert.match(src, /`Could not send the note to \$\{to\}\.`/)
  assert.match(src, /'Could not dismiss the suggestion\.'/)
  assert.match(src, /'Could not add the to-do\.'/)
  assert.match(src, /'Could not delete the note\.'/)

  const loadSend = between(src, 'function loadSendRunning(', 'const flashCopied =')
  assert.match(loadSend, /running = null\s*runningError = null/)
  assert.match(loadSend, /running = null\s*runningError = failText\(error, 'Could not list the running agents\.'\)/)
  assert.match(src, /case 'send-retry':\s*\{\s*if \(!note \|\| sendOpen !== note\.id\) break\s*loadSendRunning\(note\.id\)\s*break\s*\}/)
  assert.match(src, /running, runningError, agents: context\.agents/)
})

test('CTRL-09: clear-search clears query, repaints, announces, and refocuses searchBox', async () => {
  const src = await notesSource()
  const clearCase = between(src, "case 'clear-search':", "case 'reload':")
  assert.match(clearCase, /clearSearch\(\)/)
  assert.match(clearCase, /render\(\)/)
  assert.match(clearCase, /announceFound\(\)/)
  assert.match(clearCase, /if \(!searchRow\.hidden\) searchBox\.focus\(\{ preventScroll: true \}\)/)
})

test('CTRL-11: sendingIds Set tracks per-note sends and guards send-running/send-new/sendNote', async () => {
  const src = await notesSource()
  assert.match(src, /const sendingIds = new Set<string>\(\)/)
  assert.ok(!src.includes('let sending: string | null'))

  const render = between(src, 'function render(leavingPage = false): void {', 'function navigate(')
  assert.match(render, /busy: sendingIds\.has\(note\.id\)/)

  const sendNote = between(src, 'function sendNote(', 'function save(')
  assert.match(sendNote, /if \(sendingIds\.has\(id\)\) return/)
  assert.match(sendNote, /sendingIds\.add\(id\)/)
  assert.match(sendNote, /sendingIds\.delete\(id\)/)
  assert.ok(sendNote.indexOf('sendingIds.add(id)') < sendNote.indexOf('start()'), 'marks busy before starting handOver/request')

  const sendCases = between(src, "case 'send-running':", "case 'idea-add':")
  assert.match(sendCases, /case 'send-running':[\s\S]*?sendingIds\.has\(note\.id\)/)
  assert.match(sendCases, /case 'send-new':[\s\S]*?sendingIds\.has\(note\.id\)/)
})

test('CTRL-12: creatingNew guards double-create on New note and add() checks history/collapsed snapshots before opening', async () => {
  const src = await notesSource()
  const newCase = between(src, "case 'new':", "case 'clear-search':")
  assert.match(newCase, /if \(creatingNew\) break/)
  assert.match(newCase, /creatingNew = true\s*paintHead\(\)/)
  assert.match(newCase, /\.finally\(\(\) => \{\s*creatingNew = false\s*paintHead\(\)\s*\}\)/)

  const paintHead = between(src, 'function paintHead(): void {', 'function showFold(')
  assert.match(paintHead, /\[data-note-action="new"\]/)
  assert.match(paintHead, /if \(creatingNew\) addBtn\.setAttribute\('aria-disabled', 'true'\)/)

  const addFn = between(src, 'async function add(', 'function takeNewNote(')
  assert.match(addFn, /const historyBefore = history\s*const collapsedBefore = ui\.collapsed/)
  assert.match(addFn, /if \(history === historyBefore && ui\.collapsed === collapsedBefore\) \{[\s\S]*?if \(ui\.collapsed\) fold\(false\)\s*openNote\(note\.id\)\s*if \(edit\) openEditor\(note, null, focus\)\s*\} else \{\s*render\(\)\s*\}/)
})

test('CTRL-19: .is-drop clears on dragend, blur, visibilitychange, and Escape', async () => {
  const src = await notesSource()
  const dropBlock = between(src, 'const clearDrop = (): void =>', '// A file dropped elsewhere')
  assert.match(dropBlock, /pane\.classList\.remove\('is-drop'\)/)
  assert.match(dropBlock, /document\.addEventListener\('dragend', clearDrop\)/)
  assert.match(dropBlock, /window\.addEventListener\('blur', clearDrop\)/)
  assert.match(dropBlock, /document\.addEventListener\('visibilitychange', \(\) => \{\s*if \(document\.visibilityState === 'hidden'\) clearDrop\(\)\s*\}\)/)
  assert.match(dropBlock, /window\.addEventListener\('keydown', \(e\) => \{\s*if \(e\.key === 'Escape'\) clearDrop\(\)\s*\}\)/)
})

test('CTRL-20: pin() tracks per-note pinSeq so superseded rapid toggles suppress stale announcements and toasts', async () => {
  const src = await notesSource()
  assert.match(src, /const pinSeq = new Map<string, number>\(\)/)
  const pin = between(src, 'async function pin(', '/** Puts the note back')
  assert.match(pin, /const seq = \(pinSeq\.get\(id\) \?\? 0\) \+ 1\s*pinSeq\.set\(id, seq\)/)
  const seqGuard = pin.indexOf('if (pinSeq.get(id) !== seq) return')
  const announceIdx = pin.indexOf('announcer.say(pinStatus')
  assert.ok(seqGuard > 0 && seqGuard < announceIdx, 'pinSeq guard runs before announcer.say and toast')
})

test('polish pass 5 (CTRL-03): Scratchpad copy and copy-code actions announce success and failure to screen readers', async () => {
  const src = await notesSource()
  const copyCase = between(src, "case 'copy':", "case 'copy-code':")
  assert.match(copyCase, /flashCopied\(action, ok\)/)
  assert.match(copyCase, /announcer\.say\(ok \? 'Note copied\.' : 'Could not copy the note\.'\)/)

  const copyCodeCase = between(src, "case 'copy-code':", "case 'delete':")
  assert.match(copyCodeCase, /flashCopied\(action, ok\)/)
  assert.match(copyCodeCase, /announcer\.say\(ok \? 'Code copied\.' : 'Could not copy the code\.'\)/)
})

test('polish pass 5 (CTRL-06): Scratchpad formatting toolbar localizes Bold/Italic tooltips and aria-labels to ⌘B/⌘I on macOS', async () => {
  const src = await notesSource()
  assert.match(src, /const isMac = \/Mac\|iPhone\|iPad\/\.test\(navigator\.userAgent\)/)
  const barSetup = between(src, 'bar.innerHTML = formatBarHtml()', "bar.addEventListener('mousedown'")
  assert.match(barSetup, /if \(isMac\)/)
  assert.match(barSetup, /\['bold', 'Bold \(⌘B\)'\]/)
  assert.match(barSetup, /\['italic', 'Italic \(⌘I\)'\]/)
  assert.match(barSetup, /btn\.title = label/)
  assert.match(barSetup, /btn\.setAttribute\('aria-label', label\)/)
})
