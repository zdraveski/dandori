// Repo-declared folders: a repo's `.dandori/config.json` (or the personal default folder) names where its to-dos live; Dandori offers to connect it.
import { cutText, PROJECT_MAX, repoKey } from './model'
import { cleanFolder, cleanProjectName, findProject, isConnected, repoOwner, type Project } from './projects'
import { LEGACY_CONFIG_FILE } from './legacy'
import { PREFIX_PATTERN } from './refs'

/** Repo-relative path of the committed config. */
export const CONFIG_FILE = '.dandori/config.json'
/** The config files read in a repo, the old one second. */
export const CONFIG_FILES = [CONFIG_FILE, LEGACY_CONFIG_FILE] as const
/** Whether `file` is a repo config, under either name. */
export const isConfigFile = (file: string): boolean => (CONFIG_FILES as readonly string[]).includes(file)
/** Storage key of the personal fallback folder, a folder name or null. */
export const DEFAULT_FOLDER_KEY = 'folders.default'
/** Storage key of the repo names whose offer was dismissed. */
export const DISMISSED_KEY = 'folders.dismissed'

export type OfferSource = 'config' | 'default'
export type Offer = { repo: string; folder: string; project: string; source: OfferSource }
/** An open local repo with the folder it declares (or the default gives it) and whether that folder exists. */
export type RepoFolder = { repo: string; folder: string; source: OfferSource; exists: boolean; project?: string }

/** The folder and names a repo's config (`file`, `.dandori/config.json` by default) declares, or why it cannot be read. */
export function parseConfig(text: string, file: string = CONFIG_FILE): { todos: string | null; prefix?: string; project?: string } | { error: string } {
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return { error: `${file} is not valid JSON` }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { error: `${file} must be an object, such as { "todos": "agent/todos" }` }
  const { todos, prefix, project } = value as Record<string, unknown>
  if (prefix !== undefined && prefix !== null && !(typeof prefix === 'string' && PREFIX_PATTERN.test(prefix))) {
    return { error: `${file}: prefix: 2 to 6 uppercase letters or digits, starting with a letter` }
  }
  const name = project === undefined || project === null ? null : typeof project === 'string' ? cleanProjectName(project) : ''
  if (name !== null && !name) return { error: `${file}: project: must be a project name` }
  if (name !== null && name.length > PROJECT_MAX) return { error: `${file}: project: at most ${PROJECT_MAX} characters` }
  const folder = todos === undefined || todos === null ? null : cleanFolder(todos)
  if (folder !== null && typeof folder !== 'string') return { error: `${file}: todos: ${folder.error}` }
  return { todos: folder, ...(typeof prefix === 'string' ? { prefix } : {}), ...(name ? { project: name } : {}) }
}

/** The repo's folder: its config's, else the default when it has no config naming one; a config that does not parse declares nothing. */
export function declaredFolder(config: string | null, fallback: string | null): { folder: string; source: OfferSource } | null {
  const parsed = config === null ? { todos: null } : parseConfig(config)
  if ('error' in parsed) return null
  if (parsed.todos) return { folder: parsed.todos, source: 'config' }
  return fallback ? { folder: fallback, source: 'default' } : null
}

export const parseDefaultFolder = (value: unknown): string | null => {
  const folder = value === null || value === undefined ? null : cleanFolder(value)
  return typeof folder === 'string' ? folder : null
}

export const parseDismissed = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()) : []

/**
 * The project an offer connects: the one linked to `repo`, else an unlinked one named `preferred` (the config's) or like the repo, else a new one named after the repo.
 * `busy`: the lower-case names of projects with to-dos. A config's name never adopts one of those unless it is the repo's
 * own name: whoever wrote the config would get its to-dos written into their repo.
 */
export function offerProject(projects: readonly Project[], repo: string, preferred?: string, busy: ReadonlySet<string> = new Set()): string {
  const linked = repoOwner(projects, repo)
  if (linked) return linked.name
  const label = cutText(cleanProjectName(preferred ?? ''), PROJECT_MAX) || cutText(cleanProjectName(repo), PROJECT_MAX)
  const named = findProject(projects, label)
  const keeps =
    named &&
    (busy.has(named.name.toLowerCase()) || Boolean(named.check) || Boolean(named.codeFolder)) &&
    named.name.toLowerCase() !== cleanProjectName(repo).toLowerCase()
  if (!named || (!named.repo && !keeps)) return named?.name ?? label
  // The name is taken by a project linked elsewhere, or one whose to-dos stay out of this repo: number it.
  for (let n = 2; ; n++) {
    const name = `${cutText(label, PROJECT_MAX - String(n).length - 1)} ${n}`
    if (!findProject(projects, name)) return name
  }
}

/** Repos whose folder exists, that no project is connected to and that were not dismissed, by repo name. */
export function decideOffers(repos: readonly RepoFolder[], projects: readonly Project[], dismissed: readonly string[], busy: ReadonlySet<string> = new Set()): Offer[] {
  const connected = new Set(projects.filter(isConnected).map((p) => repoKey(p.repo)))
  const hidden = new Set(dismissed.map((r) => repoKey(r)))
  // Each offer is named against the stored projects and the offers before it, so two repos never get one name.
  let known = [...projects]
  return repos
    .filter((r) => r.exists && !connected.has(repoKey(r.repo)) && !hidden.has(repoKey(r.repo)))
    .sort((a, b) => a.repo.localeCompare(b.repo))
    .map((r) => {
      const project = offerProject(known, r.repo, r.project, busy)
      const same = findProject(known, project)
      known = [...known.filter((p) => p !== same), { ...same, name: project, repo: r.repo } as Project]
      return { repo: r.repo, folder: r.folder, project, source: r.source }
    })
}
