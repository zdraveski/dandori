#!/usr/bin/env node
// dandori: the to-do list from a terminal, for the main Claude session.
// Talks to the plugin through `orca plugin dev request` (a development load), or through request files under
// ~/.dandori when Orca refuses that (an installed plugin, with its Agent CLI setting on). Prints plain lines, not JSON.
//
// note, needs, wait, block, unwait and unblock send only what they change (todos.amend): the plugin applies it to
// the task as it is then, so an edit made in the panel meanwhile stays.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLOCK, childrenOf, isLater, isoTime, nextStep, splitHead, stepAfter, stepOf, waitingWhy, WAIT } from './next.mjs'

/** The plugin key: Orca names a development plugin `local.<manifest id>`. */
export const DEFAULT_PLUGIN = 'local.dandori'

/** The key to talk to: $DANDORI_PLUGIN when set (e.g. local.dandori-dev), else the default. */
export const pluginKey = (env) => String(env.DANDORI_PLUGIN ?? '').trim() || DEFAULT_PLUGIN

/** How long one orca.exe request may run before dandori gives up with "Orca is not answering" (exit 2). */
export const TIMEOUT_MS = 30_000

/** How long a file request may wait for its answer (src/cli.ts CLI_TIMEOUT_MS). */
export const FILE_TIMEOUT_MS = 10_000

const USAGE = `usage: dandori <command>
  help                            this list
  list [--waiting] [--all] [+PROJECT]
                                  active tasks (or waiting ones, or all), of one project
  get REF                         one task with its notes
  next PARENT                     the step to work on: a doing one to resume, else the next to build
  claim REF [--reopen]            mark it as being worked on (--reopen: also a done one)
  done REF [--by NAME]            tick it; the next backlog sibling not waiting becomes ready
                                  (--by, else $DANDORI_BY: who ticked it, shown in Done today)
  add "text !prio #tag +Proj ^PARENT due:DATE repeat:RULE" [--by NAME]
  rename REF "title"              change its title
  checklist REF                   its checklist items, numbered
  check REF N                     tick checklist item N (never unticks)
  due REF DATE|none               set or clear the due date (YYYY-MM-DD, today, tomorrow, friday)
  repeat REF RULE|none            daily, weekly, monthly, yearly or a count such as 2w;
                                  done then creates the next one
  note REF "text"                 append an entry to the notes: one short, plain point
  needs REF "text"                "Needs you: text" in the notes, status review
  wait REF --for "text" [--until ISO | --no-until]
                                  it waits for someone (until a time); a block and an until stay
  unwait REF                      stop waiting for someone (a block stays)
  block REF --by REF2             it waits until REF2 is done
  unblock REF                     drop the block
  status                          one line per parent being built
exit: 0 ok, 1 bad ref or arguments, 2 Orca not answering, plugin not loaded or Agent CLI off,
      3 next: a step needs you (its "Needs you:" line is printed)`

/** `code`: `down` (Orca or the plugin unreachable, exit 2) or the plugin's request code. */
export class RequestError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

/** `down`, for a request that never reached the worker, so it is safe to send another way. */
const unsent = (message) => Object.assign(new RequestError(message, 'down'), { unsent: true })

/** A request function that runs orca.exe directly (no shell) and returns the handler's result. */
export function orcaRequest(plugin, orca, prefix = [], { timeout = TIMEOUT_MS } = {}) {
  return (name, data) =>
    new Promise((resolve, reject) => {
      const args = [...prefix, 'plugin', 'dev', 'request', plugin, name, '--data', JSON.stringify(data), '--json']
      try {
        execFile(orca, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout }, (error, stdout, stderr) => {
          if (error && error.code === 'ENOENT') return reject(unsent(`orca not found at ${orca} (set DANDORI_ORCA)`))
          if (error?.killed && error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            return reject(new RequestError(`Orca is not answering (no reply in ${timeout / 1000} s)`, 'down'))
          }
          let answer
          try {
            answer = JSON.parse(stdout)
          } catch {
            const why = String(stderr || stdout || error?.message || '').trim().split('\n')[0]
            return reject(new RequestError(`Orca is not answering${why ? `: ${why}` : ''}`, 'down'))
          }
          if (!answer || typeof answer !== 'object' || typeof answer.ok !== 'boolean') {
            return reject(new RequestError('Orca is not answering: unexpected response', 'down'))
          }
          if (answer.ok) return resolve(answer.result?.result)
          const e = answer.error ?? {}
          if (e.code === 'plugin_request_failed') {
            const code = e.data?.requestCode ?? 'request_failed'
            const message = String(e.message ?? '').replace(/^.*? answered \S+ with [\w-]+: /, '')
            return reject(new RequestError(message, code))
          }
          if (e.code === 'plugin_not_found') {
            return reject(unsent(`plugin ${plugin} is not loaded in Orca (set DANDORI_PLUGIN or run orca plugin dev load)`))
          }
          if (e.code === 'invalid_argument' && /installed plugin/i.test(e.message ?? '')) return reject(unsent(`Orca: ${e.message}`))
          reject(new RequestError(`Orca: ${e.message ?? e.code ?? 'no answer'}`, 'down'))
        })
      } catch (e) {
        reject(unsent(`could not run ${orca}: ${e instanceof Error ? e.message : String(e)}`))
      }
    })
}

const OFF = 'Orca is not running or Agent CLI is off in Settings'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits between tries at a rename another program (an antivirus reading the new file) holds up, mirroring src/cli.ts. */
const HELD_MS = [20, 50, 100, 200, 400, 800]
const HELD = ['EPERM', 'EACCES', 'EBUSY']

async function renameHeld(from, to, move = rename) {
  for (let i = 0; ; i++) {
    try {
      return await move(from, to)
    } catch (e) {
      if (i >= HELD_MS.length || !HELD.includes(e?.code)) throw e
      await sleep(HELD_MS[i])
    }
  }
}

/**
 * A request function over files (src/cli.ts is the worker's side). The request is written whole, then renamed into
 * place. One not answered in time is taken back, so it is never applied later; when the worker has already claimed
 * it, `grace` more is waited and the error says it may have been applied.
 */
export function fileRequest(home, { timeout = FILE_TIMEOUT_MS, poll = 25, grace = 20_000, rename: move = rename } = {}) {
  const off = () => Object.assign(new RequestError(OFF, 'down'), { off: true })
  return async (name, data) => {
    const id = (await readFile(join(home, '.dandori', 'cli.id'), 'utf8').catch(() => '')).trim()
    if (!/^[a-z0-9]{16}$/.test(id)) throw off()
    const stem = join(home, '.dandori', id, 'cli', randomBytes(8).toString('hex'))
    const request = `${stem}.req.json`
    let deadline = Date.now() + timeout
    try {
      await writeFile(`${stem}.req.tmp`, JSON.stringify({ name, data, expires: deadline }), { flag: 'wx', mode: 0o600 })
      await renameHeld(`${stem}.req.tmp`, request, move)
    } catch (e) {
      await rm(`${stem}.req.tmp`, { force: true }).catch(() => {})
      if (e.code === 'ENOENT') throw off()
      throw new RequestError(`could not write the request: ${e.message}`, 'down')
    }
    let claimed = false
    for (;;) {
      const text = await readFile(`${stem}.res.json`, 'utf8').catch(() => null)
      if (text !== null) {
        await rm(`${stem}.res.json`, { force: true }).catch(() => {})
        let answer
        try {
          answer = JSON.parse(text)
        } catch {
          answer = null
        }
        if (typeof answer?.ok !== 'boolean') throw new RequestError("Orca's answer could not be read; the change may have been applied", 'down')
        if (answer.ok) return answer.result
        throw new RequestError(String(answer.message), String(answer.code))
      }
      if (Date.now() >= deadline) {
        if (claimed) throw new RequestError('Orca did not answer in time; the change may have been applied', 'down')
        // Taking it back succeeds only while the worker has not claimed it: then it never will.
        const back = await renameHeld(request, `${stem}.req.tmp`, move).then(
          () => true,
          () => false
        )
        if (back) {
          await rm(`${stem}.req.tmp`, { force: true }).catch(() => {})
          throw off()
        }
        claimed = true
        deadline = Date.now() + grace
      }
      await sleep(poll)
    }
  }
}

/**
 * `primary`, until it fails in a way that proves the request never reached the worker; then `file`, for this request
 * and the rest of the command. A plugin the user `named` (DANDORI_PLUGIN) is never swapped for whichever install
 * the files point at: nothing proves they are the same one.
 */
export function withFileFallback(primary, file, { named = false } = {}) {
  let viaFile = false
  return async (name, data) => {
    if (viaFile) return file(name, data)
    let why
    try {
      return await primary(name, data)
    } catch (e) {
      if (!e.unsent || named) throw e
      why = e
    }
    viaFile = true
    try {
      return await file(name, data)
    } catch (e) {
      if (e.off) throw new RequestError(`${e.message} (${why.message})`, 'down')
      throw e
    }
  }
}

class UsageError extends Error {}

/** Printed text without the characters a terminal acts on (to-dos can come from a repo's files); line breaks and tabs stay. */
const printable = (text) => text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')

/** A plugin's answer with every title on one line, so none prints as a second to-do. */
const oneLineTitles = (answer) =>
  answer === undefined
    ? answer
    : JSON.parse(JSON.stringify(answer), (key, value) => (key === 'title' && typeof value === 'string' ? value.replace(/[\r\n\t\u2028\u2029]+/g, ' ') : value))

const ACTIVE = ['ready', 'doing', 'review']
const NEEDS = 'Needs you: '

/** The id of a recurring to-do's next occurrence: src/repeat.ts `nextId`, copied since plain node cannot load that file. */
function nextId(id, due) {
  const key = `${id}|${due ?? ''}`
  const fnv = (text) => {
    let hash = 0x811c9dc5
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0
    return hash.toString(16).padStart(8, '0')
  }
  return `r-${fnv(key)}${fnv([...key].reverse().join(''))}`
}

const hasHead = (t, prefix) => splitHead(t.notes).head.some((l) => l.startsWith(prefix))

/** Pulls `--name value` options out of `args`; the rest stay positional. */
function options(args, names) {
  const opts = {}
  const rest = []
  for (let i = 0; i < args.length; i++) {
    const name = args[i].startsWith('--') ? args[i].slice(2) : null
    if (name && names.includes(name)) {
      if (i + 1 >= args.length) throw new UsageError(`--${name} needs a value`)
      opts[name] = args[++i]
    } else rest.push(args[i])
  }
  return { opts, rest }
}

function exactly(args, n, what) {
  if (args.length !== n) throw new UsageError(`expected ${what}`)
  return args
}

/** Runs one command; returns the exit code. */
export async function run(argv, { request: send, env = {}, out: print, err: warn }) {
  const [command, ...args] = argv
  const request = async (name, data) => oneLineTitles(await send(name, data))
  const out = (text) => print(printable(text))
  const err = (text) => warn(printable(text))

  const resolve = async (ref) => {
    try {
      return await request('todos.get', { ref })
    } catch (e) {
      if (e instanceof RequestError && e.code === 'invalid_params' && /no to-do with ref/.test(e.message)) {
        throw new UsageError(`no task ${ref}`)
      }
      throw e
    }
  }
  const all = () => request('todos.list', { filter: 'all' })
  const update = (id, patch) => request('todos.update', { id, ...patch })
  const amend = (id, change) => request('todos.amend', { id, ...change })

  const lineOf = (t, list) => {
    const parent = t.parent ?? (t.parentId ? list?.find((p) => p.id === t.parentId) : null)
    return `${t.ref} ${t.status} ${t.priority ?? '-'} ${t.title}${parent ? ` (^${parent.ref})` : ''}${t.due ? ` due ${t.due}` : ''}${t.repeat ? ` repeat ${t.repeat}` : ''}`
  }
  const printFull = (t, list, lead = '') => {
    out(lead + lineOf(t, list))
    if (t.wait?.for) out(`${WAIT}${t.wait.for}`)
    if (t.wait?.by) out(`${BLOCK}${list?.find((x) => x.id === t.wait.by)?.ref ?? t.wait.by}`)
    if (t.wait?.until) out(`Until: ${t.wait.until}`)
    if (t.description?.trim()) out(`\n${t.description.trim()}`)
    if (t.notes?.trim()) out(`\nNotes:\n${t.notes.trim()}`)
  }

  try {
    switch (command) {
      case 'help':
      case '--help':
      case '-h':
        out(USAGE)
        return 0
      case 'list': {
        const { rest } = options(args, [])
        const waiting = rest.includes('--waiting')
        const every = rest.includes('--all')
        const others = rest.filter((a) => a !== '--waiting' && a !== '--all')
        const wanted = others.length === 1 && others[0].startsWith('+') ? others[0].slice(1) : null
        if (others.length && !wanted) throw new UsageError('list takes --waiting, --all and one +PROJECT')
        const list = await all()
        // A sub-issue with no project of its own is in its parent's.
        const projectOf = (t) => t.project ?? list.find((p) => p.id === t.parentId)?.project ?? null
        const mine = (t) => !wanted || projectOf(t)?.toLowerCase() === wanted.toLowerCase()
        if (!list.some(mine)) {
          const names = [...new Set(list.map(projectOf).filter(Boolean))].sort()
          if (wanted) throw new UsageError(`no to-dos in a project named ${wanted} (projects with to-dos: ${names.join(', ') || 'none'})`)
        }
        const shown = list.filter((t) => mine(t) && (waiting ? waitingWhy(t, list).length > 0 : every || ACTIVE.includes(t.status)))
        for (const t of shown) out(lineOf(t, list))
        return 0
      }
      case 'get': {
        const [ref] = exactly(args, 1, 'get REF')
        const t = await resolve(ref)
        printFull(t, t.wait?.by ? await all() : undefined)
        for (const c of t.children ?? []) out(`  ${c.ref} ${c.status} ${c.title}`)
        return 0
      }
      case 'next': {
        const [ref] = exactly(args, 1, 'next PARENT')
        const list = await all()
        // Only a ref the list does not have (moved, or wrong) needs a second request.
        const parent = list.find((t) => t.ref && t.ref === ref.trim().toUpperCase()) ?? (await resolve(ref))
        const kids = childrenOf(list, parent.id)
        // A leaf (a step, or a mistyped ref) must not read as a finished build.
        if (!kids.length) throw new UsageError(`${parent.ref} has no steps`)
        const { review, doing, free, skipped } = nextStep(kids, list)
        // A step waiting on the user stops the build: no other step is handed out.
        if (review.length) {
          for (const t of review) {
            out(`${NEEDS}${t.ref} ${t.title}`)
            const why = (t.notes ?? '').split('\n').filter((l) => l.startsWith(NEEDS)).at(-1)
            if (why) out(why)
          }
          return 3
        }
        if (doing) {
          printFull(doing, list, 'Resume: ')
          return 0
        }
        for (const s of skipped) out(s)
        if (!free) {
          out(skipped.length ? `Nothing to start under ${parent.ref}: the open steps are blocked.` : `Nothing left to start under ${parent.ref}.`)
          return 0
        }
        printFull(free, list)
        return 0
      }
      case 'claim': {
        const { rest } = options(args, [])
        const reopen = rest.includes('--reopen')
        const [ref] = exactly(
          rest.filter((a) => a !== '--reopen'),
          1,
          'claim REF [--reopen]'
        )
        const t = await resolve(ref)
        if (t.status === 'done' && !reopen) throw new UsageError(`${t.ref} is done; claim ${t.ref} --reopen to work on it again`)
        let claimed = null
        if (env.ORCA_WORKSPACE_ID && env.ORCA_TERMINAL_HANDLE) {
          try {
            claimed = await request('todos.claim', { id: t.id, workspace: env.ORCA_WORKSPACE_ID, terminal: env.ORCA_TERMINAL_HANDLE })
          } catch (e) {
            if (!(e instanceof RequestError && e.code === 'unknown_method')) throw e
          }
        }
        // todos.claim moves only backlog and ready to doing (model.ts linkSession); a reopened done task and a review step the user answered (Needs you) are moved here.
        if (!claimed || ['backlog', 'ready', 'review', 'done'].includes(claimed.status)) claimed = await update(t.id, { status: 'doing' })
        out(`Claimed ${claimed.ref} (${claimed.status}) ${claimed.title}`)
        return 0
      }
      case 'done': {
        if (args.length === 1 && (args[0].trim() === '--help' || args[0].trim() === '-h')) {
          out(USAGE)
          return 0
        }
        const { opts, rest } = options(args, ['by'])
        if (opts.by !== undefined && /^-/.test(opts.by.trim())) throw new UsageError('--by needs a name')
        if (rest.some((a) => a.trim() === '--help' || a.trim() === '-h')) {
          out(USAGE)
          return 0
        }
        const [ref] = exactly(rest, 1, 'done REF [--by NAME]')
        // Who ticked it: only a name given (--by) or set (DANDORI_BY), never a guess.
        const by = (opts.by ?? env.DANDORI_BY ?? '').trim()
        const t = await resolve(ref)
        // A retry on a step already done must not promote the next sibling while the previous one is still doing.
        if (t.status === 'done') {
          out(`Already done: ${t.ref} ${t.title}`)
          return 0
        }
        try {
          const ticked = await update(t.id, { status: 'done', ...(by ? { by } : {}) })
          if (ticked?.held) {
            out(`Not ticked: ${t.ref} still has unchecked checklist items, so it moved to review with a "Needs you:" line for the user. Finish and check off the items, or ask the user.`)
            return 0
          }
          if (ticked?.checking) {
            out(`Not ticked yet: ${t.ref} is ticked once its project’s check command passes, and the next step is then made ready; else it moves to review. Run \`dandori get ${t.ref}\` to see which.`)
            return 0
          }
        } catch (e) {
          // Orca may have written the tick and then answered garbled, or late.
          if (!(e instanceof RequestError && e.code === 'down')) throw e
          err(`dandori: ${e.message}`)
          err(`done may have been applied: run \`dandori get ${t.ref}\` and re-run \`done\` if still open`)
          return 2
        }
        out(`Done: ${t.ref} ${t.title}`)
        if (!t.parentId && !t.repeat) return 0
        const parentRef = t.parent?.ref ?? t.parentId
        try {
          const list = await all()
          // A recurring to-do leaves its next occurrence behind, under an id that comes from the ticked one.
          const againId = t.repeat ? nextId(t.id, t.due) : undefined
          const again = list.find((s) => s.id === againId && s.status !== 'done')
          if (again) out(`Next: ${lineOf(again, list)}`)
          if (!t.parentId) return 0
          const { free, skipped } = stepAfter(childrenOf(list, t.parentId), t.id, list, again?.id)
          for (const s of skipped) out(s)
          if (free?.status === 'ready') {
            out(`Already ready: ${free.ref} ${free.title}`)
            return 0
          }
          if (!free) {
            out(`No ${skipped.length ? 'unblocked ' : ''}backlog step left under ${t.parent?.ref ?? 'the parent'}.`)
            return 0
          }
          await update(free.id, { status: 'ready' })
          out(`Ready now: ${free.ref} ${free.title}`)
          return 0
        } catch (e) {
          // The tick is already in; only the step after it was not looked at or made ready.
          if (!(e instanceof RequestError && e.code === 'down')) throw e
          err(`dandori: ${e.message}`)
          err(t.parentId ? `${t.ref} is done, but the next step was not made ready: run \`dandori next ${parentRef}\`` : `${t.ref} is done; run \`dandori list\` to see the next one`)
          return 2
        }
      }
      case 'add': {
        if (args.length === 1 && (args[0].trim() === '--help' || args[0].trim() === '-h')) {
          out(USAGE)
          return 0
        }
        const { opts, rest } = options(args, ['by'])
        if (opts.by !== undefined && /^-/.test(opts.by.trim())) throw new UsageError('--by needs a name')
        const unknown = rest.find((a) => /^--[\w-]*$/.test(a.trim()))
        if (unknown) {
          const flag = unknown.trim()
          if (flag === '--help') {
            out(USAGE)
            return 0
          }
          throw new UsageError(`add has no ${flag} option; pass the to-do's text as one quoted string`)
        }
        const [text] = exactly(rest, 1, 'add "text !prio #tag +Proj ^PARENT" [--by NAME] as one quoted string')
        const by = (opts.by ?? env.DANDORI_BY ?? '').trim()
        // Same ^REF rule as parseQuickAdd (src/model.ts); the plugin parses the rest of the text.
        const sub = /(^|\s)\^[A-Za-z0-9]{1,6}-[1-9]\d*(?=\s|$)/.test(text)
        const added = await request('todos.add', { text, ...(sub ? { status: 'backlog' } : {}), ...(by ? { by } : {}) })
        // Saved already: a failed look-up of the parent's ref must not read as a failed add.
        const shown = added.parentId ? await resolve(added.ref).catch(() => added) : added
        out(lineOf(shown))
        return 0
      }
      case 'rename': {
        const [ref, text] = exactly(args, 2, 'rename REF "title"')
        const title = text.replace(/\s+/g, ' ').trim()
        if (!title) throw new UsageError('rename needs a title')
        const t = await resolve(ref)
        const set = await update(t.id, { title })
        out(lineOf({ ...set, parent: t.parent }))
        return 0
      }
      case 'checklist': {
        const [ref] = exactly(args, 1, 'checklist REF')
        const t = await resolve(ref)
        const items = t.checklist ?? []
        if (!items.length) out(`${t.ref} has no checklist.`)
        for (const [i, item] of items.entries()) out(`${i + 1}. [${item.done ? 'x' : ' '}] ${item.text}`)
        return 0
      }
      case 'check': {
        const [ref, number] = exactly(args, 2, 'check REF N')
        const t = await resolve(ref)
        const items = t.checklist ?? []
        const n = Number(number)
        const item = items[n - 1]
        if (!item) throw new UsageError(`no checklist item ${number}: ${t.ref} has ${items.length}`)
        if (item.done) {
          out(`Item ${n} on ${t.ref} is checked already: ${item.text}`)
          return 0
        }
        await amend(t.id, { check: n, text: item.text })
        out(`Checked ${n} on ${t.ref}: ${item.text}`)
        return 0
      }
      case 'due': {
        const [ref, date] = exactly(args, 2, 'due REF YYYY-MM-DD|today|tomorrow|WEEKDAY|none')
        const t = await resolve(ref)
        const set = await update(t.id, { due: date === 'none' ? null : date })
        out(lineOf({ ...set, parent: t.parent }))
        return 0
      }
      case 'repeat': {
        const [ref, rule] = exactly(args, 2, 'repeat REF daily|weekly|monthly|yearly|2w|none')
        const t = await resolve(ref)
        const set = await update(t.id, { repeat: rule === 'none' ? null : rule })
        out(lineOf({ ...set, parent: t.parent }))
        return 0
      }
      case 'note': {
        const [ref, text] = exactly(args, 2, 'note REF "text"')
        const t = await resolve(ref)
        if (!text.trim()) throw new UsageError('note needs text')
        await amend(t.id, { append: text })
        out(`Noted on ${t.ref}.`)
        return 0
      }
      case 'needs': {
        const [ref, why] = exactly(args, 2, 'needs REF "what the user must do"')
        if (!why.trim()) throw new UsageError('needs needs text')
        const t = await resolve(ref)
        if (t.status === 'done') throw new UsageError(`${t.ref} is done; claim ${t.ref} --reopen to work on it again`)
        const line = `${NEEDS}${why}`
        await amend(t.id, { append: line, status: 'review' })
        out(`${t.ref} in review. ${line}`)
        return 0
      }
      case 'wait': {
        const { opts, rest: given } = options(args, ['for', 'until'])
        const noUntil = given.includes('--no-until')
        const [ref] = exactly(
          given.filter((a) => a !== '--no-until'),
          1,
          'wait REF --for "text" [--until ISO | --no-until]'
        )
        if (!opts.for?.trim()) throw new UsageError('wait needs --for "text"')
        if (noUntil && opts.until !== undefined) throw new UsageError('pass --until or --no-until, not both')
        const until = opts.until === undefined ? null : isoTime(opts.until)
        if (opts.until !== undefined && until === null) {
          throw new UsageError(`--until must be an ISO date or date-time, such as 2026-12-20 or 2026-12-20T09:00:00Z, not ${opts.until}`)
        }
        const t = await resolve(ref)
        // A date alone goes as its local midnight, so the worker cannot read it as UTC; a date and time goes as given.
        const sent = opts.until?.trim().length === 10 ? until : opts.until?.trim()
        // Only --until replaces an until already set; --no-until drops it.
        const wait = { for: opts.for.trim(), ...(sent ? { until: sent } : noUntil ? { until: null } : {}) }
        const set = await amend(t.id, { wait })
        out(`${t.ref} waits for ${set.wait?.for ?? wait.for}${set.wait?.until ? ` until ${set.wait.until}` : ''}`)
        return 0
      }
      case 'block': {
        const { opts, rest } = options(args, ['by'])
        const [ref] = exactly(rest, 1, 'block REF --by REF2')
        if (!opts.by?.trim()) throw new UsageError('block needs --by REF2')
        const t = await resolve(ref)
        const by = await resolve(opts.by.trim())
        await amend(t.id, { wait: { by: by.id } })
        out(`${t.ref} blocked by ${by.ref}`)
        return 0
      }
      case 'unwait':
      case 'unblock': {
        const prefix = command === 'unwait' ? WAIT : BLOCK
        const [ref] = exactly(args, 1, `${command} REF`)
        const t = await resolve(ref)
        const parts = command === 'unwait' ? ['for', 'until'] : ['by']
        if (!parts.some((part) => t.wait?.[part]) && !hasHead(t, prefix)) {
          out(`${t.ref} has no ${prefix.trim()} line.`)
          return 0
        }
        await amend(t.id, { wait: Object.fromEntries(parts.map((part) => [part, null])) })
        out(command === 'unwait' ? `${t.ref} no longer waits for anyone.` : `${t.ref} is no longer blocked.`)
        return 0
      }
      case 'status': {
        exactly(args, 0, 'status with no arguments')
        const list = await all()
        for (const p of list) {
          const kids = childrenOf(list, p.id)
          const current = kids.find((t) => t.status === 'review') ?? kids.find((t) => t.status === 'doing') ?? kids.find((t) => t.status === 'ready' && !isLater(t))
          if (!current) continue
          // "of n" counts the "Step n" children; the open ones without a number are named at the end.
          const numbered = kids.filter((t) => stepOf(t) !== Infinity)
          const counted = numbered.length ? numbered : kids
          const extra = numbered.length ? kids.filter((t) => stepOf(t) === Infinity && t.status !== 'done' && t !== current) : []
          const also = extra.length ? `; also ${extra.map((t) => t.ref).join(', ')} (no step number)` : ''
          const k = counted.indexOf(current) + 1
          if (current.status === 'review') {
            const where = k ? ` at step ${k} of ${counted.length}` : ' (no step number)'
            out(`Todo: ${p.ref} needs you${where}: ${current.ref} ${current.title}${also}`)
            continue
          }
          const stuck = current.status === 'ready' && waitingWhy(current, list).length > 0
          const anyOpen = kids.some((t) => (t !== current || stuck) && !isLater(t) && (t.status === 'ready' || t.status === 'backlog'))
          const next = current.status === 'ready' ? nextStep(kids, list).free : stepAfter(kids, current.id, list).free
          const state = p.status === 'doing' ? 'running' : p.status
          const where = k ? `, step ${k} of ${counted.length}` : ` ${current.ref} (no step number), ${counted.length} steps`
          out(`Todo: ${p.ref} ${state}${where}, ${next ? `next ${next.ref} ${next.title}` : anyOpen ? 'no step free to start' : 'last step'}${also}`)
        }
        return 0
      }
      default:
        throw new UsageError(command ? `unknown command ${command}` : 'no command')
    }
  } catch (e) {
    if (e instanceof UsageError) {
      err(`dandori: ${e.message}`)
      if (/^(unknown command|no command)/.test(e.message)) err(USAGE)
      return 1
    }
    if (e instanceof RequestError) {
      err(`dandori: ${e.message}`)
      return e.code === 'down' ? 2 : 1
    }
    throw e
  }
}

/**
 * The orca CLI to run: $DANDORI_ORCA, else Orca's per-user install on Windows, else `orca` on the PATH. On Linux bare
 * `orca` is normally the GNOME screen reader, so there it is $ORCA_CLI_COMMAND, else `orca-ide`.
 */
export const orcaBinary = (env, platform = process.platform) =>
  env.DANDORI_ORCA ||
  (platform === 'win32'
    ? `${env.LOCALAPPDATA ?? ''}/Programs/orca/resources/bin/orca.exe`
    : platform === 'linux'
      ? env.ORCA_CLI_COMMAND || 'orca-ide'
      : 'orca')

/** Runs dandori against the live Orca; ~/.claude/bin/dandori.mjs calls this, so the repo file is the one that runs. */
export async function main(argv = process.argv.slice(2), env = process.env) {
  const orca = orcaBinary(env)
  const named = Boolean(String(env.DANDORI_PLUGIN ?? '').trim())
  const request = withFileFallback(orcaRequest(pluginKey(env), orca), fileRequest(homedir()), { named })
  try {
    process.exitCode = await run(argv, { request, env, out: (s) => console.log(s), err: (s) => console.error(s) })
  } catch (e) {
    console.error(`dandori: ${e?.stack ?? e}`)
    process.exitCode = 1
  }
}

const isMain = (() => {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()

if (isMain) main()
