// File storage, Node side: reads, atomic writes and deletes under each repo's .dandori/todos.
import { chmod, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { type DirSample, SCAN_LIMITS, skipDir } from './folders'
import { ignoreList, IGNORE_FILES } from './todofile'

const missing = (error: unknown): boolean => (error as { code?: string } | null)?.code === 'ENOENT'
/** ENOTDIR too: a path below a file is not there either. */
const absent = (error: unknown): boolean => missing(error) || (error as { code?: string } | null)?.code === 'ENOTDIR'

/** Larger than any to-do, list or config file: more is not read. */
const READ_MAX = 10 * 1024 * 1024

/** The `code` of a file that is there and will not be read: not a regular file, too large, or not UTF-8. */
export const UNREADABLE = 'EUNREADABLE'
const unreadable = (why: string): Error => Object.assign(new Error(why), { code: UNREADABLE })

/** The file's bytes, null when it does not exist. A device or pipe (a committed link to one, say) is never opened. */
async function readBytes(path: string): Promise<Uint8Array | null> {
  try {
    const s = await stat(path)
    if (!s.isFile()) throw unreadable('not a regular file')
    if (s.size > READ_MAX) throw unreadable('too large to read (over 10 MB)')
    return await readFile(path)
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

/**
 * Null when the file does not exist. Refuses text that is not UTF-8, which writing it back would destroy; a byte order
 * mark stays.
 */
export async function readText(path: string): Promise<string | null> {
  const bytes = await readBytes(path)
  if (bytes === null) return null
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw unreadable('not UTF-8 text; save it as UTF-8')
  }
}

/** As `readText`, for a file Dandori never writes: bytes that are not UTF-8 read as U+FFFD. */
export async function readLoose(path: string): Promise<string | null> {
  const bytes = await readBytes(path)
  return bytes === null ? null : new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
}

/** The folder part of `path`, either separator; '' when it has none. */
const parentOf = (path: string): string => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'), 0))

/**
 * Whether `path`, following links, stays inside `root`; a path not created yet goes by its nearest existing parent.
 * False for a link that leads nowhere.
 */
export async function insideRoot(root: string, path: string): Promise<boolean> {
  const base = await realpath(root).catch((error: unknown) => {
    if (missing(error)) return null
    throw error
  })
  // No checkout to stay inside: nothing is there to read or write through either.
  if (base === null) return true
  for (let at = path; at; at = parentOf(at)) {
    try {
      const real = await realpath(at)
      const under = (dir: string): string => `${dir.replace(/\\/g, '/').replace(/\/+$/, '')}/`
      return under(real).startsWith(under(base))
    } catch (error) {
      if (!absent(error)) throw error
      if (await lstat(at).then(() => true, () => false)) return false
    }
  }
  return false
}

/** The nearest folder above `path` holding `.git`, else null. */
async function repoAbove(path: string): Promise<string | null> {
  for (let at = parentOf(path); at; at = parentOf(at)) {
    if (await lstat(`${at}/.git`).then(() => true, () => false)) return at
  }
  return null
}

/**
 * Writes a temp file beside the target, then renames it over, so readers never see half a file. A symlinked `path`
 * stays a link: its target is written, unless that is outside the link's repository. The target keeps its mode.
 */
export async function writeAtomic(path: string, text: string): Promise<void> {
  await mkdir(parentOf(path), { recursive: true })
  const found = await lstat(path).catch((error: unknown) => {
    if (missing(error)) return null
    throw error
  })
  let target = path
  if (found?.isSymbolicLink()) {
    target = await realpath(path)
    const repo = await repoAbove(path)
    if (repo !== null && !(await insideRoot(repo, target))) throw new Error('it links to a file outside the repository')
  }
  // Short, so a file whose own name is near the limit can still be written.
  const temp = `${target.slice(0, parentOf(target).length + 1)}.${Math.random().toString(36).slice(2, 8)}.tmp`
  await writeFile(temp, text)
  try {
    if (found) await chmod(temp, (await stat(target)).mode & 0o777)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

/** Creates `path` holding `text` unless it exists; never overwrites. */
export async function ensureFile(path: string, text: string): Promise<void> {
  if ((await readLoose(path)) === null) await writeAtomic(path, text)
}

/** Saves `text` at `path`, or at `-2`, `-3`, … beside it when a file there holds other text; returns where it is. */
export async function saveBeside(path: string, text: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? path : path.replace(/\.md$/, `-${n}.md`)
    const held = await readLoose(candidate)
    if (held === null) await writeAtomic(candidate, text)
    if (held === null || held === text) return candidate
  }
}

export const removeFile = (path: string): Promise<void> => rm(path, { force: true })

/** `path`'s mtime and `mtime:size` stamp, or null when it does not exist: a different stamp is a change. */
export async function fileStamp(path: string): Promise<{ sig: string; mtime: number } | null> {
  try {
    const s = await stat(path)
    return { sig: `${s.mtimeMs}:${s.size}`, mtime: s.mtimeMs }
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

/** `fn` over `items`, `size` at a time (never all at once: open files run out), results in order. */
export async function inBatches<T, R>(items: readonly T[], fn: (item: T) => Promise<R>, size = 32): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))))
  return out
}

/** The `.md` files in `dir`, or null when it does not exist. */
export async function listMarkdown(dir: string): Promise<string[] | null> {
  try {
    return (await readdir(dir)).filter((name) => name.endsWith('.md')).sort()
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

/** A repo's main checkout has a `.git` folder; its other worktrees have a `.git` file. */
export const isMainCheckout = (path: string): Promise<boolean> =>
  stat(`${path}/.git`).then(
    (s) => s.isDirectory(),
    () => false
  )

/**
 * Lists `.md` folders under `root`, breadth-first, without following symlinks, sampling a few files per folder.
 * The root itself is never a candidate: connecting a repo's top level would sweep in its docs.
 */
export async function scanTree(root: string, limits: typeof SCAN_LIMITS = SCAN_LIMITS): Promise<{ dirs: DirSample[]; truncated: boolean }> {
  const base = root.replace(/[\\/]+$/, '')
  const dirs: DirSample[] = []
  let truncated = false
  let listed = 0
  let entries = 0
  let reads = 0
  let level = ['']
  for (let depth = 0; level.length > 0; depth++) {
    const next: string[] = []
    for (const rel of level) {
      if (listed >= limits.dirs) {
        truncated = true
        break
      }
      listed++
      const items = await readdir(rel ? `${base}/${rel}` : base, { withFileTypes: true }).catch(() => [])
      if (entries + items.length > limits.entries) truncated = true
      const seen = items.slice(0, Math.max(0, limits.entries - entries)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      entries += seen.length
      const md: string[] = []
      for (const item of seen) {
        const path = rel ? `${rel}/${item.name}` : item.name
        if (item.isDirectory() && !skipDir(item.name)) {
          if (depth < limits.depth) next.push(path)
          else truncated = true
        } else if (item.isFile() && item.name.endsWith('.md')) md.push(item.name)
      }
      if (!rel || md.length === 0) continue
      const ignoreFiles = IGNORE_FILES.filter((file) => seen.some((item) => item.name === file))
      if (ignoreFiles.length > 0) {
        const ignored = ignoreList((await Promise.all(ignoreFiles.map((file) => readLoose(`${base}/${rel}/${file}`)))).join('\n'))
        md.splice(0, md.length, ...md.filter((n) => !ignored(n)))
        if (md.length === 0) continue
      }
      const samples: DirSample['samples'] = []
      for (const name of md) {
        if (samples.length >= limits.perDir || reads >= limits.reads) {
          truncated = true
          break
        }
        const file = `${base}/${rel}/${name}`
        if (((await stat(file).catch(() => null))?.size ?? Infinity) > limits.maxBytes) continue
        reads++
        const text = await readLoose(file).catch(() => null)
        if (text !== null) samples.push({ name, text })
      }
      dirs.push({ path: rel, md, samples })
    }
    level = next
  }
  return { dirs, truncated }
}
