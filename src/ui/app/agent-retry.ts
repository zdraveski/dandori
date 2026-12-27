// Reviewer selection, agent retry flow, Run steps panel builder, and loose-agent promotion.
import { AGENTS, builderOf, chosenReviewer, isSeen, reachedAgent, seenAgents, suggestReviewer, type AgentChoice, type Sighting } from '../../agent-choice'
import { childrenOf, isDone, type Todo } from '../../model'
import type { Project } from '../../projects'
import { askStands, retryPlan, retryStep, type RetryAction, type RetryPlan } from '../../retry'
import { runLimit, type Runs } from '../../run-state'
import { focusAfterMake, madeNote } from '../loose'
import { agentName, clockOf, type RetryPanel, type RunPanel, type Ui } from '../view'
import type { createClickRouter } from './click-router'
import type { createDetailsLoadersController } from './details-loaders'
import type { createProjectsSettingsController } from './projects-settings'

export type AgentRetryDeps = {
  orca: typeof globalThis.orca
  detailsView: HTMLElement
  addInput: HTMLInputElement
  sectionsBox: HTMLElement | null
  loaders: ReturnType<typeof createDetailsLoadersController>
  projSettings: ReturnType<typeof createProjectsSettingsController>
  getClickRouter: () => ReturnType<typeof createClickRouter>
  getTodos: () => Todo[]
  getProjects: () => Project[]
  getUi: () => Ui
  getRuns: () => Runs
  selected: () => Todo | undefined
  stale: () => ReadonlySet<string>
  startWorkspace: () => string | null
  openSteps: (id: string) => number
  render: () => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  openIt: (what: string, request: Promise<unknown>) => void
  say: (text: string, error: boolean) => void
  showFailure: (error: unknown, fallback: string, again?: (() => void) | null) => void
  announce: (text: string) => void
  loadTodos: () => Promise<void>
  markLiveDirty: () => void
  drawSections: () => void
}

export function createAgentRetryController(deps: AgentRetryDeps) {
  const {
    orca,
    detailsView,
    addInput,
    sectionsBox,
    loaders,
    projSettings,
    getClickRouter,
    getTodos,
    getProjects,
    getUi,
    getRuns,
    selected,
    stale,
    startWorkspace,
    openSteps,
    render,
    run,
    openIt,
    say,
    showFailure,
    announce,
    loadTodos,
    markLiveDirty,
    drawSections
  } = deps

  /** The reviewer the user picked, by to-do id, in memory only (gone when the panel reloads); a to-do without one: the suggestion. */
  const reviewPicks = new Map<string, string>()
  /** The agent the user picked to retry a to-do with, by to-do id, in memory only; none: the plan's default. */
  const retryPicks = new Map<string, string>()
  /** The to-dos a retry is starting for, and the retry whose warning is up (the session it was asked for and the agent). */
  const retryingIds = new Set<string>()
  let confirmingRetry: { id: string; key: string; agent: string } | null = null
  /** Terminals whose to-do is being made, so a second click sends nothing. */
  const making = new Set<string>()

  /** The agent to review `todo`: the user's pick, else another agent than its builder (or another seen/enabled agent when no builder is recorded). */
  function reviewerOf(todo: Todo): { choice: AgentChoice; chosen: boolean } {
    const ui = getUi()
    const builder = builderOf(todo.sessions)
    const pick = reviewPicks.get(todo.id)
    if (pick) return { choice: chosenReviewer(builder, pick), chosen: true }
    const seen = agentsSeen()
    const suggested = suggestReviewer({ builder, picked: ui.agentPicked ? ui.agent : null, seen })
    if (!builder && suggested.agent === ui.agent) {
      const alt = seen.find((a) => a !== ui.agent) ?? (ui.agents ?? AGENTS).find((a) => a !== ui.agent)
      if (alt) return { choice: { agent: alt, builder: null, differs: false, source: seen.includes(alt) ? 'seen' : 'picker' }, chosen: false }
    }
    return { choice: suggested, chosen: false }
  }

  /** What Retry with another agent would do on `todo`: null unless its newest session is stopped and it is not Done (or the workspace list has not loaded). */
  function retryOf(todo: Todo): RetryPlan | null {
    const wsList = loaders.getWorkspaceList()
    if (!wsList) return null
    return retryPlan({
      sessions: todo.sessions,
      seen: agentsSeen(),
      workspaceIds: wsList.workspaces.map((w) => w.id),
      picked: retryPicks.get(todo.id),
      fallback: getUi().agent,
      done: isDone(todo),
      gone: stale(),
      now: Date.now(),
      name: agentName,
      clock: clockOf
    })
  }

  /** The agents on every to-do's linked sessions, and on the past sessions the Link menu has listed (`recent`, once it was opened). */
  function agentsSeen(): string[] {
    const sightings: Sighting[] = [...getTodos().flatMap((t) => t.sessions).filter(reachedAgent), ...(loaders.getRecent() ?? []).map((r) => ({ agent: r.agent, at: r.updatedAt }))]
    return seenAgents(sightings)
  }

  /** A pick is dropped when its to-do is gone or its agent is neither a built-in agent nor seen any more. */
  function pruneReviewPicks(): void {
    const todos = getTodos()
    const ui = getUi()
    // The retry picks go the same way.
    if (retryPicks.size) {
      const kept = new Set(todos.map((t) => t.id))
      const known = agentsSeen()
      for (const [id, agent] of retryPicks) if (!kept.has(id) || !((ui.agents ?? AGENTS).some((a) => a === agent) || isSeen(known, agent))) retryPicks.delete(id)
    }
    if (reviewPicks.size === 0) return
    const ids = new Set(todos.map((t) => t.id))
    const seen = agentsSeen()
    for (const [id, agent] of reviewPicks) if (!ids.has(id) || !((ui.agents ?? AGENTS).some((a) => a === agent) || isSeen(seen, agent))) reviewPicks.delete(id)
  }

  /**
   * Retry with another agent in `todo`'s details; absent unless its newest session is stopped (and the to-do is not Done). A warning
   * that no longer fits what the panel would do (another to-do, session, agent, a closed workspace, an agent active there) is
   * dropped here, so no warning is held that is not shown.
   */
  function retryPanelOf(todo: Todo): RetryPanel | undefined {
    const plan = retryOf(todo)
    if (confirmingRetry && (confirmingRetry.id !== todo.id || !askStands(plan, confirmingRetry))) confirmingRetry = null
    if (!plan || (!plan.agent && !plan.blocked)) return undefined
    return {
      agent: plan.agent ?? '',
      line: plan.line,
      key: plan.key,
      stoppedAgent: plan.stoppedAgent,
      busy: retryingIds.has(todo.id),
      gone: plan.workspaceOpen ? null : plan.session.workspace,
      canResume: plan.canResume,
      blocked: plan.blocked,
      confirming: !!confirmingRetry
    }
  }

  /** The selected to-do, when its Retry warning is up. */
  function retryWarned(): Todo | null {
    const todo = selected()
    return todo && retryPanelOf(todo)?.confirming ? todo : null
  }

  /** Puts the focus back on Retry (or on the warning's Cancel), else on the details, so a click that changes the panel does not drop it. */
  function focusRetry(button: 'session-retry' | 'retry-cancel'): void {
    const found = detailsView.querySelector<HTMLElement>(`[data-action="${button}"]`) ?? detailsView.querySelector<HTMLElement>('[data-action="session-retry"]')
    ;(found ?? detailsView).focus()
  }

  /** As `focusRetry`, for Stop: its Cancel, else the Stop that asked, else the details. */
  function focusStop(button: 'stop-ask' | 'stop-cancel', key: string | undefined): void {
    const found = [...detailsView.querySelectorAll<HTMLElement>(`[data-action="${button}"]`)].find((b) => button === 'stop-cancel' || b.dataset.key === key)
    ;(found ?? detailsView).focus()
  }

  /** A click in Retry with another agent: `retryStep` says what happens, this does it. */
  function retryClick(todo: Todo, action: RetryAction): void {
    const asked = confirmingRetry && confirmingRetry.id === todo.id ? confirmingRetry : null
    const step = retryStep({ plan: retryOf(todo), asked, action, busy: retryingIds.has(todo.id) })
    confirmingRetry = step.ask ? { id: todo.id, ...step.ask } : null
    if (step.launch) retryNow(todo, step.launch.key, step.launch.agent)
    else render()
    if (step.resume) openIt('the session', orca.plugin.request('sessions.open', { id: todo.id, key: step.resume }))
    focusRetry(step.ask ? 'retry-cancel' : 'session-retry')
  }

  /** Starts `agent` on `todo` in its stopped session's workspace (the worker checks the session `key` is still the newest). */
  function retryNow(todo: Todo, key: string, agent: string): void {
    if (retryingIds.has(todo.id)) return
    const load = loaders.getAgentLoads()
    const name = todo.ref || todo.title
    retryingIds.add(todo.id)
    render()
    run(
      orca.plugin.request('todos.retry', { id: todo.id, key, agent }).finally(() => {
        retryingIds.delete(todo.id)
        render()
        // Retry is gone once the new agent is the newest session: the focus it had goes to the details, not to nothing.
        if (!detailsView.hidden && (!document.activeElement || document.activeElement === document.body)) focusRetry('session-retry')
      }),
      () => load === loaders.getAgentLoads() && say(`${agentName(agent)} is retrying ${name}`, false),
      undefined,
      'Could not retry with that agent.'
    )
  }

  /** Run steps in `todo`'s details; absent for a to-do with no sub-issues. */
  function runPanelOf(todo: Todo): RunPanel | undefined {
    const todos = getTodos()
    if (todo.parentId || isDone(todo) || !childrenOf(todos, todo.id).length) return undefined
    const clickRouter = getClickRouter()
    const c = clickRouter.getConfirmingRun()
    const same = c?.id === todo.id && c.agent === getUi().agent && c.workspaceId === startWorkspace() && c.limit === runLimit(openSteps(todo.id))
    const check = getProjects().find((p) => p.name.toLowerCase() === todo.project?.toLowerCase())?.check
    return {
      reports: projSettings.isReportsEnabled(),
      busy: clickRouter.getRunningAsk() === todo.id,
      stopping: clickRouter.stoppingRuns.has(todo.id),
      open: openSteps(todo.id),
      view: getRuns()[todo.id] ?? null,
      check,
      confirming: same ? c : null
    }
  }

  async function makeFromAgent(terminalId: string, byKey: boolean): Promise<void> {
    if (making.has(terminalId)) return
    making.add(terminalId)
    // Its place among the section's rows, read before a redraw takes it away.
    const at = [...(sectionsBox?.querySelectorAll<HTMLElement>('.sec[data-key="loose"] .ag-row') ?? [])].findIndex((row) => row.dataset.key === terminalId)
    try {
      const { todo, created } = (await orca.plugin.request('agents.toTodo', { terminalId })) as { todo: Todo; created: boolean }
      await loadTodos()
      // Its button is gone: the keyboard must not fall to the page.
      if (byKey && sectionsBox) (focusAfterMake(sectionsBox, todo.id, at) ?? addInput).focus()
      announce(madeNote(todo, created))
    } catch (error) {
      showFailure(error, 'Could not make the to-do.')
      // The agent may be gone: its row must not stay.
      markLiveDirty()
      drawSections()
    } finally {
      making.delete(terminalId)
    }
  }

  return {
    reviewerOf,
    retryOf,
    pruneReviewPicks,
    retryPanelOf,
    retryWarned,
    focusStop,
    retryClick,
    runPanelOf,
    makeFromAgent,
    setReviewPick: (todoId: string, agent: string) => { reviewPicks.set(todoId, agent) },
    setRetryPick: (todoId: string, agent: string) => { retryPicks.set(todoId, agent) },
    clearConfirmingRetry: () => { confirmingRetry = null }
  }
}
