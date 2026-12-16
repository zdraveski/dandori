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
  assert.ok(html.includes(`<a href="${REPO_URL}" data-action="link" data-href="${REPO_URL}">Star us on GitHub</a>`))
})

test('the panel and the board editor both hold the strip at the top', async () => {
  for (const page of ['panel', 'board']) {
    assert.match(await file(`src/ui/${page}.html`), /<main class="app">\s*<div id="brand" class="brand"><\/div>\s*<header id="head"/, page)
  }
})
