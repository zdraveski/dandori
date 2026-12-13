// Repeat rules of a recurring to-do, and the date of its next occurrence. Pure, shared by the worker and the UI.
import { isDate, localDay } from './due'

const WORDS: Record<string, string> = { daily: '1d', weekly: '1w', monthly: '1m', yearly: '1y' }
const UNITS: Record<string, string> = { d: 'day', w: 'week', m: 'month', y: 'year' }

/** `daily`, `weekly`, `monthly`, `yearly`, or a count such as `2d`, `3w`, `6m` or `2y`. */
export function isRepeat(v: unknown): v is string {
  return typeof v === 'string' && (Object.hasOwn(WORDS, v) || /^[1-9]\d{0,2}[dwmy]$/.test(v))
}

/** A rule as typed, in any case; null when it is not one. */
export function repeatInput(text: string): string | null {
  const rule = text.trim().toLowerCase()
  return isRepeat(rule) ? rule : null
}

export function repeatText(rule: string): string {
  if (Object.hasOwn(WORDS, rule)) return rule[0].toUpperCase() + rule.slice(1)
  const count = Number(rule.slice(0, -1))
  const unit = UNITS[rule.slice(-1)]
  return count === 1 ? `Every ${unit}` : `Every ${count} ${unit}s`
}

const fnv = (text: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0
  return hash.toString(16).padStart(8, '0')
}

/**
 * The id of the occurrence after the to-do `id` due on `due`: the same every time, so a file put back, or the same tick
 * on another computer, finds it there and makes no second one.
 */
export function nextId(id: string, due: string | undefined): string {
  const key = `${id}|${due ?? ''}`
  return `r-${fnv(key)}${fnv([...key].reverse().join(''))}`
}

const DAY_MS = 86_400_000
/** A calendar date as UTC midnight, where every day has the same length. */
const atUtc = (date: string): number => {
  const [year, month, day] = date.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}
const dateOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/** `months` later, on the same day of the month, or on the month's last day when it is shorter. */
function addMonths(date: string, months: number): number {
  const [year, month, day] = date.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return Date.UTC(year, month - 1 + months, Math.min(day, last))
}

/**
 * The next occurrence's date: whole steps on from `due` (from today when it has none), at least one, until past today.
 */
export function nextDue(due: string | undefined, rule: string, now: number): string {
  const today = atUtc(localDay(now))
  const base = due ?? localDay(now)
  const full = WORDS[rule] ?? rule
  const count = Number(full.slice(0, -1))
  const unit = full.slice(-1)
  let next: number
  if (unit === 'd' || unit === 'w') {
    const step = count * (unit === 'w' ? 7 : 1) * DAY_MS
    next = atUtc(base) + Math.max(1, Math.floor((today - atUtc(base)) / step) + 1) * step
  } else {
    const step = count * (unit === 'y' ? 12 : 1)
    const from = new Date(atUtc(base))
    const to = new Date(today)
    const apart = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth()
    let k = Math.max(1, Math.floor(apart / step))
    while (addMonths(base, k * step) <= today) k++
    next = addMonths(base, k * step)
  }
  const date = dateOf(next)
  // Past the year 9999 there is no `YYYY-MM-DD`.
  return isDate(date) ? date : '9999-12-31'
}
