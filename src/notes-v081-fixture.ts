// FIXTURE, not imported by the product: src/notes.ts exactly as tag v0.8.1 had it. notes-rollback.test.ts runs this old parse and update code on notes written by the current build, to prove 0.8.1 keeps working on them (an optional field it does not know is ignored, never dropped or fatal).
// Notes: temporary markdown notes and imported .md files, kept beside the to-dos.
import { readChunked, type Storage } from './store'

export const NOTES_KEY = 'notes'
export const NOTES_UI_KEY = 'notesUi'
export const NOTES_SETTING = 'notes.enabled'
export const NOTE_MAX = 500_000
const TITLE_MAX = 120

export type Note = {
  id: string
  title: string
  body: string
  source: string | null
  createdAt: number
  updatedAt: number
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

/** The first heading, else the first non-empty line, with its block marks and link syntax gone (emphasis marks still in). */
function titleLine(body: string): string {
  const lines = body.split('\n').map((l) => l.trim())
  const fence = lines.findIndex((l) => l.startsWith('```'))
  const usable = (l: string, i: number): boolean => !!l && (fence < 0 || i < fence) && !/^(-{3,}|\*{3,}|\|[-:| ]+\|?)$/.test(l)
  const line = lines.find((l, i) => /^#{1,6}\s+\S/.test(l) && usable(l, i)) ?? lines.find(usable) ?? ''
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
}

/** The first heading, else the first non-empty line, without its markdown marks. */
export function titleOf(body: string): string {
  const plain = titleLine(body)
    .replace(/[*`~]+/g, '')
    .replace(/(^|\W)_+|_+(?=\W|$)/g, '$1') // emphasis underscores only; `snake_case` keeps its own
    .trim()
  return cut(plain || 'Untitled', TITLE_MAX)
}

/** The title the rule before the H4-9 fix derived (every underscore stripped, a long one cut even between surrogate halves): notes stored by it still count as derived in `updateNote`. */
function legacyTitleOf(body: string): string {
  const plain = titleLine(body).replace(/[*_`~]+/g, '').trim() || 'Untitled'
  return plain.length > TITLE_MAX ? `${plain.slice(0, TITLE_MAX - 1).trimEnd()}…` : plain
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
    typeof r.updatedAt === 'number'
  )
}

export const parseNotes = (raw: unknown): Note[] => (Array.isArray(raw) ? raw.filter(isNote) : [])

/** The stored notes; a list past one key's size is read from its parts. */
export const readNotes = async (storage: Storage): Promise<Note[]> => parseNotes(await readChunked(storage, NOTES_KEY))

export function parseNotesUi(raw: unknown): NotesUi {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<NotesUi>
  return {
    split: typeof r.split === 'number' && Number.isFinite(r.split) ? clampSplit(r.split) : 0.5,
    collapsed: r.collapsed === true,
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

/** A title that was derived from the body follows the body; one set by hand stays. */
export function updateNote(note: Note, patch: { title?: string; body?: string }, now: number): Note {
  const body = patch.body ?? note.body
  const derived = note.title === titleOf(note.body) || note.title === legacyTitleOf(note.body)
  const title = patch.title !== undefined ? cut(patch.title.trim(), TITLE_MAX) || titleOf(body) : derived ? titleOf(body) : note.title
  return { ...note, title, body, updatedAt: now }
}

/** Markdown files only: by extension, or by type when the name has none. */
export const isMarkdownFile = (name: string, type: string): boolean =>
  /\.(md|markdown|mdown|mkd)$/i.test(name) || (!/\.[^.]+$/.test(name) && /^text\/(markdown|plain)$/.test(type))
