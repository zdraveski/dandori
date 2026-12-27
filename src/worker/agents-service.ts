// Workspaces, worktrees, agent launches, session lifecycle, tool hooks, and live agent tracking.
import { mkdir } from 'node:fs/promises'
import type { HostParams, HostResult } from 'orca/host'
import type { HostCallError } from 'orca/worker'
import { AUTO_REVIEW_SETTING, AUTO_REVIEW_WINDOW_MS, finishedByAgent, hasRoom, pickAutoReview } from '../auto-review'
import { resolveCodeFolder, workspaceFor, type CodeFolder } from '../codefolder'
import { ensureFile, isMainCheckout, readLoose, writeAtomic } from '../filesync'
import { LIMIT_READ_LINES, parseStopped } from '../limit'
import {
  addTodo,
  agentOrder,
  agentProject,
  agentPrompt,
  agentRunning,
  agentTitle,
  answeredNotes,
  applyAgentEvent,
  asPaste,
  childrenOf,
  cutText,
  fleshPrompt,
  handoffText,
  isDone,
  linkSession,
  linkedSessions,
  markStopped,
  reviewPrompt,
  SEND_LEAD,
  sessionKey,
  splitPrompt,
  stopSession,
  unlinkSession,
  updateTodo,
  type AgentState,
  type Session,
  type Todo
} from '../model'
import { findProject } from '../projects'
import { fleshFooter, reviewFooter, splitFooter, STEPS_MAX } from '../reports'
import { continuationText, retryBlocked, stoppedSession } from '../retry'
import { cleanPrompt, PROMPT_MAX } from '../templates'
import { ToolTracker } from '../tools'
import { parseTriage, TRIAGE_KEY, triageFooter, triagePrompt, withoutSuggestion, type Suggestion } from '../triage'
import { promptLine } from '../untrusted'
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
} from '../worktree'
import {
  agentPostTiming,
  BOARD_FILE,
  BOARD_IGNORE,
  BOARD_IGNORE_TEXT,
  BOARD_TEXT,
  bootTiming,
  fields,
  focusedIn,
  host,
  hostFailed,
  hostTiming,
  idOf,
  invalid,
  message,
  newId,
  PASTE_CHUNK,
  PROMPT_CHARS,
  REPLY_MAX,
  runTiming,
  textOf,
  toolPostTiming,
  within,
  WSL_PATH,
  type WorkspaceRow
} from './ctx'
import type { AgentsService, ListedWorkspace, WorkerCtx } from './ctx'

export function registerAgentsService(ctx: WorkerCtx): AgentsService {
  const {
    orca,
    quiet,
    serial,
    track,
    shared,
    load,
    loadProjects,
    save,
    change,
    changeOne,
    noteEdits,
    workspaces,
    todoOf,
    idIn,
    readSessionTokens,
    seedBaseline
  } = ctx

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
    const [found, target, prefs] = await Promise.all([folder ? ctx.projects.folderFound(folder.path) : null, worktreeFor(todo, place), worktreePrefs()])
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
    const inbox = ctx.automation.inboxFor(await serial(ctx.automation.instanceId), 'notes')
    const dir = inbox.slice(0, inbox.lastIndexOf('/'))
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const path = `${dir}/${name.replace(/[^\w-]/g, '_')}.md`
    await writeAtomic(path, `${content}\n`, { mode: 0o600, noSymlink: true })
    return `${lead} It is too long for this message: read the whole ${what === 'note' ? 'note' : 'message'} in "${path}"${what === 'note' ? '' : ' and do what it says'}.`
  }
  /** `fitPrompt` for a prompt about `todo`; `kind` keeps one kind of ask from writing over another's file. */
  const fitTodo = async (prompt: string, here: boolean, todo: Todo, kind: string): Promise<string> =>
    fitPrompt(here ? await ctx.todos.fullImagePaths(prompt, todo) : prompt, here, `${kind}-${todo.ref || todo.id}`, `Dandori to-do ${todo.ref || todo.id}: ${cutText(promptLine(todo.title), 200)}.`)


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
    const prompt = await fitTodo([sub ? subfolderLine(sub) : '', agentPrompt(todo, null, ctx.automation.withEarlier(todo, null, await ctx.automation.footerHere(todo, here, typed), typed), typed)].filter(Boolean).join('\n\n'), here, todo, 'start')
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
    const footer = await ctx.automation.footerFor(todo, workspace.id, rows, typed)
    if (wanted && !footer) throw new Error(`An agent in ${workspace.name} could not report back`)
    // Before `wanted`: nothing is awaited between that and the launch.
    const prompt = await fitTodo(agentPrompt(todo, localIds.has(workspace.id) ? folder?.path : null, ctx.automation.withEarlier(todo, workspace.id, footer, typed), typed), ctx.automation.onThisComputer(rows, workspace.id), todo, 'start')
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
    if (ctx.automation.runner.isStarting(todoId)) throw invalid('an agent for this to-do is already starting')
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
      await ctx.automation.runner.interrupt(todo.id, (ref) => `another agent was started on ${ref}`)
      const started = workspace === null ? await startInWorktree(todo, agent, undefined, typed) : await link(todo.id, startedIn(workspace, agent, await launchOn(todo, workspace, agent, undefined, typed)))
      // Started by hand: the queue is not to start a second agent on it.
      await ctx.automation.agentQueue.forget(new Set([todo.id]))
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
      await ctx.automation.runner.interrupt(todo.id, (ref) => `another agent was started on ${ref}`)
      const retried = await link(todo.id, startedIn(workspace, agent, await launchOn(todo, workspace, agent)))
      await ctx.automation.agentQueue.forget(new Set([todo.id]))
      return retried
    })
  })


  // Asks an agent to split the to-do: it appends a `step` line per sub-issue to the split inbox. No session is linked,
  // the status stays, and no worktree is made. Refused where the agent could not report back.
  orca.panels.handle('todos.split', async (input) => {
    const key = idOf(input)
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    const todo = await todoOf(key)
    if (todo.parentId) throw invalid('a sub-issue cannot be split; sub-issues go one level deep')
    if (!(await ctx.automation.reportsOn())) throw invalid('Split with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!ctx.automation.onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    // Checked before the launch: past the cap every step would be dropped.
    const titles = childrenOf(await load(), todo.id).map((c) => c.title)
    if (titles.length >= STEPS_MAX) throw invalid(`this to-do already has ${titles.length} sub-issues; a split adds none past ${STEPS_MAX}`)
    const inbox = await ctx.automation.handOut(todo, 'split')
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
    if (!(await ctx.automation.reportsOn())) throw invalid('Review with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!ctx.automation.onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await ctx.automation.handOut(todo, 'review')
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
      if (ctx.stopped || (await orca.settings.get(AUTO_REVIEW_SETTING)) !== true || !(await ctx.automation.reportsOn())) return
      for (const todo of finishedByAgent(before, after, ids)) {
        if (ctx.stopped) return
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
          await ctx.automation.showNotice({ title: 'Auto-review', body: `${ref} is done. Two reviews started lately, so this one is not reviewed: set it to In review, then choose Actions › Review with agent.` }).catch(() => undefined)
          continue
        }
        // Take the slot and mark pending before awaiting startReview so fast findings are never missed.
        autoStarted.push(now)
        autoPending.add(todo.id)
        try {
          await startReview(todo.id, pick.agent, pick.workspaceId, true)
          await ctx.automation.showNotice({ title: 'Auto-review', body: `${pick.agent} is reviewing ${ref}.` }).catch(() => undefined)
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
    if (!(await ctx.automation.reportsOn())) throw invalid('Flesh out with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!ctx.automation.onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await ctx.automation.handOut(todo, 'flesh')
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
    if (!(await ctx.automation.reportsOn())) throw invalid('Triage with agent needs Agent reports: turn it on in Settings')
    const workspace = (await workspaces()).find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const { folder, localIds, rows } = await codeFolderOf(todo)
    if (!ctx.automation.onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await ctx.automation.handOut(todo, 'triage')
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
    await ctx.automation.agentQueue.forget(new Set([id]))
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
      await ctx.automation.runner.interrupt(todo.id, (ref) => `the agent on ${ref} was stopped`)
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
      await ctx.automation.agentQueue.forget(new Set([todo.id]))
      await ctx.automation.agentQueue.stopped(terminalId)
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
        await ctx.automation.runner.interrupt(id, (ref) => `an agent was resumed on ${ref}`)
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
        if (session.terminalId) await ctx.automation.agentQueue.resumed(id, session.terminalId, resumed.terminalId)
        // An agent has it again: the queue is not to start a second one.
        await ctx.automation.agentQueue.forget(new Set([id]))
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
  ctx.onStop(() => {
    toolsStopped = true
    clearTimeout(toolTimer)
    toolTimer = undefined
    clearTimeout(agentTimer)
    agentTimer = undefined
    for (const timer of booting.values()) clearTimeout(timer)
    booting.clear()
  })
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
      if (!ctx.stopped && tools.before({ terminalId, tool, callId })) postTools()
    })
  )
  track(
    orca.hooks.on('agent.tool.after', ({ terminalId, tool, callId }) => {
      if (!ctx.stopped && tools.after({ terminalId, tool, callId })) postTools()
    })
  )
  orca.panels.handle('agents.tools', () => tools.now())

  /** By terminal, the `done` of an agent that may only have booted, recorded when nothing follows it within `bootTiming.ms`. */
  const booting = new Map<string, ReturnType<typeof setTimeout>>()
  type StatusEvent = Parameters<Parameters<typeof orca.events.on<'agent.status.changed'>>[1]>[0]
  /** `waited`: a held `done`, now to be recorded. */
  const statusChanged = (event: StatusEvent, waited = false): Promise<void> | undefined => {
    if (ctx.stopped) return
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
      if (ctx.stopped) {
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
      if (ctx.stopped) {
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
          if (ctx.automation.checks.has(t.id) && t.sessions.some((s) => s.terminalId === event.terminalId && s.state === 'done')) {
            orca.log(`The held done of ${t.ref} was dropped: its agent started a new turn`)
            await ctx.automation.checks.drop(t.id)
          }
      await ctx.automation.runner.verify(before)
      noteEdits(before, next)
      ctx.automation.runner.remark(await save(next))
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
      .then(() => (taken.length ? ctx.automation.agentQueue.forget(new Set(taken)) : undefined))
      .catch((error: unknown) => orca.log(`Could not record an agent status: ${error instanceof Error ? error.message : 'failed'}`))
      // An agent that stops has likely just reported: read now rather than on the next tick.
      .then(async () => {
        if (skip || ctx.stopped) return
        const reading = ctx.automation.readReports()
        if (state === 'done' && event.mainAgent?.outcome === 'failure' && event.terminalId) {
          await reading
          if (ctx.stopped) return
          // Its failure must not cost the run the status.
          await noteStopped(event.terminalId).catch((error: unknown) => orca.log(`Could not see why an agent stopped (${message(error)})`))
        }
        if (ctx.stopped) return
        return ctx.automation.runner.status({ terminalId: event.terminalId, sessionId: event.sessionId, state })
      })
  }
  track(orca.events.on('agent.status.changed', (event) => statusChanged(event)))

  /** After a failed turn: reads the end of a linked agent's terminal for a usage limit, and ends a run on those to-dos. */
  const noteStopped = async (terminalId: string): Promise<void> => {
    if (ctx.stopped) return
    const linked = (await load()).some((t) => !isDone(t) && t.sessions.some((s) => s.terminalId === terminalId))
    if (ctx.stopped || !linked) return
    // Refused or gone: the failure is still shown, with no reason.
    const lines = await within(orca.host.call('terminal.read', { terminalId, maxLines: LIMIT_READ_LINES }), hostTiming.ms, 'a terminal read').then(
      (read) => read.lines,
      () => []
    )
    if (ctx.stopped) return
    const reason = parseStopped(lines, Date.now())
    const ids = await serial(async () => {
      if (ctx.stopped) return []
      const before = await load()
      const next = markStopped(before, terminalId, reason)
      if (!next) return []
      await ctx.automation.runner.verify(before)
      ctx.automation.runner.remark(await save(next))
      return next.filter((t, i) => t !== before[i]).map((t) => t.id)
    })
    for (const id of ids) await ctx.automation.runner.interrupt(id, (ref) => `the agent on ${ref} ${reason.limit ? 'hit its usage limit' : 'stopped with an error'}`)
  }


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
    if (!ctx.automation.checks.has(todo.id)) return
    orca.log(`The held done of ${todo.ref} was dropped: its agent got more to do`)
    await serial(() => ctx.automation.checks.drop(todo.id))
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
      const here = ctx.automation.onThisComputer(rows, agent.workspaceId)
      const text = handoffText(todo, here ? await ctx.sync.fileOf(todo) : undefined, await load(), ctx.automation.withEarlier(todo, agent.workspaceId, await ctx.automation.footerFor(todo, agent.workspaceId, rows), undefined, terminalId))
      const payload = SEND_LEAD + asPaste(here ? await ctx.todos.fullImagePaths(text, todo) : text)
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
      await ctx.automation.agentQueue.forget(new Set([id]))
      await ctx.automation.runner.interrupt(id, (ref) => `${ref} was sent to another agent`, terminalId)
      return sent
    })
  })


  // A few words to the to-do's own agent: an answer to its `Needs you:`, or a change to ask for. A done to-do reopens.
  /** The to-dos a reply is being pasted for. */
  const replying = new Set<string>()
  orca.panels.handle('todos.reply', async (input) => {
    const text = textOf(input, 'text', 'the text to send').trim()
    if (!text || text.length > REPLY_MAX) throw invalid(`text must be 1 to ${REPLY_MAX} characters`)
    const todo = await todoOf(idOf(input))
    if (replying.has(todo.id)) throw invalid('a reply is already being sent')
    if (launching.has(todo.id) || ctx.automation.runner.isStarting(todo.id)) throw invalid('an agent for this to-do is already starting')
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
    const footer = await ctx.automation.footerFor(todo, agent.workspaceId)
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
    await ctx.automation.agentQueue.forget(new Set([todo.id]))
    return changeOne((todos) => {
      const current = todos.find((t) => t.id === todo.id)
      const next = current && updateTodo(todos, todo.id, { status: 'doing', notes: answeredNotes(current.notes) }, Date.now())
      if (!next) throw invalid('the to-do is gone')
      return { todos: next.todos, result: next.todo }
    })
  }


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


  return {
    link,
    fitPrompt,
    fitTodo,
    noCreate,
    codeFolderOf,
    worktreeFor,
    launchesAlone,
    startedIn,
    startInWorktree,
    launchOn,
    agentsIn,
    listAgents,
    runningAgents,
    pasteInto,
    agentIn,
    dropCheck,
    autoPending,
    autoReview,
    isLaunchingOrReplying: (todoId: string) => launching.has(todoId) || replying.has(todoId)
  }
}
