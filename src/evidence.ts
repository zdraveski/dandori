// Pure parsers and formatters for on-demand Review evidence (git diff, untracked files, optional PR status).
// Shared by worker and panel: no node: imports allowed here.

export type PrState = 'OPEN' | 'MERGED' | 'CLOSED'
export type PrInfo = { number: number; url: string; state: PrState; isDraft: boolean }
export type Evidence = {
  files: number
  added: number
  removed: number
  untracked: number
  dirty: boolean
  branch: string | null
  base: string | null
  pr: PrInfo | null
  /** True once the user explicitly checked GitHub PR status for this snapshot. */
  prChecked: boolean
  checkedAt: number
}

const VALID_STATES: ReadonlySet<string> = new Set(['OPEN', 'MERGED', 'CLOSED'])

/** Parses `git diff --shortstat` output; empty string is a clean diff (0/0/0), unrecognized non-empty text returns null. */
export function parseShortstat(output: string): { files: number; added: number; removed: number } | null {
  const trimmed = output.trim()
  if (!trimmed) return { files: 0, added: 0, removed: 0 }
  const filesMatch = /(\d+)\s+files?\s+changed/.exec(trimmed)
  if (!filesMatch) return null
  const addedMatch = /(\d+)\s+insertions?\(\+\)/.exec(trimmed)
  const removedMatch = /(\d+)\s+deletions?\(-\)/.exec(trimmed)
  return {
    files: Number(filesMatch[1]),
    added: addedMatch ? Number(addedMatch[1]) : 0,
    removed: removedMatch ? Number(removedMatch[1]) : 0
  }
}

/** Counts non-empty lines from `git ls-files --others --exclude-standard`. */
export function parseUntracked(output: string): number {
  if (!output.trim()) return 0
  return output.split(/\r?\n/).filter((line) => line.trim().length > 0).length
}

/** Validates a git branch/ref name before passing `<base>...HEAD` to git (never leading `-`, whitespace, `..`, or controls). */
export function safeRef(ref: string): string | null {
  const t = ref.trim()
  if (!t || t.length > 200) return null
  if (t.startsWith('-') || t.includes('..') || t.includes('@{') || /[\s\u0000-\u001f\u007f~^:?*[\]\\]/.test(t)) return null
  return t
}

/** Parses `gh pr view --json number,url,state,isDraft`; validates URL protocol and fields, omitting untrusted PR titles. */
export function parsePrJson(output: string): PrInfo | null {
  let raw: unknown
  try {
    raw = JSON.parse(output)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const num = typeof r.number === 'number' && Number.isInteger(r.number) && r.number > 0 ? r.number : null
  const url = typeof r.url === 'string' && /^https?:\/\/\S+$/i.test(r.url.trim()) ? r.url.trim() : null
  const state = typeof r.state === 'string' && VALID_STATES.has(r.state) ? (r.state as PrState) : null
  if (!num || !url || !state) return null
  return { number: num, url, state, isDraft: r.isDraft === true }
}

/** Validates an `Evidence` object received across the worker/panel boundary. */
export function parseEvidence(raw: unknown): Evidence | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)
  const files = count(r.files)
  const added = count(r.added)
  const removed = count(r.removed)
  const untracked = count(r.untracked)
  const checkedAt = typeof r.checkedAt === 'number' && Number.isFinite(r.checkedAt) ? r.checkedAt : null
  if (files === null || added === null || removed === null || untracked === null || checkedAt === null) return null
  const pr = r.pr ? parsePrJson(JSON.stringify(r.pr)) : null
  return {
    files,
    added,
    removed,
    untracked,
    dirty: r.dirty === true,
    branch: typeof r.branch === 'string' && r.branch ? r.branch : null,
    base: typeof r.base === 'string' && r.base ? r.base : null,
    pr,
    prChecked: r.prChecked === true,
    checkedAt
  }
}

/** Plain-language summary of changed and untracked files, e.g. `3 files changed (+42 / −10), 2 new`. */
export function evidenceSummary(e: Evidence): string {
  const parts: string[] = []
  if (e.files > 0) {
    const delta: string[] = []
    if (e.added > 0) delta.push(`+${e.added}`)
    if (e.removed > 0) delta.push(`−${e.removed}`)
    const word = e.files === 1 ? '1 file changed' : `${e.files} files changed`
    parts.push(delta.length ? `${word} (${delta.join(' / ')})` : word)
  }
  if (e.untracked > 0) {
    parts.push(e.files > 0 ? `${e.untracked} new` : e.untracked === 1 ? '1 new file' : `${e.untracked} new files`)
  }
  if (!parts.length) return 'Working tree clean'
  return parts.join(', ')
}

/** Short label for a GitHub PR chip: `PR #42 · Open`, `PR #42 · Draft`, `PR #42 · Merged`, `PR #42 · Closed`. */
export function prLabel(pr: PrInfo): string {
  const state = pr.state === 'OPEN' ? (pr.isDraft ? 'Draft' : 'Open') : pr.state === 'MERGED' ? 'Merged' : 'Closed'
  return `PR #${pr.number} · ${state}`
}
