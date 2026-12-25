#!/usr/bin/env node
// move-storage: copies a plugin's own storage from one plugin key to another, for the Dandori rename.
// Orca keeps each plugin's storage (`storage:own`) in <plugins-data>/<plugin key>/storage.json, one JSON
// object of keys; the to-dos are its `todos` array. <plugins-data> is %APPDATA%\orca\plugins-data on Windows,
// ~/Library/Application Support/orca/plugins-data on macOS, ~/.config/orca/plugins-data on Linux.
//
//   node scripts/move-storage.mjs                 dry run: what it would copy, and the to-do count on both sides
//   node scripts/move-storage.mjs --apply         copy local.todo-kanso to local.dandori, then verify
//   options: --root DIR (the plugins-data folder), --from KEY, --to KEY, --force (overwrite a target with data)
//
// It never deletes or changes the source. Run it while neither plugin writes: unload both keys in Orca first.
// On Orca's own plugins-data it asks Orca (`orca plugin list --json`) and refuses while either key is loaded.
// Before it overwrites anything in the target folder it saves the target's files to
// <plugins-data>/../move-storage-backup/<to key>-<date>-<time>. If the verify fails it puts the target back as it was.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { orcaBinary } from '../bin/dandori.mjs'

export const FROM = 'local.todo-kanso'
export const TO = 'local.dandori'
const STORAGE = 'storage.json'
const BACKUP = 'move-storage-backup'
const TMP = '.move-storage.tmp'

/** Orca's plugins-data folder, or null when the environment does not say where. */
export function defaultRoot(env, platform = process.platform) {
  const base =
    env.APPDATA ||
    (platform === 'darwin' && env.HOME && join(env.HOME, 'Library', 'Application Support')) ||
    (platform === 'linux' && (env.XDG_CONFIG_HOME || (env.HOME && join(env.HOME, '.config'))))
  return base ? join(base, 'orca', 'plugins-data') : null
}

/** The plugin keys Orca lists (`orca plugin list --json`, read-only); throws when Orca does not answer. */
export function orcaPlugins(env) {
  const orca = orcaBinary(env)
  let stdout
  try {
    stdout = execFileSync(orca, ['plugin', 'list', '--json'], { encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`orca not found at ${orca} (set DANDORI_ORCA)`)
    stdout = e.stdout // a failed command still prints its JSON answer
    if (!stdout) throw new Error(String(e.stderr || e.message).trim().split('\n')[0])
  }
  const answer = JSON.parse(stdout)
  if (!answer.ok) throw new Error(String(answer.error?.message ?? answer.error?.code ?? 'no answer'))
  return (answer.result?.plugins ?? []).map((p) => p.pluginKey)
}

const pad = (n) => String(n).padStart(2, '0')
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

/** A new folder at `base`, or `base-2`, `base-3`... when it is taken: a backup never overwrites an older one. */
function freshDir(base) {
  let dir = base
  for (let i = 2; existsSync(dir); i++) dir = `${base}-${i}`
  mkdirSync(dir, { recursive: true })
  return dir
}

class Stop extends Error {}

const samePath = (a, b, platform) => {
  const x = resolve(a)
  const y = resolve(b)
  return platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y
}

const RENAME_HELD = ['EPERM', 'EACCES', 'EBUSY']
const RENAME_BACKOFF = [20, 50, 100, 200]
const waitLock = new Int32Array(new SharedArrayBuffer(4))

function renameWithRetry(from, to, platform) {
  for (let i = 0; ; i++) {
    try {
      return renameSync(from, to)
    } catch (e) {
      if (platform !== 'win32' || i >= RENAME_BACKOFF.length || !RENAME_HELD.includes(e?.code)) throw e
      Atomics.wait(waitLock, 0, 0, RENAME_BACKOFF[i])
    }
  }
}

function parse(args, env, platform) {
  const o = { root: defaultRoot(env, platform), from: FROM, to: TO, apply: false, force: false }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--apply') o.apply = true
    else if (a === '--dry-run') o.apply = false
    else if (a === '--force') o.force = true
    else if (a === '--root' || a === '--from' || a === '--to') {
      const v = args[++i]
      if (!v) throw new Stop(`${a} needs a value`)
      o[a.slice(2)] = v
    } else throw new Stop(`unknown option ${a}`)
  }
  if (!o.root) throw new Stop('no plugins-data folder: pass --root DIR')
  o.root = resolve(o.root)
  if (o.from === o.to || samePath(join(o.root, o.from), join(o.root, o.to), platform)) throw new Stop('--from and --to are the same key')
  return o
}

/** The files in a plugin's storage folder (top level; Orca writes only storage.json there). */
const filesIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((n) => statSync(join(dir, n)).isFile()).sort() : [])

/** The storage object at `dir`, or null when there is none; throws Stop when it does not parse. */
function readStore(dir) {
  const file = join(dir, STORAGE)
  if (!existsSync(file)) return null
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'))
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not a JSON object')
    return v
  } catch (e) {
    throw new Stop(`cannot read ${file}: ${e.message}`)
  }
}

/** The stored to-dos; a list past Orca's limit for one value is in parts (src/store.ts), and a part that is missing counts as empty. */
const todosOf = (store) => {
  const list = store?.todos
  if (Array.isArray(list)) return list
  if (list?.chunked !== 1) return []
  return Array.from({ length: list.parts }, (_, i) => store[`todos.${list.gen}.${i}`] ?? []).flat()
}
const hasData = (store) => Boolean(store && Object.keys(store).length)
const count = (n) => `${n} to-do${n === 1 ? '' : 's'}`
const describe = (key, store) =>
  store === null ? `${key}: none (no storage yet)` : `${key}: ${count(todosOf(store).length)}, ${Object.keys(store).length} keys`

const sameBytes = (a, b) => readFileSync(a).equals(readFileSync(b))

/** Keys of `from`/`to` that Orca still has loaded, as refusals; asks only when `root` is Orca's own plugins-data. */
function loadedProblems(o, env, plugins, out, platform) {
  const own = defaultRoot(env, platform)
  if (!own || !samePath(own, o.root, platform)) {
    out(`${o.root} is not Orca's plugins-data; not asking Orca which plugins are loaded`)
    return []
  }
  let keys
  try {
    keys = plugins(env)
  } catch (e) {
    out(`orca: could not ask which plugins are loaded (${e.message}); make sure neither ${o.from} nor ${o.to} is loaded (orca plugin list)`)
    return []
  }
  const loaded = [o.from, o.to].filter((k) => keys.includes(k))
  if (!loaded.length) out(`orca: neither ${o.from} nor ${o.to} is loaded`)
  return loaded.map((k) => `${k} is loaded in Orca and can still write to its storage; unload it first: orca plugin dev unload ${k} (then orca plugin list has no ${k} line)`)
}

/** After a failed copy: the target folder as it was before this run; returns what to tell the user. */
function putBack({ to, dst, files, kept, saved, existed, platform }) {
  try {
    for (const name of files) {
      rmSync(join(dst, `${name}${TMP}`), { force: true })
      const prior = kept.find((k) => (platform === 'win32' ? k.toLowerCase() === name.toLowerCase() : k === name))
      if (prior) {
        const tmp = join(dst, `${prior}${TMP}`)
        try {
          copyFileSync(join(saved, prior), tmp)
          renameWithRetry(tmp, join(dst, prior), platform)
        } catch (err) {
          rmSync(tmp, { force: true })
          throw err
        }
        if (prior !== name) {
          const a = statSync(join(dst, prior), { throwIfNoEntry: false })
          const b = statSync(join(dst, name), { throwIfNoEntry: false })
          if (a && b && (a.dev !== b.dev || a.ino !== b.ino)) rmSync(join(dst, name), { force: true })
        }
      } else rmSync(join(dst, name), { force: true })
    }
    if (!existed) rmdirSync(dst) // the empty folder this run made
    const also = saved ? `; its files from before the move are also in ${saved}` : ''
    return `${to} is back as it was${also}. Check that neither key is loaded (orca plugin list), then run the dry run again.`
  } catch (e) {
    const fix = saved ? `copy every file in ${saved} back into ${dst}` : `delete ${files.join(', ')} in ${dst}; ${to} had none of them before`
    return `could not put ${to} back (${e.message}): ${fix}.`
  }
}

/** `plugins` and `copyFile` stand in for Orca's plugin list and the file copy in tests. */
export function run(args, { out, err, env, plugins = orcaPlugins, copyFile = copyFileSync, now = () => new Date(), platform = process.platform }) {
  try {
    const o = parse(args, env, platform)
    const src = join(o.root, o.from)
    const dst = join(o.root, o.to)
    const source = readStore(src)
    if (source === null) throw new Stop(`no storage at ${join(src, STORAGE)}`)
    const target = readStore(dst)
    const files = filesIn(src)
    const kept = filesIn(dst)
    const backups = join(dirname(o.root), BACKUP)
    out(`${o.apply ? 'apply' : 'dry run (pass --apply to copy)'}: ${src} -> ${dst}`)
    out(describe(o.from, source))
    out(describe(o.to, target))
    out(`files: ${files.join(', ')}`)
    const problems = loadedProblems(o, env, plugins, out, platform)
    if (hasData(target) && !o.force) {
      problems.push(`${o.to} already has data (${count(todosOf(target).length)}); pass --force to overwrite it (its files are saved first to ${backups})`)
    }
    if (problems.length) {
      if (o.apply) throw new Stop(problems.join('\n'))
      for (const p of problems) out(`would refuse: ${p}`)
      return 0
    }
    if (!o.apply) {
      if (kept.length) out(`would save ${o.to}'s files (${kept.join(', ')}) to a dated folder in ${backups}`)
      out(`would copy ${files.length} file${files.length === 1 ? '' : 's'}; ${o.from} stays as it is`)
      return 0
    }
    let saved = null
    if (kept.length) {
      saved = freshDir(join(backups, `${o.to}-${stamp(now())}`))
      for (const name of kept) {
        copyFileSync(join(dst, name), join(saved, name))
        if (!sameBytes(join(dst, name), join(saved, name))) throw new Stop(`could not save ${join(dst, name)} to ${saved}; nothing copied`)
      }
      out(`saved ${o.to}'s files (${kept.join(', ')}) to ${saved}`)
    }
    const existed = existsSync(dst)
    mkdirSync(dst, { recursive: true })
    try {
      for (const name of files) {
        const tmp = join(dst, `${name}${TMP}`)
        copyFile(join(src, name), tmp)
        renameWithRetry(tmp, join(dst, name), platform)
      }
      // Verify: the copy matches the source byte for byte, and holds the same to-do ids.
      for (const name of files) {
        if (!sameBytes(join(src, name), join(dst, name))) {
          throw new Stop(`verify failed: ${name} differs from the source (did the list change while copying?)`)
        }
      }
      const ids = (s) => todosOf(s).map((t) => String(t?.id)).sort()
      const a = ids(readStore(src))
      const b = ids(readStore(dst))
      if (a.length !== b.length || a.some((id, i) => id !== b[i])) throw new Stop('verify failed: the to-do ids differ')
      out(`copied; verified: ${count(b.length)}, same ids; ${o.from} kept`)
      return 0
    } catch (e) {
      const why = e instanceof Stop ? e.message : `copy failed: ${e.message}`
      throw new Stop(`${why}\n${putBack({ to: o.to, dst, files, kept, saved, existed, platform })}`)
    }
  } catch (e) {
    if (e instanceof Stop) {
      err(`move-storage: ${e.message}`)
      return 1
    }
    throw e
  }
}

const isMain = (() => {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()

if (isMain) process.exitCode = run(process.argv.slice(2), { out: (s) => console.log(s), err: (s) => console.error(s), env: process.env })
