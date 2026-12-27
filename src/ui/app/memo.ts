// Render-path memoization for scope filtering, visible list filtering, and tab counts.
// Safe because `todos` and `projects` arrays are replaced immutably on every state update.
import { counts, matchesScope, scopesOf, visibleTodos, type Filter, type Narrow, type Scope, type Todo } from '../../model'
import { projectColors, projectRepos, type Project } from '../../projects'
import type { TagColor } from '../../model'

type Counts = ReturnType<typeof counts>
type Scopes = ReturnType<typeof scopesOf>

export type RenderMemo = {
  repos: (projects: readonly Project[]) => Map<string, string>
  colors: (projects: readonly Project[]) => Record<string, TagColor>
  find: (todos: readonly Todo[], id: string | null | undefined) => Todo | undefined
  scopes: (todos: readonly Todo[], projects: readonly Project[]) => Scopes
  scoped: (todos: readonly Todo[], projects: readonly Project[], scope: Scope) => Todo[]
  visible: (list: readonly Todo[], filter: Filter, query: string, narrow: Narrow) => Todo[]
  countsOf: (list: readonly Todo[]) => Counts
}

function narrowKey(n: Narrow): string {
  if (typeof n === 'string') return `${n}|any|manual`
  return `${n.priority ?? 'any'}|${n.due ?? 'any'}|${n.sort ?? 'manual'}`
}

export function createRenderMemo(): RenderMemo {
  let lastProjects: readonly Project[] | null = null
  let lastRepos = new Map<string, string>()

  let colorProjects: readonly Project[] | null = null
  let lastColors: Record<string, TagColor> = {}

  let indexTodos: readonly Todo[] | null = null
  let idIndex = new Map<string, Todo>()

  let scopesTodos: readonly Todo[] | null = null
  let scopesProjects: readonly Project[] | null = null
  let lastScopes: Scopes | null = null

  let scopeTodos: readonly Todo[] | null = null
  let scopeProjects: readonly Project[] | null = null
  let scopeCache = new Map<Scope, Todo[]>()

  let visList: readonly Todo[] | null = null
  let visValidUntil = 0
  let visCache = new Map<string, Todo[]>()

  const countCache = new WeakMap<readonly Todo[], { counts: Counts; validUntil: number }>()

  /** Earliest timestamp after `now` when snooze expiry or local midnight can change visibleTodos() or counts(). */
  function nextBoundary(list: readonly Todo[], now: number): number {
    const d = new Date(now)
    let next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
    for (const t of list) {
      if (!t.wait?.until) continue
      const at = Date.parse(t.wait.until)
      if (at > now && at < next) next = at
    }
    return next
  }

  const repos = (projects: readonly Project[]): Map<string, string> => {
    if (projects === lastProjects) return lastRepos
    lastProjects = projects
    lastRepos = projectRepos(projects)
    return lastRepos
  }

  const colors = (projects: readonly Project[]): Record<string, TagColor> => {
    if (projects === colorProjects) return lastColors
    colorProjects = projects
    lastColors = projectColors(projects)
    return lastColors
  }

  const find = (todos: readonly Todo[], id: string | null | undefined): Todo | undefined => {
    if (!id) return undefined
    if (todos !== indexTodos) {
      indexTodos = todos
      idIndex = new Map()
      for (const t of todos) idIndex.set(t.id, t)
    }
    return idIndex.get(id)
  }

  const scopes = (todos: readonly Todo[], projects: readonly Project[]): Scopes => {
    if (todos === scopesTodos && projects === scopesProjects && lastScopes) return lastScopes
    scopesTodos = todos
    scopesProjects = projects
    lastScopes = scopesOf(todos, projects)
    return lastScopes
  }

  const scoped = (todos: readonly Todo[], projects: readonly Project[], scope: Scope): Todo[] => {
    if (todos !== scopeTodos || projects !== scopeProjects) {
      scopeTodos = todos
      scopeProjects = projects
      scopeCache = new Map()
    }
    const hit = scopeCache.get(scope)
    if (hit) return hit
    const repoOf = repos(projects)
    const out = todos.filter((t) => matchesScope(t, scope, repoOf))
    scopeCache.set(scope, out)
    return out
  }

  const visible = (list: readonly Todo[], filter: Filter, query: string, narrow: Narrow): Todo[] => {
    const now = Date.now()
    if (list !== visList || now >= visValidUntil) {
      visList = list
      visValidUntil = nextBoundary(list, now)
      visCache = new Map()
    }
    const key = `${filter}\0${query}\0${narrowKey(narrow)}`
    const hit = visCache.get(key)
    if (hit) return hit
    const out = visibleTodos(list, filter, query, narrow)
    visCache.set(key, out)
    return out
  }

  const countsOf = (list: readonly Todo[]): Counts => {
    const now = Date.now()
    const hit = countCache.get(list)
    if (hit && now < hit.validUntil) return hit.counts
    const out = counts(list)
    countCache.set(list, { counts: out, validUntil: nextBoundary(list, now) })
    return out
  }

  return { repos, colors, find, scopes, scoped, visible, countsOf }
}
