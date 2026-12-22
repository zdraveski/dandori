// Start in a new worktree: a new branch and worktree of the to-do's Git project, made by Orca's `workspace.create`,
// with the agent started there on the same prompt Start sends. This module holds the pure parts: the
// workspace name from the to-do, which Orca project to create it in (or why there is none), and the
// per-project choice Start remembers. Sending a to-do to a new workspace of its project, its name from
// the title clipped to a few words, and refusing a folder project follow orca-tasks by rickyking (MIT),
// src/core/project-send.ts and src/core/send-prefs.ts.
import type { Todo } from './model'

/** The longest workspace (and branch) name Start makes, before a clash suffix. */
export const WORKTREE_NAME_MAX = 40
/** Storage key: the Orca project ids whose Start makes a new worktree. */
export const WORKTREE_PREFS_KEY = 'start.worktree'
/** At most this many projects are remembered; the newest choice is kept. */
export const WORKTREE_PREFS_MAX = 200

/** `text` as lowercase ASCII words joined by hyphens: accents dropped, every other character a word break. */
const slugOf = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** `name` cut to `max` characters, at a word break when one is past `keep`; no trailing hyphen. */
function clip(name: string, max: number, keep = 0): string {
  if (name.length <= max) return name
  const cut = name.slice(0, max + 1)
  const at = cut.lastIndexOf('-')
  return (at > keep ? cut.slice(0, at) : cut.slice(0, max)).replace(/-+$/, '')
}

/** The new workspace's name, which Orca also gives its branch: the address then the title, such as `ar-12-fix-the-login`. */
export function worktreeName(todo: Pick<Todo, 'ref' | 'title'>): string {
  const ref = slugOf(todo.ref)
  const name = [ref, slugOf(todo.title)].filter(Boolean).join('-')
  return clip(name, WORKTREE_NAME_MAX, ref.length) || 'todo'
}

/** The name to try when `name` is taken: `name-2`, still within the limit. */
export const nextWorktreeName = (name: string): string => `${clip(name, WORKTREE_NAME_MAX - 2)}-2`

/** A project as Orca's `project.list` gives it. */
export type OrcaProject = { id: string; name: string; kind: 'git' | 'folder'; hostId: string | null; path: string; hidden?: boolean }
/** Where Start makes the worktree, or why it cannot. */
export type WorktreeTarget = { project: OrcaProject } | { reason: string }

const hostOf = (hostId: string | null | undefined): string => hostId ?? 'local'
const isLocal = (hostId: string | null): boolean => hostOf(hostId) === 'local'

/** What the to-do says about where its code is: its code folder and where that came from, the workspace holding it, and its project's repo. */
export type WorktreeFrom = {
  folder: { path: string; from: 'todo' | 'parent' | 'project' | 'repo' } | null
  /** The `workspace.list` row of the workspace holding the code folder, if one does. */
  holder: { projectId?: string | null; hostId: string | null; path: string } | null
  repo: string | null
}

/**
 * The Orca project to create the worktree in, `projects` being `project.list` (null when it failed). A code folder
 * set on the to-do, its parent or its project decides: the project of the workspace holding it, matched by id and
 * host, or a reason when no workspace holds it. Otherwise the project named by the repo the to-do's project links,
 * one on this computer first; two of that name on one side give a reason instead of a guess. Only Git projects.
 */
export function worktreeTarget(projects: readonly OrcaProject[] | null, from: WorktreeFrom): WorktreeTarget {
  if (projects === null) return { reason: 'Could not list your Orca projects; try again in a moment.' }
  const holder = from.holder
  let project = holder?.projectId ? projects.find((p) => p.id === holder.projectId && hostOf(p.hostId) === hostOf(holder.hostId)) : undefined
  if (from.folder && from.folder.from !== 'repo') {
    if (!holder) return { reason: 'The code folder is not open in Orca: open its repo in Orca, or clear the code folder.' }
    if (!project) return { reason: 'The code folder’s workspace belongs to no Orca project.' }
  } else if (!project && from.repo) {
    const repo = from.repo.toLowerCase()
    const named = projects.filter((p) => p.name.toLowerCase() === repo)
    const local = named.filter((p) => isLocal(p.hostId))
    const pool = local.length ? local : named
    if (pool.length > 1) return { reason: `More than one Orca project is named ${pool[0].name}; set the to-do’s code folder to pick one.` }
    project = pool[0]
  }
  if (!project) return { reason: 'No Git project for this to-do: give its project a repo or a code folder that Orca has open.' }
  if (project.kind !== 'git') return { reason: `${project.name} is a folder project; a new worktree needs a Git project.` }
  return { project }
}

/** Normalized path with `.` and `..` resolved, forward slashes, no trailing one; Windows paths compared case-insensitively. */
function normalizePath(path: string): { display: string; key: string } {
  const win = /^(?:[a-zA-Z]:|[\\/]{2}[^\\/])/.test(path)
  const slashed = path.replace(/\\/g, '/')
  const drive = /^[a-zA-Z]:/.test(slashed)
  const share = win && !drive
  const parts: string[] = []
  for (const part of slashed.slice(drive ? 2 : 0).split('/')) {
    if (!part || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.length > (share ? 2 : 0)) parts.pop()
  }
  const display = `${drive ? slashed.slice(0, 2) : ''}${share ? '//' : '/'}${parts.join('/')}`
  return { display, key: win ? display.toLowerCase() : display }
}

/** `path` relative to `root`, with forward slashes, when it is a folder inside it; null when it is `root` or outside. */
export function subfolderOf(root: string, path: string): string | null {
  const r = normalizePath(root)
  const p = normalizePath(path)
  const prefix = r.key.endsWith('/') ? r.key : `${r.key}/`
  if (p.key === r.key || !p.key.startsWith(prefix)) return null
  return p.display.slice(prefix.length) || null
}

/** The first line of a prompt in a new worktree whose code is in a folder below its root. */
export const subfolderLine = (relative: string): string =>
  `Work in the "${relative}" folder of this worktree: change to it before anything else.`

/** The stored choice: the project ids whose Start makes a new worktree. */
export const parseWorktreePrefs = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && v.length > 0))].slice(-WORKTREE_PREFS_MAX) : []

/** `prefs` with `projectId` on or off; the newest choice last. */
export const withWorktreePref = (prefs: readonly string[], projectId: string, on: boolean): string[] =>
  [...prefs.filter((p) => p !== projectId), ...(on ? [projectId] : [])].slice(-WORKTREE_PREFS_MAX)

const CREATED = /;?\s*the workspace was created: (.+)$/s

/**
 * The workspace id Orca names when the agent failed after the workspace was made (`<why>; the workspace was created: <id>`):
 * the rest of the message, since an id can hold a path, spaces and all (`repoId::C:\Users\Sam Lee\…`).
 */
export const createdWorkspaceOf = (message: string): string | null => CREATED.exec(message)?.[1]?.trim() || null

/** Orca's message without that tail: why the agent did not start. */
export const withoutCreated = (message: string): string => message.replace(CREATED, '').trim()
