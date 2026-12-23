// Notes: temporary markdown notes and imported .md files, kept beside the to-dos.
import { fencedLines } from './model'
import { readChunked, type Storage } from './store'

export const NOTES_KEY = 'notes'
export const NOTES_UI_KEY = 'notesUi'
export const NOTES_SETTING = 'notes.enabled'
/** Where the New note command leaves its request (`{ at }`) for the panel, which may not be loaded yet. */
export const NEW_NOTE_KEY = 'notes.newRequest'
/** How long the request waits for the panel. */
export const NEW_NOTE_MS = 2 * 60_000
/** Whether the stored request still asks for a new note at `now`. */
export const newNoteWaits = (stored: unknown, now: number): boolean => {
  const at = (stored as { at?: unknown } | null | undefined)?.at
  return typeof at === 'number' && now - at < NEW_NOTE_MS
}
/**
 * The most one note's text may take, in UTF-8 bytes of its stored (JSON) form, so a newline or a quote counts 2 and
 * an emoji 4. Orca keeps one value under 262142 bytes (store.ts); a note is one item, so this leaves about 22 KB for
 * its id, title (120 characters), source (200) and brackets. The one number: worker, panel, tests and docs use it.
 */
export const NOTE_BYTES = 240_000
export const TITLE_MAX = 120

export type Note = {
  id: string
  title: string
  body: string
  source: string | null
  createdAt: number
  updatedAt: number
  /** Kept only while true (absent = not pinned), so a build that does not know the field reads the note as it always did. */
  pinned?: true
}

export type NotesUi = { split: number; collapsed: boolean; selected: string | null }

/** The pane's share of the panel height, between these bounds. */
export const SPLIT_MIN = 0.15
export const SPLIT_MAX = 0.85

/** Cuts to `max` UTF-16 units, never between the halves of a surrogate pair. */
const cut = (text: string, max: number): string => {
  if (text.length <= max) return text
  const head = text.slice(0, max - 1)
  return `${(/[\ud800-\udbff]$/.test(head) ? head.slice(0, -1) : head).trimEnd()}…`
}

const encoder = new TextEncoder()

/** What `text` takes in storage: its UTF-8 bytes once JSON-escaped, without the two quotes. */
export const noteBytes = (text: string): number => encoder.encode(JSON.stringify(text)).length - 2

/** Whether a note's text is within `NOTE_BYTES`. */
export const fitsNote = (text: string): boolean => noteBytes(text) <= NOTE_BYTES

/** A short mark of a text (its length and a 53-bit hash), so a save can name the texts it was typed from without sending them. */
export function textMark(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i)
    a = Math.imul(a ^ unit, 2654435761)
    b = Math.imul(b ^ unit, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${text.length}:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`
}

/**
 * The underscores that mark emphasis, not those inside a word (`snake_case`, also after a vowel sign or an accent, which
 * are marks). Each run is looked at from its start only, so a long one stays quick.
 */
export const EMPHASIS_UNDERSCORES = /_(?<![\p{L}\p{N}_]\p{M}*_)_*|(?<!_)_+(?![\p{L}\p{N}_])/gu

const isHigh = (unit: string | undefined): boolean => unit !== undefined && unit >= '\ud800' && unit <= '\udbff'
const isLow = (unit: string | undefined): boolean => unit !== undefined && unit >= '\udc00' && unit <= '\udfff'

/** The first `length` units of `text`, without a high surrogate whose low half the cut left behind. */
const wholePrefix = (text: string, length: number): string => (isHigh(text[length - 1]) ? text.slice(0, length - 1) : text.slice(0, length))

/** The longest start of `text` that fits `fits`, never ending between the halves of a surrogate pair. */
function longestFit(text: string, fits: (candidate: string) => boolean): string {
  let low = 0
  let high = text.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    // Whole pairs only, so the candidates only grow with `mid` and the search stays sound.
    if (fits(wholePrefix(text, mid))) low = mid
    else high = mid - 1
  }
  return wholePrefix(text, low)
}

/**
 * An edit of a note's text from `prev` to `next`: kept as typed while it fits, else the inserted part is cut so the
 * whole fits (the rest of the text is never touched). A text already over the limit may still shrink.
 * The text kept before and after the edit never ends or starts inside a surrogate pair (two emoji can share one half).
 */
export function acceptEdit(prev: string, next: string): { text: string; cut: boolean; caret: number } {
  if (fitsNote(next) || noteBytes(next) <= noteBytes(prev)) return { text: next, cut: false, caret: next.length }
  let head = 0
  const most = Math.min(prev.length, next.length)
  while (head < most && prev[head] === next[head]) head++
  let tail = 0
  while (tail < most - head && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++
  // A shared half-pair belongs to the edit: its other half is what changed.
  if (isHigh(next[head - 1])) head--
  if (tail > 0 && isLow(next[next.length - tail])) tail--
  const before = next.slice(0, head)
  const after = next.slice(next.length - tail)
  const kept = longestFit(next.slice(head, next.length - tail), (part) => fitsNote(before + part + after))
  return { text: before + kept + after, cut: true, caret: before.length + kept.length }
}

/**
 * One line's text as the open note shows it: images and links by their label, and without the marks that form emphasis or
 * code. Any other `*`, `~` or backtick is text, and code stays as written.
 */
export function plainInline(line: string): string {
  // Code is set aside, so nothing in it is read as a mark.
  const code: string[] = []
  return line
    .replace(/\u0000/g, '') // a NUL in the text would read as a placeholder
    .replace(/(?<!`)(`{1,3})([^`]+)\1(?!`)/g, (_match, _ticks, text: string) => `\u0000${code.push(text) - 1}\u0000`)
    // Neither label runs past the next opener, so many openers without a close stay quick.
    .replace(/!\[((?:[^\]!]|!(?!\[))*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\[([^\][]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/(?<![*\w])\*(?![\s*])([^*]*[^*\s])\*(?![*\w])/g, '$1')
    .replace(/\*\*(?!\s)([^*]*[^*\s])\*\*/g, '$1')
    .replace(/(?<![*\w])\*(?![\s*])([^*]*[^*\s])\*(?![*\w])/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(EMPHASIS_UNDERSCORES, '') // emphasis underscores only; `snake_case` keeps its own
    .replace(/\u0000(\d+)\u0000/g, (_match, index: string) => code[Number(index)])
}

/** A line without its block marks: heading, quote, list and check box. */
const withoutBlockMarks = (line: string): string =>
  line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, '')
    .replace(/^\d+[.)]\s+/, '')

/** The first heading, else the first line with text, outside fenced code and without its markdown marks. */
export function titleOf(body: string): string {
  const raw = body.split(/\r?\n/)
  const fenced = fencedLines(raw)
  const lines = raw.map((l) => l.trim()).filter((l, i) => l && !fenced[i] && !/^(-{3,}|\*{3,}|\|[-:| ]+\|?)$/.test(l))
  for (const list of [lines.filter((l) => /^#{1,6}\s+\S/.test(l)), lines]) {
    for (const line of list) {
      // An image without a label leaves nothing.
      const plain = plainInline(withoutBlockMarks(line)).trim()
      if (plain) return cut(plain, TITLE_MAX)
    }
  }
  return 'Untitled'
}

/** The line the older rules took a title from: nothing after the first code fence, and the `!` of an image left in. */
function legacyTitleLine(body: string): string {
  const lines = body.split('\n').map((l) => l.trim())
  const fence = lines.findIndex((l) => l.startsWith('```'))
  const usable = (l: string, i: number): boolean => !!l && (fence < 0 || i < fence) && !/^(-{3,}|\*{3,}|\|[-:| ]+\|?)$/.test(l)
  const line = lines.find((l, i) => /^#{1,6}\s+\S/.test(l) && usable(l, i)) ?? lines.find(usable) ?? ''
  return withoutBlockMarks(line)
    // No `[` in the label, so each `[` scans at most to the next one: many `[` without `]` stay quick.
    .replace(/\[([^\][]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
}

/**
 * The titles older rules derived, both without any `*`, `~` or backtick: the one before the H4-9 fix (every underscore
 * stripped, a long one cut even between surrogate halves) and the one after it. Notes stored by them still count as derived in `updateNote`.
 */
function legacyTitlesOf(body: string): string[] {
  const line = legacyTitleLine(body).replace(/[*`~]+/g, '')
  const plain = line.replace(/_+/g, '').trim() || 'Untitled'
  return [
    plain.length > TITLE_MAX ? `${plain.slice(0, TITLE_MAX - 1).trimEnd()}…` : plain,
    cut(line.replace(EMPHASIS_UNDERSCORES, '').trim() || 'Untitled', TITLE_MAX)
  ]
}

const isNote = (n: unknown): n is Note => {
  const r = n as Partial<Note> | null
  return (
    typeof r === 'object' &&
    r !== null &&
    typeof r.id === 'string' &&
    typeof r.title === 'string' &&
    typeof r.body === 'string' &&
    (r.source === null || typeof r.source === 'string') &&
    typeof r.createdAt === 'number' &&
    Number.isFinite(r.createdAt) &&
    typeof r.updatedAt === 'number' &&
    Number.isFinite(r.updatedAt)
  )
}

/** A stored `pinned` that is not exactly `true` is dropped, so a hand-edited value cannot pin or break a note. */
const clean = (n: Note): Note => {
  if (n.pinned === undefined || n.pinned === true) return n
  const { pinned: _dropped, ...rest } = n
  return rest
}

export const parseNotes = (raw: unknown): Note[] => (Array.isArray(raw) ? raw.filter(isNote).map(clean) : [])

/** The stored notes; a list past one key's size is read from its parts. */
export const readNotes = async (storage: Storage): Promise<Note[]> => parseNotes(await readChunked(storage, NOTES_KEY))

export function parseNotesUi(raw: unknown): NotesUi {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<NotesUi>
  return {
    split: typeof r.split === 'number' && Number.isFinite(r.split) ? clampSplit(r.split) : 0.24,
    collapsed: r.collapsed !== false,
    selected: typeof r.selected === 'string' ? r.selected : null
  }
}

export const clampSplit = (split: number): number => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, split))

export function makeNote(
  input: { title?: string; body: string; source?: string | null },
  id: string,
  now: number
): Note {
  return {
    id,
    title: cut(input.title?.trim() || titleOf(input.body), TITLE_MAX),
    body: input.body,
    source: input.source ? cut(input.source.trim(), 200) || null : null,
    createdAt: now,
    updatedAt: now
  }
}

const isDerived = (note: Note): boolean => note.title === titleOf(note.body) || legacyTitlesOf(note.body).includes(note.title)

/** The title set by hand, else '' (it is derived from the body): what the title field holds. */
export const handTitle = (note: Note): string => (isDerived(note) ? '' : note.title)

/** A title that was derived from the body follows the body; one set by hand stays. */
export function updateNote(note: Note, patch: { title?: string; body?: string }, now: number): Note {
  const body = patch.body ?? note.body
  const derived = isDerived(note)
  const title = patch.title !== undefined ? cut(patch.title.trim(), TITLE_MAX) || titleOf(body) : derived ? titleOf(body) : note.title
  return { ...note, title, body, updatedAt: now }
}

/** The note pinned or not, nothing else changed: `updatedAt` stays (a pin is not an edit, so "Edited" and the order by edit do not move). */
export function setPinned(note: Note, pinned: boolean): Note {
  const { pinned: _was, ...rest } = note
  return pinned ? { ...rest, pinned: true } : rest
}

/** Pinned notes first, each group in the order it came in. */
export const pinnedFirst = (notes: readonly Note[]): Note[] => [...notes.filter((n) => n.pinned === true), ...notes.filter((n) => n.pinned !== true)]

/** Markdown files only: by extension, or by type when the name has none. */
export const isMarkdownFile = (name: string, type: string): boolean =>
  /\.(md|markdown|mdown|mkd)$/i.test(name) || (!/\.[^.]+$/.test(name) && /^text\/(markdown|plain)$/.test(type))
