import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'
import { brandHtml, REPO_URL, VERSION } from './brand.ts'

const file = (path: string) => readFile(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')

test('the version shown in the header is the manifest’s', async () => {
  assert.equal(VERSION, (JSON.parse(await file('orca-plugin.json')) as { version: string }).version)
})

test('the header strip names the plugin, its version and links to the repository', () => {
  const html = brandHtml()
  assert.match(html, /Dandori - Mission Control for Agent To-Dos/)
  assert.ok(html.includes(`>v${VERSION}<`))
  assert.equal(REPO_URL, 'https://github.com/zdraveski/dandori')
  // Opened as every link on a to-do is: the click handler's `link` action, never by the panel navigating.
  assert.ok(html.includes(`<a href="${REPO_URL}" data-action="link" data-href="${REPO_URL}"><svg viewBox="0 0 16 16" aria-hidden="true">`))
  assert.match(html, /<\/svg>Star us on GitHub<\/a>/)
  assert.ok(html.indexOf('Star us on GitHub') < html.indexOf(`>v${VERSION}<`), 'the star link comes before the version')
  assert.ok(html.includes(`<span class="brand-tag">Agentic To-dos </span>v${VERSION}<`), 'the tag sits before the version')
})

test('the sidebar header carries the name, so the strip under it leaves it out; the board tab keeps it', async () => {
  const manifest = JSON.parse(await file('orca-plugin.json')) as { contributes: { panels: { title: string }[] } }
  assert.equal(manifest.contributes.panels[0]!.title, 'Dandori - Mission Control')
  assert.match(await file('src/ui/app.css'), /\nbody:not\(\.mode-board\) \.brand-name \{\n {2}display: none;\n\}/)
})

test('the panel and the board editor both hold the strip at the top', async () => {
  for (const page of ['panel', 'board']) {
    assert.match(await file(`src/ui/${page}.html`), /<main class="app">\s*<div id="brand" class="brand"><\/div>\s*<header id="head"/, page)
  }
})
