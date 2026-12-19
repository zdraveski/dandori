// Notes rows: the plain-text snippet of a note, the search over its title and text, and the highlights. Pure: no DOM, the
// pane (notes.ts) wires the search box. User text and the query are escaped before any <mark> is added.
import { titleOf, type Note } from '../notes'
import { esc } from './html'

/** What a snippet shows, in characters as a reader sees them (an emoji is one). Two lines of the narrow pane. */
export const SNIPPET_MAX = 140
/** How much of the text before the first match a snippet keeps, so the match is seen in context. */
const LEAD = 24
/** Between a note's lines in a snippet, so two lines do not read as one sentence. */
const LINE_GAP = ' · '
/** A longer search text is cut to this many characters, and only `TOKENS_MAX` words of it count: the cost of a keystroke stays small. */
export const QUERY_MAX = 200
export const TOKENS_MAX = 20
/**
 * A row's snippet, and the matches marked in it, come from the first this-many characters of a note's text. The search itself
 * (which notes are listed) reads the whole text; a word found only further down lists the note, with the start of its text.
 */
export const SNIPPET_WINDOW = 20_000
/** Matches highlighted in one text; more are left plain. */
const RANGES_MAX = 100

type Folded = { text: string; /** Where each folded unit starts and ends in the original text. */ from: number[]; to: number[] }

/** One character as the search sees it: lower case, accents (and any combining mark) gone. ASCII takes a short way. */
function foldChar(ch: string): string {
  if (ch.length === 1 && ch < '\x80') return ch.toLowerCase()
  return ch.normalize('NFD').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

const NON_ASCII = /[^\x00-\x7f]+/gu
/** Short runs of other characters (an accented letter, a few ideographs) come back often: their folding is kept, to a limit. */
const RUN_SHORT = 8
const RUNS_KEPT = 5000
const foldedRuns = new Map<string, string>()

/** A run of characters outside ASCII, folded as a whole, which is the same as one by one except around a Greek capital sigma (its lower case depends on its neighbours): a run with one goes character by character. */
function foldRun(run: string): string {
  const kept = run.length <= RUN_SHORT ? foldedRuns.get(run) : undefined
  if (kept !== undefined) return kept
  let folded = ''
  if (run.includes('Σ')) for (const ch of run) folded += foldChar(ch)
  else folded = run.normalize('NFD').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  if (run.length <= RUN_SHORT) {
    if (foldedRuns.size >= RUNS_KEPT) foldedRuns.clear()
    foldedRuns.set(run, folded)
  }
  return folded
}

/**
 * The text the search compares, without the map back to the original: what folding it one character at a time gives. ASCII
 * is lowered in one go and the runs of other characters are folded whole (see `foldRun`).
 */
export function foldText(text: string): string {
  let out = ''
  let at = 0
  for (const run of text.matchAll(NON_ASCII)) {
    out += text.slice(at, run.index).toLowerCase() + foldRun(run[0])
    at = run.index + run[0].length
  }
  return out + text.slice(at).toLowerCase()
}

/** The folded text, and for each folded unit the range of the original character it came from. */
function fold(text: string): Folded {
  const from: number[] = []
  const to: number[] = []
  let out = ''
  let at = 0
  for (const ch of text) {
    const folded = foldChar(ch)
    for (let i = 0; i < folded.length; i++) {
      from.push(at)
      to.push(at + ch.length)
    }
    out += folded
    at += ch.length
  }
  return { text: out, from, to }
}

/** The words of a search text, folded: every one must be found. Empty when the box holds only spaces. */
export function tokensOf(query: string): string[] {
  const words = foldText(query.slice(0, QUERY_MAX)).split(/\s+/u).filter(Boolean)
  return [...new Set(words)].slice(0, TOKENS_MAX)
}

export type SearchIndex = {
  /** The notes with every word of `query` in their title or text (any case, accents ignored); all of them for an empty query. Order kept. */
  search(notes: readonly Note[], query: string): Note[]
  /** Forgets every note. */
  clear(): void
  /** How many notes are remembered. */
  size(): number
}

/**
 * A search that remembers each note's folded text (title and the whole text), so only the first search over a note pays for
 * folding it: more words, a deleted letter, a reload that gives the same text again, cost nothing of it. A note is the same
 * when its id, title and text are the same strings, so an edit is always seen; only the notes of the last search are kept
 * (none after a search with no words).
 * `fold` is the folding (replaceable, so a test can count it).
 */
export function createSearchIndex(fold: (text: string) => string = foldText): SearchIndex {
  let kept = new Map<string, { title: string; body: string; text: string }>()
  return {
    search(notes, query) {
      const tokens = tokensOf(query)
      if (!tokens.length) {
        // No words: nothing is searched, so nothing is kept.
        kept = new Map()
        return [...notes]
      }
      const next = new Map<string, { title: string; body: string; text: string }>()
      const found: Note[] = []
      for (const n of notes) {
        const before = kept.get(n.id)
        // A hit keeps the folded text but holds the current strings, so the old ones can be freed.
        const entry = before && before.title === n.title && before.body === n.body ? { title: n.title, body: n.body, text: before.text } : { title: n.title, body: n.body, text: fold(`${n.title}\n${n.body}`) }
        next.set(n.id, entry)
        if (tokens.every((t) => entry.text.includes(t))) found.push(n)
      }
      kept = next
      return found
    },
    clear() {
      kept = new Map()
    },
    size: () => kept.size
  }
}

/** The same search without a memory: for one search over some notes. */
export const searchNotes = (notes: readonly Note[], query: string): Note[] => createSearchIndex().search(notes, query)

/** Where the words are in `text`: sorted, merged ranges of the original text. */
function rangesOf(text: string, tokens: readonly string[]): [number, number][] {
  if (!tokens.length || !text) return []
  const folded = fold(text)
  const found: [number, number][] = []
  for (const token of tokens) {
    let at = folded.text.indexOf(token)
    let n = 0
    while (at >= 0 && n++ < RANGES_MAX) {
      found.push([folded.from[at], folded.to[at + token.length - 1]])
      at = folded.text.indexOf(token, at + token.length)
    }
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged: [number, number][] = []
  for (const range of found) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([range[0], range[1]])
  }
  return merged.slice(0, RANGES_MAX)
}

/** `text` as HTML: all of it escaped, and the matches of `tokens` wrapped in <mark>. */
export function markHtml(text: string, tokens: readonly string[]): string {
  let html = ''
  let at = 0
  for (const [start, end] of rangesOf(text, tokens)) {
    html += `${esc(text.slice(at, start))}<mark>${esc(text.slice(start, end))}</mark>`
    at = end
  }
  return html + esc(text.slice(at))
}

/** The text split into what a reader sees as one character each (an emoji with its joiners and skin tone is one). */
function graphemes(text: string): string[] {
  const Segmenter = (Intl as { Segmenter?: new (locale?: string, options?: { granularity: 'grapheme' }) => { segment(text: string): Iterable<{ segment: string }> } }).Segmenter
  return Segmenter ? Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment) : Array.from(text)
}

/** One line of a note as plain words: block and emphasis marks, link syntax and table bars gone. */
function plainLine(line: string): string {
  return line
    .replace(/^\s*(?:>\s*)+/, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/^\s*\d+[.)]\s+/, '')
    .replace(/!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/[`*~]+/g, '')
    .replace(/(^|[^\p{L}\p{N}_])_+|_+(?=[^\p{L}\p{N}_]|$)/gu, '$1')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Lines that are only syntax: a code fence, a rule, the bars under a table head. */
const bare = (line: string): boolean => /^\s*(?:```|~~~)/.test(line) || /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line) || (/^[\s|:-]+$/.test(line) && line.includes('|') && line.includes('-'))

/** Where the first of `tokens` starts in `text` (the original text, not the folded one), or -1. */
function firstMatch(text: string, tokens: readonly string[]): number {
  if (!tokens.length || !text) return -1
  const folded = foldText(text)
  let at = -1
  for (const token of tokens) {
    const i = folded.indexOf(token)
    if (i >= 0 && (at < 0 || i < at)) at = i
  }
  if (at < 0) return -1
  // Back to the original: the character that the folded unit at `at` came from.
  let units = 0
  let start = 0
  for (const ch of text) {
    const size = foldChar(ch).length
    if (units + size > at) break
    units += size
    start += ch.length
  }
  return start
}

/** The part of a note's text a snippet is made from: the first `SNIPPET_WINDOW` characters, not ending inside an emoji. */
function windowOf(body: string): string {
  if (body.length <= SNIPPET_WINDOW) return body
  const last = body.charCodeAt(SNIPPET_WINDOW - 1)
  return body.slice(0, last >= 0xd800 && last <= 0xdbff ? SNIPPET_WINDOW - 1 : SNIPPET_WINDOW)
}

/**
 * A note's text as one or two lines of plain words for its row: marks stripped, code fences and rules skipped, the line
 * that repeats the title left out (`title` defaults to the one derived from the body). Cut to `SNIPPET_MAX` characters, never
 * inside an emoji, with an ellipsis. With a search text, it starts a little before the first match so the match shows.
 * Only the first `SNIPPET_WINDOW` characters of the text are read (a long note is not read to its end for a row), and with a
 * search only as far as the first match and what follows it; a match further down is not shown, the start of the text is.
 */
export function snippetOf(body: string, query = '', title: string = titleOf(body)): string {
  const tokens = tokensOf(query)
  const read = windowOf(body)
  const parts: string[] = []
  let size = 0
  let skipped = false
  // Where the first match is in the joined text, once a line has one. Words have no space, so none is split over two lines.
  let matchAt = -1
  // Not all of the text is in `parts`: the window or the end of the reading cut it.
  let stopped = read.length < body.length
  for (const line of read.split('\n')) {
    if (bare(line)) continue
    const plain = plainLine(line)
    if (!plain) continue
    if (!skipped && plain === title) {
      skipped = true
      continue
    }
    if (tokens.length && matchAt < 0) {
      const at = firstMatch(plain, tokens)
      if (at >= 0) matchAt = size + at
    }
    parts.push(plain)
    size += plain.length + LINE_GAP.length
    if (size > (matchAt >= 0 ? matchAt : 0) + SNIPPET_MAX * 8 && (!tokens.length || matchAt >= 0)) {
      stopped = true
      break
    }
  }
  const text = parts.join(LINE_GAP)
  const first = Math.max(0, matchAt)
  let start = 0
  if (first > 0) {
    const from = Math.max(0, first - 200)
    const lead = graphemes(text.slice(from, first))
    // A cut before it may have fallen inside a character: the first one is not trusted.
    const kept = (from > 0 ? lead.slice(1) : lead).slice(-LEAD).join('')
    start = first - kept.length
  }
  const window = graphemes(text.slice(start, start + SNIPPET_MAX * 8))
  const cut = window.slice(0, SNIPPET_MAX).join('').trimEnd()
  const more = stopped || window.length > SNIPPET_MAX || start + window.join('').length < text.length
  return `${start > 0 ? '…' : ''}${cut}${more && cut ? '…' : ''}`
}

/** What a screen reader is told after a search: "3 of 12 notes". */
export function foundText(shown: number, total: number, query: string): string {
  if (!tokensOf(query).length) return `${total} ${total === 1 ? 'note' : 'notes'}`
  if (!shown) return 'No notes match'
  return `${shown} of ${total} ${total === 1 ? 'note' : 'notes'}`
}

/** The empty result of a search, with the words searched for (cut when long). */
export function noMatchHtml(query: string): string {
  const words = graphemes(query.trim())
  const shownQuery = words.length > 60 ? `${words.slice(0, 59).join('').trimEnd()}…` : words.join('')
  return `<p class="notes-empty">No notes match “${esc(shownQuery)}”.</p>`
}
