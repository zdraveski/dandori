// Async detail/workspace/agent loaders and transient send/copy feedback for the panel and board UI.
import type { Entry as ActivityEntry } from '../../activity'
import type { EffortSummary } from '../../effort'
import { parseEvidence, type Evidence } from '../../evidence'
import { parentOf, type Todo } from '../../model'
import { isConnected, type Project } from '../../projects'
import { agentContext } from '../agent-context'
import type { ReportEffort } from '../report'
import { patiently } from '../startup'
import { agentName, type Copied, type PastSession, type RunningAgent, type SendNote, type WorkspaceOption } from '../view'
import { fieldsOf, parseFolder, parseRecent, parseRunning, parseWorkspaces, type FileRef, type FolderInfo } from './parsers'

export type ActivityLogState = {
  id: string
  entries: ActivityEntry[]
  estimate?: number
  spent?: number
  tokens?: number
  failed?: boolean
}

export type EvidenceState = {
  id: string
  data: Evidence | null
  busy?: boolean
}

export type WorkspaceListState = {
  workspaces: WorkspaceOption[]
  focused: string | null
}

export type CopiedState = {
  what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report'
  result: Copied
}

export type DetailsLoadersDeps = {
  orca: typeof globalThis.orca
  getTodos: () => Todo[]
  getProjects: () => Project[]
  getSelected: () => Todo | undefined
  getSelectedId: () => string | null
  render: () => void
  revealMenu: () => void
  own: (request: Promise<unknown>) => Promise<unknown>
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  showError: (message: string | null) => void
  showFailure: (error: unknown, fallback: string, again?: (() => void) | null) => void
  announce: (text: string) => void
}

const NOTE_MS = 3000
const NOTE_FADE_MS = 200
const COPIED_MS = 1500

export function createDetailsLoadersController(deps: DetailsLoadersDeps) {
  const { orca, getTodos, getProjects, getSelected, getSelectedId, render, revealMenu, own, run, showError, showFailure, announce } = deps

  let workspaceList: WorkspaceListState | null = null
  /** The workspaces as last read, kept when a details opening clears `workspaceList`, so the Notes pane can always ask. */
  let knownList: WorkspaceListState | null = null
  let recent: PastSession[] | null = null
  /** The picked Start workspace; the one holding the code folder, else the focused one, until then. */
  let startIn: string | null = null
  /** Where Start's agent works, for the to-do as `folderFor` stamps it; null while loading. */
  let folderInfo: FolderInfo | null = null
  let folderFor: string | null = null
  /** The stamp `folderInfo` answers: until it is the open to-do's, the workspace to start in is not known. */
  let folderAnswered: string | null = null
  /** Rises with each New worktree click, so a `todos.folder` answer asked before it does not undo it. */
  let worktreeClicks = 0
  /** Drops answers meant for an earlier details opening. */
  let agentLoads = 0
  /** The Send menu's agents, loaded each time it opens; null while loading. */
  let running: RunningAgent[] | null = null
  let runningError: string | null = null
  /** The to-dos being sent to a running agent. */
  const sendingIds = new Set<string>()
  const movingFileIds = new Set<string>()
  /** The last send's outcome, a quiet line that fades. */
  let sendNote: SendNote | null = null
  let noteTimer: ReturnType<typeof setTimeout> | undefined
  /** Copy feedback in the details. */
  let copied: CopiedState | null = null
  let copiedTimer: ReturnType<typeof setTimeout> | undefined
  /** The open to-do's file, asked once per id and ref (which name the file). */
  let todoFile: { id: string; ref: string; file: Promise<FileRef | null> } | null = null

  /** The open to-do's folder is still being looked up, so where its agent starts is not known. */
  function folderPending(): boolean {
    const todo = getSelected()
    return !!todo && !!workspaceList && folderAnswered !== folderStamp(todo)
  }

  function startWorkspace(): string | null {
    if (!workspaceList || folderPending()) return null
    const ids = workspaceList.workspaces.map((w) => w.id)
    return [startIn, folderInfo?.workspaceId ?? null, workspaceList.focused].find((id) => id !== null && ids.includes(id)) ?? ids[0] ?? null
  }

  /** What the code folder depends on, so a change asks again. */
  const folderStamp = (todo: Todo): string => {
    const parent = parentOf(getTodos(), todo)
    const project = getProjects().find((p) => p.name.toLowerCase() === (todo.project ?? parent?.project ?? '').toLowerCase())
    return JSON.stringify([todo.id, todo.codeFolder ?? '', parent?.codeFolder ?? '', project?.name ?? '', project?.codeFolder ?? '', project?.repo ?? ''])
  }

  /** The log of the open to-do, as last read; `activityFor` names the read it came from (the to-do's id, change time, wait and project). */
  let activityLog: ActivityLogState | null = null
  /** An estimate the worker refused, by to-do id: what was typed and why, kept until it is fixed or cleared. */
  const estimateErrors = new Map<string, { typed: string; why: string }>()
  let activityFor = ''
  function loadActivity(id: string, stamp: string): void {
    activityFor = stamp
    patiently(() => orca.plugin.request('todos.activity', { id })).then(
      (result) => {
        if (activityFor !== stamp) return
        const got = result as { entries?: unknown; estimate?: unknown; spent?: unknown; tokens?: unknown }
        activityLog = {
          id,
          entries: Array.isArray(got?.entries) ? (got.entries as ActivityEntry[]) : [],
          ...(typeof got?.estimate === 'number' ? { estimate: got.estimate } : {}),
          ...(typeof got?.spent === 'number' ? { spent: got.spent } : {}),
          ...(typeof got?.tokens === 'number' ? { tokens: got.tokens } : {})
        }
        render()
      },
      () => {
        if (activityFor !== stamp) return
        // What was read of this to-do before stays; without any, the log and the estimate say they are unknown, not empty.
        if (activityLog?.id !== id) activityLog = { id, entries: [], failed: true }
        render()
      }
    )
  }

  /** Lazy Review evidence for the open In review to-do. */
  let evidenceState: EvidenceState | null = null
  let evidenceFor = ''
  let evidenceRun = 0
  function loadEvidence(id: string, stamp: string, opts: { refresh?: boolean; includePr?: boolean; redraw?: boolean } = {}): void {
    evidenceFor = stamp
    const runId = ++evidenceRun
    if (evidenceState?.id === id) {
      evidenceState = { ...evidenceState, busy: true }
      if (opts.redraw) render()
    }
    orca.plugin
      .request('todos.evidence', { id, ...(opts.refresh ? { refresh: true } : {}), ...(opts.includePr ? { includePr: true } : {}) })
      .then(
        (result) => {
          if (runId !== evidenceRun || evidenceFor !== stamp) return
          evidenceState = { id, data: parseEvidence(result), busy: false }
          if (opts.refresh || opts.includePr) showError(null)
          render()
        },
        (error: unknown) => {
          if (runId !== evidenceRun || evidenceFor !== stamp) return
          if (evidenceState?.id === id) evidenceState = { ...evidenceState, busy: false }
          if (opts.refresh || opts.includePr) {
            showFailure(error, opts.includePr ? 'Could not check PR status.' : 'Could not refresh review evidence.', () => {
              if (getSelectedId() === id && evidenceFor === stamp) loadEvidence(id, stamp, opts)
            })
          }
          render()
        }
      )
  }

  /** Lazy effort summary for the Standup report; invalidated on EFFORT_KEY change or leaving/re-entering report. */
  let reportEffort: ReportEffort = undefined
  let reportEffortFor = ''
  function loadReportEffort(stamp: string): void {
    reportEffortFor = stamp
    patiently(() => orca.plugin.request('effort.all')).then(
      (result) => {
        if (reportEffortFor !== stamp) return
        reportEffort = typeof result === 'object' && result !== null && !Array.isArray(result) ? (result as EffortSummary) : {}
        render()
      },
      () => {
        if (reportEffortFor !== stamp) return
        if (!reportEffort) reportEffort = 'failed'
        render()
      }
    )
  }

  function loadFolder(todo: Todo, stamp: string): void {
    const load = agentLoads
    const clicks = worktreeClicks
    folderFor = stamp
    orca.plugin.request('todos.folder', { id: todo.id }).then(
      (result) => {
        if (load !== agentLoads || folderFor !== stamp) return
        const next = parseFolder(result)
        const mine = folderInfo?.worktree
        // A click since this was asked wins over the stored choice the answer carries.
        if (clicks !== worktreeClicks && next.worktree && mine && mine.projectId === next.worktree.projectId) {
          next.worktree = { ...next.worktree, on: mine.on }
        }
        folderInfo = next
        folderAnswered = stamp
        render()
      },
      () => {
        if (load !== agentLoads || folderFor !== stamp) return
        folderInfo = { folder: null, workspaceId: null, worktree: null }
        folderAnswered = stamp
        render()
      }
    )
  }

  /** Once per details opening, for the Start menu. */
  function loadWorkspaces(): void {
    const load = ++agentLoads
    workspaceList = null
    recent = null
    startIn = null
    folderInfo = null
    folderFor = null
    folderAnswered = null
    orca.plugin.request('workspaces.list').then(
      (result) => {
        if (load !== agentLoads) return
        workspaceList = parseWorkspaces(result)
        knownList = workspaceList
        agentContext.changed()
        render()
      },
      (error: unknown) => {
        if (load !== agentLoads) return
        workspaceList = { workspaces: [], focused: null }
        showFailure(error, 'Could not list the workspaces.', loadWorkspaces)
        render()
      }
    )
  }

  /** Each time the Link menu opens, for the Start workspace. */
  function loadRecent(): void {
    const load = agentLoads
    const workspaceId = startWorkspace()
    recent = null
    orca.plugin.request('sessions.recent', workspaceId ? { workspaceId } : {}).then(
      (result) => {
        // One asked before the folder said where (no workspace) is kept: dropped, the list would say Loading for good.
        if (load !== agentLoads || (workspaceId !== null && workspaceId !== startWorkspace())) return
        recent = parseRecent(result)
        render()
        revealMenu()
      },
      (error: unknown) => {
        if (load !== agentLoads) return
        recent = []
        showFailure(error, 'Could not list the past sessions.', loadRecent)
        render()
      }
    )
  }

  /** Each time the Send menu opens. */
  function loadRunning(): void {
    const load = agentLoads
    running = null
    runningError = null
    orca.plugin.request('agents.running').then(
      (result) => {
        if (load !== agentLoads) return
        running = parseRunning(result)
        runningError = null
        render()
        revealMenu()
      },
      (error: unknown) => {
        if (load !== agentLoads) return
        running = null
        runningError = error instanceof Error && error.message ? error.message : 'Could not list the running agents.'
        render()
        revealMenu()
      }
    )
  }

  /** Pastes the hand-off into a running agent; the worker links the session. */
  function send(todo: Todo, terminalId: string): void {
    // A second press before the answer would paste it twice.
    if (sendingIds.has(todo.id)) return render()
    const load = agentLoads
    const name = agentName(running?.find((a) => a.terminalId === terminalId)?.agent ?? null)
    sendingIds.add(todo.id)
    render()
    own(orca.plugin.request('todos.send', { id: todo.id, terminalId }))
      .then(
        () => load === agentLoads && say(`Sent to ${name}`, false),
        (error: unknown) => load === agentLoads && say(error instanceof Error ? error.message : `Could not send to ${name}.`, true)
      )
      .finally(() => {
        sendingIds.delete(todo.id)
        render()
      })
  }

  /** A quiet line under Send that fades out after a while; errors stay longer. */
  function say(text: string, error: boolean): void {
    clearTimeout(noteTimer)
    sendNote = { text, error, leaving: false }
    render()
    // The line is inserted already filled, which a live region of its own may not say.
    announce(text)
    noteTimer = setTimeout(
      () => {
        if (sendNote) sendNote = { ...sendNote, leaving: true }
        render()
        noteTimer = setTimeout(() => {
          sendNote = null
          render()
        }, NOTE_FADE_MS)
      },
      error ? NOTE_MS * 2 : NOTE_MS
    )
  }

  function flashCopied(what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report', ok: boolean): void {
    clearTimeout(copiedTimer)
    copied = { what, result: ok ? 'ok' : 'failed' }
    render()
    copiedTimer = setTimeout(() => {
      copied = null
      render()
    }, COPIED_MS)
  }

  /** The to-do's .md path (a list item's is its list file) when its project is connected to a folder, else null. */
  function fileFor(todo: Todo): Promise<FileRef | null> {
    const p = todo.project ? getProjects().find((r) => r.name.toLowerCase() === todo.project?.toLowerCase()) : undefined
    if (!p || !isConnected(p)) return Promise.resolve(null)
    if (todoFile?.id !== todo.id || todoFile.ref !== todo.ref) {
      const file = orca.plugin.request('todos.get', { id: todo.id }).then(
        (result) => {
          const r = fieldsOf(result)
          return typeof r.file === 'string' ? { path: r.file, list: r.list === true } : null
        },
        () => null
      )
      todoFile = { id: todo.id, ref: todo.ref, file }
    }
    return todoFile.file
  }

  function toggleWorktree(): void {
    const worktree = folderInfo?.worktree
    if (!folderInfo || !worktree?.projectId || worktree.reason) return
    const on = !worktree.on
    const projectId = worktree.projectId
    const click = ++worktreeClicks
    folderInfo = { ...folderInfo, worktree: { ...worktree, on } }
    render()
    // Not saved: back to how it was, unless another click came since.
    const saved = orca.plugin.request('start.worktree', { projectId, on }).catch((error: unknown) => {
      const now = folderInfo?.worktree
      if (click === worktreeClicks && folderInfo && now?.projectId === projectId && now.on === on) {
        folderInfo = { ...folderInfo, worktree: { ...now, on: !on } }
        render()
      }
      throw error
    })
    run(saved)
  }

  function retryActivity(): void {
    activityLog = null
    activityFor = ''
    render()
  }

  function retryReportEffort(): void {
    reportEffort = undefined
    reportEffortFor = ''
    render()
  }

  function invalidateEffort(): void {
    if (activityLog?.failed) activityLog = null
    activityFor = ''
    if (reportEffort === 'failed') reportEffort = undefined
    reportEffortFor = ''
  }

  function resetOnNavigate(to: string): void {
    agentLoads++
    running = null
    runningError = null
    clearTimeout(noteTimer)
    sendNote = null
    copied = null
    if (activityLog?.failed) activityLog = null
    activityFor = ''
    evidenceFor = ''
    evidenceState = null
    evidenceRun++
    if (to === 'report') {
      if (reportEffort === 'failed') reportEffort = undefined
      reportEffortFor = ''
    }
  }

  function clearEvidence(): void {
    evidenceFor = ''
    evidenceState = null
  }

  function updateActivityEstimate(id: string, estimate: number | undefined): void {
    if (activityLog?.id !== id) return
    const { estimate: _old, ...rest } = activityLog
    activityLog = estimate !== undefined ? { ...rest, estimate } : rest
  }

  /** Takes a list item out of its list into `<REF>.md`; the storage echo reloads the File row. */
  function moveToFile(todo: Todo): void {
    if (movingFileIds.has(todo.id)) return
    movingFileIds.add(todo.id)
    render()
    run(
      orca.plugin
        .request('todos.moveToFile', { id: todo.id })
        .then(() => {
          announce('Moved to its own file.')
        })
        .finally(() => {
          todoFile = null
          movingFileIds.delete(todo.id)
          render()
        }),
      undefined,
      undefined,
      'Could not move the to-do to its own file.'
    )
  }

  return {
    folderPending,
    startWorkspace,
    folderStamp,
    loadActivity,
    loadEvidence,
    loadReportEffort,
    loadFolder,
    loadWorkspaces,
    loadRecent,
    loadRunning,
    send,
    say,
    flashCopied,
    fileFor,
    moveToFile,
    toggleWorktree,
    retryActivity,
    retryReportEffort,
    invalidateEffort,
    resetOnNavigate,
    clearEvidence,
    updateActivityEstimate,
    estimateErrors,
    getWorkspaceList: () => workspaceList,
    getKnownList: () => knownList,
    setKnownList: (list: WorkspaceListState | null) => { knownList = list },
    getRecent: () => recent,
    clearRecent: () => { recent = null },
    getStartIn: () => startIn,
    setStartIn: (ws: string | null) => { startIn = ws },
    getFolderInfo: () => folderInfo,
    getFolderFor: () => folderFor,
    getAgentLoads: () => agentLoads,
    getRunning: () => running,
    getRunningError: () => runningError,
    isSending: (id: string) => sendingIds.has(id),
    isMovingFile: (id: string) => movingFileIds.has(id),
    getSendNote: () => sendNote,
    getCopied: () => copied,
    clearTodoFile: () => { todoFile = null },
    getActivityLog: () => activityLog,
    getActivityFor: () => activityFor,
    getEvidenceState: () => evidenceState,
    getEvidenceFor: () => evidenceFor,
    getReportEffort: () => reportEffort,
    getReportEffortFor: () => reportEffortFor
  }
}
