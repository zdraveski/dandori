// Why a failed turn stopped, read from the end of the agent's terminal. Orca tells a plugin only that it failed.
import type { Stopped } from './model'

/** How many of the terminal's last lines are asked for, and how many of those count: older ones are old news. */
export const LIMIT_READ_LINES = 50
const LIMIT_LINES = 15

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g
const LIMIT = /hit your[\w '’-]{0,30}limit|you['’]ve reached your [\w. -]{1,30}limit for this|you['’]re out of extra usage|usage limit reached|limit will reset|(?:5-hour|weekly|session|daily|opus) limit reached/i
/** `resets 3pm`, `resets Dec 18, 9am`, `reset at 3:30 pm`. The zone Claude prints after it is this computer's. */
const RESET = /resets?(?: at)?\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function resetAt(found: RegExpExecArray, now: number): number | undefined {
  const [, month, day, hour, minute = '0', half] = found
  const h = Number(hour)
  const m = Number(minute)
  if (h < 1 || h > 12 || m > 59) return undefined
  const at = new Date(now)
  at.setHours((h % 12) + (half.toLowerCase() === 'pm' ? 12 : 0), m, 0, 0)
  if (month) {
    const mon = MONTH.indexOf(month.toLowerCase())
    const d = Number(day)
    if (d < 1 || d > 31) return undefined
    at.setMonth(mon, d)
    if (at.getMonth() !== mon || at.getDate() !== d) return undefined
    // A date gone by is next year's; a day's slack for a limit that just reset.
    if (at.getTime() < now - 86_400_000) {
      at.setFullYear(at.getFullYear() + 1)
      if (at.getMonth() !== mon || at.getDate() !== d) return undefined
    }
    // Read just after its own time, it has reset now, not tomorrow.
  } else if (at.getTime() <= now - 10 * 60_000) at.setDate(at.getDate() + 1)
  return at.getTime()
}

export function parseStopped(lines: readonly string[], now: number): Stopped {
  const recent = lines.map((l) => l.replace(ANSI, '')).filter((l) => l.trim()).slice(-LIMIT_LINES)
  let from = -1
  for (let i = recent.length - 1; i >= 0; i--) {
    if (LIMIT.test(recent[i])) {
      from = i
      break
    }
  }
  if (from < 0) return { limit: false }
  const found = RESET.exec(recent.slice(from).join(' '))
  const resetsAt = found ? resetAt(found, now) : undefined
  return resetsAt === undefined ? { limit: true } : { limit: true, resetsAt }
}
