// Sub-pages: Settings, Manage projects, and Connect a folder.
import { AGENT_NAMES, AGENTS, ALL_AGENTS, shownAgents, type Agent } from '../../agent-choice'
import type { FolderSuggestion } from '../../folders'
import { isConfigFile } from '../../offers'
import { folderOwner, isConnected, type Project, type ProjectInfo } from '../../projects'
import { TODO_DIR, type RefreshSummary } from '../../todofile'
import { repoLabel, TAG_COLORS, type TagColor } from '../../model'
import { brandFooterHtml } from '../brand'
import { connectReady } from '../connect-folder'
import { icon16, MARK } from '../icons'
import { linkIcon } from '../links'
import { esc } from '../markdown'
import {
  CHECK_ICON,
  CHEVRON_ICON,
  COPY,
  copyButton,
  menuHtml,
  menuId,
  projectMark,
  type Copied,
  type MenuItem
} from './primitives'
import {
  BACK_ICON,
  CLOSE_ICON,
  DOTS_ICON,
  NEXT_ICON,
  codeFolderExample,
  isWarning,
  messageHtml,
  messageText,
  paletteHtml,
  problemCounts,
  problemWhere
} from './details'
import { runningItems, SEND_ICON, type RunningAgent, type SendNote } from './agent-panel'
import { empty } from './list-board'

export const PLUS_ICON = MARK.plus
export const PENCIL_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 3.4a1.4 1.4 0 0 1 2 2L6 12l-2.5.5L4 10z"/></svg>'
export const TRASH_ICON = MARK.trash

/** A page's way out: back to the list, or to the page it came from (Settings, Projects); the board's drawer also closes. */
export function pageNavHtml(mode: 'panel' | 'board', from: 'Settings' | 'Projects' | null): string {
  const back = from
    ? `<button class="back" type="button" data-action="page-back" title="Back to ${from} (Esc)">${BACK_ICON}${from}</button>`
    : mode === 'panel'
      ? `<button class="back" type="button" data-action="close" title="Back to the list (Esc)">${BACK_ICON}To-dos</button>`
      : ''
  const close = mode === 'board' ? `<button class="icon-btn close" type="button" data-action="close" aria-label="Close" title="Close (Esc)">${CLOSE_ICON}</button>` : ''
  return `<div class="d-nav">${back}${close}</div>`
}

/** Where sub-issues show in the list: their own status group, or under their parent. */
export type SubsMode = 'status' | 'parent'
/** `notify`: desktop notifications, on unless false; `reports`: agent reports, on unless false; `tick`: on unless false; `resume`, `gate`, `review`: off unless true. */
/** A typed folder that was refused, and why. */
export type FolderError = { typed: string; why: string }

/** Result of the Settings test notification button. */
export type NotifyTestState = 'idle' | 'sending' | 'sent' | 'blocked' | 'error'

export type SettingsView = { folderError?: FolderError; folderSaved?: boolean; notes: boolean; notify?: boolean; notifyTest?: NotifyTestState; reports?: boolean; resume?: boolean; tick?: boolean; gate?: boolean; review?: boolean; data?: DataState; cli?: boolean; cliCommand?: string | null; projects: number; subs?: SubsMode; appearance?: 'light' | 'auto'; folder?: string | null; agents?: readonly Agent[]; agentsOpen?: boolean; agentFilter?: string }

/** A switch that depends on others: `needs` says which is off, and it cannot be turned then. */
const dependentRow = (id: string, name: string, hint: string, on: boolean, needs: string | null): string =>
  `  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-${id}">${name}</span><span class="setting-hint" id="s-${id}-hint">${needs ? `Needs ${needs} on. ` : ''}${hint}</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${on}" aria-labelledby="s-${id}" aria-describedby="s-${id}-hint" data-action="set-${id}"${needs ? ' aria-disabled="true"' : ''}><span class="switch-knob"></span></button>
  </div>`

/** Export's and Restore's state on the Settings page. */
export type DataState = {
  exporting?: boolean
  exported?: { path: string; counts: { todos: number; notes: number; projects: number } }
  exportError?: string
  open?: boolean
  path?: string
  restoring?: boolean
  report?: { added: Record<string, number>; already: Record<string, number>; notes: readonly string[] }
  error?: string
}

/** `1 to-do, 2 notes`: what a restore counted, without the kinds it found none of. */
export const counted = (counts: Record<string, number>): string =>
  [['todos', 'to-do'], ['notes', 'note'], ['projects', 'project'], ['views', 'view'], ['templates', 'template'], ['colors', 'label colour']]
    .flatMap(([key, one]) => (counts[key] ? [plural(counts[key], one)] : []))
    .join(', ')

function dataRows(d: DataState): string {
  const alert = (text: string | undefined, id = ''): string => (text ? `<p${id ? ` id="${id}"` : ''} class="setting-hint setting-note is-error" role="alert">${esc(text)}</p>` : '')
  const x = d.exported
  const exported = d.exporting
    ? '<p class="setting-hint setting-note" role="status">Saving…</p>'
    : x
      ? `<p class="setting-hint setting-note" role="status">Saved ${plural(x.counts.todos, 'to-do')}, ${plural(x.counts.notes, 'note')}, ${plural(x.counts.projects, 'project')} to <code class="setting-command">${esc(x.path)}</code></p>`
      : ''
  const r = d.report
  const report = r
    ? `<div class="setting-note setting-hint" role="status"><p>${counted(r.added) ? `Added: ${counted(r.added)}.` : 'Nothing to add.'}${counted(r.already) ? ` Already there: ${counted(r.already)}.` : ''}</p>${r.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>`
    : ''
  return `  <button class="setting setting-link" type="button" data-action="data-export"${d.exporting ? ' aria-disabled="true"' : ''}>
    <span class="setting-text"><span class="setting-name">Export</span><span class="setting-hint">To-dos, notes and projects, in one file. Not estimates, agent time or Activity.</span></span>
    <span class="setting-value">${d.exporting ? 'Saving…' : 'Save file'}</span>
  </button>${exported}${alert(d.exportError)}
  <button class="setting setting-link" type="button" data-action="restore-fold" aria-expanded="${d.open === true}">
    <span class="setting-text"><span class="setting-name">Restore</span><span class="setting-hint">Adds what you are missing, deleted things too. Never changes or removes anything.</span></span>
    <span class="setting-value">${NEXT_ICON}</span>
  </button>${d.open ? `
  <div class="setting-restore">
    <input id="s-restore" class="setting-input" value="${esc(d.path ?? '')}" placeholder="Full path of the export file" autocomplete="off" spellcheck="false" aria-label="Export file to restore"${d.error ? ' aria-invalid="true" aria-describedby="s-restore-error"' : ''} />
    <button class="text-btn" type="button" data-action="data-restore"${d.restoring ? ' aria-disabled="true"' : ''}>${d.restoring ? 'Restoring…' : 'Restore'}</button>
  </div>${alert(d.error, 's-restore-error')}${report}` : ''}`
}

/** One row per setting: its name, a one-line hint and its control. */
export function settingsHtml(s: SettingsView, nav: string): string {
  const subs = s.subs ?? 'status'
  const subModes = (['status', 'parent'] as const)
    .map(
      (m) =>
        `<button class="segment" type="button" role="radio" aria-checked="${subs === m}" tabindex="${subs === m ? 0 : -1}" data-action="set-subs" data-value="${m}">${m === 'status' ? 'In their status' : 'Under their parent'}</button>`
    )
    .join('')
  // The same state as the theme item in the header's More menu.
  const appearance = s.appearance ?? 'auto'
  const themes = (['auto', 'light'] as const)
    .map(
      (m) =>
        `<button class="segment" type="button" role="radio" aria-checked="${appearance === m}" tabindex="${appearance === m ? 0 : -1}" data-action="set-theme" data-value="${m}">${m === 'auto' ? 'Match Orca' : 'Light'}</button>`
    )
    .join('')
  const agents = s.agents ?? AGENTS
  const open = s.agentsOpen === true
  const agentFilter = s.agentFilter ?? ''
  const q = agentFilter.trim().toLowerCase()
  const matchesAgent = (a: Agent): boolean => !q || AGENT_NAMES[a].toLowerCase().includes(q) || a.toLowerCase().includes(q)
  const chipOf = (a: Agent): string => {
    const on = agents.includes(a)
    return `<button class="pick-chip" type="button" data-action="toggle-agent" data-value="${a}" aria-pressed="${on}"${on && agents.length === 1 ? ' aria-disabled="true"' : ''}>${on ? CHECK_ICON : ''}${esc(AGENT_NAMES[a])}</button>`
  }
  const commonSet = new Set<Agent>(AGENTS)
  const commonList = ALL_AGENTS.filter((a) => (commonSet.has(a) || agents.includes(a)) && matchesAgent(a))
  const commonPicks = commonList.map(chipOf).join('')
  const otherAgents = ALL_AGENTS.filter((a) => !commonSet.has(a) && !agents.includes(a) && matchesAgent(a))
  const otherPicks = otherAgents.map(chipOf).join('')
  const noAgentMatch = q.length > 0 && commonList.length === 0 && otherAgents.length === 0
  const notifyTest = s.notifyTest ?? 'idle'
  const notifyStatus =
    notifyTest === 'sent'
      ? 'Sent.'
      : notifyTest === 'blocked'
        ? 'Not delivered — check your OS notification settings.'
        : notifyTest === 'error'
          ? 'Could not send a test notification.'
          : ''
  return `${nav}
<h1 class="page-title" tabindex="-1">Settings</h1>
<div class="settings">
  <h2 class="settings-head">General</h2>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-notes">Scratchpad pane</span><span class="setting-hint">Quick markdown scratchpad and .md files under the to-dos.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.notes}" aria-labelledby="s-notes" data-action="set-notes"><span class="switch-knob"></span></button>
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-notify">Notifications</span><span class="setting-hint">When an agent needs you or ticks a to-do done.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.notify !== false}" aria-labelledby="s-notify" data-action="set-notify"><span class="switch-knob"></span></button>${s.notify !== false ? `
    <div class="setting-sub"><button class="text-btn" type="button" data-action="test-notify"${notifyTest === 'sending' ? ' aria-disabled="true"' : ''}>${notifyTest === 'sending' ? 'Sending…' : 'Send test'}</button><span class="setting-status${notifyTest === 'blocked' || notifyTest === 'error' ? ' is-warn' : ''}" role="status">${esc(notifyStatus)}</span></div>` : ''}
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-folder-name">Default folder</span><span class="setting-hint" id="s-folder-hint">Repos with this folder are offered to connect. Saves automatically.</span></span>
    <span class="setting-control"><input id="s-folder" class="setting-input" value="${esc(s.folderError?.typed ?? s.folder ?? '')}" placeholder="agent/todos" maxlength="200" autocomplete="off" spellcheck="false" aria-labelledby="s-folder-name" aria-describedby="${s.folderError ? 's-folder-error s-folder-hint' : 's-folder-hint'}"${s.folderError ? ' aria-invalid="true"' : ''} /><span class="setting-status" id="s-folder-status" role="status">${s.folderSaved ? 'Saved.' : ''}</span></span>
  </div>${s.folderError ? `
  <p id="s-folder-error" class="error" role="alert">${esc(s.folderError.why)}</p>` : ''}
  <button class="setting setting-link" type="button" data-action="open-projects">
    <span class="setting-text"><span class="setting-name">Projects</span><span class="setting-hint">Names, colours, repos and folders.</span></span>
    <span class="setting-value">${s.projects}${NEXT_ICON}</span>
  </button>
  <button class="setting setting-link" type="button" data-action="guide">
    <span class="setting-text"><span class="setting-name">Guide</span><span class="setting-hint">How it works, and instructions for your agent.</span></span>
    <span class="setting-value">${NEXT_ICON}</span>
  </button>

  <h2 class="settings-head">Agents</h2>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-reports">Agent reports</span><span class="setting-hint">Agents you start say when they are done or stuck.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.reports !== false}" aria-labelledby="s-reports" data-action="set-reports"><span class="switch-knob"></span></button>
  </div>
${dependentRow('tick', 'Agents check off items', 'Agents tick checklist items as they finish them.', s.tick !== false, s.reports === false ? 'Agent reports' : null)}
${dependentRow('gate', 'Hold unfinished checklists', 'A done report with unchecked items goes to In review.', s.gate === true, s.reports === false ? 'Agent reports' : s.tick === false ? 'Agents check off items' : null)}
${dependentRow('review', 'Review by another agent', 'Starts a second agent without you to review finished work. Uses its tokens.', s.review === true, s.reports === false ? 'Agent reports' : null)}
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-resume">Resume after a usage limit</span><span class="setting-hint">The queue starts again by itself when the limit resets.</span></span>
    <button class="switch" type="button" role="switch" aria-checked="${s.resume === true}" aria-labelledby="s-resume" data-action="set-resume"><span class="switch-knob"></span></button>
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-cli">Agent CLI</span><span class="setting-hint">Lets agents list and add to-dos themselves. Not needed for Start or reports.</span>${s.cli && s.cliCommand ? `<code class="setting-command">${esc(s.cliCommand)} list</code>` : ''}</span>
    <button class="switch" type="button" role="switch" aria-checked="${s.cli === true}" aria-labelledby="s-cli" data-action="set-cli"><span class="switch-knob"></span></button>
  </div>
  <button class="setting setting-link" type="button" data-action="agents-fold" aria-expanded="${open}">
    <span class="setting-text"><span class="setting-name">Agents to show</span><span class="setting-hint">In the Start, Reviewer and Retry menus.</span></span>
    <span class="setting-value">${agents.length}${NEXT_ICON}</span>
  </button>${open ? `
  <div class="agent-picks" role="group" aria-label="Agents to show"><p class="setting-hint">Tick the ones you have installed. Orca can start all of these.</p><input id="s-agent-filter" class="setting-input agent-filter" type="search" value="${esc(agentFilter)}" placeholder="Filter ${ALL_AGENTS.length} agents…" aria-label="Filter agents" autocomplete="off" />${noAgentMatch ? `<p class="agent-filter-empty" role="status">No agents match “${esc(agentFilter.trim())}”.</p>` : `${commonPicks ? `<div class="agent-picks-common">${commonPicks}</div>` : ''}${otherAgents.length ? `<details class="agents-more" data-keep-open${q ? ' open' : ''}><summary>More agents (${otherAgents.length})</summary><div class="agent-picks-more">${otherPicks}</div></details>` : ''}`}</div>` : ''}
  <h2 class="settings-head">Look</h2>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-theme">Theme</span><span class="setting-hint">Follow Orca, or always light.</span></span>
    <span class="segmented" role="radiogroup" aria-labelledby="s-theme" data-value="${appearance}">${themes}</span>
  </div>
  <div class="setting">
    <span class="setting-text"><span class="setting-name" id="s-subs">Sub-issues</span><span class="setting-hint">Where sub-issues show in the list.</span></span>
    <span class="segmented is-wide" role="radiogroup" aria-labelledby="s-subs" data-value="${subs}">${subModes}</span>
  </div>
  <h2 class="settings-head">Data</h2>
${dataRows(s.data ?? {})}
</div>
${brandFooterHtml()}`
}

export const projectsPageHtml = (nav: string): string =>
  `${nav}\n<div class="page-head"><h1 class="page-title" tabindex="-1">Projects</h1><button class="text-btn page-action" type="button" data-action="connect">${MARK.folderPlus}Connect folder</button></div>\n<div id="p-rows" class="proj-list"></div>\n<div id="p-add" class="proj-new"></div>\n<p class="page-hint">Code folder: where a project’s code is on this computer. Agents you start on its to-dos work there.</p>`

/** The menu name of a project's row. */
export const projectMenu = (name: string): string => `proj:${name}`

/** A project's ⋯ menu. */
export const projectActions = (p: Project): MenuItem[] => [
  { value: 'rename', label: 'Rename', mark: PENCIL_ICON },
  { value: 'prefix', label: 'Prefix…', mark: MARK.prefix },
  { value: 'color', label: 'Colour', mark: `<span class="menu-dot" data-color="${esc(p.color)}"></span>` },
  { value: 'repo', label: 'Repository', mark: linkIcon('repo'), hint: p.repo ? repoLabel(p.repo) : 'None' },
  { value: 'folder', label: 'Folder', mark: FOLDER_ICON, hint: p.folder ?? 'In Dandori' },
  ...(isConnected(p) ? [{ value: 'disconnect', label: 'Disconnect folder', mark: UNLINK_ICON }] : []),
  { value: 'delete', label: 'Delete', mark: TRASH_ICON, danger: true, divider: true }
]

const FOLDER_ICON = icon16('<path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.5H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>')
const UNLINK_ICON = icon16('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-1.4-4.4M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 1.4 4.4M3 3l10 10"/>')

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** What a suggested folder holds: `12 to-dos`, `1 list · 12 to-dos`, `8 files · 3 need converting`, `19 files` when only some were read, or `Empty — new folder`. */
export function folderHint(s: FolderSuggestion): string {
  if (s.files === 0) return 'Empty — new folder'
  if (s.sampled !== undefined) return s.convert > 0 ? `${plural(s.files, 'file')} · some need converting` : plural(s.files, 'file')
  const converting = s.convert > 0 ? `${s.convert} need${s.convert === 1 ? 's' : ''} converting` : ''
  if (s.lists) return [plural(s.lists, 'list'), plural(s.todos, 'to-do'), converting].filter(Boolean).join(' · ')
  if (converting) return `${plural(s.files, 'file')} · ${converting}`
  return plural(s.todos, 'to-do')
}

/** The `projects.folders` suggestions; malformed entries are dropped, missing counts are 0. */
export function parseSuggestions(value: unknown): FolderSuggestion[] {
  if (!Array.isArray(value)) return []
  const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  return value.flatMap((v: unknown): FolderSuggestion[] => {
    const s: Record<string, unknown> = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}
    if (typeof s.path !== 'string') return []
    const [files, todos, own, convert] = [s.files, s.todos, s.own, s.convert].map((n) => (isNum(n) ? n : 0))
    return [{ path: s.path, files, todos, own, convert, ...(isNum(s.lists) ? { lists: s.lists } : {}), ...(isNum(s.sampled) ? { sampled: s.sampled } : {}) }]
  })
}

/** A repo whose declared (or default) folder can be connected in one click. */
export type Offer = { repo: string; folder: string; project: string; source: 'config' | 'default' }


/** The Connect page's menus, and the picks that are not a project, repo or folder. */
export const CONNECT_PROJECT = 'connect-project'
export const CONNECT_REPO = 'connect-repo'
export const CONNECT_FOLDER = 'connect-folder'
export const CONNECT_AGENT = 'connect-agent'
export const NEW_PROJECT = '+new'
export const OTHER_FOLDER = '+other'
export const COPY_PROMPT = '+copy'

/** The project the page opens on: the one it was opened for, else the focused one. */
export function connectProjectFor(projects: readonly Project[], opened: string | null, scope: string): Project | null {
  const name = (opened ?? (scope.startsWith('project:') ? scope.slice('project:'.length) : '')).toLowerCase()
  return (name && projects.find((p) => p.name.toLowerCase() === name)) || null
}

/** The repo the page opens on: the opened-for or focused project's linked repo, else none. */
export const connectRepoFor = (p: Project | null): string | null => p?.repo ?? null

/** The project for the chosen repo: the one linked to it, else the opened-for one when it has no repo yet; null means a new project named after the repo. */
export function connectProjectPick(projects: readonly Project[], repo: string | null, opened: Project | null): Project | null {
  const linked = repo ? projects.find((p) => p.repo?.toLowerCase() === repo.toLowerCase()) : undefined
  return linked ?? (opened && !opened.repo ? opened : null)
}

/** The name a new project for the repo gets. */
export const connectNewName = (repo: string): string => repoLabel(repo)

/** The project's own folder in that repo, else the best suggestion that is Dandori's or mostly to-dos, else the default; null while scanning. */
export function connectFolderFor(p: Project | null, repo: string | null, suggestions: readonly FolderSuggestion[] | null): string | null {
  if (p?.folder && repo && p.repo?.toLowerCase() === repo.toLowerCase()) return p.folder
  if (suggestions === null) return null
  // A few tagged pages among docs would turn every page into a to-do: that folder is yours to pick.
  return suggestions.find((s) => s.todos > 0 && (s.own > 0 || s.todos * 2 >= (s.sampled ?? s.files)))?.path ?? TODO_DIR
}

export const connectProjectItems = (projects: readonly Project[]): MenuItem[] => [
  ...projects.map((p) => ({ value: p.name, label: p.name, mark: `<span class="menu-dot" data-color="${esc(p.color)}"></span>` })),
  { value: NEW_PROJECT, label: 'New project…', mark: PLUS_ICON, divider: true }
]

/** Let an agent set it up: the running agents, then Copy prompt. */
export const connectAgentItems = (running: readonly RunningAgent[]): MenuItem[] => [
  ...runningItems(running),
  { value: COPY_PROMPT, label: 'Copy prompt', mark: COPY, divider: true }
]

/** The repos open in Orca; one linked to another project names it. */
export function connectRepoItems(repos: readonly string[], p: Project | null, all: readonly Project[]): MenuItem[] {
  const names = [...new Map(repos.map((r) => [r.toLowerCase(), r])).values()]
  return names.map((name) => {
    const owner = all.find((o) => o.name !== p?.name && o.repo?.toLowerCase() === name.toLowerCase())
    return { value: name, label: repoLabel(name), ...(repoLabel(name) !== name ? { title: name } : {}), ...(owner ? { hint: owner.name } : {}) }
  })
}

/** The suggestions with what they hold (one held by another project names it), the picked folder when not suggested, then Other folder…; empty while scanning. */
export function connectFolderItems(suggestions: readonly FolderSuggestion[] | null, picked: string | null, p: Project | null, repo: string | null, all: readonly Project[]): MenuItem[] {
  if (suggestions === null) return []
  const list = picked && !suggestions.some((s) => s.path === picked) ? [{ path: picked, files: 0, todos: 0, own: 0, convert: 0 }, ...suggestions] : suggestions
  const sameRepo = Boolean(repo && p?.repo?.toLowerCase() === repo.toLowerCase())
  return [
    ...list.map((s) => {
      const owner = repo ? folderOwner(all, repo, s.path, p ?? undefined) : undefined
      return { value: s.path, label: s.path, title: s.path, hint: owner ? owner.name : sameRepo && p?.folder === s.path ? 'Connected' : folderHint(s) }
    }),
    { value: OTHER_FOLDER, label: 'Other folder…', divider: true }
  ]
}

/** What Connect read: `Read 12 to-dos · wrote 3 to-dos · 2 files need converting`. */
export function connectResultLine(read: RefreshSummary, written: number): string {
  const n = read.added + read.updated
  const bad = read.errors.length
  return [
    n ? `Read ${plural(n, 'to-do')}` : 'Connected',
    written ? `wrote ${plural(written, 'to-do')}` : '',
    bad ? `${plural(bad, 'file')} need${bad === 1 ? 's' : ''} converting` : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The Connect page's state; null lists are still loading, `project` carries its folder status once connected. */
export type ConnectView = {
  projects: readonly Project[]
  project: ProjectInfo | null
  naming: boolean
  repo: string | null
  repos: readonly string[] | null
  /** Why listing repos failed; shown in the Repo menu empty state and hint. */
  reposError?: string | null
  folder: string | null
  suggestions: readonly FolderSuggestion[] | null
  /** Why the folder scan failed; the row offers Retry. */
  scanError: string | null
  /** The project Connect creates when none is picked: the repo's label. */
  newProject: string | null
  otherField: boolean
  menu: { name: string; active: number } | null
  running: readonly RunningAgent[] | null
  busy: 'connect' | 'setup' | null
  result: { read: RefreshSummary; written: number } | null
  convert: ConvertView | null
  note: SendNote | null
}

const stepHtml = (name: string, hint: string, control: string, error = false): string =>
  `<div class="setting connect-step"><span class="setting-text"><span class="setting-name">${name}</span><span class="setting-hint${error ? ' is-error' : ''}"${error ? ' role="alert"' : ''}>${esc(hint)}</span></span><span class="connect-control">${control}</span></div>`

/** One line on what a connected folder is, then Repo, Folder and Project, then Connect and Let an agent set it up; after Connect, what it read, files to convert and Done. */
export function connectPageHtml(v: ConnectView, nav: string): string {
  const lead = `<p class="connect-lead">Each <code>.md</code> file in the folder is one to-do; Dandori keeps them in sync. <button class="link-btn" type="button" data-action="guide-files">How it works</button></p>`
  const note = v.note ? `<p class="send-note${v.note.error ? ' is-error' : ''}${v.note.leaving ? ' is-leaving' : ''}">${esc(v.note.text)}</p>` : ''
  const head = `${nav}\n<h1 class="page-title" tabindex="-1">Connect a folder</h1>\n${lead}`
  if (v.result) {
    // The block counts what this connect read, like the line above it; read errors are whole files.
    const problems = v.result.read.errors.map((e) => ({ level: 'error' as const, ...e }))
    const read = v.project ? { ...v.project, sync: { state: 'ok' as const, files: 0, problems, at: 0 } } : null
    const status = read ? `<div class="connect-status">${projectStatusHtml(read, v.convert, null, false)}</div>` : ''
    return `${head}\n<p class="connect-result" role="status">${esc(connectResultLine(v.result.read, v.result.written))}</p>${status}${note}\n<div class="connect-actions"><button class="start-btn" type="button" data-action="connect-done">Done</button></div>`
  }
  const open = (name: string): boolean => v.menu?.name === name
  const active = (name: string): number => (v.menu?.name === name ? v.menu.active : -1)
  const p = v.project
  const repoText = v.repo ? repoLabel(v.repo) : 'Choose a repo'
  const repoEmpty = v.reposError ? v.reposError : v.repos === null ? 'Loading…' : 'No repos open in Orca'
  const repo = menuHtml(
    CONNECT_REPO,
    esc(repoText),
    connectRepoItems(v.repos ?? [], p, v.projects),
    v.repo ?? '',
    open(CONNECT_REPO),
    active(CONNECT_REPO),
    'connect-pick',
    `Repo: ${repoText}`,
    repoEmpty
  )
  const scanning = Boolean(v.repo) && v.suggestions === null && !v.scanError
  const folderTextLabel = v.folder ? v.folder : scanning ? 'Scanning…' : 'Choose'
  const retry = '<button class="text-btn connect-retry" type="button" data-action="connect-retry">Retry</button>'
  const other = `<button class="text-btn connect-other" type="button" data-action="menu-pick" data-menu="${CONNECT_FOLDER}" data-value="${OTHER_FOLDER}">Other folder…</button>`
  // No repo: a disabled Folder; a failed scan always offers Retry alongside manual entry.
  const folder = !v.repo
    ? `<div class="menu connect-pick" data-menu="${CONNECT_FOLDER}"><button class="menu-button" type="button" disabled aria-label="Folder: Choose a repo first"><span class="menu-button-label">Choose a repo first</span>${CHEVRON_ICON}</button></div>`
    : v.otherField
      ? `<input id="c-folder" class="proj-input" value="${esc(v.folder ?? TODO_DIR)}" maxlength="200" autocomplete="off" spellcheck="false" aria-label="Folder" />${v.scanError ? retry : ''}`
      : v.scanError && !v.folder
        ? `${retry}${other}`
        : `${menuHtml(
            CONNECT_FOLDER,
            esc(folderTextLabel),
            connectFolderItems(v.suggestions ?? (v.scanError ? [] : null), v.folder, p, v.repo, v.projects),
            v.folder ?? '',
            open(CONNECT_FOLDER),
            active(CONNECT_FOLDER),
            'connect-pick',
            `Folder: ${folderTextLabel}`,
            'Scanning…'
          )}${v.scanError ? `${retry}${other}` : ''}`
  const projectText = p ? p.name : v.newProject ? `New project: ${v.newProject}` : 'Choose a project'
  const project = v.naming
    ? '<input id="c-new" class="proj-input" placeholder="Project name" maxlength="60" autocomplete="off" spellcheck="false" aria-label="New project name" />'
    : menuHtml(
        CONNECT_PROJECT,
        esc(projectText),
        connectProjectItems(v.projects),
        p?.name ?? '',
        open(CONNECT_PROJECT),
        active(CONNECT_PROJECT),
        'connect-pick',
        `Project: ${projectText}`
      )
  const folderText = v.repo && v.scanError ? v.scanError : 'Each .md file here is one to-do.'
  // An open Other folder… field is checked when used, so an empty one says why rather than greying the button.
  const ready = connectReady({ hasProject: Boolean(p || v.newProject), repo: v.repo, folder: v.folder, otherField: v.otherField, busy: v.busy })
  const go = `<button class="start-btn connect-go" type="button" data-action="connect-go"${ready ? '' : ' disabled'}>${v.busy === 'connect' ? 'Connecting…' : 'Connect'}</button>`
  const agents = connectAgentItems(v.running ?? [])
  const agentLabel = v.busy === 'setup' ? 'Sending…' : 'Let an agent set it up'
  const agentFooter = v.running === null ? '<div class="menu-empty">Loading…</div>' : ''
  const agent = ready || v.busy === 'setup'
    ? menuHtml(CONNECT_AGENT, `${SEND_ICON}${agentLabel}`, agents, '', open(CONNECT_AGENT), active(CONNECT_AGENT), 'send-pick connect-agent', agentLabel, '', '', agentFooter)
    : `<div class="menu send-pick connect-agent" data-menu="${CONNECT_AGENT}"><button class="menu-button" type="button" disabled aria-label="Let an agent set it up"><span class="menu-button-label">${SEND_ICON}Let an agent set it up</span>${CHEVRON_ICON}</button></div>`
  return `${head}
<div class="settings connect-steps">${stepHtml('Repo', v.reposError || 'Open in Orca.', repo, Boolean(v.reposError))}${stepHtml('Folder', folderText, folder, Boolean(v.repo && v.scanError))}${stepHtml('Project', 'Where its to-dos show in Dandori.', project)}</div>
<div class="connect-actions">${go}${agent}</div>${note}`
}


/** The convert block's state: whether it is open, the Send menu (running null while loading) and Copy brief. */
export type ConvertView = {
  open: boolean
  running: readonly RunningAgent[] | null
  /** Why listing running agents failed; shown in the Send menu with Retry instead of "No agents running". */
  runningError?: string | null
  active: number | null
  sending: boolean
  /** File whose "Use as list" request is in flight (`projects.makeList`). */
  makingList?: string | null
  /** A session of this to-do waits for your answer: Send is the primary button then, not Start. */
  replying?: boolean
  copied: Copied
  note: SendNote | null
}

export const CONVERT_MENU = 'convert-send'

/** A read's notes on files that stayed after their to-do was deleted or moved, as one line; '' with none. */
export function keptText(summary: unknown): string {
  const kept = (summary as { kept?: unknown } | null | undefined)?.kept
  return Array.isArray(kept) ? kept.map((k) => String((k as { note?: unknown }).note)).join('. ') : ''
}

/**
 * What Refresh says about the errors it was given; '' with nothing to say. Only whole files need converting: bad lines
 * and files that can be a list are named only when `barShows` is false, as the problems bar already says them.
 */
export function refreshProblemText(errors: readonly unknown[], where: string, barShows: boolean): string {
  const read = errors as readonly { file: string; error: string; tasks?: number }[]
  const lines = read.filter((e) => /^line \d+: /.test(e.error))
  // A parent or blocker that cannot be set, led by the item's key in a list: the file itself was read.
  const links = read.filter((e) => /^(?:[^:]+: )?(?:parent|blocked_by) [^:\s]+: /.test(e.error))
  const whole = read.filter((e) => !lines.includes(e) && !links.includes(e))
  // A folder that could not be listed is reported under its own path.
  const files = whole.filter((e) => e.file.endsWith('.md'))
  const count = (of: readonly { file: string }[]): number => new Set(of.map((e) => e.file)).size
  const convert = count(files.filter((e) => !e.tasks))
  const listable = count(files.filter((e) => e.tasks))
  const folders = count(whole.filter((e) => !files.includes(e)))
  const said = [
    convert ? `${plural(convert, 'file')}${where} need${convert === 1 ? 's' : ''} converting` : '',
    folders ? `${plural(folders, 'folder')} not read` : '',
    links.length ? `${links.length === 1 ? '1 parent or blocker' : `${links.length} parents or blockers`} not set` : '',
    !barShows && lines.length ? `${plural(lines.length, 'line')} not read` : '',
    !barShows && listable ? `${plural(listable, 'file')}${where} can be ${listable === 1 ? 'a list' : 'lists'}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  return said && `${said}: see Projects`
}

/** A todo.txt import in Manage projects: the file being imported, and the confirmation after. */
export type ImportView = { busy: string | null; note: SendNote | null }

/** One quiet line per todo.txt not yet imported: `todo.txt · 3 tasks  Import`. */
export function importLinesHtml(p: ProjectInfo, imp: ImportView | null): string {
  const tag = esc(p.name)
  const lines = (p.sync?.imports ?? [])
    .map((i) => {
      const busy = imp?.busy === i.file
      const action = `<button class="link-btn proj-import-btn" type="button" aria-label="${esc(`Import ${i.file}`)}" data-action="project-import" data-tag="${tag}" data-value="${esc(i.file)}"${imp?.busy ? ' disabled' : ''}>${busy ? 'Importing…' : 'Import'}</button>`
      return `<div class="proj-status proj-import"><span class="import-file" title="${esc(i.file)}">${esc(i.file)}</span><span class="import-n">· ${plural(i.tasks, 'task')}</span>${action}</div>`
    })
    .join('')
  const note = imp?.note ? `<p class="proj-status send-note${imp.note.leaving ? ' is-leaving' : ''}">${esc(imp.note.text)}</p>` : ''
  return lines + note
}

/** A connected project's quiet status: todo.txt files to import, then its problems (expanding to the list and its two actions), a missing folder, or a closed repo. */
/** `toggle`: false on the Connect page, whose result line already names the count, so the list shows without its toggle. */
export function projectStatusHtml(p: ProjectInfo, c: ConvertView | null, imp: ImportView | null = null, toggle = true): string {
  const s = p.sync
  if (!isConnected(p) || !s) return ''
  const tag = esc(p.name)
  if (s.state === 'no-repo') return `<div class="proj-status">${esc(repoLabel(p.repo))} is not open in Orca</div>`
  if (s.state === 'no-folder')
    return `<div class="proj-status">Folder not found · <button class="link-btn" type="button" data-action="project-reconnect" data-tag="${tag}">Reconnect</button></div>`
  const unread = s.unread?.length
    ? `<div class="proj-status" title="${esc(s.unread.join(', '))}">${plural(s.unread.length, 'edited file')} not read yet: More › Reload from files</div>`
    : ''
  const imports = unread + importLinesHtml(p, imp)
  if (s.problems.length === 0) return imports
  const open = c?.open ?? false
  // Whole files that could not be read need converting, apart from the repo config and those that only need the list marker; line problems count as lines.
  const listable = new Set(s.problems.filter((f) => f.tasks).map((f) => f.file)).size
  const convert = new Set(s.problems.filter((f) => !isConfigFile(f.file) && !f.tasks && !f.line && !isWarning(f)).map((f) => f.file)).size
  const rest = problemCounts(s.problems.filter((f) => isConfigFile(f.file) || f.line || isWarning(f)))
  const said = [convert ? `${plural(convert, 'file')} need${convert === 1 ? 's' : ''} converting` : '', ...rest, listable ? `${listable} can be ${listable === 1 ? 'a list' : 'lists'}` : '']
    .filter(Boolean)
    .join(' · ')
  const line = `<button class="link-btn proj-problems" type="button" data-action="project-problems" data-tag="${tag}" aria-expanded="${open}">${said}</button>`
  if (!open || !c) return `${imports}<div class="proj-status">${line}</div>`
  // A checklist file read as several tasks can opt in as a list instead.
  const files = s.problems
    .map((f) => {
      const making = c.makingList === f.file
      const list = f.tasks
        ? `<button class="link-btn convert-list" type="button" data-action="make-list" data-tag="${tag}" data-value="${esc(f.file)}" aria-label="${esc(`Use as list: ${f.file}`)}"${c.makingList ? ' disabled aria-disabled="true"' : ''}>${making ? 'Converting…' : 'Use as list'}</button>`
        : ''
      const where = problemWhere(f)
      return `<li class="convert-file"><span class="convert-name" title="${esc(where)}">${esc(where)}</span><span class="convert-error" title="${esc(messageText(f.error))}">${messageHtml(f.error)}</span>${list}</li>`
    })
    .join('')
  const sendLabel = c.sending ? 'Sending…' : 'Send to agent'
  const send = menuHtml(
    CONVERT_MENU,
    `${SEND_ICON}${sendLabel}`,
    c.runningError ? [] : runningItems(c.running ?? []),
    '',
    c.active !== null,
    c.active ?? -1,
    'send-pick',
    `${sendLabel}: conversion brief`,
    c.runningError || (c.running === null ? 'Loading…' : 'No agents running'),
    '',
    c.runningError ? '<button class="text-btn" type="button" data-action="send-retry">Retry</button>' : ''
  )
  const copy = copyButton('copy-convert', 'text-btn copy-handoff', 'Copy brief for an agent', `${COPY}Copy brief`, c.copied)
  const note = c.note ? `<p class="send-note${c.note.error ? ' is-error' : ''}${c.note.leaving ? ' is-leaving' : ''}">${esc(c.note.text)}</p>` : ''
  return `${imports}<div class="proj-status is-open">${toggle ? line : ''}<ul class="convert-files">${files}</ul><div class="agent-handoff">${send}${copy}</div>${note}</div>`
}

/** What Repository opens in the same menu: None, then the repos open in Orca (null while loading); one linked elsewhere names its project. */
export function repoItems(p: Project, repos: readonly string[] | null, all: readonly Project[]): MenuItem[] {
  const names = [...new Map([...(repos ?? []), ...(p.repo ? [p.repo] : [])].map((r) => [r.toLowerCase(), r])).values()]
  return [
    { value: 'repo:', label: 'None', group: 'Repository' },
    ...names.map((name) => {
      const owner = all.find((o) => o.name !== p.name && o.repo?.toLowerCase() === name.toLowerCase())
      return { value: `repo:${name}`, label: repoLabel(name), group: 'Repository', ...(repoLabel(name) !== name ? { title: name } : {}), ...(owner ? { hint: owner.name } : {}) }
    })
  ]
}

/** A project's prefix and the number its next new to-do gets. */
export type PrefixView = { prefix: string; next: number }

/** `menu`: the open row menu with its items; `renaming`, `prefixing`, `palette`, `confirming`, `problems`: lower-case project names. */
export type ProjectsView = {
  /** By project name: a code folder typed there that cannot be used. */
  folderErrors?: Record<string, FolderError>
  projects: readonly ProjectInfo[]
  menu: { name: string; active: number; items: readonly MenuItem[]; current: string; empty?: string } | null
  renaming: string | null
  /** The project whose Prefix editor is open. */
  prefixing?: string | null
  palette: string | null
  confirming: string | null
  problems?: string | null
  convert?: ConvertView | null
  /** The project (lower-case) with an import running or just done, and its state. */
  importing?: { name: string; view: ImportView } | null
  /** Each project's prefix by lower-case name; absent for a list that shows no prefix rows. */
  prefixes?: Record<string, PrefixView>
  /** Why a prefix was refused, by lower-case project. */
  prefixErrors?: Record<string, string>
  /** What the open prefix editor holds, when not the stored prefix: typed, or refused. */
  prefixDraft?: string | null
}

/** A project's Prefix editor: the field, its next address, the hint and a refusal. */
function prefixEditorHtml(p: ProjectInfo, info: PrefixView | undefined, error: string | undefined, draft: string | null | undefined): string {
  const next = `<span class="proj-prefix-next">${info?.prefix ? `Next: ${esc(info.prefix)}-${info.next}` : ''}</span>`
  const problem = error ? `<div class="proj-prefix-error" id="p-prefix-error" role="alert">${esc(error)}</div>` : ''
  return `<div class="proj-prefix"><input id="p-prefix" class="proj-prefix-input" value="${esc(draft ?? info?.prefix ?? '')}" data-tag="${esc(p.name)}" placeholder="Auto" maxlength="6" autocomplete="off" spellcheck="false" autocapitalize="characters" aria-label="Prefix for ${esc(p.name)}" aria-describedby="${error ? 'p-prefix-error p-prefix-hint' : 'p-prefix-hint'}"${error ? ' aria-invalid="true"' : ''} />${next}</div><div class="proj-prefix-hint" id="p-prefix-hint">New to-dos only; existing keep theirs</div>${problem}`
}

/** A row per project: mark, name, repo or folder, open count and its ⋯ menu, then its status line; or the inline rename, palette or confirm. */
export function projectRowsHtml(v: ProjectsView): string {
  if (v.projects.length === 0) return empty('No projects yet', 'Create one below, or add +name to a to-do.')
  return v.projects
    .map((p) => {
      const key = p.name.toLowerCase()
      const mark = projectMark(p.name, { [key]: p.color })
      if (v.confirming === key) {
        // The row counts only open to-dos; all of them move.
        const open = p.open < p.total ? ` (${p.open} open)` : ''
        const moves = p.total ? ` Its ${p.total} to-do${p.total === 1 ? '' : 's'}${open} move${p.total === 1 ? 's' : ''} to No project.` : ''
        return `<div class="proj-row is-confirm">${mark}<span class="confirm-text">Delete ${esc(p.name)}?${moves}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="project-delete-cancel">Cancel</button><button class="text-btn danger" type="button" data-action="project-delete" data-tag="${esc(p.name)}">Delete</button></span></div>`
      }
      const name =
        v.renaming === key
          ? `<input id="p-rename" class="proj-input" value="${esc(p.name)}" data-tag="${esc(p.name)}" maxlength="60" autocomplete="off" spellcheck="false" aria-label="Rename ${esc(p.name)}" />`
          : `<span class="proj-name">${esc(p.name)}</span>`
      const repo = isConnected(p)
        ? `<span class="proj-repo" title="${esc(`${repoLabel(p.repo)}/${p.folder}`)}">${esc(p.folder)}</span>`
        : p.repo
          ? `<span class="proj-repo" title="${esc(p.repo)}">${esc(repoLabel(p.repo))}</span>`
          : '<span class="proj-repo is-none">—</span>'
      const menuName = projectMenu(p.name)
      const m = v.menu?.name === menuName ? v.menu : null
      const more = menuHtml(menuName, DOTS_ICON, m?.items ?? [], m?.current ?? '', m !== null, m?.active ?? -1, 'proj-more', `${p.name}: rename, prefix, colour, repository, folder, delete`, m?.empty ?? '', '', '', 'menu')
      const palette = v.palette === key ? paletteHtml(p.name, p.color, 'project-color') : ''
      const status = projectStatusHtml(p, v.problems === key ? (v.convert ?? null) : null, v.importing?.name === key ? v.importing.view : null)
      const hint = p.repo ? `Code folder: uses ${repoLabel(p.repo)}’s folder` : `Code folder, such as ${codeFolderExample()}`
      const folderErr = v.folderErrors?.[p.name]
      const errId = `proj-path-error-${menuId(key)}`
      const warn = Boolean(p.codeFolder && p.codeFolderFound === false)
      const warnId = `proj-path-warn-${menuId(key)}`
      const pathDescribed = [folderErr ? errId : '', warn ? warnId : ''].filter(Boolean).join(' ')
      const code = `<div class="proj-code"><input class="proj-path" data-tag="${esc(p.name)}" value="${esc(folderErr?.typed ?? p.codeFolder ?? '')}" placeholder="${esc(hint)}" aria-label="${esc(p.name)}: code folder"${folderErr ? ' aria-invalid="true"' : ''}${pathDescribed ? ` aria-describedby="${pathDescribed}"` : ''} autocomplete="off" spellcheck="false" maxlength="400" /></div>${folderErr ? `<p id="${errId}" class="error proj-code-error" role="alert">${esc(folderErr.why)}</p>` : ''}${
        warn ? `<p id="${warnId}" class="proj-warn">This folder is not on this computer. Check the path.</p>` : ''
      }<div class="proj-code"><label class="proj-check-row"><span class="proj-check-label">Check</span><input class="proj-path proj-check" data-tag="${esc(p.name)}" value="${esc(p.check ?? '')}" placeholder="Before done, such as npm test" aria-label="${esc(p.name)}: check command" autocomplete="off" spellcheck="false" maxlength="500" /></label></div>`
      const info = v.prefixes?.[key]
      const tag = v.prefixes && info?.prefix && v.prefixing !== key ? `<span class="proj-prefix-tag" title="Prefix">${esc(info.prefix)}</span>` : ''
      const editor = v.prefixing === key ? prefixEditorHtml(p, info, v.prefixErrors?.[key], v.prefixDraft) : ''
      return `<div class="proj-row${v.palette === key ? ' is-picking' : ''}">${mark}${name}${tag}${repo}<span class="proj-n">${p.open} open</span>${more}</div>${code}${status}${palette}${editor}`
    })
    .join('')
}

/** `adding`: the colour the new project will get, or null for the + New project row. */
export const newProjectHtml = (adding: TagColor | null): string =>
  adding
    ? `<div class="proj-row is-new"><span class="project" data-color="${esc(adding)}"><span class="dot"></span></span><input id="p-new" class="proj-input" placeholder="Project name" maxlength="60" autocomplete="off" spellcheck="false" aria-label="New project name" /></div>`
    : `<button class="proj-add" type="button" data-action="project-new">${PLUS_ICON}New project</button>`

