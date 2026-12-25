// The list's only writer: panels, the board and AI agents all go through these requests.
import { localDay } from './due'
import type { HostParams, HostResult } from 'orca/host'
import type { Disposable, HostCallError, OrcaWorkerApi } from 'orca/worker'
import {
  addTodo,
  agentNeedsYou,
  agentRunning,
  FILTERS,
  needsYou,
  NEEDS_YOU_LINE,
  agentProject,
  agentOrder,
  agentTitle,
  agentPrompt,
  applyAgentEvent,
  bulkTodos,
  childrenOf,
  cleanBy,
  asPaste,
  SEND_LEAD,
  handoffText,
  IMAGE_DIR,
  IMAGE_PART_CHARS,
  IMAGE_PARTS,
  splitPrompt,
  reviewPrompt,
  fleshPrompt,
  isStatus,
  isTagColor,
  linkSession,
  matchesScope,
  mergeEdit,
  moveTodo,
  nextWaitDelay,
  parentOf,
  parentProblem,
  parseQuickAdd,
  parsePatch,
  spawnRepeats,
  parseTagColors,
  parseTodos,
  PROJECT_MAX,
  repoKey,
  cutText,
  releaseWaits,
  answeredNotes,
  WAIT_TIMER_MAX_MS,
  scopesOf,
  sessionKey,
  statusBarText,
  STATUSES,
  STORAGE_KEY,
  TAG_COLORS,
  TAG_COLORS_KEY,
  TEXT_FIELDS,
  stopSession,
  unlinkSession,
  updateTodo,
  type TodoPatch,
  visibleTodos,
  withDuplicate,
  waitProblem,
  withoutGoneAgents,
  type LiveTerminals,
  type AgentState,
  type Filter,
  type PriorityFilter,
  type Scope,
  type Session,
  type TagColor,
  type Todo,
  isDone,
  linkedSessions,
  markStopped,
  takeResets,
  checklist,
  checklistItems
} from './model'
import { dataBlock, NOTE_DATA_NOTE, promptLine } from './untrusted'
import { ToolTracker } from './tools'
import { clip, DUE_TOLD_KEY, NOTIFICATIONS_SETTING, NOTIFIED_KEY, notesFullNotice, notesTrimmedNotice, parseNotified, planDue, planNotices, planWake, resetNotice, sameNotified, SNOOZE_TOLD_KEY, type Notice } from './notify'
import { fitsNote, handTitle, makeNote, NEW_NOTE_KEY, newNoteWaits, NOTE_BYTES, noteBytes, NOTES_KEY, NOTES_SETTING, readNotes, setPinned, textMark, updateNote, type Note } from './notes'
import { CONFIG_FILE, CONFIG_FILES, decideOffers, declaredFolder, DEFAULT_FOLDER_KEY, DISMISSED_KEY, parseConfig, parseDefaultFolder, parseDismissed, type RepoFolder } from './offers'
import { childrenOf as stepsOf, stepAfter } from '../bin/next.mjs'
import { amendPatch, asksBlocker, mergeWait } from './amend'
import { nextId } from './repeat'
import { createRunner, runLimit, RUNS_KEY } from './run'
import { createQueue } from './queue'
import { cleanPrompt, PROMPT_MAX } from './templates'
import { parseFilters, parseViews, renameViewProject, TODAY_VIEW,VIEW_NAME_MAX, VIEW_QUERY_MAX, VIEWS_KEY, VIEWS_MAX, type SavedView } from './views'
import { QUEUE_KEY, QUEUE_RESUME_KEY, QUEUE_RESUME_SETTING } from './queue-state'
import { doneGate, GATE_SETTING } from './done-gate'
import { NOTE_IDEAS_KEY, noteFooter, notePrompt, parseNoteIdea, parseNoteIdeas, pruneNoteIdeas, withNoteIdea, withoutNoteIdea, withoutNoteIdeasFor, type NoteIdea } from './note-agent'
import { parseSuggestion, parseTriage, triageFooter, triagePrompt, TRIAGE_KEY, withoutSuggestion, withSuggestion, type Suggestion } from './triage'
import { AUTO_REVIEW_SETTING, AUTO_REVIEW_WINDOW_MS, finishedByAgent, hasRoom, pickAutoReview } from './auto-review'
import { CHECKS_KEY, cleanCheck, createChecks, overtaken, type Pending } from './check'
import { LIMIT_READ_LINES, parseStopped } from './limit'
import { ACTIVITY_KEY, parseActivity, recordChanges } from './activity'
import { createEvidenceRunner } from './evidence-run'
import type { Evidence } from './evidence'
import { addSpent, addTokens, EFFORT_KEY, effortSummary, finishedRuns, finishedRunSessions, parseEffort, parseEstimate, withEstimate, type EffortState, type FinishedSession, type TokenSample } from './effort'
import { findByRef, parseRefState, REFS_KEY, renamePrefix, retirePrefix, setPrefix, withRefs, type RefState } from './refs'
import {
  checkProjectName,
  cleanFolder,
  cleanProjectName,
  findProject,
  folderOwner,
  isConnected,
  parseProjects,
  projectInfos,
  projectRepos,
  PROJECTS_KEY,
  randomProjectColor,
  removeProject,
  renameTodos,
  repoOwner,
  syncProjects,
  tidyFolder,
  type Project,
  type ProjectInfo
} from './projects'
import { lstat, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { cliDirOf, makeCliDir, removePointer, serveRequests, sweep, waiting, writePointer } from './cli'
import { CLI_SETTING } from './cli-setting'
import type { JsonValue } from 'orca'
import { buildExport, EXPORT_MAX_BYTES, mergeExport, parseExport, type Backup } from './backup'
import { parseTemplates, TEMPLATES_KEY, TEMPLATES_MAX } from './templates'
import { INBOX_READ_MAX, readInbox } from './inbox'
import {
  applyReports,
  reopenOnFindings,
  droppedLog,
  fleshFooter,
  INBOXES,
  inboxOf,
  refusedLog,
  trimmedLog,
  type Handout,
  newInstance,
  parseInstance,
  parseReports,
  STEPS_MAX,
  parseSent,
  reportFooter,
  reviewFooter,
  splitFooter,
  REPORTS_INSTANCE_KEY,
  REPORTS_SENT_KEY,
  REPORTS_SETTING,
  unsavedLog,
  withSent,
  type Report
} from './reports'
import { continuationText, retryBlocked, stoppedSession } from './retry'
import { fitsItem, readChunked, readMap, writeChunked, writeMap } from './store'
import { cleanCodeFolder, resolveCodeFolder, workspaceFor, type CodeFolder } from './codefolder'
import {
  createdWorkspaceOf,
  nextWorktreeName,
  parseWorktreePrefs,
  subfolderLine,
  subfolderOf,
  withoutCreated,
  withWorktreePref,
  WORKTREE_PREFS_KEY,
  worktreeName,
  worktreeTarget,
  type OrcaProject,
  type WorktreeTarget
} from './worktree'
import { ensureFile, fileStamp, inBatches, isMainCheckout, listMarkdown, insideRoot, readLoose, readText, removeFile, saveBeside, scanTree, UNREADABLE, writeAtomic } from './filesync'
import { rankFolders } from './folders'
import { LEGACY_TODO_DIR } from './legacy'
import { isListFile, itemHash, listItemFile, listPath, parseList, patchList, sameLines, splitListPath, unclosed, type ListChange, type ListItem, type ListTodo } from './listfile'
import { briefFiles, convertBrief, setupBrief } from './convert'
import {
  applyMine,
  dayOf,
  CONFLICTS_KEY,
  dropSynced,
  isGone,
  retire,
  followRenames,
  FILES_KEY,
  fileHash,
  fileView,
  FOLDER_STATUS_KEY,
  ignoreList,
  isSkippedFile,
  IGNORE_FILES,
  markList,
  mergeFiles,
  MIGRATED_KEY,
  migrateToFolders,
  parseConflicts,
  parseFolderStatuses,
  parseSynced,
  parseTodoFile,
  pathIndex,
  pathOf,
  isHeld,
  pickList,
  planWrites,
  renameSynced,
  resolveFolders,
  serializeTodo,
  shouldWrite,
  textHash,
  TODO_DIR,
  todoPath,
  unchangedFile,
  viewAt,
  lineWords,
  ownFileWords,
  withoutSetKeys,
  writeRefusal,
  type Checkout,
  type Conflict,
  type FileTodo,
  type FileWrite,
  type FolderStatus,
  type FolderStatuses,
  type Folders,
  type RefreshSummary,
  type Synced,
  type SyncRecord
} from './todofile'
import { kebabName, parseTodoTxt, taskText, type TodoTxtTask } from './todotxt'

export const STATUS_ITEM = 'open-count'
const PASTE_CHUNK = 4000
/** The most Orca takes as a new agent's prompt (`agent.launch`). */
const PROMPT_CHARS = 4096
/** Typed before a note handed to an agent, outside the paste, as SEND_LEAD is for a to-do. */
const NOTE_LEAD = 'Here is a note from Dandori: '
/** Storage key of each imported todo.txt's content hash, by absolute path. */
const IMPORTED_KEY = 'folders.imported'
/** An import's record of a task while its file is being written: this, then the file's name. */
const PENDING_IMPORT = 'pending:'
/** Storage key of a project rename under way (`{ from, project }`, the old name and the new record), else null. */
const RENAME_KEY = 'projects.renaming'

/**
 * IMPORTED_KEY's record of one imported task: the file, the hash of the task's text (its line without a leading `x `, dates and
 * `(A)` priority, so ticking or re-dating a line keeps its key) and which time that text appears in the file (`nth`, from 1),
 * so a changed file or a retried import skips what it already wrote.
 */
export const importTaskKey = (path: string, line: string, nth: number): string => `${path}#${textHash(taskText(line))}#${nth}`

/** The tasks of todo.txt `text` with their record keys, in order: today's, and the one imports before 1.2.0 wrote, with a done line's `pri:A` in the text. */
function keyedTasks(path: string, text: string): { keys: string[]; task: TodoTxtTask }[] {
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

const PRIORITY_FILTERS: readonly string[] = ['any', 'high', 'med', 'low', 'none'] satisfies PriorityFilter[]

const invalid = (message: string): Error => Object.assign(new Error(message), { code: 'invalid_params' })

const fields = (input: unknown): Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {}

function idOf(input: unknown): string {
  const id = fields(input).id
  if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id from todos.list or its address, such as "WEB-12"')
  return id
}

function textOf(input: unknown, name: string, hint: string): string {
  const value = fields(input)[name]
  if (typeof value !== 'string' || !value.trim()) throw invalid(`${name} must be ${hint}`)
  return value.trim()
}

/** Rejects with the host's code and a message that says what failed and why. */
function hostFailed(what: string, error: unknown): Error {
  const code = (error as Partial<HostCallError>)?.code ?? 'action_failed'
  const reason = error instanceof Error ? error.message : String(error)
  const hint =
    code === 'capability_denied' || code === 'consent_required'
      ? ' Allow Dandori its workspace and agent permissions in Orca, then try again.'
      : ''
  return Object.assign(new Error(`Could not ${what}: ${reason}.${hint}`), { code })
}

const host = <T>(what: string, call: Promise<T>): Promise<T> =>
  call.catch((error: unknown) => {
    throw hostFailed(what, error)
  })

/** The focused workspace's row, matched by name and branch when its ids differ. */
const focusedIn = <W extends { id: string; name: string; branch: string | null }>(
  list: readonly W[],
  context: HostResult<'workspace.readContext'>
): W | undefined =>
  list.find((w) => w.id === context?.workspaceId) ?? list.find((w) => w.name === context?.displayName && w.branch === context?.branch)

/** The large view's tab: an empty file the board editor opens by name (the manifest's `filenames`), the same path in every workspace. */
export const BOARD_FILE = '.dandori/To-dos'
/** What Orca's own Source view of the tab shows, in place of a blank page. */
const BOARD_TEXT = 'This file only opens the Dandori board and holds no to-dos.\nTo see the board again, choose "To-dos board" in the view buttons above.\n'
/** Keeps that file, and itself, out of git; written once and never overwritten. */
const BOARD_IGNORE = '.dandori/.gitignore'
const BOARD_IGNORE_TEXT = '# Dandori: the large view opens To-dos as a tab; it only holds a note, and stays out of git.\nTo-dos\n.gitignore\n'

/** The pause before a write pass over the to-do files; tests shorten it. */
export const filesDebounce = { ms: 300 }
/** How often connected folders are looked at (tests hold it off), and how long a changed file must be still before it is read. */
export const folderPoll = { ms: 2000 }
/** How long after a failed file write it is tried again: `ms`, doubled after every further failure up to `maxMs`. Tests shorten both. */
export const writeRetry = { ms: 2000, maxMs: 60_000 }
const STABLE_MS = 500
/** The file fields a Dandori edit can change; status carries its completion date. */
const EDIT_FIELDS = ['title', 'status', 'priority', 'tags', 'links', 'description', 'notes', 'parent', 'wait', 'doneBy', 'due', 'repeat'] as const satisfies readonly (keyof FileTodo)[]
type EditField = (typeof EDIT_FIELDS)[number]
/** A to-do as its file holds it: with the parent's address. */
type FileTodoView = Todo & { parent: string | null }
/** The value of a field edited before this worker knew: it may have been anything. */
const UNKNOWN = Symbol('unknown')
/** Equal as a file would hold them, whatever the order of an object's keys. */
const sameValue = (a: unknown, b: unknown): boolean => {
  const sorted = (v: unknown): string | undefined =>
    JSON.stringify(v, (_, x: unknown) => (typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x))
  return sorted(a) === sorted(b)
}

/** Storage key of the flag set once the panel has asked whether to show the Guide. */
export const GUIDE_SEEN_KEY = 'guide.seen'

const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

let stopFiles: (() => Promise<void>) | undefined
let stopListeners: (() => void) | undefined
let stopWaits: (() => void) | undefined
let stopDue: (() => void) | undefined
let stopTools: (() => void) | undefined
let stopReports: (() => void) | undefined
let stopCli: (() => Promise<void>) | undefined
let stopPoll: (() => void) | undefined
let stopRuns: (() => void) | undefined
let stopQueue: (() => void) | undefined
let stopEvidence: (() => void) | undefined

/** One workspace in Orca's `workspace.list`. */
type WorkspaceRow = HostResult<'workspace.list'>['workspaces'][number]

/** A workspace path in a WSL distribution, as Windows reaches it (`\\wsl$\…`, `\\wsl.localhost\…`). */
const WSL_PATH = /^[\\/]{2}wsl(?:\$|\.localhost)[\\/]/i

/** The images a paste can bring: the file's ending, how its base64 starts, and its name. */
const IMAGE_KINDS: Record<string, { ext: string; magic: string; name: string }> = {
  'image/png': { ext: 'png', magic: 'iVBORw0KGgo', name: 'PNG' },
  'image/jpeg': { ext: 'jpg', magic: '/9j/', name: 'JPEG' },
  'image/gif': { ext: 'gif', magic: 'R0lGOD', name: 'GIF' },
  'image/webp': { ext: 'webp', magic: 'UklGR', name: 'WebP' }
}

/** How long a check command may run. Tests shorten it. */
export const checkTiming = { ms: 10 * 60_000 }
const checkOf = (projects: readonly Project[], todo: Todo): string | undefined => (todo.project ? findProject(projects, todo.project)?.check : undefined)
let stopChecks: (() => void) | undefined

/** The home folder the agent-report inbox is under (`<home>/.dandori/<id>/inbox.md`; null is the user's) and how often it is read. Tests point `home` at a temp folder, never the real one. */
export const reportInbox: { home: string | null; ms: number } = { home: null, ms: 5000 }

/** How often the agent CLI's request folder is read while its setting is on (cli.ts); `fastMs` for `fastForMs` after a served request, as a command often sends more. */
export const cliTiming = { ms: 150, retryMs: 5000, fastMs: 25, fastForMs: 2000 }

/** The wait timer's longest step; tests shorten it to see a capped timer re-arm. */
export const waitTiming = { maxMs: WAIT_TIMER_MAX_MS }

/** The most text one reply to an agent takes. */
const REPLY_MAX = 4000

/** How long the status bar and notification calls may take before they count as failed, so a hung one cannot block the next; tests shorten it. */
export const hostTiming = { ms: 10_000 }

/** The local hour from which a due date is told, and how often the clock is looked at; tests change both. */
export const dueTiming = { hour: 9, ms: 60_000 }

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

/** Stops looking at the folders and its wait timer, and writes pending files before the worker stops. */
export async function deactivate(): Promise<void> {
  stopListeners?.()
  stopRuns?.()
  stopQueue?.()
  stopChecks?.()
  stopEvidence?.()
  stopWaits?.()
  stopDue?.()
  stopTools?.()
  stopReports?.()
  stopPoll?.()
  await stopCli?.()
  await stopFiles?.()
}

export default function activate(orca: OrcaWorkerApi): void {
  let queue: Promise<unknown> = Promise.resolve()
  /** Terminal id to its last agent status that changed nothing on the stored list; emptied by every write of the list. */
  const quiet = new Map<string, string>()
  /** The stored list; a parentId naming no to-do (its parent was removed) reads as top-level. */
  const load = async (): Promise<Todo[]> => parseTodos(await readChunked(orca.storage, STORAGE_KEY))
  const loadProjects = async (): Promise<Project[]> => parseProjects(await orca.storage.get(PROJECTS_KEY))
  const loadRefs = async (): Promise<RefState> => parseRefState(await orca.storage.get(REFS_KEY))

  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn)
    queue = run.catch(() => undefined)
    return run
  }
  // First in the write queue: a rename a killed worker left half done is finished before anything reads the list or the files.
  serial(() => finishRename()).catch((error: unknown) => orca.log(`Could not finish renaming a project: ${message(error)}`))

  let waitTimer: number | undefined
  let stopped = false
  const disposables: Disposable[] = []
  const track = (d: Disposable | void): void => {
    if (d) disposables.push(d)
  }
  stopListeners = () => {
    stopped = true
    for (const d of disposables.splice(0)) {
      try {
        d.dispose()
      } catch {
        // Already disposed.
      }
    }
  }
  stopWaits = () => {
    stopped = true
    clearTimeout(waitTimer)
    waitTimer = undefined
  }
  /** One timer for the earliest `until`; re-armed on every save and release, as a worker gone idle loses it (load and todos.list release too). */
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
  /** The stored list with its passed waits released (and stored when any was). */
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
  /** The list for a read request, released first; when the release cannot be stored, the stored list as it is (logged): a read never fails for it. */
  const readList = (): Promise<Todo[]> =>
    serial(releaseStored).catch((error: unknown) => {
      orca.log(`Could not release the waiting to-dos before a read: ${message(error)}`)
      return load()
    })

  /** Records link-time or high-water `sessionTokens` baselines without incrementing `tokens`, so only post-link deltas count. */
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

  /** Whether this Orca supports `agent.listSessions` and the plugin has `history:read`. */
  const hasSessionHistory = (): boolean =>
    orca.host.has('agent.listSessions') && (orca.grantedCapabilities ?? []).includes('history:read')

  /** Reads a session's current cumulative `totalTokens` at link time, returning 0 on error or timeout so linking is never blocked. */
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

  /** Stores a link-time `sessionTokens` baseline for `id` so pre-existing session history is not attributed to it. */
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

  /** Snapshots cumulative session token counts after runs finish without blocking the save path. */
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
            for (const [path, rec] of Object.entries(await loadSynced())) {
              if (isGone(path) && rec.local) live.add(rec.id)
            }
          } catch {
            // Without sync records, avoid pruning entries that may belong to vanished files.
            return
          }
          const state = parseEffort(await readMap(orca.storage, EFFORT_KEY))
          // Global high-water mark per sessionId across all to-dos prevents double-counting shared sessions even if link-time seeding missed.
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

  /**
   * Adds what changed from `before` to `after` to the Activity log and the agent time; one that cannot be written is logged,
   * never a failed save. `records`: the files' records as a read made them, not stored yet.
   */
  const logActivity = async (before: readonly Todo[] | null, after: readonly Todo[], records?: Synced): Promise<void> => {
    if (!before) return
    const live = new Set(after.map((t) => t.id))
    const runs = finishedRuns(before, after)
    const finished = finishedRunSessions(before, after)
    const spends = runs.size > 0 || before.some((t) => !live.has(t.id))
    try {
      // A to-do whose file vanished may come back with it (another branch): its log, estimate and time wait for it.
      const away = spends ? Object.entries(records ?? (await loadSynced())).flatMap(([path, rec]) => (isGone(path) && rec.local ? [rec.id] : [])) : []
      for (const id of away) live.add(id)
    } catch (error) {
      // Without the records there is no telling which logs may go.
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
      // Time spent: read and written only by a save that finished an agent run or removed a to-do.
      // A removed to-do takes its estimate and time with it.
      if (spends) await writeMap(orca.storage, EFFORT_KEY, addSpent(parseEffort(await readMap(orca.storage, EFFORT_KEY)), runs, live))
    } catch (error) {
      orca.log(`Could not write the agent time: ${message(error)}`)
    }
    if (finished.size > 0) snapshotTokens(finished)
  }

  /** Stores the list with its passed waits released, every to-do's ref and a record for each project it names, then queues its files; `projects` replaces the records. `now` stamps a ticked recurring to-do and its next one; `records`: as in `logActivity`. */
  const save = async (list: Todo[], projects?: Project[], now: number = Date.now(), records?: Synced): Promise<Todo[]> => {
    // Read inside `serial` right before writing so concurrent unserialized reads cannot corrupt Activity/Effort diffs.
    const stored = await load()
    // Every tick goes through here (panel, request, agent report, file), so here a recurring to-do makes its next one.
    const spawned = list.some((t) => t.repeat && t.status === 'done') ? spawnRepeats(stored, list, now) : list
    const released = releaseWaits(spawned, Date.now())
    const todos = released ?? spawned
    const synced = syncProjects(todos, projects ?? (await loadProjects()))
    const refs = withRefs(synced.todos, await loadRefs())
    quiet.clear()
    await writeChunked(orca.storage, STORAGE_KEY, refs.todos)
    if (projects || synced.added) await orca.storage.set(PROJECTS_KEY, synced.projects)
    await logActivity(stored, refs.todos, records)
    // A wait that ran out is not a change of yours: it ends no run.
    if (released) runner.released(spawned, refs.todos)
    if (refs.changed) await orca.storage.set(REFS_KEY, refs.state)
    armWaits(refs.todos)
    scheduleFiles()
    return refs.todos
  }

  /** The value each file field held before Dandori first edited it since the file was last written or read, by id: a conflict's Use mine takes only these. */
  const edited = new Map<string, Map<EditField, unknown>>()
  /** When Dandori last edited each field (the to-do's `updatedAt` then), by id: what a conflict's version does not hold yet. */
  const editedAt = new Map<string, Map<EditField, number>>()
  /** The file fields `after` holds differently from `before`. */
  const changedFields = (before: Todo, after: Todo): EditField[] =>
    EDIT_FIELDS.filter((f) => (f === 'parent' ? before.parentId !== after.parentId : JSON.stringify(before[f]) !== JSON.stringify(after[f])))
  /**
   * Notes the fields a Dandori edit took each to-do from `before` to `after`, and what they held before its first edit.
   * `stored`: the save of `after`; a waiting conflict takes the newer values only once it landed.
   */
  const noteEdits = (before: readonly Todo[], after: readonly Todo[], stored: Promise<unknown> = Promise.resolve()): void => {
    const old = new Map(before.map((t) => [t.id, t]))
    for (const t of after) {
      const prev = old.get(t.id)
      if (!prev || prev === t) continue
      const changed = changedFields(prev, t)
      if (!changed.length) continue
      const values = edited.get(t.id) ?? new Map<EditField, unknown>()
      // The file's value before the edit: for a parent and a blocker, their addresses.
      for (const f of changed) {
        if (!values.has(f)) values.set(f, f === 'parent' ? (parentOf(before, prev)?.ref ?? null) : f === 'wait' ? fileView(before, prev).wait : prev[f])
      }
      edited.set(t.id, values)
      editedAt.set(t.id, new Map([...(editedAt.get(t.id) ?? []), ...changed.map((f): [EditField, number] => [f, t.updatedAt])]))
      void stored.then(() => keepNewest(after, t, changed), () => undefined)
    }
  }

  /**
   * A field edited again while its conflict waits: the conflict's version takes the newer value, so Use mine does not put
   * the older one back after a restart, when `editedAt` is gone. Queued, as every storage write is.
   */
  const keepNewest = (todos: readonly Todo[], todo: Todo, changed: readonly EditField[]): void => {
    serial(async () => {
      const conflicts = await loadConflicts()
      const conflict = Object.hasOwn(conflicts, todo.id) ? conflicts[todo.id] : undefined
      if (!conflict) return
      const now = fileView(todos, todo)
      const stale = changed.filter((f) => (conflict.fields?.includes(f) ?? true) && JSON.stringify(conflict.mine[f]) !== JSON.stringify(now[f]))
      if (!stale.length) return
      const mine = { ...conflict.mine, ...Object.fromEntries(stale.map((f) => [f, now[f]])) }
      await orca.storage.set(CONFLICTS_KEY, { ...conflicts, [todo.id]: { ...conflict, mine } })
    }).catch((error: unknown) => orca.log(`Could not update the conflict of ${todo.ref}: ${message(error)}`))
  }

  /** Runs `fn` on the stored list (caller must hold `serial`), and stores the result; a to-do result comes back with its ref. */
  const changeUnlocked = async <T>(fn: (todos: Todo[]) => { todos: Todo[]; result: T } | Promise<{ todos: Todo[]; result: T }>, now?: number): Promise<T> => {
    const before = await load()
    const { todos, result } = await fn(before)
    const saving = save(todos, undefined, now)
    noteEdits(before, todos, saving)
    const saved = await saving
    const id = typeof result === 'object' && result !== null && 'ref' in result && 'id' in result ? result.id : undefined
    return (saved.find((t) => t.id === id) ?? result) as T
  }
  /** Runs `fn` on the stored list, queued behind other writes, and stores the result; a to-do result comes back with its ref. */
  const change = <T>(fn: (todos: Todo[]) => { todos: Todo[]; result: T } | Promise<{ todos: Todo[]; result: T }>, now?: number): Promise<T> =>
    serial(() => changeUnlocked(fn, now))

  /** `changeUnlocked` of one to-do, whose answer also says the `updatedAt` it was applied to (ui/pending-delete.ts `wrote`). */
  const changeOneUnlocked = async (fn: (todos: Todo[]) => { todos: Todo[]; result: Todo } | Promise<{ todos: Todo[]; result: Todo }>): Promise<Todo & { was?: number }> => {
    let was: number | undefined
    const todo = await changeUnlocked(async (before) => {
      const done = await fn(before)
      was = before.find((t) => t.id === done.result.id)?.updatedAt
      return done
    })
    // Left out for a to-do this change created: Orca refuses an answer holding `undefined`.
    return was === undefined ? todo : { ...todo, was }
  }
  /** `change` of one to-do, whose answer also says the `updatedAt` it was applied to (ui/pending-delete.ts `wrote`). */
  const changeOne = (fn: (todos: Todo[]) => { todos: Todo[]; result: Todo } | Promise<{ todos: Todo[]; result: Todo }>): Promise<Todo & { was?: number }> =>
    serial(() => changeOneUnlocked(fn))

  /** The handlers the agent CLI's file channel calls too (cli.ts lets only these through). */
  const forCli = new Map<string, (input: unknown) => unknown>()
  const shared = (name: string, handler: (input: unknown) => unknown): void => {
    forCli.set(name, handler)
    orca.panels.handle(name, handler as Parameters<typeof orca.panels.handle>[1])
  }

  shared('todos.list', async (input) => {
    const repos = projectRepos(await loadProjects())
    const { filter, priority, query, project, repo } = fields(input)
    const scope: Scope =
      typeof project === 'string' && project ? `project:${project}` : typeof repo === 'string' && repo ? `repo:${repo}` : 'all'
    return visibleTodos(
      (await readList()).filter((t) => matchesScope(t, scope, repos)),
      FILTERS.find((f) => f === filter) ?? 'all',
      typeof query === 'string' ? query : '',
      typeof priority === 'string' && PRIORITY_FILTERS.includes(priority) ? (priority as PriorityFilter) : 'any',
      true
    )
  })

  // Every project, even one without to-dos; a project's linked repo counts among the repos.
  orca.panels.handle('todos.projects', async () => scopesOf(await load(), await loadProjects()))

  /** The project `name` in `input` names, or a refusal. */
  const projectIn = (projects: readonly Project[], input: unknown): Project => {
    const { name } = fields(input)
    if (typeof name !== 'string' || !name.trim()) throw invalid('name must be a project name from projects.list')
    const project = findProject(projects, name)
    if (!project) throw invalid(`no project named ${name.trim()}; see projects.list`)
    return project
  }
  const colorIn = (input: unknown): TagColor | undefined => {
    const { color } = fields(input)
    if (color === undefined) return undefined
    if (!isTagColor(color)) throw invalid(`color must be one of ${TAG_COLORS.join(', ')}`)
    return color
  }
  /** Undefined when absent; null unlinks. */
  const repoIn = (input: unknown, projects: readonly Project[], project?: Project): string | null | undefined => {
    const { repo } = fields(input)
    if (repo === undefined || repo === null) return repo
    if (typeof repo !== 'string' || !repo.trim()) throw invalid('repo must be a repository (`project`) from workspaces.list, or null')
    const owner = repoOwner(projects, repo.trim(), project)
    if (owner) throw invalid(`${repo.trim()} is already linked to ${owner.name}`)
    return repo.trim()
  }

  /** Whether `path` is a folder this computer has, null when it does not answer in time; a warning only, nothing is refused on it. */
  const folderFound = (path: string): Promise<boolean | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), folderCheck.timeoutMs)))
    const checked = folderCheck.stat(path).then((s) => s.isDirectory(), () => false)
    return Promise.race([checked, late]).finally(() => clearTimeout(timer))
  }

  /** Each project with its open and total to-dos and, when connected, its folder's last status. */
  const infos = async (projects: readonly Project[], todos: readonly Todo[]): Promise<ProjectInfo[]> => {
    const status = await loadStatus()
    return projectInfos(projects, todos).map((p) => ({ ...p, sync: isConnected(p) ? (Object.hasOwn(status, p.name.toLowerCase()) ? status[p.name.toLowerCase()] : null) : null }))
  }

  /** `p` with whether its code folder is found; left out when unknown. Called after serial() returns, so a slow folder holds up no save. */
  const withFound = async (p: ProjectInfo): Promise<ProjectInfo> => {
    const found = p.codeFolder ? await folderFound(p.codeFolder) : null
    return found === null ? p : { ...p, codeFolderFound: found }
  }
  const projectFound = async <T extends { project: ProjectInfo }>(r: T): Promise<T> => ({ ...r, project: await withFound(r.project) })

  /** `codeFolder` in `input`: undefined when absent, null to clear, else a full path; a part path is refused. */
  const codeFolderIn = (input: unknown): string | null | undefined => {
    const f = fields(input)
    if (!('codeFolder' in f)) return undefined
    const cleaned = cleanCodeFolder(f.codeFolder)
    if (cleaned !== null && typeof cleaned === 'object') throw invalid(cleaned.error)
    return cleaned
  }

  /** A project's check command in `input`: undefined when not sent, null to clear it. Panel requests only. */
  const checkIn = (input: unknown): string | null | undefined => {
    const f = fields(input)
    if (!('check' in f)) return undefined
    const cleaned = cleanCheck(f.check)
    if (cleaned !== null && typeof cleaned === 'object') throw invalid(cleaned.error)
    return cleaned
  }

  // By name, with open and total to-dos, folder and sync status.
  orca.panels.handle('projects.list', async () => Promise.all((await serial(async () => infos(await loadProjects(), await load()))).map(withFound)))

  orca.panels.handle('projects.add', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const checked = checkProjectName(projects, fields(input).name)
      if (typeof checked === 'string') throw invalid(checked)
      const project: Project = {
        name: checked.name,
        color: colorIn(input) ?? randomProjectColor(),
        repo: repoIn(input, projects) ?? null,
        folder: null,
        createdAt: Date.now()
      }
      await orca.storage.set(PROJECTS_KEY, [...projects, project])
      return { ...project, open: 0, total: 0, sync: null }
    })
  )

  /** The repo named like `name`, when one is open in Orca: a renamed project keeps the folder it was guessed. */
  const repoNamed = async (name: string): Promise<string | null> => {
    const list = await orca.host.call('workspace.list').catch(() => null)
    return list?.workspaces.find((w) => w.project?.toLowerCase() === name.toLowerCase())?.project ?? null
  }

  /** The repo a folder request means: `repo` in `input`, else the project's linked repo, else the repo named like it. */
  const repoFor = async (input: unknown, project: Project): Promise<string> => {
    const { repo } = fields(input)
    if (repo !== undefined && repo !== null && (typeof repo !== 'string' || !repo.trim())) {
      throw invalid('repo must be a repository (`project`) from workspaces.list')
    }
    const name = (typeof repo === 'string' ? repo.trim() : null) ?? project.repo ?? (await repoNamed(project.name))
    if (!name) throw invalid(`Link ${project.name} to a repository first`)
    return name
  }

  /** Where `project` lands as `folder` in `repo`: that repo's local checkout and the absolute folder, or a refusal. */
  const placeIn = (project: Project, repo: string, folder: string, list: readonly Checkout[]): { root: string; dir: string } => {
    const place = resolveFolders([{ ...project, repo, folder }], list).get(project.name.toLowerCase())
    if (!place) throw invalid(`${repo} is not open on this computer in Orca`)
    return place
  }

  const OUTSIDE = 'links outside the repository, so it is not read or written'

  /** Whether `folder`, following links, leaves its checkout: nothing in it is then read, written or deleted. */
  const outsideRepo = async (folder: { root: string; dir: string }): Promise<boolean> => !(await insideRoot(folder.root.replace(/[\\/]+$/, ''), folder.dir))

  /** The `.md` names in the folder `project` would connect, null when it does not exist yet; refuses a taken repo or folder, and one that links outside. */
  const checkTarget = async (projects: readonly Project[], project: Project, repo: string, folder: string, list: readonly Checkout[]): Promise<string[] | null> => {
    const owner = repoOwner(projects, repo, project)
    if (owner) throw invalid(`${repo} is already linked to ${owner.name}`)
    const other = folderOwner(projects, repo, folder, project)
    if (other) throw invalid(`${repo}/${folder} is already connected to ${other.name}`)
    const place = placeIn(project, repo, folder, list)
    const { dir } = place
    if (await outsideRepo(place)) throw invalid(`${folder} ${OUTSIDE}`)
    return listFolder(dir).catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code === 'ENOTDIR') throw invalid(`${folder} is a file, not a folder`)
      throw error
    })
  }

  /** The `folder` in `input`, tidied; null when none is given. */
  const folderIn = (input: unknown): string | null => {
    const { folder } = fields(input)
    if (folder === undefined) return null
    // Tidy only: the Connect page sends the project's own folder or a scanned one as it is, and a typed one already made Windows-safe.
    const cleaned = tidyFolder(folder)
    if (typeof cleaned !== 'string') throw invalid(cleaned.error)
    return cleaned
  }

  /** The folder a connect without one means: the project's own folder in that repo, else the one the repo's config declares, else the old default folder when only it exists there, else .dandori/todos. */
  const defaultFolder = async (project: Project, repo: string, list: readonly Checkout[]): Promise<string> => {
    if (project.folder && project.repo?.toLowerCase() === repo.toLowerCase()) return project.folder
    const root = placeIn(project, repo, TODO_DIR, list).root.replace(/[\\/]+$/, '')
    // An unreadable config refuses the connect (it may name another folder); one that does not parse is read as none, and shown by the read.
    const config = await readConfig(root)
    const declared = config && parseConfig(config.text, config.file)
    if (declared && !('error' in declared) && declared.todos) return declared.todos
    const exists = (folder: string): Promise<boolean> =>
      listMarkdown(`${root}/${folder}`).then(
        (names) => names !== null,
        // A folder that cannot be read is still there: never pass it over for the old one.
        () => true
      )
    return !(await exists(TODO_DIR)) && (await exists(LEGACY_TODO_DIR)) ? LEGACY_TODO_DIR : TODO_DIR
  }

  /** The repo's config: the first of its names that exists, with its text; null when there is none. Only a missing file counts as none: an unreadable one throws. */
  const readConfig = async (root: string): Promise<{ file: string; text: string } | null> => {
    for (const file of CONFIG_FILES) {
      const text = await readText(`${root.replace(/[\\/]+$/, '')}/${file}`, root).catch(() => {
        throw Object.assign(invalid(`${file} cannot be read`), { file })
      })
      // Without a byte order mark, which Windows PowerShell writes and `JSON.parse` refuses.
      if (text !== null) return { file, text: text.replace(/^\uFEFF/, '') }
    }
    return null
  }

  /** Writes `prefix` into the repo's `.dandori/config.json` (or its old name, when only that exists), keeping other keys and their order; creates the file. */
  const writeConfigPrefix = async (root: string, prefix: string): Promise<void> => {
    const found = await readConfig(root)
    const file = found?.file ?? CONFIG_FILE
    const path = `${root.replace(/[\\/]+$/, '')}/${file}`
    const text = found?.text ?? null
    let value: unknown = {}
    if (text !== null) {
      try {
        value = JSON.parse(text)
      } catch {
        throw invalid(`${file} is not valid JSON`)
      }
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw invalid(`${file} must be an object, such as { "prefix": "TASK" }`)
    }
    const cleanRoot = root.replace(/[\\/]+$/, '')
    if (!(await insideRoot(cleanRoot, path))) throw invalid(`${file} ${OUTSIDE}`)
    await writeAtomic(path, `${JSON.stringify({ ...(value as Record<string, unknown>), prefix }, null, 2)}\n`, { root: cleanRoot })
  }

  // Sets the prefix new to-dos get; the old one stays the project's, so its to-dos keep their addresses. A connected
  // project writes the prefix into its repo's config.
  orca.panels.handle('projects.setPrefix', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      const { prefix } = fields(input)
      if (typeof prefix !== 'string') throw invalid('prefix must be 2 to 6 uppercase letters or digits, starting with a letter')
      const state = setPrefix(await loadRefs(), project.name, prefix, projects.map((p) => p.name), await load())
      if ('error' in state) throw invalid(state.error)
      const value = state.prefixes[project.name.toLowerCase()]
      if (isConnected(project)) {
        const { root } = placeIn(project, project.repo, project.folder, await checkouts())
        await writeConfigPrefix(root, value)
      }
      await orca.storage.set(REFS_KEY, state)
      return { name: project.name, prefix: value, next: state.next[value] ?? 1 }
    })
  )

  // A rename moves its to-dos and keeps their refs and the prefix; `repo: null` unlinks (and disconnects); a new repo reconnects the same folder there.
  // `codeFolder`: where its code is on this computer, a full path; empty or null clears it; one not found is kept and `codeFolderFound` says so.
  orca.panels.handle('projects.update', (input) => {
    const { rename } = fields(input)
    if (rename !== undefined && typeof rename !== 'string') throw invalid('rename must be the new name')
    if ('folder' in fields(input)) throw invalid('use projects.connect to change the folder')
    const codeFolder = codeFolderIn(input)
    const check = checkIn(input)
    return serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      const color = colorIn(input)
      const repo = repoIn(input, projects, project)
      const checked = rename === undefined ? { name: project.name } : checkProjectName(projects, rename, project)
      if (typeof checked === 'string') throw invalid(checked.replace(/^name/, 'rename'))
      const renamed = checked.name !== project.name
      const moved = checked.name.toLowerCase() !== project.name.toLowerCase()
      const relink = isConnected(project) && repo !== undefined && repo?.toLowerCase() !== project.repo.toLowerCase()
      const list = relink && repo ? await checkouts() : []
      if (relink && repo && project.folder) await checkTarget(projects, project, repo, project.folder, list)
      const guessed = moved && repo === undefined && !project.repo && !repoOwner(projects, project.name, project) ? await repoNamed(project.name) : null
      const updated: Project = {
        ...project,
        name: checked.name,
        color: color ?? project.color,
        repo: repo === undefined ? (project.repo ?? guessed) : repo,
        folder: repo === null ? null : project.folder
      }
      if (codeFolder) updated.codeFolder = codeFolder
      else if (codeFolder === null) delete updated.codeFolder
      if (check) updated.check = check
      else if (check === null) delete updated.check
      const next = projects.map((p) => (p === project ? updated : p))
      if (relink) {
        await flush()
        await forget(project.name.toLowerCase())
      }
      if (!renamed) await orca.storage.set(PROJECTS_KEY, next)
      else {
        // Read before the note below, so a read that fails leaves none.
        const refs = await loadRefs()
        // Before the first write of it: a worker killed part way leaves this for the next one to finish (`finishRename`).
        await orca.storage.set(RENAME_KEY, { from: project.name, project: updated })
        try {
          await renameTo(project.name, updated, next)
        } catch (error) {
          await undoRename(project.name, updated.name, refs).catch((failed: unknown) => orca.log(`Could not take back a failed rename: ${message(failed)}`))
          throw error
        }
      }
      if (relink && repo) await readFolders(resolveFolders(next, list), checked.name.toLowerCase())
      return (await infos([updated], await load()))[0]
    }).then(withFound)
  })

  /** Everything that follows a project from the name `from` to its new record `updated`; `next` is the projects with it. Safe to run again. */
  const renameTo = async (from: string, updated: Project, next: Project[]): Promise<void> => {
    const moved = updated.name.toLowerCase() !== from.toLowerCase()
    if (moved) {
      await renameRecords(from.toLowerCase(), updated.name.toLowerCase())
      await orca.storage.set(REFS_KEY, renamePrefix(await loadRefs(), from, updated.name))
    }
    await save(renameTodos(await load(), from, updated.name), next)
    // Saved views focused on it follow; already inside `serial`, so not through `changeViews`.
    const views = renameViewProject(parseViews(await orca.storage.get(VIEWS_KEY)), from, updated.name)
    if (views) await orca.storage.set(VIEWS_KEY, views)
    await orca.storage.set(RENAME_KEY, null)
  }
  /**
   * A rename that failed before the project took its new name is taken back, so no later start replays it over what was
   * changed since. One whose new name is stored stays noted, and the next start finishes it.
   */
  const undoRename = async (from: string, to: string, refs: Awaited<ReturnType<typeof loadRefs>>): Promise<void> => {
    if (!(await loadProjects()).some((p) => p.name === from)) return
    const moved = to.toLowerCase() !== from.toLowerCase()
    const current = await load()
    if (current.some((t) => (moved ? t.project?.toLowerCase() === to.toLowerCase() : t.project === to))) {
      await writeChunked(orca.storage, STORAGE_KEY, renameTodos(current, to, from))
    }
    if (moved) {
      await renameRecords(to.toLowerCase(), from.toLowerCase())
      await orca.storage.set(REFS_KEY, refs)
    }
    await orca.storage.set(RENAME_KEY, null)
  }
  const finishRename = async (): Promise<void> => {
    const pending = (await orca.storage.get(RENAME_KEY)) as { from?: unknown; project?: unknown } | null | undefined
    const [updated] = pending?.project ? parseProjects([pending.project]) : []
    if (!updated || typeof pending?.from !== 'string') return
    const projects = await loadProjects()
    const old = projects.find((p) => p.name === pending.from)
    // Already stored under its new name: its record stays as it is now.
    if (!old && !findProject(projects, updated.name)) return
    const next = old
      ? projects.filter((p) => p === old || p.name.toLowerCase() !== updated.name.toLowerCase()).map((p) => (p === old ? updated : p))
      : projects
    await renameTo(pending.from, updated, next)
  }

  // Its to-dos move to No project, connected or not, and no file is deleted. Its prefix is not given again.
  orca.panels.handle('projects.remove', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      await flush()
      await forget(project.name.toLowerCase())
      const removed = removeProject(await load(), projects, project)
      await orca.storage.set(REFS_KEY, retirePrefix(await loadRefs(), project.name))
      await save(removed.todos, removed.projects)
      return { removed: 1, moved: removed.moved }
    })
  )

  // The repo's folders that look like to-dos, best first; `repo` alone is enough, `name` adds that project's folder as current.
  orca.panels.handle('projects.folders', async (input) => {
    const { name, repo: given } = fields(input)
    if (name === undefined && (typeof given !== 'string' || !given.trim())) {
      throw invalid('repo must be a repository (`project`) from workspaces.list, or name a project from projects.list')
    }
    const project = name === undefined ? null : projectIn(await loadProjects(), input)
    // With no project named, a stand-in: only the repo matters for the scan.
    const place: Project = project ?? { name: '', color: 'gray', repo: null, folder: null, createdAt: 0 }
    const repo = project ? await repoFor(input, project) : (given as string).trim()
    const { root } = placeIn(place, repo, place.folder ?? TODO_DIR, await checkouts())
    const { dirs, truncated } = await scanTree(root)
    const current = project?.repo?.toLowerCase() === repo.toLowerCase() ? project.folder : null
    // Counted as Connect reads them: it takes every file that parses as a to-do.
    return { repo, root, suggestions: rankFolders(dirs, current, true), truncated }
  })

  // Syncs the project with `folder` (default: its own folder, else .dandori/todos, or the old one when only it exists) in its repo: reads it, then writes its to-dos there; the same folder again reads it.
  const connectInSerial = async (input: unknown, create?: { name: string; repo: string }) => {
    await finishRename()
    await migrate()
    const beforeProjects = await loadProjects()
    let projects = beforeProjects
    const created = Boolean(create && !findProject(projects, create.name))
    let project: Project
    if (created) {
      const taken = repoOwner(projects, create!.repo)
      if (taken) throw invalid(`${create!.repo} is already linked to ${taken.name}`)
      project = { name: create!.name, color: randomProjectColor(), repo: create!.repo, folder: null, createdAt: Date.now() }
      projects = [...projects, project]
    } else {
      project = projectIn(projects, input)
    }
    const given = folderIn(input)
    const repo = await repoFor(input, project)
    const list = await checkouts()
    const folder = given ?? (await defaultFolder(project, repo, list))
    const names = await checkTarget(projects, project, repo, folder, list)
    await flush()
    const key = project.name.toLowerCase()
    const sameRepo = project.repo?.toLowerCase() === repo.toLowerCase()
    // A new folder starts without records; so does a folder that is gone, which connecting creates again.
    if (!sameRepo || project.folder !== folder || names === null) await forget(key)
    const updated: Project = { ...project, repo: sameRepo ? project.repo : repo, folder }
    const next = projects.map((p) => (p === project ? updated : p))
    await orca.storage.set(PROJECTS_KEY, next)
    try {
      const { summary, written } = await readFolders(resolveFolders(next, list), key)
      startPoll()
      return { project: (await infos([updated], await load()))[0], read: summary, written }
    } catch (error) {
      if (created) await orca.storage.set(PROJECTS_KEY, beforeProjects).catch(() => undefined)
      throw error
    }
  }
  const connect = (input: unknown, create?: { name: string; repo: string }) =>
    serial(() => connectInSerial(input, create)).then(projectFound)
  orca.panels.handle('projects.connect', (input) => connect(input))

  // Stops syncing: the project, its to-dos and the folder's files all stay.
  orca.panels.handle('projects.disconnect', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
      await flush()
      await forget(project.name.toLowerCase())
      const updated: Project = { ...project, folder: null }
      await orca.storage.set(PROJECTS_KEY, projects.map((p) => (p === project ? updated : p)))
      return (await infos([updated], await load()))[0]
    }).then(withFound)
  )

  // Repo-declared folders: open repos whose `.dandori/config.json`, or the default folder, names a folder that exists are offered for connecting.
  const loadDefaultFolder = async (): Promise<string | null> => parseDefaultFolder(await orca.storage.get(DEFAULT_FOLDER_KEY))
  const loadDismissed = async (): Promise<string[]> => parseDismissed(await orca.storage.get(DISMISSED_KEY))

  /** Each open local repo's declared or default folder, once per repo, read from the checkout its folder would sync with. */
  const repoFolders = async (): Promise<RepoFolder[]> => {
    const list = await checkouts()
    const fallback = await loadDefaultFolder()
    const found: RepoFolder[] = []
    for (const repo of new Map(list.map((c) => [c.project.toLowerCase(), c.project])).values()) {
      const place = resolveFolders([{ name: repo, color: 'gray', repo, folder: TODO_DIR, createdAt: 0 }], list).get(repo.toLowerCase())
      if (!place) continue
      const root = place.root.replace(/[\\/]+$/, '')
      // An unreadable config (locked, say) skips the repo this time rather than offering it without its config.
      const config = await readConfig(root).catch(() => undefined)
      if (config === undefined) continue
      const declared = config === null ? { todos: null } : parseConfig(config.text, config.file)
      if ('error' in declared) continue
      const folder = declared.todos ?? fallback
      if (!folder) continue
      // One that links outside the repo is not offered: connecting it is refused.
      const exists = await insideRoot(root, `${root}/${folder}`)
        .then(async (inside) => inside && (await listMarkdown(`${root}/${folder}`)) !== null)
        .catch(() => false)
      found.push({ repo, folder, source: declared.todos ? 'config' : 'default', exists, ...('project' in declared && declared.project ? { project: declared.project } : {}) })
    }
    return found
  }
  const offers = async () => {
    const busy = new Set((await load()).flatMap((t) => (t.project ? [t.project.toLowerCase()] : [])))
    return decideOffers(await repoFolders(), await loadProjects(), await loadDismissed(), busy)
  }

  orca.panels.handle('folders.offers', async () => ({ offers: await offers() }))

  // Connects every offer, or those of `repos`, as projects.connect does: the folder is read, its files are not rewritten; a missing project is created.
  orca.panels.handle('folders.connectOffers', async (input) => {
    const { repos } = fields(input)
    if (repos !== undefined && (!Array.isArray(repos) || repos.some((r) => typeof r !== 'string' || !r.trim()))) {
      throw invalid('repos must be repo names from folders.offers')
    }
    const all = await offers()
    const names = repos === undefined ? null : new Set((repos as string[]).map((r) => r.trim().toLowerCase()))
    for (const sent of (repos ?? []) as string[]) {
      if (!all.some((o) => o.repo.toLowerCase() === sent.trim().toLowerCase())) throw invalid(`${sent.trim()} has no to-do folder to connect any more. It may have been moved or removed.`)
    }
    const connected: ProjectInfo[] = []
    for (const offer of all.filter((o) => !names || names.has(o.repo.toLowerCase()))) {
      connected.push((await connect({ name: offer.project, repo: offer.repo, folder: offer.folder }, { name: offer.project, repo: offer.repo })).project)
    }
    return { connected }
  })

  orca.panels.handle('folders.dismissOffer', (input) => {
    const repo = textOf(input, 'repo', 'a repo name from folders.offers')
    return serial(async () => {
      const dismissed = await loadDismissed()
      if (dismissed.some((r) => r.toLowerCase() === repo.toLowerCase())) return { dismissed }
      const next = [...dismissed, repo]
      await orca.storage.set(DISMISSED_KEY, next)
      return { dismissed: next }
    })
  })

  // An empty folder clears it.
  orca.panels.handle('folders.setDefault', (input) => {
    const { folder } = fields(input)
    if (folder !== null && typeof folder !== 'string') throw invalid('folder must be a folder inside the repo, such as agent/todos, or null')
    const cleaned = typeof folder === 'string' && folder.trim() ? cleanFolder(folder) : null
    if (cleaned !== null && typeof cleaned !== 'string') throw invalid(cleaned.error)
    return serial(async () => {
      await orca.storage.set(DEFAULT_FOLDER_KEY, cleaned)
      return { folder: cleaned }
    })
  })

  orca.panels.handle('folders.default', async () => ({ folder: await loadDefaultFolder() }))

  /** The to-do an id or address (any case) names; an id wins over another to-do's address. With `moved` (RefState's), an address the to-do gave up finds it too. */
  const byIdOrRef = (todos: readonly Todo[], key: string, moved?: RefState['moved']): Todo | undefined =>
    todos.find((t) => t.id === key) ?? findByRef(todos, key, { moved })

  /** `byIdOrRef` (without moved addresses) for many keys, reading the list once. */
  const namedIn = (todos: readonly Todo[], keys: readonly string[]): { key: string; todo: Todo | undefined }[] => {
    const ids = new Map<string, Todo>()
    const refs = new Map<string, Todo>()
    for (const t of todos) {
      if (!ids.has(t.id)) ids.set(t.id, t)
      if (t.ref && !refs.has(t.ref)) refs.set(t.ref, t)
    }
    return keys.map((key) => ({ key, todo: ids.get(key) ?? refs.get(key.trim().toUpperCase()) }))
  }

  /** The id of the to-do `key` (an id or address) names, or invalid_params naming `key`. */
  const idIn = (todos: readonly Todo[], key: string): string => {
    const todo = byIdOrRef(todos, key)
    if (!todo) throw invalid(`no to-do with id ${key}`)
    return todo.id
  }

  /** The parent `key` names for `childId`, or invalid_params saying why it cannot be; `moved`: old addresses still name their to-do. */
  const parentFor = (todos: readonly Todo[], childId: string, key: string, moved?: RefState['moved']): Todo => {
    const parent = byIdOrRef(todos, key, moved)
    if (!parent) throw invalid(`parent: no to-do with id or address ${key}`)
    const problem = parentProblem(todos, childId, parent.id)
    if (problem) throw invalid(`parent: ${problem}`)
    return parent
  }

  shared('todos.add', (input) => {
    const { text, project, status, parent, due, repeat, literal, by } = fields(input)
    const dated = parsePatch({ ...(due === undefined ? {} : { due }), ...(repeat === undefined ? {} : { repeat }) })
    if (typeof dated === 'string') throw invalid(dated)
    if (typeof text !== 'string') throw invalid('text must be a string, such as "Fix login #auth !high +nova"')
    if (by !== undefined && by !== null && typeof by !== 'string') throw invalid('by must be a name (string): who added it')
    if (project !== undefined && project !== null && typeof project !== 'string') throw invalid('project must be a name or null')
    if (status !== undefined && !isStatus(status)) throw invalid(`status must be one of ${STATUSES.join(', ')}`)
    if (parent !== undefined && parent !== null && (typeof parent !== 'string' || !parent.trim())) {
      throw invalid('parent must be a to-do id or address, such as "WEB-12"')
    }
    const creator = cleanBy(by)
    return change(async (todos) => {
      const id = newId()
      const key = (typeof parent === 'string' ? parent.trim() : null) ?? (literal === true ? null : parseQuickAdd(text).parent)
      const parentTodo = key ? parentFor(todos, id, key, (await loadRefs()).moved) : null
      const todo = addTodo(todos, text, Date.now(), id, typeof project === 'string' ? cutText(cleanProjectName(project), PROJECT_MAX).trim() || null : null, status, parentTodo, literal === true)
      if (!todo) throw invalid('text needs a title besides #tags, !priority, +project, ^parent, due: and links')
      if (dated.due) todo.due = dated.due
      if (dated.repeat) todo.repeat = dated.repeat
      if (creator) todo.createdBy = creator
      return { todos: [...todos, todo], result: todo }
    })
  })

  // Duplicate, from a to-do's details or a row's menu: the copy lands right after the original (model.ts withDuplicate).
  shared('todos.duplicate', (input) => {
    const key = idOf(input)
    return change((todos) => {
      const copied = withDuplicate(todos, idIn(todos, key), newId(), Date.now())
      if (!copied) throw invalid(`no to-do with id ${key}`)
      return { todos: copied.todos, result: copied.todo }
    })
  })

  /**
   * The save of a held tick (`ticked` on it) ends the hold, saved or failed: not before, or the queue could start an agent
   * on a to-do still stored as not done.
   */
  const overTick = <T>(input: unknown, saved: Promise<T>): Promise<T> => {
    const { id, ticked } = fields(input)
    return ticked === true && typeof id === 'string' ? saved.finally(() => runner.release([id], true)) : saved
  }

  /** `patch.wait.by` as the blocker's id, or invalid_params saying why `id` cannot wait on it. */
  const resolveBlocker = (todos: readonly Todo[], id: string, patch: TodoPatch): void => {
    if (!patch.wait?.by) return
    const blocker = byIdOrRef(todos, patch.wait.by)
    if (!blocker) throw invalid(`wait.by: no to-do with id or address ${patch.wait.by}`)
    const problem = waitProblem(todos, id, blocker.id)
    if (problem) throw invalid(`wait.by: ${problem}`)
    patch.wait = { ...patch.wait, by: blocker.id }
  }

  // The CLI's `note`, `needs`, `wait` and `block`: applied to the to-do as it is now, so an edit since the CLI read it stays.
  shared('todos.amend', async (input) => {
    const key = idOf(input)
    // Only the CLI sends `check`, for an agent: the switches over agents' ticks hold here too.
    if (fields(input).check !== undefined) {
      if (!(await reportsOn())) throw invalid('Agents check off items needs Agent reports: turn it on in Settings')
      if (!(await ticksOn())) throw invalid('Agents check off items is off in Settings')
    }
    const saved = changeOne((todos) => {
      const id = idIn(todos, key)
      const current = todos.find((t) => t.id === id)!
      const asked = amendPatch(current, input)
      if (typeof asked === 'string') throw invalid(asked)
      const patch = parsePatch(asked)
      if (typeof patch === 'string') throw invalid(patch)
      if (asksBlocker(input)) resolveBlocker(todos, id, patch)
      const updated = updateTodo(todos, id, patch, Date.now(), { answer: true })
      if (!updated) throw invalid(`no to-do with id ${key}`)
      return { todos: updated.todos, result: updated.todo }
    })
    const { status, wait } = fields(input)
    const needs = status === 'review'
    if (!needs && !Object.values(wait ?? {}).some((v) => v !== null)) return saved
    // What the agent now needs or waits on takes back a `done` still held for the check, as its `stuck` line does.
    // Queued right behind the change, so no passing check can tick the to-do between the two.
    const dropped = serial(() => saved.then((todo) => checks.drop(todo.id), () => undefined))
    return saved.then(async (todo) => {
      await dropped
      // Its agent has it: the queue is not to start a second one on it.
      if (needs) await agentQueue.forget(new Set([todo.id]))
      return todo
    })
  })

  /** `seen` is given the list as it was before the change. */
  const updateOneWith = (runChange: typeof changeOne, input: unknown, seen?: (before: readonly Todo[]) => void) => {
    const key = idOf(input)
    const patch = parsePatch(input)
    if (typeof patch === 'string') throw invalid(patch)
    const fieldsIn = fields(input)
    const parent = fieldsIn.parent
    if ('parent' in fieldsIn && parent !== null && (typeof parent !== 'string' || !parent.trim())) {
      throw invalid('parent must be a to-do id or address, such as "WEB-12", or null')
    }
    return runChange(async (todos) => {
      seen?.(todos)
      const id = idIn(todos, key)
      const now = Date.now()
      const current = todos.find((t) => t.id === id)
      // The panel's "Waiting on" says what it was typed over (`waitBase`): only the parts it changed apply.
      const over = fieldsIn.waitBase
      const merged = current && 'wait' in patch && typeof over === 'object' && over !== null
      if (merged) patch.wait = mergeWait(patch.wait ?? null, over, current.wait)
      // A blocker the typing left as it is was checked when it was set.
      if (!merged || patch.wait?.by !== current.wait?.by) resolveBlocker(todos, id, patch)
      // The panel's editor says what its text was typed over (`descriptionBase`, `notesBase`): lines added since stay.
      for (const field of TEXT_FIELDS) {
        const base = fieldsIn[`${field}Base`]
        const typed = patch[field]
        if (current && typed !== undefined && typeof base === 'string') {
          patch[field] = mergeEdit(typed, base, current[field], (line) => orca.log(`No room in the ${field} of ${current.ref} for an added line: ${line}`))
        }
      }
      const updated = updateTodo(todos, id, patch, now, { answer: true })
      if (!updated) throw invalid(`no to-do with id ${key}`)
      if (!('parent' in fieldsIn)) return { todos: updated.todos, result: updated.todo }
      const parentId = typeof parent === 'string' ? parentFor(todos, id, parent.trim(), (await loadRefs()).moved).id : null
      if (parentId === updated.todo.parentId) return { todos: updated.todos, result: updated.todo }
      const todo: Todo = { ...updated.todo, parentId, updatedAt: now }
      return { todos: updated.todos.map((t) => (t.id === id ? todo : t)), result: todo }
    })
  }
  const updateOne = (input: unknown, seen?: (before: readonly Todo[]) => void) => updateOneWith(changeOne, input, seen)
  const updateOneUnlocked = (input: unknown, seen?: (before: readonly Todo[]) => void) => updateOneWith(changeOneUnlocked, input, seen)
  /** A change ticked to-dos done: what you set to start after one is queued, when `start`. */
  let unblocked: (before: readonly Todo[], next: readonly Todo[], start: boolean) => void = () => undefined
  /** `before` with the one changed to-do in place. */
  const withOne = (before: readonly Todo[], one: Todo): Todo[] => before.map((t) => (t.id === one.id ? one : t))
  forCli.set('todos.update', async (input) => {
    let before: readonly Todo[] = []
    const done = await updateOne(input, (todos) => (before = todos))
    unblocked(before, withOne(before, done), false)
    // A claim from a terminal Orca does not know links no session, but an agent has it: the queue is not to start a second one.
    if (fields(input).status === 'doing') await agentQueue.forget(new Set([done.id]))
    return done
  })
  // A tick in the panel is yours.
  orca.panels.handle('todos.update', async (input, context) => {
    // A development load: the agent CLI's `orca plugin dev request` lands here, not in the request folder.
    if (context?.panel.id === 'orca-cli' || context?.panel.contributionId === 'orca-cli') return forCli.get('todos.update')!(input)
    let before: readonly Todo[] = []
    const done = await overTick(input, updateOne(input, (todos) => (before = todos)))
    unblocked(before, withOne(before, done), true)
    return done
  })

  orca.panels.handle('todos.move', (input) => {
    const key = idOf(input)
    const { status, beforeId } = fields(input)
    if (status !== undefined && !isStatus(status)) throw invalid(`status must be one of ${STATUSES.join(', ')}`)
    if (beforeId !== undefined && beforeId !== null && typeof beforeId !== 'string') {
      throw invalid('beforeId must be a to-do id, or null for the end')
    }
    let before: readonly Todo[] = []
    const saved = changeOne((todos) => {
      before = todos
      const id = idIn(todos, key)
      const current = todos.find((t) => t.id === id)
      if (!current) throw invalid(`no to-do with id ${key}`)
      const moved = moveTodo(todos, id, status ?? current.status, beforeId ?? null, Date.now(), { answer: true })
      if (!moved) throw invalid(`no to-do with id ${key}`)
      return { todos: moved.todos, result: moved.todo }
    })
    return overTick(input, saved).then((done) => {
      unblocked(before, withOne(before, done), true)
      return done
    })
  })

  orca.panels.handle('todos.remove', (input) => {
    const key = idOf(input)
    return change((todos) => {
      const id = idIn(todos, key)
      const kept = todos.filter((t) => t.id !== id).map((t) => (t.parentId === id ? { ...t, parentId: null } : t))
      return { todos: kept, result: { removed: 1 } }
    })
  })

  // One change to many to-dos, saved once: all the ids found change, and `missing` names the ones that were not.
  // `seen` maps an id to the `updatedAt` values its sender knows: a to-do stored with any other was changed since, so it is
  // left as it is and named in `skipped`. `at` is the time to stamp the changed ones with, so the sender knows it too.
  orca.panels.handle('todos.bulk', (input) => {
    const { ids, delete: remove, seen, at, ticked, ...set } = fields(input)
    if (!Array.isArray(ids) || !ids.length || !ids.every((id): id is string => typeof id === 'string' && !!id)) {
      throw invalid('ids must be a list of to-do ids or addresses')
    }
    const other = Object.keys(set).find((k) => !['status', 'priority', 'project', 'due'].includes(k))
    if (other) throw invalid(`todos.bulk cannot set ${other.slice(0, 40)}; it takes status, priority, project and due, or delete`)
    const patch = parsePatch(set)
    if (typeof patch === 'string') throw invalid(patch)
    if (remove !== undefined && remove !== true) throw invalid('delete must be true')
    if ((remove === true) === (Object.keys(set).length > 0)) throw invalid('todos.bulk takes either delete: true or at least one of status, priority, project and due')
    if (seen !== undefined && !(typeof seen === 'object' && seen !== null && !Array.isArray(seen) && Object.values(seen).every((v) => Array.isArray(v)))) {
      throw invalid('seen must map each id to a list of updatedAt values')
    }
    if (at !== undefined && !(typeof at === 'number' && Number.isFinite(at) && at > 0)) throw invalid('at must be a time in milliseconds')
    const known = (seen ?? {}) as Record<string, unknown[]>
    const now = at ?? Date.now()
    let before: readonly Todo[] = []
    let after: readonly Todo[] = []
    const saved = change((todos) => {
      before = todos
      const named = namedIn(todos, ids)
      const stale = named.filter((n) => n.todo && Object.hasOwn(known, n.key) && !known[n.key].includes(n.todo.updatedAt))
      const kept = new Set(stale.map((n) => n.todo!.id))
      const found = named.flatMap((n) => (n.todo && !kept.has(n.todo.id) ? [n.todo.id] : []))
      const done = bulkTodos(todos, found, remove === true ? { delete: true } : { patch }, now)
      after = done.todos
      const missing = named.flatMap((n) => (n.todo ? [] : [n.key]))
      return { todos: done.todos, result: { changed: done.found.length, missing, ...(stale.length ? { skipped: stale.map((n) => n.key) } : {}) } }
    }, now)
    // A held delete is over once it reached the list, whatever became of each to-do (see runs.deleting).
    if (remove === true) return saved.finally(() => runner.release(ids))
    const done = saved.then((result) => {
      unblocked(before, after, true)
      return result
    })
    // A held bulk Done ends its hold with the save, saved or failed (see `overTick`).
    return ticked === true ? done.finally(() => runner.release(ids, true)) : done
  })

  // `none`: deletes every to-do without a project; sub-issues of a deleted one keep theirs as plain to-dos.
  orca.panels.handle('todos.removeAll', (input) => {
    const { scope } = fields(input)
    if (scope !== 'none') throw invalid(`scope must be 'none'`)
    return change((todos) => {
      const gone = new Set(todos.filter((t) => !t.project).map((t) => t.id))
      const kept = todos
        .filter((t) => !gone.has(t.id))
        .map((t) => (t.parentId && gone.has(t.parentId) ? { ...t, parentId: null } : t))
      return { todos: kept, result: { removed: gone.size } }
    })
  })

  // Without `ids`, clears every done to-do.
  orca.panels.handle('todos.clearDone', (input) => {
    const { ids } = fields(input)
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))) {
      throw invalid('ids must be a list of to-do ids')
    }
    const only = ids ? new Set<unknown>(ids) : null
    return change((todos) => {
      const survivors = todos.filter((t) => t.status !== 'done' || (only !== null && !only.has(t.id)))
      const gone = new Set(todos.filter((t) => !survivors.includes(t)).map((t) => t.id))
      const kept = survivors.map((t) => (t.parentId && gone.has(t.parentId) ? { ...t, parentId: null } : t))
      return { todos: kept, result: { removed: todos.length - kept.length } }
    })
  })

  const workspaces = async (): Promise<{ id: string; name: string; branch: string | null; project: string | null }[]> => {
    const { workspaces } = await host('list workspaces', orca.host.call('workspace.list'))
    // A worktree's own name is its branch; its project names it apart from the project's other worktrees.
    return workspaces.map((w) => ({ id: w.id, name: w.project ?? w.name, branch: w.branch, project: w.project ?? null }))
  }

  /** The to-do `key` (an id or address) names; callers use its `id` from here on. */
  const todoOf = async (key: string): Promise<Todo> => {
    const todo = byIdOrRef(await load(), key, (await loadRefs()).moved)
    if (!todo) throw invalid(`no to-do with id ${key}`)
    return todo
  }

  /** Links `session` to `id` through the write queue; a to-do removed meanwhile is refused. */
  const link = (id: string, session: Omit<Session, 'at' | 'startedAt'>): Promise<Todo> =>
    changeOne((todos) => {
      const linked = linkSession(todos, id, session, Date.now())
      if (!linked) throw invalid(`no to-do with id ${id}`)
      return { todos: linked.todos, result: linked.todo }
    })

  // `focused` is the focused workspace's `workspace.list` id.
  orca.panels.handle('workspaces.list', async () => {
    const [list, context] = await Promise.all([
      workspaces(),
      orca.host.call('workspace.readContext').catch(() => null)
    ])
    return { workspaces: list, focused: focusedIn(list, context)?.id ?? null }
  })

  // The large view: the board editor in a tab of the focused workspace, on `.dandori/To-dos`, kept out of git.
  orca.panels.handle('board.open', async () => {
    const [{ workspaces: rows }, context] = await Promise.all([
      host('list workspaces', orca.host.call('workspace.list')),
      orca.host.call('workspace.readContext').catch(() => null)
    ])
    const w = focusedIn(rows.map((r) => ({ ...r, name: r.project ?? r.name })), context)
    if (!w) throw invalid('Open a workspace first: the large view opens as one of its tabs')
    if (w.hostId !== null && w.hostId !== 'local') throw invalid('The large view needs a workspace on this computer')
    const root = w.path.replace(/[\\/]+$/, '')
    await ensureFile(`${root}/${BOARD_IGNORE}`, BOARD_IGNORE_TEXT)
    // Written when missing, or left empty by an earlier version; other text in it is kept.
    if (!(await readLoose(`${root}/${BOARD_FILE}`))) await writeAtomic(`${root}/${BOARD_FILE}`, BOARD_TEXT)
    return host('open the large view', orca.host.call('editor.open', { workspaceId: w.id, path: BOARD_FILE }))
  })

  orca.panels.handle('sessions.recent', async (input) => {
    const { workspaceId } = fields(input)
    if (workspaceId !== undefined && (typeof workspaceId !== 'string' || !workspaceId)) {
      throw invalid('workspaceId must be a workspace id from workspaces.list')
    }
    const { sessions } = await host(
      'list past agent sessions',
      orca.host.call('agent.listSessions', { ...(workspaceId ? { workspaceId } : {}), limit: 20 })
    )
    return sessions.map((s) => ({
      sessionId: s.sessionId,
      agent: s.agent,
      title: s.title,
      workspaceId: s.workspaceId,
      branch: s.branch,
      updatedAt: s.updatedAt,
      running: s.running
    }))
  })

  /** The folder `todo` works in (its own, its parent's, its project's, its project's repo's), and the workspace on this computer holding it. */
  const codeFolderOf = async (
    todo: Todo
  ): Promise<{ folder: CodeFolder | null; workspaceId: string | null; localIds: Set<string>; rows: WorkspaceRow[] }> => {
    const [todos, projects, rows] = await Promise.all([
      load(),
      loadProjects(),
      orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    ])
    const hereOrWsl = rows.filter((w) => w.hostId === null || w.hostId === 'local')
    const local = hereOrWsl.filter((w) => !WSL_PATH.test(w.path))
    const repos = await Promise.all(
      local.filter((w) => w.project).map(async (w) => ({ repo: w.project!.toLowerCase(), path: w.path, primary: await isMainCheckout(w.path) }))
    )
    const repoRoot = (repo: string): string | null => {
      const mine = repos.filter((r) => r.repo === repo.toLowerCase())
      return (mine.find((r) => r.primary) ?? mine[0])?.path ?? null
    }
    const folder = resolveCodeFolder(todo, todos, projects, repoRoot)
    return { folder, workspaceId: folder ? workspaceFor(folder.path, hereOrWsl) : null, localIds: new Set(local.map((w) => w.id)), rows }
  }

  /** Why Dandori cannot create a workspace for `what`: an Orca without `workspace.create`, or a permission not given; null when it can. */
  const noCreate = (what: string): string | null => {
    if (!orca.host.has('workspace.create')) return `This Orca cannot create workspaces: ${what} needs Orca with host API 1.8`
    return (orca.grantedCapabilities ?? []).includes('workspace:create') ? null : `Dandori cannot create workspaces: it is not allowed to. ${what[0].toUpperCase()}${what.slice(1)} needs that permission: allow it in Orca’s plugin settings`
  }

  /**
   * Where Start in a new worktree would create it: the Git project of the workspace holding the to-do's code folder,
   * else of the repo its project links; null when this Orca has no `workspace.create` (host API 1.8), or the person
   * has not allowed `workspace:create`, so the option hides.
   */
  // `place` is codeFolderOf's answer, whose `rows` are reused: one `workspace.list` per request.
  const worktreeFor = async (
    todo: Todo,
    place: { folder: CodeFolder | null; workspaceId: string | null; rows: readonly WorkspaceRow[] }
  ): Promise<WorktreeTarget | null> => {
    if (noCreate('it')) return null
    const [todos, projects, orcaProjects] = await Promise.all([
      load(),
      loadProjects(),
      orca.host.call('project.list').then(
        (r) => r.projects as OrcaProject[],
        () => null
      )
    ])
    const parent = todo.parentId ? todos.find((t) => t.id === todo.parentId) : undefined
    const name = (todo.project ?? parent?.project ?? '').toLowerCase()
    const repo = name ? (projects.find((p) => p.name.toLowerCase() === name)?.repo ?? null) : null
    const holder = (place.workspaceId && place.rows.find((w) => w.id === place.workspaceId)) || null
    return worktreeTarget(orcaProjects, { folder: place.folder, holder, repo })
  }
  const worktreePrefs = async (): Promise<string[]> => parseWorktreePrefs(await orca.storage.get(WORKTREE_PREFS_KEY))

  // Where Start's agent will work, for the details to show; `workspaceId` is the workspace that holds that folder, if any.
  // `worktree`: null hides Start in a new worktree; else its project, or the reason it cannot, and whether it is chosen there.
  orca.panels.handle('todos.folder', async (input) => {
    const todo = await todoOf(idOf(input))
    const place = await codeFolderOf(todo)
    const { folder, workspaceId } = place
    const [found, target, prefs] = await Promise.all([folder ? folderFound(folder.path) : null, worktreeFor(todo, place), worktreePrefs()])
    const worktree =
      target === null
        ? null
        : 'reason' in target
          ? { projectId: null, project: null, reason: target.reason, on: false }
          : { projectId: target.project.id, project: target.project.name, reason: null, on: prefs.includes(target.project.id) }
    return { folder: folder?.path ?? null, from: folder?.from ?? null, workspaceId, found, worktree }
  })

  // Start in a new worktree, remembered per Orca project; off until chosen.
  orca.panels.handle('start.worktree', async (input) => {
    const projectId = textOf(input, 'projectId', 'an Orca project id from todos.folder')
    const on = fields(input).on === true
    return serial(async () => {
      await orca.storage.set(WORKTREE_PREFS_KEY, withWorktreePref(await worktreePrefs(), projectId, on))
      return { projectId, on }
    })
  })

  /**
   * `prompt`, or when it is over the PROMPT_CHARS a launch takes, `lead` and the name of a file `name` holding `content`.
   * The file is on this computer, so an agent elsewhere (`here` false) is refused.
   */
  const fitPrompt = async (prompt: string, here: boolean, name: string, lead: string, what = 'to-do', content = prompt): Promise<string> => {
    if (prompt.length <= PROMPT_CHARS) return prompt
    if (!here) throw invalid(`This ${what} is too long to start an agent on another computer with (over ${PROMPT_CHARS} characters): send it to a running agent instead`)
    const inbox = inboxFor(await serial(instanceId), 'notes')
    const dir = inbox.slice(0, inbox.lastIndexOf('/'))
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const path = `${dir}/${name.replace(/[^\w-]/g, '_')}.md`
    await writeAtomic(path, `${content}\n`, { mode: 0o600, noSymlink: true })
    return `${lead} It is too long for this message: read the whole ${what === 'note' ? 'note' : 'message'} in "${path}"${what === 'note' ? '' : ' and do what it says'}.`
  }
  /** `fitPrompt` for a prompt about `todo`; `kind` keeps one kind of ask from writing over another's file. */
  const fitTodo = async (prompt: string, here: boolean, todo: Todo, kind: string): Promise<string> =>
    fitPrompt(here ? await fullImagePaths(prompt, todo) : prompt, here, `${kind}-${todo.ref || todo.id}`, `Dandori to-do ${todo.ref || todo.id}: ${cutText(promptLine(todo.title), 200)}.`)

  /** The checkout a to-do's pasted images are saved in: its connected project's. */
  const imageRoot = async (todo: Todo): Promise<string | undefined> => {
    const project = todo.project ? findProject(await loadProjects(), todo.project) : undefined
    if (!project || !isConnected(project)) return undefined
    const folder = resolveFolders([project], await checkouts(true).catch(() => [])).get(project.name.toLowerCase())
    return folder?.root.replace(/[\\/]+$/, '')
  }

  /** A pasted image is linked from the repo's root; an agent can start elsewhere (a new worktree), so its prompt gets the full path. */
  const fullImagePaths = async (text: string, todo: Todo): Promise<string> => {
    // `/.dandori/…` is from the repo's root, as GitHub reads it; a link typed without the slash means the same.
    const link = /\]\(\/?(?=\.dandori\/images\/)/g
    if (text.search(link) < 0) return text
    const root = await imageRoot(todo)
    return root ? text.replace(link, () => `](${root}/`) : text
  }

  /** Why `imageRoot` found none: no connected project, or its repo is not open. */
  const noImageRoot = async (todo: Todo): Promise<string> => {
    const project = todo.project ? findProject(await loadProjects(), todo.project) : undefined
    if (project && isConnected(project)) return `Open the repo of ${project.name} in Orca to reach its images`
    return todo.project ? `Connect ${todo.project} to a folder to paste images into its to-dos` : 'Give this to-do a project connected to a folder, then paste the image'
  }

  // A pasted image comes in parts: Orca refuses a panel message over 64 KB.
  const pasted = new Map<string, { chunks: string[]; type: string; parts: number }>()
  orca.panels.handle('todos.attach', async (input) => {
    const key = idOf(input)
    const { upload, part, parts, type, data } = fields(input)
    const kind = typeof type === 'string' && Object.hasOwn(IMAGE_KINDS, type) ? IMAGE_KINDS[type] : undefined
    if (!kind) throw invalid('only a PNG, JPEG, GIF or WebP image can be pasted')
    if (typeof upload !== 'string' || !upload || typeof data !== 'string' || typeof part !== 'number' || typeof parts !== 'number') {
      throw invalid('an image part needs upload, part, parts and data')
    }
    if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 0 || parts < 1 || part >= parts) {
      throw invalid('an image part needs valid part and parts')
    }
    if (parts > IMAGE_PARTS || data.length > IMAGE_PART_CHARS) throw invalid('that image is too big to paste')
    const todo = await todoOf(key)
    const root = await imageRoot(todo)
    if (!root) throw invalid(await noImageRoot(todo))
    const slot = `${todo.id}:${upload}`
    const existing = part === 0 ? undefined : pasted.get(slot)
    if (part > 0 && (!existing || existing.type !== type || existing.parts !== parts || existing.chunks.length !== part)) {
      throw invalid('the image did not arrive whole: paste it again')
    }
    const entry = existing ?? { chunks: [], type: type as string, parts }
    entry.chunks.push(data)
    // Set again at the end of the map, so the one dropped below is the one longest left alone.
    pasted.delete(slot)
    if (entry.chunks.length < parts) {
      pasted.set(slot, entry)
      // A paste given up half way is not kept for ever.
      if (pasted.size > 4) pasted.delete(pasted.keys().next().value!)
      return {}
    }
    const bytes = entry.chunks.join('')
    // `RIFF` also opens sound and video files: a WebP says so after its length.
    if (!bytes.startsWith(kind.magic) || (kind.ext === 'webp' && bytes.slice(11, 16) !== 'XRUJQ') || !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)) throw invalid(`the pasted data is not a ${kind.name} image`)
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
    const path = `${IMAGE_DIR}/${(todo.ref || 'todo').replace(/[^\w-]/g, '')}-${stamp}-${Math.random().toString(36).slice(2, 6)}.${kind.ext}`
    if (!(await insideRoot(root, `${root}/${IMAGE_DIR}`))) throw invalid(`${IMAGE_DIR} links outside the repo, so no image is saved in it`)
    await mkdir(`${root}/${IMAGE_DIR}`, { recursive: true })
    await writeFile(`${root}/${path}`, bytes, { flag: 'wx', encoding: 'base64' })
    return { path: `/${path}` }
  })

  /**
   * Creates a new branch and worktree of the to-do's Git project and starts `agent` there on Start's prompt; a taken
   * name is tried once more as `name-2`, unless a workspace of that name appeared meanwhile. The code folder's line
   * becomes its path inside the worktree when it is below the holding workspace's folder, else it is left out.
   * A failed create leaves the to-do alone; an agent that fails after the workspace exists names it, and it is kept.
   */
  const startInWorktree = async (todo: Todo, agent: string, baseBranch?: string, typed?: string): Promise<Todo> => {
    const place = await codeFolderOf(todo)
    const target = await worktreeFor(todo, place)
    if (target === null) throw invalid(noCreate('Start in a new worktree') ?? 'Dandori cannot create workspaces right now: try again')
    if ('reason' in target) throw invalid(target.reason)
    const { project } = target
    const here = (project.hostId === null || project.hostId === 'local') && !WSL_PATH.test(project.path)
    const holder = place.rows.find((w) => w.id === place.workspaceId)
    const sub = place.folder && holder ? subfolderOf(holder.path, place.folder.path) : null
    const prompt = await fitTodo([sub ? subfolderLine(sub) : '', agentPrompt(todo, null, withEarlier(todo, null, await footerHere(todo, here, typed), typed), typed)].filter(Boolean).join('\n\n'), here, todo, 'start')
    const create = (name: string): Promise<HostResult<'workspace.create'>> =>
      orca.host.call('workspace.create', { projectId: project.id, ...(project.hostId ? { hostId: project.hostId } : {}), name, agent, prompt, ...(baseBranch ? { baseBranch } : {}) })
    const listNow = (): Promise<WorkspaceRow[]> => orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    const known = new Set(place.rows.map((w) => w.id))
    let name = worktreeName(todo)
    let made: HostResult<'workspace.create'>
    try {
      try {
        made = await create(name)
      } catch (error) {
        const code = (error as Partial<HostCallError>)?.code
        const text = error instanceof Error ? error.message : String(error)
        if (createdWorkspaceOf(text) || (code !== 'conflict' && !/already exists/i.test(text))) throw error
        // Orca may have made it after all: a new row of that name is reported, never a second worktree beside it.
        const taken = name
        const appeared = (await listNow()).find((w) => !known.has(w.id) && (w.name === taken || w.branch === taken))
        if (appeared) {
          throw Object.assign(
            new Error(`Orca said the name ${taken} is taken, and a workspace ${taken} now exists; open it in Orca to check it and start an agent there.`),
            { code: code ?? 'conflict', said: true }
          )
        }
        name = nextWorktreeName(name)
        made = await create(name)
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      const kept = createdWorkspaceOf(text)
      if (kept) {
        const row = (await listNow()).find((w) => w.id === kept)
        const label = row?.branch ?? row?.name ?? kept
        throw Object.assign(
          new Error(`The new worktree ${label} was created and is kept, but ${agent} did not start in it: ${withoutCreated(text) || 'no reason given'}. Open it in Orca to start an agent there.`),
          { code: (error as Partial<HostCallError>)?.code ?? 'action_failed' }
        )
      }
      if ((error as { said?: boolean })?.said) throw error
      throw hostFailed(`create a worktree of ${project.name}`, error)
    }
    const row = (await listNow()).find((w) => w.id === made.workspaceId)
    return link(todo.id, {
      workspaceId: made.workspaceId,
      workspace: row?.project ?? row?.name ?? project.name,
      branch: row?.branch ?? name,
      agent,
      terminalId: made.terminalId ?? null,
      sessionId: null,
      state: 'working'
    })
  }

  type Listed = Awaited<ReturnType<typeof workspaces>>[number]
  const startedIn = (workspace: Listed, agent: string, terminalId: string): Omit<Session, 'at' | 'startedAt'> => ({
    workspaceId: workspace.id,
    workspace: workspace.name,
    branch: workspace.branch,
    agent,
    terminalId,
    sessionId: null,
    state: 'working'
  })
  // The prompt starts with the to-do's code folder, when it has one: Orca opens the agent at the workspace's folder.
  // Not in a workspace on another computer, where this computer's path means nothing.
  /**
   * Start's launch of `agent` on `todo` in `workspace`; its terminal. For a run of steps, which passes `wanted`: refused
   * when the agent could not report back, and null when `wanted` says no just before the launch.
   */
  function launchOn(todo: Todo, workspace: Listed, agent: string, wanted?: undefined, typed?: string): Promise<string>
  function launchOn(todo: Todo, workspace: Listed, agent: string, wanted: () => Promise<boolean>): Promise<string | null>
  async function launchOn(todo: Todo, workspace: Listed, agent: string, wanted?: () => Promise<boolean>, typed?: string): Promise<string | null> {
    const { folder, localIds, rows } = await codeFolderOf(todo)
    const footer = await footerFor(todo, workspace.id, rows, typed)
    if (wanted && !footer) throw new Error(`An agent in ${workspace.name} could not report back`)
    // Before `wanted`: nothing is awaited between that and the launch.
    const prompt = await fitTodo(agentPrompt(todo, localIds.has(workspace.id) ? folder?.path : null, withEarlier(todo, workspace.id, footer, typed), typed), onThisComputer(rows, workspace.id), todo, 'start')
    if (wanted && !(await wanted())) return null
    const { terminalId } = await host(
      `start ${agent} in ${workspace.name}`,
      orca.host.call('agent.launch', {
        workspaceId: workspace.id,
        agent,
        prompt
      })
    )
    return terminalId
  }

  // One Start or retry at a time for a to-do: the to-dos whose agent is being launched, and which of the two it is. A second request
  // that arrives while the first awaits `launchOn` (two panels, or the panel and the CLI) is refused, so it cannot start a second agent.
  const launching = new Map<string, 'start' | 'retry'>()
  async function launchesAlone<T>(todoId: string, kind: 'start' | 'retry', work: () => Promise<T>): Promise<T> {
    const going = launching.get(todoId)
    if (going) throw invalid(going === 'retry' ? 'a retry for this to-do is already starting' : 'an agent for this to-do is already starting')
    if (replying.has(todoId)) throw invalid('a reply for this to-do is already being sent')
    if (runner.isStarting(todoId)) throw invalid('an agent for this to-do is already starting')
    launching.set(todoId, kind)
    try {
      return await work()
    } finally {
      launching.delete(todoId)
    }
  }

  // With `newWorktree: true`, in a new branch and worktree of the to-do's Git project instead (no `workspaceId`).
  orca.panels.handle('todos.start', async (input) => {
    const key = idOf(input)
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const fresh = fields(input).newWorktree === true
    const workspaceId = fresh ? '' : textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    // What you typed over the prompt, for this Start only; the folder line and the report footer are still added.
    const edited = fields(input).prompt
    const typed = edited === undefined ? undefined : cleanPrompt(edited)
    if (typed === null) throw invalid(`prompt must be 1 to ${PROMPT_MAX} characters`)
    const todo = await todoOf(key)
    if (isDone(todo)) throw invalid('the to-do is done; set another status to start an agent on it')
    return launchesAlone(todo.id, 'start', async () => {
      const workspace = fresh ? null : (await workspaces()).find((w) => w.id === workspaceId)
      if (workspace === undefined) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
      // A second agent on a run's step is yours, not the run's: the run ends before it starts.
      await runner.interrupt(todo.id, (ref) => `another agent was started on ${ref}`)
      const started = workspace === null ? await startInWorktree(todo, agent, undefined, typed) : await link(todo.id, startedIn(workspace, agent, await launchOn(todo, workspace, agent, undefined, typed)))
      // Started by hand: the queue is not to start a second agent on it.
      await agentQueue.forget(new Set([todo.id]))
      return started
    })
  })

  /** The agents Orca lists in a workspace: none when the workspace is gone, null when Orca cannot say now. */
  const agentsIn = (workspaceId: string) =>
    orca.host.call('agents.list', { workspaceId }).then(
      (r) => r.agents,
      // Orca refuses a workspace it does not have, as it fails for any other reason: its own list tells which.
      async () => {
        const all = await orca.host.call('workspace.list').catch(() => null)
        return all && !all.truncated && !all.workspaces.some((w) => w.id === workspaceId) ? [] : null
      }
    )
  /**
   * The terminals of `todo`'s sessions in that workspace that Orca no longer lists. One just started may not be listed yet: it is not among them.
   * By `startedAt`, not `at`: a later change of its state came from a terminal Orca did list.
   */
  const goneFrom = async (todo: Todo, workspaceId: string): Promise<Set<string>> => {
    const agents = await agentsIn(workspaceId)
    const since = Date.now() - runTiming.graceMs
    const gone = (s: Session): boolean => !!agents && s.workspaceId === workspaceId && s.startedAt < since && !agents.some((a) => a.terminalId === s.terminalId)
    return new Set(todo.sessions.flatMap((s) => (s.terminalId && gone(s) ? [s.terminalId] : [])))
  }

  // Retry with another agent (DD-32): Start's launch of `agent` on a to-do whose newest session is stopped, in that session's own
  // workspace. The old session stays listed. `key`, when given, is the session the panel saw: a newer one is refused. Refused too
  // while another session of the to-do is still active in that workspace (two agents on one worktree), and while a Start or retry
  // of the to-do is under way (`launchesAlone`).
  orca.panels.handle('todos.retry', async (input) => {
    const found = await todoOf(idOf(input))
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const key = fields(input).key
    return launchesAlone(found.id, 'retry', async () => {
      // Read again inside the guard: an earlier retry may have linked its session since.
      const todo = await todoOf(found.id)
      if (todo.status === 'done') throw invalid('the to-do is done; nothing to retry')
      const old = stoppedSession(todo.sessions)
      if (!old) throw invalid('nothing stopped to retry: the newest session of this to-do is not stopped')
      if (typeof key === 'string' && key && key !== sessionKey(old)) throw invalid('nothing stopped to retry: that session is not the newest one any more')
      const blocked = retryBlocked(todo.sessions, old)
      if (blocked && retryBlocked(todo.sessions, old, await goneFrom(todo, old.workspaceId))) throw invalid(blocked)
      const workspace = (await workspaces()).find((w) => w.id === old.workspaceId)
      if (!workspace) throw invalid(`the workspace ${old.workspace} is not open in Orca any more; start the agent from Start instead`)
      // As Start: a run on this to-do ends before the second agent starts.
      await runner.interrupt(todo.id, (ref) => `another agent was started on ${ref}`)
      const retried = await link(todo.id, startedIn(workspace, agent, await launchOn(todo, workspace, agent)))
      await agentQueue.forget(new Set([todo.id]))
      return retried
    })
  })

  orca.panels.handle('runs.start', async (input) => {
    const key = idOf(input)
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    return runner.start((await todoOf(key)).id, workspaceId, agent, runLimit(fields(input).limit))
  })
  orca.panels.handle('runs.stop', async (input) => runner.stop(idOf(input), 'you stopped it'))
  // A panel's delete reaches the list only when its Undo window ends: a run starts no agent on those to-dos meanwhile.
  // `kept`: the delete will not be sent (undone, or changed elsewhere); a sent one is over in `todos.bulk`.
  const heldIds = (input: unknown): string[] => {
    const { ids } = fields(input)
    if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string' && !!id)) throw invalid('ids must be a list of to-do ids')
    return ids
  }
  orca.panels.handle('runs.deleting', async (input) => {
    await runner.hold(heldIds(input))
    return null
  })
  orca.panels.handle('runs.kept', async (input) => {
    runner.release(heldIds(input))
    return null
  })
  // A held tick to Done: no agent starts on it, and no run ends. `runs.unticked`: undone or dropped; a sent one is over
  // with its save (`overTick`).
  orca.panels.handle('runs.ticking', async (input) => {
    await runner.hold(heldIds(input), true)
    return null
  })
  orca.panels.handle('runs.unticked', async (input) => {
    runner.release(heldIds(input), true)
    return null
  })

  // Asks an agent to split the to-do: it appends a `step` line per sub-issue to the split inbox. No session is linked,
  // the status stays, and no worktree is made. Refused where the agent could not report back.
  orca.panels.handle('todos.split', async (input) => {
    const key = idOf(input)
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    const todo = await todoOf(key)
    if (todo.parentId) throw invalid('a sub-issue cannot be split; sub-issues go one level deep')
    if (!(await reportsOn())) throw invalid('Split with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    // Checked before the launch: past the cap every step would be dropped.
    const titles = childrenOf(await load(), todo.id).map((c) => c.title)
    if (titles.length >= STEPS_MAX) throw invalid(`this to-do already has ${titles.length} sub-issues; a split adds none past ${STEPS_MAX}`)
    const inbox = await handOut(todo, 'split')
    if (!inbox) throw invalid('Could not make the agent report folder, so the steps would be lost')
    const prompt = await fitTodo(splitPrompt(todo, localIds.has(workspaceId) ? folder?.path : null, splitFooter(todo.ref || todo.id, inbox, titles)), true, todo, 'split')
    await host(
      `start ${agent} in ${workspace.name}`,
      orca.host.call('agent.launch', {
        workspaceId,
        agent,
        prompt
      })
    )
    return { id: todo.id }
  })

  // Asks an agent to review the work done: it appends a `note` line per finding to the review inbox. Like a split, it
  // links no session, leaves the status alone and makes no worktree.
  const startReview = async (key: string, agent: string, workspaceId: string, auto = false): Promise<{ id: string }> => {
    const todo = await todoOf(key)
    // Auto-review looks at the work an agent just ticked; Review with agent is for a to-do In review.
    if (todo.status !== 'review' && !(auto && isDone(todo))) throw invalid('Review with agent is for a to-do In review')
    if (!(await reportsOn())) throw invalid('Review with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await handOut(todo, 'review')
    if (!inbox) throw invalid('Could not make the agent report folder, so the findings would be lost')
    const branches = [...new Set(todo.sessions.flatMap((s) => (s.branch ? [s.branch] : [])))]
    const prompt = await fitTodo(reviewPrompt(todo, localIds.has(workspaceId) ? folder?.path : null, reviewFooter(todo.ref || todo.id, inbox, branches)), true, todo, 'review')
    await host(
      `start ${agent} in ${workspace.name}`,
      orca.host.call('agent.launch', {
        workspaceId,
        agent,
        prompt
      })
    )
    return { id: todo.id }
  }
  orca.panels.handle('todos.review', async (input) =>
    startReview(idOf(input), textOf(input, 'agent', 'an agent name, such as "claude" or "codex"'), textOf(input, 'workspaceId', 'a workspace id from workspaces.list'))
  )

  // Auto-review (auto-review.ts): when an agent's done ticks a to-do, another agent reviews it, as Review with agent would.
  // Off unless its setting is on; the reviews that started lately are counted, so a burst of dones starts at most two.
  // `autoPending`: the Done to-dos whose reviewer has not written its first note yet (kept until the plugin restarts).
  const autoStarted: number[] = []
  const autoPending = new Set<string>()
  const autoReview = (before: readonly Todo[], after: readonly Todo[], ids: ReadonlySet<string>): void => {
    void (async () => {
      if (stopped || (await orca.settings.get(AUTO_REVIEW_SETTING)) !== true || !(await reportsOn())) return
      for (const todo of finishedByAgent(before, after, ids)) {
        if (stopped) return
        const ref = todo.ref || todo.id
        const pick = pickAutoReview(todo, after)
        if (!pick.ok) {
          orca.log(`Auto-review did not start on ${ref}: ${pick.why}`)
          continue
        }
        const now = Date.now()
        // Drop timestamps outside the rate-limit window so autoStarted stays bounded.
        for (let i = autoStarted.length - 1; i >= 0; i--) if (now - autoStarted[i] >= AUTO_REVIEW_WINDOW_MS) autoStarted.splice(i, 1)
        if (!hasRoom(autoStarted, now)) {
          await showNotice({ title: 'Auto-review', body: `${ref} is done. Two reviews started lately, so this one is not reviewed: set it to In review, then choose Actions › Review with agent.` }).catch(() => undefined)
          continue
        }
        // Take the slot and mark pending before awaiting startReview so fast findings are never missed.
        autoStarted.push(now)
        autoPending.add(todo.id)
        try {
          await startReview(todo.id, pick.agent, pick.workspaceId, true)
          await showNotice({ title: 'Auto-review', body: `${pick.agent} is reviewing ${ref}.` }).catch(() => undefined)
        } catch (error) {
          autoPending.delete(todo.id)
          const idx = autoStarted.indexOf(now)
          if (idx >= 0) autoStarted.splice(idx, 1)
          orca.log(`Auto-review did not start on ${ref}: ${message(error)}`)
        }
      }
    })().catch((error: unknown) => orca.log(`Auto-review failed: ${message(error)}`))
  }

  // Asks an agent to flesh the to-do out: it appends `desc` and `item` lines to the flesh inbox. Like a split, it links
  // no session, leaves the status alone and makes no worktree.
  orca.panels.handle('todos.flesh', async (input) => {
    const key = idOf(input)
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    const todo = await todoOf(key)
    if (!(await reportsOn())) throw invalid('Flesh out with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await handOut(todo, 'flesh')
    if (!inbox) throw invalid('Could not make the agent report folder, so the text would be lost')
    const prompt = await fitTodo(fleshPrompt(todo, localIds.has(workspaceId) ? folder?.path : null, fleshFooter(todo.ref || todo.id, inbox)), true, todo, 'flesh')
    await host(
      `start ${agent} in ${workspace.name}`,
      orca.host.call('agent.launch', {
        workspaceId,
        agent,
        prompt
      })
    )
    return { id: todo.id }
  })

  // Asks an agent to triage the to-do: it appends `suggest` lines (a priority, labels, a project) to the triage inbox. They are
  // kept as suggestions (triage.ts) and applied only when you accept each. Like a split, it links no session and makes no worktree.
  orca.panels.handle('todos.triage', async (input) => {
    const key = idOf(input)
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    const todo = await todoOf(key)
    if (isDone(todo)) throw invalid('Triage with agent is for a to-do that is not done')
    if (!(await reportsOn())) throw invalid('Triage with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await handOut(todo, 'triage')
    if (!inbox) throw invalid('Could not make the agent report folder, so the suggestions would be lost')
    const known = {
      projects: (await loadProjects()).map((p) => p.name),
      tags: [...new Set((await load()).flatMap((t) => t.tags))].sort().slice(0, 30)
    }
    const prompt = await fitTodo(triagePrompt(todo, localIds.has(workspaceId) ? folder?.path : null, triageFooter(todo.ref || todo.id, inbox, known)), true, todo, 'triage')
    await host(
      `start ${agent} in ${workspace.name}`,
      orca.host.call('agent.launch', {
        workspaceId,
        agent,
        prompt
      })
    )
    return { id: todo.id }
  })

  // Asks an agent to turn a note into to-dos, or to summarise it: it appends `todo` or `summary` lines to the notes inbox. They are
  // kept as results (note-agent.ts) and used only when you press Add. No note, no to-do and no file is changed by the agent.
  orca.panels.handle('notes.agent', async (input) => {
    const id = noteId(input)
    const { action } = fields(input)
    if (action !== 'todos' && action !== 'summary') throw invalid('action must be "todos" or "summary"')
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    // After the writes in flight: the click that asked closed the editor, which saves what was just typed.
    const note = (await serial(loadNotes)).find((n) => n.id === id)
    if (!note) throw invalid(`no note with id ${id}`)
    if (!note.body.trim()) throw invalid('the note is empty: there is nothing for an agent to read')
    if (!(await reportsOn())) throw invalid('Notes with agent needs Agent reports: turn it on in Settings')
    const rows = await orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    const workspace = rows.find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    if (!onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.project ?? workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await handOut(note, 'notes')
    if (!inbox) throw invalid('Could not make the agent report folder, so the results would be lost')
    const prompt = await fitPrompt(notePrompt(action, note, noteFooter(action, note.id, inbox)), true, `note-${action}-${note.id}`, 'A Dandori note to work on.', 'request')
    await host(`start ${agent} in ${workspace.project ?? workspace.name}`, orca.host.call('agent.launch', { workspaceId, agent, prompt }))
    return { id: note.id }
  })

  // Add (after the panel used the result) or Dismiss: the result goes.
  orca.panels.handle('notes.idea.dismiss', (input) => {
    const id = noteId(input)
    const { kind, text } = fields(input)
    if ((kind !== 'todo' && kind !== 'summary') || typeof text !== 'string') throw invalid('kind must be todo or summary, and text a string')
    return serial(async () => {
      await orca.storage.set(NOTE_IDEAS_KEY, withoutNoteIdea(parseNoteIdeas(await orca.storage.get(NOTE_IDEAS_KEY)), id, { kind, text } as NoteIdea))
      return null
    })
  })

  // Accept (after the panel applied it) or Dismiss: the suggestion goes.
  orca.panels.handle('triage.dismiss', (input) => {
    const id = idOf(input)
    const { field, value } = fields(input)
    if ((field !== 'priority' && field !== 'tag' && field !== 'project') || typeof value !== 'string') throw invalid('field must be priority, tag or project, and value a string')
    return serial(async () => {
      const all = parseTriage(await orca.storage.get(TRIAGE_KEY))
      await orca.storage.set(TRIAGE_KEY, withoutSuggestion(all, id, { field, value } as Suggestion))
      return null
    })
  })

  // For an agent already running in Orca: it passes its ORCA_WORKSPACE_ID and ORCA_TERMINAL_HANDLE.
  shared('todos.claim', async (input) => {
    const key = idOf(input)
    const workspaceId = textOf(input, 'workspace', 'the ORCA_WORKSPACE_ID of the agent’s terminal')
    const terminalId = textOf(input, 'terminal', 'the ORCA_TERMINAL_HANDLE of the agent’s terminal')
    const { agent } = fields(input)
    if (agent !== undefined && agent !== null && typeof agent !== 'string') throw invalid('agent must be an agent name, such as "claude"')
    const { id } = await todoOf(key)
    const list = await workspaces()
    type Running = { terminalId: string | null; agent: string | null; state: Session['state']; sessionId?: string | null }
    const agentsIn = (workspaceId: string): Promise<Running[]> =>
      orca.host.call('agents.list', { workspaceId }).then(
        (r) => r.agents,
        () => []
      )
    let workspace = list.find((w) => w.id === workspaceId)
    let running = workspace ? (await agentsIn(workspace.id)).find((a) => a.terminalId === terminalId) : undefined
    if (!workspace) {
      // The env id may not be a `workspace.list` id: find the workspace whose agents include this terminal.
      const found = await Promise.all(list.map(async (w) => ({ w, a: (await agentsIn(w.id)).find((a) => a.terminalId === terminalId) })))
      const hit = found.find((f) => f.a)
      workspace = hit?.w
      running = hit?.a
    }
    const sessionId = running?.sessionId ?? null
    const targetWorkspaceId = workspace?.id ?? workspaceId
    const baseline = sessionId ? await readSessionTokens(sessionId, targetWorkspaceId) : 0
    const claimed = await link(id, {
      workspaceId: targetWorkspaceId,
      workspace: workspace?.name ?? workspaceId,
      branch: workspace?.branch ?? null,
      agent: (typeof agent === 'string' && agent.trim()) || running?.agent || null,
      terminalId,
      sessionId,
      state: running?.state ?? 'working'
    })
    if (sessionId && baseline > 0) await seedBaseline(id, sessionId, baseline)
    // Its agent has it: the queue is not to start a second one on it.
    await agentQueue.forget(new Set([id]))
    return claimed
  })

  orca.panels.handle('todos.linkSession', async (input) => {
    const key = idOf(input)
    const sessionId = textOf(input, 'sessionId', 'a session id from sessions.recent')
    const { id } = await todoOf(key)
    const { sessions } = await host('list past agent sessions', orca.host.call('agent.listSessions', { limit: 200 }))
    const past = sessions.find((s) => s.sessionId === sessionId)
    if (!past) throw invalid(`no past session with id ${sessionId}; pick one from sessions.recent`)
    if (!past.workspaceId) throw invalid(`session ${sessionId} has no Orca workspace to resume it in`)
    const workspace = (await workspaces()).find((w) => w.id === past.workspaceId)
    const linked = await link(id, {
      workspaceId: past.workspaceId,
      workspace: workspace?.name ?? past.branch ?? past.workspaceId,
      branch: workspace?.branch ?? past.branch,
      agent: past.agent,
      terminalId: null,
      sessionId,
      state: null
    })
    if (past.totalTokens > 0) await seedBaseline(id, sessionId, past.totalTokens)
    return linked
  })

  orca.panels.handle('todos.unlinkSession', (input) => {
    const todoKey = idOf(input)
    const key = textOf(input, 'key', 'a session key from the to-do’s sessions')
    return changeOne((todos) => {
      const id = idIn(todos, todoKey)
      const unlinked = unlinkSession(todos, id, key, Date.now())
      if (!unlinked) throw invalid(`to-do ${todoKey} has no session ${key}`)
      return { todos: unlinked.todos, result: unlinked.todo }
    })
  })

  // Stop: closes the agent's terminal and unlinks it, and the to-do goes back to the status it had before the start.
  // Orca closes only terminals the plugin opened or those of the focused workspace; any other stays, with Orca's reason.
  const stopping = new Set<string>()
  orca.panels.handle('todos.stopSession', async (input) => {
    const todoKey = idOf(input)
    const key = textOf(input, 'key', 'a session key from the to-do’s sessions')
    const todo = await todoOf(todoKey)
    const session = todo.sessions.find((s) => sessionKey(s) === key)
    if (!session) throw invalid(`to-do ${todoKey} has no session ${key}`)
    if (isDone(todo)) throw invalid('the to-do is done; there is nothing to stop')
    const { terminalId } = session
    if (!terminalId) throw invalid('that session has no terminal to close')
    // As the panel offers it: a finished agent's terminal may be doing other work by now.
    if (!agentRunning(session)) throw invalid('that agent has no turn under way')
    if (stopping.has(terminalId)) throw invalid('that agent is already being stopped')
    // What Orca reports as the terminal closes is not the agent finishing its work.
    stopping.add(terminalId)
    try {
      await host(`stop the agent in ${session.workspace}`, orca.host.call('terminal.close', { terminalId }))
      clearTimeout(booting.get(terminalId))
      booting.delete(terminalId)
      if (tools.clear(terminalId)) postTools()
      // Only once the terminal is closed: a refused Stop leaves its parent's run on.
      await runner.interrupt(todo.id, (ref) => `the agent on ${ref} was stopped`)
      const stopped = await changeOne((todos) => {
        const now = Date.now()
        const next = stopSession(todos, todo.id, key, now)
        if (!next) throw invalid(`to-do ${todoKey} has no session ${key}`)
        // Another to-do on the same agent: its turn is over too, and no event will say so. Its status stays as it is.
        const ended = (s: Session): boolean => s.terminalId === terminalId && agentRunning(s)
        const all = next.todos.map((t) =>
          t.id === todo.id || !t.sessions.some(ended) ? t : { ...t, sessions: t.sessions.map((s) => (ended(s) ? { ...s, state: 'done' as const, at: now } : s)), updatedAt: now }
        )
        return { todos: all, result: next.todo }
      })
      await agentQueue.forget(new Set([todo.id]))
      await agentQueue.stopped(terminalId)
      return stopped
    } finally {
      stopping.delete(terminalId)
    }
  })

  // Focuses the session's terminal, else resumes it by session id, else shows its workspace.
  orca.panels.handle('sessions.open', async (input) => {
    const todoKey = idOf(input)
    const key = textOf(input, 'key', 'a session key from the to-do’s sessions')
    const todo = await todoOf(todoKey)
    const id = todo.id
    const session = todo.sessions.find((s) => sessionKey(s) === key)
    if (!session) throw invalid(`to-do ${todoKey} has no session ${key}`)
    if (session.terminalId) {
      const focus = await orca.host.call('terminal.focus', { terminalId: session.terminalId }).catch(() => ({ focused: false }))
      if (focus.focused) return { how: 'focused' }
    }
    const { sessionId, agent } = session
    if (sessionId && agent) {
      // As a Start: neither the queue nor a second click starts another agent on it while this one is on its way.
      return launchesAlone(id, 'start', async () => {
        // Also when it is the run's own agent: the run watches the old terminal and cannot follow it to the new one.
        await runner.interrupt(id, (ref) => `an agent was resumed on ${ref}`)
        const resumed = await host(
          `resume the ${agent} session`,
          orca.host.call('agent.resume', {
            workspaceId: session.workspaceId,
            agent: agent as HostParams<'agent.resume'>['agent'],
            sessionId
          })
        )
        await change((todos) => {
          const linked = linkSession(todos, id, { ...session, terminalId: resumed.terminalId }, Date.now())
          return linked ? { todos: linked.todos, result: null } : { todos, result: null }
        })
        // The queue watches the terminal: the slot moves to the new one.
        if (session.terminalId) await agentQueue.resumed(id, session.terminalId, resumed.terminalId)
        // An agent has it again: the queue is not to start a second one.
        await agentQueue.forget(new Set([id]))
        await orca.host.call('terminal.focus', { terminalId: resumed.terminalId }).catch(() => undefined)
        return { how: 'resumed' }
      })
    }
    await host(`open ${session.workspace}`, orca.host.call('workspace.open', { workspaceId: session.workspaceId }))
    return { how: 'workspace' }
  })

  // The tool each agent runs now (Agents now): the name only, kept in memory and posted to the panel, never stored.
  const tools = new ToolTracker()
  let toolTimer: ReturnType<typeof setTimeout> | undefined
  let toolsStopped = false
  stopTools = () => {
    toolsStopped = true
    clearTimeout(toolTimer)
    toolTimer = undefined
    clearTimeout(agentTimer)
    agentTimer = undefined
    for (const timer of booting.values()) clearTimeout(timer)
    booting.clear()
  }
  // An agent on no to-do changed state: the panel reads the list again (the event names no workspace to show). Orca repeats
  // `working` on every title update, so the state each terminal last had is kept, and the same one posts nothing.
  const looseStates = new Map<string, { state: string; listed: boolean }>()
  let agentTimer: ReturnType<typeof setTimeout> | undefined
  const postAgents = (): void => {
    if (toolsStopped || agentTimer !== undefined) return
    agentTimer = setTimeout(() => {
      agentTimer = undefined
      orca.panels.post('agents.changed', {})
    }, agentPostTiming.ms)
  }
  /** One post per `toolPostTiming.ms` at most, with the state as it is then; none once the worker stopped (a late hook arms no timer). */
  const postTools = (): void => {
    if (toolsStopped || toolTimer !== undefined) return
    toolTimer = setTimeout(() => {
      toolTimer = undefined
      orca.panels.post('agents.tools', tools.now())
    }, toolPostTiming.ms)
  }
  // Claude waits on `before`: sync, no I/O, no result, so the call goes on untouched; the post comes later from a timer.
  track(
    orca.hooks.on('agent.tool.before', ({ terminalId, tool, callId }) => {
      if (!stopped && tools.before({ terminalId, tool, callId })) postTools()
    })
  )
  track(
    orca.hooks.on('agent.tool.after', ({ terminalId, tool, callId }) => {
      if (!stopped && tools.after({ terminalId, tool, callId })) postTools()
    })
  )
  orca.panels.handle('agents.tools', () => tools.now())

  /** By terminal, the `done` of an agent that may only have booted, recorded when nothing follows it within `bootTiming.ms`. */
  const booting = new Map<string, ReturnType<typeof setTimeout>>()
  type StatusEvent = Parameters<Parameters<typeof orca.events.on<'agent.status.changed'>>[1]>[0]
  /** `waited`: a held `done`, now to be recorded. */
  const statusChanged = (event: StatusEvent, waited = false): Promise<void> | undefined => {
    if (stopped) return
    if ((event.mainAgent?.state ?? event.state) === 'done' && event.terminalId && tools.clear(event.terminalId)) postTools()
    const state = event.mainAgent?.state ?? event.state
    if (event.terminalId && stopping.has(event.terminalId)) return
    const same = `${event.state} ${state} ${event.sessionId} ${event.mainAgent?.outcome}`
    /** The to-dos an agent went back to work on, such as when you typed in its terminal. */
    let taken: string[] = []
    let skip = false
    const letGo = (terminalId: string): void => {
      clearTimeout(booting.get(terminalId))
      booting.delete(terminalId)
    }
    return serial(async () => {
      if (stopped) {
        skip = true
        return
      }
      if (event.terminalId) {
        // Dropped while this waited its turn: the agent went on.
        if (waited && !booting.has(event.terminalId)) {
          skip = true
          return
        }
        if (waited || state !== 'done') letGo(event.terminalId)
      }
      // Orca repeats `working` on every title update: the same status on the same list is not worked out again.
      if (event.terminalId && quiet.get(event.terminalId) === same) {
        skip = true
        return
      }
      const before = await load()
      if (stopped) {
        skip = true
        return
      }
      if (event.terminalId && state === 'done' && !waited) {
        // A started agent is `done` while it boots, before its prompt, maybe after a `working` with no session id. That
        // `done` is the first to name its session; the end of a turn comes after a `working` that named it.
        const boots =
          !event.mainAgent?.outcome &&
          event.sessionId !== undefined &&
          before.some((t) => !isDone(t) && t.sessions.some((s) => s.terminalId === event.terminalId && s.state === 'working' && s.sessionId === null))
        if (boots) {
          if (!booting.has(event.terminalId) && !toolsStopped) booting.set(event.terminalId, setTimeout(() => void statusChanged(event, true), bootTiming.ms))
          skip = true
          return
        }
        letGo(event.terminalId)
      }
      const next = applyAgentEvent(
        before,
        {
          terminalId: event.terminalId,
          sessionId: event.sessionId,
          state,
          outcome: event.mainAgent?.outcome
        },
        Date.now()
      )
      if (event.terminalId) {
        // Read after this event: a to-do ticked mid-turn lets go of its agent with the turn's end.
        const linked = linkedSessions(next ?? before).some((s) => s.terminalId === event.terminalId || (event.sessionId && s.sessionId === event.sessionId))
        const seen = looseStates.get(event.terminalId)
        const both = `${event.state} ${state}`
        if (linked) looseStates.delete(event.terminalId)
        else if (seen?.state !== both) {
          if (looseStates.size >= 256 && !looseStates.has(event.terminalId)) looseStates.delete(looseStates.keys().next().value!)
          looseStates.set(event.terminalId, { state: both, listed: seen?.listed ?? false })
          postAgents()
        }
      }
      if (!next) {
        if (event.terminalId) quiet.set(event.terminalId, same)
        return
      }
      // Told to do more after its `done`: that `done` waits on no check now.
      if (state === 'working')
        for (const t of before)
          if (checks.has(t.id) && t.sessions.some((s) => s.terminalId === event.terminalId && s.state === 'done')) {
            orca.log(`The held done of ${t.ref} was dropped: its agent started a new turn`)
            await checks.drop(t.id)
          }
      await runner.verify(before)
      noteEdits(before, next)
      runner.remark(await save(next))
      const live = (s: Session): boolean => (event.terminalId !== undefined && s.terminalId === event.terminalId) || (event.sessionId !== undefined && s.sessionId === event.sessionId)
      const open = before.filter((t) => !isDone(t))
      // A to-do already at work there (Send and Reply link it before this event) is what the agent went to, not the others.
      if (state === 'working' && !open.some((t) => t.sessions.some((s) => live(s) && s.state === 'working'))) {
        const linked = open.filter((t) => t.sessions.some(live))
        // An agent that goes on after a question says nothing of which of its to-dos it is on: only a sole one goes.
        taken = linked.filter((t) => linked.length === 1 || t.sessions.some((s) => live(s) && (s.state === 'done' || s.state === null))).map((t) => t.id)
      }
    })
      // As with Start: an agent has it, so the queue is not to start a second one.
      .then(() => (taken.length ? agentQueue.forget(new Set(taken)) : undefined))
      .catch((error: unknown) => orca.log(`Could not record an agent status: ${error instanceof Error ? error.message : 'failed'}`))
      // An agent that stops has likely just reported: read now rather than on the next tick.
      .then(async () => {
        if (skip || stopped) return
        const reading = readReports()
        if (state === 'done' && event.mainAgent?.outcome === 'failure' && event.terminalId) {
          await reading
          if (stopped) return
          // Its failure must not cost the run the status.
          await noteStopped(event.terminalId).catch((error: unknown) => orca.log(`Could not see why an agent stopped (${message(error)})`))
        }
        if (stopped) return
        return runner.status({ terminalId: event.terminalId, sessionId: event.sessionId, state })
      })
  }
  track(orca.events.on('agent.status.changed', (event) => statusChanged(event)))

  /** After a failed turn: reads the end of a linked agent's terminal for a usage limit, and ends a run on those to-dos. */
  const noteStopped = async (terminalId: string): Promise<void> => {
    if (stopped) return
    const linked = (await load()).some((t) => !isDone(t) && t.sessions.some((s) => s.terminalId === terminalId))
    if (stopped || !linked) return
    // Refused or gone: the failure is still shown, with no reason.
    const lines = await within(orca.host.call('terminal.read', { terminalId, maxLines: LIMIT_READ_LINES }), hostTiming.ms, 'a terminal read').then(
      (read) => read.lines,
      () => []
    )
    if (stopped) return
    const reason = parseStopped(lines, Date.now())
    const ids = await serial(async () => {
      if (stopped) return []
      const before = await load()
      const next = markStopped(before, terminalId, reason)
      if (!next) return []
      await runner.verify(before)
      runner.remark(await save(next))
      return next.filter((t, i) => t !== before[i]).map((t) => t.id)
    })
    for (const id of ids) await runner.interrupt(id, (ref) => `the agent on ${ref} ${reason.limit ? 'hit its usage limit' : 'stopped with an error'}`)
  }

  orca.panels.handle('tags.colors', async () => parseTagColors(await orca.storage.get(TAG_COLORS_KEY)))

  orca.panels.handle('tags.setColor', (input) => {
    const { tag, color } = fields(input)
    const name = typeof tag === 'string' ? tag.replace(/^#+/, '').trim().toLowerCase() : ''
    if (!name) throw invalid('tag must be a tag name, such as "auth"')
    // `null` or an empty string clears the picked colour: the tag goes back to its colour from its name.
    const clear = color === null || color === ''
    if (!clear && !isTagColor(color)) throw invalid(`color must be one of ${TAG_COLORS.join(', ')}, or null to clear it`)
    return serial(async () => {
      const { [name]: had, ...rest } = parseTagColors(await orca.storage.get(TAG_COLORS_KEY))
      if (clear) {
        // A tag with no picked colour has nothing to clear: no write.
        if (had) await orca.storage.set(TAG_COLORS_KEY, rest)
        return { tag: name, color: null }
      }
      await orca.storage.set(TAG_COLORS_KEY, { ...rest, [name]: color })
      return { tag: name, color }
    })
  })

  // Connected folders: each connected project's to-dos as .md files in a folder of its repo, synced both ways.
  const loadSynced = async (): Promise<Synced> => parseSynced(await readMap(orca.storage, FILES_KEY))
  const loadStatus = async (): Promise<FolderStatuses> => parseFolderStatuses(await orca.storage.get(FOLDER_STATUS_KEY))

  const loadImported = async (): Promise<Record<string, string>> => {
    const value = await readMap(orca.storage, IMPORTED_KEY)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'))
      : {}
  }

  /** The `.md` names in `dir` its `.dandoriignore` does not list, or null when it does not exist. */
  const listFolder = async (dir: string): Promise<string[] | null> => {
    const names = await listMarkdown(dir)
    if (names === null) return null
    const ignored = ignoreList((await Promise.all(IGNORE_FILES.map((file) => readLoose(`${dir}/${file}`)))).join('\n'))
    return names.filter((name) => !ignored(name))
  }

  /** todo.txt (any case) in the folder and at the repo root, with a done.txt beside it, as absolute paths. */
  const todoTxtFiles = async (folder: { root: string; dir: string }): Promise<string[]> => {
    const found: string[] = []
    for (const dir of new Set([folder.dir, folder.root.replace(/[\\/]+$/, '')])) {
      const names = await readdir(dir).catch(() => [])
      const todo = names.find((n) => n.toLowerCase() === 'todo.txt')
      if (!todo) continue
      found.push(`${dir}/${todo}`)
      const done = names.find((n) => n.toLowerCase() === 'done.txt')
      if (done) found.push(`${dir}/${done}`)
    }
    return found
  }

  /**
   * The folder's todo.txt files whose content changed since they were imported, repo-relative, with their task count.
   * `titles`: the lower-case titles of the project's to-dos. A file only the older whole-file hash records (no per-task key) is
   * migrated first, into `imported` and storage: unchanged since, every task counts as imported; changed since, the tasks whose
   * text is already a to-do's title do, and the rest are offered.
   */
  const importsOf = async (
    folder: { root: string; dir: string },
    imported: Record<string, string>,
    titles: ReadonlySet<string>
  ): Promise<{ file: string; tasks: number }[]> => {
    const root = folder.root.replace(/[\\/]+$/, '')
    const list: { file: string; tasks: number }[] = []
    const paths = await todoTxtFiles(folder)
    for (const path of paths) {
      // Never written, so bytes that are not UTF-8 are read as they come.
      const text = await readLoose(path)
      if (text === null) continue
      const tasks = keyedTasks(path, text)
      // A task whose import was cut off: imported when its file landed, else offered again.
      const cut = Object.entries(imported).filter(([key, value]) => key.startsWith(`${path}#`) && value.startsWith(PENDING_IMPORT))
      for (const [key, value] of cut) {
        if (await fileStamp(`${folder.dir}/${value.slice(PENDING_IMPORT.length)}`)) imported[key] = '1'
        else delete imported[key]
      }
      // `todo.sh archive` moves done lines from todo.txt to done.txt: those imported from there are not offered again.
      const from = /(^|\/)done\.txt$/i.test(path) ? paths.find((p) => p.toLowerCase() === `${path.slice(0, path.lastIndexOf('/'))}/todo.txt`.toLowerCase()) : undefined
      let moved = 0
      if (from) {
        const still = new Set(keyedTasks(from, (await readLoose(from)) ?? '').flatMap((k) => k.keys))
        /** Records under `file` of the task the `suffixes` name (`#hash#`), less those `keep` leaves out. */
        const count = (file: string, suffixes: string[], keep: (key: string) => boolean): number =>
          Object.keys(imported).filter((key) => suffixes.some((suffix) => key.startsWith(`${file}${suffix}`)) && keep(key)).length
        for (const { keys } of tasks) {
          if (keys.some((id) => id in imported)) continue
          // Today's and the one an import before 1.2.0 wrote.
          const suffixes = keys.map((id) => id.slice(path.length, id.lastIndexOf('#') + 1))
          if (count(from, suffixes, (k) => !still.has(k)) > count(path, suffixes, () => true)) {
            imported[keys[0]] = '1'
            moved++
          }
        }
      }
      if (cut.length || moved) await writeMap(orca.storage, IMPORTED_KEY, imported)
      if (path in imported && !Object.keys(imported).some((k) => k.startsWith(`${path}#`))) {
        const unchanged = imported[path] === textHash(text)
        const known = tasks.filter((k) => unchanged || titles.has(k.task.title.trim().toLowerCase()))
        if (known.length) {
          for (const k of known) imported[k.keys[0]] = '1'
          await writeMap(orca.storage, IMPORTED_KEY, imported)
        }
      }
      if (imported[path] === textHash(text)) continue
      const fresh = tasks.filter((k) => !k.keys.some((id) => id in imported)).length
      if (fresh) list.push({ file: path.slice(root.length + 1), tasks: fresh })
    }
    return list
  }

  /** The lower-case titles of the to-dos in `project`. */
  const titlesOf = (todos: readonly Todo[], project: string): Set<string> =>
    new Set(todos.filter((t) => t.project?.toLowerCase() === project.toLowerCase()).map((t) => t.title.trim().toLowerCase()))

  /** Whether `path` is a file directly in `dir`. */
  const inDir = (path: string, dir: string): boolean => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/')
  const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

  /** Whether a checkout is its repo's main one, as last read for the poll: it asks every few seconds, and the answer does not change. */
  const primaries = new Map<string, { primary: boolean; at: number }>()
  const PRIMARY_MS = 60_000
  const primaryOf = async (path: string, cached: boolean): Promise<boolean> => {
    const held = primaries.get(path)
    if (cached && held && Date.now() - held.at < PRIMARY_MS) return held.primary
    const primary = await isMainCheckout(path)
    if (primaries.size >= 200 && !primaries.has(path)) primaries.delete(primaries.keys().next().value!)
    primaries.set(path, { primary, at: Date.now() })
    return primary
  }

  /** Local checkouts of the repos open in Orca; a repo's main checkout is marked. */
  const checkouts = async (cached = false): Promise<Checkout[]> => {
    const { workspaces } = await host('list workspaces', orca.host.call('workspace.list'))
    const local = workspaces.filter((w) => w.project && (w.hostId === null || w.hostId === 'local'))
    return Promise.all(local.map(async (w) => ({ project: w.project!, path: w.path, branch: w.branch, primary: await primaryOf(w.path, cached) })))
  }

  let migrated = false
  /** Once: users of the old `storage.mode` files setting, or with files written, get each mapped project connected to its old folder, `LEGACY_TODO_DIR`. */
  const migrate = async (): Promise<void> => {
    if (migrated) return
    if ((await orca.storage.get(MIGRATED_KEY)) !== true) {
      const synced = await loadSynced()
      if ((await orca.settings.get('storage.mode')) === 'files' || Object.keys(synced).length > 0) {
        await orca.storage.set(PROJECTS_KEY, migrateToFolders(await loadProjects(), synced, await checkouts()))
        scheduleFiles()
      }
      await orca.storage.set(MIGRATED_KEY, true)
    }
    migrated = true
  }

  /** Drops a project's file records and folder status; its files stay. */
  const forget = async (key: string): Promise<void> => {
    await writeMap(orca.storage, FILES_KEY, dropSynced(await loadSynced(), key))
    const status = await loadStatus()
    if (!Object.hasOwn(status, key)) return
    delete status[key]
    await orca.storage.set(FOLDER_STATUS_KEY, status)
  }

  /** A renamed project keeps its file records and folder status. */
  const renameRecords = async (from: string, to: string): Promise<void> => {
    await writeMap(orca.storage, FILES_KEY, renameSynced(await loadSynced(), from, to))
    const status = await loadStatus()
    if (!Object.hasOwn(status, from)) return
    status[to] = status[from]
    delete status[from]
    await orca.storage.set(FOLDER_STATUS_KEY, status)
  }

  type Problems = FolderStatus['problems']
  /** A list file as read: its project, text and items. */
  type ListRead = { project: string; text: string; items: ListItem[] }

  /** Each file's stamp as Dandori last read or wrote it, by absolute path: another stamp is an outside change. */
  const known = new Map<string, string>()
  /** Connected folders the poller last found missing. */
  const away = new Set<string>()
  /** Outside changes the poller saw, by path: their stamp (`gone` when the file vanished) and when it first saw it. */
  const settling = new Map<string, { sig: string; at: number }>()
  /** To-dos whose next write goes over a change outside: the person chose their own edit. */
  const forced = new Set<string>()

  /** How a folder's status begins the problem of a file whose write failed. */
  const NOT_WRITTEN = 'could not be written'
  /** Files whose write failed, with the error's code: logged once while they stay so. */
  const blocked = new Map<string, string>()
  /** Lists an address could not be written into: only reading them again writes it. */
  const unaddressed = new Set<string>()
  /** A write failed since the last pass planned its retry. */
  let writeFailures = false
  /** When the poller tries the failed writes again, and the wait that was. */
  let retryAt: number | null = null
  let retryDelay = 0
  const writeFailed = (path: string, what: string, error: unknown): void => {
    // Not by the message: it names the temp file, another each time.
    const code = (error as { code?: string } | null)?.code ?? message(error)
    if (blocked.get(path) !== code) orca.log(`${what}: ${message(error)}`)
    blocked.set(path, code)
    writeFailures = true
  }
  const backOff = (): void => {
    retryDelay = Math.min(retryDelay ? retryDelay * 2 : writeRetry.ms, writeRetry.maxMs)
    retryAt = Date.now() + retryDelay
  }

  /** Writes `path` as Dandori; the poller skips this write unless the file held an outside change not read yet. */
  const writeOwn = async (path: string, text: string): Promise<void> => {
    const before = (await fileStamp(path))?.sig
    await writeAtomic(path, text)
    blocked.delete(path)
    if (before !== known.get(path)) return
    const after = await fileStamp(path)
    if (after) known.set(path, after.sig)
  }

  const loadConflicts = async (): Promise<Record<string, Conflict>> => parseConflicts(await orca.storage.get(CONFLICTS_KEY))

  /** The edit a changed file kept from being written, as a file holds it, with the fields it changed; `prev`: the conflict already kept for it. */
  const conflictOf = (w: FileWrite, prev: Conflict | undefined): Conflict => {
    const { id, ref, title, status, priority, tags, links, description, notes, createdAt, updatedAt, doneAt, parent, wait, doneBy, due, repeat } = w.todo
    const optional = { ...(wait ? { wait } : {}), ...(doneBy ? { doneBy } : {}), ...(due ? { due } : {}), ...(repeat ? { repeat } : {}) }
    const mine: FileTodo = { id, ref, title, status, priority, tags, links, description, notes, createdAt, updatedAt, doneAt, parent, ...optional, ...(w.record.extra ? { extra: w.record.extra } : {}) }
    // Not known (edited before a restart, or a conflict kept without them): every field.
    const mineFields = edited.get(id)
    const fields = !mineFields || (prev && !prev.fields) ? undefined : [...new Set([...(prev?.fields ?? []), ...mineFields.keys()])]
    return { file: w.path, mine, at: prev?.at ?? Date.now(), ...(fields ? { fields } : {}) }
  }

  /** A to-do as its list item holds it; `extra`: its `key:value` tokens. A `created:` token stays as the line has it. */
  const listTodo = (todo: Todo & { parent: string | null }, extra: string | undefined): ListTodo => ({
    ref: todo.ref,
    title: todo.title,
    status: todo.status,
    priority: todo.priority,
    tags: todo.tags,
    links: todo.links,
    extra: extra ?? '',
    description: todo.description,
    notes: todo.notes,
    done: todo.status === 'done' && todo.doneAt ? new Date(dayOf(todo.doneAt)).toISOString().slice(0, 10) : null,
    created: undefined,
    parent: todo.parent
  })

  /** A read's note about a file (a copy saved, a to-do brought back) as a warning of its folder. */
  const keptProblem = (k: { file: string; note: string }): Problems[number] => {
    const at = splitListPath(k.file)
    return { file: baseName(at?.file ?? k.file), error: at ? `${at.key}: ${k.note}` : k.note, level: 'warning' }
  }

  /** After `file` went from `before` to `after`: records of its items whose lines were current take the new ones; one changed outside keeps the old, so a write to it still waits for a read. */
  const relines = (records: Synced, file: string, before: string, after: string): void => {
    for (const [path, rec] of Object.entries(records)) {
      const at = splitListPath(path)
      if (at?.file !== file || !sameLines(rec.lines, itemHash(before, at.key))) continue
      const lines = itemHash(after, at.key)
      if (lines !== null) records[path] = { ...rec, lines }
    }
  }

  /**
   * `synced` with renamed files' records moved along, so a renamed file is not written again under its old name. A
   * folder is read only when a file to write or delete in it is gone or no longer holds its to-do's id.
   */
  const followed = async (synced: Synced, paths: readonly string[]): Promise<Synced> => {
    const dirs = new Set<string>()
    for (const path of paths) {
      const rec = synced[path]
      // A list item is no file of its own: nothing to follow.
      if (!rec || rec.left || splitListPath(path)) continue
      const text = await readText(path).catch(() => undefined)
      if (text !== undefined && !text?.includes(rec.id)) dirs.add(path.slice(0, path.lastIndexOf('/')))
    }
    const files: { path: string; text: string }[] = []
    for (const dir of dirs) {
      for (const name of (await listFolder(dir).catch(() => null)) ?? []) {
        const text = isSkippedFile(name) ? null : await readText(`${dir}/${name}`).catch(() => null)
        if (text !== null) files.push({ path: `${dir}/${name}`, text })
      }
    }
    return followRenames(synced, files)
  }

  /**
   * Patches one list file with its items' writes and removals in a single write. An item changed outside since it was
   * read is read first by `writeFiles`; one gone from the file is never recreated, and one that changed again since
   * that read is a conflict and waits for the next read (unless forced); so do all when the file is gone or no longer
   * a list. Records go into `next`, conflicts into `conflicts`, the text written into `wrote`; returns the items
   * written.
   */
  const writeList = async (
    file: string,
    writes: readonly FileWrite[],
    removes: readonly string[],
    synced: Synced,
    next: Synced,
    conflicts: Record<string, Conflict>,
    wrote: Map<string, string>
  ): Promise<number> => {
    const text = await readText(file)
    // A list that does not read as a whole is not written: an edit added to it would be a second line of its item.
    if (text === null || !isListFile(text) || unclosed(text)) return 0
    const changes: ListChange[] = []
    const done: { id: string; from: string; key: string; record: SyncRecord }[] = []
    for (const w of writes) {
      const { key } = splitListPath(w.path)!
      const todo = listTodo(w.todo, w.record.extra)
      const rec = synced[w.path]
      if (rec?.id === w.todo.id) {
        const lines = itemHash(text, key)
        if (lines === null) {
          // Gone from the list with an edit in Dandori not written yet: added again, as a deleted file is written
          // again. Not when its line is there and does not read.
          if (!edited.has(w.todo.id) || parseList(text).errors.some((e) => e.ref === key)) continue
          changes.push({ kind: 'add', todo })
        } else if (rec.lines !== undefined && !sameLines(rec.lines, lines) && !forced.has(w.todo.id)) {
          conflicts[w.todo.id] = conflictOf(w, conflicts[w.todo.id])
          continue
        } else changes.push({ kind: 'set', key, todo })
      } else changes.push({ kind: 'add', todo })
      done.push({ id: w.todo.id, from: w.path, key: todo.ref, record: w.record })
    }
    /** Items edited outside since Dandori last saw them: they stay, as a changed file does. */
    const stay = new Set<string>()
    for (const path of removes) {
      const { key } = splitListPath(path)!
      const lines = itemHash(text, key)
      if (lines === null) continue
      if (sameLines(synced[path]?.lines, lines)) changes.push({ kind: 'remove', key })
      else stay.add(path)
    }
    if (changes.length) {
      const patched = patchList(text, changes)
      await writeOwn(file, patched)
      wrote.set(file, patched)
      relines(next, file, text, patched)
      for (const d of done) {
        edited.delete(d.id)
        delete next[d.from]
        const lines = itemHash(patched, d.key)
        next[listPath(file, d.key)] = lines === null ? d.record : { ...d.record, lines }
      }
    }
    for (const path of removes) {
      if (stay.has(path)) next[path] = { ...next[path], left: true }
      else delete next[path]
    }
    return done.length
  }

  /** The problems of the list `file` (absolute) holding `text`, as a read reports them: its lines', then its items' (a parent not found is a warning). */
  const listProblems = (file: string, text: string, todos: readonly Todo[]): Problems => {
    const { items, errors } = parseList(text)
    const problems: Problems = errors.map((e) => ({ file, error: e.error, level: e.level, line: e.line, ...(e.ref ? { ref: e.ref } : {}) }))
    for (const item of items) {
      const at = { line: item.start + 1, ...(item.ref ? { ref: item.ref } : {}) }
      const parsed = parseTodoFile(listItemFile(item), baseName(listPath(file, item.key)))
      if (typeof parsed === 'string') {
        problems.push({ file, error: parsed, level: 'error', ...at })
        continue
      }
      if (!item.parent) continue
      const parent = todos.find((t) => t.ref === item.parent)
      const self = item.ref ? todos.find((t) => t.ref === item.ref) : undefined
      const problem = parent && self ? parentProblem(todos, self.id, parent.id) : null
      if (!parent) problems.push({ file, error: `parent ${item.parent} not found`, level: 'warning', ...at })
      else if (problem) problems.push({ file, error: `parent ${item.parent}: ${problem}`, level: 'error', ...at })
    }
    return problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
  }

  /** `problems` (files relative) with the list `file`'s replaced by those of `text`, which Dandori just wrote into it. */
  const withListProblems = (problems: Problems, file: string, text: string, todos: readonly Todo[]): Problems => [
    ...problems.filter((p) => p.file !== baseName(file)),
    ...listProblems(file, text, todos).map((p) => ({ ...p, file: baseName(file) }))
  ]

  /** The fields Dandori edited that the file changed too, to another value: the file wins for those and the conflict names them. */
  const clashFields = (mine: FileTodoView, file: FileTodoView, values: ReadonlyMap<EditField, unknown>): EditField[] =>
    [...values].flatMap(([f, base]) => {
      const [a, b] = [mine[f], file[f]]
      if (sameValue(a, b)) return []
      return base === UNKNOWN || !sameValue(b, base) ? [f] : []
    })

  /** `file` with Dandori's un-written edits over it, except the fields it changed too (a conflict); every field when the edit is not known. */
  const reapplyEdits = (todos: readonly Todo[], file: Todo, mine: FileTodoView, now: number): { todo: Todo; clash: EditField[] } => {
    const values: ReadonlyMap<EditField, unknown> = edited.get(mine.id) ?? new Map(EDIT_FIELDS.map((f): [EditField, unknown] => [f, UNKNOWN]))
    const clash = clashFields(mine, fileView(todos, file), values)
    const keep = [...values.keys()].filter((f) => !clash.includes(f))
    const applied = applyMine(file, mine, now, keep, todos)
    return { todo: keep.includes('parent') ? { ...applied, parentId: mine.parentId } : applied, clash }
  }

  /** Once the merged to-do is stored: the edits its file (`file`) does not hold yet stay noted, until a write lands them. A clash's are in its conflict. */
  const settle = (id: string, mine: FileTodoView, file: FileTodoView, clash: readonly EditField[]): void => {
    const values = edited.get(id)
    if (!values) return
    for (const f of values.keys()) if (clash.includes(f) || sameValue(mine[f], file[f])) values.delete(f)
    if (!values.size) edited.delete(id)
  }

  /** Whether a clean merge drops the older conflict `old`: only when this edit is of one of its fields (or it names none). A read run again after a failure is not. */
  const supersedes = (id: string, old: Conflict | undefined): boolean => !old?.fields || [...(edited.get(id)?.keys() ?? [])].some((f) => old.fields!.includes(f))

  /**
   * Stores what a read made of the list `before`, each to-do the files changed given back the fields edited in Dandori
   * that its file did not change too: the file wins only where both changed the same field, with a conflict. All in one
   * save, so no failure leaves a stored to-do without its edit. `records`: the files read, by path.
   */
  const saveRead = async (before: readonly Todo[], read: Todo[], records: Synced): Promise<Todo[]> => {
    const was = new Map(before.map((t) => [t.id, t]))
    // New to-dos' records go first, so a worker killed before their files get the ids finds these again instead of
    // making a second of each. `ignored`: until then no write deletes a file whose to-do did not get stored.
    // A `gone:` record is of no file, and its to-do may be deleted: it waits for the write of the whole read.
    const fresh = Object.entries(records).filter(([path, rec]) => !isGone(path) && !was.has(rec.id))
    if (fresh.length) {
      await writeMap(orca.storage, FILES_KEY, { ...(await loadSynced()), ...Object.fromEntries(fresh.map(([path, rec]) => [path, { ...rec, ignored: true, unstored: true }])) })
    }
    // With addresses, as they will be stored: a parent is compared by its address.
    const named = withRefs(read, await loadRefs()).todos
    const changed = named.filter((t) => {
      const prev = was.get(t.id)
      return prev !== undefined && edited.has(t.id) && changedFields(prev, t).length > 0
    })
    if (!changed.length) return save(read, undefined, undefined, records)
    const now = Date.now()
    const stored = await loadConflicts()
    const conflicts = { ...stored }
    const reapplied = new Map<string, Todo>()
    const settled: (() => void)[] = []
    for (const t of changed) {
      const prev = was.get(t.id)
      if (!prev) continue
      const mine = fileView(named, prev)
      const inFile = fileView(named, t)
      const { todo, clash } = reapplyEdits(named, t, mine, now)
      reapplied.set(t.id, todo)
      settled.push(() => settle(t.id, mine, inFile, clash))
      const file = Object.keys(records).find((p) => !isGone(p) && records[p].id === t.id)
      if (!file) continue
      if (clash.length) conflicts[t.id] = { file, mine, at: conflicts[t.id]?.at ?? now, fields: clash }
      else if (supersedes(t.id, conflicts[t.id])) delete conflicts[t.id]
    }
    // Stored first: nothing after this may lose an edit the file's version replaces.
    if (JSON.stringify(conflicts) !== JSON.stringify(stored)) await orca.storage.set(CONFLICTS_KEY, conflicts)
    const todos = await save(named.map((t) => reapplied.get(t.id) ?? t), undefined, undefined, records)
    for (const done of settled) done()
    return todos
  }

  /**
   * Writes changed files and deletes stale ones, then each connected folder's status. A file changed outside since
   * Dandori read it is read first, the file winning, then only the fields edited in Dandori that the file did not change
   * too are applied: one changed on both sides keeps the file's value and is a conflict. A file Dandori synced that is
   * missing is never recreated; the next read decides. A to-do without a file is written as before. A file that does
   * not parse is never overwritten. List items are patched into their list, one write per list; a to-do without a file
   * goes into its folder's list file when it has one. Conflicts of deleted to-dos are dropped. `read`: problems a read
   * just found, by lower-case project (else the last ones stay); `only`: one project; `notes`: takes the warnings
   * about copies saved in this pass, by project. Returns the files and items written.
   */
  const writeFiles = async (
    todos: readonly Todo[],
    stored: Synced,
    map: Folders,
    read: ReadonlyMap<string, Problems> = new Map(),
    only?: string,
    notes: Map<string, Problems> = new Map()
  ): Promise<number> => {
    const live = new Set<string>()
    const taken = new Set<string>()
    const gone = new Set<string>()
    /** Projects whose folder links outside its repo. */
    const linkedOut = new Set<string>()
    const listed = new Map<string, string[]>()
    for (const [key, folder] of map) {
      if (only !== undefined && key !== only) continue
      try {
        if (await outsideRepo(folder)) {
          linkedOut.add(key)
          continue
        }
        // Every name, `.dandoriignore`d ones too: a new file must not take one's place.
        const names = await listMarkdown(folder.dir)
        // A folder that held synced files and is gone pauses writes; a new one is created on its first write.
        if (names === null && Object.entries(stored).some(([path, rec]) => !rec.left && rec.project === key && inDir(path, folder.dir))) gone.add(key)
        else live.add(key)
        for (const name of names ?? []) taken.add(`${folder.dir}/${name}`)
        listed.set(key, names ?? [])
      } catch (error) {
        orca.log(`Could not list ${folder.dir}: ${message(error)}`)
      }
    }
    // Read only when a to-do has no file yet: the list file it goes into.
    const lists = new Map<string, string>()
    /** Every file of those folders that is a list. */
    const listFiles = new Set<string>()
    const recordedPath = pathIndex(stored)
    for (const key of live) {
      const folder = map.get(key)!
      if (!todos.some((t) => t.ref && t.project?.toLowerCase() === key && !recordedPath(t.id, folder.dir))) continue
      const names = (listed.get(key) ?? []).filter((name) => !isSkippedFile(name))
      const texts = await inBatches(names, (name) => readText(`${folder.dir}/${name}`).catch(() => null))
      const found = names.filter((_, i) => texts[i] !== null && isListFile(texts[i]!))
      for (const name of found) listFiles.add(`${folder.dir}/${name}`)
      const pick = pickList(found)
      if (pick) lists.set(folder.dir, `${folder.dir}/${pick}`)
    }
    const folders = new Map([...map].filter(([key]) => live.has(key)))
    const first = planWrites(todos, folders, stored, taken, lists, listFiles)
    const synced = await followed(stored, [...first.write.map((w) => w.path), ...first.remove])
    const plan = synced === stored ? first : planWrites(todos, folders, synced, taken, lists, listFiles)
    /** The records as Dandori last read or wrote them, then as the reads below found them. */
    let base: Synced = { ...synced }
    let next: Synced = { ...synced }
    const refused = new Map<string, Problems>()
    const storedConflicts = await loadConflicts()
    const conflicts = { ...storedConflicts }
    let written = 0
    /** To-do files written: what a read found wrong with them is mended. */
    const mended = new Set<string>()
    /** Files not written and not read just now (left, or held by another to-do's text): Refresh reads them first. */
    const unread = new Map<string, string[]>()
    let current = [...todos]
    /** Writes whose file or item changed outside: read first, then only the fields edited in Dandori re-applied. */
    const prepared = new Map<string, FileWrite>()
    /** Paths to read again: their file's text, with the project it belongs to. */
    const reads: { path: string; project: string; text: string }[] = []
    const texts = new Map<string, string | null>()
    for (const w of plan.write) {
      if (forced.has(w.todo.id) || base[w.path]?.id !== w.todo.id) continue
      const at = splitListPath(w.path)
      try {
        const file = at?.file ?? w.path
        if (!texts.has(file)) texts.set(file, await readText(file))
        const text = texts.get(file) ?? null
        if (text === null) continue
        const rec = base[w.path]
        if (at) {
          const item = isListFile(text) ? parseList(text).items.find((i) => i.key === at.key) : undefined
          const lines = item ? itemHash(text, at.key) : null
          // A line gone or unchanged: the write patches it as it is. Without item hashes it is read.
          if (!item || lines === null || sameLines(rec.lines, lines)) continue
          const itemText = listItemFile(item)
          // Too big to store: not read, so it does not fail the save of all; `writeList` sees it changed and leaves it.
          const parsed = parseTodoFile(itemText, baseName(w.path))
          if (typeof parsed !== 'string' && !fitsItem(parsed as unknown as JsonValue)) continue
          reads.push({ path: w.path, project: rec.project, text: itemText })
        } else {
          // A file left behind waits for Refresh to read its edit; a freed one (its text saved) is written over.
          if (rec.left || rec.hash === '' || unchangedFile(w.path, text, rec)) continue
          const parsed = parseTodoFile(text, baseName(w.path))
          if (typeof parsed === 'string' || (parsed.id && parsed.id !== w.todo.id) || !fitsItem(parsed as unknown as JsonValue)) continue
          const hash = fileHash(parsed)
          if (hash === fileHash(w.todo) || hash === rec.hash) {
            // Only its formatting or the lines Dandori does not know changed: those are kept.
            const extra = withoutSetKeys(parsed.extra, w.todo)
            const { extra: _old, ...record } = w.record
            const out = serializeTodo({ ...w.todo, extra })
            prepared.set(w.path, {
              ...w,
              text: out,
              record: { ...record, raw: textHash(out.replace(/\r\n/g, '\n')), ...(extra ? { extra } : {}) }
            })
            continue
          }
          reads.push({ path: w.path, project: rec.project, text })
        }
      } catch (error) {
        orca.log(`Could not read ${w.path}: ${message(error)}`)
      }
    }
    if (reads.length) {
      const now = Date.now()
      // The file wins: it changed outside since Dandori read it, whatever its `updated` says.
      const merged = mergeFiles(current, reads, [], base, now, newId, new Set(), new Set(), new Set(), new Set(reads.map((r) => r.path)))
      base = merged.synced
      // A list item's lines are as its list has them now.
      for (const read of reads) {
        const at = splitListPath(read.path)
        const text = at ? texts.get(at.file) : undefined
        const lines = at && text ? itemHash(text, at.key) : null
        // A line that did not read keeps its old hash, so it is not taken for read and written over.
        if (at && lines !== null && typeof parseTodoFile(read.text, baseName(read.path)) !== 'string') base[read.path] = { ...base[read.path], lines }
      }
      next = { ...base }
      const readAt = new Map(reads.map((r) => [r.path, r]))
      /** Each read to-do as Dandori's edits leave it, with the fields the file changed too (a conflict). */
      const ready = new Map<string, { w: FileWrite; todo: Todo; clash: EditField[] }>()
      const settled: (() => void)[] = []
      for (const w of plan.write) {
        if (!readAt.has(w.path)) continue
        const rec = base[w.path]
        const local = merged.todos.find((t) => t.id === rec?.id)
        if (!rec || !local) continue
        const inFile = fileView(merged.todos, local)
        const { todo, clash } = reapplyEdits(merged.todos, local, w.todo, now)
        ready.set(local.id, { w, todo, clash })
        settled.push(() => settle(local.id, w.todo, inFile, clash))
        if (clash.length) conflicts[local.id] = { file: w.path, mine: w.todo, at: conflicts[local.id]?.at ?? now, fields: clash }
        else if (supersedes(local.id, conflicts[local.id])) delete conflicts[local.id]
      }
      // Stored first: nothing after this may lose an edit the file's version replaces.
      if (JSON.stringify(conflicts) !== JSON.stringify(storedConflicts)) await orca.storage.set(CONFLICTS_KEY, conflicts)
      // Where both changed the same field, Dandori's version is also saved beside the file, before anything is written.
      const clashed = new Set([...ready.values()].filter((r) => r.clash.length).map((r) => r.w.path))
      for (const copy of merged.copies) {
        if (!clashed.has(copy.from)) continue
        try {
          const saved = await saveBeside(copy.path, copy.text)
          const r = [...ready.values()].find((x) => x.w.path === copy.from)!
          const error = `${r.w.todo.ref} changed in Dandori and in this file; the file's ${r.clash.join(', ')} stays, and Dandori's version is saved in ${baseName(saved)}`
          const key = base[copy.from]?.project
          if (key) notes.set(key, [...(notes.get(key) ?? []), keptProblem({ file: copy.from, note: error })])
        } catch (error) {
          orca.log(`Could not save a copy beside ${copy.from}: ${message(error)}`)
        }
      }
      // Stored before the write, so the next pass sees the to-do and its file agree.
      current = await save(merged.todos.map((t) => ready.get(t.id)?.todo ?? t))
      // Only now: a failed save leaves every edit noted.
      for (const done of settled) done()
      for (const todo of current) {
        const r = ready.get(todo.id)
        if (!r) continue
        const view: FileTodoView = fileView(current, todo)
        const file = viewAt(r.w.path, view)
        // Written now, so no `kept`; a list item's `lines` are set by the patch.
        const { kept: _kept, lines: _lines, left: _left, moved: _moved, raw: _raw, extra: old, fields: held, ...rest } = base[r.w.path]
        const list = splitListPath(r.w.path) !== null
        const words = list ? lineWords(old, held, view) : undefined
        const extra = words ? words.extra : withoutSetKeys(old, view)
        const text = list ? '' : serializeTodo({ ...file, extra })
        const raw = texts.get(r.w.path)
        prepared.set(r.w.path, {
          path: r.w.path,
          todo: view,
          text,
          record: {
            ...rest,
            id: view.id,
            hash: fileHash(file),
            ...(extra ? { extra } : {}),
            ...(words?.fields ? { fields: words.fields } : {}),
            ...(list ? {} : { raw: textHash((text || raw || '').replace(/\r\n/g, '\n')) })
          }
        })
      }
    }
    /** List items to write and remove, by list file. */
    const items = new Map<string, { writes: FileWrite[]; removes: string[] }>()
    const itemsOf = (file: string): { writes: FileWrite[]; removes: string[] } => {
      const group = items.get(file) ?? { writes: [], removes: [] }
      items.set(file, group)
      return group
    }
    for (const planned of plan.write) {
      const done = prepared.get(planned.path)
      const w = done ?? planned
      const at = splitListPath(w.path)
      if (at) {
        itemsOf(at.file).writes.push(w)
        continue
      }
      try {
        if (!done) {
          const existing = await readText(w.path)
          const rec = base[w.path]
          // Moved back over the file it left with an edit in it: Refresh reads that edit first.
          if (rec?.left && existing !== null && !unchangedFile(w.path, existing, rec)) continue
          const refusal = writeRefusal(existing, w.todo, rec, w.path)
          if (refusal && !(refusal === 'changed' && forced.has(w.todo.id))) {
            const parsed = existing === null ? null : parseTodoFile(existing, baseName(w.path))
            if (typeof parsed === 'string') {
              refused.set(w.record.project, [...(refused.get(w.record.project) ?? []), { file: baseName(w.path), error: parsed, level: 'error' }])
            } else unread.set(w.record.project, [...(unread.get(w.record.project) ?? []), baseName(w.path)])
            continue
          }
        }
        await writeOwn(w.path, w.text)
        edited.delete(w.todo.id)
        editedAt.delete(w.todo.id)
        next[w.path] = w.record
        mended.add(w.path)
        written++
      } catch (error) {
        writeFailed(w.path, `Could not write ${w.path}`, error)
      }
    }
    for (const path of plan.remove) {
      const at = splitListPath(path)
      if (at) {
        itemsOf(at.file).removes.push(path)
        continue
      }
      try {
        const existing = await readText(path)
        // Edited outside since Dandori last saw it: the file stays, and its record says why.
        if (existing !== null && !unchangedFile(path, existing, synced[path])) {
          next[path] = { ...synced[path], left: true }
          continue
        }
        await removeFile(path)
        blocked.delete(path)
        known.delete(path)
        delete next[path]
      } catch (error) {
        writeFailed(path, `Could not delete ${path}`, error)
      }
    }
    /** List files written, with the text written: their problems are taken again from it. */
    const wrote = new Map<string, string>()
    for (const [file, group] of items) {
      try {
        written += await writeList(file, group.writes, group.removes, base, next, conflicts, wrote)
      } catch (error) {
        writeFailed(file, `Could not write ${file}`, error)
      }
    }
    // Only a clean pass over every folder says nothing is blocked any more.
    if (writeFailures) backOff()
    else if (only === undefined && !unaddressed.size) {
      retryAt = null
      retryDelay = 0
      blocked.clear()
    }
    writeFailures = false
    next = retire(next, base, plan.remove, current)
    await writeMap(orca.storage, FILES_KEY, next)
    for (const id of Object.keys(conflicts)) if (!current.some((t) => t.id === id)) delete conflicts[id]
    if (JSON.stringify(conflicts) !== JSON.stringify(storedConflicts)) await orca.storage.set(CONFLICTS_KEY, conflicts)
    for (const id of edited.keys()) if (!current.some((t) => t.id === id)) edited.delete(id)

    // A to-do back on the file it left with an edit in it: that file is not written until Refresh reads the edit.
    const projectOf = new Map(todos.map((t) => [t.id, t.project?.toLowerCase()]))
    for (const [path, rec] of Object.entries(next)) {
      const folder = map.get(rec.project)
      // A held file is not its to-do's file: Refresh reads it only once it is newer.
      if (splitListPath(path) || !rec.left || isHeld(rec) || !folder || !inDir(path, folder.dir) || projectOf.get(rec.id) !== rec.project) continue
      const existing = await readText(path).catch(() => null)
      if (existing !== null && !unchangedFile(path, existing, rec)) unread.set(rec.project, [...(unread.get(rec.project) ?? []), baseName(path)])
    }

    const before = await loadStatus()
    const imported = await loadImported()
    // No prototype: a project named `__proto__` is a key here, not the object's prototype.
    const status: FolderStatuses = Object.create(null)
    const at = Date.now()
    for (const p of await loadProjects()) {
      if (!isConnected(p)) continue
      const key = p.name.toLowerCase()
      const prev = Object.hasOwn(before, key) ? before[key] : undefined
      if (only !== undefined && key !== only) {
        if (prev) status[key] = prev
        continue
      }
      const folder = map.get(key)
      const outside = linkedOut.has(key)
      // Problems of failed writes and of the link are said again below, while they hold.
      let problems = (read.get(key) ?? prev?.problems ?? []).filter((q) => !q.error.startsWith(NOT_WRITTEN) && q.error !== OUTSIDE)
      // A parent or blocker that cannot be is about the other to-dos: writing the file does not mend it. A warning tells of a saved copy.
      if (folder) problems = problems.filter((q) => q.level !== 'error' || /^(parent|blocked_by) /.test(q.error) || !mended.has(`${folder.dir}/${q.file}`))
      for (const r of refused.get(key) ?? []) if (!problems.some((q) => q.file === r.file)) problems.push(r)
      for (const [file, text] of wrote) if (folder && inDir(file, folder.dir)) problems = withListProblems(problems, file, text, current)
      problems.push(...(notes.get(key) ?? []))
      for (const [path, code] of blocked) {
        if (folder && inDir(path, folder.dir)) problems.push({ file: baseName(path), error: `${NOT_WRITTEN} (${code}); trying again`, level: 'error' })
      }
      if (outside) problems = [{ file: p.folder, error: OUTSIDE, level: 'error' }]
      const imports = folder && !outside ? await importsOf(folder, imported, titlesOf(current, p.name)).catch(() => []) : []
      status[key] = {
        state: !folder ? 'no-repo' : gone.has(key) ? 'no-folder' : 'ok',
        files: folder ? Object.entries(next).filter(([path, rec]) => rec.project === key && inDir(path, folder.dir)).length : (prev?.files ?? 0),
        problems,
        ...(imports.length ? { imports } : {}),
        ...(unread.has(key) ? { unread: unread.get(key) } : {}),
        at
      }
    }
    await orca.storage.set(FOLDER_STATUS_KEY, status)
    return written
  }

  /**
   * Writes the address Dandori gave each list item read without one into its line (the only write to a list without an
   * edit) and keys its record by it. A list changed since it was read waits for the next read. True when any changed.
   */
  const addressLists = async (lists: Map<string, ListRead>, todos: readonly Todo[], synced: Synced): Promise<boolean> => {
    let changed = false
    for (const [file, list] of lists) {
      const changes = list.items.flatMap((item) => {
        const rec = item.ref ? undefined : synced[listPath(file, item.key)]
        const ref = rec && todos.find((t) => t.id === rec.id)?.ref
        return ref ? [{ kind: 'address' as const, key: item.key, ref }] : []
      })
      if (!changes.length) continue
      try {
        if ((await readText(file)) !== list.text) continue
        const text = patchList(list.text, changes)
        await writeOwn(file, text)
        for (const c of changes) {
          synced[listPath(file, c.ref)] = synced[listPath(file, c.key)]
          delete synced[listPath(file, c.key)]
        }
        lists.set(file, { ...list, text, items: parseList(text).items })
        changed = true
      } catch (error) {
        writeFailed(file, `Could not write the addresses into ${file}`, error)
        unaddressed.add(file)
      }
    }
    return changed
  }

  /**
   * Reads the connected folders in `map` (or `only` one) into the list, the files winning where they changed, then
   * writes back; `created`: files Dandori just wrote. A list file's items are read as files at `listPath`; those without an
   * address get theirs written in, then the lists are read again so sub-issues find their parents. A to-do whose address
   * is on a list line that does not read stays as it was; so do all of a list that does not read as a whole, or that is
   * no longer a list.
   */
  const readFolders = async (map: Folders, only?: string, created?: ReadonlySet<string>): Promise<{ summary: RefreshSummary; written: number }> => {
    const plain: { path: string; project: string; text: string }[] = []
    const lists = new Map<string, ListRead>()
    const before = await loadSynced()
    /** Files read as lists before: they hold item records. */
    const wereLists = new Set(Object.keys(before).flatMap((path) => splitListPath(path)?.file ?? []))
    /** List files whose missing items all stay. */
    const held = new Set<string>()
    /** Items whose address is on a line that does not read: they stay. */
    const protect = new Set<string>()
    /** Files `.dandoriignore` names: not read, and their to-dos stay. */
    const ignored = new Set<string>()
    const dirs: string[] = []
    const errors: RefreshSummary['errors'] = []
    /** Problems of files that are not read as lists, and of lists' lines; `file` absolute until the status takes them. */
    const problems: Problems = []
    /** The repo config's problems, already relative to the repo. */
    const configProblems = new Map<string, Problems>()
    let refs = await loadRefs()
    let refsChanged = false
    for (const [key, folder] of map) {
      if (only !== undefined && key !== only) continue
      const root = folder.root.replace(/[\\/]+$/, '')
      // An unreadable config is skipped this round, never read past to the old one.
      const found = await readConfig(root).catch((error: { file: string }) => {
        configProblems.set(key, [{ file: error.file, error: 'cannot be read', level: 'error' }])
        return null
      })
      if (found !== null) {
        const config = parseConfig(found.text, found.file)
        if ('error' in config) configProblems.set(key, [{ file: found.file, error: config.error, level: 'error' }])
        else if (config.prefix) {
          const applied = setPrefix(refs, folder.name, config.prefix, (await loadProjects()).map((p) => p.name), await load())
          if ('error' in applied) configProblems.set(key, [{ file: found.file, error: applied.error, level: 'error' }])
          else if (applied !== refs) {
            refs = applied
            refsChanged = true
          }
        }
      }
      try {
        // Its status says so (`writeFiles`); not being in `dirs`, its to-dos stay.
        if (await outsideRepo(folder)) continue
        const names = await listFolder(folder.dir)
        // A missing folder is skipped, never read as every file deleted.
        if (names === null) continue
        for (const name of (await listMarkdown(folder.dir)) ?? []) if (!names.includes(name)) ignored.add(`${folder.dir}/${name}`)
        const read = new Set<string>()
        const paths = names.filter((name) => !isSkippedFile(name)).map((name) => `${folder.dir}/${name}`)
        const loadedFiles = await inBatches(paths, async (path) => {
          let stamp: Awaited<ReturnType<typeof fileStamp>> | undefined
          try {
            // Stamped before reading: a change during the read shows as another stamp.
            stamp = await fileStamp(path)
            return { path, stamp, text: await readText(path) }
          } catch (error) {
            return { path, stamp, error }
          }
        })
        for (const file of loadedFiles) {
          const { path, stamp } = file
          if ('error' in file) {
            const error = file.error
            if ((error as { code?: string } | null)?.code === UNREADABLE) {
              // Nothing of it is written or deleted, and its to-dos stay, as an ignored file's do.
              read.add(path)
              if (stamp) known.set(path, stamp.sig)
              ignored.add(path)
              problems.push({ file: path, error: `cannot be read (${message(error)})`, level: 'error' })
            } else {
              // One file locked or denied: the others are read, and its to-dos stay.
              protect.add(path)
              held.add(path)
              problems.push({ file: path, error: `cannot be read (${message(error)})`, level: 'error' })
            }
            continue
          }
          const { text } = file
          if (text === null) continue
          read.add(path)
          if (stamp) known.set(path, stamp.sig)
          if (!isListFile(text) && wereLists.has(path)) {
            // Not read as one to-do: its items stay until it is a list again.
            held.add(path)
            problems.push({ file: path, error: 'no longer a list file', level: 'error', line: 1 })
            continue
          }
          if (!isListFile(text)) {
            plain.push({ path, project: folder.name, text })
            continue
          }
          const parsed = parseList(text)
          lists.set(path, { project: folder.name, text, items: parsed.items })
          for (const e of parsed.errors) {
            if (e.level === 'error') errors.push({ file: path, error: `line ${e.line}: ${e.error}` })
            if (e.level === 'error' && e.ref) protect.add(listPath(path, e.ref))
          }
          if (!parsed.items.length && parsed.errors.some((e) => e.level === 'error' && !e.ref)) held.add(path)
        }
        for (const path of known.keys()) if (inDir(path, folder.dir) && !read.has(path)) known.delete(path)
        dirs.push(folder.dir)
      } catch (error) {
        errors.push({ file: folder.dir, error: message(error) })
      }
    }
    if (refsChanged) await orca.storage.set(REFS_KEY, refs)
    /** Files and list items whose to-do is too big to store: not read, so one does not fail the save of all; their to-dos stay. */
    const tooBig = new Set<string>()
    const files = (): { path: string; project: string; text: string }[] =>
      [
        ...plain,
        ...[...lists].flatMap(([file, list]) => list.items.map((item) => ({ path: listPath(file, item.key), project: list.project, text: listItemFile(item) })))
      ].filter((f) => !tooBig.has(f.path))
    const now = Date.now()
    const loaded = await load()
    // A file changed outside while its to-do has an edit not yet written merges as before a write: the file first, then
    // the edited fields it did not change (below), so which of the read and the write comes first changes nothing.
    const pending = new Set(
      plain.flatMap((f) => {
        const rec = before[f.path]
        if (!rec || rec.left || !edited.has(rec.id) || unchangedFile(f.path, f.text, rec)) return []
        // Another to-do's text is not this one's edit: it is saved in a copy, as below.
        const parsed = parseTodoFile(f.text, baseName(f.path))
        return typeof parsed === 'string' || (parsed.id && parsed.id !== rec.id) ? [] : [f.path]
      })
    )
    let merged = mergeFiles(loaded, files(), dirs, before, now, newId, created, held, protect, pending, ignored)
    const big = new Set(merged.todos.filter((t) => !fitsItem(t as unknown as JsonValue)).map((t) => t.id))
    if (big.size) {
      const read = new Set(files().map((f) => f.path))
      for (const [path, rec] of Object.entries(merged.synced)) {
        if (!big.has(rec.id) || !read.has(path)) continue
        tooBig.add(path)
        protect.add(path)
        pending.delete(path)
      }
      merged = mergeFiles(loaded, files(), dirs, before, now, newId, created, held, protect, pending, ignored)
    }
    for (const path of pending) {
      const local = merged.todos.find((t) => t.id === before[path].id)
      const prev = loaded.find((t) => t.id === before[path].id)
      if (!local || !prev) continue
      const at = merged.copies.findIndex((c) => c.from === path)
      // No copy: nothing of Dandori's was replaced (a moved to-do's file is not read), and its note stays.
      if (at < 0) continue
      const { clash } = reapplyEdits(merged.todos, local, fileView(merged.todos, prev), now)
      const copy = baseName(merged.copies[at].path)
      const note = merged.summary.kept?.findIndex((k) => k.file === path && k.note.includes(copy)) ?? -1
      // Only a field changed on both sides loses Dandori's value: without one there is nothing to save or to say.
      if (!clash.length) {
        merged.copies.splice(at, 1)
        if (note >= 0) merged.summary.kept!.splice(note, 1)
      } else if (note >= 0) {
        merged.summary.kept![note].note = `${prev.ref} changed in Dandori and in this file; the file's ${clash.join(', ')} stays, and Dandori's version is saved in ${copy}`
      }
    }
    // Saved first: if a copy cannot be written, the refresh fails and no text is replaced.
    const saveCopies = async ({ copies, summary }: ReturnType<typeof mergeFiles>): Promise<NonNullable<RefreshSummary['kept']>> => {
      for (const copy of copies) {
        const saved = await saveBeside(copy.path, copy.text)
        if (saved === copy.path) continue
        for (const k of summary.kept ?? []) if (k.file === copy.from) k.note = k.note.replace(baseName(copy.path), baseName(saved))
      }
      return summary.kept ?? []
    }
    const kept = await saveCopies(merged)
    // The write below lands the edits this keeps.
    let todos = await saveRead(loaded, merged.todos, merged.synced)
    let synced = merged.synced
    let found = merged.summary.errors
    if (await addressLists(lists, todos, synced)) {
      const again = mergeFiles(todos, files(), dirs, synced, now, newId, created, held, protect, new Set(), ignored)
      for (const k of await saveCopies(again)) if (!kept.some((q) => q.file === k.file && q.note === k.note)) kept.push(k)
      todos = await saveRead(todos, again.todos, again.synced)
      synced = again.synced
      found = again.summary.errors
    }
    // Not read: the folders', list lines', and files that are no longer lists (the only problems so far).
    const notRead: RefreshSummary['errors'] = [...errors, ...problems.map((p) => ({ file: p.file, error: p.line === undefined ? p.error : `line ${p.line}: ${p.error}` }))]
    for (const [file, list] of lists) {
      for (const item of list.items) {
        const path = listPath(file, item.key)
        const lines = itemHash(list.text, item.key)
        // As before a write: a line that did not read keeps its old hash.
        if (synced[path] && !tooBig.has(path) && lines !== null && typeof parseTodoFile(listItemFile(item), baseName(path)) !== 'string') synced[path] = { ...synced[path], lines }
      }
      // From the text as it is now: with the addresses Dandori just wrote in.
      problems.push(...listProblems(file, list.text, todos))
    }
    // A list item's problem is its list's (above); a parent no to-do has is a warning there: the item reads without it.
    for (const e of found) {
      if (!lists.has(e.file)) problems.push({ file: e.file, error: e.error, level: 'error', ...(e.tasks ? { tasks: e.tasks } : {}) })
      if (!lists.has(e.file) || !/^\S+: parent \S+: no to-do has that address$/.test(e.error)) notRead.push(e)
    }
    for (const path of tooBig) {
      const file = splitListPath(path)?.file ?? path
      const error = 'too big to store (at most 256 KB a to-do), so it was not read; shorten it'
      notRead.push({ file, error })
      problems.push({ file, error, level: 'error' })
    }
    const byProject = new Map<string, Problems>()
    for (const [key, folder] of map) {
      if (!dirs.includes(folder.dir)) continue
      byProject.set(key, problems.filter((p) => inDir(p.file, folder.dir)).map((p) => ({ ...p, file: baseName(p.file) })))
    }
    for (const [key] of map) byProject.set(key, [...(byProject.get(key) ?? []), ...(configProblems.get(key) ?? [])])
    for (const [key, folder] of map) {
      if (!byProject.has(key)) continue
      // What a read saved or left beside a file is said here too: an automatic read has no message of its own.
      const said = [...byProject.get(key)!, ...kept.filter((k) => inDir(splitListPath(k.file)?.file ?? k.file, folder.dir)).map(keptProblem)]
      if (only === undefined || key === only) {
        // So is what the write just before this read saved: its status is replaced by this one.
        for (const p of flushed.get(key) ?? []) if (!said.some((q) => q.file === p.file && q.error === p.error)) said.push(p)
        flushed.delete(key)
      }
      byProject.set(key, said)
    }
    const written = await writeFiles(todos, synced, map, byProject, only)
    return { summary: { ...merged.summary, errors: notRead, ...(kept.length ? { kept } : {}) }, written }
  }

  /** By project, the warnings about saved copies of the writes `flush` made, until the read that follows says them again. */
  const flushed = new Map<string, Problems>()

  let pollError = ''
  /** Folders the poller found linking outside their repo. */
  const flagged = new Set<string>()
  /** Reads each connected folder with files changed outside once they have been still for STABLE_MS; the delay to the next look, null when nothing is connected. Runs inside `serial`. */
  const poll = async (): Promise<number | null> => {
    await finishRename()
    const projects = await loadProjects()
    if (!projects.some(isConnected)) return null
    const map = resolveFolders(projects, await checkouts(true))
    const now = Date.now()
    let next = folderPoll.ms
    let failed = ''
    /** An outside change is still being written. */
    let waiting = false
    // Of an earlier change, with no read after it: the next read replaces them, as any warning.
    flushed.clear()
    for (const [key, folder] of map) {
      try {
        if (await outsideRepo(folder)) {
          // Read once, which says so in its status.
          if (!flagged.has(folder.dir)) {
            flagged.add(folder.dir)
            await readFolders(map, key)
          }
          continue
        }
        flagged.delete(folder.dir)
        const names = await listFolder(folder.dir)
        if (names === null) {
          // Gone since the last look (deleted, or another branch): the status says so, instead of still 'synced'.
          if (!away.has(folder.dir)) {
            // Forgotten, so every file is looked at again when it is back.
            for (const path of [...known.keys()]) if (inDir(path, folder.dir)) known.delete(path)
            await writePass()
            away.add(folder.dir)
          }
          continue
        }
        // Back: what changed in Dandori while it was away is written now, after what changed in the files is read.
        const back = away.delete(folder.dir)
        const changes: { path: string; sig: string; mtime: number }[] = []
        const present = new Set<string>()
        const paths = names.filter((name) => !isSkippedFile(name)).map((name) => `${folder.dir}/${name}`)
        // One that cannot be looked at is still there.
        const stamps = await inBatches(paths, async (path) => ({ path, stamp: await fileStamp(path).catch(() => undefined) }))
        for (const { path, stamp } of stamps) {
          if (stamp === undefined) present.add(path)
          if (!stamp) continue
          present.add(path)
          if (known.get(path) !== stamp.sig) changes.push({ path, ...stamp })
          else settling.delete(path)
        }
        for (const path of known.keys()) if (inDir(path, folder.dir) && !present.has(path)) changes.push({ path, sig: 'gone', mtime: now })
        if (!changes.length) {
          if (back) await writePass()
          continue
        }
        // Still since its mtime, or since the poller first saw it as it is: a file being written is not read half done.
        let wait = 0
        for (const c of changes) {
          const seen = settling.get(c.path)
          const since = seen?.sig === c.sig ? seen.at : now
          settling.set(c.path, { sig: c.sig, at: since })
          wait = Math.max(wait, Math.min(since, c.mtime) + STABLE_MS - now)
        }
        if (wait > 0) {
          waiting = true
          next = Math.min(next, wait)
          continue
        }
        for (const c of changes) settling.delete(c.path)
        // Pending edits land first: one over an outside change becomes a conflict instead of being lost.
        await flush()
        await readFolders(map, key)
      } catch (error) {
        failed = `${folder.dir}: ${message(error)}`
      }
    }
    // A failed write is tried again by a fresh pass, which reads what changed outside first; never the rename alone.
    if (polling && !waiting && retryAt !== null && Date.now() >= retryAt) {
      retryAt = null
      try {
        if (unaddressed.size) {
          unaddressed.clear()
          await readFolders(map)
        } else await writePass()
      } catch (error) {
        backOff()
        failed = `trying a write again: ${message(error)}`
      }
    }
    if (failed && failed !== pollError) orca.log(`Could not read a connected folder: ${failed}`)
    pollError = failed
    return next
  }

  let pollTimer: number | undefined
  let polling = true
  /** Looks at the connected folders after `delay`, then again until none is connected. */
  function startPoll(delay = folderPoll.ms): void {
    if (!polling || pollTimer !== undefined) return
    pollTimer = setTimeout(() => {
      serial(poll).then(
        (next) => {
          pollTimer = undefined
          if (next !== null) startPoll(next)
        },
        (error: unknown) => {
          pollTimer = undefined
          const failed = message(error)
          if (failed !== pollError) orca.log(`Could not look at the connected folders: ${failed}`)
          pollError = failed
          startPoll()
        }
      )
    }, delay)
  }
  stopPoll = () => {
    polling = false
    clearTimeout(pollTimer)
    pollTimer = undefined
  }

  /** One write pass over every connected folder; runs inside `serial`. `said`: takes the warnings about the copies it saved, by project. */
  const writePass = async (said: Map<string, Problems> = new Map()): Promise<void> => {
    await finishRename()
    await migrate()
    const projects = await loadProjects()
    if (!projects.some(isConnected)) return
    const map = resolveFolders(projects, await checkouts())
    // Another worktree's folder than the one last synced: its files are read first, or each to-do would get a second file.
    const synced = Object.entries(await loadSynced()).filter(([path]) => !isGone(path))
    for (const [key, folder] of map) {
      const elsewhere = synced.some(([path, rec]) => rec.project === key && !inDir(path, folder.dir))
      if (!elsewhere || synced.some(([path]) => inDir(path, folder.dir))) continue
      if ((await listMarkdown(folder.dir).catch(() => null))?.length) {
        const { summary } = await readFolders(map, key)
        if (summary.kept) said.set(key, [...(said.get(key) ?? []), ...summary.kept.map(keptProblem)])
      }
    }
    const notes = new Map<string, Problems>()
    await writeFiles(await load(), await loadSynced(), map, undefined, undefined, notes)
    for (const [key, list] of notes) said.set(key, [...(said.get(key) ?? []), ...list])
  }

  const syncFiles = (): Promise<void> =>
    serial(writePass).catch((error: unknown) => orca.log(`Could not write the to-do files: ${message(error)}`))

  let filesTimer: number | undefined
  let filesStopped = false
  function scheduleFiles(): void {
    if (filesStopped) return
    clearTimeout(filesTimer)
    filesTimer = setTimeout(() => {
      filesTimer = undefined
      if (!filesStopped) void syncFiles()
    }, filesDebounce.ms)
  }
  stopFiles = async () => {
    filesStopped = true
    const pending = filesTimer !== undefined
    clearTimeout(filesTimer)
    filesTimer = undefined
    if (pending) await syncFiles()
    else await queue
  }
  /** Writes pending changes now, inside `serial`, so they land before a folder changes. */
  const flush = async (): Promise<void> => {
    if (filesTimer === undefined) return
    clearTimeout(filesTimer)
    filesTimer = undefined
    await writePass(flushed).catch((error: unknown) => orca.log(`Could not write the to-do files: ${message(error)}`))
  }

  /** Its synced path when its project is connected: the one it was synced as (a list item's `file#key`), else the `<REF>.md` it gets. */
  const syncedPathOf = async (todo: Todo): Promise<string | undefined> => {
    const project = todo.project && todo.ref ? findProject(await loadProjects(), todo.project) : undefined
    if (!project || !isConnected(project)) return undefined
    const folder = resolveFolders([project], await checkouts().catch(() => [])).get(project.name.toLowerCase())
    return folder ? (pathOf(await loadSynced(), todo.id, folder.dir) ?? todoPath(folder.dir, todo.ref)) : undefined
  }

  /** Its file: a list item's is its list file. */
  const fileOf = async (todo: Todo): Promise<string | undefined> => {
    const path = await syncedPathOf(todo)
    return path && (splitListPath(path)?.file ?? path)
  }

  /** Reads every connected folder, or only `project`'s, into the list. */
  const refreshFiles = (project?: string): Promise<{ summary: RefreshSummary; map: Folders }> =>
    serial(async () => {
      await finishRename()
      await migrate()
      const projects = await loadProjects()
      if (!projects.some(isConnected)) throw invalid('No project is connected to a folder: connect one in Manage projects')
      const target = project === undefined ? undefined : findProject(projects, project)
      if (project !== undefined && !target) throw invalid(`no project named ${project}; see projects.list`)
      if (target && !isConnected(target)) throw invalid(`${target.name} is not connected to a folder`)
      const map = resolveFolders(projects, await checkouts())
      const { summary } = await readFolders(map, target?.name.toLowerCase())
      return { summary, map }
    })

  // `project` reads only that project's folder.
  orca.panels.handle('todos.refresh', async (input) => {
    const { project } = fields(input)
    const name = typeof project === 'string' ? project.trim() : undefined
    if (project !== undefined && !name) throw invalid('project must be a project name from projects.list')
    return (await refreshFiles(name)).summary
  })
  orca.commands.register('dandori.refresh', async () => {
    const { summary, map } = await refreshFiles()
    const { added, updated, removed, errors } = summary
    const groups = new Map<string, string[]>()
    for (const e of errors) {
      const folder = [...map.values()].find((f) => e.file === f.dir || inDir(e.file, f.dir))
      const name = folder?.name ?? 'other'
      groups.set(name, [...(groups.get(name) ?? []), `${folder ? baseName(e.file) : e.file} (${e.error})`])
    }
    const failed = errors.length ? `; ${errors.length} file(s) not read: ${[...groups].map(([name, list]) => `${name}: ${list.join(', ')}`).join('; ')}` : ''
    const stayed = (summary.kept ?? []).map((k) => `; ${baseName(k.file)}: ${k.note}`).join('')
    return `Dandori: ${added} added, ${updated} updated, ${removed} removed${failed}${stayed}`
  })

  // Writes one new .md per task of a listed todo.txt into the project's folder, never touching the .txt, then reads the folder.
  orca.panels.handle('projects.importTodoTxt', (input) =>
    serial(async () => {
      await finishRename()
      await migrate()
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
      const { file } = fields(input)
      if (typeof file !== 'string' || !file.trim()) throw invalid('file must be a todo.txt from the project status imports')
      const key = project.name.toLowerCase()
      const map = resolveFolders(projects, await checkouts())
      const folder = map.get(key)
      if (!folder) throw invalid(`${project.repo} is not open on this computer in Orca`)
      if (await outsideRepo(folder)) throw invalid(`${project.folder} ${OUTSIDE}`)
      const imported = await loadImported()
      if (!(await importsOf(folder, imported, titlesOf(await load(), project.name))).some((i) => i.file === file.trim())) throw invalid(`${file.trim()} is not a todo.txt to import; see projects.list`)
      await flush()
      const path = `${folder.root.replace(/[\\/]+$/, '')}/${file.trim()}`
      const text = (await readLoose(path)) ?? ''
      const allDone = /(^|\/)done\.txt$/i.test(path)
      const taken = new Set((await readdir(folder.dir).catch(() => [])).map((n) => n.toLowerCase()))
      const now = Date.now()
      const created = new Set<string>()
      const recorded = { ...imported }
      for (const { keys, task } of keyedTasks(path, text)) {
        if (keys.some((id) => id in recorded)) continue
        const base = kebabName(task.title)
        let name = `${base}.md`
        for (let n = 2; taken.has(name); n++) name = `${base}-${n}.md`
        taken.add(name)
        const done = allDone || task.status === 'done'
        const todo = {
          ...task,
          id: '',
          ref: '',
          status: done ? ('done' as const) : task.status,
          description: '',
          notes: `Source: ${file.trim()}`,
          createdAt: task.createdAt || now,
          updatedAt: now,
          doneAt: done ? (task.doneAt ?? now) : null
        }
        const taskKey = keys[0]
        // Noted before the file is written: a worker killed between the two does not import the task twice.
        recorded[taskKey] = `${PENDING_IMPORT}${name}`
        await writeMap(orca.storage, IMPORTED_KEY, recorded)
        await ensureFile(`${folder.dir}/${name}`, serializeTodo(todo))
        created.add(`${folder.dir}/${name}`)
        // Recorded as each file lands, so a failure later in the file leaves this task imported.
        recorded[taskKey] = '1'
      }
      await writeMap(orca.storage, IMPORTED_KEY, { ...recorded, [path]: textHash(text) })
      const { summary, written } = await readFolders(map, key, created)
      return { project: (await infos([project], await load()))[0], read: summary, written }
    }).then(projectFound)
  )

  // Takes a to-do out of its list file into `<REF>.md` with the same fields; refused for a to-do not in a list.
  orca.panels.handle('todos.moveToFile', (input) => {
    const id = idOf(input)
    return serial(async () => {
      await flush()
      const todos = await load()
      const todo = todos.find((t) => t.id === id)
      if (!todo) throw invalid(`no to-do with id ${id}`)
      const synced = await loadSynced()
      const path = Object.keys(synced).find((p) => synced[p].id === id && !isGone(p) && splitListPath(p) !== null)
      const at = path === undefined ? null : splitListPath(path)
      if (path === undefined || !at) throw invalid(`${todo.ref} is not in a list file`)
      const rec = synced[path]
      const owner = [...resolveFolders(await loadProjects(), await checkouts()).values()].find((folder) => inDir(at.file, folder.dir))
      if (owner && (await outsideRepo(owner))) throw invalid(`${baseName(at.file)} ${OUTSIDE}`)
      const text = await readText(at.file, owner?.root)
      const lines = text === null ? null : itemHash(text, at.key)
      if (text === null || lines === null || (rec.lines !== undefined && !sameLines(rec.lines, lines))) {
        throw invalid(`${todo.ref} changed in ${baseName(at.file)} since it was read; use More › Reload from files first`)
      }
      const dir = at.file.slice(0, at.file.lastIndexOf('/'))
      // Compared without case: Windows and macOS take `gen-2.md` and `GEN-2.md` for one file.
      const taken = new Set([...((await listMarkdown(dir)) ?? []).map((name) => `${dir}/${name}`), ...Object.keys(synced)].map((path) => path.toLowerCase()))
      const base = todoPath(dir, todo.ref).slice(0, -3)
      let file = `${base}.md`
      for (let n = 2; taken.has(file.toLowerCase()); n++) file = `${base}-${n}.md`
      const view = fileView(todos, todo)
      // A word of the line must not stand beside the field the file writes, nor bring back a value cleared in Dandori.
      const extra = ownFileWords(rec.extra, rec.fields, view)
      const written = serializeTodo({ ...view, extra })
      await writeOwn(file, written)
      const patched = patchList(text, [{ kind: 'remove', key: at.key }])
      await writeOwn(at.file, patched)
      const next = { ...synced }
      delete next[path]
      relines(next, at.file, text, patched)
      const { lines: _lines, kept: _kept, left: _left, extra: _extra, fields: _fields, ...record } = rec
      next[file] = { ...record, hash: fileHash(view), raw: textHash(written.replace(/\r\n/g, '\n')), ...(extra ? { extra } : {}) }
      await writeMap(orca.storage, FILES_KEY, next)
      const status = await loadStatus()
      if (Object.hasOwn(status, rec.project)) {
        status[rec.project] = { ...status[rec.project], problems: withListProblems(status[rec.project].problems, at.file, patched, todos) }
        await orca.storage.set(FOLDER_STATUS_KEY, status)
      }
      return { file }
    })
  })

  // Opts a file the project status reports as holding tasks in as a list file (`dandori: list` in its front matter), then reads the folder.
  orca.panels.handle('projects.makeList', (input) =>
    serial(async () => {
      await finishRename()
      await migrate()
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
      const { file } = fields(input)
      if (typeof file !== 'string' || !file.trim()) throw invalid('file must be a file the project status reports as holding tasks')
      const name = file.trim()
      const key = project.name.toLowerCase()
      const status = await loadStatus()
      const own = Object.hasOwn(status, key) ? status[key] : undefined
      if (!own?.problems.some((p) => p.file === name && p.tasks)) {
        throw invalid(`${name} is not a file holding tasks; see projects.list`)
      }
      const map = resolveFolders(projects, await checkouts())
      const folder = map.get(key)
      if (!folder) throw invalid(`${project.repo} is not open on this computer in Orca`)
      if (await outsideRepo(folder)) throw invalid(`${project.folder} ${OUTSIDE}`)
      await flush()
      const path = `${folder.dir}/${name}`
      const text = await readText(path)
      if (text === null) throw invalid(`${name} is gone from ${project.folder}; use More › Reload from files first`)
      if (!isListFile(text)) await writeOwn(path, markList(text))
      const { summary, written } = await readFolders(map, key)
      return { project: (await infos([project], await load()))[0], read: summary, written }
    })
  )

  // `ref` such as "WEB-12" (any case) or `id` (an id or address, as in the other to-do requests); `file` is its path when its
  // project is connected to a folder, a list item's list file with `list: true`.
  shared('todos.get', async (input) => {
    const { ref, id } = fields(input)
    if (typeof ref !== 'string' && typeof id !== 'string') throw invalid('pass ref (such as "WEB-12") or id')
    const todos = await readList()
    const { moved } = await loadRefs()
    const todo = typeof ref === 'string' ? findByRef(todos, ref, { moved }) : typeof id === 'string' ? byIdOrRef(todos, id, moved) : undefined
    if (!todo) throw invalid(typeof ref === 'string' ? `no to-do with ref ${ref}` : `no to-do with id ${id}`)
    const path = await syncedPathOf(todo)
    const list = path === undefined ? null : splitListPath(path)
    const parent = parentOf(todos, todo)
    const family = {
      parent: parent ? { id: parent.id, ref: parent.ref, title: parent.title } : null,
      children: childrenOf(todos, todo.id).map((c) => ({ id: c.id, ref: c.ref, title: c.title, status: c.status })),
      checklist: checklistItems(todo.description)
    }
    return path ? { ...todo, ...family, file: list?.file ?? path, ...(list ? { list: true } : {}) } : { ...todo, ...family }
  })

  type Running = {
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
  /** Agents with a terminal in every workspace, and the ids of the workspaces whose list failed (they add no agent). */
  const listAgents = async (): Promise<{ agents: Running[]; failed: string[] }> => {
    const failed: string[] = []
    const found = await Promise.all(
      (await workspaces()).map(async (w) => {
        const listed = await orca.host.call('agents.list', { workspaceId: w.id }).catch(() => null)
        if (!listed) {
          failed.push(w.id)
          return []
        }
        return listed.agents.flatMap((a): Running[] =>
          a.terminalId
            ? [{ terminalId: a.terminalId, agent: a.agent, title: a.title, state: a.state, workspaceId: w.id, workspace: w.name, branch: w.branch, sessionId: a.sessionId ?? null, stateStartedAt: a.stateStartedAt, repo: w.project, task: a.task?.title ?? null }]
            : []
        )
      })
    )
    return { agents: found.flat(), failed }
  }
  /** Agents with a terminal in every workspace; a workspace that cannot be listed is skipped. */
  const runningAgents = async (): Promise<Running[]> => (await listAgents()).agents

  orca.panels.handle('agents.running', async () => (await runningAgents()).map(({ sessionId: _, stateStartedAt: __, repo: ___, task: ____, ...agent }) => agent))
  // Agents now's reconcile: a session is gone only when its workspace was listed; a failed list must drop nothing.
  orca.panels.handle('agents.live', async () => {
    const { agents, failed } = await listAgents()
    // An agent listed before and gone now is forgotten. One never listed stays: forgotten, each of its events would post.
    const alive = new Set(agents.map((a) => a.terminalId))
    for (const [terminalId, seen] of looseStates) {
      if (alive.has(terminalId)) seen.listed = true
      else if (seen.listed && !failed.length) {
        looseStates.delete(terminalId)
        quiet.delete(terminalId)
      }
    }
    // Since when each working agent has worked (Agents now, ui/working.ts): read, never stored.
    // Reversed so the newest start wins where a terminal has two rows.
    const working = Object.fromEntries(agents.filter((a) => a.state === 'working').reverse().map((a) => [a.terminalId, a.stateStartedAt]))
    // Each agent, for "Not on a to-do" (ui/loose.ts): read, never stored.
    const rows = agents.map(({ task, title, stateStartedAt: since, ...a }) => ({ ...a, title: agentTitle(task, title, a.agent, a.workspace), since }))
    return { terminals: agents.map((a) => a.terminalId), failed, working, agents: rows }
  })

  /** The agents of one terminal, the one "Not on a to-do" would show first. Orca can leave an older row on it. */
  const rowsIn = async (input: unknown): Promise<Running[]> => {
    const terminalId = textOf(input, 'terminalId', 'a terminal id from agents.running')
    const rows = (await runningAgents())
      .filter((a) => a.terminalId === terminalId)
      .map((a) => ({ ...a, since: a.stateStartedAt }))
      .sort(agentOrder)
    if (!rows.length) throw invalid(`no agent runs in terminal ${terminalId}`)
    return rows
  }
  const runningIn = async (input: unknown): Promise<Running> => (await rowsIn(input))[0]

  // A to-do for an agent already at work, linked to it: nothing is launched or typed. One already linked is answered instead.
  orca.panels.handle('agents.toTodo', async (input) => {
    const rows = await rowsIn(input)
    let created = false
    const todo = await changeOne(async (todos) => {
      // In the write queue: a rename asked for meanwhile is already applied, so the old name is not brought back.
      const projects = await loadProjects()
      const held = linkedSessions(todos)
      // As the panel: a row whose session a to-do has is passed over.
      const agent = rows.find((a) => a.sessionId === null || !held.some((s) => s.sessionId === a.sessionId)) ?? rows[0]
      const { terminalId, sessionId } = agent
      const linked = todos.find((t) => linkedSessions([t]).some((s) => s.terminalId === terminalId || (sessionId !== null && s.sessionId === sessionId)))
      if (linked) return { todos, result: linked }
      const now = Date.now()
      // The title is set as it is, not read as quick-add text: a terminal title is not the user's `#tag` or `due:`.
      const added = addTodo(todos, 'agent', now, newId(), agentProject(agent.repo, projects, todos), 'doing')!
      added.title = agentTitle(agent.task, agent.title, agent.agent, agent.workspace)
      const made = linkSession(
        [...todos, added],
        added.id,
        { workspaceId: agent.workspaceId, workspace: agent.workspace, branch: agent.branch, agent: agent.agent, terminalId, sessionId, state: agent.state },
        now
      )!
      created = true
      return { todos: made.todos, result: made.todo }
    })
    return { todo, created }
  })

  // The row of an agent on no to-do: its terminal, else its workspace.
  orca.panels.handle('agents.open', async (input) => {
    const agent = await runningIn(input)
    const focus = await orca.host.call('terminal.focus', { terminalId: agent.terminalId }).catch(() => ({ focused: false }))
    if (focus.focused) return { how: 'focused' }
    await host(`open ${agent.workspace}`, orca.host.call('workspace.open', { workspaceId: agent.workspaceId }))
    return { how: 'workspace' }
  })

  /** Pastes `text` into the agent's terminal and submits it; Orca types only into the focused workspace's terminals, so another workspace's agent is shown first. */
  const pasteInto = async (agent: Running, text: string, what: string): Promise<void> => {
    const context = await orca.host.call('workspace.readContext').catch(() => null)
    if (!context?.terminals.some((t) => t.id === agent.terminalId)) {
      await orca.host.call('terminal.focus', { terminalId: agent.terminalId }).catch(() => undefined)
    }
    // sendText takes at most 4096 characters: the one paste goes in chunks, submitted with the last.
    for (let start = 0; start < text.length; ) {
      let end = Math.min(start + PASTE_CHUNK, text.length)
      if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--
      try {
        const { accepted } = await host(
          `send ${what} to ${agent.agent ?? 'the agent'} in ${agent.workspace}`,
          orca.host.call('terminal.sendText', { terminalId: agent.terminalId, text: text.slice(start, end), enter: end === text.length })
        )
        if (!accepted) throw Object.assign(new Error(`The terminal in ${agent.workspace} did not take the text`), { code: 'action_failed' })
      } catch (error) {
        // Part of the paste is in: close it, or the terminal takes all typed after as part of it. Not submitted.
        if (start > 0) await orca.host.call('terminal.sendText', { terminalId: agent.terminalId, text: '\x1b[201~', enter: false }).catch(() => undefined)
        throw error
      }
      start = end
    }
  }

  const agentIn = async (terminalId: string): Promise<Running> => {
    const rows = (await runningAgents())
      .filter((a) => a.terminalId === terminalId)
      .map((a) => ({ ...a, since: a.stateStartedAt }))
      .sort(agentOrder)
    const agent = rows[0]
    if (!agent) throw invalid(`no agent runs in terminal ${terminalId}; pick one from agents.running`)
    // A pasted hand-off ends with Enter, which would answer the agent's permission prompt or question.
    if (rows.some((a) => a.state === 'blocked' || a.state === 'waiting')) throw invalid('that agent waits for you: answer it in its terminal, then send again')
    return agent
  }

  // Told to do more: a `done` still waiting on its check no longer holds. Called after the paste worked.
  const dropCheck = async (todo: Todo): Promise<void> => {
    if (!checks.has(todo.id)) return
    orca.log(`The held done of ${todo.ref} was dropped: its agent got more to do`)
    await serial(() => checks.drop(todo.id))
  }

  // Pastes the hand-off into an agent already running in a terminal, submits it, then links that session.
  orca.panels.handle('todos.send', async (input) => {
    const key = idOf(input)
    const terminalId = textOf(input, 'terminalId', 'a terminal id from agents.running')
    const todo = await todoOf(key)
    const id = todo.id
    // As a Start: neither the queue nor a run starts another agent on it while this one is being told.
    return launchesAlone(id, 'start', async () => {
      const agent = await agentIn(terminalId)
      const rows = await orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
      // A path of this computer means nothing to an agent on another.
      const here = onThisComputer(rows, agent.workspaceId)
      const text = handoffText(todo, here ? await fileOf(todo) : undefined, await load(), withEarlier(todo, agent.workspaceId, await footerFor(todo, agent.workspaceId, rows), undefined, terminalId))
      const payload = SEND_LEAD + asPaste(here ? await fullImagePaths(text, todo) : text)
      // Re-check immediately before typing Enter so an agent that started waiting mid-prep is never submitted.
      await agentIn(terminalId)
      const baseline = agent.sessionId ? await readSessionTokens(agent.sessionId, agent.workspaceId) : 0
      await pasteInto(agent, payload, 'the to-do')
      await dropCheck(todo)
      const sent = await link(id, {
        workspaceId: agent.workspaceId,
        workspace: agent.workspace,
        branch: agent.branch,
        agent: agent.agent,
        terminalId,
        sessionId: agent.sessionId,
        state: 'working'
      })
      if (agent.sessionId && baseline > 0) await seedBaseline(id, agent.sessionId, baseline)
      // As with Start: an agent has it, so the queue is not to start a second one.
      await agentQueue.forget(new Set([id]))
      await runner.interrupt(id, (ref) => `${ref} was sent to another agent`, terminalId)
      return sent
    })
  })

  // A note's text for an agent: pasted whole into one that runs (`terminalId`), else the prompt of a new session
  // (`agent`, `workspaceId`). A launch prompt takes PROMPT_CHARS characters: a longer note is written to a file the
  // prompt names, which only an agent on this computer can read. Nothing is linked and no file of the user's changes.
  orca.panels.handle('notes.send', async (input) => {
    const id = noteId(input)
    // Behind any save the panel asked for first, so the last keystrokes go too.
    const note = (await serial(loadNotes)).find((n) => n.id === id)
    if (!note) throw invalid(`no note with id ${id}`)
    if (!note.body.trim()) throw invalid('the note is empty: there is nothing to send')
    const title = handTitle(note)
    const text = `${NOTE_DATA_NOTE}\n\n${dataBlock('note', `${title ? `# ${title}\n\n` : ''}${note.body.trimEnd()}`)}`
    if (fields(input).terminalId !== undefined) {
      const agent = await agentIn(textOf(input, 'terminalId', 'a terminal id from agents.running'))
      await pasteInto(agent, NOTE_LEAD + asPaste(text), 'the note')
      return { id }
    }
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    const rows = await orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    const workspace = rows.find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const prompt = await fitPrompt(`${NOTE_LEAD.trimEnd()}\n\n${text}`, onThisComputer(rows, workspaceId), `note-${id}`, NOTE_LEAD.trimEnd(), 'note', text)
    await host(`start ${agent} in ${workspace.project ?? workspace.name}`, orca.host.call('agent.launch', { workspaceId, agent, prompt }))
    return { id }
  })

  // The New note command's request, answered true once and only while it is fresh.
  orca.panels.handle('notes.new.take', () =>
    serial(async () => {
      const stored = await orca.storage.get(NEW_NOTE_KEY)
      if (stored === undefined || stored === null) return false
      await orca.storage.set(NEW_NOTE_KEY, null)
      return newNoteWaits(stored, Date.now())
    })
  )

  // A few words to the to-do's own agent: an answer to its `Needs you:`, or a change to ask for. A done to-do reopens.
  /** The to-dos a reply is being pasted for. */
  const replying = new Set<string>()
  orca.panels.handle('todos.reply', async (input) => {
    const text = textOf(input, 'text', 'the text to send').trim()
    if (!text || text.length > REPLY_MAX) throw invalid(`text must be 1 to ${REPLY_MAX} characters`)
    const todo = await todoOf(idOf(input))
    if (replying.has(todo.id)) throw invalid('a reply is already being sent')
    if (launching.has(todo.id) || runner.isStarting(todo.id)) throw invalid('an agent for this to-do is already starting')
    replying.add(todo.id)
    try {
      return await pasteReply(input, text, todo)
    } finally {
      replying.delete(todo.id)
    }
  })
  const pasteReply = async (input: unknown, text: string, todo: Todo) => {
    // The panel names the terminal it shows; without one, the latest of this to-do that still runs.
    const named = fields(input).terminalId
    const own = [...todo.sessions].sort((a, b) => b.at - a.at).flatMap((s) => (s.terminalId && (!named || s.terminalId === named) ? [s.terminalId] : []))
    const pickReplyAgent = async (): Promise<Running> => {
      const running = await runningAgents()
      const hit = own
        .map((id) =>
          running
            .filter((a) => a.terminalId === id)
            .map((a) => ({ ...a, since: a.stateStartedAt }))
            .sort(agentOrder)
        )
        .find((rows) => rows.length > 0)
      if (!hit) throw invalid('no agent of this to-do still runs: start one')
      if (hit.some((a) => a.state === 'blocked' || a.state === 'waiting')) throw invalid('its agent waits for you: answer it in its terminal')
      if (hit.some((a) => a.state !== 'done')) throw invalid('its agent is still working: send this when its turn is over')
      return hit[0]
    }
    const agent = await pickReplyAgent()
    const footer = await footerFor(todo, agent.workspaceId)
    const payload = `About the Dandori to-do ${todo.ref || todo.id}: ` + asPaste([text, footer].filter(Boolean).join('\n\n'))
    // Re-read just before the paste: it ends with Enter, which would answer a permission prompt.
    const latest = await pickReplyAgent()
    if (latest.terminalId !== agent.terminalId || latest.workspaceId !== agent.workspaceId) {
      throw invalid('its agent changed: send the reply again')
    }
    await pasteInto(latest, payload, 'your reply')
    // After the paste: when the terminal did not take the text, nothing was told, and the held done stays.
    await dropCheck(todo)
    await link(todo.id, { workspaceId: latest.workspaceId, workspace: latest.workspace, branch: latest.branch, agent: latest.agent, terminalId: latest.terminalId, sessionId: latest.sessionId, state: 'working' })
    // As with Start: an agent has it, so the queue is not to start a second one.
    await agentQueue.forget(new Set([todo.id]))
    return changeOne((todos) => {
      const current = todos.find((t) => t.id === todo.id)
      const next = current && updateTodo(todos, todo.id, { status: 'doing', notes: answeredNotes(current.notes) }, Date.now())
      if (!next) throw invalid('the to-do is gone')
      return { todos: next.todos, result: next.todo }
    })
  }

  // Pastes a brief for converting the connected folder's files that do not parse into an agent already running in a terminal.
  orca.panels.handle('projects.convert', async (input) => {
    const project = projectIn(await loadProjects(), input)
    const terminalId = textOf(input, 'terminalId', 'a terminal id from agents.running')
    if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
    const statuses = await loadStatus()
    const key = project.name.toLowerCase()
    const files = briefFiles((Object.hasOwn(statuses, key) ? statuses[key].problems : undefined) ?? [])
    if (!files.length) throw invalid(`${project.folder} has no files that need converting`)
    const agent = await agentIn(terminalId)
    const brief = convertBrief({ repo: project.repo, folder: project.folder, project: project.name, files })
    await pasteInto(agent, asPaste(brief), 'the conversion brief')
    return { sent: true, files: files.length }
  })

  // Connects the folder like projects.connect, then pastes a brief for gathering the repo's existing to-do lists into an agent already running in a terminal.
  orca.panels.handle('projects.setup', async (input) => {
    const terminalId = textOf(input, 'terminalId', 'a terminal id from agents.running')
    const agent = await agentIn(terminalId)
    const { project, read, written } = await connect(input)
    const brief = setupBrief({ repo: project.repo ?? '', folder: project.folder ?? TODO_DIR, project: project.name })
    await pasteInto(agent, asPaste(brief), 'the setup brief')
    return { project, read, written, sent: true }
  })

  /** Opens `file` (absolute) in an editor tab of the local checkout that holds it; `project` names it in a refusal. */
  const openInEditor = async (file: string, project: string | null, show = false): Promise<{ opened: true }> => {
    const { workspaces: rows } = await host('list workspaces', orca.host.call('workspace.list'))
    const w = rows
      .map((r) => ({ id: r.id, root: r.path.replace(/[\\/]+$/, ''), local: r.hostId === null || r.hostId === 'local' }))
      .find((r) => r.local && file.startsWith(`${r.root}/`))
    if (!w) throw invalid(`the repo of ${project} is not open on this computer in Orca`)
    // The tab opens in that checkout whether or not it is on screen: `show` brings it there.
    if (show) await host('open the workspace', orca.host.call('workspace.open', { workspaceId: w.id }))
    await host('open the file', orca.host.call('editor.open', { workspaceId: w.id, path: file.slice(w.root.length + 1) }))
    return { opened: true }
  }

  // Opens a to-do's file in an editor tab of the checkout that holds it.
  orca.panels.handle('todos.openFile', async (input) => {
    const todo = await todoOf(idOf(input))
    const file = await fileOf(todo)
    if (!file) throw invalid('this to-do has no file: its project is not connected to a folder')
    return openInEditor(file, todo.project)
  })

  // Opens a file of a connected folder (`file` relative to it, as problems name it) in an editor tab.
  orca.panels.handle('files.open', async (input) => {
    const { project: name, file } = fields(input)
    if (typeof name !== 'string' || !name.trim()) throw invalid('project must be a project name from projects.list')
    if (typeof file !== 'string' || !file.trim() || /^[\\/]/.test(file.trim()) || file.split(/[\\/]/).includes('..')) {
      throw invalid('file must be a file in the project folder, such as todo-list.md')
    }
    const project = findProject(await loadProjects(), name)
    if (!project) throw invalid(`no project named ${name.trim()}; see projects.list`)
    if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
    const folder = resolveFolders([project], await checkouts()).get(project.name.toLowerCase())
    if (!folder) throw invalid(`${project.repo} is not open on this computer in Orca`)
    const path = `${folder.dir}/${file.trim()}`
    if (!(await insideRoot(folder.root.replace(/[\\/]+$/, ''), path))) throw invalid(`${file.trim()} ${OUTSIDE}`)
    if ((await fileStamp(path)) === null) throw invalid(`${file.trim()} is not in ${project.folder}`)
    return openInEditor(path, project.name)
  })

  // A pasted image, read back for its thumbnail in parts as it came, or opened in a tab of the repo.
  const pastedImage = async (input: unknown): Promise<{ file: string; type: string; project: string | null }> => {
    const todo = await todoOf(idOf(input))
    const { name } = fields(input)
    const ext = typeof name === 'string' ? /^[\w-][\w.-]*\.(\w+)$/.exec(name)?.[1]?.toLowerCase() : undefined
    const type = Object.keys(IMAGE_KINDS).find((t) => IMAGE_KINDS[t]!.ext === (ext === 'jpeg' ? 'jpg' : ext))
    if (!type) throw invalid(`name must be an image in ${IMAGE_DIR}, such as WEB-1-shot.png`)
    const root = await imageRoot(todo)
    if (!root) throw invalid(await noImageRoot(todo))
    const file = `${root}/${IMAGE_DIR}/${name as string}`
    // A link in the repo is not followed: it could name any file on this computer.
    if (!(await lstat(file).catch(() => null))?.isFile()) throw invalid(`${name as string} is not in ${IMAGE_DIR}`)
    if (!(await insideRoot(root, file))) throw invalid(`${IMAGE_DIR} links outside the repo, so its images are not opened`)
    return { file, type, project: todo.project }
  }

  // Kept while its parts are fetched: the file is read once, not once a part.
  const imageReads = new Map<string, string>()
  orca.panels.handle('todos.image', async (input) => {
    const { file, type } = await pastedImage(input)
    const part = fields(input).part as number
    if (!Number.isInteger(part) || part < 0) throw invalid('part must be a count from 0')
    // Too big to send whole: the panel shows its name, and a click still opens it.
    if ((await stat(file)).size > (IMAGE_PART_CHARS * IMAGE_PARTS * 3) / 4) return { type, parts: 0, data: '' }
    const data = (part > 0 && imageReads.get(file)) || (await readFile(file, 'base64'))
    const parts = Math.ceil(data.length / IMAGE_PART_CHARS)
    imageReads.delete(file)
    if (part + 1 < parts) {
      imageReads.set(file, data)
      if (imageReads.size > 4) imageReads.delete(imageReads.keys().next().value!)
    }
    return { type, parts, data: data.slice(part * IMAGE_PART_CHARS, (part + 1) * IMAGE_PART_CHARS) }
  })

  // The log of one to-do, oldest first; nothing for an id it does not know.
  orca.panels.handle('todos.activity', async (input) => {
    const id = fields(input).id
    if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id')
    // Behind a save on its way: it writes the to-dos, which makes the panel ask, before the log and the time.
    return serial(async () => {
      const effort = parseEffort(await readMap(orca.storage, EFFORT_KEY))[id]
      return {
        entries: parseActivity(await readMap(orca.storage, ACTIVITY_KEY))[id] ?? [],
        ...(effort?.estimate ? { estimate: effort.estimate } : {}),
        ...(effort?.spent ? { spent: effort.spent } : {}),
        ...(effort?.tokens ? { tokens: effort.tokens } : {})
      }
    })
  })

  const evidenceRunner = createEvidenceRunner()
  const evidenceCache = new Map<string, { at: number; data: Evidence }>()
  const evidenceFlight = new Map<string, Promise<Evidence | null>>()
  const evidenceGen = new Map<string, number>()
  let evidenceSeq = 0
  const EVIDENCE_TTL_MS = 30_000
  const EVIDENCE_CACHE_MAX = 64
  stopEvidence = () => {
    evidenceRunner.stopAll()
    evidenceCache.clear()
    evidenceFlight.clear()
    evidenceGen.clear()
  }

  // On-demand local git diff/untracked summary (and optional explicit GitHub PR lookup) for In review to-dos.
  orca.panels.handle('todos.evidence', async (input) => {
    const { id, refresh, includePr } = fields(input)
    if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id')
    if (stopped) return null
    const wantPr = includePr === true
    const force = refresh === true
    const todo = (await load()).find((t) => t.id === id)
    if (stopped || !todo) return null
    const latest = [...todo.sessions].filter((s) => s.workspaceId).sort((a, b) => b.at - a.at)[0]
    if (!latest?.workspaceId) return null
    const rows = await orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    if (stopped || !onThisComputer(rows, latest.workspaceId)) return null
    const ws = rows.find((w) => w.id === latest.workspaceId)
    if (!ws?.path) return null
    const key = `${id}:${ws.id}:${wantPr ? 'pr' : 'git'}`
    const cached = !force ? evidenceCache.get(key) : undefined
    if (cached && Date.now() - cached.at < EVIDENCE_TTL_MS) {
      evidenceCache.delete(key)
      evidenceCache.set(key, cached)
      return cached.data
    }
    if (!force) {
      const existing = evidenceFlight.get(key)
      if (existing) return existing
    }
    const gen = ++evidenceSeq
    evidenceGen.set(key, gen)
    const run = evidenceRunner
      .collect(ws.path, { includePr: wantPr })
      .then((data) => {
        if (!stopped && data !== null && evidenceGen.get(key) === gen) {
          evidenceCache.delete(key)
          evidenceCache.set(key, { at: Date.now(), data })
          if (evidenceCache.size > EVIDENCE_CACHE_MAX) evidenceCache.delete(evidenceCache.keys().next().value!)
        }
        return data
      })
      .finally(() => {
        if (evidenceFlight.get(key) === run) {
          evidenceFlight.delete(key)
          evidenceGen.delete(key)
        }
      })
    evidenceFlight.set(key, run)
    return run
  })

  // Slim agent time and token counts for the Standup report (entries with neither are omitted).
  orca.panels.handle('effort.all', () => serial(async () => effortSummary(parseEffort(await readMap(orca.storage, EFFORT_KEY)))))

  // An estimate typed by hand ("2h", "1h30m", "90"); empty clears it. Refused text says what a time looks like.
  orca.panels.handle('todos.estimate', (input) =>
    serial(async () => {
      const { id, estimate } = fields(input)
      if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id')
      if (typeof estimate !== 'string') throw invalid('estimate must be text such as 2h')
      if (!(await load()).some((t) => t.id === id)) throw invalid('That to-do is gone')
      const minutes = parseEstimate(estimate)
      if (minutes === undefined) throw invalid('Write a time such as 45m, 2h, 1h30m or 1d; at most 40 days')
      await writeMap(orca.storage, EFFORT_KEY, withEstimate(parseEffort(await readMap(orca.storage, EFFORT_KEY)), id, minutes))
      return { estimate: minutes }
    })
  )

  orca.panels.handle('notify.test', async () => {
    if (!orca.host.has('notifications.show')) return { supported: false, delivered: false }
    try {
      const result = await within(
        orca.host.call('notifications.show', { title: 'Dandori test notification', body: 'Desktop notifications are working.' }),
        Math.min(hostTiming.ms, 5000),
        'a test notification'
      )
      return { supported: true, delivered: Boolean(result?.delivered) }
    } catch (error) {
      const code = errorCode(error)
      if (
        code === 'capability_denied' ||
        code === 'consent_required' ||
        code === 'not_permitted' ||
        code === 'unknown_method' ||
        code === 'unavailable'
      )
        return { supported: false, delivered: false }
      throw error
    }
  })

  orca.panels.handle('todos.openImage', async (input) => {
    const { file, project } = await pastedImage(input)
    return openInEditor(file, project, true)
  })

  // A Dandori edit a changed file kept from being written: `mine` applies the fields it changed over the file's version and writes them, `file` keeps the file's version.
  orca.panels.handle('todos.resolveConflict', (input) => {
    const id = idOf(input)
    const { use } = fields(input)
    if (use !== 'mine' && use !== 'file') throw invalid('use must be "mine" or "file"')
    return serial(async () => {
      await finishRename()
      const conflicts = await loadConflicts()
      const conflict = conflicts[id]
      if (!conflict) throw invalid(`to-do ${id} has no conflict`)
      const todo = (await load()).find((t) => t.id === id)
      if (!todo) throw invalid(`no to-do with id ${id}`)
      if (use === 'file') {
        delete conflicts[id]
        await orca.storage.set(CONFLICTS_KEY, conflicts)
        return todo
      }
      // A failure before Dandori's version is stored leaves the conflict to choose again.
      // The file's version first, when not read yet: the fields the edit did not change stay as the file has them.
      const map = resolveFolders(await loadProjects(), await checkouts())
      const file = splitListPath(conflict.file)?.file ?? conflict.file
      const owner = [...map].find(([, folder]) => inDir(file, folder.dir))
      if (owner) await readFolders(map, owner[0])
      const todos = await load()
      if (!todos.some((t) => t.id === id)) throw invalid(`${todo.ref} is gone from ${baseName(file)}`)
      // That read may have kept a newer conflict of the same to-do in its place: Use mine takes its edit too, but only
      // for fields the older one does not have, or edited in Dandori since: it holds the file's value for the others.
      const left = await loadConflicts()
      const fresh = Object.hasOwn(left, id) ? left[id] : undefined
      const now = Date.now()
      const had: readonly (keyof FileTodo)[] = conflict.fields ?? EDIT_FIELDS
      // Edited in Dandori since the older version was taken: that newer edit stays.
      const newer = (f: keyof FileTodo): boolean => (editedAt.get(id)?.get(f as EditField) ?? 0) > conflict.mine.updatedAt
      const mine = (t: Todo): Todo => {
        // Gone with no fields named: the read merged a newer edit, and which fields it was of cannot be told.
        const old = !fresh && !conflict.fields ? t : applyMine(t, conflict.mine, now, had.filter((f) => !newer(f)), todos)
        if (!fresh || JSON.stringify(fresh) === JSON.stringify(conflict)) return old
        return applyMine(old, fresh.mine, now, (fresh.fields ?? EDIT_FIELDS).filter((f) => !had.includes(f) || newer(f)), todos)
      }
      const next = todos.map((t) => (t.id === id ? mine(t) : t))
      // Removed before the save, which queues a write: were it removed after and that failed, the write would still put
      // Dandori's version in the file while the conflict went on offering to keep the file's.
      const { [id]: _resolved, ...others } = left
      if (fresh) await orca.storage.set(CONFLICTS_KEY, others)
      const saved = await save(next).catch(async (error: unknown) => {
        if (fresh) await orca.storage.set(CONFLICTS_KEY, left).catch((e: unknown) => orca.log(`Could not keep the conflict of ${todo.ref}: ${message(e)}`))
        throw error
      })
      // Noted as an edit until a write lands it: a write that fails, or a change outside first, cannot lose it.
      noteEdits(todos, next)
      forced.add(id)
      try {
        await flush()
      } finally {
        forced.delete(id)
      }
      return saved.find((t) => t.id === id)
    })
  })

  // Gives existing to-dos their refs, oldest first, and every project they name a record (the colour it showed); then connects folders from the old setting.
  serial(async () => {
    const todos = await load()
    const synced = syncProjects(todos, await loadProjects())
    if (todos.some((t) => !t.ref) || synced.respelled || releaseWaits(todos, Date.now())) await save(todos)
    else {
      if (synced.added) await orca.storage.set(PROJECTS_KEY, synced.projects)
      armWaits(todos)
    }
  }).catch((error: unknown) => orca.log(`Could not give the to-dos their refs and projects: ${message(error)}`))
  serial(migrate).catch((error: unknown) => orca.log(`Could not connect the folders of file storage yet: ${message(error)}`))
  serial(async () => {
    if ((await loadProjects()).some(isConnected)) startPoll()
  }).catch((error: unknown) => orca.log(`Could not look at the connected folders: ${message(error)}`))

  const loadNotes = (): Promise<Note[]> => readNotes(orca.storage)
  const changeNotes = <T>(fn: (notes: Note[]) => { notes: Note[]; result: T }): Promise<T> =>
    serial(async () => {
      const { notes, result } = fn(await loadNotes())
      await writeChunked(orca.storage, NOTES_KEY, notes)
      return result
    })
  const noteId = (input: unknown): string => {
    const id = fields(input).id
    if (typeof id !== 'string' || !id) throw invalid('id must be a note id from notes.list')
    return id
  }
  /** A note's `title` or `body` as sent. Over the cap it is refused, unless `capped` is false: an update checks that against the stored note. */
  const noteText = (input: unknown, name: 'title' | 'body', required: boolean, capped = true): string | undefined => {
    const value = fields(input)[name]
    if (value === undefined && !required) return undefined
    if (typeof value !== 'string') throw invalid(`${name} must be a string${name === 'body' ? ' of markdown' : ''}`)
    const bytes = noteBytes(value)
    if (capped && bytes > NOTE_BYTES) throw invalid(`The ${name} is ${bytes} bytes; a note holds at most ${NOTE_BYTES} bytes (about ${Math.round(NOTE_BYTES / 1000)} KB). Shorten it and try again.`)
    return value
  }

  // A body too big for one panel message comes first in parts (`notes.part`), then `upload` and `parts` stand for `body`.
  // Held in memory only, a few at a time: the panel sends the parts and their request together.
  const uploads = new Map<string, string[]>()
  orca.panels.handle('notes.part', (input) => {
    const { upload, index, text } = fields(input)
    if (typeof upload !== 'string' || !upload || typeof text !== 'string') throw invalid('upload and text must be strings')
    const parts = index === 0 ? [] : uploads.get(upload)
    // No note that fits one stored value is longer than this.
    if (!parts || parts.length !== index || parts.reduce((sum, p) => sum + p.length, text.length) > 300_000) {
      uploads.delete(upload)
      throw invalid('The note did not arrive whole. Try again.')
    }
    parts.push(text)
    uploads.set(upload, parts)
    if (uploads.size > 8) uploads.delete(uploads.keys().next().value!)
    return { received: parts.length }
  })
  /** `input` with its `body` put together from the parts, when it was sent that way. */
  const whole = (input: unknown): unknown => {
    const { upload, parts, ...rest } = fields(input)
    if (upload === undefined) return input
    const got = uploads.get(String(upload))
    uploads.delete(String(upload))
    if (!got || got.length !== parts) throw invalid('The note did not arrive whole. Try again.')
    return { ...rest, body: got.join('') }
  }

  // Newest first.
  orca.panels.handle('notes.list', () => loadNotes())

  orca.panels.handle('notes.add', (sent) => {
    const input = whole(sent)
    const body = noteText(input, 'body', true) ?? ''
    const title = noteText(input, 'title', false)
    const { source } = fields(input)
    if (source !== undefined && source !== null && typeof source !== 'string') throw invalid('source must be a file name or null')
    return changeNotes((notes) => {
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const note = makeNote({ title, body, source: typeof source === 'string' ? source : null }, id, Date.now())
      return { notes: [note, ...notes], result: note }
    })
  })

  orca.panels.handle('notes.update', (sent) => {
    const input = whole(sent)
    const id = noteId(input)
    const title = noteText(input, 'title', false)
    // Over the cap is judged below against the stored note: one stored over the cap before the limit existed may still shrink.
    const body = noteText(input, 'body', false, false)
    const { pinned, bases, unchanged } = fields(input)
    if (pinned !== undefined && typeof pinned !== 'boolean') throw invalid('pinned must be true or false')
    return changeNotes((notes) => {
      const current = notes.find((n) => n.id === id)
      if (!current) throw invalid(`no note with id ${id}`)
      // A pin alone is not an edit: the note keeps its `updatedAt`. It is stored only while true, and always fits one value again once cleared.
      if (pinned !== undefined && title === undefined && body === undefined) {
        const note = setPinned(current, pinned)
        if (pinned && !fitsItem(note)) throw invalid('The note would be too big for one stored value to be pinned. Shorten it and try again.')
        return { notes: notes.map((n) => (n.id === id ? note : n)), result: note }
      }
      // `bases` marks the texts the sender's own was typed from (textMark). Another stored text was written elsewhere since:
      // it is never replaced. A body the sender did not change (`unchanged`: a title alone) is left out instead.
      let typed = body
      if (body !== undefined && body !== current.body && Array.isArray(bases) && !bases.includes(textMark(current.body))) {
        if (unchanged !== true) throw invalid('The note was changed elsewhere since you opened it, so your text did not replace it.')
        typed = undefined
      }
      if (typed !== undefined && !fitsNote(typed) && noteBytes(typed) > noteBytes(current.body)) {
        throw invalid(
          `The body is ${noteBytes(typed)} bytes; a note holds at most ${NOTE_BYTES} bytes (about ${Math.round(NOTE_BYTES / 1000)} KB), and this one is already over it, so it can only get shorter (it is ${noteBytes(current.body)} bytes now). Shorten it and try again.`
        )
      }
      const edited = updateNote(current, { title, body: typed }, Date.now())
      const note = pinned === undefined ? edited : setPinned(edited, pinned)
      if (!fitsItem(note)) throw invalid('The note would be too big for one stored value. Shorten it and try again.')
      return { notes: notes.map((n) => (n.id === id ? note : n)), result: note }
    })
  })

  orca.panels.handle('notes.remove', (input) => {
    const id = noteId(input)
    // `ifEmpty`: an editor left empty was closed. A note that got a text or a title of its own elsewhere meanwhile is kept.
    const { ifEmpty } = fields(input)
    return serial(async () => {
      const notes = await loadNotes()
      const note = notes.find((n) => n.id === id)
      if (!note) throw invalid(`no note with id ${id}`)
      if (ifEmpty === true && (note.body.trim() || handTitle(note))) return { removed: 0 }
      await writeChunked(orca.storage, NOTES_KEY, notes.filter((n) => n.id !== id))
      const ideas = parseNoteIdeas(await orca.storage.get(NOTE_IDEAS_KEY))
      const pruned = withoutNoteIdeasFor(ideas, id)
      if (pruned !== ideas) await orca.storage.set(NOTE_IDEAS_KEY, pruned)
      return { removed: 1 }
    })
  })

  // Saved views (views.ts): only here are they written, one change at a time.
  const changeViews = <T>(change: (views: SavedView[]) => { views: SavedView[]; result: T }): Promise<T> =>
    serial(async () => {
      const { views, result } = change(parseViews(await orca.storage.get(VIEWS_KEY)))
      await orca.storage.set(VIEWS_KEY, views)
      return result
    })
  const viewName = (value: unknown, views: readonly SavedView[], own: string): string => {
    const name = typeof value === 'string' ? value.trim() : ''
    if (!name) throw invalid('Give the view a name.')
    if (name.length > VIEW_NAME_MAX) throw invalid(`A view name holds at most ${VIEW_NAME_MAX} characters.`)
    const lower = name.toLowerCase()
    if ([TODAY_VIEW, ...views].some((v) => v.id !== own && v.name.toLowerCase() === lower)) throw invalid(`There is already a view named ${name}.`)
    return name
  }
  const savedView = (views: readonly SavedView[], id: unknown): SavedView => {
    const view = views.find((v) => v.id === id)
    if (!view) throw invalid('There is no saved view with that id; it may have been deleted.')
    return view
  }
  const roomForView = (views: readonly SavedView[]): void => {
    if (views.length >= VIEWS_MAX) throw invalid(`You have ${VIEWS_MAX} views, the most there can be. Delete one first.`)
  }

  orca.panels.handle('views.save', (input) => {
    const { id, name, query } = fields(input)
    if (typeof query === 'string' && query.length > VIEW_QUERY_MAX) throw invalid(`A view keeps a search of at most ${VIEW_QUERY_MAX} characters.`)
    const filters = parseFilters(input)
    return changeViews((views) => {
      if (id !== undefined) {
        const view = { ...savedView(views, id), ...filters }
        return { views: views.map((v) => (v.id === view.id ? view : v)), result: view }
      }
      roomForView(views)
      const view = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: viewName(name, views, ''), ...filters }
      return { views: [...views, view], result: view }
    })
  })

  orca.panels.handle('views.rename', (input) => {
    const { id, name } = fields(input)
    return changeViews((views) => {
      const old = savedView(views, id)
      const view = { ...old, name: viewName(name, views, old.id) }
      return { views: views.map((v) => (v === old ? view : v)), result: view }
    })
  })

  orca.panels.handle('views.remove', (input) => {
    const { id } = fields(input)
    return changeViews((views) => {
      const view = savedView(views, id)
      return { views: views.filter((v) => v !== view), result: { view, index: views.indexOf(view) } }
    })
  })

  // A delete's Undo: the view goes back where it was.
  orca.panels.handle('views.restore', (input) => {
    const { view, index } = fields(input)
    const [back] = parseViews([view])
    if (!back) throw invalid('view must be the view that was deleted')
    return changeViews((views) => {
      roomForView(views)
      if (views.some((v) => v.id === back.id)) throw invalid('That view is already there.')
      viewName(back.name, views, back.id)
      const at = typeof index === 'number' && index >= 0 ? index : views.length
      return { views: [...views.slice(0, at), back, ...views.slice(at)], result: back }
    })
  })

  // Export and restore (backup.ts): one file in ~/.dandori/exports, written and read here, so no request carries the data.
  const exportsDir = (): string => `${reportInbox.home ?? homedir()}/.dandori/exports`
  const inExports = (name: string): string => {
    const path = `${exportsDir()}/${name}`
    return path.includes('\\') ? path.replace(/\//g, '\\') : path
  }
  const everything = async (): Promise<Backup> => ({
    todos: await load(),
    notes: await loadNotes(),
    projects: await loadProjects(),
    refs: await loadRefs(),
    tagColors: parseTagColors(await orca.storage.get(TAG_COLORS_KEY)),
    views: parseViews(await orca.storage.get(VIEWS_KEY)),
    templates: parseTemplates(await orca.storage.get(TEMPLATES_KEY)),
    defaultFolder: await loadDefaultFolder()
  })

  orca.panels.handle('data.export', () =>
    serial(async () => {
      const data = await everything()
      const now = Date.now()
      const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace('T', '-').replace(/\.(\d+)Z$/, '-$1')
      await mkdir(exportsDir(), { recursive: true, mode: 0o700 })
      const path = inExports(`dandori-export-${stamp}-${Math.random().toString(36).slice(2, 6)}.json`)
      // Never over an earlier export.
      await writeFile(path, buildExport(data, now), { flag: 'wx', mode: 0o600 })
      return { path, counts: { todos: data.todos.length, notes: data.notes.length, projects: data.projects.length } }
    })
  )

  /** The newest export here, to offer in the Restore field. */
  orca.panels.handle('data.exports', async () => {
    const names = await readdir(exportsDir()).catch((): string[] => [])
    const latest = names.filter((n) => /^dandori-export-.*\.json$/.test(n)).sort().pop()
    return { latest: latest ? inExports(latest) : null }
  })

  /** The export in the file at `path`; why it is refused is thrown. */
  const readExport = async (value: unknown): Promise<Backup> => {
    const path = typeof value === 'string' ? value.trim() : ''
    if (!/^([A-Za-z]:[\\/]|\/|\\\\).*\.json$/i.test(path)) throw invalid('Give the full path of a Dandori export, a .json file.')
    const info = await stat(path).catch(() => null)
    if (!info?.isFile()) throw invalid('There is no file at that path.')
    // UTF-8 takes at most 3 bytes for a character the limit counts once.
    if (info.size > EXPORT_MAX_BYTES * 3) throw invalid('The file is too big to be a Dandori export.')
    const read = parseExport(await readFile(path, 'utf8'))
    if ('error' in read) throw invalid(read.error)
    return read
  }

  orca.panels.handle('data.restore', async (input) => {
    const incoming = await readExport(fields(input).path)
    // A to-do deleted while queued must not start again because it came back.
    const have = new Set((await serial(load)).map((t) => t.id))
    await agentQueue.forget(new Set(incoming.todos.map((t) => t.id).filter((id) => !have.has(id))))
    return serial(async () => {
      const current = await everything()
      const { data, report } = mergeExport(current, incoming)
      // Each is one stored value: checked before the first write, so a refusal changes nothing.
      for (const value of [data.projects, data.refs, data.tagColors, data.views, data.templates]) {
        if (!fitsItem(value as unknown as JsonValue)) throw invalid('Together with what is here this is more than Orca can store, so nothing was restored.')
      }
      const { added } = report
      const done: string[] = []
      try {
        if (added.todos || added.projects) {
          await orca.storage.set(REFS_KEY, data.refs)
          const saved = await save(data.todos, data.projects)
          const before = new Set(current.todos.map((t) => t.id))
          const was = new Map(incoming.todos.map((t) => [t.id, t.ref]))
          const renumbered = saved.filter((t) => !before.has(t.id) && was.get(t.id) && was.get(t.id) !== t.ref).length
          if (renumbered) report.notes.push(`${renumbered} to-do${renumbered === 1 ? '' : 's'} got a new address: the old one was in use here.`)
        }
        if (added.todos || added.projects) done.push('to-dos and projects')
        if (added.notes) await writeChunked(orca.storage, NOTES_KEY, data.notes)
        if (added.colors) await orca.storage.set(TAG_COLORS_KEY, data.tagColors)
        if (added.views) await orca.storage.set(VIEWS_KEY, data.views)
        if (added.notes) done.push('notes')
        // The panel saves templates itself: read again, so one saved since the read above stays.
        if (added.templates) {
          const mine = parseTemplates(await orca.storage.get(TEMPLATES_KEY))
          const names = new Set(mine.map((t) => t.name))
          const fresh = data.templates.slice(current.templates.length).filter((t) => !names.has(t.name))
          await orca.storage.set(TEMPLATES_KEY, [...mine, ...fresh].slice(0, TEMPLATES_MAX))
        }
        if (data.defaultFolder && data.defaultFolder !== current.defaultFolder) await orca.storage.set(DEFAULT_FOLDER_KEY, data.defaultFolder)
      } catch (error) {
        throw invalid(`Restore stopped part way: ${message(error)}. Added so far: ${done.join(', ') || 'nothing'}. Restore again to add the rest.`)
      }
      return report
    })
  })

  // Asked once by the panel: a fresh install (no to-dos, no notes) gets the Guide; an upgrade only gets the flag.
  orca.panels.handle('guide.firstRun', () =>
    serial(async () => {
      if ((await orca.storage.get(GUIDE_SEEN_KEY)) === true) return { show: false }
      const show = (await load()).length === 0 && (await loadNotes()).length === 0
      await orca.storage.set(GUIDE_SEEN_KEY, true)
      return { show }
    })
  )

  // Agent reports (reports.ts): an agent appends `done|stuck <REF> <text>` to the inbox; it is read at start, every
  // reportInbox.ms and when an agent's status changes, and applied through the write queue. Only after a footer was
  // handed out (REPORTS_SENT_KEY), and only while the setting is on, so Dandori touches no file it never asked for.
  // Each install has its own inbox folder (REPORTS_INSTANCE_KEY), and applies reports only for the to-dos it handed a
  // footer. Split, review and flesh have their own inbox file and list of to-dos (INBOXES), so their lines cannot tick one.
  const inboxFor = (id: string, handout: Handout): string => inboxOf(reportInbox.home ?? homedir(), id, handout)
  // Declared settings read as their default (on) in Orca; a missing value counts as off, so a test host never reaches the real home.
  const reportsOn = async (): Promise<boolean> => (await orca.settings.get(REPORTS_SETTING)) === true
  /** On unless turned off. */
  const ticksOn = async (): Promise<boolean> => (await orca.settings.get('reports.tick')) !== false
  /** The done gate (done-gate.ts): off unless its setting is on, and then only with Agent reports and agent ticks on. */
  const gateOn = async (): Promise<boolean> => (await orca.settings.get(GATE_SETTING)) === true && (await reportsOn()) && (await ticksOn())
  /**
   * The text the done gate cut from a to-do's full notes goes to the log, whole, and its count to `trims`: an inbox read
   * tells them with its other notices (sayNotesFull); with no `trims` they are told here, one notification per to-do.
   */
  const logTrimmed = (trimmed: readonly { ref: string; text: string }[], trims?: Trims): void => {
    const told: Trims = trims ?? new Map()
    for (const { ref, text } of trimmed) {
      for (const entry of trimmedLog(ref, text)) orca.log(entry)
      told.set(ref, (told.get(ref) ?? 0) + [...text].length)
    }
    if (!trims && told.size) void sayNotesFull(new Map(), told)
  }
  let reportTimer: ReturnType<typeof setTimeout> | undefined
  let reportsStopped = false
  stopReports = () => {
    reportsStopped = true
    clearTimeout(reportTimer)
    reportTimer = undefined
  }
  /** Review findings one inbox read found no room for in a to-do's full notes, by address. */
  type Unsaved = Map<string, Set<string>>
  /** How many characters the done gate cut from a to-do's full notes, by address. */
  type Trims = Map<string, number>
  const applyText = (handout: Handout, text: string, leftover: boolean, unsaved: Unsaved, trims: Trims): Promise<void> =>
    serial(async () => {
      const reports = parseReports(text)
      if (!reports.length) return
      const { file, key, takes: all } = INBOXES[handout]
      const takes = (await ticksOn()) ? all : all.filter((kind) => kind !== 'tick')
      const sent = new Set(parseSent(await orca.storage.get(key)))
      const before = await load()
      await runner.verify(before)
      const moved = (await loadRefs()).moved
      if (handout === 'notes') {
        // Results only: no note and no to-do changes until you accept one in the Notes pane.
        const ids = new Set((await loadNotes()).map((n) => n.id))
        let kept = parseNoteIdeas(await orca.storage.get(NOTE_IDEAS_KEY))
        const was = kept
        kept = pruneNoteIdeas(kept, ids)
        for (const report of reports) {
          const idea = (report.kind === 'todo' || report.kind === 'summary') && ids.has(report.ref) && sent.has(report.ref) ? parseNoteIdea(report.kind, report.text) : null
          if (idea) kept = withNoteIdea(kept, report.ref, idea)
        }
        if (kept !== was) await orca.storage.set(NOTE_IDEAS_KEY, kept)
        return
      }
      if (handout === 'triage') {
        // Suggestions only: nothing about a to-do changes until you accept one in the panel.
        const names = (await loadProjects()).map((p) => p.name)
        let kept = parseTriage(await orca.storage.get(TRIAGE_KEY))
        const was = kept
        for (const report of reports) {
          const todo = report.kind === 'suggest' ? (before.find((t) => t.id === report.ref) ?? findByRef(before, report.ref, { moved })) : undefined
          const suggestion = todo && sent.has(todo.id) && !isDone(todo) ? parseSuggestion(report.text, names) : null
          if (todo && suggestion) kept = withSuggestion(kept, todo, suggestion)
        }
        if (kept !== was) await orca.storage.set(TRIAGE_KEY, kept)
        return
      }
      // A list file reads a box indented under its item as a sub-issue, so those to-dos get their items indented further.
      // A `done` whose project has a check waits for it; a later `stuck` takes it back.
      const projects = await loadProjects()
      const rest: Report[] = []
      const gated: Pending[] = []
      for (const report of reports) {
        const todo = before.find((t) => t.id === report.ref) ?? findByRef(before, report.ref, { moved })
        if (todo && sent.has(todo.id) && takes.includes(report.kind)) {
          if (report.kind === 'done' && !isDone(todo) && checkOf(projects, todo)) {
            gated.push({ id: todo.id, cli: false, by: null, text: report.text, status: todo.status, project: todo.project ?? '' })
            continue
          }
          if (report.kind === 'stuck') {
            const at = gated.findIndex((p) => p.id === todo.id)
            if (at >= 0) gated.splice(at, 1)
            await checks.drop(todo.id)
          }
        }
        rest.push(report)
      }
      // Stored before the inbox copy is deleted.
      await checks.add(gated)
      const applied = applyReports(before, rest, Date.now(), sent, { leftover, takes, moved, gate: await gateOn() })
      const { unknown, full, refused, dropped, trimmed } = applied
      // An auto-review's first finding on a Done to-do takes it back to review (reports.ts reopenOnFindings).
      const reopen =
        handout === 'review' && autoPending.size
          ? reopenOnFindings(applied.todos, rest, autoPending, (ref) => { const id = (applied.todos.find((t) => t.id === ref) ?? findByRef(applied.todos, ref, { moved }))?.id; return id && sent.has(id) ? id : undefined }, Date.now())
          : null
      const todos = (reopen?.todos ?? applied.todos) as Todo[]
      const changed = applied.changed || !!reopen?.reopened.length
      if (dropped.length) for (const entry of droppedLog(dropped)) orca.log(entry)
      for (const id of reopen?.reopened ?? []) {
        const todo = todos.find((t) => t.id === id)
        if (todo && !needsYou(todo)) orca.log(`Auto-review found something in ${todo.ref || id}, so it is back In review; its notes are full, so they do not say so`)
      }
      logTrimmed(trimmed, trims)
      // Only the lines of a to-do this file was handed, and of a kind it takes, move a run.
      const heard = rest.filter((r) => takes.includes(r.kind) && (r.kind === 'done' || r.kind === 'stuck') && sent.has((before.find((t) => t.id === r.ref) ?? findByRef(before, r.ref, { moved }))?.id ?? ''))
      for (const ref of unknown) orca.log(`An agent report in ${file} names no to-do Dandori asked to report there: ${ref}`)
      if (refused.length) for (const entry of refusedLog(file, refused)) orca.log(entry)
      // Full notes take no more: their whole text goes to the log here, before the inbox copy is deleted.
      const found: Unsaved = new Map()
      for (const { ref, text } of full) found.set(ref, (found.get(ref) ?? new Set()).add(text))
      for (const [ref, texts] of found) {
        for (const entry of unsavedLog(ref, [...texts])) orca.log(entry)
        unsaved.set(ref, new Set([...(unsaved.get(ref) ?? []), ...texts]))
      }
      if (changed) noteEdits(before, todos)
      const stored = changed ? await save(todos) : before
      for (const id of reopen?.decided ?? []) autoPending.delete(id)
      await runner.reported(heard, before, stored, moved)
      if (changed) unblocked(before, todos, true)
      // A done report of the work an agent was given starts the reviewer, when that is on; split, review and flesh reports never do.
      if (changed && handout === 'work') {
        const done = heard.flatMap((r) => (r.kind === 'done' ? [(before.find((t) => t.id === r.ref) ?? findByRef(before, r.ref, { moved }))?.id ?? ''] : []))
        autoReview(before, stored, new Set(done))
      }
    })
  /** One notification per to-do: review findings that did not fit, and notes the done gate cut (`trims`). */
  const sayNotesFull = async (unsaved: Unsaved, trims: Trims = new Map()): Promise<void> => {
    if ((!unsaved.size && !trims.size) || (await orca.settings.get(NOTIFICATIONS_SETTING)) === false || !orca.host.has('notifications.show')) return
    for (const ref of new Set([...trims.keys(), ...unsaved.keys()])) {
      const texts = [...(unsaved.get(ref) ?? [])]
      const cut = trims.get(ref)
      const notice = cut === undefined ? notesFullNotice(ref, texts) : notesTrimmedNotice(ref, cut, texts)
      await within(orca.host.call('notifications.show', notice), hostTiming.ms, 'a notification').catch((error: unknown) =>
        orca.log(`Could not show a notification (${(error as Partial<HostCallError>)?.code ?? 'failed'})`)
      )
    }
  }
  let reading: Promise<boolean> | null = null
  // A failure that repeats on every read is logged once, and again only once it changes or reads work again.
  let failing = ''
  const cutLogged = new Set<Handout>()
  /** Reads and applies the inbox once; whether to keep reading on the timer. */
  const readReports = (): Promise<boolean> =>
    (reading ??= (async () => {
      if (reportsStopped || !(await reportsOn()) || (await orca.storage.get(REPORTS_SENT_KEY)) !== true) return false
      const id = parseInstance(await orca.storage.get(REPORTS_INSTANCE_KEY))
      if (!id) return false
      const unsaved: Unsaved = new Map()
      const trims: Trims = new Map()
      // One notification per to-do for the whole read, also when its second half fails.
      let failed: { error: unknown } | null = null
      try {
        // One that cannot be read does not hold up the others.
        for (const handout of Object.keys(INBOXES) as Handout[]) {
          try {
            const { cut } = await readInbox(inboxFor(id, handout), (text, leftover) => applyText(handout, text, leftover, unsaved, trims))
            if (cut && !cutLogged.has(handout)) {
              cutLogged.add(handout)
              orca.log(`The agent report file ${INBOXES[handout].file} was over ${INBOX_READ_MAX / 1024} KiB: only its first lines were read`)
            }
          } catch (error) {
            failed ??= { error }
          }
        }
      } finally {
        await sayNotesFull(unsaved, trims)
      }
      runner.afterRead()
      if (failed) throw failed.error
      failing = ''
      return true
    })()
      .catch((error: unknown) => {
        const said = message(error)
        if (said !== failing) orca.log(`Could not read the agent reports: ${said}`)
        failing = said
        return true
      })
      .finally(() => {
        reading = null
      }))
  /**
   * Reads the inbox once more after any read already running: that one may have taken the inbox before a line the
   * caller needs was written (readReports hands back the running read).
   */
  const freshReports = async (): Promise<void> => {
    await reading
    await readReports()
  }
  const armReports = (): void => {
    if (reportsStopped || reportTimer !== undefined) return
    reportTimer = setTimeout(() => {
      reportTimer = undefined
      void readReports().then((keep) => keep && armReports())
    }, reportInbox.ms)
  }
  /**
   * Whether an agent in `workspaceId` runs on this computer and can write to its home folder: not a workspace on
   * another host (SSH, a remote runtime), and not one in WSL, whose shell cannot reach this computer's path.
   */
  const onThisComputer = (rows: readonly WorkspaceRow[], workspaceId: string): boolean => {
    const row = rows.find((w) => w.id === workspaceId)
    return !!row && (row.hostId === null || row.hostId === 'local') && !WSL_PATH.test(row.path)
  }
  /**
   * The report footer for `todo`, given to an agent in `workspaceId`, or null while the setting is off, for a
   * workspace not on this computer, or when the inbox folder cannot be made (an agent's `>>` makes no folder).
   * The first one gives this install its id; each remembers its to-do, so only that to-do's reports are applied.
   * `rows`: Orca's workspace list, when the caller has just read it.
   */
  const footerFor = async (todo: Todo, workspaceId: string, rows?: readonly WorkspaceRow[], typed?: string): Promise<string | null> => {
    if (!(await reportsOn())) return null
    const list = rows ?? (await orca.host.call('workspace.list').then((r) => r.workspaces, () => []))
    return onThisComputer(list, workspaceId) ? footerHere(todo, true, typed) : null
  }
  /**
   * `footer` after what an earlier agent did on `todo` (`continuationText`): it goes before the report footer, and not into a prompt the user typed.
   * `workspaceId`: where the new agent works, null when unknown; `skip`: a session key to pass over.
   */
  const withEarlier = (todo: Todo, workspaceId: string | null, footer: string | null, typed?: string, skip?: string): string | null => {
    if (typed !== undefined) return footer
    return [continuationText(todo, { workspaceId, ...(skip === undefined ? {} : { skip }) }, Date.now()), footer].filter(Boolean).join('\n\n') || null
  }
  /** The same, for an agent `here` (on this computer) or not: a new worktree, whose workspace does not exist yet. */
  const footerHere = async (todo: Todo, here: boolean, typed?: string): Promise<string | null> => {
    if (!here || !(await reportsOn())) return null
    const inbox = await handOut(todo, 'work')
    if (!inbox) return inbox
    const { done, total } = checklist(todo.description)
    return reportFooter(todo.ref || todo.id, inbox, total > done && (typed === undefined || typed.includes('- [ ]')) && (await ticksOn()))
  }
  /** Makes the inbox folder, remembers that `todo` was handed `handout` and starts reading; that inbox, or null when the folder cannot be made. */
  const handOut = (todo: Pick<Todo, 'id'>, handout: Handout): Promise<string | null> =>
    serial(async () => {
      const path = inboxFor(await instanceId(), handout)
      try {
        await mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true, mode: 0o700 })
      } catch (error) {
        orca.log(`Could not make the agent report folder: ${message(error)}`)
        return null
      }
      const { key } = INBOXES[handout]
      await orca.storage.set(key, withSent(parseSent(await orca.storage.get(key)), todo.id))
      if ((await orca.storage.get(REPORTS_SENT_KEY)) !== true) await orca.storage.set(REPORTS_SENT_KEY, true)
      armReports()
      return path
    })
  /** This install's random id, made on first use: its report inbox and request folder are under it. Call it inside `serial`. */
  const instanceId = async (): Promise<string> => {
    let id = parseInstance(await orca.storage.get(REPORTS_INSTANCE_KEY))
    if (!id) {
      id = newInstance()
      await orca.storage.set(REPORTS_INSTANCE_KEY, id)
    }
    return id
  }
  // Run steps (run.ts): Start's launch for each step, moved on by the reports and the agent's status. Its handlers are
  // the panel's only: the agent CLI cannot start a run.
  const showNotice = async (notice: Notice): Promise<void> => {
    if (stopped || (await orca.settings.get(NOTIFICATIONS_SETTING)) === false || !orca.host.has('notifications.show')) return
    await within(orca.host.call('notifications.show', { ...notice, body: clip(notice.body) }), hostTiming.ms, 'a notification')
  }
  const runner = createRunner({
    load,
    serial,
    read: () => orca.storage.get(RUNS_KEY),
    write: (runs) => orca.storage.set(RUNS_KEY, runs),
    reportsOn,
    checking: (id) => checks.has(id),
    starting: (id) => launching.has(id) || replying.has(id),
    freshRead: () => freshReports(),
    workspace: async (workspaceId) => {
      const { workspaces: rows } = await host('list workspaces', orca.host.call('workspace.list'))
      const found = rows.find((w) => w.id === workspaceId)
      if (!found) return { why: `no workspace with id ${workspaceId}; pick one from workspaces.list` }
      const name = found.project ?? found.name
      return onThisComputer(rows, workspaceId) ? { name } : { why: `An agent in ${name} cannot report back: pick a workspace on this computer` }
    },
    agents: agentsIn,
    launch: async (step, workspaceId, agent, wanted) => {
      const workspace = (await workspaces()).find((w) => w.id === workspaceId)
      if (!workspace) throw new Error('its workspace is not open in Orca')
      const terminalId = await launchOn(step, workspace, agent, wanted)
      // As with Start: an agent has it, so it leaves the queue.
      if (terminalId !== null) await agentQueue.forget(new Set([step.id]))
      return terminalId
    },
    // A file deleted or a list line taken out, before the poll read it: the list still has the to-do.
    inFile: async (todo) => {
      const project = todo.project ? findProject(await loadProjects(), todo.project) : undefined
      if (!project || !isConnected(project)) return true
      const path = Object.entries(await loadSynced()).find(([, record]) => record.id === todo.id && !record.left)?.[0]
      if (!path) return true
      const list = splitListPath(path)
      const text = await readText(list?.file ?? path)
      return text !== null && (!list || parseList(text).items.some((item) => item.key === list.key))
    },
    link: async (stepId, workspaceId, agent, terminalId) => {
      const workspace = (await workspaces()).find((w) => w.id === workspaceId) ?? { id: workspaceId, name: workspaceId, branch: null, project: null }
      const before = await load()
      const linked = linkSession(before, stepId, startedIn(workspace, agent, terminalId), Date.now())
      if (!linked) throw new Error('the step is gone')
      noteEdits(before, linked.todos)
      await save(linked.todos)
    },
    notify: showNotice,
    log: (line) => orca.log(line),
    timing: runTiming
  })
  stopRuns = runner.deactivate

  const agentQueue = createQueue({
    serial,
    load,
    read: () => orca.storage.get(QUEUE_KEY),
    write: (state) => orca.storage.set(QUEUE_KEY, state),
    resumeOn: async () => (await orca.settings.get(QUEUE_RESUME_SETTING)) === true,
    readResume: () => orca.storage.get(QUEUE_RESUME_KEY),
    writeResume: (at) => orca.storage.set(QUEUE_RESUME_KEY, at),
    refusal: async () => {
      return noCreate('the queue') ?? ((await reportsOn()) ? null : 'turn on Agent reports in Settings')
    },
    // Each in a worktree of its own, so two never write into one folder.
    // As your Start, so neither starts a second agent while the other's is on its way.
    launch: (todo, agent, base) =>
      launchesAlone(todo.id, 'start', async () => {
        const target = await worktreeFor(todo, await codeFolderOf(todo))
        if (target && !('reason' in target) && !((target.project.hostId === null || target.project.hostId === 'local') && !WSL_PATH.test(target.project.path)))
          throw new Error(`an agent in ${target.project.name} cannot report back: it is not on this computer`)
        await runner.interrupt(todo.id, (ref) => `another agent was started on ${ref}`)
        // The blocker's worktree may be gone since this was queued, and its branch with it: then from the project's own.
        const open = base ? await orca.host.call('workspace.list').catch(() => null) : null
        const project = target && !('reason' in target) ? target.project.id : null
        const there = !open || open.truncated || open.workspaces.some((w) => w.branch === base && (!project || !w.projectId || w.projectId === project))
        const after = await startInWorktree(todo, agent, there ? base : undefined)
        const session = after.sessions[0]
        return { workspaceId: session.workspaceId, terminalId: session.terminalId }
      }),
    agents: agentsIn,
    checking: (id) => checks.has(id),
    held: (id) => runner.isHeld(id) || runner.isStarting(id) || launching.has(id) || replying.has(id),
    notify: (body) => showNotice({ title: 'To-do queue', body }),
    log: (line) => orca.log(line),
    timing: runTiming
  })
  stopQueue = agentQueue.stop
  // Not awaited: a caller may be in the write queue, which the queue takes too.
  unblocked = (before, next, start) => {
    void orca.host
      .call('workspace.list')
      .then((w) => w.workspaces, () => [])
      .then((rows) => agentQueue.released(before, next, start, rows.flatMap((row) => (row.branch ? [row.branch] : []))))
      .catch((error: unknown) => orca.log(`Could not queue what stopped waiting (${message(error)})`))
  }
  orca.panels.handle('queue.after', async (input) => {
    const { agent } = fields(input)
    const name = agent === null ? null : textOf(input, 'agent', 'an agent name, such as "claude" or "codex", or null')
    await agentQueue.after((await todoOf(idOf(input))).id, name)
    return null
  })
  void agentQueue.restore().catch((error: unknown) => orca.log(`Could not read the queue (${message(error)})`))
  orca.panels.handle('queue.add', async (input) => {
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    await agentQueue.add((await todoOf(idOf(input))).id, agent)
    return null
  })
  orca.panels.handle('queue.remove', async (input) => {
    await agentQueue.remove(idOf(input))
    return null
  })
  orca.panels.handle('queue.start', async (input) => {
    await agentQueue.start(fields(input).limit)
    return null
  })
  orca.panels.handle('queue.pause', async () => {
    await agentQueue.pause()
    return null
  })
  // Palette and shortcut commands. Orca shows nothing of what one returns, so what has no visible effect is a notification.
  // A reply names to-dos: it is clipped as every notice is, and the log gets only the error code.
  const reply = async (body: string): Promise<void> => {
    if (!orca.host.has('notifications.show')) return
    await within(orca.host.call('notifications.show', { title: 'Dandori', body: clip(body) }), hostTiming.ms, 'a notification').catch((error: unknown) =>
      orca.log(`Could not show a notification (${errorCode(error)})`)
    )
  }
  orca.commands.register('dandori.needsYou', async () => {
    try {
      // As the status bar counts them: an agent whose terminal is gone needs no one.
      const needing = (await forNotices()).shown.filter(needsYou)
      const [waiting] = needing.flatMap((t) => t.sessions.filter(agentNeedsYou)).sort((a, b) => b.at - a.at)
      if (!waiting) {
        const [todo] = needing
        const line = todo?.notes.split(/\r?\n/).find((l) => l.startsWith(NEEDS_YOU_LINE))
        return reply(todo ? `${todo.ref || todo.title} needs you:${line!.slice(NEEDS_YOU_LINE.length)}` : 'No to-do needs you')
      }
      if (waiting.terminalId) {
        const focus = await orca.host.call('terminal.focus', { terminalId: waiting.terminalId }).catch(() => ({ focused: false }))
        if (focus.focused) return
      }
      await host(`open ${waiting.workspace}`, orca.host.call('workspace.open', { workspaceId: waiting.workspaceId }))
    } catch (error) {
      await reply(message(error))
    }
  })
  // A plugin can neither open its panel nor put typing in it, so the request is stored and the reply says both.
  orca.commands.register('dandori.newNote', async () => {
    try {
      if ((await orca.settings.get(NOTES_SETTING)) === false) return reply('The Scratchpad pane is off: turn it on in Dandori’s Settings, then run New note again')
      await orca.storage.set(NEW_NOTE_KEY, { at: Date.now() })
      await reply('New note: open Dandori in the right sidebar, then click the note’s editor to type')
    } catch (error) {
      await reply(message(error))
    }
  })
  orca.commands.register('dandori.startQueue', async () => {
    try {
      const found = await agentQueue.startIfIdle()
      if (found === 'running') return reply('The queue is already running')
      if (found === 'empty') return reply('Nothing waits in the queue: add to-dos to it in the Dandori sidebar')
      await reply(`Queue started, ${found} waiting`)
    } catch (error) {
      await reply(message(error))
    }
  })

  // Orca's Checks panel is the active workspace's, so the session's is shown first. The action toggles: a shown one closes.
  orca.panels.handle('sessions.checks', async (input) => {
    const todoKey = idOf(input)
    const key = textOf(input, 'key', 'a session key from the to-do’s sessions')
    const session = (await todoOf(todoKey)).sessions.find((s) => sessionKey(s) === key)
    if (!session) throw invalid(`to-do ${todoKey} has no session ${key}`)
    await host(`open ${session.workspace}`, orca.host.call('workspace.open', { workspaceId: session.workspaceId }))
    await host('toggle Orca’s Checks panel', orca.host.call('commands.run', { action: 'sidebar.checks.toggle' }))
    return null
  })

  // First in the write queue, so a run left by the last worker is over before anything else moves.
  void runner.restore().catch((error: unknown) => orca.log(`Could not end the runs left over: ${message(error)}`))

  // Check commands (check.ts): a `done` for a project with one is held until the command passes.
  const checks = createChecks({
    serial,
    read: () => orca.storage.get(CHECKS_KEY),
    write: (pending) => orca.storage.set(CHECKS_KEY, pending),
    target: async (pending) => {
      const todo = (await load()).find((t) => t.id === pending.id)
      if (!todo || isDone(todo) || overtaken(pending, todo)) return null
      const projects = await loadProjects()
      const command = checkOf(projects, todo)
      // The command was cleared while this waited: nothing to pass.
      if (!command) return { command: 'exit 0', cwd: homedir() }
      const { workspaces: rows } = await host('list workspaces', orca.host.call('workspace.list'))
      // Where its latest agent worked (only within this project's repo or code folder), else the project's code folder.
      const project = findProject(projects, todo.project!)
      const belongs = (w: WorkspaceRow): boolean => {
        if (!project) return false
        if (project.repo && w.project && repoKey(w.project) === repoKey(project.repo)) return true
        if (project.codeFolder && workspaceFor(project.codeFolder, [w]) !== null) return true
        if (!project.repo && w.project && w.project.toLowerCase() === project.name.toLowerCase()) return true
        return !project.repo && !project.codeFolder
      }
      const linked = todo.sessions.flatMap((s) => (onThisComputer(rows, s.workspaceId) ? rows.filter((w) => w.id === s.workspaceId && belongs(w)) : []))[0]
      const cwd = linked?.path ?? project?.codeFolder
      return cwd ? { command, cwd } : { why: 'there is no workspace on this computer to run it in: link a session, or set the project’s code folder' }
    },
    settle: async (pending, outcome) => {
      const before = await load()
      await runner.verify(before)
      const todo = before.find((t) => t.id === pending.id)
      if (!todo || isDone(todo) || overtaken(pending, todo)) return
      const report: Report = outcome.ok
        ? { kind: 'done', ref: todo.id, text: pending.text }
        : { kind: 'stuck', ref: todo.id, text: `the check failed (${outcome.why})` }
      const gate = outcome.ok && (await gateOn())
      // A CLI tick ends a run, as it does with no check: it is saved as a change, not heard as the run's report.
      // With the done gate holding the to-do it is a report instead: it goes to review below.
      if (outcome.ok && pending.cli && !(gate && doneGate(todo, true, 'agent').hold)) {
        const ticked = updateTodo(before, todo.id, { status: 'done', doneBy: pending.by ?? undefined }, Date.now())
        if (!ticked) return
        // And the next step is made ready, as `dandori done` does with no check.
        const again = todo.repeat ? nextId(todo.id, todo.due) : undefined
        const free = todo.parentId ? stepAfter(stepsOf(ticked.todos, todo.parentId), todo.id, ticked.todos, again).free : undefined
        const next = free?.status === 'backlog' ? (updateTodo(ticked.todos, free.id, { status: 'ready' }, Date.now())?.todos ?? ticked.todos) : ticked.todos
        noteEdits(before, next)
        await runner.verify(await save(next))
        // Passed its check, but ticked by the CLI: nothing starts from it.
        unblocked(before, next, false)
        return
      }
      const applied = applyReports(before, [report], Date.now(), new Set([todo.id]), { gate })
      const next = applied.todos
      if (applied.dropped.length) for (const entry of droppedLog(applied.dropped)) orca.log(entry)
      if (next === before) return
      logTrimmed(applied.trimmed)
      noteEdits(before, next)
      const stored = await save(next)
      await runner.reported([report], before, stored, (await loadRefs()).moved)
      unblocked(before, next, true)
      // Its check passed: the to-do stays Done, as a done report would leave it, and another agent may review it.
      if (outcome.ok) autoReview(before, stored, new Set([todo.id]))
    },
    log: (line) => orca.log(line),
    timing: checkTiming
  })
  stopChecks = checks.stop
  void checks.restore().catch((error: unknown) => orca.log(`Could not end the checks left over: ${message(error)}`))

  /**
   * The agent CLI's `done` of a to-do the done gate holds: to review with its Needs you line, as a `done` report would.
   * `held` says whether it did. It decides on the list as it is now, inside `serial`: when nothing is open any more (a
   * tick or a description change got in first), the gate is off, or the to-do is done, nothing is changed and `held` is false.
   * Call it inside `serial`.
   */
  const holdDone = async (id: string): Promise<{ todo: Todo; held: boolean }> => {
    const before = await load()
    await runner.verify(before)
    const todo = before.find((t) => t.id === id)
    if (!todo) throw invalid(`no to-do with id ${id}`)
    if (isDone(todo) || !(await gateOn()) || !doneGate(todo, true, 'agent').hold) return { todo, held: false }
    const report: Report = { kind: 'done', ref: todo.id, text: '' }
    const applied = applyReports(before, [report], Date.now(), new Set([todo.id]), { gate: true })
    const next = applied.todos
    if (next === before) return { todo, held: true }
    logTrimmed(applied.trimmed)
    noteEdits(before, next)
    await runner.reported([report], before, await save(next), (await loadRefs()).moved)
    unblocked(before, next, true)
    return { todo: next.find((t) => t.id === id) ?? todo, held: true }
  }

  // The CLI's `done` passes the same check; a tick in the panel is yours and passes none.
  const update = forCli.get('todos.update')!
  forCli.set('todos.update', async (input) => {
    const { status, by, ...others } = fields(input)
    if (status !== 'done') return update(input)
    const key = idOf(input)
    const patch = parsePatch(input)
    if (typeof patch === 'string') throw invalid(patch)
    const todo = byIdOrRef(await load(), key)
    // Whoever asks here is an agent: the done gate holds its done while its checklist has an open item.
    const holds = (t: Todo | undefined): t is Todo => !!t && !isDone(t) && doneGate(t, true, 'agent').hold
    const rest = Object.keys(others).some((k) => k !== 'id')
    if (holds(todo) && (await gateOn())) {
      // This channel is read every fraction of a second, the inbox every few seconds: a `tick` the agent wrote
      // just before its `done` may not be applied yet, so it is read first (outside `serial`, which it takes).
      await freshReports()
    }
    const doneOnly = { id: others.id, status, ...(by === undefined ? {} : { by }) }
    // Decide done-gate, check-command queueing, and the final save atomically inside one `serial` turn to prevent TOCTOU bypass and avoid double-writes.
    const outcome = await serial(async () => {
      let current = byIdOrRef(await load(), key)
      if (!current || isDone(current)) {
        let before: readonly Todo[] = []
        const result = await updateOneUnlocked(input, (todos) => (before = todos))
        return { kind: 'done' as const, todo: result, before }
      }
      let savedRest = false
      if ((await gateOn()) && doneGate(current, true, 'agent').hold) {
        if (rest) {
          await updateOneUnlocked(others)
          savedRest = true
        }
        const result = await holdDone(current.id)
        if (result.held) return { kind: 'held' as const, todo: result.todo }
        // Nothing was open any more (this request's own description, or a tick, got in first): a `done` as with no gate.
        current = byIdOrRef(await load(), key)
        if (!current || isDone(current)) {
          let before: readonly Todo[] = []
          const result = await updateOneUnlocked(savedRest ? doneOnly : input, (todos) => (before = todos))
          return { kind: 'done' as const, todo: result, before }
        }
      }
      if (checkOf(await loadProjects(), current)) {
        if (rest && !savedRest) await updateOneUnlocked(others)
        const after = byIdOrRef(await load(), key) ?? current
        await checks.add([{ id: after.id, cli: true, by: patch.doneBy ?? null, text: '', status: after.status, project: after.project ?? '' }])
        return { kind: 'checking' as const, todo: after }
      }
      let before: readonly Todo[] = []
      const result = await updateOneUnlocked(savedRest ? doneOnly : input, (todos) => (before = todos))
      return { kind: 'done' as const, todo: result, before }
    })
    if (outcome.kind === 'held') return { ...outcome.todo, held: true }
    if (outcome.kind === 'checking') return { ...outcome.todo, checking: true }
    unblocked(outcome.before, withOne(outcome.before, outcome.todo), false)
    return outcome.todo
  })

  // The agent CLI (cli.ts): while its setting is on, the request folder is read every cliTiming.ms and each request
  // is answered by the panel's own handler. Off (the default): no timer, no file.
  const home = (): string => reportInbox.home ?? homedir()
  const cliOn = async (): Promise<boolean> => (await orca.settings.get(CLI_SETTING)) === true
  let cliTimer: ReturnType<typeof setTimeout> | undefined
  let cliDir: string | null = null
  let cliFailing = ''
  let cliStopped = false
  /** Until then the folder is read every `cliTiming.fastMs`. */
  let cliFastUntil = 0
  // Start, stop and each pass run one after another.
  let cliWork: Promise<void> = Promise.resolve()
  const cliDo = (step: () => Promise<void>): Promise<void> =>
    (cliWork = cliWork.then(step).then(
      () => {
        cliFailing = ''
      },
      (error: unknown) => {
        const said = message(error)
        if (said !== cliFailing) orca.log(`The agent CLI channel failed: ${said}`)
        cliFailing = said
      }
    ))
  const cliPass = async (): Promise<void> => {
    if (!cliDir) return
    const found = await waiting(cliDir)
    if (!found) return makeCliDir(cliDir)
    // Asked again only when there is something to do, so a missed change never leaves an off channel answering.
    if (found.requests.length && (await cliOn())) {
      await serveRequests(cliDir, found.requests, async (name, data) => forCli.get(name)!(data))
      cliFastUntil = Date.now() + cliTiming.fastForMs
    }
    if (found.leftovers.length) await sweep(cliDir, found.leftovers, Date.now())
  }
  const armCli = (): void => {
    if (cliStopped || !cliDir || cliTimer !== undefined) return
    cliTimer = setTimeout(() => {
      void cliDo(cliPass).then(() => {
        cliTimer = undefined
        armCli()
      })
    }, Date.now() < cliFastUntil ? cliTiming.fastMs : cliTiming.ms)
  }
  const disarmCli = (): void => {
    clearTimeout(cliTimer)
    cliTimer = undefined
    cliDir = null
    cliFastUntil = 0
  }
  /** The install id the pointer was written with in this run, so stopping takes it back and a run that wrote none reads no file. */
  let pointed: string | null = null
  let cliRetry: ReturnType<typeof setTimeout> | undefined
  const applyCliSetting = async (): Promise<void> => {
    clearTimeout(cliRetry)
    if (cliStopped) return
    if (await cliOn()) {
      try {
        const id = await serial(instanceId)
        const dir = cliDirOf(home(), id)
        await makeCliDir(dir)
        await writePointer(home(), id)
        pointed = id
        cliDir = dir
        return armCli()
      } catch (error) {
        // Held or in the way for now: tried again, not dead until the setting is toggled.
        if (!cliStopped) cliRetry = setTimeout(() => void cliDo(applyCliSetting), cliTiming.retryMs)
        throw error
      }
    }
    disarmCli()
    const id = parseInstance(await orca.storage.get(REPORTS_INSTANCE_KEY))
    if (id) await removePointer(home(), id)
    pointed = null
  }
  stopCli = async () => {
    cliStopped = true
    clearTimeout(cliRetry)
    disarmCli()
    await cliWork
    // A stopped or disabled plugin answers nothing: the CLI is not left pointing at it.
    if (pointed) await removePointer(home(), pointed).catch((error: unknown) => orca.log(`Could not remove the agent CLI pointer: ${message(error)}`))
  }
  // Read at start only when on: an off setting touches no file.
  void cliDo(async () => {
    if (await cliOn()) await applyCliSetting()
  })
  // The command for Settings and the Guide: this plugin's own folder holds the CLI.
  orca.panels.handle('cli.info', () => ({ command: `node "${fileURLToPath(new URL('../bin/dandori.mjs', import.meta.url)).replace(/\\/g, '/')}"` }))

  track(
    orca.settings.onDidChange(({ key }) => {
      if (stopped) return
      if (key === CLI_SETTING) void cliDo(applyCliSetting)
      if (key === REPORTS_SETTING) void readReports().then((keep) => keep && armReports())
      if (key === QUEUE_RESUME_SETTING)
        void orca.settings
          .get(QUEUE_RESUME_SETTING)
          .then((on) => (on === true ? undefined : agentQueue.dropResume()))
          .catch((error: unknown) => orca.log(`Could not cancel the queue's resume (${message(error)})`))
    })
  )
  void readReports().then((keep) => keep && armReports())

  // Most writes leave the counts as they were: the item is sent only when it changed (a failed send is retried next time).
  // One at a time, so an older read never lands after a newer one.
  let lastStatus = ''
  let statusing = Promise.resolve()
  /** The agent terminals Orca lists now, asked at most once a second for the status bar and notifications together; null when unknown (nothing is dropped). */
  let live: { at: number; terminals: Promise<LiveTerminals | null> } | null = null
  const liveTerminals = (): Promise<LiveTerminals | null> => {
    if (stopped) return Promise.resolve(null)
    if (live && Date.now() - live.at < 1000) return live.terminals
    const terminals = within(listAgents(), hostTiming.ms, 'listing the agents').then(
      ({ agents, failed }) => ({ terminals: agents.map((a) => a.terminalId), failed }),
      () => null
    )
    live = { at: Date.now(), terminals }
    return terminals
  }
  /** The stored list, and as the status bar and notifications show it (`shown`): an agent whose terminal is gone needs no one. */
  const forNotices = async (): Promise<{ todos: Todo[]; shown: Todo[] }> => {
    const [todos, terminals] = await Promise.all([load(), liveTerminals()])
    return { todos, shown: terminals ? withoutGoneAgents(todos, terminals) : todos }
  }
  // A send that timed out can still land after a newer one: then the newest item is sent again.
  const updateBar = lastSentWins(
    (item: { id: string; text: string; tooltip: string; tone: 'neutral' | 'warning'; visible: boolean }) => orca.host.call('statusBar.update', item),
    () => {
      if (stopped) return
      lastStatus = ''
      refreshStatus()
    }
  )
  const sendStatus = async (): Promise<void> => {
    if (stopped) return
    const item = { id: STATUS_ITEM, ...statusBarText((await forNotices()).shown), visible: true }
    if (stopped) return
    const key = JSON.stringify(item)
    if (key === lastStatus) return
    lastStatus = key
    await within(updateBar(item), hostTiming.ms, 'the status bar update').catch((error: unknown) => {
      lastStatus = ''
      throw error
    })
  }
  const refreshStatus = (): void => {
    if (stopped) return
    statusing = statusing
      .then(sendStatus)
      .catch((error: unknown) => orca.log(`Could not update the status bar item: ${error instanceof Error ? error.message : 'failed'}`))
  }
  // One check at a time, so an event cannot notify twice; the log names only the error code, never a to-do.
  const errorCode = (error: unknown): string => (error as Partial<HostCallError>)?.code ?? 'failed'
  const notify = async (): Promise<void> => {
    if (stopped) return
    const before = parseNotified(await orca.storage.get(NOTIFIED_KEY))
    if (stopped) return
    const { todos, shown } = await forNotices()
    if (stopped) return
    const { notices, record } = planNotices(todos, before, Date.now(), shown)
    if (before === null || !sameNotified(before, record)) await orca.storage.set(NOTIFIED_KEY, record)
    if (stopped) return
    await show(notices)
  }
  const show = async (notices: readonly Notice[]): Promise<void> => {
    if (stopped || !notices.length || (await orca.settings.get(NOTIFICATIONS_SETTING)) === false || !orca.host.has('notifications.show')) return
    for (const notice of notices) {
      if (stopped) return
      await within(orca.host.call('notifications.show', notice), hostTiming.ms, 'a notification').catch((error: unknown) =>
        orca.log(`Could not show a notification (${errorCode(error)})`)
      )
    }
  }
  /** Told once, when a usage limit's reset time has come. Nothing is resumed. */
  const notifyResets = async (): Promise<void> => {
    if (stopped) return
    const reset = await serial(async () => {
      if (stopped) return []
      const before = await load()
      const taken = takeResets(before, Date.now())
      if (!taken) return []
      await runner.verify(before)
      runner.remark(await save(taken.todos))
      return taken.reset
    })
    if (stopped) return
    await show(reset.map((t) => resetNotice(t.ref || t.id, t.title)))
  }
  const notifyDue = async (): Promise<void> => {
    if (stopped) return
    await notifyResets()
    if (stopped) return
    const stored = await readChunked(orca.storage, DUE_TOLD_KEY)
    const before = Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : null
    const todos = await load()
    if (stopped) return
    const { notices, record } = planDue(todos, before, Date.now(), dueTiming.hour)
    if (before === null || before.join('\n') !== record.join('\n')) await writeChunked(orca.storage, DUE_TOLD_KEY, record)
    if (stopped) return
    // A snooze that ended: told once. Written only when it changed, so the storage change it makes is not a loop.
    const storedSnooze = await readChunked(orca.storage, SNOOZE_TOLD_KEY)
    const seen = Array.isArray(storedSnooze) ? storedSnooze.filter((key): key is string => typeof key === 'string') : null
    const woke = planWake(todos, seen, Date.now())
    if (seen === null || seen.join('\n') !== woke.record.join('\n')) await writeChunked(orca.storage, SNOOZE_TOLD_KEY, woke.record)
    if (stopped) return
    await show([...notices, ...woke.notices])
  }
  let notifying = Promise.resolve()
  const checkNotices = (): void => {
    if (stopped) return
    notifying = notifying.then(notify).catch((error: unknown) => orca.log(`Could not check notifications (${errorCode(error)})`))
    checkDue()
  }
  const checkDue = (): void => {
    if (stopped) return
    notifying = notifying.then(notifyDue).catch((error: unknown) => orca.log(`Could not check the due dates (${errorCode(error)})`))
  }
  // A day can turn with no change to the list: the clock is looked at too.
  let dueTimer: number | undefined
  let dueStopped = false
  let day = localDay(Date.now())
  const armDue = (): void => {
    if (dueStopped || stopped) return
    dueTimer = setTimeout(() => {
      if (dueStopped || stopped) return
      checkDue()
      // The overdue count changes with the day.
      if (localDay(Date.now()) !== day) {
        day = localDay(Date.now())
        refreshStatus()
      }
      armDue()
    }, dueTiming.ms)
  }
  stopDue = () => {
    dueStopped = true
    clearTimeout(dueTimer)
    dueTimer = undefined
  }
  armDue()

  track(
    orca.storage.onDidChange(({ key }) => {
      if (stopped || key !== STORAGE_KEY) return
      quiet.clear()
      refreshStatus()
      checkNotices()
      // A person's change to a run's step or parent ends it.
      if (runner.running()) void serial(async () => runner.verify(await load())).catch((error: unknown) => orca.log(`Could not check the runs: ${message(error)}`))
    })
  )
  refreshStatus()
  checkNotices()
}
