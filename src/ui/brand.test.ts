import { readUiCss } from './test-css'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'
import { brandFooterHtml, brandHtml, RELEASE_URL, REPO_URL, VERSION } from './brand.ts'

const file = (path: string) => readFile(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')

test('the version shown in the header is the manifest’s', async () => {
  assert.equal(VERSION, (JSON.parse(await file('orca-plugin.json')) as { version: string }).version)
})

test('the brand strip and About footer name the plugin, its version and link to the repository', () => {
  const html = brandHtml()
  assert.match(html, /Dandori — Mission Control for Agent To-Dos/)
  assert.equal(REPO_URL, 'https://github.com/zdraveski/dandori')
  assert.equal(RELEASE_URL, `https://github.com/zdraveski/dandori/releases/tag/v${VERSION}`)
  // Opened as every link on a to-do is: the click handler's `link` action, never by the panel navigating.
  for (const markup of [html, brandFooterHtml()]) {
    assert.ok(markup.includes(`<a class="brand-star" href="${REPO_URL}" data-action="link" data-href="${REPO_URL}" rel="noopener noreferrer"><svg viewBox="0 0 16 16" aria-hidden="true">`))
    assert.match(markup, /<\/svg>Star us on GitHub<\/a>/)
    assert.ok(markup.indexOf(`v<b>${VERSION}</b>`) < markup.indexOf('Star us on GitHub'), 'the version comes before the star link')
    assert.ok(markup.includes(`>v<b>${VERSION}</b></a>`), 'the numbers are bold')
  }
})

test('the sidebar header carries the name, and panel Details hides the global header too', async () => {
  const manifest = JSON.parse(await file('orca-plugin.json')) as { contributes: { panels: { title: string }[] } }
  assert.equal(manifest.contributes.panels[0]!.title, 'Dandori - Mission Control')
  const css = await readUiCss()
  assert.match(css, /\n\.mode-panel #head:has\(~ #list-view\[hidden\]\) \{\n {2}display: none;\n\}/)
})

test('the top workspace canvas has no permanent #brand strip; version and GitHub links live in More, Settings and Guide', async () => {
  for (const page of ['panel', 'board']) {
    const html = await file(`src/ui/${page}.html`)
    assert.ok(!html.includes('id="brand"'), page)
    assert.match(html, /<main class="app">\s*<header id="head"/, page)
  }
})
