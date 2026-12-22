import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'
import { brandHtml, RELEASE_URL, REPO_URL, VERSION } from './brand.ts'

const file = (path: string) => readFile(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')

test('the version shown in the header is the manifest’s', async () => {
  assert.equal(VERSION, (JSON.parse(await file('orca-plugin.json')) as { version: string }).version)
})

test('the header strip names the plugin, its version and links to the repository', () => {
  const html = brandHtml()
  assert.match(html, /Dandori - Mission Control for Agent To-Dos/)
  assert.equal(REPO_URL, 'https://github.com/zdraveski/dandori')
  assert.equal(RELEASE_URL, `https://github.com/zdraveski/dandori/releases/tag/v${VERSION}`)
  // Opened as every link on a to-do is: the click handler's `link` action, never by the panel navigating.
  assert.ok(html.includes(`<a class="brand-star" href="${REPO_URL}" data-action="link" data-href="${REPO_URL}" rel="noopener noreferrer"><svg viewBox="0 0 16 16" aria-hidden="true">`))
  assert.match(html, /<\/svg>Star us on GitHub<\/a>/)
  assert.ok(html.indexOf(`v<b>${VERSION}</b>`) < html.indexOf('Star us on GitHub'), 'the version comes before the star link')
  assert.ok(html.includes(`<span class="brand-tag">Agentic To-Dos </span><a class="brand-release" href="${RELEASE_URL}" data-action="link" data-href="${RELEASE_URL}" rel="noopener noreferrer"`), 'the tag sits before the version, which opens its release')
  assert.ok(html.includes(`>v<b>${VERSION}</b></a>`), 'the numbers are bold')
})

test('the sidebar header carries the name, so the strip under it leaves it out; the board tab keeps it', async () => {
  const manifest = JSON.parse(await file('orca-plugin.json')) as { contributes: { panels: { title: string }[] } }
  assert.equal(manifest.contributes.panels[0]!.title, 'Dandori - Mission Control')
  assert.match(await file('src/ui/app.css'), /\nbody:not\(\.mode-board\) \.brand-name \{\n {2}display: none;\n\}/)
})

test('the strip is one line and only over the list', async () => {
  const css = await file('src/ui/app.css')
  assert.match(css, /\n\.mode-panel #brand:has\(~ #list-view\[hidden\]\) \{\n {2}display: none;\n\}/)
  assert.match(css, /\n@container \(width < 260px\) \{\n {2}\.brand-tag \{\n {4}display: none;/)
})

test('the panel and the board editor both hold the strip at the top', async () => {
  for (const page of ['panel', 'board']) {
    assert.match(await file(`src/ui/${page}.html`), /<main class="app">\s*<div id="brand" class="brand"><\/div>\s*<header id="head"/, page)
  }
})
