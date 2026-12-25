// The agent CLI's file channel: `bin/dandori.mjs` writes a request into this install's `~/.dandori/<id>/cli/`, the
// worker answers it with a file beside it. This is how the CLI reaches an installed plugin, which
// `orca plugin dev request` refuses. Request files are untrusted: regular files only, a size cap, a strict name,
// a cap per pass, only the requests and fields the CLI sends.
import { lstat, mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'

/** How long the CLI waits for an answer (bin/dandori.mjs FILE_TIMEOUT_MS); a request that says it may wait longer is dropped. */
export const CLI_TIMEOUT_MS = 10_000
/** A bigger request is dropped unread. The largest the CLI sends is a to-do's notes. */
export const CLI_REQUEST_MAX = 256 * 1024
/** The most requests taken in one pass; the rest wait for the next. */
export const CLI_PER_PASS = 20
/** A file left behind (an unread answer, a claim a stopped worker never finished) is removed after this long. */
export const CLI_KEEP_MS = 60_000

const forward = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')
/** Install `id`'s request folder. */
export const cliDirOf = (home: string, id: string): string => `${forward(home)}/.dandori/${id}/cli`
/** The file that tells the CLI which install to talk to: the last one that turned the channel on. */
export const cliPointerOf = (home: string): string => `${forward(home)}/.dandori/cli.id`

const REQUEST = /^[0-9a-f]{16}\.req\.json$/
const LEFTOVER = /^[0-9a-f]{16}\.(run|req\.tmp|res\.tmp|res\.json)$/

type Data = Record<string, unknown>
/** Each request the CLI makes, with the only fields it sends and, where a field's values are fewer than the handler takes, those. */
const ALLOWED: Record<string, Record<string, readonly string[] | null>> = {
  'todos.list': { filter: ['all'] },
  'todos.get': { ref: null },
  'todos.add': { text: null, status: ['backlog'], by: null },
  'todos.update': { id: null, title: null, status: ['ready', 'doing', 'review', 'done'], by: null, due: null, repeat: null, notes: null, wait: null },
  'todos.claim': { id: null, workspace: null, terminal: null },
  'todos.amend': { id: null, append: null, status: ['review'], wait: null, check: null, text: null }
}

const refusal = (code: string, message: string): Error => Object.assign(new Error(message), { code })

/** Throws unless `name` with `data` is something the CLI sends. */
export function checkCliRequest(name: string, data: unknown): void {
  if (!Object.hasOwn(ALLOWED, name)) throw refusal('unknown_method', `the CLI cannot call ${name.slice(0, 60)}`)
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw refusal('invalid_params', 'data must be an object')
  const fields = ALLOWED[name]
  for (const [key, value] of Object.entries(data as Data)) {
    const values = Object.hasOwn(fields, key) ? fields[key] : undefined
    if (values === undefined) throw refusal('invalid_params', `the CLI does not send ${key.slice(0, 60)} to ${name}`)
    if (values !== null && !values.includes(value as string)) throw refusal('invalid_params', `${key} must be one of ${values.join(', ')}`)
  }
}

/** The request files waiting (regular files with a request's name; a link or a folder is never one) and the other files of ours. Null when there is no folder. */
export async function waiting(dir: string): Promise<{ requests: string[]; leftovers: string[] } | null> {
  const entries = await readdir(dir, { withFileTypes: true }).catch((error: unknown) => {
    if ((error as { code?: unknown } | null)?.code === 'ENOENT') return null
    throw error
  })
  if (!entries) return null
  const files = entries.filter((e) => e.isFile()).map((e) => e.name)
  return { requests: files.filter((n) => REQUEST.test(n)).slice(0, CLI_PER_PASS), leftovers: files.filter((n) => LEFTOVER.test(n)) }
}

/** The text of a regular file of at most CLI_REQUEST_MAX bytes, else null. */
async function readRequest(path: string): Promise<string | null> {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.size > CLI_REQUEST_MAX) return null
  const file = await open(path, 'r')
  try {
    const buffer = new Uint8Array(CLI_REQUEST_MAX + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, length)
      if (bytesRead === 0) break
      length += bytesRead
    }
    return length > CLI_REQUEST_MAX ? null : new TextDecoder().decode(buffer.subarray(0, length))
  } finally {
    await file.close()
  }
}

const dropped = (why: string): Error => refusal('not_applied', `not applied: ${why}`)

/** The request in `text` (null: too large) when it is one and its time has not run out, else throws why it is dropped. */
function parseRequest(text: string | null, now: number): { name: string; data: unknown } {
  if (text === null) throw dropped('the request is too large')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    value = null
  }
  const { name, data, expires } = (value ?? {}) as Data
  if (typeof name !== 'string' || typeof expires !== 'number') throw dropped('Dandori could not read the request')
  if (expires <= now || expires > now + CLI_TIMEOUT_MS + 1000) throw dropped("the request's time had run out, or was set too far ahead")
  return { name, data }
}

/** The file call an answer is put in place with; tests swap it for a failing one. */
export const cliFiles = { rename }

/** Waits between tries at a rename another program (an antivirus reading the new file) holds up. */
const HELD_MS = [20, 50, 100, 200, 400, 800]
const HELD = ['EPERM', 'EACCES', 'EBUSY']

async function putInPlace(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      return await cliFiles.rename(from, to)
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code
      if (i >= HELD_MS.length || !HELD.includes(code as string)) throw error
      await new Promise((resolve) => setTimeout(resolve, HELD_MS[i]))
    }
  }
}

/**
 * Takes each of `names` once: renamed to `.run` before it is read, so a request the CLI took back is not run, and a
 * claimed one is never run twice, also after a restart. `handle` answers it; its refusal, or why it was dropped, goes
 * back with its code. A request that fails (its answer cannot be written) does not stop the rest; the first such
 * failure is thrown after them.
 */
export async function serveRequests(dir: string, names: readonly string[], handle: (name: string, data: unknown) => Promise<unknown>): Promise<void> {
  let failure: { error: unknown } | undefined
  for (const file of names) {
    const stem = file.slice(0, 16)
    const claimed = `${dir}/${stem}.run`
    try {
      await rename(`${dir}/${file}`, claimed)
    } catch {
      continue // taken back, or held by another program: the next pass sees what is left
    }
    try {
      let answer: Data
      try {
        const request = parseRequest(await readRequest(claimed), Date.now())
        checkCliRequest(request.name, request.data)
        answer = { ok: true, result: (await handle(request.name, request.data)) ?? null }
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code
        answer = { ok: false, code: typeof code === 'string' ? code : 'request_failed', message: error instanceof Error ? error.message : 'failed' }
      }
      // `wx`: never through a link someone left under that name. A rename replaces a link; it does not follow it.
      await writeFile(`${dir}/${stem}.res.tmp`, JSON.stringify(answer), { flag: 'wx', mode: 0o600 })
      await putInPlace(`${dir}/${stem}.res.tmp`, `${dir}/${stem}.res.json`)
    } catch (error) {
      failure ??= { error }
    } finally {
      await rm(claimed, { force: true }).catch((error: unknown) => {
        failure ??= { error }
      })
    }
  }
  if (failure) throw failure.error
}

/** Removes the `names` older than CLI_KEEP_MS. */
export async function sweep(dir: string, names: readonly string[], now: number): Promise<void> {
  for (const name of names) {
    const path = `${dir}/${name}`
    const stat = await lstat(path).catch(() => null)
    if (stat && now - stat.mtimeMs > CLI_KEEP_MS) await rm(path, { force: true })
  }
}

/** Makes the request folder, for this user only. */
export async function makeCliDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (!(await lstat(dir)).isDirectory()) throw new Error('the request folder is not a plain folder')
}

/** Points the CLI at install `id`. */
export async function writePointer(home: string, id: string): Promise<void> {
  const path = cliPointerOf(home)
  const temp = `${path}.${id}.tmp`
  await rm(temp, { force: true })
  await writeFile(temp, id, { flag: 'wx', mode: 0o600 })
  try {
    await putInPlace(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

/** Removes the pointer when it names `id`; another install's stays. */
export async function removePointer(home: string, id: string): Promise<void> {
  const path = cliPointerOf(home)
  const stat = await lstat(path).catch(() => null)
  if (!stat?.isFile() || stat.size > 100) return
  if ((await readFile(path, 'utf8')).trim() === id) await rm(path, { force: true })
}
