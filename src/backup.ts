// Export and restore: everything a user would not want to lose, in one file. Restoring only adds what is missing.
import { parseTagColors, parseTodos, type TagColor, type Todo } from './model'
import { parseNotes, type Note } from './notes'
import { parseProjects, repoOwner, type Project } from './projects'
import { MOVED_MAX, NO_PROJECT_PREFIX, parseRef, parseRefState, type RefState } from './refs'
import { fitsItem } from './store'
import { parseTemplates, TEMPLATES_MAX, type Template } from './templates'
import { parseViews, TODAY_VIEW, VIEWS_MAX, type SavedView } from './views'
import { parseDefaultFolder } from './offers'

export type Backup = {
  todos: Todo[]
  notes: Note[]
  projects: Project[]
  refs: RefState
  tagColors: Record<string, TagColor>
  views: SavedView[]
  templates: Template[]
  defaultFolder: string | null
}

/** The most a file to restore may hold, in characters: far above what Orca lets a plugin store. */
export const EXPORT_MAX_BYTES = 20_000_000
const VERSION = 1

export type Counts = { todos: number; notes: number; projects: number; views: number; templates: number; colors: number }
/** `notes`: what was left out or changed, each a sentence. */
export type Report = { added: Counts; already: Counts; notes: string[] }

/** A link or repository URL without a user or token in it. */
const bare = (url: string): string => url.replace(/^(https?:\/\/)[^/?#\s]*@/i, '$1')

export function buildExport(data: Backup, now: number): string {
  return JSON.stringify(
    {
      app: 'dandori',
      version: VERSION,
      exportedAt: new Date(now).toISOString(),
      ...data,
      todos: data.todos.map((t) => ({ ...t, links: t.links.map(bare) })),
      projects: data.projects.map((p) => (p.repo ? { ...p, repo: bare(p.repo) } : p))
    },
    null,
    1
  )
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => Object.hasOwn(y, k) && equal(x[k], y[k]))
}

/** Every field the file holds reads back as written: the parser dropped, cut or replaced nothing. */
const kept = (raw: unknown, read: unknown): boolean => isRecord(raw) && isRecord(read) && Object.keys(raw).every((k) => equal(raw[k], read[k]))

/** The section as its parser reads it, or null when the parser would not take every item as written. */
function strict<T>(raw: unknown, parse: (value: unknown) => T[]): T[] | null {
  if (!Array.isArray(raw)) return null
  const read = parse(raw)
  return read.length === raw.length && raw.every((item, i) => kept(item, read[i])) ? read : null
}

export function parseExport(text: string): Backup | { error: string } {
  if (text.length > EXPORT_MAX_BYTES) return { error: `The file is too big to be a Dandori export (over ${EXPORT_MAX_BYTES / 1_000_000} MB).` }
  let file: unknown
  try {
    // Without the byte order mark an editor on Windows may add.
    file = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    file = null
  }
  if (!isRecord(file) || file.app !== 'dandori') return { error: 'This is not a Dandori export.' }
  if (file.version !== VERSION) return { error: 'This export is from a newer version of Dandori. Update Dandori first.' }
  const damaged = (part: string): { error: string } => ({ error: `The file's ${part} cannot be read, so nothing was restored.` })
  // Check duplicate todo IDs before strict() because parseTodos deduplicates IDs.
  if (Array.isArray(file.todos)) {
    const rawIds = file.todos.map((r) => (isRecord(r) && typeof r.id === 'string' ? r.id : null)).filter((id): id is string => id !== null)
    if (new Set(rawIds).size !== rawIds.length) return { error: "The file's todos hold one id twice, so nothing was restored." }
  }
  // Parents are checked at the merge, so the parser must not clear them here.
  const todos = strict(file.todos, (v) => {
    const read = parseTodos(v)
    const parents = new Map((v as Partial<Todo>[]).map((r) => [r?.id, r?.parentId]))
    return read.map((t) => {
      const parentId = parents.get(t.id)
      return typeof parentId === 'string' ? { ...t, parentId } : t
    })
  })
  if (!todos) return damaged('todos')
  const notes = strict(file.notes, parseNotes)
  if (!notes) return damaged('notes')
  const projects = strict(file.projects, parseProjects)
  if (!projects) return damaged('projects')
  const views = strict(file.views, parseViews)
  if (!views) return damaged('views')
  const templates = strict(file.templates, parseTemplates)
  if (!templates) return damaged('templates')
  if (!isRecord(file.tagColors) || !kept(file.tagColors, parseTagColors(file.tagColors))) return damaged('tagColors')
  if (!isRecord(file.refs)) return damaged('refs')
  if (file.defaultFolder !== null && typeof file.defaultFolder !== 'string') return damaged('defaultFolder')
  for (const [name, list] of [['todos', todos], ['notes', notes]] as const) {
    if (new Set(list.map((i) => i.id)).size !== list.length) return { error: `The file's ${name} hold one id twice, so nothing was restored.` }
    if (!list.every((i) => fitsItem(i as never))) return { error: `One of the file's ${name} is too big to store, so nothing was restored.` }
  }
  return { todos, notes, projects, refs: parseRefState(file.refs), tagColors: parseTagColors(file.tagColors), views, templates, defaultFolder: parseDefaultFolder(file.defaultFolder) }
}

/** `current`'s prefixes and counters with what `incoming` knows about the projects that are new here or have no prefix yet. */
function mergeRefs(current: Backup, incoming: Backup, todos: readonly Todo[]): RefState {
  const { refs: mine } = current
  const theirs = incoming.refs
  const prefixes = { ...mine.prefixes }
  const former = { ...mine.former }
  // A prefix a stored to-do carries stays free of new owners, or that to-do would be renumbered.
  const taken = new Set([NO_PROJECT_PREFIX, ...Object.values(prefixes), ...Object.values(former).flat(), ...(mine.retired ?? []), ...current.todos.flatMap((t) => parseRef(t.ref)?.prefix ?? [])])
  for (const project of incoming.projects) {
    const key = project.name.toLowerCase()
    if (Object.hasOwn(prefixes, key)) continue
    const prefix = Object.hasOwn(theirs.prefixes, key) ? theirs.prefixes[key] : undefined
    if (prefix && !taken.has(prefix)) {
      prefixes[key] = prefix
      taken.add(prefix)
    }
    const old = (theirs.former && Object.hasOwn(theirs.former, key) ? theirs.former[key] : []).filter((p) => !taken.has(p))
    if (old.length) former[key] = [...(Object.hasOwn(former, key) ? former[key] : []), ...old]
    old.forEach((p) => taken.add(p))
  }
  const retired = [...(mine.retired ?? []), ...(theirs.retired ?? []).filter((p) => !taken.has(p))]
  const next = { ...mine.next }
  for (const [prefix, n] of Object.entries(theirs.next)) next[prefix] = Math.max(Object.hasOwn(next, prefix) ? next[prefix] : 1, n)
  const inUse = new Set(todos.map((t) => t.ref))
  // Theirs-only entries first, so the trim cuts those and never an address this install still keeps.
  const moved = [
    ...Object.entries(theirs.moved ?? {}).filter(([ref]) => !inUse.has(ref) && !Object.hasOwn(mine.moved ?? {}, ref)),
    ...Object.entries(mine.moved ?? {})
  ].slice(-MOVED_MAX)
  return {
    prefixes,
    next,
    ...(Object.keys(former).length ? { former } : {}),
    ...(retired.length ? { retired } : {}),
    ...(moved.length ? { moved: Object.fromEntries(moved) } : {})
  }
}

/** `current` with everything of `incoming` it lacks. Nothing of `current` is changed or removed. */
export function mergeExport(current: Backup, incoming: Backup): { data: Backup; report: Report } {
  const notes: string[] = []
  const missing = <T>(mine: readonly T[], theirs: readonly T[], id: (item: T) => string): T[] => {
    const have = new Set(mine.map(id))
    return theirs.filter((item) => !have.has(id(item)))
  }

  // A restored to-do takes no address a stored one holds or gave up; `withRefs` numbers it again.
  const held = new Set(current.todos.map((t) => t.ref))
  const moved = current.refs.moved ?? {}
  const found = missing(current.todos, incoming.todos, (t) => t.id)
  const byId = new Map([...found, ...current.todos].map((t) => [t.id, t]))
  const newTodos = found.map((t) => {
    const parent = t.parentId ? byId.get(t.parentId) : undefined
    const taken = held.has(t.ref) || (Object.hasOwn(moved, t.ref) && moved[t.ref] !== t.id)
    return {
      ...t,
      ref: taken ? '' : t.ref,
      // Sub-issues go one level deep.
      parentId: parent && !parent.parentId ? t.parentId : null,
      // No agent is running because a file says one was, and a terminal still open must not move it.
      sessions: t.sessions.map((s) => ({ ...s, terminalId: null, sessionId: null, state: null }))
    }
  })
  const todos = [...current.todos, ...newTodos]

  // Newest first, as notes are kept; the stored ones keep their order.
  const newNotes = missing(current.notes, incoming.notes, (n) => n.id)
  const allNotes = [...current.notes]
  for (const note of newNotes) {
    const at = allNotes.findIndex((n) => n.createdAt < note.createdAt)
    allNotes.splice(at < 0 ? allNotes.length : at, 0, note)
  }

  const newProjects: Project[] = []
  for (const p of missing(current.projects, incoming.projects, (p) => p.name.toLowerCase())) {
    const { check, ...rest } = p
    // Connecting writes files and a check command runs by itself: neither comes from a file unasked.
    if (p.folder) notes.push(`${p.name}: its folder ${p.folder} is not connected again. Connect it in Projects.`)
    if (check) notes.push(`${p.name}: its check command was not restored. Set it again if you want it.`)
    // One repo is one project's.
    const owner = p.repo ? repoOwner([...current.projects, ...newProjects], p.repo) : undefined
    if (owner) notes.push(`${p.name}: ${p.repo} is not linked to it, because ${owner.name} has that repo.`)
    newProjects.push({ ...rest, folder: null, ...(owner ? { repo: null } : {}) })
  }

  const newViews: SavedView[] = []
  const names = new Set([TODAY_VIEW, ...current.views].map((v) => v.name.toLowerCase()))
  for (const view of missing(current.views, incoming.views, (v) => v.id)) {
    if (names.has(view.name.toLowerCase())) notes.push(`The view ${view.name} was left out: a view has that name.`)
    else if (current.views.length + newViews.length >= VIEWS_MAX) notes.push(`The view ${view.name} was left out: ${VIEWS_MAX} views at most.`)
    else {
      newViews.push(view)
      names.add(view.name.toLowerCase())
    }
  }

  const lacking = missing(current.templates, incoming.templates, (t) => t.name)
  const newTemplates = lacking.slice(0, Math.max(0, TEMPLATES_MAX - current.templates.length))
  for (const t of lacking.slice(newTemplates.length)) notes.push(`The template ${t.name} was left out: ${TEMPLATES_MAX} templates at most.`)

  if (current.defaultFolder === null && incoming.defaultFolder) notes.push(`The default folder is now ${incoming.defaultFolder}.`)

  const newColors = Object.entries(incoming.tagColors).filter(([tag]) => !Object.hasOwn(current.tagColors, tag))

  const data: Backup = {
    todos,
    notes: allNotes,
    projects: [...current.projects, ...newProjects],
    refs: mergeRefs(current, incoming, todos),
    tagColors: Object.fromEntries([...Object.entries(current.tagColors), ...newColors]),
    views: [...current.views, ...newViews],
    templates: [...current.templates, ...newTemplates],
    defaultFolder: current.defaultFolder ?? incoming.defaultFolder
  }
  const added = { todos: newTodos.length, notes: newNotes.length, projects: newProjects.length, views: newViews.length, templates: newTemplates.length, colors: newColors.length }
  const already = {
    todos: incoming.todos.length - found.length,
    notes: incoming.notes.length - newNotes.length,
    projects: incoming.projects.length - newProjects.length,
    views: incoming.views.length - missing(current.views, incoming.views, (v) => v.id).length,
    templates: incoming.templates.length - lacking.length,
    colors: Object.keys(incoming.tagColors).length - newColors.length
  }
  return { data, report: { added, already, notes } }
}
