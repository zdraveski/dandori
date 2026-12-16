// Words and characters of a note's text, for the line under it. No DOM here.
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })

/** The most one call of a segmenter is given: its cost grows faster than the text, so a long note goes in pieces. */
const PIECE = 1000

/** `line` in pieces of at most PIECE, cut at a space where there is one and never inside a surrogate pair. */
function* pieces(line: string): Generator<string> {
  let from = 0
  while (line.length - from > PIECE) {
    const space = line.lastIndexOf(' ', from + PIECE - 1)
    let to = space >= from ? space + 1 : from + PIECE
    if (/[\ud800-\udbff]/.test(line[to - 1])) to--
    yield line.slice(from, to)
    from = to
  }
  if (from < line.length) yield line.slice(from)
}

export type Count = { words: number; chars: number }

let last: { text: string; count: Count } | null = null

/** Characters are what a reader sees as one (an emoji is one), line breaks left out; words follow the language's rules, so CJK counts without spaces. The newest text's count is kept. */
export function countText(text: string): Count {
  if (last?.text === text) return last.count
  const count = { words: 0, chars: 0 }
  for (const line of text.split(/\r?\n/))
    for (const piece of pieces(line)) {
      if (/^[\x20-\x7e\t]*$/.test(piece)) count.chars += piece.length
      else for (const _ of graphemes.segment(piece)) count.chars++
      for (const part of words.segment(piece)) if (part.isWordLike) count.words++
    }
  last = { text, count }
  return count
}

const many = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`

export const statsLine = (text: string): string => {
  const { words: w, chars } = countText(text)
  return `${many(w, 'word')} · ${many(chars, 'character')}`
}
