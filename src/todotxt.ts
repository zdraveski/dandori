// todo.txt, pure side: its lines as to-do fields, for importing into a connected folder.
import { dateMs, type FileTodo } from './todofile'

/** One todo.txt line as to-do fields; `extra`: its `key:value` tags as front-matter lines. */
export type TodoTxtTask = Pick<FileTodo, 'title' | 'status' | 'priority' | 'tags' | 'links' | 'createdAt' | 'doneAt'> & { extra?: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const URL = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i
// Neither side holds a second colon: `std::vector` is a word of the title.
const KEY_VALUE = /^([a-z][\w-]*):([^\s:]+)$/i
// Keys the file format owns; such a tag stays in the title.
const OWN_KEYS = /^(id|ref|parent|title|status|state|priority|labels|tags|links|created|updated|completed)$/i

const dateOf = (s: string | undefined): number | null => (s && DATE.test(s) && !Number.isNaN(Date.parse(s)) ? dateMs(s) : null)
const yamlValue = (s: string): string => (/^[\w./-]+$/.test(s) && !/^(null|true|false|yes|no|on|off|none|~)$/i.test(s) ? s : JSON.stringify(s))

const priorityOf = (letter: string): FileTodo['priority'] => (letter === 'A' ? 'high' : letter === 'B' ? 'med' : 'low')

/** A line's leading `x`, `(A)` priority and dates, and `i`: where the task's own words begin. */
function lineHead(words: string[]): { done: boolean; priority: FileTodo['priority']; doneAt: number | null; createdAt: number | null; i: number } {
  let i = 0
  const done = words[0] === 'x'
  if (done) i++
  let priority: FileTodo['priority'] = null
  const pri = /^\(([A-Z])\)$/.exec(words[i] ?? '')
  if (pri) {
    priority = priorityOf(pri[1])
    i++
  }
  let doneAt: number | null = null
  let createdAt: number | null = null
  if (done && dateOf(words[i]) !== null) {
    doneAt = dateOf(words[i++])
    if (dateOf(words[i]) !== null) createdAt = dateOf(words[i++])
  } else if (dateOf(words[i]) !== null) createdAt = dateOf(words[i++])
  return { done, priority, doneAt, createdAt, i }
}

const PRI_TAG = /^pri:([A-Z])$/

/**
 * A line without its `x `, completion and creation dates and `(A)` priority, spaces collapsed: what stays when a task is
 * ticked or re-dated. `keepPri`: with a done line's `pri:A` left in, as imports before 1.2.0 recorded it.
 */
export const taskText = (line: string, keepPri = false): string => {
  const words = line.trim().split(/\s+/)
  // An app that ticks a task writes its priority as `pri:A`: the task is the same one.
  return words.slice(lineHead(words).i).filter((w) => keepPri || words[0] !== 'x' || !PRI_TAG.test(w)).join(' ')
}

function parseLine(line: string): TodoTxtTask | null {
  const words = line.trim().split(/\s+/)
  const head = lineHead(words)
  const { done, doneAt, createdAt, i } = head
  let { priority } = head
  const title: string[] = []
  const tags: string[] = []
  const links: string[] = []
  const extra: string[] = []
  for (const w of words.slice(i)) {
    const kv = KEY_VALUE.exec(w)
    // A done task's priority is written `pri:A`.
    const pri = done ? PRI_TAG.exec(w) : null
    if (pri) priority ??= priorityOf(pri[1])
    else if (URL.test(w)) links.push(w)
    else if (/^[+@]\S/.test(w)) tags.push(w.slice(1).toLowerCase())
    // `C:\Code` is a path, not a `key:value`.
    else if (kv && !/^[\\/]/.test(kv[2]) && !OWN_KEYS.test(kv[1]) && !extra.some((e) => e.startsWith(`${kv[1].toLowerCase()}:`)))
      extra.push(`${kv[1].toLowerCase()}: ${yamlValue(kv[2])}`)
    else title.push(w)
  }
  const text = title.join(' ') || links[0] || tags[0]
  if (!text) return null
  return {
    title: text,
    status: done ? 'done' : 'ready',
    priority,
    tags: [...new Set(tags)],
    links: [...new Set(links)],
    createdAt: createdAt ?? 0,
    doneAt,
    ...(extra.length ? { extra: extra.join('\n') } : {})
  }
}

/** One task per non-empty line; `createdAt` is 0 when the line has no date. */
export const parseTodoTxt = (text: string): TodoTxtTask[] => text.split(/\r?\n/).flatMap((l) => (l.trim() ? (parseLine(l) ?? []) : []))

/** Names Windows cannot create (`con`, `nul`, `com1`...) and names Refresh never reads (`readme`, `license`...). */
const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9]|readme|index|changelog|license|contributing|agents|claude)$/

/** A file name from a title: lower-case words joined by `-`; a reserved name gets `-task`. */
export const kebabName = (title: string): string => {
  const name =
    title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '') || 'task'
  return RESERVED_NAME.test(name) ? `${name}-task` : name
}
