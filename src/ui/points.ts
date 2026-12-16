// Cuts a dense line of prose into its sentences and `;` clauses, for display only: the pieces join back to the line.

/** A line this long or shorter is never cut. */
const SHORT = 100

/** Words whose full stop does not end a sentence; one with a dot inside (`e.g`) or of one letter never does either. */
const ABBREVIATION = /(?:^|[\s(])(?:\p{L}|\S*\p{L}\.\p{L}+|vs|cf|etc|mr|mrs|ms|dr|prof|st|no|nr|fig|approx|incl|excl|max|min|ca)$/iu

export function points(line: string): string[] {
  if (line.length <= SHORT) return [line]
  const pieces: string[] = []
  let from = 0
  let depth = 0
  let closer = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (closer) {
      // A `'` followed by a letter is an apostrophe.
      if (line.startsWith(closer, i) && !(c === "'" && /\p{L}/u.test(line[i + 1] ?? ''))) {
        i += closer.length - 1
        closer = ''
      }
      continue
    }
    if (line.startsWith('**', i) || line.startsWith('~~', i)) {
      closer = line.slice(i, i + 2)
      i++
    } else if (c === '`' || c === '"') closer = c
    else if (c === '“') closer = '”'
    else if (c === '‘') closer = '’'
    else if (c === "'" && /(?:^|[\s([{:])$/.test(line.slice(0, i))) closer = c
    else if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1)
    else if (depth === 0 && '.!?;'.includes(c)) {
      const space = /^ +/.exec(line.slice(i + 1))?.[0]
      if (!space) continue
      const next = i + 1 + space.length
      // After a sentence the next one starts with a capital, a digit or a quote.
      if (next >= line.length || (c !== ';' && !/[\p{Lu}\d`"'“‘]/u.test(line[next]))) continue
      // Only the last word is tested: the whole piece would be read again at every full stop.
      if (c === '.' && ABBREVIATION.test(line.slice(Math.max(from, line.lastIndexOf(' ', i - 1)), i))) continue
      pieces.push(line.slice(from, next))
      from = next
    }
  }
  pieces.push(line.slice(from))
  return pieces
}
