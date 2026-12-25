// The queue: to-dos you add by hand, each given to an agent in a new worktree, a few at a time. Only the panel
// adds to it or starts it. A restart leaves it paused.
import { isDone, isWaiting, NEEDS_YOU_LINE, type Todo } from './model'
import { emptyQueue, LIMIT_WHY, parseQueue, QUEUE_ITEMS_MAX, QUEUE_STARTS_MAX, queueLimit, RESUME_AFTER_MS, RESUME_AHEAD_MS, RESUME_LATE_MS } from './queue-state'
import type { Queue, QueueActive } from './queue-state'
import type { RunAgent } from './run'

export type QueueDeps = {
  serial: <T>(fn: () => Promise<T>) => Promise<T>
  load: () => Promise<Todo[]>
  read: () => Promise<unknown>
  write: (queue: Queue) => Promise<void>
  /** Whether you turned on resuming after a usage limit. */
  resumeOn: () => Promise<boolean>
  /** What `writeResume` last stored; only read to clear it after a restart. */
  readResume: () => Promise<unknown>
  /** When it resumes by itself, for the panel. */
  writeResume: (at: number | null) => Promise<void>
  /** Why no agent can be queued at all, or null. */
  refusal: () => Promise<string | null>
  /** A new worktree of the to-do's project, `agent` started in it with the report footer. Never call it inside `serial`. */
  launch: (todo: Todo, agent: string, base?: string) => Promise<{ workspaceId: string; terminalId: string | null }>
  /** Null when Orca cannot list them now. */
  agents: (workspaceId: string) => Promise<RunAgent[] | null>
  /** Whether the to-do's `done` waits on its project's check. */
  checking: (todoId: string) => boolean
  /** A delete of it waits out its Undo: it is not started. Nor is it while another agent is on its way to it (your Start, a run, a reply). */
  held: (todoId: string) => boolean
  notify: (body: string) => Promise<void>
  log: (line: string) => void
  timing: { ms: number; graceMs: number; quietMs: number }
}

const said = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const invalid = (message: string): Error => Object.assign(new Error(message), { code: 'invalid_params' })
const nameOf = (todo: Todo): string => todo.ref || todo.title

/** A pause that ends by itself at `at`. In memory only: a restart forgets it. */
type Hold = { at: number; since: number; seen: number; causes: { id: string; terminalId: string }[] }

export function createQueue(deps: QueueDeps) {
  let queue = emptyQueue()
  let loaded: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let chain: Promise<void> = Promise.resolve()

  let hold: Hold | null = null
  let shown: number | null = null
  /** It resumed by itself once: not again until you press Start. */
  let spent = false
  /** Incremented on each Start so a stale failed launch from before a restart never decrements the new run's counter. */
  let runGen = 0
  let lastWritten = ''

  const persist = async (): Promise<void> => {
    // Your Pause or Start, another reason, or nothing left to start: it no longer resumes.
    if (queue.on || queue.why !== LIMIT_WHY || !queue.items.length || queue.started >= QUEUE_STARTS_MAX) hold = null
    const at = hold?.at ?? null
    // Remembered only once stored, so a failed write is tried again.
    if (at !== shown) {
      await deps.writeResume(at)
      shown = at
    }
    const serialized = JSON.stringify(queue)
    if (serialized === lastWritten) return
    await deps.write(queue)
    lastWritten = serialized
  }
  const resumeOn = (): Promise<boolean> => deps.resumeOn().catch(() => false)
  const tell = (body: string): void => {
    void deps.notify(body).catch((error: unknown) => deps.log(`Could not show a notification (${said(error)})`))
  }
  /**
   * A restart leaves it paused; agents still at work keep their slots. Applied by the first read that works, so a queue
   * stored as on starts nothing even when the read at the worker's start failed.
   */
  const restarted = (stored: Queue): Queue => {
    const active = stored.active.filter((a) => a.terminalId !== null)
    // Cut off while its agent was starting: it may exist by now, so no second one is started.
    for (const a of stored.active) if (a.terminalId === null) tell('A to-do was starting when Orca restarted: check for its worktree, then add it to the queue again')
    return { ...stored, active, ...(stored.on ? { on: false, why: 'Dandori or Orca restarted' } : {}) }
  }
  /** In the write queue, on the state as it is then. Writes nothing: `change` does. */
  const locked = <T>(fn: () => Promise<T> | T): Promise<T> =>
    deps.serial(async () => {
      await (loaded ??= deps.read().then(
        (value) => void (queue = restarted(parseQueue(value))),
        (error: unknown) => {
          // Not remembered: the next call reads again.
          loaded = null
          throw error
        }
      ))
      return fn()
    })
  /** Every change goes through the write queue, on the state as it is then. */
  const change = <T>(fn: () => Promise<T> | T): Promise<T> =>
    locked(async () => {
      const result = await fn()
      await persist()
      return result
    })
  const turnOn = (limit: unknown): void => {
    runGen++
    queue = { ...queue, on: true, why: null, started: 0, limit: queueLimit(limit) }
    spent = false
  }
  const pause = (why: string): void => {
    if (!queue.on) return
    queue = { ...queue, on: false, why }
    tell(`The queue stopped: ${why}`)
  }
  const free = (id: string): void => {
    queue = { ...queue, active: queue.active.filter((a) => a.id !== id) }
  }

  /** Pauses for a usage limit, and plans the resume only when every agent that hit it named a near reset. */
  const limitHit = async (cause: Hold['causes'][number], resetsAt: number | undefined): Promise<void> => {
    const paused = queue.on
    pause(LIMIT_WHY)
    const now = Date.now()
    if (resetsAt === undefined || resetsAt <= now || resetsAt - now > RESUME_AHEAD_MS) hold = null
    else if (paused) hold = !spent && queue.started < QUEUE_STARTS_MAX && (await resumeOn()) ? { at: resetsAt + RESUME_AFTER_MS, since: now, seen: now, causes: [cause] } : null
    // The latest reset counts: before it, one of them would hit the limit again.
    else if (hold) hold = { ...hold, at: Math.max(hold.at, resetsAt + RESUME_AFTER_MS), causes: [...hold.causes, cause] }
  }

  /** Each tick while a resume is planned: drops it on any doubt, resumes once when its time has come. */
  const resume = async (): Promise<void> => {
    if (!hold) return
    await locked(async () => {
      // A check under way when the worker is deactivated must not resume.
      if (stopped || !hold) return
      const { at, since, seen, causes } = hold
      const now = Date.now()
      hold.seen = now
      const todos = await deps.load()
      const sessionsOf = (id: string) => todos.find((t) => t.id === id)?.sessions ?? []
      const sound =
        now >= seen - 60_000 &&
        causes.every((c) => sessionsOf(c.id).some((s) => s.terminalId === c.terminalId && s.stopped?.limit)) &&
        // Someone started an agent on a waiting one since: the queue is not to start a second.
        !queue.items.some((i) => sessionsOf(i.id).some((s) => s.startedAt >= since))
      if (sound && now < at) return
      hold = null
      if (sound && now <= at + RESUME_LATE_MS && queue.started < QUEUE_STARTS_MAX && (await resumeOn()) && !(await deps.refusal())) {
        queue = { ...queue, on: true, why: null }
        spent = true
        tell('The usage limit reset: the queue resumed')
      }
      await persist()
    })
  }

  /** Frees the slots of the agents that are done with theirs. */
  const settle = async (one: QueueActive): Promise<void> => {
    if (one.terminalId === null) return
    const agents = await deps.agents(one.workspaceId)
    await change(async () => {
      const at = queue.active.find((a) => a.id === one.id)
      if (!at) return
      const todo = (await deps.load()).find((t) => t.id === at.id)
      if (!todo) return free(at.id)
      const agent = agents?.find((a) => a.terminalId === at.terminalId)
      const late = Date.now() - at.since > deps.timing.graceMs
      const busy = !!agent && agent.state !== 'done'
      if (busy) {
        at.worked = true
        at.quiet = null
      }
      const session = todo.sessions.find((s) => s.terminalId === at.terminalId)
      if (session?.stopped) {
        free(at.id)
        if (session.stopped.limit) return limitHit({ id: at.id, terminalId: at.terminalId! }, session.stopped.resetsAt)
        return tell(`${nameOf(todo)}: its agent stopped with an error and left the queue`)
      }
      const reported = isDone(todo) || (todo.status === 'review' && todo.notes.split(/\r?\n/).some((l) => l.startsWith(NEEDS_YOU_LINE)))
      // Orca cannot say what runs now: a reported to-do still holds its slot until it can.
      if (!agents || busy) return
      const over = at.worked || late
      if (!over || deps.checking(at.id)) return
      if (reported) return free(at.id)
      // An agent is also `done` between its boot and its prompt: it must hold.
      if (agent && Date.now() - (at.quiet ??= Date.now()) < deps.timing.quietMs) return
      free(at.id)
      tell(`${nameOf(todo)}: its agent finished without reporting done and left the queue`)
    })
  }

  /** Takes the next one to start into `active`, or null. */
  const pick = async () => {
    if (!queue.on || stopped || queue.active.length >= queue.limit) return null
    const why = await deps.refusal()
    if (why) {
      pause(why)
      return null
    }
    const todos = await deps.load()
    for (;;) {
      const item = queue.items.find((i) => !deps.held(i.id))
      if (!item) return null
      if (queue.started >= QUEUE_STARTS_MAX) {
        pause(`${QUEUE_STARTS_MAX} agents started; press Start to go on`)
        return null
      }
      queue = { ...queue, items: queue.items.filter((i) => i !== item) }
      const todo = todos.find((t) => t.id === item.id)
      if (!todo || isDone(todo)) continue
      if (isWaiting(todo)) {
        tell(`${nameOf(todo)} is waiting and left the queue`)
        continue
      }
      queue = { ...queue, started: queue.started + 1, active: [...queue.active, { ...item, workspaceId: '', terminalId: null, since: Date.now(), worked: false, quiet: null }] }
      return { item, todo }
    }
  }

  /** Starts the next one, while there is room. */
  const startNext = async (): Promise<void> => {
    for (;;) {
      const next = await locked(async () => {
        const picked = await pick()
        try {
          await persist()
        } catch (error) {
          // Not stored, so not launched: it goes back, else it would hold its slot as starting for ever.
          if (picked) {
            free(picked.item.id)
            queue = { ...queue, items: [picked.item, ...queue.items], started: queue.started - 1 }
          }
          throw error
        }
        return picked
      })
      if (!next) return
      const gen = runGen
      // Only the launch is caught: a write that fails after it must not read as "no agent started".
      let agent: Awaited<ReturnType<QueueDeps['launch']>>
      try {
        agent = await deps.launch(next.todo, next.item.agent, next.item.base)
      } catch (error) {
        await change(async () => {
          // Taken out of the queue while its agent was starting: it stays out.
          const kept = queue.active.some((a) => a.id === next.item.id)
          free(next.item.id)
          // Deleted while it started: nothing to try again, and the others go on. Its worktree may be there all the same.
          // It never started, so it is not counted (only within the same Start generation).
          if (gen === runGen) queue = { ...queue, started: Math.max(0, queue.started - 1) }
          if (!(await deps.load()).some((t) => t.id === next.item.id)) return tell(`${nameOf(next.todo)} was deleted while its agent was starting: check for its worktree`)
          // Back at the front: Start tries it again.
          queue = { ...queue, items: kept ? [next.item, ...queue.items] : queue.items }
          // Your Start of it got in first: it waits there, and the queue goes on.
          if (deps.held(next.item.id)) return
          pause(`no agent started on ${nameOf(next.todo)}: ${said(error)}`)
        })
        continue
      }
      await change(() => {
        const at = queue.active.find((a) => a.id === next.item.id)
        if (!at) return
        // With no terminal there is nothing to watch.
        if (!agent.terminalId) return free(at.id)
        Object.assign(at, agent, { since: Date.now() })
      })
    }
  }

  const look = async (): Promise<void> => {
    for (const one of [...queue.active]) await settle(one)
    await resume()
    await startNext()
    await change(() => {
      if (queue.on && !queue.items.length && !queue.active.length) queue = { ...queue, on: false }
    })
  }
  const arm = (): void => {
    if (stopped || timer !== undefined || !(queue.on || queue.active.length || hold)) return
    timer = setTimeout(() => {
      timer = undefined
      void pump()
    }, deps.timing.ms)
  }
  /** One look at a time. */
  const pump = (): Promise<void> =>
    (chain = chain
      .then(() => (stopped ? undefined : look()))
      .catch((error: unknown) => deps.log(`The queue failed to move on: ${said(error)}`))
      .then(arm))

  return {
    add: (id: string, agent: string): Promise<Queue> =>
      change(async () => {
        const todo = (await deps.load()).find((t) => t.id === id)
        if (!todo) throw invalid(`no to-do with id ${id}`)
        if (isDone(todo)) throw invalid(`${nameOf(todo)} is done`)
        if (queue.items.some((i) => i.id === id) || queue.active.some((a) => a.id === id)) return queue
        if (queue.items.length >= QUEUE_ITEMS_MAX) throw invalid(`the queue holds at most ${QUEUE_ITEMS_MAX} to-dos`)
        return (queue = { ...queue, items: [...queue.items, { id, agent }] })
      }),
    /** `id`'s session was resumed, its terminal `from` now `to`: the slot follows it. */
    resumed: (id: string, from: string, to: string): Promise<void> =>
      locked(async () => {
        const at = queue.active.find((a) => a.id === id && a.terminalId === from)
        if (!at) return
        // As a new start: the resumed agent gets the same time to get going.
        Object.assign(at, { terminalId: to, since: Date.now(), worked: false, quiet: null })
        await persist()
      }),
    /** You stopped the agent in `terminalId`: its slot is free at once, whichever to-do holds it. */
    stopped: async (terminalId: string): Promise<void> => {
      await change(() => void (queue = { ...queue, active: queue.active.filter((a) => a.terminalId !== terminalId) }))
      void pump()
    },
    /** Out of the queue, waiting or at work; an agent already started is not stopped. */
    remove: (id: string): Promise<Queue> =>
      change(() => (queue = { ...queue, items: queue.items.filter((i) => i.id !== id), active: queue.active.filter((a) => a.id !== id) })),
    start: async (limit: unknown): Promise<void> => {
      const why = await deps.refusal()
      if (why) throw invalid(why)
      await change(() => turnOn(limit))
      // Not awaited: making worktrees outlasts a panel's request.
      void pump()
    },
    /**
     * `start`, unless it runs already or nothing waits, checked and started in one step, so two asks start it once.
     * Returns how many wait. Writes only when it starts.
     */
    startIfIdle: async (): Promise<number | 'running' | 'empty'> => {
      const found = await locked(async () => {
        // Starting it again would reset the count of agents it has started.
        if (queue.on) return 'running'
        const waiting = queue.items.length
        if (!waiting) return 'empty'
        const why = await deps.refusal()
        if (why) throw invalid(why)
        turnOn(undefined)
        await persist()
        return waiting
      })
      if (typeof found === 'number') void pump()
      return found
    },
    /** Sets `id` to start once what it waits on is done; `agent` null takes that back. */
    after: (id: string, agent: string | null): Promise<void> =>
      change(async () => {
        const others = queue.after.filter((i) => i.id !== id)
        let by: string | undefined
        if (agent !== null) {
          by = (await deps.load()).find((t) => t.id === id)?.wait?.by
          if (!by) throw invalid('it waits on no other to-do')
          if (others.length >= QUEUE_ITEMS_MAX) throw invalid(`at most ${QUEUE_ITEMS_MAX} to-dos can be set to start later`)
        }
        queue = { ...queue, after: agent === null || !by ? others : [...others, { id, agent, by }] }
      }),
    /**
     * A change from `before` to `next` ticked to-dos done. `start`: the tick was yours or an agent's report, so those set
     * to start after one of them are queued; else you are only told. The queue starts only when nothing else waits in it
     * and neither you nor a failure paused it.
     */
    async released(before: readonly Todo[], next: readonly Todo[], start: boolean, branches: readonly string[]): Promise<void> {
      await change(async () => {
        const now = await deps.load()
        for (const item of [...queue.after]) {
          const was = before.find((t) => t.id === item.by)
          const blocker = next.find((t) => t.id === item.by)
          // Only this change's tick: a blocker deleted, done before, or since swapped for another starts nothing.
          if (!was || isDone(was) || !blocker || !isDone(blocker) || before.find((t) => t.id === item.id)?.wait?.by !== item.by) continue
          queue = { ...queue, after: queue.after.filter((i) => i.id !== item.id) }
          const todo = now.find((t) => t.id === item.id)
          if (!todo || isDone(todo) || isWaiting(todo)) continue
          if (!start) {
            tell(`${nameOf(todo)} no longer waits and can be started`)
            continue
          }
          if (queue.items.some((i) => i.id === item.id) || queue.active.some((a) => a.id === item.id)) continue
          // Others you lined up and have not started stay unstarted.
          const alone = !queue.items.length
          // The blocker's own branch, where its work is, while that worktree is still there.
          const base = blocker.project === todo.project ? blocker.sessions.find((s) => s.branch && branches.includes(s.branch))?.branch : undefined
          queue = { ...queue, items: [...queue.items, { id: item.id, agent: item.agent, ...(base ? { base } : {}) }] }
          if (queue.on) continue
          if (queue.why === null && alone) {
            runGen++
            spent = false
            queue = { ...queue, on: true, started: 0 }
          } else tell(`${nameOf(todo)} is in the queue: press Start`)
        }
      })
      void pump()
    },
    /** Takes `ids` out of what waits to start. */
    forget: (ids: ReadonlySet<string>): Promise<void> =>
      change(() => void (queue = { ...queue, items: queue.items.filter((i) => !ids.has(i.id)), after: queue.after.filter((i) => !ids.has(i.id)) })),
    /** The setting was switched off: nothing planned survives it. */
    dropResume: (): Promise<void> => change(() => void (hold = null)),
    pause: (): Promise<void> => change(() => void (queue = { ...queue, on: false, why: 'you paused it' })),
    /** At the worker's start: nothing starts again unasked; agents still at work keep their slots. */
    restore: async (): Promise<void> => {
      await change(async () => {
        // A resume planned before is not kept: nothing starts unasked after a restart.
        if ((await deps.readResume()) != null) await deps.writeResume(null)
        // Cut off after its blocker's tick was stored, before this heard of it: you are told, and nothing starts.
        const todos = queue.after.length ? await deps.load() : []
        for (const item of queue.after) {
          const todo = todos.find((t) => t.id === item.id)
          const blocker = todos.find((t) => t.id === item.by)
          if (!todo || isDone(todo) || isWaiting(todo) || !blocker || !isDone(blocker)) continue
          queue = { ...queue, after: queue.after.filter((i) => i.id !== item.id) }
          tell(`${nameOf(todo)} no longer waits and can be started`)
        }
      })
      arm()
    },
    stop: (): void => {
      stopped = true
      clearTimeout(timer)
      timer = undefined
    }
  }
}
