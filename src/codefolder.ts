// Where a to-do's code is on this computer: its own folder, else its parent's, else its project's, else its project's repo.
// Start tells the agent to work there, since Orca opens an agent at its workspace's folder. Types only: model.ts imports this.
import type { Project } from './projects'
import type { Todo } from './model'

/** `todo`: set on the to-do itself; `repo`: the folder of the repo its project links, as Orca has it open. */
export type CodeFolderFrom = 'todo' | 'parent' | 'project' | 'repo'
export type CodeFolder = { path: string; from: CodeFolderFrom }

export const CODE_FOLDER_MAX = 400

const ABSOLUTE = /^(?:[a-zA-Z]:[\\/]|\/(?!\/)|\\\\[^\\/]+[\\/][^\\/]|\/\/[^\\/]+[\\/][^\\/])/
const ROOT = /^(?:[a-zA-Z]:[\\/]|\/)$/
/** A drive (`C:`) or a share (`\\\\server` or `//server`): Windows rules, any case. */
const WINDOWS = /^(?:[a-zA-Z]:|[\\/]{2}[^\\/])/
const WSL_SHARE = /^\/\/wsl(?:\.localhost|\$)\/[^/]+/i

/** A full path without its last slash (a drive root keeps it); null when empty, which clears it; or why it cannot be used. */
export function cleanCodeFolder(input: unknown): string | null | { error: string } {
  if (input === null || input === undefined) return null
  if (typeof input !== 'string') return { error: 'codeFolder must be a full path, such as C:\\Code\\web, or empty' }
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(input)) return { error: 'codeFolder must not contain control characters or line breaks' }
  const path = input.trim()
  if (!path) return null
  if (path.length > CODE_FOLDER_MAX) return { error: `codeFolder must be at most ${CODE_FOLDER_MAX} characters` }
  if (!ABSOLUTE.test(path)) return { error: 'codeFolder must be a full path that starts at the drive, such as C:\\Code\\web' }
  // The Start prompt puts the path in double quotes, so no path may hold one; Windows refuses the rest in a name.
  if (WINDOWS.test(path) ? /["<>|?*]/.test(path) || path.indexOf(':', /^[a-zA-Z]:/.test(path) ? 2 : 0) !== -1 : path.includes('"')) {
    return { error: 'codeFolder must not contain " < > | ? * or a colon after the drive' }
  }
  if (ROOT.test(path)) return path
  const trimmed = path.replace(/[\\/]+$/, '') || '/'
  // A drive keeps its slash: `C:` alone names the folder last used on it.
  return /^[a-zA-Z]:$/.test(trimmed) ? `${trimmed}${path[2]}` : trimmed
}

/** A stored value: kept only when it is still a usable full path. */
export const storedCodeFolder = (value: unknown): string | undefined => {
  const cleaned = typeof value === 'string' ? cleanCodeFolder(value) : null
  return typeof cleaned === 'string' ? cleaned : undefined
}

/**
 * Normalized path with `.` and `..` resolved, forward slashes, no trailing one (except root). `key` folds Windows
 * drives and shares case-insensitively while keeping WSL Linux subpaths case-sensitive (panel-safe, no node:path).
 */
export function normalizePath(path: string): { display: string; key: string } {
  const windows = WINDOWS.test(path)
  const slashed = windows ? path.replace(/\\/g, '/') : path
  const drive = /^[a-zA-Z]:/.test(slashed)
  const share = windows && !drive
  const parts: string[] = []
  for (const part of slashed.slice(drive ? 2 : 0).split('/')) {
    if (!part || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.length > (share ? 2 : 0)) parts.pop() // never above the root, nor above a share's \\server\share
  }
  const display = `${drive ? slashed.slice(0, 2) : ''}${share ? '//' : '/'}${parts.join('/')}`
  if (!windows) return { display, key: display }
  // WSL mounts a case-sensitive Linux filesystem under `//wsl.localhost/<distro>/...`: fold only the share prefix.
  const wsl = WSL_SHARE.exec(display)
  return { display, key: wsl ? `${wsl[0].toLowerCase()}${display.slice(wsl[0].length)}` : display.toLowerCase() }
}

const comparable = (path: string): string => normalizePath(path).key

/** The project named `name`, in any case. */
const projectOf = (projects: readonly Project[], name: string | null): Project | undefined =>
  name ? projects.find((p) => p.name.toLowerCase() === name.toLowerCase()) : undefined

/** The folder `todo` works in and where that comes from; `repoRoot` gives a repo's folder on this computer, null when not open. */
export function resolveCodeFolder(
  todo: Todo,
  todos: readonly Todo[],
  projects: readonly Project[],
  repoRoot: (repo: string) => string | null
): CodeFolder | null {
  if (todo.codeFolder) return { path: todo.codeFolder, from: 'todo' }
  const parent = todo.parentId ? todos.find((t) => t.id === todo.parentId) : undefined
  if (parent?.codeFolder) return { path: parent.codeFolder, from: 'parent' }
  const project = projectOf(projects, todo.project ?? parent?.project ?? null)
  if (project?.codeFolder) return { path: project.codeFolder, from: 'project' }
  const root = project?.repo ? repoRoot(project.repo) : null
  return root ? { path: root, from: 'repo' } : null
}

/** The workspace on this computer whose folder is `path`, else the closest one holding it; null when none does. */
export function workspaceFor(path: string, workspaces: readonly { id: string; path: string; hostId: string | null }[]): string | null {
  const target = comparable(path)
  let best: { id: string; length: number } | null = null
  for (const w of workspaces) {
    if (w.hostId !== null && w.hostId !== 'local') continue
    const dir = comparable(w.path)
    if (target !== dir && !target.startsWith(dir.endsWith('/') ? dir : `${dir}/`)) continue
    if (!best || dir.length > best.length) best = { id: w.id, length: dir.length }
  }
  return best?.id ?? null
}

/** `path` in double quotes, so spaces stay part of it; cleanCodeFolder lets no path hold a double quote. */
export const quotePath = (path: string): string => `"${path}"`

/** The first line of a Start prompt with a folder. */
export const folderLine = (path: string): string => `Work in ${quotePath(path)}: change to that folder before anything else.`
