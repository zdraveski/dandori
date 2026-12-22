// Due dates: a calendar date `YYYY-MM-DD`, the local day, with no time. Pure, shared by the worker and the UI.

/** A real calendar date written exactly `YYYY-MM-DD`. */
export function isDate(v: unknown): v is string {
  const m = typeof v === 'string' ? /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(v) : null
  if (!m) return false
  const month = Number(m[2]) - 1
  const day = new Date(Date.UTC(Number(m[1]), month, Number(m[3])))
  return day.getUTCMonth() === month && day.getUTCDate() === Number(m[3])
}

const pad = (n: number): string => String(n).padStart(2, '0')

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** The local calendar day of `ms`. */
export function localDay(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** A date as typed: `YYYY-MM-DD`, `today`, `tomorrow`, `in-a-week` (7 days on), or a weekday (`friday`, `fri`: the next one after today); null when it is none of them. */
export function dueInput(text: string, now: number): string | null {
  const word = text.toLowerCase()
  if (word === 'today') return localDay(now)
  const d = new Date(now)
  const weekday = WEEKDAYS.findIndex((name) => word === name || word === name.slice(0, 3))
  if (word !== 'tomorrow' && word !== 'in-a-week' && weekday < 0) return isDate(text) ? text : null
  const ahead = word === 'tomorrow' ? 1 : weekday < 0 ? 7 : (weekday - d.getDay() + 7) % 7 || 7
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + ahead).getTime())
}

/** How an open to-do's date stands out; null for a later one, and for a done to-do. */
export function dueTone(due: string, done: boolean, now: number): 'today' | 'overdue' | null {
  const today = localDay(now)
  if (done || due > today) return null
  return due === today ? 'today' : 'overdue'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `12 Dec`, with the year when it is not this year's. */
export function dueText(due: string, now: number): string {
  const [year, month, day] = due.split('-').map(Number)
  return `${day} ${MONTHS[month - 1]}${year === new Date(now).getFullYear() ? '' : ` ${year}`}`
}

/**
 * When a snooze ends, from `now`: in an hour, tomorrow at `hour` o'clock local time, and the next Monday strictly after today at `hour`
 * (a Monday gives a week ahead). Built from the local calendar, so a daylight-saving change keeps the hour.
 */
export function snoozeTimes(now: number, hour = 9): { hour: number; tomorrow: number; monday: number } {
  const day = new Date(now)
  const at = (ahead: number): number => new Date(day.getFullYear(), day.getMonth(), day.getDate() + ahead, hour).getTime()
  return { hour: now + 60 * 60_000, tomorrow: at(1), monday: at(((8 - day.getDay()) % 7) || 7) }
}
