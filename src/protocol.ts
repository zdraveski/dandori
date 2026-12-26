// Shared typed Worker <-> UI contracts (pure types only, safe for panel & board bundles).
import type { Entry as ActivityEntry } from './activity'
import type { CodeFolder } from './codefolder'
import type { EffortSummary } from './effort'
import type { Evidence } from './evidence'
import type { FolderSuggestion } from './folders'
import type { Note } from './notes'
import type { ProjectInfo } from './projects'
import type { AgentState, Scope, TagColor, Todo } from './model'
import type { RefreshSummary } from './todofile'
import type { SavedView } from './views'

export type WorkspaceOption = {
  id: string
  name: string
  project: string | null
  branch: string | null
  path?: string
  hostId?: string | null
}

export type WorkspacesListResult = {
  workspaces: WorkspaceOption[]
  focused: string | null
}

export type PastSession = {
  sessionId: string
  agent: string
  title: string
  workspaceId: string | null
  branch: string | null
  updatedAt: number
  running: boolean
}

export type WorktreeOffer =
  | { projectId: string; project: string; on: boolean }
  | { projectId: null; project: null; reason: string; on: false }

export type TodoFolderResult = {
  folder: string | null
  from: 'todo' | 'parent' | 'project' | 'repo' | null
  workspaceId: string | null
  found: boolean | null
  worktree: WorktreeOffer | null
}

export type OfferItem = {
  repo: string
  folder: string
  project: string
  prefix?: string
  declared?: boolean
}

export type RunningAgent = {
  terminalId: string
  agent: string | null
  title: string | null
  workspaceId: string
  workspace: string
  branch: string | null
  repo: string | null
  state: AgentState
}

export type LiveAgentRow = RunningAgent & {
  sessionId: string | null
  stateStartedAt: number
}

export type LiveAgentsResult = {
  terminals: string[]
  failed: string[]
  working: Record<string, number>
  agents: LiveAgentRow[]
}

export type TodoActivityResult = {
  entries: ActivityEntry[]
  estimate: number | null
  spent: number
  tokens: number
}

export type NotifyTestResult = {
  delivered: boolean
  disabled?: boolean
  unsupported?: boolean
  error?: string
}

export type ExportResult = {
  path: string
  todos: number
  notes: number
  projects: number
  views: number
  templates: number
}

export type RestoreResult = {
  added: { todos: number; notes: number; projects: number; views: number; templates: number; colors: number }
  skipped: { todos: number; notes: number; projects: number; views: number; templates: number; colors: number }
  readdressed: number
  leftOut: { views: string[]; templates: string[] }
  defaultFolder: boolean
}

export type FolderSuggestionsResult = {
  suggestions: FolderSuggestion[]
  repos: string[]
}

export type WorkerPanelEvents = {
  'agents.tools': Record<string, string>
  'agents.live': Record<string, never>
}

export type WorkerPayloadTypes = {
  Todo: Todo
  Note: Note
  ProjectInfo: ProjectInfo
  SavedView: SavedView
  RefreshSummary: RefreshSummary
  Evidence: Evidence
  EffortSummary: EffortSummary
  CodeFolder: CodeFolder
  Scope: Scope
  TagColor: TagColor
  WorkspacesListResult: WorkspacesListResult
  PastSession: PastSession
  TodoFolderResult: TodoFolderResult
  OfferItem: OfferItem
  RunningAgent: RunningAgent
  LiveAgentsResult: LiveAgentsResult
  TodoActivityResult: TodoActivityResult
  NotifyTestResult: NotifyTestResult
  ExportResult: ExportResult
  RestoreResult: RestoreResult
  FolderSuggestionsResult: FolderSuggestionsResult
}
