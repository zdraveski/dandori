// Short per-project addresses such as `WEB-12`.
import { REF_PATTERN, type Todo } from './model'

export const REFS_KEY = 'refs'

/** Prefix of to-dos without a project. */
export const NO_PROJECT_PREFIX = 'K'

/** A prefix given in Settings or `.dandori/config.json`: 2–6 uppercase letters or digits, starting with a letter. */
export const PREFIX_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/

/**
 * `prefixes`: lower-case project → its prefix, kept even when the project empties; `next`: prefix → next number;
 * `former`: prefixes a project used before (its to-dos keep them); `retired`: prefixes of deleted projects, never
 * given again, whose to-dos keep their refs without a project.
 */
export type RefState = { prefixes: Record<string, string>; next: Record<string, number>; former?: Record<string, string[]>; retired?: string[]; moved?: Record<string, string> }

/**
 * `moved` (inside RefState): a ref a to-do gave up when its project changed → that to-do's id, so a report line naming the
 * address an agent was given still finds it. Numbers are never reused, so an old ref names one to-do for good; the newest MOVED_MAX are kept.
 */
export const MOVED_MAX = 500

/** Numbers stop counting here: a file's address past it (a typo, a generated id) is kept, but new to-dos are not numbered after it. */
const NEXT_MAX = 1e14

const isPrefix = (value: unknown): value is string => typeof value === 'string' && PREFIX_PATTERN.test(value)

/** Only a project's own entry: one may be named `constructor`. */
const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  record && Object.hasOwn(record, key) ? record[key] : undefined

export function parseRefState(value: unknown): RefState {
  const r = typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const record = <T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => ok(x))) : {}
  const retired = Array.isArray(r.retired) ? [...new Set(r.retired.filter(isPrefix))] : []
  const former: Record<string, string[]> =
    typeof r.former === 'object' && r.former !== null && !Array.isArray(r.former)
      ? Object.fromEntries(
          Object.entries(r.former).flatMap(([key, list]): [string, string[]][] => {
            const prefixes = Array.isArray(list) ? [...new Set(list.filter(isPrefix))] : []
            return prefixes.length ? [[key, prefixes]] : []
          })
        )
      : {}
  const moved = record(r.moved, (x): x is string => typeof x === 'string' && x !== '')
  return {
    prefixes: record(r.prefixes, isPrefix),
    next: record(r.next, (x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0 && x <= NEXT_MAX),
    ...(Object.keys(former).length ? { former } : {}),
    ...(retired.length ? { retired } : {}),
    ...(Object.keys(moved).length ? { moved } : {})
  }
}

/**
 * Gives a project `prefix`, keeping its old one in `former` so its to-dos keep their addresses. Refuses a prefix that is
 * invalid, used by another project, or was a deleted project's. `names` holds the projects as written, for the refusal.
 */
export function setPrefix(
  state: RefState,
  project: string,
  prefix: string,
  names: readonly string[] = [],
  todos: readonly Pick<Todo, 'ref' | 'project'>[] = []
): RefState | { error: string } {
  const value = typeof prefix === 'string' ? prefix.trim() : ''
  if (!PREFIX_PATTERN.test(value)) return { error: 'prefix must be 2 to 6 uppercase letters or digits, starting with a letter' }
  const key = project.toLowerCase()
  const owner =
    Object.entries(state.prefixes).find(([other, used]) => other !== key && used === value) ??
    Object.entries(state.former ?? {}).find(([other, list]) => other !== key && list.includes(value))
  if (owner) return { error: `prefix ${value} is used by ${names.find((n) => n.toLowerCase() === owner[0]) ?? owner[0]}` }
  if (state.retired?.includes(value)) return { error: `prefix ${value} was used by a deleted project` }
  const old = own(state.prefixes, key)
  if (old === value) return state
  // A prefix only a to-do read from a file carries: taking it would renumber that to-do.
  if (!own(state.former ?? {}, key)?.includes(value) && todos.some((t) => t.project?.toLowerCase() !== key && parseRef(t.ref)?.prefix === value)) {
    return { error: `prefix ${value} is on a to-do of another project` }
  }
  const former: Record<string, string[]> = Object.assign(Object.create(null), state.former)
  const history = [...new Set([...(own(former, key) ?? []), ...(old ? [old] : [])])].filter((p) => p !== value)
  if (history.length) former[key] = history
  else delete former[key]
  return {
    prefixes: { ...state.prefixes, [key]: value },
    next: { ...state.next },
    ...(Object.keys(former).length ? { former: { ...former } } : {}),
    ...(state.retired?.length ? { retired: state.retired } : {}),
    ...(state.moved ? { moved: state.moved } : {})
  }
}

/** A renamed project keeps its prefix and its former ones, so its future to-dos keep their series; a prefix left under the new name retires. */
export function renamePrefix(state: RefState, from: string, to: string): RefState {
  const [old, key] = [from.toLowerCase(), to.toLowerCase()]
  if (old === key) return state
  const prefix = own(state.prefixes, old)
  const before = own(state.former, old)
  if (prefix === undefined && !before?.length) return state
  const prefixes: Record<string, string> = Object.assign(Object.create(null), state.prefixes)
  delete prefixes[old]
  const stale = prefix !== undefined ? own(prefixes, key) : undefined
  if (prefix !== undefined) prefixes[key] = prefix
  const { former: was, ...rest } = state
  const former: Record<string, string[]> = Object.assign(Object.create(null), was)
  if (before?.length) former[key] = [...new Set([...(own(former, key) ?? []), ...before])]
  delete former[old]
  const next: RefState = { ...rest, prefixes: { ...prefixes }, ...(Object.keys(former).length ? { former: { ...former } } : {}) }
  return stale ? withRetired(next, stale) : next
}

/** A deleted project's prefixes are never given again; its to-dos keep their refs. */
export function retirePrefix(state: RefState, project: string): RefState {
  const key = project.toLowerCase()
  const prefix = own(state.prefixes, key)
  const before = own(state.former, key)
  if (prefix === undefined && !before?.length) return state
  const { [key]: _prefix, ...prefixes } = state.prefixes
  const { former: was, ...rest } = state
  const former = { ...was }
  delete former[key]
  const retired = [...new Set([...(state.retired ?? []), ...[prefix, ...(before ?? [])].filter(isPrefix)])]
  return { ...rest, prefixes, ...(Object.keys(former).length ? { former } : {}), ...(retired.length ? { retired } : {}) }
}

const withRetired = (state: RefState, prefix: string): RefState => ({
  ...state,
  retired: [...new Set([...(state.retired ?? []), prefix])]
})

export function parseRef(ref: string): { prefix: string; number: number } | null {
  const match = REF_PATTERN.exec(ref)
  return match ? { prefix: match[1], number: Number(match[2]) } : null
}

/** Prefixes to try for a project, best first, each 2–4 uppercase letters or digits, starting with a letter. */
export function prefixCandidates(project: string): string[] {
  const words = project
    .normalize('NFKD')
    // The accents it splits off would else break a word apart.
    .replace(/\p{M}/gu, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
  // A prefix starts with a letter, so a name that starts with a digit is given one.
  if (/^[0-9]/.test(words[0] ?? '')) words.unshift('P')
  const compact = words.join('') || 'PRJ'
  const initials = words.map((w) => w[0]).join('')
  const base = words.length > 1 && initials.length >= 2 ? initials.slice(0, 4) : compact.slice(0, 3)
  const numbered = Array.from({ length: 98 }, (_, i) => `${base.slice(0, i < 8 ? 3 : 2)}${i + 2}`)
  const all = [base, compact.slice(0, 3), compact.slice(0, 4), compact.slice(0, 2), ...numbered]
  const valid = [...new Set(all)].filter((p) => p.length <= 4 && PREFIX_PATTERN.test(p))
  return valid.length ? valid : ['PRJ']
}

/**
 * Gives every to-do a ref with its project's prefix. An address read from a file is kept as written when it is valid
 * and no other to-do has it; missing and duplicate refs get the prefix's next number, oldest to-do first. Numbers are
 * never reused, and numbering continues after any address a file has (up to NEXT_MAX). A to-do without a project keeps a ref of a deleted
 * project's (retired) prefix.
 */
export function withRefs(todos: readonly Todo[], state: RefState): { todos: Todo[]; state: RefState; changed: boolean } {
  // No prototype: a project named `constructor` or `__proto__` must not read or set an inherited member.
  const prefixes: Record<string, string> = Object.assign(Object.create(null), state.prefixes)
  const next: Record<string, number> = Object.assign(Object.create(null), state.next)
  const former: Record<string, string[]> = Object.assign(Object.create(null), state.former)
  const retired = new Set(state.retired)
  const prefixOf = (project: string | null): string => {
    if (!project) return NO_PROJECT_PREFIX
    const key = project.toLowerCase()
    if (!Object.hasOwn(prefixes, key)) {
      // Also one another project's to-do carries (from a file): a new project must not renumber it.
      const carried = todos.filter((t) => t.project?.toLowerCase() !== key).flatMap((t) => parseRef(t.ref)?.prefix ?? [])
      const blocked = new Set([NO_PROJECT_PREFIX, ...Object.values(prefixes), ...Object.values(former).flat(), ...carried])
      // A re-created project takes back a retired prefix its own to-dos read from a file still hold, unless another to-do or project carries it.
      const reclaimed = todos
        .filter((t) => t.project?.toLowerCase() === key)
        .map((t) => parseRef(t.ref)?.prefix)
        .find((p) => p !== undefined && retired.has(p) && !blocked.has(p))
      const taken = new Set([...blocked, ...retired])
      const fallbackPrefix = (): string => {
        for (let n = 1; ; n++) {
          const p = `P${n.toString(36).toUpperCase()}`
          if (PREFIX_PATTERN.test(p) && !taken.has(p)) return p
        }
      }
      prefixes[key] = reclaimed ?? prefixCandidates(project).find((p) => !taken.has(p)) ?? fallbackPrefix()
      retired.delete(prefixes[key])
    }
    return prefixes[key]
  }
  /** A prefix an active project has or had, or No project's. A retired one is free for an address read from a file, and may be taken back. */
  const owned = (prefix: string): boolean =>
    prefix === NO_PROJECT_PREFIX || Object.values(prefixes).includes(prefix) || Object.values(former).some((list) => list.includes(prefix))
  /** A to-do keeps its address under its project's current or former prefix, or a prefix nobody owns (as a file may have). */
  const keeps = (t: Todo, prefix: string): boolean => {
    const own = parseRef(t.ref)?.prefix
    if (!own) return false
    if (own === prefix) return true
    return (t.project ? (former[t.project.toLowerCase()] ?? []) : []).includes(own) || !owned(own)
  }
  for (const t of todos) {
    const ref = parseRef(t.ref)
    if (ref && ref.number < NEXT_MAX) next[ref.prefix] = Math.max(next[ref.prefix] ?? 1, ref.number + 1)
  }
  const oldestFirst = todos.map((t, i) => ({ t, i })).sort((a, b) => a.t.createdAt - b.t.createdAt || a.i - b.i)
  const seen = new Set<string>()
  const held = new Set(todos.map((t) => t.ref))
  const refs = new Map<string, string>()
  const moved = { ...state.moved }
  for (const { t } of oldestFirst) {
    const prefix = prefixOf(t.project)
    if (keeps(t, prefix) && !seen.has(t.ref)) {
      seen.add(t.ref)
      continue
    }
    // A valid ref nobody else holds is an address someone may still use: keep it findable.
    if (parseRef(t.ref) && !seen.has(t.ref) && !todos.some((o) => o.id !== t.id && o.ref === t.ref)) {
      delete moved[t.ref]
      moved[t.ref] = t.id
    }
    let number = next[prefix] ?? 1
    // Only an address past NEXT_MAX can be ahead of the counter.
    while (held.has(`${prefix}-${number}`)) number++
    next[prefix] = number + 1
    refs.set(t.id, `${prefix}-${number}`)
    seen.add(`${prefix}-${number}`)
  }
  const movedList = Object.entries(moved).slice(-MOVED_MAX)
  const out: RefState = {
    prefixes: { ...prefixes },
    next: { ...next },
    ...(Object.keys(former).length ? { former: { ...former } } : {}),
    ...(retired.size ? { retired: [...retired] } : {}),
    ...(movedList.length ? { moved: Object.fromEntries(movedList) } : {})
  }
  const changed = refs.size > 0 || JSON.stringify(out) !== JSON.stringify(state)
  return {
    todos: refs.size ? todos.map((t) => (refs.has(t.id) ? { ...t, ref: refs.get(t.id)! } : t)) : [...todos],
    state: out,
    changed
  }
}

/** Case-insensitive; with `state`, an address the to-do gave up when it changed project finds it too (its current ref wins). */
export const findByRef = (todos: readonly Todo[], ref: string, state?: Pick<RefState, 'moved'>): Todo | undefined => {
  const key = ref.trim().toUpperCase()
  const own = todos.find((t) => t.ref && t.ref === key)
  if (own || !state?.moved) return own
  const id = state.moved[key]
  return id === undefined ? undefined : todos.find((t) => t.id === id)
}
