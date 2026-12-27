import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'

const source = async (file: string): Promise<string> => (await readFile(`src/ui/${file}`, 'utf8')).replace(/\r/g, '')

test('a drawn list or board is patched, keeping its unchanged rows', async () => {
  assert.match(await source('paint.ts'), /patch\(el, next, syncAttributes\)/)
})

test('dragover leaves marks that already say the same, so the list is not restyled on every event', async () => {
  const drag = await source('app/drag-drop.ts')
  const over = drag.slice(drag.indexOf("document.addEventListener('dragover'"), drag.indexOf('function endDrag'))
  assert.match(over, /classList\.contains\('is-drop-zone'\)[^\n]*return\n\s*clearDropMarks\(\)/)
})
