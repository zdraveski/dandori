// Which step of a parent to-do comes next: the one rule `dandori next` (dandori.mjs) and Run steps (src/run.ts)
// share. Plain JavaScript with no import, so the CLI, which plain node runs, and the worker can both load it.

export const WAIT = 'Waits for: '
export const BLOCK = 'Blocked by: '

/** Copy of ISO_TIME in src/model.ts: a date, or a date and time with an optional zone; nothing before or after. */
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/

/**
 * Copy of isoTime in src/model.ts: matches ISO_TIME, is a real day and parses; the ISO string, else null.
 * A date alone is local midnight (Date.parse would read it as UTC midnight).
 */
export function isoTime(text) {
  const t = text.trim()
  const m = ISO_TIME.exec(t)
  if (!m) return null
  const year = Number(m[1])
  if (year < 1000) return null
  const day = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3])))
  if (day.getUTCMonth() !== Number(m[2]) - 1 || day.getUTCDate() !== Number(m[3])) return null
  if (t.length === 10) return new Date(year, Number(m[2]) - 1, Number(m[3])).toISOString()
  const hour = Number(t.slice(11, 13))
  const minute = Number(t.slice(14, 16))
  if (hour > 23 || minute > 59) return null
  const ms = Date.parse(t)
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

/** The "Step n" number in its title, else Infinity. */
export const stepOf = (t) => {
  const m = /\bstep\s+(\d+)\b/i.exec(t.title)
  return m ? Number(m[1]) : Infinity
}
/** Children by their "Step n" number, the rest after them by createdAt. */
export const childrenOf = (all, parentId) =>
  all.filter((t) => t.parentId === parentId).sort((a, b) => (stepOf(a) === stepOf(b) ? a.createdAt - b.createdAt : stepOf(a) - stepOf(b)))

const isHead = (line) => line.startsWith(WAIT) || line.startsWith(BLOCK)

/** Splits notes into the "Waits for:" / "Blocked by:" lines at the top and the rest. */
export function splitHead(notes) {
  const lines = notes ? notes.split('\n') : []
  let n = 0
  while (n < lines.length && isHead(lines[n])) n++
  return { head: lines.slice(0, n), body: lines.slice(n) }
}

/**
 * Why `t` waits, one line per reason, or [] when it does not: an open blocker (wait.by, else an old "Blocked by:" line),
 * someone or something (wait.for, else an old "Waits for:" line), or an until still ahead. `list --waiting`, `next`,
 * `done` and Run steps all use this, so they agree.
 */
export function waitingWhy(t, list, now = Date.now()) {
  if (t.status === 'done') return []
  const why = []
  const blocked = blockedWhy(t, list)
  if (blocked) why.push(blocked)
  const waitsFor = t.wait?.for ?? splitHead(t.notes).head.find((l) => l.startsWith(WAIT))?.slice(WAIT.length).trim()
  if (waitsFor) why.push(`${WAIT}${waitsFor}`)
  if (t.wait?.until && !(Date.parse(isoTime(t.wait.until) ?? t.wait.until) <= now)) why.push(`Until: ${t.wait.until}`)
  return why
}

/** Why `t` cannot start yet (its wait.by task, else its old "Blocked by:" task, is not done), or null. */
function blockedWhy(t, list) {
  if (t.wait?.by) {
    // A blocker gone from the list no longer blocks; the plugin drops it on its next save.
    const by = list.find((x) => x.id === t.wait.by)
    return by && by.status !== 'done' ? `${BLOCK}${by.ref} (${by.status})` : null
  }
  const ref = splitHead(t.notes).head.find((l) => l.startsWith(BLOCK))?.slice(BLOCK.length).trim().split(/\s+/)[0]
  if (!ref) return null
  const by = list.find((x) => x.ref.toLowerCase() === ref.toLowerCase())
  return by?.status === 'done' ? null : `${BLOCK}${ref} (${by ? by.status : 'not found'})`
}

/**
 * Whether `t` is the next occurrence of a recurring to-do (its id starts `r-`, src/repeat.ts `nextId`) with its date
 * still ahead: it is for that date, so it is not handed out as a step.
 */
export function isLater(t, now = Date.now()) {
  if (!t.repeat || !t.due || !t.id.startsWith('r-')) return false
  const d = new Date(now)
  const two = (n) => String(n).padStart(2, '0')
  return t.due > `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** The first of `candidates` not waiting, and one "Skipped" line for each waiting one before it. */
export function firstFree(candidates, list) {
  const skipped = []
  for (const t of candidates) {
    if (isLater(t)) continue
    const why = waitingWhy(t, list)
    if (!why.length) return { free: t, skipped }
    skipped.push(`Skipped ${t.ref}: ${why.join('; ')}`)
  }
  return { free: null, skipped }
}

/**
 * The step to work on among `kids` (childrenOf): while any is In review (it waits on the user) those, in `review`, and
 * no other; else the one in progress, in `doing`; else the first ready one, then the first backlog one, not waiting, in
 * `free` (null: none), with a "Skipped" line in `skipped` for each waiting one passed over.
 */
export function nextStep(kids, list) {
  const review = kids.filter((t) => t.status === 'review')
  const doing = kids.find((t) => t.status === 'doing') ?? null
  if (review.length || doing) return { review, doing, free: null, skipped: [] }
  const candidates = [...kids.filter((t) => t.status === 'ready'), ...kids.filter((t) => t.status === 'backlog')]
  return { review, doing, ...firstFree(candidates, list) }
}

/**
 * The step that follows `doneId`, just ticked, among `kids` (childrenOf): a ready one that is not waiting is already
 * next; else the first backlog one after it, in step order, and an earlier one only if none after is left. A step in
 * progress or In review holds nothing back. `againId` is the ticked one's next occurrence, if it recurs: that is ready
 * for its date, not as the next step. `dandori done` and the worker, after a check, both use this.
 */
export function stepAfter(kids, doneId, list, againId) {
  const at = kids.findIndex((t) => t.id === doneId)
  const ready = kids.filter((t) => t.id !== doneId && t.id !== againId && t.status === 'ready')
  const order = [...kids.slice(at + 1), ...kids.slice(0, Math.max(at, 0))].filter((t) => t.status === 'backlog')
  return firstFree([...ready, ...order], list)
}
