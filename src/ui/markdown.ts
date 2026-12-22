// A small, safe markdown renderer: text is escaped first; links allow only http(s) and mailto.
import { ANSWERED_LINE, CHECK_LINE, FENCE_OPEN, NEEDS_YOU_LINE, closesFence, trimLinkEnd, type TextField } from '../model'
import { esc, unesc } from './html'
import { describeLink } from './links'
import { points } from './points'

export { esc }

const CHECK_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.3 5 8.6l4.4-5"/></svg>'

/** The box of the checklist line a click landed on, so its words tick it like the box; null on a link or a button, or off a checklist line. */
export function lineBox(target: Element): HTMLElement | null {
  if (target.closest('a, button')) return null
  return target.closest('.md-task')?.querySelector<HTMLElement>('[data-action="check-item"]') ?? null
}

// The label has no `[`, so each `[` scans at most to the next one: many `[` without `]` stay linear.
// A URL may hold one level of brackets, as Wikipedia's do, and ends before a set-aside code span. The text is escaped by
// then: a bare one also ends before `<`, `>` and `"`, and before a `'` that is not inside a word.
const LINK =
  /\[([^\][]+)\]\(((?:https?:\/\/|mailto:)(?:[^\s()\u0000]|\([^\s()\u0000]*\))+)\)|(https?:\/\/(?:(?!&(?:lt|gt|quot|#39(?!;[\p{L}\p{N}%/_-]));)[^\s<\u0000])+)/gu

/** Where a bare URL ends: the emphasis marks and quotes after it are not its own, among the punctuation or past it (`**url**,`). */
const urlEnd = (url: string): number => trimLinkEnd(url.replace(/[*_~']/g, '.')).length

export function inline(text: string): string {
  // Code spans and links are set aside, so nothing in them is read as emphasis, and a link's label may hold code.
  const kept: string[] = []
  const keep = (html: string): string => `\u0000${kept.push(html) - 1}\u0000`
  const restore = (html: string): string => html.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => restore(kept[Number(index)]))
  const coded = text
    .replace(/\u0000/g, '') // a NUL in the text would read as a placeholder
    .replace(/`([^`]+)`/g, (_match, code: string) => keep(`<code>${esc(code)}</code>`))
  return restore(
    esc(coded)
      // A pasted image (see `todos.attach`): its name, as the panel cannot show a file of the repo.
      .replace(/!\[[^\][]*\]\((\/?\.dandori\/images\/((?!\.\.?\))[\w.-]+))\)/g, (_match, path: string, file: string) => keep(`<span class="md-image" title="${path}">Image · ${file}</span>`))
      .replace(LINK,(_match, label: string | undefined, href: string | undefined, bare: string | undefined) => {
        if (label && href) return keep(`<a href="${href}" data-action="link" data-href="${href}" title="${href}" rel="noopener noreferrer">${label}</a>`)
        const raw = unesc(bare ?? '')
        const url = esc(raw.slice(0, urlEnd(raw)))
        const tail = esc(raw.slice(urlEnd(raw)))
        const name = esc(describeLink(unesc(url)).label)
        return keep(`<a href="${url}" data-action="link" data-href="${url}" title="${url}" rel="noopener noreferrer">${name}</a>`) + tail
      })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>')
      // A vowel sign or an accent (a mark) before the `_` is part of its word.
      .replace(/_(?<![\p{L}\p{N}_]\p{M}*_)([^_\s][^_]*)_(?![\p{L}\p{M}\p{N}_])/gu, '<em>$1</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
  )
}

const depth = (indent: string): number => Math.min(3, Math.floor(indent.replace(/\t/g, '  ').length / 2))

const COPY_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5"/></svg>'

// Each optional `|` takes the spaces after it, so no two `\s*` sit side by side: a long run of spaces stays linear.
const TABLE_RULE = /^\s*(?:\|\s*)?:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*(?:\|\s*)?$/

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'))

/** The first words the list reads a line by, and the look each gets. */
const PROTOCOL = [
  [NEEDS_YOU_LINE, 'is-needs'],
  [ANSWERED_LINE, 'is-answered'],
  ['Blocked by:', 'md-held'],
  ['Waits for:', 'md-held']
] as const

/** A label that opens a point of a cut line, such as `Rules:` or `Accepted lows:`: a few words and a colon. */
const LABEL = /^\p{Lu}[\p{L}\d-]*(?: [\p{L}\d-]+){0,3}:(?= )/u

/** One line of prose. In a to-do's notes a long one shows as points (points.ts); the text itself stays as written. */
function proseLine(line: string, i: number, cut: boolean): string {
  const [word, look] = PROTOCOL.find(([w]) => line.startsWith(w)) ?? []
  const part = (text: string, label: string | undefined): string =>
    label ? `<strong class="md-label">${esc(label)}</strong>${inline(text.slice(label.length))}` : inline(text)
  let pieces = cut ? points(line) : [line]
  // Emphasis that runs over a cut would show its marks: such a line stays whole.
  if (pieces.length > 1 && pieces.map(inline).join('') !== inline(line)) pieces = [line]
  const many = pieces.length > 1
  const body = many
    ? pieces.map((p, k) => `<span class="md-point">${part(p, (k === 0 ? word : undefined) ?? LABEL.exec(p)?.[0])}</span>`).join('')
    : part(line, word)
  return `<span class="md-line${look ? ` ${look}` : ''}${many ? ' has-points' : ''}" data-line="${i}">${body}</span>`
}

/** Each block carries `data-line`, the source line a click puts the caret on. Notes (`field` 'note') get a copy button per code block. */
export function renderMarkdown(markdown: string, field: TextField | 'note'): string {
  const out: string[] = []
  // Split on `\n` like the checklist helpers in the model (so a box keeps its index); a CRLF line's `\r` is not text, and `.` would not match it.
  const lines = markdown.split('\n').map((line) => line.replace(/\r$/, ''))
  let list: 'ul' | 'ol' | null = null
  // In a numbered list: the last number at each depth, and the one the browser gave the item before.
  let counts: number[] = []
  let counted = 0
  let paragraph: string[] = []
  let paragraphEnd = 0
  let quote: string[] = []
  let quoteEnd = 0
  let fence: { lang: string; lines: string[]; indent: number; nested: boolean; ticks: number; char: '`' | '~' } | null = null
  let table: { aligns: string[]; rows: string[] } | null = null
  let checkIndex = -1

  const closeParagraph = (): void => {
    // A paragraph of one plain line needs no entry of its own: the `<p>` carries its line.
    const bare = `<span class="md-line" data-line="${paragraphEnd}">`
    const body = paragraph.length === 1 && paragraph[0].startsWith(bare) ? paragraph[0].slice(bare.length, -'</span>'.length) : paragraph.join('')
    if (paragraph.length) out.push(`<p data-line="${paragraphEnd}">${body}</p>`)
    paragraph = []
  }
  const closeQuote = (): void => {
    if (quote.length) out.push(`<blockquote data-line="${quoteEnd}">${quote.join('<br>')}</blockquote>`)
    quote = []
  }
  const closeList = (): void => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  const closeTable = (): void => {
    if (table) out.push(`<div class="md-table"><table>${table.rows.join('')}</tbody></table></div>`)
    table = null
  }
  const closeBlocks = (): void => {
    closeParagraph()
    closeQuote()
    closeList()
    closeTable()
  }
  const openList = (kind: 'ul' | 'ol', start = 1): void => {
    closeParagraph()
    closeQuote()
    if (list === kind) return
    closeList()
    out.push(`<${kind} class="md-list"${start !== 1 ? ` start="${start}"` : ''}>`)
    list = kind
    counts = []
    counted = start - 1
  }
  const row = (line: string, i: number, tag: 'th' | 'td', aligns: string[]): string =>
    `<tr data-line="${i}">${cells(line)
      .map((c, k) => `<${tag}${aligns[k] ? ` class="${aligns[k]}"` : ''}>${inline(c)}</${tag}>`)
      .join('')}</tr>`
  const fenced = (block: { lang: string; lines: string[]; nested: boolean }, end: number): string => {
    const pre = `<pre data-line="${end}"><code>${esc(block.lines.join('\n'))}</code></pre>`
    const lang = block.lang ? `<span class="md-lang">${esc(block.lang)}</span>` : ''
    const html =
      field === 'note'
        ? `<div class="md-code"><span class="md-code-bar">${lang}<button class="md-copy" type="button" data-note-action="copy-code" title="Copy code" aria-label="Copy code">${COPY_ICON}</button></span>${pre}</div>`
        : pre
    return block.nested ? `<li class="md-nested">${html}</li>` : html
  }

  let skip = -1
  lines.forEach((line, i) => {
    if (i === skip) return
    const isCheck = CHECK_LINE.test(line)
    if (isCheck) checkIndex++
    if (fence) {
      if (closesFence(line, fence.ticks, fence.char)) {
        out.push(fenced(fence, i - 1))
        fence = null
      } else {
        const { indent } = fence
        fence.lines.push(line.replace(/^[ \t]+/, (ws) => ws.slice(indent)))
      }
      return
    }
    const open = FENCE_OPEN.exec(line)
    if (open && !(open[2][0] === '`' && open[4].includes('`'))) {
      // An indented fence right under a list item stays in the list; its lines drop the item's indentation, up to the opener's.
      const nested = list !== null && open[1].length > 0
      if (!nested) closeBlocks()
      fence = { lang: open[3], lines: [], indent: open[1].length, nested, ticks: open[2].length, char: open[2][0] as '`' | '~' }
      return
    }
    if (table) {
      if (line.includes('|') && line.trim()) {
        table.rows.push(row(line, i, 'td', table.aligns))
        return
      }
      closeTable()
    }
    if (line.includes('|') && TABLE_RULE.test(lines[i + 1] ?? '') && lines[i + 1].includes('|')) {
      closeBlocks()
      const aligns = cells(lines[i + 1]).map((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''
      )
      table = { aligns, rows: [`<thead>${row(line, i, 'th', aligns)}</thead><tbody>`] }
      skip = i + 1
      return
    }
    const task = /^(\s*)[-*+]\s+\[( |x|X)\]\s?(.*)$/.exec(line)
    if (isCheck && task) {
      openList('ul')
      const done = task[2] !== ' '
      out.push(
        `<li class="md-task d${depth(task[1])}${done ? ' is-done' : ''}" data-line="${i}"><button class="check sm" type="button" role="checkbox" aria-checked="${done}" aria-label="${esc(task[3] || 'Checklist item')}" data-action="check-item" data-field="${field}" data-index="${checkIndex}">${CHECK_ICON}</button><span>${inline(task[3])}</span></li>`
      )
      return
    }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    if (bullet) {
      openList('ul')
      out.push(`<li class="d${depth(bullet[1])}" data-line="${i}">${inline(bullet[2])}</li>`)
      return
    }
    const ordered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line)
    if (ordered) {
      const written = Number(ordered[2])
      openList('ol', written)
      // All depths share one <ol>, which the browser counts through: an item it would number wrong says its own number.
      const at = depth(ordered[1])
      const number = counts[at] === undefined ? written : counts[at] + 1
      // Its own place, also when the indent skips a depth; the deeper ones start again.
      counts = counts.slice(0, at)
      counts[at] = number
      const value = number === counted + 1 ? '' : ` value="${number}"`
      counted = number
      out.push(`<li class="d${at}"${value} data-line="${i}">${inline(ordered[3])}</li>`)
      return
    }
    closeList()
    const quoted = /^\s*>\s?(.*)$/.exec(line)
    if (quoted) {
      closeParagraph()
      quote.push(inline(quoted[1]))
      quoteEnd = i
      return
    }
    closeQuote()
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      closeParagraph()
      out.push(`<p class="md-h md-h${Math.min(3, heading[1].length)}" data-line="${i}">${inline(heading[2].replace(/(?<!\s)\s+#+\s*$/, ''))}</p>`)
      return
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      closeParagraph()
      out.push(`<hr data-line="${i}">`)
      return
    }
    if (!line.trim()) {
      closeParagraph()
      return
    }
    paragraph.push(proseLine(line, i, field === 'notes'))
    paragraphEnd = i
  })
  if (fence) out.push(fenced(fence, lines.length - 1))
  closeBlocks()
  return out.join('')
}

export function lineEndOffset(text: string, line: number): number {
  const lines = text.split('\n')
  if (!Number.isInteger(line) || line < 0 || line >= lines.length) return text.length
  return lines.slice(0, line + 1).join('\n').length
}

/** What Enter inserts after `line`: the next list marker, `''` to end an empty item, or null. */
export function continueList(line: string): string | null {
  const task = /^(\s*)([-*+])\s+\[[ xX]\]\s*(.*)$/.exec(line)
  if (task) return task[3] ? `${task[1]}${task[2]} [ ] ` : ''
  const bullet = /^(\s*)([-*+])\s+(.*)$/.exec(line)
  if (bullet) return bullet[3] ? `${bullet[1]}${bullet[2]} ` : ''
  const ordered = /^(\s*)(\d+)([.)])\s+(.*)$/.exec(line)
  if (ordered) return ordered[4] ? `${ordered[1]}${Number(ordered[2]) + 1}${ordered[3]} ` : ''
  return null
}
