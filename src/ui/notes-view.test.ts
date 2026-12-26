import { readUiCss } from './test-css'
import { assert, test } from 'orca/testing'
import { readFile } from 'node:fs/promises'
import { makeNote, setPinned, updateNote } from '../notes'
import { noteAgentHtml, noteMetaHtml, notesFold, notesHeadHtml, notesListHtml, noteViewHtml, pinLabel, undoHtml } from './notes-view'

const HOUR = 3_600_000

test('notes are bars with created and edited dates; the note just left stays highlighted; titles are escaped', () => {
  const a = makeNote({ body: '# <b>A</b>' }, 'a', 0)
  const b = updateNote(makeNote({ body: 'B', source: 'b.md' }, 'b', 0), { body: 'B2' }, HOUR)
  const html = notesListHtml([a, b], 'b', 3 * HOUR)
  assert.match(html, /<button class="note-row" type="button" data-note-action="open" data-id="a"><span class="note-row-head"><span class="note-row-title">&lt;b&gt;A&lt;\/b&gt;<\/span><\/span><span class="note-meta" title="Created [^"]+">Created [^<·]+<\/span><\/button>/)
  assert.match(html, /<button class="note-row is-on"[^>]*data-id="b" title="b.md">[^]*>Created [^<·]+ · Edited 2h ago<\/span>/)
  assert.match(noteMetaHtml(b, 3 * HOUR), /title="Created [^"]+&#10;Edited [^"]+"|title="Created [^"]+\nEdited [^"]+"/, 'exact times on hover')
  assert.match(notesListHtml([], null, 0), /notes-empty[^]*data-note-action="new"/)
  assert.match(notesHeadHtml(3, true), /aria-expanded="false" title="Show scratchpad"[\s\S]*notes-count">3</)
  assert.match(notesHeadHtml(0, false), /aria-expanded="true" title="Hide scratchpad"[\s\S]*notes-count" hidden>0</, 'the count is kept, hidden, to update in place')
  assert.match(notesHeadHtml(1, false), /data-note-action="open-file" title="Import \.md file" aria-label="Import \.md file"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5\.5 6V2\.5H10L13\.5 6v7\.5h-8V12M10 2\.5V6h3\.5M2 9h7\.5M7\.5 7 9\.5 9 7\.5 11"\/><\/svg><\/button>/)
  assert.ok(!notesHeadHtml(1, false).includes('M8 9.5v-7'), 'import icon uses entering-document glyph, not upload tray')
})

test('an open note: back to the notes, Copy and Delete as labelled buttons, its dates, then the markdown', () => {
  const html = noteViewHtml(makeNote({ body: '# T\n```js\nx\n```', source: 'n.md' }, 'a', 1), 1)
  assert.match(html, /^<article class="note-view notes-page" data-id="a"><div class="note-nav"><button class="back" type="button" data-note-action="back"[^>]*><svg[^]*<\/svg>Scratchpad<\/button>/)
  assert.match(html, /data-note-action="copy"[^>]*><svg[^]*<\/svg><span>Copy<\/span>/)
  assert.match(html, /data-note-action="delete"[^>]*><svg[^]*<\/svg><span>Delete<\/span>/)
  assert.match(html, /<p class="note-dates"><span class="note-meta"[^>]*>Created [^<]+<\/span> · <span class="note-source">n.md<\/span><\/p>/)
  assert.match(html, /data-note-action="edit"/)
  assert.match(html, /data-note-action="copy-code"/)
  assert.match(noteViewHtml(makeNote({ body: ' ' }, 'b', 1), 1), /md-empty note-md/)
  assert.match(undoHtml(), /Note deleted<\/span><button type="button" data-note-action="undo">Undo/)
})

test('the pane at rest: empty takes one line with no divider; collapsed hides the body; off hides the divider', () => {
  const at = { enabled: true, collapsed: false, count: 2, editing: false, undoPending: false, loaded: true }
  assert.deepEqual(notesFold(at), { collapsed: false, empty: false, dividerHidden: false })
  assert.deepEqual(notesFold({ ...at, count: 0 }), { collapsed: false, empty: true, dividerHidden: true })
  assert.deepEqual(notesFold({ ...at, collapsed: true, count: 0 }), { collapsed: true, empty: true, dividerHidden: true })
  assert.deepEqual(notesFold({ ...at, collapsed: true }), { collapsed: true, empty: false, dividerHidden: true })
  assert.deepEqual(notesFold({ ...at, enabled: false }), { collapsed: false, empty: false, dividerHidden: true })
  assert.deepEqual(notesFold({ ...at, count: 0, editing: true }), { collapsed: false, empty: false, dividerHidden: false }, 'a note being written is not empty')
})

test('the pane holds its height while the last note’s Undo is offered, and until the notes have loaded', () => {
  const at = { enabled: true, collapsed: false, count: 0, editing: false, undoPending: false, loaded: true }
  const open = { collapsed: false, empty: false, dividerHidden: false }
  assert.deepEqual(notesFold({ ...at, undoPending: true }), open, 'the last note deleted, Undo still offered: not empty yet')
  assert.deepEqual(notesFold({ ...at, loaded: false }), open, 'not loaded yet: not empty, so it does not paint one line and then grow')
})

const file = async (path: string): Promise<string> => (await readFile(path, 'utf8')).replace(/\r/g, '')

test('a row: the open button holds title, snippet and dates; the pin is a sibling button, never inside it', () => {
  const a = makeNote({ body: '# Plan\nBuy **milk** & <eggs>' }, 'a', 0)
  const html = notesListHtml([a], null, HOUR)
  assert.match(html, /<div class="note-line"><button class="note-row" type="button" data-note-action="open" data-id="a">/)
  assert.match(html, /<span class="note-snippet">Buy milk &amp; &lt;eggs&gt;<\/span>/)
  const open = html.slice(html.indexOf('<button'), html.indexOf('</button>'))
  assert.ok(!open.slice(1).includes('<button'), 'no button inside the open button')
  assert.ok(html.indexOf('data-note-action="open"') < html.indexOf('data-note-action="pin"'), 'keyboard order: the row, then its pin')
  assert.ok(!html.includes('<span class="note-snippet"></span>'))
  assert.ok(!notesListHtml([makeNote({ body: '# Only' }, 'b', 0)], null, 0).includes('note-snippet'), 'no snippet, no empty span')
  assert.equal(html.match(/<button/g)?.length, 2)
})

test('the pin button is named for the note and never changes its name: aria-pressed carries the state, so there is no double state', () => {
  const plain = makeNote({ body: '# <i>T</i>' }, 'a', 0)
  const pinned = setPinned(plain, true)
  assert.equal(pinLabel(plain), 'Pin note: <i>T</i>')
  assert.equal(pinLabel(pinned), 'Pin note: <i>T</i>', 'pinned or not, the name is the same: a screen reader says "pressed", not "Unpin" and "pressed"')
  const off = notesListHtml([plain], null, 0)
  assert.match(off, /data-note-action="pin" data-id="a" aria-pressed="false" title="Pin note: &lt;i&gt;T&lt;\/i&gt;" aria-label="Pin note: &lt;i&gt;T&lt;\/i&gt;"/)
  assert.ok(!off.includes('Pinned') && !off.includes('is-pinned'))
  const on = notesListHtml([pinned], null, 0)
  assert.match(on, /<div class="note-line is-pinned">/)
  assert.match(on, /<span class="note-pinned">Pinned<\/span>/, 'the cue is a word, not only a colour')
  assert.match(on, /aria-pressed="true" title="Pin note: [^"]+" aria-label="Pin note: /)
  assert.ok(!on.includes('Unpin'), 'no "Unpin" name for a pressed button')
  // The toolbar's pin has a visible word, "Pin" always (the state is the pressed look and aria-pressed), and its name contains it (WCAG 2.5.3).
  const toolbar = /<button class="text-btn note-action note-pin" type="button" data-note-action="pin" data-id="a" aria-pressed="(true|false)" title="Pin note: ([^"]*)" aria-label="Pin note: ([^"]*)"><svg[^]*?<\/svg><span>([^<]*)<\/span><\/button>/
  const closed = toolbar.exec(noteViewHtml(plain, 0))
  assert.ok(closed && closed[1] === 'false' && closed[4] === 'Pin')
  const view = noteViewHtml(pinned, 0)
  const pressed = toolbar.exec(view)
  assert.ok(pressed && pressed[1] === 'true' && pressed[4] === 'Pin', 'pinned: the same word and name, pressed')
  assert.ok(pressed[3].length > 0 && `Pin note: ${pressed[3]}`.toLowerCase().includes(pressed[4].toLowerCase()), 'the accessible name contains the visible text')
  assert.ok(!view.includes('>Pinned<') && !view.includes('Unpin'))
  assert.ok(view.indexOf('data-note-action="pin"') < view.indexOf('data-note-action="copy"'), 'in the open note the pin comes first among the tools')
})

test('a search marks its matches in the title and the snippet; user text is escaped first; an empty result says so', () => {
  const a = makeNote({ body: '# Milk <run>\nthe body says MILK twice, milk' }, 'a', 0)
  const html = notesListHtml([a], null, 0, 'milk')
  assert.match(html, /<span class="note-row-title"><mark>Milk<\/mark> &lt;run&gt;<\/span>/)
  assert.match(html, /<span class="note-snippet">the body says <mark>MILK<\/mark> twice, <mark>milk<\/mark><\/span>/)
  const hostile = makeNote({ body: '# <img src=x onerror=alert(1)>\n"><script>x</script>' }, 'h', 0)
  const out = notesListHtml([hostile], null, 0, 'img script')
  assert.ok(!/<(?!\/?(?:mark|span|div|button|svg|path)\b)/.test(out), 'no tag from the note survives')
  assert.ok(!out.includes('<img') && !out.includes('<script'))
  assert.match(notesListHtml([], null, 0, 'zz <b>'), /<p class="notes-empty">No notes match “zz &lt;b&gt;”\.<\/p>/)
  assert.match(notesListHtml([], null, 0, '  '), /start a note/, 'a blank search over no notes is the usual empty pane')
  assert.ok(!notesListHtml([a], null, 0).includes('<mark>'), 'no search, no marks')
})

test('the Notes pane markup: a labelled search box, the polite status, and CSS for marks, the pinned word and forced colours', async () => {
  const page = await file('src/ui/panel.html')
  assert.match(page, /<input id="notes-search" type="search"[^>]*aria-label="Search scratchpad"/)
  assert.match(page, /<p id="announce" class="sr-only" role="status" aria-live="polite">/)
  assert.ok(page.indexOf('id="notes-head"') < page.indexOf('id="notes-search-row"') && page.indexOf('id="notes-search-row"') < page.indexOf('id="notes-body"'), 'the box sits above the list')
  const css = await readUiCss()
  assert.match(css, /\.note-row-title mark,\n\.note-snippet mark \{[^}]*font-weight: 600;[^}]*text-decoration: underline;/, 'a match is bold and underlined, not only tinted')
  assert.match(css, /\.note-pinned \{[^}]*border: 1px solid currentcolor;/, 'the Pinned word sits in a box')
  const forced = css.slice(css.lastIndexOf('@media (forced-colors: active)'))
  assert.match(forced, /\.note-snippet mark \{[^}]*background: Highlight;[^}]*color: HighlightText;/)
  assert.match(forced, /\.notes-search input \{[^}]*border-color: ButtonText;/)
  assert.match(forced, /\.note-pin\[aria-pressed='true'\] \{[^}]*color: Highlight;/)
  assert.match(css, /\.note-pin\[aria-pressed='true'\] svg \{[^}]*fill: currentcolor;/, 'a pinned pin is filled, a shape cue')
  // The open note's Pin has the same class: a margin meant for the list row would set it below Copy and Delete.
  assert.match(css, /\n\.note-line > \.note-pin \{\n {2}margin-top: 6px;\n\}/)
  assert.ok(!/\n\.note-pin \{[^}]*margin/.test(css), 'no margin on every pin button')
})

test('notesListHtml renders Loading… while unloaded, and a Clear search button on zero-match search', () => {
  const loading = notesListHtml([], null, 0, '', false)
  assert.match(loading, /<p class="notes-empty" role="status">Loading…<\/p>/)
  assert.ok(!loading.includes('start a note'))

  const noMatch = notesListHtml([], null, 0, 'missing')
  assert.match(noMatch, /No notes match “missing”\./)
  assert.match(noMatch, /<button class="text-btn" type="button" data-note-action="clear-search">Clear search<\/button>/)
})

test('noteAgentHtml Send menu renders runningError and Retry instead of No agents running', () => {
  const note = makeNote({ body: 'Draft spec' }, 'n1', 0)
  const html = noteAgentHtml(note, null, {
    open: true,
    busy: false,
    running: [],
    runningError: 'Could not list <agents>.',
    agents: ['claude'],
    workspace: { id: 'w1', name: 'web' }
  })
  assert.match(html, /Could not list &lt;agents&gt;\./)
  assert.match(html, /<button class="text-btn" type="button" data-note-action="send-retry">Retry<\/button>/)
  assert.ok(!html.includes('No agents running'))
})

test('polish pass 5: noteMetaHtml uses day-first D Mon (and D Mon YYYY across years) for created and old edited dates (VIEWS-05)', () => {
  const dec1 = new Date(2026, 11, 1, 9, 0).getTime()
  const dec5 = new Date(2026, 11, 5, 14, 0).getTime()
  const dec25 = new Date(2026, 11, 25, 12, 0).getTime()
  const feb10NextYear = new Date(2027, 1, 10, 12, 0).getTime()

  const sameYear = makeNote({ body: 'Draft' }, 'n1', dec25)
  assert.match(noteMetaHtml(sameYear, dec25), />Created 25 Dec<\/span>$/)

  const diffYear = updateNote(makeNote({ body: 'Old' }, 'n2', dec1), { body: 'Old 2' }, dec5)
  assert.match(noteMetaHtml(diffYear, feb10NextYear), />Created 1 Dec 2026 · Edited 5 Dec 2026<\/span>$/)
})
