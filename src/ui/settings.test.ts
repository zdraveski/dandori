import { assert, test } from 'orca/testing'
import { settingsHtml, type SettingsView } from './view'

const page = (over: Partial<SettingsView> = {}): string => settingsHtml({ notes: true, projects: 0, ...over }, '')
const row = (html: string, id: string): string => html.slice(html.indexOf(`id="s-${id}"`), html.indexOf('</div>', html.indexOf(`id="s-${id}"`)))

test('the page is grouped under headings', () => {
  assert.deepEqual([...page().matchAll(/<h2 class="settings-head">([^<]+)<\/h2>/g)].map((m) => m[1]), ['General', 'Agents', 'Look', 'Data'])
})

test('the three report settings have switches with their defaults', () => {
  const html = page()
  assert.match(row(html, 'tick'), /aria-checked="true"[^>]*data-action="set-tick"/)
  assert.match(row(html, 'gate'), /aria-checked="false"[^>]*data-action="set-gate"/)
  assert.match(row(html, 'review'), /aria-checked="false"[^>]*data-action="set-review"/)
  assert.ok(!html.includes('aria-disabled'), 'all available while reports and ticks are on')
  assert.match(row(html, 'review'), /without you/)
  assert.match(row(page({ review: true }), 'review'), /aria-checked="true"/)
})

test('a switch whose setting it depends on is off is unavailable and says why', () => {
  const off = page({ reports: false, gate: true })
  for (const id of ['tick', 'gate', 'review']) {
    assert.match(row(off, id), /Needs Agent reports on\./)
    assert.match(row(off, id), /aria-disabled="true"/)
  }
  assert.match(row(off, 'gate'), /aria-checked="true"/, 'the stored value still shows')
  assert.match(row(off, 'review'), /without you/)
  const noTick = page({ tick: false })
  assert.match(row(noTick, 'gate'), /Needs Agents check off items on\./)
  assert.match(row(noTick, 'gate'), /aria-disabled="true"/)
  assert.ok(!row(noTick, 'review').includes('aria-disabled'))
  assert.ok(!row(noTick, 'tick').includes('aria-disabled'))
})

test('export says where the file is, and restore what it added', () => {
  assert.match(page(), /data-action="data-export"/)
  assert.match(page(), /data-action="restore-fold" aria-expanded="false"/)
  assert.ok(!page().includes('id="s-restore"'))
  const done = page({ data: { exported: { path: 'C:\\a <b>\\x.json', counts: { todos: 2, notes: 1, projects: 0 } } } })
  assert.match(done, /Saved 2 to-dos, 1 note, 0 projects to <code class="setting-command">C:\\a &lt;b&gt;\\x\.json<\/code>/)
  const counts = { todos: 1, notes: 0, projects: 0, views: 0, templates: 0, colors: 0 }
  const restored = page({ data: { open: true, path: '/x "y".json', report: { added: counts, already: { ...counts, todos: 3 }, notes: ['Web: <check>'] } } })
  assert.match(restored, /id="s-restore"[^>]*value="\/x &quot;y&quot;\.json"/)
  assert.match(restored, /Added: 1 to-do\./)
  assert.match(restored, /Already there: 3 to-dos\./)
  assert.match(restored, /Web: &lt;check&gt;/)
  assert.match(page({ data: { open: true, error: 'This is not a Dandori export.' } }), /role="alert">This is not a Dandori export\./)
  assert.match(page({ data: { open: true, report: { added: { ...counts, todos: 0 }, already: counts, notes: [] } } }), /Nothing to add\./)
})

test('Notifications offers Send test while on, shows delivery status, and hides it when off', () => {
  const on = page()
  assert.match(on, /data-action="test-notify">Send test<\/button>/)
  assert.ok(!on.includes('aria-disabled'), 'test button is enabled at rest')
  assert.match(page({ notifyTest: 'sending' }), /data-action="test-notify" aria-disabled="true">Sending…<\/button>/)
  assert.match(page({ notifyTest: 'sent' }), /role="status">Sent\.<\/span>/)
  assert.match(page({ notifyTest: 'blocked' }), /class="setting-status is-warn" role="status">Not delivered — check your OS notification settings\.<\/span>/)
  assert.match(page({ notifyTest: 'error' }), /class="setting-status is-warn" role="status">Could not send a test notification\.<\/span>/)
  assert.ok(!page({ notify: false }).includes('data-action="test-notify"'))
})
