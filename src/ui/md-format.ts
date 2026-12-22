// What a formatting button or key does to a note's markdown: one replacement and the selection after it.
// Pure, so the editor only applies it (and its own Ctrl+Z still works).
import { closesFence, openFence, removeChecklistItem } from '../model'
import { EMPHASIS_UNDERSCORES } from '../notes'
import { continueList } from './markdown'

/**
 * `markdown` without the checklist line that holds `text`: the one at `index`, else the first that does, as lines above it may have gone
 * since its number was read. Null when none holds it.
 */
export function removeItemWithText(markdown: string, index: number, text: string): string | null {
  const at = removeChecklistItem(markdown, index)
  if (at.text === text) return at.markdown
  for (let i = 0; ; i++) {
    const item = removeChecklistItem(markdown, i)
    // Past the last line nothing changes.
    if (item.markdown === markdown) return null
    if (item.text === text) return item.markdown
  }
}

export type Format = 'bold' | 'italic' | 'strike' | 'code' | 'heading' | 'bullet' | 'number' | 'check' | 'quote' | 'link'

/** Replace `[from, to)` with `insert`, then select `[start, end)`. */
export type Edit = { from: number; to: number; insert: string; start: number; end: number }

// `_` for italic, so it never mixes with the `**` of bold.
const MARKS = { bold: '**', italic: '_', strike: '~~', code: '`' } as const

/** What a line may open with: its indent, then one block mark. */
const PREFIX = /^([ \t]*)(#{1,6} |> ?|[-*+] \[[ xX]\] |[-*+] |\d+[.)] )?/

const parts = (line: string): { indent: string; mark: string; body: string } => {
  const [all, indent = '', mark = ''] = PREFIX.exec(line) ?? ['']
  return { indent, mark, body: line.slice(all.length) }
}

const lineStart = (text: string, at: number): number => (at <= 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1)

/** The whole lines a selection touches; one that ends at a line's start leaves that line out. */
function block(text: string, start: number, end: number): { from: number; to: number; lines: string[] } {
  const from = lineStart(text, start)
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end
  const next = text.indexOf('\n', last)
  const to = next < 0 ? text.length : next
  return { from, to, lines: text.slice(from, to).split('\n') }
}

/** Whether the marks around `inner` belong to several formats, not to one: it holds the mark between its words (code spans aside). */
function holds(inner: string, mark: string): boolean {
  let s = mark === '`' ? inner : inner.replace(/`[^`]*`/g, ' ')
  while (s.startsWith(mark)) s = s.slice(mark.length)
  while (s.endsWith(mark)) s = s.slice(0, -mark.length)
  // An underscore inside a word is not a mark.
  return mark === '_' ? s.search(EMPHASIS_UNDERSCORES) >= 0 : s.includes(mark)
}

const wrapped = (s: string, mark: string): boolean =>
  s.length >= 2 * mark.length && s.startsWith(mark) && s.endsWith(mark) && !holds(s.slice(mark.length, -mark.length), mark)

/** The formatted words of each mark (group 1), as markdown.ts reads them; code and addresses match first, so they are passed over. */
const SPANS: Record<string, RegExp> = {
  '**': /`[^`]+`|https?:\/\/\S+|\*\*([^*]+)\*\*/g,
  _: /`[^`]+`|https?:\/\/\S+|_(?<![\p{L}\p{N}_]\p{M}*_)([^_\s][^_]*)_(?![\p{L}\p{M}\p{N}_])/gu,
  '~~': /`[^`]+`|https?:\/\/\S+|~~([^~]+)~~/g,
  '`': /`([^`]+)`/g
}

/** `s` in one format: the same marks inside it go, as marks do not nest. */
const wrap = (s: string, mark: string): string => mark + s.replace(SPANS[mark], (all, words?: string) => words ?? all) + mark

function inline(text: string, start: number, end: number, mark: string): Edit {
  const n = mark.length
  // Marks hug the words: spaces at the ends of the selection stay outside.
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  if (text.slice(start - n, start) === mark && text.slice(end, end + n) === mark) {
    const insert = text.slice(start, end)
    if (!holds(insert, mark)) return { from: start - n, to: end + n, insert, start: start - n, end: end - n }
    // The marks of the first and the last of several formats: the whole of them is meant.
    start -= n
    end += n
  }
  const picked = text.slice(start, end)
  if (start === end) return { from: start, to: end, insert: mark + mark, start: start + n, end: start + n }
  // Marks do not run over lines, so each line of a longer selection gets its own.
  if (picked.includes('\n')) {
    const b = block(text, start, end)
    const rows = b.lines.map(parts)
    const off = rows.every((r) => !r.body.trim() || wrapped(r.body.trim(), mark))
    const insert = rows
      .map((r) => {
        const body = r.body.trim()
        const next = !body ? r.body : off ? body.slice(n, -n) : wrapped(body, mark) ? body : wrap(body, mark)
        return r.indent + r.mark + next
      })
      .join('\n')
    return { from: b.from, to: b.to, insert, start: b.from, end: b.from + insert.length }
  }
  if (wrapped(picked, mark)) {
    const insert = picked.slice(n, -n)
    return { from: start, to: end, insert, start, end: start + insert.length }
  }
  const insert = wrap(picked, mark)
  return { from: start, to: end, insert, start: start + n, end: start + insert.length - n }
}

/** The closed code block that holds the lines `first` to `last`, by its fence lines; null when none does. */
function fenceAround(lines: readonly string[], first: number, last: number): { open: number; close: number } | null {
  let active: { ticks: number; char: '`' | '~'; line: number } | null = null
  for (const [i, line] of lines.entries()) {
    if (!active) {
      if (i > first) return null
      const opened = openFence(line)
      if (opened) active = { ticks: opened.ticks, char: opened.char, line: i }
    } else if (closesFence(line, active.ticks, active.char)) {
      if (i >= last) return active.line <= first ? { open: active.line, close: i } : null
      active = null
    }
  }
  return null
}

function fence(text: string, start: number, end: number): Edit {
  const b = block(text, start, end)
  const all = text.split('\n')
  const first = text.slice(0, b.from).split('\n').length - 1
  const around = fenceAround(all, first, first + b.lines.length - 1)
  if (around) {
    const from = all.slice(0, around.open).reduce((sum, line) => sum + line.length + 1, 0)
    const insert = all.slice(around.open + 1, around.close).join('\n')
    return { from, to: from + all.slice(around.open, around.close + 1).join('\n').length, insert, start: from, end: from + insert.length }
  }
  const insert = `\`\`\`\n${b.lines.join('\n')}\n\`\`\``
  return { from: b.from, to: b.to, insert, start: b.from + 4, end: b.from + insert.length - 4 }
}

type LineFormat = 'heading' | 'bullet' | 'number' | 'check' | 'quote'

const HAS: Record<LineFormat, RegExp> = {
  heading: /^#/,
  bullet: /^[-*+] $/,
  number: /^\d/,
  check: /^[-*+] \[/,
  quote: /^>/
}

function lines(text: string, start: number, end: number, format: LineFormat): Edit {
  const b = block(text, start, end)
  const rows = b.lines.map(parts)
  const used = rows.filter((r) => rows.length === 1 || r.mark || r.body.trim())
  const off = used.every((r) => HAS[format].test(r.mark))
  let count = 0
  const next = rows.map((r) => {
    if (!used.includes(r)) return r
    // A row already a checklist item keeps its mark, ticked or not.
    if (!off && format === 'check' && HAS.check.test(r.mark)) return r
    const mark = off ? '' : { heading: '## ', bullet: '- ', number: `${++count}. `, check: '- [ ] ', quote: '> ' }[format]
    return { ...r, mark }
  })
  const insert = next.map((r) => r.indent + r.mark + r.body).join('\n')
  if (start !== end) return { from: b.from, to: b.to, insert, start: b.from, end: b.from + insert.length }
  // A caret keeps its place in the words.
  const [was, now] = [rows[0], next[0]]
  const at = b.from + now.indent.length + now.mark.length + Math.max(0, start - b.from - was.indent.length - was.mark.length)
  return { from: b.from, to: b.to, insert, start: at, end: at }
}

// Only these open as links (markdown.ts).
const ADDRESS = /^(https?:\/\/|mailto:)\S+$/
/** A link as it is written, its words and its address still to come or not; an image is none. */
const WRITTEN = /(?<!!)\[([^\][]*)\]\(((?:https?:\/\/|mailto:)(?:[^\s()]|\([^\s()]*\))*)\)/g

function link(text: string, start: number, end: number): Edit {
  const line = block(text, start, end)
  for (const { 0: all, 1: words, 2: address, index } of text.slice(line.from, line.to).matchAll(WRITTEN)) {
    const from = line.from + index
    const to = from + all.length
    // The link itself, or a spot between its first and its last bracket.
    if (!(from === start && to === end) && !(from < start && end < to)) continue
    const insert = words || (ADDRESS.test(address) ? address : '')
    return { from, to, insert, start: from, end: from + insert.length }
  }
  const picked = text.slice(start, end)
  const address = ADDRESS.test(picked)
  const insert = address ? `[](${picked})` : `[${picked}](https://)`
  // The caret goes to what is still missing: the words, or the rest of the address.
  const at = address || !picked ? start + 1 : start + insert.length - 1
  return { from: start, to: end, insert, start: at, end: at }
}

export function formatEdit(text: string, start: number, end: number, format: Format): Edit {
  if (format === 'link') return link(text, start, end)
  if (format === 'code' && text.slice(start, end).trim().includes('\n')) return fence(text, start, end)
  if (format === 'bold' || format === 'italic' || format === 'strike' || format === 'code') return inline(text, start, end, MARKS[format])
  return lines(text, start, end, format)
}

/** The format a press asks for: Ctrl or Cmd with B or I. Ctrl+Shift+X is taken (the agent that needs you). */
export function formatKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): Format | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return null
  // On a layout without Latin letters (Cyrillic, say) the key's place says which it is.
  const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.replace(/^Key/, '').toLowerCase()
  return letter === 'b' ? 'bold' : letter === 'i' ? 'italic' : null
}

const icon = (d: string): string => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`

const BUTTONS: readonly (readonly [Format, string, string])[] = [
  ['bold', 'Bold (Ctrl+B)', '<b aria-hidden="true">B</b>'],
  ['italic', 'Italic (Ctrl+I)', '<i aria-hidden="true">I</i>'],
  ['strike', 'Strikethrough', '<s aria-hidden="true">S</s>'],
  ['heading', 'Heading', '<b aria-hidden="true">H</b>'],
  ['bullet', 'Bulleted list', icon('M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01')],
  ['number', 'Numbered list', icon('M7 4h7M7 8h7M7 12h7M2 3l1.2-.6V6M2 10h2l-2 3h2')],
  ['check', 'Checklist', icon('M2.5 2.5h11v11h-11zM5 8l2 2 4-4')],
  ['quote', 'Quote', icon('M3 3v10M6.5 5h7M6.5 8h7M6.5 11h4')],
  ['code', 'Code', icon('M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5')],
  ['link', 'Link', icon('M6.5 9.5l3-3M7 4.5l1-1a3 3 0 0 1 4.5 4.5l-1 1M9 11.5l-1 1A3 3 0 0 1 3.5 8l1-1')]
]

/** The toolbar's buttons: one Tab stop, the arrows move between them. */
export const formatBarHtml = (): string =>
  BUTTONS.map(
    ([format, name, face], i) =>
      `<button class="notes-btn" type="button" data-format="${format}" title="${name}" aria-label="${name}" tabindex="${i ? -1 : 0}">${face}</button>`
  ).join('')

/** Replaces `[from, to)` as one typed edit, so the text's own Ctrl+Z takes it back; the caret goes after it. */
function typeOver(area: HTMLTextAreaElement, from: number, to: number, text: string): void {
  area.setSelectionRange(from, to)
  if (from === to && !text) return
  // The command says it was input itself.
  if (text ? document.execCommand('insertText', false, text) : document.execCommand('delete')) return
  area.setRangeText(text, from, to, 'end')
  area.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Typed in as one edit, so the text's own Ctrl+Z takes it back. */
export function applyFormat(area: HTMLTextAreaElement, format: Format): void {
  const edit = formatEdit(area.value, area.selectionStart, area.selectionEnd, format)
  area.focus({ preventScroll: true })
  typeOver(area, edit.from, edit.to, edit.insert)
  area.setSelectionRange(edit.start, edit.end)
}

/** Enter at the caret of `area`: the next list marker on a new line, or an empty item ended. False off a list: the key does its usual job. */
export function enterInList(area: HTMLTextAreaElement): boolean {
  const { selectionStart: start, selectionEnd: end } = area
  const before = area.value.slice(0, start)
  const line = before.slice(before.lastIndexOf('\n') + 1)
  let next = continueList(line)
  if (next === null) return false
  // Text after the caret: the item is not empty, so it gets a new line.
  const tail = area.value.slice(end).split('\n', 1)[0]
  if (next === '' && tail.trim()) next = continueList(line + tail)
  if (next) typeOver(area, start, end, `\n${next}`)
  else typeOver(area, start - line.length, start, '')
  return true
}

/** The arrows, Home and End move along a toolbar's buttons; the one with focus is its Tab stop. */
export function moveInBar(event: KeyboardEvent, button: HTMLElement): void {
  const all = [...(button.parentElement?.querySelectorAll<HTMLElement>('[data-format]') ?? [])]
  const at = all.indexOf(button)
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key]
  if (to === undefined) return
  event.preventDefault()
  const next = all[(to + all.length) % all.length]
  button.tabIndex = -1
  next.tabIndex = 0
  next.focus()
}

/** A formatting toolbar for `area`: a press keeps the caret and the selection in the text. */
export function formatBar(area: () => HTMLTextAreaElement | null): HTMLDivElement {
  const bar = document.createElement('div')
  bar.className = 'format-bar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', 'Formatting')
  bar.innerHTML = formatBarHtml()
  bar.addEventListener('mousedown', (event) => event.preventDefault())
  bar.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-format]') : null
    const text = area()
    if (button && text) applyFormat(text, button.dataset.format as Format)
  })
  return bar
}
