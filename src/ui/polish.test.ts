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

test('the docs name Todo Kanso as the project this is a fork of', async () => {
  const docs = await readFile('docs/guide.md', 'utf8')
  assert.ok(docs.includes('fork of [Todo Kanso](https://github.com/0xskars/todo-kanso)'))
})

test('the Guide says what .kansoignore and .kanso/todos hold', () => {
  const text = GUIDE_SECTIONS.flatMap((s) => s.items)
  const ignore = text.filter((t) => t.includes('`.kansoignore`'))
  assert.ok(ignore.length > 0)
  for (const t of ignore) assert.match(t, /`\.kansoignore` \(the list of files Dandori skips\)/)
  for (const t of text.filter((s) => s.includes('`.kanso/todos`'))) assert.match(t, /new folder for to-do files, `\.kanso\/todos`/)
})
