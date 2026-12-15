import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'

// A panel cannot load a node: module: one import anywhere under its script and nothing draws.
async function nodeImports(entry: string): Promise<string[]> {
  const seen = new Set<string>()
  const found: string[] = []
  const walk = async (file: URL): Promise<boolean> => {
    if (seen.has(file.href)) return true
    const text = await readFile(fileURLToPath(file), 'utf8').catch(() => null)
    if (text === null) return false
    seen.add(file.href)
    for (const [, spec] of text.matchAll(/^(?:import|export)\s+(?!type\b)(?:\{[^}]*\}|[^'"\n]*?)\s*(?:from\s*)?['"]([^'"]+)['"]/gm)) {
      if (spec.startsWith('node:')) found.push(`${spec} in ${file.pathname.split('/src/')[1]}`)
      if (!spec.startsWith('.')) continue
      for (const end of ['.ts', '', '/index.ts']) if (await walk(new URL(spec + end, file))) break
    }
    return true
  }
  assert.ok(await walk(new URL(entry, import.meta.url)), `no ${entry}`)
  return found
}

test('nothing the panel or the board editor loads imports a node: module', async () => {
  for (const entry of ['./ui/panel.ts', './ui/board.ts']) assert.deepEqual(await nodeImports(entry), [], entry)
})
