// File storage, Node side: reads, atomic writes and deletes under each repo's .dandori/todos.
import { chmod, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { platform } from 'node:os'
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

const isWin = (): boolean => platform() === 'win32'
const randomHex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('')

/** The file's bytes, null when it does not exist. A device, pipe, or symlink escaping its repo is never opened. */
async function readBytes(path: string, root?: string): Promise<Uint8Array | null> {
  try {
    const ls = await lstat(path)
    if (ls.isSymbolicLink()) {
      const bound = root ?? (await repoAbove(path))
      if (bound !== null && !(await insideRoot(bound, path))) throw unreadable('links outside the repository')
    } else if (root !== undefined && !(await insideRoot(root, path))) {
      throw unreadable('links outside the repository')
    }
    const s = ls.isSymbolicLink() ? await stat(path) : ls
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
export async function readText(path: string, root?: string): Promise<string | null> {
  const bytes = await readBytes(path, root)
  if (bytes === null) return null
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw unreadable('not UTF-8 text; save it as UTF-8')
  }
}

/** As `readText`, for a file Dandori never writes: bytes that are not UTF-8 read as U+FFFD. */
export async function readLoose(path: string, root?: string): Promise<string | null> {
  const bytes = await readBytes(path, root)
  return bytes === null ? null : new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
}

/** The folder part of `path`, either separator; '' when it has none. Keeps `C:\` and `/` intact so Windows never resolves `C:` to CWD. */
const parentOf = (path: string): string => {
  const clean = path.replace(/[\\/]+$/, '')
  const i = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'))
  if (i <= 0) return i === 0 && clean.length > 1 ? '/' : ''
  const head = clean.slice(0, i)
  if (/^[a-zA-Z]:$/.test(head)) return `${head}${clean[i]}`
  if (/^[\\/]{2}[^\\/]+$/.test(head)) return ''
  return head
}

const normPath = (dir: string): string => {
  const s = dir.replace(/\\/g, '/').replace(/\/+$/, '')
  return isWin() ? s.toLowerCase() : s
}

const hasGitSegment = (rel: string): boolean => rel.split('/').some((p) => p.toLowerCase() === '.git')

/**
 * Whether `path`, following links, stays inside `root` (and never inside `.git`); a path not created yet goes by its nearest existing parent.
 * False for a link that leads nowhere.
 */
export async function insideRoot(root: string, path: string): Promise<boolean> {
  const base = await realpath(root).catch((error: unknown) => {
    if (missing(error)) return null
    throw error
  })
  if (base === null) {
    // No checkout on disk yet: verify lexically that `path` stays under `root` without `..` or `.git`.
    const b = normPath(root)
    const p = normPath(path)
    if (p === b) return true
    if (!p.startsWith(`${b}/`)) return false
    const tail = p.slice(b.length + 1)
    return !tail.split('/').some((seg) => seg === '..' || seg === '.git')
  }
  const baseNorm = normPath(base)
  for (let at = path; at; at = parentOf(at)) {
    try {
      const real = await realpath(at)
      const realNorm = normPath(real)
      if (realNorm !== baseNorm && !realNorm.startsWith(`${baseNorm}/`)) return false
      const rel = realNorm === baseNorm ? '' : realNorm.slice(baseNorm.length + 1)
      const tail = path.slice(at.length).replace(/\\/g, '/')
      if (hasGitSegment(rel) || hasGitSegment(tail)) return false
      return true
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
    if (await lstat(`${at.replace(/[\\/]+$/, '')}/.git`).then(() => true, () => false)) return at
  }
  return null
}

const RENAME_HELD = ['EPERM', 'EACCES', 'EBUSY']
const RENAME_BACKOFF = [20, 50, 100, 200]

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      return await rename(from, to)
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code
      if (!isWin() || i >= RENAME_BACKOFF.length || !RENAME_HELD.includes(code as string)) throw error
      await new Promise((resolve) => setTimeout(resolve, RENAME_BACKOFF[i]))
    }
  }
}

/**
 * Writes a temp file beside the target, then renames it over, so readers never see half a file. A symlinked `path`
 * stays a link: its target is written, unless that is outside the link's repository (or `noSymlink` is set). The target keeps its mode.
 */
export async function writeAtomic(path: string, text: string, options?: { mode?: number; noSymlink?: boolean; root?: string }): Promise<void> {
  const repo = options?.root ?? (await repoAbove(path))
  if (repo !== null && !(await insideRoot(repo, path))) throw new Error('it links to a file outside the repository')
  await mkdir(parentOf(path) || '.', { recursive: true })
  const found = await lstat(path).catch((error: unknown) => {
    if (missing(error)) return null
    throw error
  })
  let target = path
  if (found?.isSymbolicLink()) {
    if (options?.noSymlink) throw new Error('refusing to write through a symbolic link')
    target = await realpath(path)
    if (repo !== null && !(await insideRoot(repo, target))) throw new Error('it links to a file outside the repository')
  }
  const dir = parentOf(target)
  const prefix = !dir ? '' : /[\\/]$/.test(dir) ? dir : `${dir}/`
  let temp = ''
  for (let attempt = 0; ; attempt++) {
    temp = `${prefix}.${randomHex(6)}.tmp`
    try {
      await writeFile(temp, text, { flag: 'wx', ...(options?.mode !== undefined ? { mode: options.mode } : {}) })
      break
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'EEXIST' && attempt < 5) continue
      throw error
    }
  }
  try {
    if (found && options?.mode === undefined && !isWin()) await chmod(temp, (await stat(target)).mode & 0o777)
    await renameWithRetry(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

/** Creates `path` holding `text` unless it exists; never overwrites. */
export async function ensureFile(path: string, text: string): Promise<void> {
  if ((await readLoose(path)) === null) await writeAtomic(path, text)
}

/** Saves `text` at `path`, or at `-2`, `-3`, … beside it when a file there holds other text; returns where it is. */
export async function saveBeside(path: string, text: string): Promise<string> {
  const norm = text.replace(/\r\n/g, '\n')
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? path : /\.md$/i.test(path) ? path.replace(/\.md$/i, (ext) => `-${n}${ext}`) : `${path}-${n}`
    let held: string | null
    try {
      held = await readLoose(candidate)
    } catch (error) {
      if ((error as { code?: string } | null)?.code === UNREADABLE) continue
      throw error
    }
    if (held === null) await writeAtomic(candidate, text)
    if (held === null || held.replace(/\r\n/g, '\n') === norm) return candidate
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
    return (await readdir(dir)).filter((name) => /\.md$/i.test(name)).sort()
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
        } else if (item.isFile() && /\.md$/i.test(item.name)) md.push(item.name)
      }
      if (!rel || md.length === 0) continue
      const ignoreFiles = IGNORE_FILES.filter((file) => seen.some((item) => item.isFile() && item.name === file))
      if (ignoreFiles.length > 0) {
        const ignored = ignoreList((await Promise.all(ignoreFiles.map((file) => readLoose(`${base}/${rel}/${file}`).catch(() => '')))).join('\n'))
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
