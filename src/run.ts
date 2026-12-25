// Run steps: one agent after another on a parent's sub-issues. Agents run unattended, so every doubt ends the run;
// nothing but a `done` report for the current step starts the next one. The next step is `dandori next`'s choice
// (bin/next.mjs). The runner holds the runs in memory and only shows them through storage: a run is never taken up
// again from storage, so a restart of the worker or of Orca ends it.
import { childrenOf, nextStep } from '../bin/next.mjs'
import { heldCount, openItems } from './done-gate'
import { cutText, isDone, type AgentState, type Todo } from './model'
import { nextId } from './repeat'
import type { Notice } from './notify'
import { findByRef } from './refs'
import type { Report } from './reports'
import { parseRuns, type Runs, type RunView } from './run-state'

export * from './run-state'

/** The most ended runs kept. */
const RUNS_KEPT = 20

/** The step a run starts on `parent`, or why it starts none. `skip`: the next occurrences of steps this run finished. */
export function pickStep(todos: readonly Todo[], parent: Todo, skip: ReadonlySet<string> = new Set()): { step: Todo } | { why: string } {
  const kids = childrenOf(todos, parent.id)
  if (!kids.length) return { why: 'it has no sub-issues' }
  const { review, doing, free, skipped } = nextStep(kids.filter((t) => !skip.has(t.id)), todos)
  if (review.length) return { why: `${review[0].ref} is In review and needs you` }
  if (doing) return { why: `${doing.ref} is already in progress` }
  if (free) return { step: free }
  return { why: skipped.length ? 'only waiting or blocked steps remain' : 'all steps are done' }
}

export const runNotice = (ref: string, why: string): Notice => {
  const body = `Run steps on ${ref} ended: ${why}`
  return { title: 'Dandori', body: body.length > 200 ? `${cutText(body, 199)}…` : body }
}

/** What a person can change on a to-do; the run ends when one of these differs from what it last saw itself. Not its place in its column: that says nothing about the work. */
const printOf = (t: Todo): string =>
  JSON.stringify([t.title, t.description, t.notes, t.status, t.priority, t.tags, t.project, t.parentId, t.wait, t.due, t.repeat, t.codeFolder, t.links])

type Live = {
  parentId: string
  ref: string
  view: RunView
  /** `starting`: the launch is in flight; `working`: its agent is on the step; `finishing`: reported done, turn not over. */
  phase: 'starting' | 'working' | 'finishing'
  /** The launch cannot be taken back: an agent appears also when the run ends now. */
  launching: boolean
  /** The step was reported done; `heard`: just now, and no look has followed yet. */
  reported: boolean
  heard: boolean
  terminalId: string | null
  sessionId: string | null
  /** The agent's terminal was listed; its agent was seen busy; when it started. */
  listed: boolean
  worked: boolean
  since: number
  /** When its agent was first seen done with nothing reported, with nothing else seen of it since. */
  quiet: number | null
  marks: { parent: string; step: string | null }
  skip: Set<string>
  /** One look at this run at a time; `ticking`: the timer's look is not done yet. */
  busy: Promise<void>
  ticking?: boolean
}

export type RunAgent = { terminalId: string | null; state: AgentState; sessionId?: string | null }

export type RunDeps = {
  load: () => Promise<Todo[]>
  /** The write queue every change to the to-dos goes through. */
  serial: <T>(fn: () => Promise<T>) => Promise<T>
  read: () => Promise<unknown>
  write: (runs: Runs) => Promise<void>
  reportsOn: () => Promise<boolean>
  /** Whether the step's `done` waits on its project's check: its agent's turn is over, and the run waits. */
  checking: (todoId: string) => boolean
  /** Whether your own Start or retry of it (or the queue's launch) is under way: no second agent goes on it. */
  starting: (todoId: string) => boolean
  /** Reads the report inbox again, from after this call; never call it inside `serial`. */
  freshRead: () => Promise<void>
  /** The workspace's name when an agent there can report back; else why not. */
  workspace: (workspaceId: string) => Promise<{ name: string } | { why: string }>
  /** Null when Orca cannot list them now. */
  agents: (workspaceId: string) => Promise<RunAgent[] | null>
  /** Start's own launch, with the report footer required; null when `wanted` said no just before it. */
  launch: (step: Todo, workspaceId: string, agent: string, wanted: () => Promise<boolean>) => Promise<string | null>
  /** False when `todo`'s file in a connected folder no longer holds it, though the list still does. Call it inside `serial`. */
  inFile: (todo: Todo) => Promise<boolean>
  /** Links the agent to the step, as Start does. Call it inside `serial`. */
  link: (stepId: string, workspaceId: string, agent: string, terminalId: string) => Promise<void>
  notify: (notice: Notice) => Promise<void>
  log: (line: string) => void
  timing: { ms: number; graceMs: number; quietMs: number; tickHoldMs: number }
}

export function createRunner(deps: RunDeps) {
  const live = new Map<string, Live>()
  let shown: Runs = {}
  /** To-dos a panel holds a delete of, for Undo: the list still has them. Expires like `ticking` so a closed panel never locks out a to-do. */
  const held = new Map<string, number[]>()
  /** Delete holds that ran out before their `release`. */
  const lapsedHeld = new Map<string, number>()
  const isDeleted = (id: string): boolean => {
    const all = held.get(id)
    const open = all?.filter((until) => until > Date.now())
    if (all && open && open.length < all.length) lapsedHeld.set(id, (lapsedHeld.get(id) ?? 0) + all.length - open.length)
    if (open?.length) held.set(id, open)
    else held.delete(id)
    return !!open?.length
  }
  /**
   * Those whose tick to Done a panel holds: the list still has them as not done. Unlike a delete, it ends no run.
   * By to-do id: when each hold runs out, so one whose panel closed and lost its save does not last.
   */
  const ticking = new Map<string, number[]>()
  /** Holds that ran out before their `release`: that late release must not take a newer hold of the same to-do with it. */
  const lapsed = new Map<string, number>()
  const isTicking = (id: string): boolean => {
    const all = ticking.get(id)
    const open = all?.filter((until) => until > Date.now())
    if (all && open && open.length < all.length) lapsed.set(id, (lapsed.get(id) ?? 0) + all.length - open.length)
    if (open?.length) ticking.set(id, open)
    else ticking.delete(id)
    return !!open?.length
  }
  const sweepHolds = (): void => {
    for (const id of [...held.keys()]) isDeleted(id)
    for (const id of [...ticking.keys()]) isTicking(id)
    if (lapsed.size > 200) lapsed.clear()
    if (lapsedHeld.size > 200) lapsedHeld.clear()
  }
  /** The steps whose launch is in flight, also when their run has ended since: an agent may still appear. */
  const launches = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const said = (error: unknown): string => (error instanceof Error ? error.message : String(error))
  const invalid = (message: string): Error => Object.assign(new Error(message), { code: 'invalid_params' })
  const active = (run: Live): boolean => live.get(run.parentId) === run

  const persist = async (): Promise<void> => {
    const ended = Object.entries(shown)
      .filter(([, v]) => v.state === 'ended')
      .sort((a, b) => b[1].at - a[1].at)
    for (const [id] of ended.slice(RUNS_KEPT)) delete shown[id]
    await deps.write(shown)
  }
  const tell = (ref: string, why: string): void => {
    void deps.notify(runNotice(ref, why)).catch((error: unknown) => deps.log(`Could not show a notification (${said(error)})`))
  }
  /** Ends `run`: it starts nothing more. Call it inside `serial`. */
  const end = async (run: Live, why: string): Promise<void> => {
    if (!active(run)) return
    live.delete(run.parentId)
    const full = run.launching ? `${why}; one agent was already starting on ${run.view.step!.ref}` : why
    run.view = { ...run.view, state: 'ended', why: full, at: Date.now() }
    shown[run.parentId] = run.view
    tell(run.ref, full)
    await persist()
  }

  /** Why a change to the step or the parent ends `run`, or null. */
  const changed = (run: Live, todos: readonly Todo[]): string | null => {
    const parent = todos.find((t) => t.id === run.parentId)
    if (!parent) return `${run.ref} was deleted`
    if (printOf(parent) !== run.marks.parent) return `${run.ref} was changed`
    if (!run.view.step) return null
    const step = todos.find((t) => t.id === run.view.step!.id)
    if (!step) return `${run.view.step.ref} was deleted`
    if (printOf(step) !== run.marks.step) return `${run.view.step.ref} was changed`
    if (run.terminalId && !step.sessions.some((s) => s.terminalId === run.terminalId)) return `${run.view.step.ref}’s agent session was unlinked`
    return null
  }
  /** Before a change the plugin or an agent makes, and whenever the to-dos change: a person's change ends its run. Call it inside `serial`. */
  const verify = async (todos: readonly Todo[]): Promise<void> => {
    for (const run of [...live.values()]) {
      const why = changed(run, todos)
      if (why) await end(run, why)
    }
  }
  /** After such a change: what the step and parent look like now. Call it inside `serial`. */
  const remark = (todos: readonly Todo[]): void => {
    for (const run of live.values()) {
      const parent = todos.find((t) => t.id === run.parentId)
      const step = run.view.step && todos.find((t) => t.id === run.view.step!.id)
      if (parent) run.marks.parent = printOf(parent)
      if (step) run.marks.step = printOf(step)
    }
  }

  /** The `done` and `stuck` lines one inbox read applied, with the list before and after. Call it inside `serial`. */
  const reported = async (reports: readonly Report[], before: readonly Todo[], after: readonly Todo[], moved: Readonly<Record<string, string>> | undefined): Promise<void> => {
    remark(after)
    for (const run of [...live.values()]) {
      const parent = after.find((t) => t.id === run.parentId)
      if (parent && isDone(parent)) {
        await end(run, `${run.ref} was ticked`)
        continue
      }
      const step = run.view.step
      if (!step || run.reported) continue
      const mine = reports.filter((r) => (after.find((t) => t.id === r.ref) ?? findByRef(after, r.ref, { moved }))?.id === step.id)
      const stuck = mine.find((r) => r.kind === 'stuck')
      if (stuck) {
        await end(run, `${step.ref} is stuck${stuck.text ? `: ${stuck.text}` : ''}`)
        continue
      }
      const was = before.find((t) => t.id === step.id)
      const now = after.find((t) => t.id === step.id)
      // The done gate (done-gate.ts) sent its done to review: the step is not done, and the run ends there.
      const open = mine.some((r) => r.kind === 'done') && was && !isDone(was) && now?.status === 'review' ? heldCount(now.notes) || openItems(now.description).length : 0
      if (open) {
        await end(run, `held: ${open} checklist item${open === 1 ? '' : 's'} still open`)
        continue
      }
      if (!mine.some((r) => r.kind === 'done') || !was || isDone(was) || !now || !isDone(now)) continue
      run.reported = true
      run.heard = true
      if (was.repeat) run.skip.add(nextId(was.id, was.due))
      if (run.phase === 'working') run.phase = 'finishing'
    }
  }

  /** Why no agent is to start on `step` after all, or null. Call it inside `serial`. */
  const doubt = async (run: Live, step: Todo, todos: readonly Todo[]): Promise<string | null> => {
    if (run.reported) return `${step.ref} was reported done before its agent started`
    for (const { id, ref } of [{ id: run.parentId, ref: run.ref }, step]) {
      if (isDeleted(id)) return `${ref} was deleted`
      if (deps.starting(id)) return `an agent for ${ref} is already starting`
      if (isTicking(id)) return `${ref} is being marked done`
      if (deps.checking(id)) return `${ref} is waiting on its check command`
      const todo = todos.find((t) => t.id === id)
      if (todo && !(await deps.inFile(todo))) return `${ref} is no longer in its file`
    }
    return null
  }

  /** Starts the agent for the step `run` holds in phase `starting`. Outside `serial`. */
  const launch = async (run: Live, step: Todo): Promise<void> => {
    launches.add(step.id)
    try {
      await launchStep(run, step)
    } finally {
      launches.delete(step.id)
    }
  }
  const launchStep = async (run: Live, step: Todo): Promise<void> => {
    const { workspaceId, agent } = run.view
    let terminalId: string | null
    try {
      terminalId = await deps.launch(step, workspaceId, agent, async () => {
        // A `done` line may already wait in the inbox.
        await deps.freshRead()
        return deps.serial(async () => {
          const todos = await deps.load()
          await verify(todos)
          const why = active(run) ? await doubt(run, step, todos) : null
          if (why) await end(run, why)
          run.launching = active(run)
          return run.launching
        })
      })
    } catch (error) {
      run.launching = false
      await deps.serial(() => end(run, `the agent did not start on ${step.ref}: ${said(error)}`))
      throw error
    }
    if (terminalId === null) return
    await deps.serial(async () => {
      await verify(await deps.load())
      run.launching = false
      try {
        await deps.link(step.id, workspaceId, agent, terminalId!)
      } catch (error) {
        return end(run, `the agent on ${step.ref} could not be linked: ${said(error)}`)
      }
      remark(await deps.load())
      run.terminalId = terminalId
      run.since = Date.now()
      run.phase = run.reported ? 'finishing' : 'working'
    })
    arm()
  }

  /** The next step, once the one before is reported done and its agent's turn is over. */
  const advance = async (run: Live): Promise<void> => {
    await deps.freshRead()
    const place = await deps.workspace(run.view.workspaceId)
    const next = await deps.serial(async () => {
      if (!active(run) || run.phase !== 'finishing' || stopped) return null
      const todos = await deps.load()
      await verify(todos)
      if (!active(run)) return null
      const parent = todos.find((t) => t.id === run.parentId)!
      const why = !(await deps.reportsOn()) ? 'Agent reports were turned off' : 'why' in place ? place.why : null
      const pick = why ? { why } : pickStep(todos, parent, run.skip)
      if ('why' in pick) return void (await end(run, pick.why))
      if (run.view.started >= run.view.limit) return void (await end(run, `it reached its limit of ${run.view.limit} steps`))
      // A held tick may yet be undone: wait until it is saved or taken back. The timer looks again.
      if (isTicking(parent.id) || isTicking(pick.step.id)) return null
      take(run, pick.step)
      await persist()
      return pick.step
    })
    if (next) await launch(run, next)
  }
  const take = (run: Live, step: Todo): void => {
    run.view = { ...run.view, started: run.view.started + 1, step: { id: step.id, ref: step.ref }, at: Date.now() }
    shown[run.parentId] = run.view
    run.phase = 'starting'
    run.launching = false
    run.reported = false
    run.heard = false
    run.terminalId = null
    run.sessionId = null
    run.listed = false
    run.worked = false
    run.quiet = null
    run.marks.step = printOf(step)
  }

  /**
   * The agent's turn is over, or its terminal is `gone`. `worked`: it was seen busy, or the grace is over; else its `done`
   * may be from before its turn, and does not end the run. An agent is also `done` while it boots, before its prompt, so
   * a `done` with nothing reported ends the run only once it has held for `quietMs`; the timer's look sees it then.
   */
  const agentStopped = async (run: Live, worked: boolean, gone = false): Promise<void> => {
    if (run.phase === 'finishing') return advance(run)
    // It may have written its line just now: read it before judging.
    await deps.freshRead()
    if ((run.phase as Live['phase']) === 'finishing') return advance(run)
    if (!worked) return
    if (!gone && Date.now() - (run.quiet ??= Date.now()) < deps.timing.quietMs) return
    await deps.serial(async () => {
      if (run.phase === 'working' && !run.reported && !deps.checking(run.view.step!.id)) await end(run, `the agent on ${run.view.step!.ref} finished without reporting done`)
    })
  }

  const look = async (run: Live, status?: AgentState): Promise<void> => {
    if (!active(run) || run.phase === 'starting') return
    if (!(await deps.reportsOn())) return deps.serial(() => end(run, 'Agent reports were turned off'))
    const late = Date.now() - run.since > deps.timing.graceMs
    if (status) {
      if (status !== 'done') {
        run.quiet = null
        return void (run.worked = true)
      }
      return agentStopped(run, run.worked || late)
    }
    const agents = await deps.agents(run.view.workspaceId)
    if (!agents) return
    const agent = agents.find((a) => a.terminalId === run.terminalId)
    if (agent) {
      run.listed = true
      if (agent.state !== 'done') {
        run.worked = true
        run.quiet = null
      }
    }
    // An agent not listed is gone only once it was listed, or the grace is over.
    const gone = !agent && (run.listed || late)
    if (run.phase === 'finishing') return gone || agent?.state === 'done' ? advance(run) : undefined
    if (gone || (agent?.state === 'done' && (run.worked || late))) return agentStopped(run, true, gone)
  }
  /** Queues a look at `run`. It is about the step the run is on now: once another has started, it says nothing. */
  const pump = (run: Live, status?: AgentState): Promise<void> => {
    const turn = run.view.started
    return (run.busy = run.busy
      .then(() => (turn === run.view.started ? look(run, status) : undefined))
      // A failed launch has ended the run already; anything else ends it too, rather than leave it half done.
      .catch((error: unknown) => {
        deps.log(`Run steps on ${run.ref}: ${said(error)}`)
        return deps.serial(() => end(run, said(error)))
      })
      .catch((error: unknown) => deps.log(`Could not end a run: ${said(error)}`)))
  }

  const arm = (): void => {
    if (stopped || timer !== undefined || !live.size) return
    timer = setTimeout(() => {
      timer = undefined
      // A run whose launch hangs holds up only itself.
      for (const run of live.values()) {
        if (run.ticking) continue
        run.ticking = true
        void pump(run).finally(() => (run.ticking = false))
      }
      arm()
    }, deps.timing.ms)
  }

  return {
    /** At the worker's start: a run still marked on did not survive the restart. */
    restore: (): Promise<void> =>
      deps.serial(async () => {
        shown = parseRuns(await deps.read())
        const left = Object.entries(shown).filter(([, v]) => v.state === 'on')
        if (!left.length) return
        const todos = await deps.load()
        for (const [id, view] of left) {
          const why = 'Dandori or Orca restarted'
          shown[id] = { ...view, state: 'ended', why, at: Date.now() }
          tell(todos.find((t) => t.id === id)?.ref ?? 'a to-do', why)
        }
        await persist()
      }),

    async start(parentId: string, workspaceId: string, agent: string, limit: number): Promise<RunView> {
      if (!(await deps.reportsOn())) throw invalid('Run steps needs Agent reports: turn it on in Settings')
      // A line already in the inbox is applied before the run looks at the steps.
      await deps.freshRead()
      const place = await deps.workspace(workspaceId)
      if ('why' in place) throw invalid(place.why)
      const { run, step } = await deps.serial(async () => {
        const todos = await deps.load()
        await verify(todos)
        const parent = todos.find((t) => t.id === parentId)
        if (!parent) throw invalid(`no to-do with id ${parentId}`)
        if (parent.parentId) throw invalid('a sub-issue has no steps to run; run its parent')
        if (isDone(parent)) throw invalid(`${parent.ref} is done`)
        if (live.has(parent.id)) throw invalid(`Steps of ${parent.ref} are already running`)
        const other = [...live.values()].find((r) => r.view.workspaceId === workspaceId)
        if (other) throw invalid(`A run on ${other.ref} is using this workspace: one run per workspace`)
        const pick = pickStep(todos, parent)
        if ('why' in pick) throw invalid(`Nothing to run on ${parent.ref}: ${pick.why}`)
        // Refused here, not ended after: an agent of yours is on its way to the parent or the step.
        const busy = [parent, pick.step].find((t) => deps.starting(t.id) || launches.has(t.id))
        if (busy) throw invalid(`an agent for ${busy.ref} is already starting`)
        if (deps.checking(pick.step.id)) throw invalid(`${pick.step.ref} is waiting on its check command`)
        const run: Live = {
          parentId: parent.id,
          ref: parent.ref,
          view: { state: 'on', agent, workspaceId, workspace: place.name, limit, started: 0, step: null, why: null, at: Date.now() },
          phase: 'starting',
          launching: false,
          reported: false,
          heard: false,
          terminalId: null,
          sessionId: null,
          listed: false,
          worked: false,
          since: Date.now(),
          quiet: null,
          marks: { parent: printOf(parent), step: null },
          skip: new Set(),
          busy: Promise.resolve()
        }
        const before = shown[parent.id]
        live.set(parent.id, run)
        take(run, pick.step)
        try {
          await persist()
        } catch (error) {
          // Nothing of it shows, so there would be nothing to Stop: it is not running.
          live.delete(parent.id)
          if (before) shown[parent.id] = before
          else delete shown[parent.id]
          throw error
        }
        return { run, step: pick.step }
      })
      await launch(run, step)
      // Reported done while it was still starting.
      if (run.reported) void pump(run)
      return run.view
    },

    stop: (parentId: string, why: string): Promise<RunView | null> =>
      deps.serial(async () => {
        const run = live.get(parentId)
        if (run) await end(run, why)
        return shown[parentId] ?? null
      }),

    /**
     * A panel holds a delete of `ids`, or their tick to Done (`tick`), for Undo: no agent starts on one of them. A delete
     * also ends now a run whose parent or step is among them. Over with `release`, once undone or saved to the list.
     */
    hold(ids: readonly string[], tick = false): Promise<void> {
      sweepHolds()
      const until = Date.now() + deps.timing.tickHoldMs
      // At once, not in the queue: a launch queued before this asks `held` too.
      if (tick) {
        for (const id of ids) ticking.set(id, [...(ticking.get(id) ?? []), until])
        return Promise.resolve()
      }
      for (const id of ids) held.set(id, [...(held.get(id) ?? []), until])
      return deps.serial(async () => {
        for (const run of [...live.values()]) {
          if (ids.includes(run.parentId) || (run.view.step && ids.includes(run.view.step.id))) await end(run, 'it or its step was deleted')
        }
      })
    },
    release(ids: readonly string[], tick = false): void {
      for (const id of ids) {
        if (tick) {
          isTicking(id)
          const owed = lapsed.get(id) ?? 0
          if (owed > 0) {
            if (owed > 1) lapsed.set(id, owed - 1)
            else lapsed.delete(id)
            continue
          }
          const [, ...rest] = ticking.get(id) ?? []
          if (rest.length) ticking.set(id, rest)
          else ticking.delete(id)
          continue
        }
        isDeleted(id)
        const owed = lapsedHeld.get(id) ?? 0
        if (owed > 0) {
          if (owed > 1) lapsedHeld.set(id, owed - 1)
          else lapsedHeld.delete(id)
          continue
        }
        const [, ...rest] = held.get(id) ?? []
        if (rest.length) held.set(id, rest)
        else held.delete(id)
      }
    },

    /**
     * The person did something to `todoId` that the to-dos do not show, such as starting another agent on it.
     * `terminalId`: where they did it; the run whose own agent is there goes on.
     */
    interrupt: (todoId: string, why: (ref: string) => string, terminalId?: string): Promise<void> =>
      deps.serial(async () => {
        for (const run of [...live.values()]) {
          if (terminalId !== undefined && run.terminalId === terminalId) continue
          if (run.parentId === todoId) await end(run, why(run.ref))
          else if (run.view.step?.id === todoId) await end(run, why(run.view.step.ref))
        }
      }),

    running: (): boolean => live.size > 0,
    /** A panel holds a delete or a tick of it: no agent starts on it. */
    isHeld: (todoId: string): boolean => isDeleted(todoId) || isTicking(todoId),
    /** A run is starting an agent on it: no other one goes on it. */
    isStarting: (todoId: string): boolean => launches.has(todoId) || [...live.values()].some((r) => r.phase === 'starting' && r.view.step?.id === todoId),
    verify,
    remark,
    /**
     * A save dropped the passed waits of `before`: that is no person's change. A to-do someone changed as well keeps its
     * mark, so it still ends its run. Call it inside `serial`.
     */
    released(before: readonly Todo[], after: readonly Todo[]): void {
      const now = (id: string, mark: string | null): string | null => {
        const was = before.find((t) => t.id === id)
        const is = after.find((t) => t.id === id)
        return was && is && printOf(was) === mark ? printOf(is) : mark
      }
      for (const run of live.values()) {
        run.marks.parent = now(run.parentId, run.marks.parent)!
        if (run.view.step) run.marks.step = now(run.view.step.id, run.marks.step)
      }
    },
    reported,
    /**
     * After an inbox read: moves on the runs whose step it reported done, once for each report, as a run reads the inbox
     * itself. One that cannot move on yet is looked at again by the timer. Not awaited.
     */
    afterRead(): void {
      for (const run of live.values()) {
        if (!run.heard || run.phase !== 'finishing') continue
        run.heard = false
        void pump(run)
      }
    },

    /** Orca said what an agent is doing. */
    async status(event: { terminalId?: string; sessionId?: string; state: AgentState }): Promise<void> {
      await Promise.all(
        [...live.values()]
          .filter((r) => (event.terminalId !== undefined && r.terminalId === event.terminalId) || (event.sessionId !== undefined && r.sessionId === event.sessionId))
          .map((r) => {
            r.sessionId = event.sessionId ?? r.sessionId
            return pump(r, event.state)
          })
      )
    },

    deactivate(): void {
      stopped = true
      clearTimeout(timer)
      timer = undefined
      live.clear()
      held.clear()
      lapsedHeld.clear()
      ticking.clear()
      lapsed.clear()
      launches.clear()
    }
  }
}
