import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'

type Graph = { files: Map<string, string>; nodeImports: string[] }

// A panel cannot load a node: module: one import anywhere under its script and nothing draws.
async function walkGraph(entry: string): Promise<Graph> {
  const seen = new Set<string>()
  const files = new Map<string, string>()
  const nodeImports: string[] = []
  const walk = async (file: URL): Promise<boolean> => {
    if (seen.has(file.href)) return true
    const text = await readFile(fileURLToPath(file), 'utf8').catch(() => null)
    if (text === null) return false
    seen.add(file.href)
    const rel = file.pathname.split('/src/')[1] ?? file.pathname
    files.set(rel, text)
    const specs = [
      ...[...text.matchAll(/^(?:import|export)\s+(?!type\b)(?:\{[^}]*\}|[^'"\n]*?)\s*(?:from\s*)?['"]([^'"]+)['"]/gm)].map((m) => m[1]!),
      ...[...text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]!)
    ]
    for (const spec of specs) {
      if (spec.startsWith('node:')) nodeImports.push(`${spec} in ${rel}`)
      if (!spec.startsWith('.')) continue
      for (const end of ['.ts', '', '/index.ts']) if (await walk(new URL(spec + end, file))) break
    }
    return true
  }
  assert.ok(await walk(new URL(entry, import.meta.url)), `no ${entry}`)
  return { files, nodeImports }
}

const REGEX_PRECEDERS = new Set(['(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>'])
const REGEX_KEYWORDS = new Set(['return', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'throw', 'new', 'yield', 'await'])

/** Strip comments, strings, regex literals and static template text while keeping `${...}` expressions and newlines. */
function stripNonCode(source: string): string {
  const out: string[] = []
  let i = 0
  let lastChar = ''
  let lastWord = ''
  const tplBraces: number[] = []

  const pushSpace = (ch: string) => out.push(ch === '\n' ? '\n' : ' ')
  const canStartRegex = () => !lastChar || REGEX_PRECEDERS.has(lastChar) || REGEX_KEYWORDS.has(lastWord)

  while (i < source.length) {
    const ch = source[i]
    const next = source[i + 1]

    // Single-line comment
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out.push(' ')
        i++
      }
      continue
    }

    // Block comment
    if (ch === '/' && next === '*') {
      out.push(' ', ' ')
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        pushSpace(source[i])
        i++
      }
      if (i < source.length) {
        out.push(' ', ' ')
        i += 2
      }
      continue
    }

    // String literal
    if (ch === "'" || ch === '"') {
      const quote = ch
      out.push(' ')
      i++
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) {
          pushSpace(source[i])
          pushSpace(source[i + 1])
          i += 2
        } else {
          pushSpace(source[i])
          i++
        }
      }
      if (i < source.length) {
        out.push(' ')
        i++
      }
      lastChar = quote
      lastWord = ''
      continue
    }

    // Template literal start, or resume after `${...}`
    if (ch === '`' || (ch === '}' && tplBraces.length > 0 && tplBraces[tplBraces.length - 1] === 0)) {
      if (ch === '}') tplBraces.pop()
      out.push(' ')
      i++
      while (i < source.length) {
        if (source[i] === '\\' && i + 1 < source.length) {
          pushSpace(source[i])
          pushSpace(source[i + 1])
          i += 2
          continue
        }
        if (source[i] === '`') {
          out.push(' ')
          i++
          lastChar = '`'
          lastWord = ''
          break
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          out.push(' ', '(')
          i += 2
          tplBraces.push(0)
          lastChar = '('
          lastWord = ''
          break
        }
        pushSpace(source[i])
        i++
      }
      continue
    }

    // Regex literal
    if (ch === '/' && canStartRegex()) {
      out.push(' ')
      i++
      let inClass = false
      while (i < source.length) {
        if (source[i] === '\\' && i + 1 < source.length) {
          pushSpace(source[i])
          pushSpace(source[i + 1])
          i += 2
          continue
        }
        if (source[i] === '[') inClass = true
        else if (source[i] === ']') inClass = false
        else if (source[i] === '/' && !inClass) {
          out.push(' ')
          i++
          while (i < source.length && /[a-z]/i.test(source[i])) {
            out.push(' ')
            i++
          }
          break
        }
        pushSpace(source[i])
        i++
      }
      lastChar = '/'
      lastWord = ''
      continue
    }

    if (tplBraces.length > 0) {
      if (ch === '{') tplBraces[tplBraces.length - 1]++
      else if (ch === '}') tplBraces[tplBraces.length - 1]--
    }

    out.push(ch)
    if (!/\s/.test(ch)) {
      lastChar = ch
      if (/[A-Za-z0-9_$]/.test(ch)) {
        const start = i
        while (i + 1 < source.length && /[A-Za-z0-9_$]/.test(source[i + 1])) {
          i++
          out.push(source[i])
        }
        lastWord = source.slice(start, i + 1)
        lastChar = source[i]
      } else {
        lastWord = ''
      }
    }
    i++
  }
  return out.join('')
}

/** Find bare Node `process` global references (ignoring property accesses and object/type keys). */
function findProcessGlobals(source: string): number[] {
  const code = stripNonCode(source)
  const lines: number[] = []
  for (const match of code.matchAll(/\bprocess\b/g)) {
    const idx = match.index ?? 0
    const before = code.slice(0, idx).trimEnd()
    const after = code.slice(idx + 'process'.length).trimStart()
    // Member access: `foo.process` or `foo?.process`
    if (before.endsWith('.')) continue
    // Object literal key or type property (`{ process: ... }` or `process?: ...`), but not ternary `ok ? process : null`
    if ((after.startsWith(':') || after.startsWith('?:')) && !before.endsWith('?')) continue
    const line = code.slice(0, idx).split('\n').length
    lines.push(line)
  }
  return lines
}

test('nothing the panel or the board editor loads imports a node: module', async () => {
  for (const entry of ['./ui/panel.ts', './ui/board.ts']) assert.deepEqual((await walkGraph(entry)).nodeImports, [], entry)
})

test('nothing the panel or the board editor loads references the Node process global', async () => {
  for (const entry of ['./ui/panel.ts', './ui/board.ts']) {
    const { files } = await walkGraph(entry)
    const found: string[] = []
    for (const [rel, text] of files) {
      for (const line of findProcessGlobals(text)) found.push(`${rel}:${line}`)
    }
    assert.deepEqual(found, [], entry)
  }
})

test('findProcessGlobals flags bare process references and ignores non-global uses', () => {
  assert.deepEqual(findProcessGlobals('const x = process.env.HOME'), [1])
  assert.deepEqual(findProcessGlobals('process.kill(pid, "SIGKILL")'), [1])
  assert.deepEqual(findProcessGlobals('const s = `${process.platform}`'), [1])
  assert.deepEqual(findProcessGlobals('const v = ok ? process : null'), [1])
  assert.deepEqual(findProcessGlobals('// process.env\n/* process.kill */\nconst a = "process.env"\nconst b = /process\\.env\\..+/i\nconst c = obj.process\nconst d = { process: 1 }\nconst e = `process`'), [])
})
