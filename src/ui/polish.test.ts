import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { GUIDE_SECTIONS } from './guide'

test('the edit, unlink, copy and promote icons show faintly at rest, not only on hover', async () => {
  const css = (await readFile('src/ui/app.css', 'utf8')).replace(/\r/g, '')
  for (const selector of ['.md-edit', '.session .label-x', '.md-copy', '.promote']) {
    const start = css.indexOf(`\n${selector} {`)
    assert.ok(start >= 0, selector)
    const opacity = /opacity: ([\d.]+);/.exec(css.slice(start, css.indexOf('}', start)))
    assert.ok(Number(opacity?.[1]) >= 0.5, `${selector}: ${opacity?.[1]}`)
  }
})

test('the Guide says what .dandoriignore and .dandori/todos hold', () => {
  const text = GUIDE_SECTIONS.flatMap((s) => s.items)
  const ignore = text.filter((t) => t.includes('`.dandoriignore`'))
  assert.ok(ignore.length > 0)
  for (const t of ignore) assert.match(t, /`\.dandoriignore` \(the list of files Dandori skips\)/)
  for (const t of text.filter((s) => s.includes('`.dandori/todos`'))) assert.match(t, /new folder for to-do files, `\.dandori\/todos`/)
})

test('a row hides the unset-priority dash at rest only where there is hover, and shows it on hover, focus and open', async () => {
  const css = (await readFile('src/ui/app.css', 'utf8')).replace(/\r/g, '')
  assert.ok(
    css.includes(`@media (hover: hover) {
  .row > .prio .menu-button:has(> .chip-none) {
    opacity: 0;
  }

  .row:hover > .prio .menu-button,
  .row:focus-within > .prio .menu-button,
  .row > .prio .menu-button[aria-expanded='true'] {
    opacity: 1;
  }
}`)
  )
})

test('a row’s link chip has a divider only when a ref follows it', async () => {
  const css = (await readFile('src/ui/app.css', 'utf8')).replace(/\r/g, '')
  assert.ok(css.includes('.row > .row-kin:has(~ .row-ref) {\n  padding-inline-end: 8px;\n  border-inline-end: 1px solid var(--border);\n}'))
  assert.equal(css.split('border-inline-end').length, 2)
})

test('in To-do details the quick replies fill their rows and bordered controls share the left value edge', async () => {
  const css = (await readFile('src/ui/app.css', 'utf8')).replace(/\r/g, '')
  assert.ok(css.includes('.d-reply-chips > .reply-chip {\n  flex: 1 1 auto;\n  justify-content: center;\n  border: 1px solid var(--border);\n}'))
  assert.ok(css.includes('.props .project-edit {\n  align-items: center;\n  gap: 0;\n  height: 26px;\n  min-height: 26px;\n  margin: 2px 0;\n  border: 1px solid var(--border);'))
  assert.ok(!css.includes('.props .labels-edit .labels {\n    max-width: calc(100% - 8px);\n    margin-left: 8px;'))
})
