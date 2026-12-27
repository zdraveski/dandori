// Page rendering (Settings, Guide, Connect, Standup report, Calendar, Projects) and To-do Details view rendering.
import { reviewerLine } from '../../agent-choice'
import { minutesText } from '../../effort'
import {
  childrenOf,
  isDone,
  needsYou,
  parentOf,
  removeChecklistItem,
  sessionKey,
  tagColor,
  type Narrow,
  type Scope,
  type TagColor,
  type TextField,
  type Todo
} from '../../model'
import { isConfigFile } from '../../offers'
import { isConnected, type Project } from '../../projects'
import type { Queue } from '../../queue-state'
import type { Conflict, FolderStatuses } from '../../todofile'
import type { Suggestions } from '../../triage'
import { esc } from '../markdown'
import { previous, type History, type Page } from '../history'
import { morphTo } from '../paint'
import type { Span } from '../report'
import {
  activityHtml,
  agentName,
  blocksHtml,
  canStop,
  codeFolderPlaceholder,
  conflictNoticeHtml,
  detailsBackHtml,
  detailsChecklistHtml,
  detailsDatesHtml,
  detailsFileHtml,
  detailsHtml,
  detailsLabelsHtml,
  detailsLinksHtml,
  detailsPriorityHtml,
  detailsProblemHtml,
  detailsSessionsHtml,
  detailsStartHtml,
  detailsStatusHtml,
  doneBetween,
  evidenceHtml,
  listGroups,
  menuListHtml,
  neighbours,
  pageNavHtml,
  paletteHtml,
  parentLinkHtml,
  projectMark,
  projectsPageHtml,
  refChipHtml,
  scopeLabel,
  settingsHtml,
  spentHtml,
  stepperHtml,
  subIssuesHtml,
  type AgentPanel,
  type MenuItem,
  type ProblemEntry,
  type RetryPanel,
  type RunPanel,
  type Ui
} from '../view'
import type { createAgentRetryController } from './agent-retry'
import type { createClickRouter } from './click-router'
import type { createDetailsFieldsController } from './details-fields'
import type { createDetailsLoadersController } from './details-loaders'
import {
  cachedCalendar,
  cachedGuide,
  cachedReport,
  clearColdError,
  clearGuideError,
  coldError,
  guideError,
  loadCalendar,
  loadGuide,
  loadReport
} from './lazy-pages'
import type { RenderMemo } from './memo'
import { element, isMac, isTextField, setFieldError, type FileRef, type Mode } from './parsers'
import type { createProjectsSettingsController } from './projects-settings'

export type DetailsViewDeps = {
  mode: Mode
  detailsView: HTMLElement
  reducedMotion: MediaQueryList
  drawn: WeakMap<HTMLElement, string>
  press: { holds: (el: HTMLElement) => boolean }
  memo: RenderMemo
  replyDrafts: Map<string, string>
  duplicatingIds: Set<string>
  detailsFields: ReturnType<typeof createDetailsFieldsController>
  loaders: ReturnType<typeof createDetailsLoadersController>
  projSettings: ReturnType<typeof createProjectsSettingsController>
  getAgentRetry: () => ReturnType<typeof createAgentRetryController>
  getClickRouter: () => ReturnType<typeof createClickRouter>
  getTodos: () => Todo[]
  getProjects: () => Project[]
  getUi: () => Ui
  getColors: () => Record<string, TagColor>
  getStatuses: () => FolderStatuses
  getConflicts: () => Record<string, Conflict>
  getTriaged: () => Suggestions
  getQueue: () => Queue
  getMenu: () => { name: string; active: number } | null
  getHistory: () => History
  getSelectedId: () => string | null
  getPaletteTag: () => string | null
  clearPaletteTag: () => void
  getReport: () => { span: Span; offset: number }
  setReport: (next: { span: Span; offset: number }) => void
  getCalendar: () => { month: string; day: string | null }
  scopeNow: () => Scope
  scoped: (scope?: Scope) => Todo[]
  groupsNow: () => ReturnType<typeof listGroups>
  findTodo: (id: string | null | undefined) => Todo | undefined
  stale: () => ReadonlySet<string>
  menuOf: (name: string) => { items: MenuItem[]; current: string; empty?: string }
  pointTo: (field: HTMLElement, name: string, open: boolean, active: number) => void
  paint: (el: HTMLElement, html: string) => void
  render: () => void
  announce: (text: string) => void
  syncAttachStatus: (id: string) => void
  renderPrompt: (todo: Todo) => void
  retryPanelOf: (todo: Todo) => RetryPanel | undefined
  runPanelOf: (todo: Todo) => RunPanel | undefined
}

export function createDetailsViewController(deps: DetailsViewDeps) {
  const {
    mode,
    detailsView,
    reducedMotion,
    drawn,
    press,
    memo,
    replyDrafts,
    duplicatingIds,
    detailsFields,
    loaders,
    projSettings,
    getAgentRetry,
    getClickRouter,
    getTodos,
    getProjects,
    getUi,
    getColors,
    getStatuses,
    getConflicts,
    getTriaged,
    getQueue,
    getMenu,
    getHistory,
    getSelectedId,
    getPaletteTag,
    clearPaletteTag,
    getReport,
    setReport,
    getCalendar,
    scopeNow,
    scoped,
    groupsNow,
    findTodo,
    stale,
    menuOf,
    pointTo,
    paint,
    render,
    announce,
    syncAttachStatus,
    renderPrompt,
    retryPanelOf,
    runPanelOf
  } = deps

  const { sizedTextareas } = detailsFields
  const renderDue = (todo: Todo): void => detailsFields.renderDue(todo)
  const renderMore = (todo: Todo): void => detailsFields.renderMore(todo)
  const renderRepeat = (todo: Todo): void => detailsFields.renderRepeat(todo)
  const renderWait = (todo: Todo): void => detailsFields.renderWait(todo)
  const renderField = (todo: Todo, field: TextField): void => detailsFields.renderField(todo, field)
  const autosize = (area: HTMLTextAreaElement): void => detailsFields.autosize(area)
  const sayLink = (message: string | null): void => detailsFields.sayLink(message)
  const folderPending = (): boolean => loaders.folderPending()
  const startWorkspace = (): string | null => loaders.startWorkspace()
  const folderStamp = (todo: Todo): string => loaders.folderStamp(todo)
  const loadActivity = (id: string, stamp: string): void => loaders.loadActivity(id, stamp)
  const loadEvidence = (id: string, stamp: string, opts?: { refresh?: boolean; includePr?: boolean; redraw?: boolean }): void => loaders.loadEvidence(id, stamp, opts)
  const loadReportEffort = (stamp: string): void => loaders.loadReportEffort(stamp)
  const loadFolder = (todo: Todo, stamp: string): void => loaders.loadFolder(todo, stamp)
  const fileFor = (todo: Todo): Promise<FileRef | null> => loaders.fileFor(todo)

  /** The time the report page was last drawn at: Copy takes the same day as the page shows. */
  let reportDrawn = 0
  /** The Guide section to scroll to once it shows. */
  let guideSection: string | null = null
  /** The open to-do's file, once known; null for one kept only in Dandori. */
  let shownFile: { id: string; file: FileRef | null } | null = null

  /** Problems of the connected projects in scope: all of them, the focused project, or those linked to the focused repo. */
  function scopedProblems(scope: Scope): ProblemEntry[] {
    const [kind, ...rest] = scope.split(':')
    const name = rest.join(':').toLowerCase()
    const statuses = getStatuses()
    return getProjects()
      .filter((p) => isConnected(p) && (scope === 'all' || (kind === 'project' && p.name.toLowerCase() === name) || (kind === 'repo' && p.repo?.toLowerCase() === name)))
      // A config problem is reported under the project, not in the list's bar: its file is not in the to-do folder.
      .flatMap((p) => (statuses[p.name.toLowerCase()]?.problems ?? []).filter((q) => !isConfigFile(q.file)).map((q) => ({ ...q, project: p.name })))
  }

  /** What the Standup report shows: its day or week, within the focus in effect. */
  function reportView(now = Date.now()) {
    const scope = scopeNow()
    const report = getReport()
    return { todos: scoped(scope), span: report.span, offset: report.offset, now, scope: scopeLabel(getTodos(), scope, getProjects()) }
  }

  /** Another day or week on the report, or the other of the two (from the current one); says where it went. */
  function showPeriod(span: Span, offset: number): void {
    setReport({ span, offset })
    render()
    const view = reportView()
    const mod = cachedReport()
    const tell = (r: typeof import('../report')): void => {
      if (!detailsView.dataset.id?.startsWith('page:report:')) return
      const { start, end } = r.periodOf(span, offset, view.now)
      announce(`${r.periodLabel(span, offset, view.now)}: ${doneBetween(view.todos, start, end).length} done.`)
    }
    if (mod) tell(mod)
    else
      void loadReport().then(
        (r) => {
          render()
          tell(r)
        },
        () => render()
      )
  }

  /** Settings, the Guide, Connect and the report change in place, so a switch slides and Copy crossfades; Manage projects and Connect keep a name being typed. */
  function renderPage(kind: Page): void {
    const todos = getTodos()
    const projects = getProjects()
    const ui = getUi()
    const before = previous(getHistory())?.kind
    const from = kind !== 'settings' && before === 'settings' ? 'Settings' : kind === 'connect' && before === 'projects' ? 'Projects' : null
    const nav = pageNavHtml(mode, from)
    const key = `page:${kind}:${from}`
    const fresh = detailsView.dataset.id !== key
    if (fresh) detailsView.dataset.id = key
    if (kind === 'settings' || kind === 'guide' || kind === 'connect' || kind === 'report' || kind === 'calendar') {
      const typing = detailsView.querySelector('#c-new, #c-folder, #s-folder, #s-restore')
      if (!fresh && typing && document.activeElement === typing) return
      if (fresh) {
        if (kind === 'guide') clearGuideError()
        if (kind === 'calendar' || kind === 'report') clearColdError()
      }
      const copied = loaders.getCopied()
      const loadFailed = (title: string): string =>
        `${nav}\n<h1 class="page-title" tabindex="-1">${title}</h1><p class="empty-hint">Could not load this page. <button class="link-btn" type="button" data-action="lazy-retry" data-value="${kind}">Retry</button></p>`
      const html =
        kind === 'guide'
          ? (() => {
              const mod = cachedGuide()
              if (mod) return mod.guideHtml(nav, copied?.what === 'brief' ? copied.result : null, projSettings.isCliEnabled() ? projSettings.getCliCommand() : null, todos.length === 0, isMac)
              if (guideError()) return loadFailed('Guide')
              void loadGuide().then(() => render(), () => render())
              return `${nav}\n<h1 class="page-title" tabindex="-1">Guide</h1><p class="empty-hint">Loading…</p>`
            })()
          : kind === 'calendar'
            ? (() => {
                const mod = cachedCalendar()
                if (mod) return mod.calendarHtml({ ...getCalendar(), todos: scoped(scopeNow()), now: Date.now(), scope: scopeLabel(todos, scopeNow(), projects) }, nav)
                if (coldError()) return loadFailed('Calendar')
                void loadCalendar().then(() => render(), () => render())
                return `${nav}\n<h1 class="page-title" tabindex="-1">Calendar</h1><p class="empty-hint">Loading…</p>`
              })()
          : kind === 'report'
            ? (() => {
                const stamp = `${todos.length}:${todos.reduce((max, t) => Math.max(max, t.doneAt ?? 0, t.updatedAt), 0)}`
                if (stamp !== loaders.getReportEffortFor()) loadReportEffort(stamp)
                const mod = cachedReport()
                if (mod) return mod.reportHtml({ ...reportView((reportDrawn = Date.now())), copied: copied?.what === 'report' ? copied.result : null, effort: loaders.getReportEffort() }, nav)
                if (coldError()) return loadFailed('Standup report')
                void loadReport().then(() => render(), () => render())
                return `${nav}\n<h1 class="page-title" tabindex="-1">Standup report</h1><p class="empty-hint">Loading…</p>`
              })()
            : kind === 'connect'
            ? projSettings.connectHtml(nav)
            : (() => {
                const { defaultFolderSaved, ...sp } = projSettings.settingsProps()
                return settingsHtml({ ...sp, projects: projects.length, subs: ui.subs, appearance: ui.appearance, folderSaved: defaultFolderSaved, agents: ui.agents }, nav)
              })()
      if (fresh) {
        detailsView.innerHTML = html
      } else if (drawn.get(detailsView) !== html) {
        // Pressed on: left as drawn, so the release redraws it.
        if (press.holds(detailsView)) return
        // A to-do done elsewhere can move the report's rows: focus stays with the to-do it was on.
        const row = (kind === 'report' || kind === 'calendar') && document.activeElement instanceof HTMLElement && document.activeElement.matches('.report .dn-row') ? document.activeElement.dataset.id : undefined
        morphTo(detailsView, html)
        if (row) (detailsView.querySelector<HTMLElement>(`.report [data-id="${CSS.escape(row)}"]`) ?? detailsView.querySelector<HTMLElement>('.page-title'))?.focus({ preventScroll: true })
      }
      drawn.set(detailsView, html)
      if (kind === 'guide' && guideSection && cachedGuide()) {
        const target = detailsView.querySelector(`#g-${CSS.escape(guideSection)}`)
        target?.scrollIntoView({ block: 'start', behavior: fresh || reducedMotion.matches ? 'auto' : 'smooth' })
        const heading = detailsView.querySelector<HTMLElement>(`#g-${CSS.escape(guideSection)}-h`)
        const active = document.activeElement
        if (heading && (!active || active === document.body || active === detailsView || active.classList.contains('page-title'))) {
          heading.focus({ preventScroll: true })
        }
        guideSection = null
      }
      return
    }
    if (fresh) detailsView.innerHTML = projectsPageHtml(nav)
    projSettings.renderProjectsRows()
  }

  const makingFor = (projectName: string | null): string | null => {
    if (!projectName) return null
    const prefix = `${projectName.toLowerCase()}:`
    for (const entry of getClickRouter().makingList) if (entry.toLowerCase().startsWith(prefix)) return entry.slice(prefix.length)
    return null
  }

  /** Its own agent: the newest session whose terminal Orca still lists. */
  function replyTarget(todo: Todo): Todo['sessions'][number] | undefined {
    const gone = stale()
    return [...todo.sessions].sort((a, b) => b.at - a.at).find((s) => s.terminalId && !gone.has(s.terminalId))
  }

  /** What the Agent section and its Actions menu are drawn from. */
  function agentPanelOf(todo: Todo): AgentPanel {
    const todos = getTodos()
    const ui = getUi()
    const queue = getQueue()
    const triaged = getTriaged()
    const clickRouter = getClickRouter()
    const gone = stale()
    // A warning whose agent finished is not drawn: dropped, so it takes no Escape and does not come back.
    const stopAsk = clickRouter.getConfirmingStop()
    if (stopAsk?.id === todo.id && !todo.sessions.some((s) => sessionKey(s) === stopAsk.key && canStop(todo, s, gone))) clickRouter.clearConfirmingStop()
    const intro = !todos.some((t) => t.sessions.length > 0)
    const target = replyTarget(todo)
    const actLog = loaders.getActivityLog()
    const folderInfo = loaders.getFolderInfo()
    const copied = loaders.getCopied()
    return {
      stale: gone,
      stopAsked: clickRouter.getConfirmingStop()?.id === todo.id ? clickRouter.getConfirmingStop()!.key : null,
      stopping: todo.sessions.map(sessionKey).find((k) => clickRouter.stoppingKeys.has(`${todo.id}:${k}`)) ?? null,
      replying: !!target && (target.state === 'waiting' || target.state === 'blocked' || needsYou(todo)),
      intro,
      hasHistory: actLog?.id === todo.id && ((actLog.spent ?? 0) > 0 || (actLog.tokens ?? 0) > 0),
      // As while the list loads: Start waits until the to-do's folder says where.
      workspaces: folderPending() ? null : loaders.getWorkspaceList()?.workspaces ?? null,
      workspaceId: startWorkspace(),
      agent: ui.agent,
      agents: ui.agents,
      starting: clickRouter.startingIds.has(todo.id),
      recent: loaders.getRecent(),
      menu: getMenu(),
      running: loaders.getRunning(),
      runningError: loaders.getRunningError(),
      sending: loaders.isSending(todo.id),
      split: todo.parentId ? undefined : { reports: projSettings.isReportsEnabled(), busy: clickRouter.getSplittingId() === todo.id },
      review: {
        reports: projSettings.isReportsEnabled(),
        busy: clickRouter.getReviewingId() === todo.id,
        reviewer: (() => {
          const { choice, chosen } = getAgentRetry().reviewerOf(todo)
          return choice.agent ? { agent: choice.agent, line: reviewerLine(choice, chosen, agentName) } : undefined
        })()
      },
      flesh: { reports: projSettings.isReportsEnabled(), busy: clickRouter.getFleshingId() === todo.id },
      triage: isDone(todo) ? undefined : { reports: projSettings.isReportsEnabled(), busy: clickRouter.getTriagingId() === todo.id, suggestions: triaged[todo.id] ?? [] },
      retry: retryPanelOf(todo),
      run: runPanelOf(todo),
      after:
        folderInfo?.worktree && !folderInfo.worktree.reason && todo.wait?.by
          ? { ref: findTodo(todo.wait.by)?.ref ?? 'its blocker', on: queue.after.some((i) => i.id === todo.id && i.by === todo.wait?.by), reports: projSettings.isReportsEnabled() }
          : undefined,
      queue:
        folderInfo?.worktree && !folderInfo.worktree.reason ? { reports: projSettings.isReportsEnabled(), queued: queue.items.some((i) => i.id === todo.id) || queue.active.some((a) => a.id === todo.id) } : undefined,
      note: loaders.getSendNote(),
      copied: copied?.what === 'handoff' ? copied.result : null,
      folder: folderInfo?.folder ?? null,
      worktree: folderInfo?.worktree ?? null
    }
  }

  function renderDetails(todo: Todo): void {
    const todos = getTodos()
    const projects = getProjects()
    const colors = getColors()
    const statuses = getStatuses()
    const conflicts = getConflicts()
    const menu = getMenu()
    const clickRouter = getClickRouter()
    const before = previous(getHistory())?.kind
    const fromReport = before === 'report' ? 'Standup report' : before === 'calendar' ? 'Calendar' : null
    const rebuilt = detailsView.dataset.id !== todo.id
    if (rebuilt) {
      detailsView.dataset.id = todo.id
      detailsView.innerHTML = detailsHtml(todo, mode, fromReport, duplicatingIds.has(todo.id))
      detailsFields.clearEditing()
    } else if (mode === 'panel' && (detailsView.querySelector('.d-nav [data-action="page-back"]') !== null) !== (fromReport !== null)) {
      // The same to-do reached another way: only its way out changes, what is being typed stays.
      const back = detailsView.querySelector('.d-nav .back')
      if (back) back.outerHTML = detailsBackHtml(fromReport)
    }
    const dupBtn = detailsView.querySelector<HTMLButtonElement>('[data-action="duplicate"]')
    if (dupBtn) {
      const dupBusy = duplicatingIds.has(todo.id)
      dupBtn.disabled = dupBusy
      if (dupBusy) dupBtn.setAttribute('aria-disabled', 'true')
      else dupBtn.removeAttribute('aria-disabled')
      const dupLabel = dupBusy ? 'Duplicating…' : 'Duplicate'
      if (dupBtn.lastChild && dupBtn.lastChild.textContent !== dupLabel) dupBtn.lastChild.textContent = dupLabel
    }
    syncAttachStatus(todo.id)
    const title = element<HTMLTextAreaElement>('#d-title', detailsView)
    const heading = detailsView.querySelector<HTMLElement>('#d-heading')
    if (heading && heading.textContent !== (todo.title || 'To-do details')) heading.textContent = todo.title || 'To-do details'
    const copied = loaders.getCopied()
    paint(element('#d-ref', detailsView), refChipHtml(todo.ref, copied?.what === 'ref' ? copied.result : null))
    // Ready before a click on Copy for agent; the File row shows once it is known.
    void fileFor(todo).then((file) => {
      if (getSelectedId() !== todo.id || (shownFile?.id === todo.id && shownFile.file?.path === file?.path && shownFile.file?.list === file?.list)) return
      shownFile = { id: todo.id, file }
      render()
    })
    const record = todo.project ? projects.find((r) => r.name.toLowerCase() === todo.project?.toLowerCase()) : undefined
    const shown = shownFile?.id === todo.id ? shownFile.file : null
    const file = detailsFileHtml(todo, record, shown?.path ?? null, shown?.list ?? false)
    paint(element('#d-file', detailsView), file)
    const moveBtn = detailsView.querySelector<HTMLButtonElement>('#d-file [data-action="file-move"]')
    if (moveBtn) {
      const moving = loaders.isMovingFile(todo.id)
      moveBtn.disabled = moving
      if (moving) moveBtn.setAttribute('aria-disabled', 'true')
      else moveBtn.removeAttribute('aria-disabled')
      const moveLabel = moving ? 'Moving…' : 'Move to its own file'
      if (moveBtn.textContent !== moveLabel) moveBtn.textContent = moveLabel
    }
    element('#d-file-row', detailsView).hidden = file === ''
    const problems = record && isConnected(record) ? (statuses[record.name.toLowerCase()]?.problems ?? []) : []
    paint(element('#d-sync', detailsView), conflictNoticeHtml(todo.id, conflicts[todo.id] ?? null) + detailsProblemHtml(todo, problems))
    detailsFields.syncTitleField(todo, title)
    const sized = sizedTextareas.get(title)
    const widthNow = detailsFields.hasResizeObserver ? detailsFields.getDetailsWidth() : title.clientWidth
    if (!sized || sized.value !== title.value || sized.width !== widthNow) autosize(title)
    paint(element('#d-status', detailsView), detailsStatusHtml(todo))
    paint(element('#d-priority', detailsView), detailsPriorityHtml(todo))
    let paletteTag = getPaletteTag()
    if (paletteTag && !todo.tags.includes(paletteTag)) {
      clearPaletteTag()
      paletteTag = null
    }
    paint(element('#d-labels', detailsView), detailsLabelsHtml(todo, colors, paletteTag))
    paint(element('#d-links', detailsView), detailsLinksHtml(todo))
    // Text left in the link field as no link stays with its to-do, not the one shown next.
    const linkField = element<HTMLInputElement>('#d-link-add', detailsView)
    if (linkField.dataset.todo !== todo.id) {
      linkField.value = ''
      sayLink(null)
      linkField.dataset.todo = todo.id
    }
    const project = element<HTMLInputElement>('#d-project', detailsView)
    if (document.activeElement !== project) project.value = todo.project ?? ''
    paint(element('#d-project-dot', detailsView), todo.project ? projectMark(todo.project, memo.colors(projects)) : '')
    const suggesting = menu?.name === 'project' ? menu.active : null
    const suggestions = suggesting === null ? [] : menuOf('project').items
    paint(
      element('#d-project-menu', detailsView),
      suggestions.length ? menuListHtml('project', suggestions, todo.project ?? '', suggesting ?? -1) : ''
    )
    project.setAttribute('aria-expanded', String(suggestions.length > 0))
    pointTo(project, 'project', suggestions.length > 0, suggesting !== null && suggesting < suggestions.length ? suggesting : -1)
    paint(element('#d-palette', detailsView), paletteTag ? paletteHtml(paletteTag, tagColor(paletteTag, colors)) : '')
    paint(element('#d-dates', detailsView), detailsDatesHtml(todo, Date.now()))
    paint(element('#d-progress', detailsView), detailsChecklistHtml(todo))
    paint(element('#d-step', detailsView), stepperHtml(neighbours(groupsNow(), todo.id), isMac))
    renderPrompt(todo)
    element('#d-prompt', detailsView).hidden = isDone(todo)
    // To its own agent, once that one has something to answer or to change.
    const target = replyTarget(todo)
    element('#d-reply', detailsView).hidden = !(target && (todo.status === 'review' || todo.status === 'done' || needsYou(todo)))
    const draft = rebuilt ? replyDrafts.get(todo.id) : undefined
    if (draft !== undefined) {
      const box = element<HTMLTextAreaElement>('#d-reply-text', detailsView)
      box.value = draft
      autosize(box)
    }
    // Named, so you see where the text goes: any program of yours can link a terminal to a to-do through the CLI.
    const send = element('#d-reply [data-action="reply-send"]', detailsView)
    send.dataset.terminal = target?.terminalId ?? ''
    const posting = clickRouter.replying.has(todo.id)
    element('span', send).textContent = posting ? 'Sending…' : target ? `Send to ${agentName(target.agent)} in ${target.workspace}` : 'Send to its agent'
    send.setAttribute('aria-disabled', String(posting))
    // Send is the primary button while its agent waits, and the ready-made answers show once it waits or is done.
    send.className = !!target && (target.state === 'waiting' || target.state === 'blocked' || needsYou(todo)) ? 'start-btn' : 'text-btn'
    element('#d-reply .d-reply-chips', detailsView).hidden = target?.state === 'working'
    const panel = agentPanelOf(todo)
    const latestWs = todo.status === 'review' ? [...todo.sessions].filter((s) => s.workspaceId).sort((a, b) => b.at - a.at)[0] : undefined
    if (latestWs) {
      const evStamp = `${todo.id}:${todo.status}:${latestWs.workspaceId}:${latestWs.branch ?? ''}:${latestWs.at}`
      if (evStamp !== loaders.getEvidenceFor()) loadEvidence(todo.id, evStamp)
    } else if (loaders.getEvidenceFor() || loaders.getEvidenceState()) {
      loaders.clearEvidence()
    }
    const evState = loaders.getEvidenceState()
    const ev = evState?.id === todo.id ? evState : null
    paint(element('#d-evidence', detailsView), ev ? evidenceHtml(todo.id, ev.data, ev.busy === true) : '')
    paint(element('#d-sessions', detailsView), detailsSessionsHtml(todo, panel, Date.now()))
    paint(element('#d-agent', detailsView), detailsStartHtml(todo, panel, Date.now()))
    const codeField = element<HTMLInputElement>('#d-code-folder', detailsView)
    const badCode = projSettings.badFolderOf(`todo:${todo.id}`)
    if (document.activeElement !== codeField) codeField.value = badCode?.typed ?? todo.codeFolder ?? ''
    const codeError = element('#d-code-folder-error', detailsView)
    codeError.textContent = badCode?.why ?? ''
    codeError.hidden = !badCode
    setFieldError(codeField, 'd-code-folder-error', Boolean(badCode))
    codeField.placeholder = codeFolderPlaceholder(loaders.getFolderInfo()?.folder ?? null)
    const stamp = folderStamp(todo)
    if (loaders.getWorkspaceList() && stamp !== loaders.getFolderFor()) loadFolder(todo, stamp)
    // The log, estimate and agent time are read each time a to-do opens, and again when it or they change.
    // A wait that ends and a project renamed are logged but leave `updatedAt` alone.
    const activityStamp = `${todo.id}:${todo.updatedAt}:${JSON.stringify([todo.wait ?? null, todo.project])}`
    if (activityStamp !== loaders.getActivityFor()) loadActivity(todo.id, activityStamp)
    const actLog = loaders.getActivityLog()
    const effort = actLog?.id === todo.id ? actLog : null
    paint(element('#d-activity-list', detailsView), activityHtml(effort ? effort.entries : null, Date.now(), effort?.failed))
    const estimateField = element<HTMLInputElement>('#d-estimate', detailsView)
    const badEstimate = loaders.estimateErrors.get(todo.id)
    if (document.activeElement !== estimateField) estimateField.value = badEstimate?.typed ?? (effort?.estimate ? minutesText(effort.estimate) : '')
    const estimateError = element('#d-estimate-error', detailsView)
    estimateError.textContent = badEstimate?.why ?? ''
    estimateError.hidden = !badEstimate
    setFieldError(estimateField, 'd-estimate-error', Boolean(badEstimate))
    paint(element('#d-spent', detailsView), effort?.failed ? esc('The estimate and agent time could not be read.') : spentHtml(effort?.spent ?? 0, effort?.estimate ?? null, todo.sessions.length > 0, effort?.tokens ?? 0))
    const parent = parentOf(todos, todo)
    const children = childrenOf(todos, todo.id)
    const blocks = blocksHtml(todo, todos)
    element('#d-blocks-row', detailsView).hidden = blocks === ''
    paint(element('#d-blocks', detailsView), blocks)
    element('#d-subs-wrap', detailsView).hidden = parent !== null
    paint(element('#d-subs', detailsView), parent ? '' : subIssuesHtml(todo, children))
    element('#d-parent-row', detailsView).hidden = !parent && children.length > 0
    paint(element('#d-parent', detailsView), parent ? parentLinkHtml(parent) : '')
    const find = element<HTMLInputElement>('#d-parent-find', detailsView)
    find.hidden = parent !== null
    const picking = menu?.name === 'parent' ? menu.active : null
    paint(element('#d-parent-menu', detailsView), picking === null ? '' : menuListHtml('parent', menuOf('parent').items, '', picking, 'No to-dos to pick'))
    find.setAttribute('aria-expanded', String(picking !== null))
    pointTo(find, 'parent', picking !== null, picking !== null && picking < menuOf('parent').items.length ? picking : -1)
    renderDue(todo)
    renderRepeat(todo)
    renderWait(todo)
    renderMore(todo)
    for (const field of ['description', 'notes'] as const) renderField(todo, field)
    markPromoting(todo)
  }

  /** Dims a checklist line while its sub-issue is being made, and marks its button as off. */
  function markPromoting(todo: Todo): void {
    const clickRouter = getClickRouter()
    for (const button of detailsView.querySelectorAll<HTMLElement>('[data-action="promote-item"]')) {
      const { field, index } = button.dataset
      if (!isTextField(field)) continue
      const pending = clickRouter.promotions.has(`${todo.id}:${field}:${removeChecklistItem(todo[field], Number(index)).text}`)
      button.setAttribute('aria-disabled', String(pending))
      button.closest('.md-task')?.classList.toggle('is-promoting', pending)
    }
  }

  return {
    scopedProblems,
    reportView,
    showPeriod,
    renderPage,
    makingFor,
    agentPanelOf,
    renderDetails,
    getReportDrawn: () => reportDrawn,
    getGuideSection: () => guideSection,
    setGuideSection: (section: string | null) => { guideSection = section },
    clearShownFile: () => { shownFile = null }
  }
}
