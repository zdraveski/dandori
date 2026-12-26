import { readUiApp, readUiCss } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { glideMs } from './motion'

const source = async (file: string): Promise<string> => file === 'app.css' ? readUiCss() : file === 'app.ts' ? readUiApp() : (await readFile(`src/ui/${file}`, 'utf8')).replace(/\r/g, '')

/** The body of every rule whose selector list is exactly `selector`, at any indent. */
function rules(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|\\n)[ \\t]*${escaped} \\{([^}]*)\\}`, 'g'))].map((m) => m[1] ?? '')
}

test('a card has one transition, which eases its press, and it does not lift under the pointer', async () => {
  const css = await readUiCss()
  const transitions = rules(css, '.card').filter((body) => body.includes('transition:'))
  assert.equal(transitions.length, 1)
  assert.match(transitions[0] ?? '', /transform 140ms var\(--ease-out\)/)
  assert.ok(!css.includes('.card:hover:not(.is-dragging)'))
  assert.match(css, /\.card:active:not\(\.is-dragging, :has\(\.row-actions:active\)\) \{\s*transform: scale\(0\.99\);/)
})

test('one ease-out curve serves the exits too', async () => {
  const curve = 'cubic-bezier(0.23, 1, 0.32, 1)'
  assert.ok((await readUiCss()).includes(`--ease-in: ${curve};`))
  assert.ok((await source('flip.ts')).includes(`in: '${curve}'`))
  assert.ok((await source('notes.ts')).includes(`easing: '${curve}', fill: 'forwards'`))
})

test('rows enter together and the details view has one entrance', async () => {
  assert.ok(!/\bdelay:/.test(await source('flip.ts')))
  assert.ok(!/stagger/.test(await source('app.ts')))
})

test('views, the drawer and note pages travel a short way, quickly', async () => {
  const app = await source('app.ts')
  assert.ok(app.includes("shift(direction === 'back' ? -16 : 16)"))
  assert.ok(app.includes('duration: reduce ? 150 : t.d2, easing: t.out })'))
  assert.ok(app.includes('duration: reduce ? 150 : t.d3, easing: t.out }'))
  const notes = await source('notes.ts')
  assert.ok(notes.includes("direction === 'back' ? -16 : 16"))
  assert.ok(notes.includes('duration: reducedMotion.matches ? 150 : 180, easing: EASE_OUT'))
  assert.match(await readUiCss(), /animation: drawer-in var\(--dur-3\) var\(--ease-out\)/)
})

test('a row glides for 200 to 300 ms', () => {
  assert.equal(glideMs(0, 100), 250)
  assert.equal(glideMs(4000, 4000), 300)
  assert.equal(glideMs(0, 2), 200)
})

test('the progress bar grows without a sheen', async () => {
  assert.ok((await source('flip.ts')).includes('duration: t.d3, easing: t.out }), \'flip\')\n  }\n}'))
  for (const file of ['app.css', 'flip.ts']) assert.ok(!/sheen|is-rising/.test(await source(file)), file)
})

test('errors and menus arrive without a bounce', async () => {
  const css = await readUiCss()
  assert.match(css, /\.error:not\(\[hidden\]\) \{\s*transform-origin: top center;\s*animation: drop-in var\(--dur-3\) var\(--ease-out\);/)
  const paint = await source('paint.ts')
  assert.ok(paint.includes('tokens().d2, tokens().out, from)'))
  assert.ok(!paint.includes('spring'))
})

test('segments, setting links, copy and promote dip on a press, only with motion allowed', async () => {
  const css = await readUiCss()
  const press = /@media \(prefers-reduced-motion: no-preference\) \{\n {2}\.segment:active,\n {2}\.setting-link:active,\n {2}\.md-copy:active,\n {2}\.promote:active \{\n {4}transform: scale\(0\.97\);\n {2}\}/
  assert.match(css, press)
  for (const selector of ['.segment,\n  .setting-link', '.md-copy', '.promote']) {
    assert.ok(rules(css, selector).some((body) => body.includes('transform 140ms var(--ease-out)')), selector)
  }
})

test('the landed and freed glows last 500 ms', async () => {
  const css = await readUiCss()
  assert.ok(css.includes('animation: land-glow 500ms var(--ease-out);'))
  assert.ok(css.includes('animation: freed-glow 500ms var(--ease-out);'))
})
