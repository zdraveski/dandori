// Agent reports inbox, Run steps, Queue, Check commands, and palette automation commands.
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import type { HostCallError } from 'orca/worker'
import { childrenOf as stepsOf, stepAfter } from '../../bin/next.mjs'
import { finishedByAgent } from '../auto-review'
import { CHECKS_KEY, createChecks, overtaken, type Pending } from '../check'
import { workspaceFor } from '../codefolder'
import { doneGate, GATE_SETTING } from '../done-gate'
import { fileStamp, readText } from '../filesync'
import { INBOX_READ_MAX, readInbox } from '../inbox'
import { parseList, splitListPath } from '../listfile'
import {
  agentNeedsYou,
  agentPrompt,
  checklist,
  isDone,
  linkSession,
  needsYou,
  NEEDS_YOU_LINE,
  parsePatch,
  repoKey,
  updateTodo,
  type Todo
} from '../model'
import { NEW_NOTE_KEY, NOTES_SETTING } from '../notes'
import { parseNoteIdea, parseNoteIdeas, pruneNoteIdeas, withNoteIdea, NOTE_IDEAS_KEY } from '../note-agent'
import { clip, NOTIFICATIONS_SETTING, notesFullNotice, notesTrimmedNotice, type Notice } from '../notify'
import { findProject, isConnected } from '../projects'
import { createQueue } from '../queue'
import { QUEUE_KEY, QUEUE_RESUME_KEY, QUEUE_RESUME_SETTING } from '../queue-state'
import { findByRef } from '../refs'
import { nextId } from '../repeat'
import {
  applyReports,
  droppedLog,
  INBOXES,
  inboxOf,
  newInstance,
  parseInstance,
  parseReports,
  parseSent,
  refusedLog,
  reopenOnFindings,
  reportFooter,
  REPORTS_INSTANCE_KEY,
  REPORTS_SENT_KEY,
  REPORTS_SETTING,
  trimmedLog,
  unsavedLog,
  withSent,
  type Handout,
  type Report
} from '../reports'
import { continuationText } from '../retry'
import { createRunner, runLimit, RUNS_KEY } from '../run'
import { parseSuggestion, parseTriage, TRIAGE_KEY, withSuggestion } from '../triage'
import { checkOf, checkTiming, errorCode, fields, host, hostTiming, idOf, invalid, message, reportInbox, runTiming, textOf, within, WSL_PATH, type WorkspaceRow } from './ctx'
import type { AutomationService, WorkerCtx } from './ctx'

export function registerAutomationService(ctx: WorkerCtx): AutomationService {
  const {
    orca,
    serial,
    forCli,
    load,
    loadProjects,
    loadRefs,
    save,
    change,
    noteEdits,
    workspaces,
    byIdOrRef,
    todoOf
  } = ctx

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
  ctx.onStop(() => {
    reportsStopped = true
    clearTimeout(reportTimer)
    reportTimer = undefined
  })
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
        const ids = new Set((await ctx.notes.loadNotes()).map((n) => n.id))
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
        handout === 'review' && ctx.agents.autoPending.size
          ? reopenOnFindings(applied.todos, rest, ctx.agents.autoPending, (ref) => { const id = (applied.todos.find((t) => t.id === ref) ?? findByRef(applied.todos, ref, { moved }))?.id; return id && sent.has(id) ? id : undefined }, Date.now())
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
      for (const id of reopen?.decided ?? []) ctx.agents.autoPending.delete(id)
      await runner.reported(heard, before, stored, moved)
      if (changed) unblocked(before, todos, true)
      // A done report of the work an agent was given starts the reviewer, when that is on; split, review and flesh reports never do.
      if (changed && handout === 'work') {
        const done = heard.flatMap((r) => (r.kind === 'done' ? [(before.find((t) => t.id === r.ref) ?? findByRef(before, r.ref, { moved }))?.id ?? ''] : []))
        ctx.agents.autoReview(before, stored, new Set(done))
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
    if (ctx.stopped || (await orca.settings.get(NOTIFICATIONS_SETTING)) === false || !orca.host.has('notifications.show')) return
    await within(orca.host.call('notifications.show', { ...notice, body: clip(notice.body) }), hostTiming.ms, 'a notification')
  }
  const runner = createRunner({
    load,
    serial,
    read: () => orca.storage.get(RUNS_KEY),
    write: (runs) => orca.storage.set(RUNS_KEY, runs),
    reportsOn,
    checking: (id) => checks.has(id),
    starting: (id) => ctx.agents.isLaunchingOrReplying(id),
    freshRead: () => freshReports(),
    workspace: async (workspaceId) => {
      const { workspaces: rows } = await host('list workspaces', orca.host.call('workspace.list'))
      const found = rows.find((w) => w.id === workspaceId)
      if (!found) return { why: `no workspace with id ${workspaceId}; pick one from workspaces.list` }
      const name = found.project ?? found.name
      return onThisComputer(rows, workspaceId) ? { name } : { why: `An agent in ${name} cannot report back: pick a workspace on this computer` }
    },
    agents: ctx.agents.agentsIn,
    launch: async (step, workspaceId, agent, wanted) => {
      const workspace = (await workspaces()).find((w) => w.id === workspaceId)
      if (!workspace) throw new Error('its workspace is not open in Orca')
      const terminalId = await ctx.agents.launchOn(step, workspace, agent, wanted)
      // As with Start: an agent has it, so it leaves the queue.
      if (terminalId !== null) await agentQueue.forget(new Set([step.id]))
      return terminalId
    },
    // A file deleted or a list line taken out, before the poll read it: the list still has the to-do.
    inFile: async (todo) => {
      const project = todo.project ? findProject(await loadProjects(), todo.project) : undefined
      if (!project || !isConnected(project)) return true
      const path = Object.entries(await ctx.sync.loadSynced()).find(([, record]) => record.id === todo.id && !record.left)?.[0]
      if (!path) return true
      const list = splitListPath(path)
      const text = await readText(list?.file ?? path)
      return text !== null && (!list || parseList(text).items.some((item) => item.key === list.key))
    },
    link: async (stepId, workspaceId, agent, terminalId) => {
      const workspace = (await workspaces()).find((w) => w.id === workspaceId) ?? { id: workspaceId, name: workspaceId, branch: null, project: null }
      const before = await load()
      const linked = linkSession(before, stepId, ctx.agents.startedIn(workspace, agent, terminalId), Date.now())
      if (!linked) throw new Error('the step is gone')
      noteEdits(before, linked.todos)
      await save(linked.todos)
    },
    notify: showNotice,
    log: (line) => orca.log(line),
    timing: runTiming
  })
  ctx.onStop(runner.deactivate)

  const agentQueue = createQueue({
    serial,
    load,
    read: () => orca.storage.get(QUEUE_KEY),
    write: (state) => orca.storage.set(QUEUE_KEY, state),
    resumeOn: async () => (await orca.settings.get(QUEUE_RESUME_SETTING)) === true,
    readResume: () => orca.storage.get(QUEUE_RESUME_KEY),
    writeResume: (at) => orca.storage.set(QUEUE_RESUME_KEY, at),
    refusal: async () => {
      return ctx.agents.noCreate('the queue') ?? ((await reportsOn()) ? null : 'turn on Agent reports in Settings')
    },
    // Each in a worktree of its own, so two never write into one folder.
    // As your Start, so neither starts a second agent while the other's is on its way.
    launch: (todo, agent, base) =>
      ctx.agents.launchesAlone(todo.id, 'start', async () => {
        const target = await ctx.agents.worktreeFor(todo, await ctx.agents.codeFolderOf(todo))
        if (target && !('reason' in target) && !((target.project.hostId === null || target.project.hostId === 'local') && !WSL_PATH.test(target.project.path)))
          throw new Error(`an agent in ${target.project.name} cannot report back: it is not on this computer`)
        await runner.interrupt(todo.id, (ref) => `another agent was started on ${ref}`)
        // The blocker's worktree may be gone since this was queued, and its branch with it: then from the project's own.
        const open = base ? await orca.host.call('workspace.list').catch(() => null) : null
        const project = target && !('reason' in target) ? target.project.id : null
        const there = !open || open.truncated || open.workspaces.some((w) => w.branch === base && (!project || !w.projectId || w.projectId === project))
        const after = await ctx.agents.startInWorktree(todo, agent, there ? base : undefined)
        const session = after.sessions[0]
        return { workspaceId: session.workspaceId, terminalId: session.terminalId }
      }),
    agents: ctx.agents.agentsIn,
    checking: (id) => checks.has(id),
    held: (id) => runner.isHeld(id) || runner.isStarting(id) || ctx.agents.isLaunchingOrReplying(id),
    notify: (body) => showNotice({ title: 'To-do queue', body }),
    log: (line) => orca.log(line),
    timing: runTiming
  })
  ctx.onStop(agentQueue.stop)
  // Not awaited: a caller may be in the write queue, which the queue takes too.
  const unblocked = (before: readonly Todo[], next: readonly Todo[], start: boolean): void => {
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
      const needing = (await ctx.ops.forNotices()).shown.filter(needsYou)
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


  // First in the write queue, so a run left by the last worker is over before anything else moves.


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
      if (outcome.ok) ctx.agents.autoReview(before, stored, new Set([todo.id]))
    },
    log: (line) => orca.log(line),
    timing: checkTiming
  })
  ctx.onStop(checks.stop)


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
        const result = await ctx.todos.updateOneUnlocked(input, (todos) => (before = todos))
        return { kind: 'done' as const, todo: result, before }
      }
      let savedRest = false
      if ((await gateOn()) && doneGate(current, true, 'agent').hold) {
        if (rest) {
          await ctx.todos.updateOneUnlocked(others)
          savedRest = true
        }
        const result = await holdDone(current.id)
        if (result.held) return { kind: 'held' as const, todo: result.todo }
        // Nothing was open any more (this request's own description, or a tick, got in first): a `done` as with no gate.
        current = byIdOrRef(await load(), key)
        if (!current || isDone(current)) {
          let before: readonly Todo[] = []
          const result = await ctx.todos.updateOneUnlocked(savedRest ? doneOnly : input, (todos) => (before = todos))
          return { kind: 'done' as const, todo: result, before }
        }
      }
      if (checkOf(await loadProjects(), current)) {
        if (rest && !savedRest) await ctx.todos.updateOneUnlocked(others)
        const after = byIdOrRef(await load(), key) ?? current
        await checks.add([{ id: after.id, cli: true, by: patch.doneBy ?? null, text: '', status: after.status, project: after.project ?? '' }])
        return { kind: 'checking' as const, todo: after }
      }
      let before: readonly Todo[] = []
      const result = await ctx.todos.updateOneUnlocked(savedRest ? doneOnly : input, (todos) => (before = todos))
      return { kind: 'done' as const, todo: result, before }
    })
    if (outcome.kind === 'held') return { ...outcome.todo, held: true }
    if (outcome.kind === 'checking') return { ...outcome.todo, checking: true }
    unblocked(outcome.before, ctx.todos.withOne(outcome.before, outcome.todo), false)
    return outcome.todo
  })


  const boot = (): void => {
    void agentQueue.restore().catch((error: unknown) => orca.log(`Could not read the queue (${message(error)})`))
    void runner.restore().catch((error: unknown) => orca.log(`Could not end the runs left over: ${message(error)}`))
    void checks.restore().catch((error: unknown) => orca.log(`Could not end the checks left over: ${message(error)}`))
  }

  return {
    inboxFor,
    reportsOn,
    ticksOn,
    gateOn,
    readReports,
    freshReports,
    armReports,
    onThisComputer,
    footerFor,
    footerHere,
    withEarlier,
    handOut,
    instanceId,
    showNotice,
    runner,
    agentQueue,
    checks,
    unblocked,
    boot
  }
}
