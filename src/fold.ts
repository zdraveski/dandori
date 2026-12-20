// How the searches compare text: lower case, accents (and any combining mark) gone. Pure, with no import, so the to-do
// search (model.ts) and the notes search (ui/notes-search.ts) share it.

/** One character as the search sees it: lower case, accents (and any combining mark) gone. ASCII takes a short way. */
export function foldChar(ch: string): string {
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
