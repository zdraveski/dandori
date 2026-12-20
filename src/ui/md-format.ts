// What a formatting button or key does to a note's markdown: one replacement and the selection after it.
// Pure, so the editor only applies it (and its own Ctrl+Z still works).
import { removeChecklistItem } from '../model'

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

const wrapped = (s: string, mark: string): boolean => s.length >= 2 * mark.length && s.startsWith(mark) && s.endsWith(mark)

function inline(text: string, start: number, end: number, mark: string): Edit {
  const n = mark.length
  // Marks hug the words: spaces at the ends of the selection stay outside.
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  const picked = text.slice(start, end)
  if (text.slice(start - n, start) === mark && text.slice(end, end + n) === mark)
    return { from: start - n, to: end + n, insert: picked, start: start - n, end: end - n }
  if (start === end) return { from: start, to: end, insert: mark + mark, start: start + n, end: start + n }
  // Marks do not run over lines, so each line of a longer selection gets its own.
  if (picked.includes('\n')) {
    const b = block(text, start, end)
    const rows = b.lines.map(parts)
    const off = rows.every((r) => !r.body.trim() || wrapped(r.body.trim(), mark))
    const insert = rows
      .map((r) => {
        const body = r.body.trim()
        const next = !body ? r.body : off ? body.slice(n, -n) : wrapped(body, mark) ? body : mark + body + mark
        return r.indent + r.mark + next
      })
      .join('\n')
    return { from: b.from, to: b.to, insert, start: b.from, end: b.from + insert.length }
  }
  if (wrapped(picked, mark)) {
    const insert = picked.slice(n, -n)
    return { from: start, to: end, insert, start, end: start + insert.length }
  }
  return { from: start, to: end, insert: mark + picked + mark, start: start + n, end: end + n }
}

function fence(text: string, start: number, end: number): Edit {
  const b = block(text, start, end)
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

function link(text: string, start: number, end: number): Edit {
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

/** Typed in as one edit, so the text's own Ctrl+Z takes it back. */
export function applyFormat(area: HTMLTextAreaElement, format: Format): void {
  const edit = formatEdit(area.value, area.selectionStart, area.selectionEnd, format)
  area.focus({ preventScroll: true })
  area.setSelectionRange(edit.from, edit.to)
  if (!document.execCommand('insertText', false, edit.insert)) {
    area.setRangeText(edit.insert, edit.from, edit.to, 'end')
    area.dispatchEvent(new Event('input', { bubbles: true }))
  }
  area.setSelectionRange(edit.start, edit.end)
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
