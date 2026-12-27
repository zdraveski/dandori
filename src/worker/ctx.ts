// Shared worker config, helpers, and typed runtime context.
import { stat } from 'node:fs/promises'
import type { HostResult } from 'orca/host'
import type { Disposable, HostCallError, OrcaWorkerApi } from 'orca/worker'
import { ACTIVITY_KEY, parseActivity, recordChanges } from '../activity'
import { addSpent, addTokens, EFFORT_KEY, finishedRuns, finishedRunSessions, parseEffort, type EffortState, type FinishedSession, type TokenSample } from '../effort'
import {
  nextWaitDelay,
  parentOf,
  parentProblem,
  parseTodos,
  releaseWaits,
  spawnRepeats,
  STORAGE_KEY,
  WAIT_TIMER_MAX_MS,
  waitProblem,
  type AgentState,
  type PriorityFilter,
  type Session,
  type Todo,
  type TodoPatch
} from '../model'
import type { Note } from '../notes'
import type { Notice } from '../notify'
import { findProject, parseProjects, PROJECTS_KEY, syncProjects, type Project, type ProjectInfo } from '../projects'
import { findByRef, parseRefState, REFS_KEY, withRefs, type RefState } from '../refs'
import type { Handout } from '../reports'
import { readChunked, readMap, writeChunked, writeMap } from '../store'
import {
  CONFLICTS_KEY,
  fileView,
  isGone,
  textHash,
  type Checkout,
  type Conflict,
  type FileTodo,
  type FolderStatuses,
  type Folders,
  type RefreshSummary,
  type Synced
} from '../todofile'
import { parseTodoTxt, taskText, type TodoTxtTask } from '../todotxt'
import type { SavedView } from '../views'

export const STATUS_ITEM = 'open-count'
export const PASTE_CHUNK = 4000
/** The most Orca takes as a new agent's prompt (`agent.launch`). */
export const PROMPT_CHARS = 4096
/** Typed before a note handed to an agent, outside the paste, as SEND_LEAD is for a to-do. */
export const NOTE_LEAD = 'Here is a note from Dandori: '
/** Storage key of each imported todo.txt's content hash, by absolute path. */
export const IMPORTED_KEY = 'folders.imported'
/** An import's record of a task while its file is being written: this, then the file's name. */
export const PENDING_IMPORT = 'pending:'
/** Storage key of a project rename under way (`{ from, project }`, the old name and the new record), else null. */
export const RENAME_KEY = 'projects.renaming'
/** Storage key of the flag set once the panel has asked whether to show the Guide. */
export const GUIDE_SEEN_KEY = 'guide.seen'
/** The most text one reply to an agent takes. */
export const REPLY_MAX = 4000
export const STABLE_MS = 500

/** The large view's tab: an empty file the board editor opens by name (the manifest's `filenames`), the same path in every workspace. */
export const BOARD_FILE = '.dandori/To-dos'
/** What Orca's own Source view of the tab shows, in place of a blank page. */
export const BOARD_TEXT = 'This file only opens the Dandori board and holds no to-dos.\nTo see the board again, choose "To-dos board" in the view buttons above.\n'
/** Keeps that file, and itself, out of git; written once and never overwritten. */
export const BOARD_IGNORE = '.dandori/.gitignore'
export const BOARD_IGNORE_TEXT = '# Dandori: the large view opens To-dos as a tab; it only holds a note, and stays out of git.\nTo-dos\n.gitignore\n'

export const PRIORITY_FILTERS: readonly string[] = ['any', 'high', 'med', 'low', 'none'] satisfies PriorityFilter[]

/** The file fields a Dandori edit can change; status carries its completion date. */
export const EDIT_FIELDS = ['title', 'status', 'priority', 'tags', 'links', 'description', 'notes', 'parent', 'wait', 'doneBy', 'due', 'repeat'] as const satisfies readonly (keyof FileTodo)[]
export type EditField = (typeof EDIT_FIELDS)[number]
/** A to-do as its file holds it: with the parent's address. */
export type FileTodoView = Todo & { parent: string | null }
/** The value of a field edited before this worker knew: it may have been anything. */
export const UNKNOWN = Symbol('unknown')

/** One workspace in Orca's `workspace.list`. */
export type WorkspaceRow = HostResult<'workspace.list'>['workspaces'][number]

/** A workspace path in a WSL distribution, as Windows reaches it (`\\wsl$\…`, `\\wsl.localhost\…`). */
export const WSL_PATH = /^[\\/]{2}wsl(?:\$|\.localhost)[\\/]/i

/** The images a paste can bring: the file's ending, how its base64 starts, and its name. */
export const IMAGE_KINDS: Record<string, { ext: string; magic: string; name: string }> = {
  'image/png': { ext: 'png', magic: 'iVBORw0KGgo', name: 'PNG' },
  'image/jpeg': { ext: 'jpg', magic: '/9j/', name: 'JPEG' },
  'image/gif': { ext: 'gif', magic: 'R0lGOD', name: 'GIF' },
  'image/webp': { ext: 'webp', magic: 'UklGR', name: 'WebP' }
}

/** The pause before a write pass over the to-do files; tests shorten it. */
export const filesDebounce = { ms: 300 }
/** How often connected folders are looked at (tests hold it off), and how long a changed file must be still before it is read. */
export const folderPoll = { ms: 2000 }
/** How long after a failed file write it is tried again: `ms`, doubled after every further failure up to `maxMs`. Tests shorten both. */
export const writeRetry = { ms: 2000, maxMs: 60_000 }
/** How long a check command may run. Tests shorten it. */
export const checkTiming = { ms: 10 * 60_000 }
/** The home folder the agent-report inbox is under (`<home>/.dandori/<id>/inbox.md`; null is the user's) and how often it is read. Tests point `home` at a temp folder, never the real one. */
export const reportInbox: { home: string | null; ms: number } = { home: null, ms: 5000 }
/** How often the agent CLI's request folder is read while its setting is on (cli.ts); `fastMs` for `fastForMs` after a served request, as a command often sends more. */
export const cliTiming = { ms: 150, retryMs: 5000, fastMs: 25, fastForMs: 2000 }
/** The wait timer's longest step; tests shorten it to see a capped timer re-arm. */
export const waitTiming = { maxMs: WAIT_TIMER_MAX_MS }
/** How long the status bar and notification calls may take before they count as failed, so a hung one cannot block the next; tests shorten it. */
export const hostTiming = { ms: 10_000 }
/** The local hour from which a due date is told, and how often the clock is looked at; tests change both. */
export const dueTiming = { hour: 9, ms: 60_000 }
/** Tool changes reach the panel at most once per `ms` (posts are capped at 200 per 10 s); tests read it to wait. */
export const toolPostTiming = { ms: 250 }
/** How long the `done` of an agent that just booted is held: Claude's prompt follows it in 2 to 3 s. Tests shorten it. */
export const bootTiming = { ms: 10_000 }
/** Status changes of agents on no to-do reach the panel at most once per `ms`, so it reads the agent lists no more often. */
export const agentPostTiming = { ms: 1000 }
/**
 * How the worker checks a code folder is there, and how long it waits: a share on an offline NAS can take the whole SMB
 * timeout to answer, so after `timeoutMs` the answer is unknown. Tests swap `stat` for a slow one.
 */
export const folderCheck: { stat: (path: string) => Promise<{ isDirectory(): boolean }>; timeoutMs: number } = { stat, timeoutMs: 1000 }
/**
 * How often a run of steps is looked at; how long its agent may stay unlisted or idle before that counts as gone; and how
 * long it must stay done, with nothing reported, to count as finished. Tests shorten all three.
 */
export const runTiming = { ms: 5000, graceMs: 5 * 60 * 1000, quietMs: 30_000, tickHoldMs: 10 * 60 * 1000 }

/**
 * IMPORTED_KEY's record of one imported task: the file, the hash of the task's text (its line without a leading `x `, dates and
 * `(A)` priority, so ticking or re-dating a line keeps its key) and which time that text appears in the file (`nth`, from 1),
 * so a changed file or a retried import skips what it already wrote.
 */
export const importTaskKey = (path: string, line: string, nth: number): string => `${path}#${textHash(taskText(line))}#${nth}`

/** The tasks of todo.txt `text` with their record keys, in order: today's, and the one imports before 1.2.0 wrote, with a done line's `pri:A` in the text. */
export function keyedTasks(path: string, text: string): { keys: string[]; task: TodoTxtTask }[] {
  const seen = new Map<string, number>()
  const seenBefore = new Map<string, number>()
  const count = (map: Map<string, number>, same: string): number => {
    const nth = (map.get(same) ?? 0) + 1
    map.set(same, nth)
    return nth
  }
  return text.split(/\r?\n/).flatMap((line) => {
    const task = line.trim() ? parseTodoTxt(line)[0] : undefined
    if (!task) return []
    const before = taskText(line, true)
    const old = `${path}#${textHash(before)}#${count(seenBefore, before)}`
    return [{ keys: [importTaskKey(path, line, count(seen, taskText(line))), old], task }]
  })
}

export const invalid = (message: string): Error => Object.assign(new Error(message), { code: 'invalid_params' })

export const fields = (input: unknown): Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {}

export function idOf(input: unknown): string {
  const id = fields(input).id
  if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id from todos.list or its address, such as "WEB-12"')
  return id
}

export function textOf(input: unknown, name: string, hint: string): string {
  const value = fields(input)[name]
  if (typeof value !== 'string' || !value.trim()) throw invalid(`${name} must be ${hint}`)
  return value.trim()
}

/** Rejects with the host's code and a message that says what failed and why. */
export function hostFailed(what: string, error: unknown): Error {
  const code = (error as Partial<HostCallError>)?.code ?? 'action_failed'
  const reason = error instanceof Error ? error.message : String(error)
  const hint =
    code === 'capability_denied' || code === 'consent_required'
      ? ' Allow Dandori its workspace and agent permissions in Orca, then try again.'
      : ''
  return Object.assign(new Error(`Could not ${what}: ${reason}.${hint}`), { code })
}

export const host = <T>(what: string, call: Promise<T>): Promise<T> =>
  call.catch((error: unknown) => {
    throw hostFailed(what, error)
  })

/** The focused workspace's row, matched by name and branch when its ids differ. */
export const focusedIn = <W extends { id: string; name: string; branch: string | null }>(
  list: readonly W[],
  context: HostResult<'workspace.readContext'>
): W | undefined =>
  list.find((w) => w.id === context?.workspaceId) ?? list.find((w) => w.name === context?.displayName && w.branch === context?.branch)

/** Equal as a file would hold them, whatever the order of an object's keys. */
export const sameValue = (a: unknown, b: unknown): boolean => {
  const sorted = (v: unknown): string | undefined =>
    JSON.stringify(v, (_, x: unknown) => (typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x))
  return sorted(a) === sorted(b)
}

export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
export const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))
export const errorCode = (error: unknown): string => (error as Partial<HostCallError>)?.code ?? 'failed'
export const checkOf = (projects: readonly Project[], todo: Todo): string | undefined => (todo.project ? findProject(projects, todo.project)?.check : undefined)

/** `call`, or a rejection with code `timeout` after `ms`. */
export function within<T>(call: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`${what} timed out`), { code: 'timeout' })), ms)
  })
  return Promise.race([call, late]).finally(() => clearTimeout(timer))
}

/**
 * `send`, numbering each call: when an older call lands after a newer one did (it timed out with `within`, but the
 * host still applied it), it overwrote the newer item, so `stale` is told to send the newest again.
 */
export function lastSentWins<T, R>(send: (item: T) => Promise<R>, stale: () => void): (item: T) => Promise<R> {
  let sent = 0
  let landed = 0
  return (item) => {
    const n = ++sent
    const call = send(item)
    call.then(
      () => {
        if (n < landed) stale()
        else landed = n
      },
      () => undefined
    )
    return call
  }
}

export type ListedWorkspace = { id: string; name: string; branch: string | null; project: string | null }

export type RunningAgentRow = {
  terminalId: string
  agent: string | null
  title: string | null
  state: AgentState
  workspaceId: string
  workspace: string
  branch: string | null
  sessionId: string | null
  stateStartedAt: number
  repo: string | null
  task: string | null
}

export type SyncService = {
  loadSynced: () => Promise<Synced>
  loadStatus: () => Promise<FolderStatuses>
  loadConflicts: () => Promise<Record<string, Conflict>>
  listFolder: (dir: string) => Promise<string[] | null>
  inDir: (path: string, dir: string) => boolean
  baseName: (path: string) => string
  checkouts: (cached?: boolean) => Promise<Checkout[]>
  migrate: () => Promise<void>
  forget: (key: string) => Promise<void>
  renameRecords: (from: string, to: string) => Promise<void>
  readFolders: (map: Folders, only?: string, created?: ReadonlySet<string>) => Promise<{ summary: RefreshSummary; written: number }>
  startPoll: (delay?: number) => void
  scheduleFiles: () => void
  flush: () => Promise<void>
  syncedPathOf: (todo: Todo) => Promise<string | undefined>
  fileOf: (todo: Todo) => Promise<string | undefined>
  openInEditor: (file: string, project: string | null, show?: boolean) => Promise<{ opened: true }>
  refreshFiles: (project?: string) => Promise<{ summary: RefreshSummary; map: Folders }>
  boot: () => void
  stopAsync: () => Promise<void>
}

export type ProjectsService = {
  OUTSIDE: string
  projectIn: (projects: readonly Project[], input: unknown) => Project
  colorIn: (input: unknown) => import('../model').TagColor | undefined
  repoIn: (input: unknown, projects: readonly Project[], project?: Project) => string | null | undefined
  folderFound: (path: string) => Promise<boolean | null>
  infos: (projects: readonly Project[], todos: readonly Todo[]) => Promise<ProjectInfo[]>
  withFound: (p: ProjectInfo) => Promise<ProjectInfo>
  projectFound: <T extends { project: ProjectInfo }>(r: T) => Promise<T>
  outsideRepo: (folder: { root: string; dir: string }) => Promise<boolean>
  readConfig: (root: string) => Promise<{ file: string; text: string } | null>
  connect: (input: unknown, create?: { name: string; repo: string }) => Promise<{ project: ProjectInfo; read: RefreshSummary; written: number }>
  finishRename: () => Promise<void>
  loadDefaultFolder: () => Promise<string | null>
}

export type TodosService = {
  overTick: <T>(input: unknown, saved: Promise<T>) => Promise<T>
  updateOne: (input: unknown, seen?: (before: readonly Todo[]) => void) => Promise<Todo & { was?: number }>
  updateOneUnlocked: (input: unknown, seen?: (before: readonly Todo[]) => void) => Promise<Todo & { was?: number }>
  withOne: (before: readonly Todo[], one: Todo) => Todo[]
  fullImagePaths: (text: string, todo: Todo) => Promise<string>
}

export type NotesService = {
  loadNotes: () => Promise<Note[]>
  noteId: (input: unknown) => string
}

export type AgentsService = {
  link: (id: string, session: Omit<Session, 'at' | 'startedAt'>) => Promise<Todo>
  fitPrompt: (prompt: string, here: boolean, name: string, lead: string, what?: string, content?: string) => Promise<string>
  fitTodo: (prompt: string, here: boolean, todo: Todo, kind: string) => Promise<string>
  noCreate: (what: string) => string | null
  codeFolderOf: (todo: Todo) => Promise<{ folder: import('../codefolder').CodeFolder | null; workspaceId: string | null; localIds: Set<string>; rows: WorkspaceRow[] }>
  worktreeFor: (todo: Todo, place: { folder: import('../codefolder').CodeFolder | null; workspaceId: string | null; rows: readonly WorkspaceRow[] }) => Promise<import('../worktree').WorktreeTarget | null>
  launchesAlone: <T>(todoId: string, kind: 'start' | 'retry', run: () => Promise<T>) => Promise<T>
  startedIn: (workspace: ListedWorkspace, agent: string, terminalId: string) => Omit<Session, 'at' | 'startedAt'>
  startInWorktree: (todo: Todo, agent: string, baseBranch?: string, typed?: string) => Promise<Todo>
  launchOn: {
    (todo: Todo, workspace: ListedWorkspace, agent: string, wanted?: undefined, typed?: string): Promise<string>
    (todo: Todo, workspace: ListedWorkspace, agent: string, wanted: () => Promise<boolean>): Promise<string | null>
  }
  agentsIn: (workspaceId: string) => Promise<import('../run').RunAgent[] | null>
  listAgents: () => Promise<{ agents: RunningAgentRow[]; failed: string[] }>
  runningAgents: () => Promise<RunningAgentRow[]>
  pasteInto: (agent: RunningAgentRow, text: string, what: string) => Promise<void>
  agentIn: (terminalId: string) => Promise<RunningAgentRow>
  dropCheck: (todo: Todo) => Promise<void>
  autoPending: Set<string>
  autoReview: (before: readonly Todo[], after: readonly Todo[], ids: ReadonlySet<string>) => void
  isLaunchingOrReplying: (todoId: string) => boolean
}

export type AutomationService = {
  inboxFor: (id: string, handout: Handout) => string
  reportsOn: () => Promise<boolean>
  ticksOn: () => Promise<boolean>
  gateOn: () => Promise<boolean>
  readReports: () => Promise<boolean>
  freshReports: () => Promise<void>
  armReports: () => void
  onThisComputer: (rows: readonly WorkspaceRow[], workspaceId: string) => boolean
  footerFor: (todo: Todo, workspaceId: string, rows?: readonly WorkspaceRow[], typed?: string) => Promise<string | null>
  footerHere: (todo: Todo, here: boolean, typed?: string) => Promise<string | null>
  withEarlier: (todo: Todo, workspaceId: string | null, footer: string | null, typed?: string, skip?: string) => string | null
  handOut: (todo: Pick<Todo, 'id'>, handout: Handout) => Promise<string | null>
  instanceId: () => Promise<string>
  showNotice: (notice: Notice) => Promise<void>
  runner: ReturnType<typeof import('../run').createRunner>
  agentQueue: ReturnType<typeof import('../queue').createQueue>
  checks: ReturnType<typeof import('../check').createChecks>
  unblocked: (before: readonly Todo[], next: readonly Todo[], start: boolean) => void
  boot: () => void
}

export type OpsService = {
  changeViews: <T>(change: (views: SavedView[]) => { views: SavedView[]; result: T }) => Promise<T>
  home: () => string
  forNotices: () => Promise<{ todos: Todo[]; shown: Todo[] }>
  show: (notices: readonly Notice[]) => Promise<void>
  refreshStatus: () => void
  checkNotices: () => void
  boot: () => void
  stopAsync: () => Promise<void>
}

export type WorkerCtx = {
  orca: OrcaWorkerApi
  quiet: Map<string, string>
  forCli: Map<string, (input: unknown) => unknown>
  edited: Map<string, Map<EditField, unknown>>
  editedAt: Map<string, Map<EditField, number>>
  get stopped(): boolean
  getQueue: () => Promise<unknown>
  serial: <T>(fn: () => Promise<T>) => Promise<T>
  track: (d: Disposable | void) => void
  onStop: (fn: () => void) => void
  shared: (name: string, handler: (input: unknown) => unknown) => void
  load: () => Promise<Todo[]>
  loadProjects: () => Promise<Project[]>
  loadRefs: () => Promise<RefState>
  armWaits: (todos: readonly Todo[]) => void
  releaseStored: () => Promise<Todo[]>
  readList: () => Promise<Todo[]>
  readSessionTokens: (sessionId: string, workspaceId: string | null) => Promise<number>
  seedBaseline: (id: string, sessionId: string, totalTokens: number) => Promise<void>
  logActivity: (before: readonly Todo[] | null, after: readonly Todo[], records?: Synced) => Promise<void>
  save: (list: Todo[], projects?: Project[], now?: number, records?: Synced) => Promise<Todo[]>
  changedFields: (before: Todo, after: Todo) => EditField[]
  noteEdits: (before: readonly Todo[], after: readonly Todo[], stored?: Promise<unknown>) => void
  changeUnlocked: <T>(fn: (todos: Todo[]) => { todos: Todo[]; result: T } | Promise<{ todos: Todo[]; result: T }>, now?: number) => Promise<T>
  change: <T>(fn: (todos: Todo[]) => { todos: Todo[]; result: T } | Promise<{ todos: Todo[]; result: T }>, now?: number) => Promise<T>
  changeOneUnlocked: (fn: (todos: Todo[]) => { todos: Todo[]; result: Todo } | Promise<{ todos: Todo[]; result: Todo }>) => Promise<Todo & { was?: number }>
  changeOne: (fn: (todos: Todo[]) => { todos: Todo[]; result: Todo } | Promise<{ todos: Todo[]; result: Todo }>) => Promise<Todo & { was?: number }>
  workspaces: () => Promise<ListedWorkspace[]>
  byIdOrRef: (todos: readonly Todo[], key: string, moved?: RefState['moved']) => Todo | undefined
  namedIn: (todos: readonly Todo[], keys: readonly string[]) => { key: string; todo: Todo | undefined }[]
  idIn: (todos: readonly Todo[], key: string) => string
  todoOf: (key: string) => Promise<Todo>
  parentFor: (todos: readonly Todo[], childId: string, key: string, moved?: RefState['moved']) => Todo
  resolveBlocker: (todos: readonly Todo[], id: string, patch: TodoPatch) => void
  sync: SyncService
  projects: ProjectsService
  todos: TodosService
  notes: NotesService
  agents: AgentsService
  automation: AutomationService
  ops: OpsService
  stop: () => Promise<void>
}

export function createWorkerCtx(orca: OrcaWorkerApi): WorkerCtx {
  let queue: Promise<unknown> = Promise.resolve()
  const quiet = new Map<string, string>()
  const forCli = new Map<string, (input: unknown) => unknown>()
  const edited = new Map<string, Map<EditField, unknown>>()
  const editedAt = new Map<string, Map<EditField, number>>()
  const disposables: Disposable[] = []
  const stoppers: Array<() => void> = []
  let waitTimer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  const load = async (): Promise<Todo[]> => parseTodos(await readChunked(orca.storage, STORAGE_KEY))
  const loadProjects = async (): Promise<Project[]> => parseProjects(await orca.storage.get(PROJECTS_KEY))
  const loadRefs = async (): Promise<RefState> => parseRefState(await orca.storage.get(REFS_KEY))

  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn)
    queue = run.catch(() => undefined)
    return run
  }

  const track = (d: Disposable | void): void => {
    if (d) disposables.push(d)
  }

  const onStop = (fn: () => void): void => {
    stoppers.push(fn)
  }

  const shared = (name: string, handler: (input: unknown) => unknown): void => {
    forCli.set(name, handler)
    orca.panels.handle(name, handler as Parameters<typeof orca.panels.handle>[1])
  }

  const armWaits = (todos: readonly Todo[]): void => {
    clearTimeout(waitTimer)
    waitTimer = undefined
    const delay = stopped ? null : nextWaitDelay(todos, Date.now(), waitTiming.maxMs)
    if (delay === null) return
    waitTimer = setTimeout(() => {
      waitTimer = undefined
      serial(releaseStored).catch((error: unknown) => orca.log(`Could not release the waiting to-dos: ${message(error)}`))
    }, delay)
  }

  const releaseStored = async (): Promise<Todo[]> => {
    const todos = await load()
    const released = releaseWaits(todos, Date.now())
    if (released) {
      noteEdits(todos, released)
      return save(todos)
    }
    armWaits(todos)
    return todos
  }

  const readList = (): Promise<Todo[]> =>
    serial(releaseStored).catch((error: unknown) => {
      orca.log(`Could not release the waiting to-dos before a read: ${message(error)}`)
      return load()
    })

  const seedSessionTokens = (
    state: EffortState,
    seeds: ReadonlyMap<string, readonly TokenSample[]>,
    live: ReadonlySet<string>
  ): EffortState => {
    let changed = false
    const next: EffortState = Object.create(null) as EffortState
    for (const [id, e] of Object.entries(state)) next[id] = e
    for (const [id, list] of seeds) {
      if (!live.has(id) || !list.length) continue
      const prevEntry = next[id]
      const seen = Object.create(null) as Record<string, number>
      if (prevEntry?.sessionTokens) {
        for (const [k, v] of Object.entries(prevEntry.sessionTokens)) seen[k] = v
      }
      let entryChanged = false
      for (const { sessionId, totalTokens } of list) {
        if (!sessionId || !Number.isFinite(totalTokens) || totalTokens <= 0) continue
        const rounded = Math.round(totalTokens)
        const prev = seen[sessionId] ?? 0
        if (rounded > prev) {
          delete seen[sessionId]
          seen[sessionId] = rounded
          entryChanged = true
        }
      }
      if (!entryChanged) continue
      changed = true
      next[id] = { ...prevEntry, sessionTokens: seen }
    }
    return changed ? next : state
  }

  const hasSessionHistory = (): boolean =>
    orca.host.has('agent.listSessions') && (orca.grantedCapabilities ?? []).includes('history:read')

  const readSessionTokens = async (sessionId: string, workspaceId: string | null): Promise<number> => {
    if (stopped || !sessionId || !hasSessionHistory()) return 0
    const query = workspaceId ? { workspaceId, limit: 200 } : { limit: 200 }
    try {
      const res = await within(orca.host.call('agent.listSessions', query), Math.min(hostTiming.ms, 3000), 'listing agent sessions')
      const hit = Array.isArray(res?.sessions) ? res.sessions.find((s) => s.sessionId === sessionId) : undefined
      return hit && Number.isFinite(hit.totalTokens) && hit.totalTokens > 0 ? Math.round(hit.totalTokens) : 0
    } catch {
      return 0
    }
  }

  const seedBaseline = async (id: string, sessionId: string, totalTokens: number): Promise<void> => {
    if (stopped || !sessionId || !(totalTokens > 0)) return
    try {
      await serial(async () => {
        if (stopped) return
        const current = await load()
        const live = new Set(current.map((t) => t.id))
        const state = parseEffort(await readMap(orca.storage, EFFORT_KEY))
        const next = seedSessionTokens(state, new Map([[id, [{ sessionId, totalTokens }]]]), live)
        if (next !== state) await writeMap(orca.storage, EFFORT_KEY, next)
      })
    } catch (error) {
      orca.log(`Could not seed session token baseline: ${message(error)}`)
    }
  }

  const snapshotTokens = (finished: ReadonlyMap<string, readonly FinishedSession[]>): void => {
    if (!finished.size || stopped || !hasSessionHistory()) return
    const workspaces = new Set<string>()
    let anyNullWorkspace = false
    for (const list of finished.values()) {
      for (const s of list) {
        if (s.workspaceId) workspaces.add(s.workspaceId)
        else anyNullWorkspace = true
      }
    }
    const query = !anyNullWorkspace && workspaces.size === 1 ? { workspaceId: [...workspaces][0], limit: 200 } : { limit: 200 }
    void within(orca.host.call('agent.listSessions', query), Math.min(hostTiming.ms, 3000), 'listing agent sessions')
      .then(async (res) => {
        const sessions = Array.isArray(res?.sessions) ? res.sessions : []
        if (stopped || !sessions.length) return
        const bySession = new Map<string, number>()
        for (const s of sessions) {
          if (s.sessionId && s.totalTokens > 0) bySession.set(s.sessionId, s.totalTokens)
        }
        if (!bySession.size) return
        const samples = new Map<string, TokenSample[]>()
        for (const [id, list] of finished) {
          const matched: TokenSample[] = []
          for (const s of list) {
            const totalTokens = bySession.get(s.sessionId)
            if (totalTokens && totalTokens > 0) matched.push({ sessionId: s.sessionId, totalTokens })
          }
          if (matched.length) samples.set(id, matched)
        }
        if (!samples.size) return
        await serial(async () => {
          if (stopped) return
          const current = await load()
          const live = new Set(current.map((t) => t.id))
          const linked = new Map<string, Set<string>>()
          for (const t of current) {
            const ids = new Set(t.sessions.flatMap((s) => (s.sessionId ? [s.sessionId] : [])))
            if (ids.size) linked.set(t.id, ids)
          }
          try {
            for (const [path, rec] of Object.entries(await ctx.sync.loadSynced())) {
              if (isGone(path) && rec.local) live.add(rec.id)
            }
          } catch {
            return
          }
          const state = parseEffort(await readMap(orca.storage, EFFORT_KEY))
          const highWater = new Map<string, number>()
          for (const entry of Object.values(state)) {
            if (!entry.sessionTokens) continue
            for (const [sid, val] of Object.entries(entry.sessionTokens)) {
              if (val > (highWater.get(sid) ?? 0)) highWater.set(sid, val)
            }
          }
          const seeds = new Map<string, TokenSample[]>()
          for (const [id, list] of samples) {
            const existing = state[id]?.sessionTokens
            const bump: TokenSample[] = []
            for (const { sessionId } of list) {
              const hw = highWater.get(sessionId) ?? 0
              if (hw > (existing?.[sessionId] ?? 0)) bump.push({ sessionId, totalTokens: hw })
            }
            if (bump.length) seeds.set(id, bump)
          }
          const base = seeds.size ? seedSessionTokens(state, seeds, live) : state
          const next = addTokens(base, samples, live, linked)
          if (next !== state) await writeMap(orca.storage, EFFORT_KEY, next)
        })
      })
      .catch((error: unknown) => {
        orca.log(`Could not snapshot session tokens: ${message(error)}`)
      })
  }

  const logActivity = async (before: readonly Todo[] | null, after: readonly Todo[], records?: Synced): Promise<void> => {
    if (!before) return
    const live = new Set(after.map((t) => t.id))
    const runs = finishedRuns(before, after)
    const finished = finishedRunSessions(before, after)
    const spends = runs.size > 0 || before.some((t) => !live.has(t.id))
    try {
      const away = spends ? Object.entries(records ?? (await ctx.sync.loadSynced())).flatMap(([path, rec]) => (isGone(path) && rec.local ? [rec.id] : [])) : []
      for (const id of away) live.add(id)
    } catch (error) {
      orca.log(`Could not read the files' records for the activity log: ${message(error)}`)
      return
    }
    try {
      const state = parseActivity(await readMap(orca.storage, ACTIVITY_KEY))
      const next = recordChanges(state, before, after, Date.now(), live)
      if (next !== state) await writeMap(orca.storage, ACTIVITY_KEY, next)
    } catch (error) {
      orca.log(`Could not write the activity log: ${message(error)}`)
    }
    try {
      if (spends) await writeMap(orca.storage, EFFORT_KEY, addSpent(parseEffort(await readMap(orca.storage, EFFORT_KEY)), runs, live))
    } catch (error) {
      orca.log(`Could not write the agent time: ${message(error)}`)
    }
    if (finished.size > 0) snapshotTokens(finished)
  }

  const save = async (list: Todo[], projects?: Project[], now: number = Date.now(), records?: Synced): Promise<Todo[]> => {
    const stored = await load()
    const spawned = list.some((t) => t.repeat && t.status === 'done') ? spawnRepeats(stored, list, now) : list
    const released = releaseWaits(spawned, Date.now())
    const todos = released ?? spawned
    const synced = syncProjects(todos, projects ?? (await loadProjects()))
    const refs = withRefs(synced.todos, await loadRefs())
    quiet.clear()
    await writeChunked(orca.storage, STORAGE_KEY, refs.todos)
    if (projects || synced.added) await orca.storage.set(PROJECTS_KEY, synced.projects)
    await logActivity(stored, refs.todos, records)
    if (released) ctx.automation.runner.released(spawned, refs.todos)
    if (refs.changed) await orca.storage.set(REFS_KEY, refs.state)
    armWaits(refs.todos)
    ctx.sync.scheduleFiles()
    return refs.todos
  }

  const changedFields = (before: Todo, after: Todo): EditField[] =>
    EDIT_FIELDS.filter((f) => (f === 'parent' ? before.parentId !== after.parentId : JSON.stringify(before[f]) !== JSON.stringify(after[f])))

  const keepNewest = (todos: readonly Todo[], todo: Todo, changed: readonly EditField[]): void => {
    serial(async () => {
      const conflicts = await ctx.sync.loadConflicts()
      const conflict = Object.hasOwn(conflicts, todo.id) ? conflicts[todo.id] : undefined
      if (!conflict) return
      const now = fileView(todos, todo)
      const stale = changed.filter((f) => (conflict.fields?.includes(f) ?? true) && JSON.stringify(conflict.mine[f]) !== JSON.stringify(now[f]))
      if (!stale.length) return
      const mine: FileTodo = { ...conflict.mine, ...Object.fromEntries(stale.map((f) => [f, now[f]])) }
      if (stale.includes('status')) mine.doneAt = now.doneAt
      await orca.storage.set(CONFLICTS_KEY, { ...conflicts, [todo.id]: { ...conflict, mine } })
    }).catch((error: unknown) => orca.log(`Could not update the conflict of ${todo.ref}: ${message(error)}`))
  }

  const noteEdits = (before: readonly Todo[], after: readonly Todo[], stored: Promise<unknown> = Promise.resolve()): void => {
    const old = new Map(before.map((t) => [t.id, t]))
    for (const t of after) {
      const prev = old.get(t.id)
      if (!prev || prev === t) continue
      const changed = changedFields(prev, t)
      if (!changed.length) continue
      const values = edited.get(t.id) ?? new Map<EditField, unknown>()
      for (const f of changed) {
        if (!values.has(f)) values.set(f, f === 'parent' ? (parentOf(before, prev)?.ref ?? null) : f === 'wait' ? fileView(before, prev).wait : prev[f])
      }
      edited.set(t.id, values)
      editedAt.set(t.id, new Map([...(editedAt.get(t.id) ?? []), ...changed.map((f): [EditField, number] => [f, t.updatedAt])]))
      void stored.then(() => keepNewest(after, t, changed), () => undefined)
    }
  }

  const changeUnlocked = async <T>(fn: (todos: Todo[]) => { todos: Todo[]; result: T } | Promise<{ todos: Todo[]; result: T }>, now?: number): Promise<T> => {
    const before = await load()
    const { todos, result } = await fn(before)
    const saving = save(todos, undefined, now)
    noteEdits(before, todos, saving)
    const saved = await saving
    const id = typeof result === 'object' && result !== null && 'ref' in result && 'id' in result ? result.id : undefined
    return (saved.find((t) => t.id === id) ?? result) as T
  }

  const change = <T>(fn: (todos: Todo[]) => { todos: Todo[]; result: T } | Promise<{ todos: Todo[]; result: T }>, now?: number): Promise<T> =>
    serial(() => changeUnlocked(fn, now))

  const changeOneUnlocked = async (fn: (todos: Todo[]) => { todos: Todo[]; result: Todo } | Promise<{ todos: Todo[]; result: Todo }>): Promise<Todo & { was?: number }> => {
    let was: number | undefined
    const todo = await changeUnlocked(async (before) => {
      const done = await fn(before)
      was = before.find((t) => t.id === done.result.id)?.updatedAt
      return done
    })
    return was === undefined ? todo : { ...todo, was }
  }

  const changeOne = (fn: (todos: Todo[]) => { todos: Todo[]; result: Todo } | Promise<{ todos: Todo[]; result: Todo }>): Promise<Todo & { was?: number }> =>
    serial(() => changeOneUnlocked(fn))

  const workspaces = async (): Promise<ListedWorkspace[]> => {
    const { workspaces } = await host('list workspaces', orca.host.call('workspace.list'))
    return workspaces.map((w) => ({ id: w.id, name: w.project ?? w.name, branch: w.branch, project: w.project ?? null }))
  }

  const byIdOrRef = (todos: readonly Todo[], key: string, moved?: RefState['moved']): Todo | undefined =>
    todos.find((t) => t.id === key) ?? findByRef(todos, key, { moved })

  const namedIn = (todos: readonly Todo[], keys: readonly string[]): { key: string; todo: Todo | undefined }[] => {
    const ids = new Map<string, Todo>()
    const refs = new Map<string, Todo>()
    for (const t of todos) {
      if (!ids.has(t.id)) ids.set(t.id, t)
      if (t.ref && !refs.has(t.ref)) refs.set(t.ref, t)
    }
    return keys.map((key) => ({ key, todo: ids.get(key) ?? refs.get(key.trim().toUpperCase()) }))
  }

  const idIn = (todos: readonly Todo[], key: string): string => {
    const todo = byIdOrRef(todos, key)
    if (!todo) throw invalid(`no to-do with id ${key}`)
    return todo.id
  }

  const todoOf = async (key: string): Promise<Todo> => {
    const todo = byIdOrRef(await load(), key, (await loadRefs()).moved)
    if (!todo) throw invalid(`no to-do with id ${key}`)
    return todo
  }

  const parentFor = (todos: readonly Todo[], childId: string, key: string, moved?: RefState['moved']): Todo => {
    const parent = byIdOrRef(todos, key, moved)
    if (!parent) throw invalid(`parent: no to-do with id or address ${key}`)
    const problem = parentProblem(todos, childId, parent.id)
    if (problem) throw invalid(`parent: ${problem}`)
    return parent
  }

  const resolveBlocker = (todos: readonly Todo[], id: string, patch: TodoPatch): void => {
    if (!patch.wait?.by) return
    const blocker = byIdOrRef(todos, patch.wait.by)
    if (!blocker) throw invalid(`wait.by: no to-do with id or address ${patch.wait.by}`)
    const problem = waitProblem(todos, id, blocker.id)
    if (problem) throw invalid(`wait.by: ${problem}`)
    patch.wait = { ...patch.wait, by: blocker.id }
  }

  const stop = async (): Promise<void> => {
    stopped = true
    clearTimeout(waitTimer)
    waitTimer = undefined
    for (const d of disposables.splice(0)) {
      try {
        d.dispose()
      } catch {
        // Already disposed.
      }
    }
    for (const fn of stoppers.splice(0)) {
      try {
        fn()
      } catch {
        // Already stopped.
      }
    }
    await ctx.ops?.stopAsync()
    await ctx.sync?.stopAsync()
  }

  const ctx = {
    orca,
    quiet,
    forCli,
    edited,
    editedAt,
    get stopped() {
      return stopped
    },
    getQueue: () => queue,
    serial,
    track,
    onStop,
    shared,
    load,
    loadProjects,
    loadRefs,
    armWaits,
    releaseStored,
    readList,
    readSessionTokens,
    seedBaseline,
    logActivity,
    save,
    changedFields,
    noteEdits,
    changeUnlocked,
    change,
    changeOneUnlocked,
    changeOne,
    workspaces,
    byIdOrRef,
    namedIn,
    idIn,
    todoOf,
    parentFor,
    resolveBlocker,
    stop
  } as WorkerCtx

  return ctx
}
