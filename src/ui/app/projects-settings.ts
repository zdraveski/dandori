// Projects, Connect-a-folder wizard, folder offers, prefixes, Settings, data backup/restore, and folder refresh controller.
import { AUTO_REVIEW_SETTING } from '../../auto-review'
import { CLI_SETTING } from '../../cli-setting'
import { cleanCodeFolder } from '../../codefolder'
import { briefFiles, convertBrief, setupBrief } from '../../convert'
import { GATE_SETTING } from '../../done-gate'
import type { FolderSuggestion } from '../../folders'
import { isTagColor, type Scope, type TagColor, type Todo } from '../../model'
import { NOTES_SETTING } from '../../notes'
import { NOTIFICATIONS_SETTING } from '../../notify'
import {
  checkProjectName,
  cleanProjectName,
  folderOwner,
  isConnected,
  projectInfos,
  randomProjectColor,
  removeProject,
  renameTodos,
  repoOwner,
  type Project,
  type ProjectInfo
} from '../../projects'
import { QUEUE_RESUME_SETTING } from '../../queue-state'
import { type RefState } from '../../refs'
import { REPORTS_SETTING } from '../../reports'
import type { FolderStatuses, RefreshSummary } from '../../todofile'
import { agentContext } from '../agent-context'
import { copyText } from '../clipboard'
import { commitFolder, escapeField, folderToConnect, openFolderField, typeFolder } from '../connect-folder'
import { arrive, depart } from '../flip'
import type { Page } from '../history'
import {
  agentName,
  CONNECT_AGENT,
  CONNECT_FOLDER,
  CONNECT_PROJECT,
  CONNECT_REPO,
  connectAgentItems,
  connectFolderFor,
  connectFolderItems,
  connectNewName,
  connectPageHtml,
  connectProjectFor,
  connectProjectItems,
  connectProjectPick,
  connectRepoFor,
  connectRepoItems,
  CONVERT_MENU,
  COPY_PROMPT,
  keptText,
  menuId,
  NEW_PROJECT,
  newProjectHtml,
  OTHER_FOLDER,
  parseSuggestions,
  projectActions,
  projectMenu,
  projectRowsHtml,
  refreshProblemText,
  repoItems,
  type Copied,
  type DataState,
  type FolderError,
  type MenuItem,
  type NotifyTestState,
  type Offer,
  type ProblemEntry,
  type RunningAgent,
  type SendNote,
  type Ui
} from '../view'
import type { viewSettings } from '../view-settings'
import { element, fieldsOf, parseFound, parseOffers, parseRepos, parseSummary, setFieldError, TICK_SETTING, type Mode } from './parsers'

export type ConnectPageState = {
  opened: string | null
  project: string | null
  naming: boolean
  repo: string | null
  folder: string | null
  otherField: boolean
  folderBefore?: string | null
  busy: 'connect' | 'setup' | null
  token: number
  result: { read: RefreshSummary; written: number } | null
}

export type SettingKey =
  | typeof NOTES_SETTING
  | typeof NOTIFICATIONS_SETTING
  | typeof REPORTS_SETTING
  | typeof CLI_SETTING
  | typeof QUEUE_RESUME_SETTING
  | typeof TICK_SETTING
  | typeof GATE_SETTING
  | typeof AUTO_REVIEW_SETTING

export type ProjectsSettingsDeps = {
  mode: Mode
  orca: typeof globalThis.orca
  detailsView: HTMLElement
  addInput: HTMLInputElement
  list: HTMLElement | null
  listView: HTMLElement | null
  drawn: WeakMap<HTMLElement, string>
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  getProjects: () => Project[]
  setProjects: (next: Project[]) => void
  getSelected: () => Todo | undefined
  getUi: () => Ui
  scopeNow: () => Scope
  page: () => Page | null
  getMenu: () => { name: string; active: number } | null
  setMenu: (next: { name: string; active: number } | null) => void
  menuOf: (name: string) => { items: MenuItem[]; current: string }
  settings: { read: () => Promise<Ui | null>; save: (next: Partial<Ui>) => Promise<unknown> }
  saveUi: (next: Partial<Ui>) => void
  render: () => void
  paint: (el: HTMLElement, html: string) => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  retriable: (send: () => Promise<unknown>, then?: () => void, undo?: () => void, fallback?: string) => void
  update: (id: string, patch: Record<string, string | null | string[]>, onFail?: () => void, onOk?: () => void) => void
  announce: (text: string) => void
  showError: (message: string | null) => void
  showFailure: (error: unknown, fallback: string, again?: (() => void) | null) => void
  getFailed: () => { error: unknown; fallback: string } | null
  reloadTodos: () => void
  focusTrigger: (name: string) => void
  openPage: (kind: Page, arg?: string) => void
  getAgentLoads: () => number
  getRunning: () => RunningAgent[] | null
  getRunningError: () => string | null
  getSendNote: () => SendNote | null
  getCopied: () => { what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report'; result: Copied } | null
  say: (text: string, error: boolean) => void
  flashCopied: (what: 'ref' | 'handoff' | 'brief' | 'convert' | 'report', ok: boolean) => void
  makingFor: (projectName: string | null) => string | null
  getStatuses: () => FolderStatuses
  scopedProblems: (scope: Scope) => ProblemEntry[]
  beginPending: () => void
  endPending: () => void
}

export function createProjectsSettingsController(deps: ProjectsSettingsDeps) {
  const {
    mode,
    orca,
    detailsView,
    addInput,
    list,
    listView,
    drawn,
    getTodos,
    setTodos,
    getProjects,
    setProjects,
    getSelected,
    getUi,
    scopeNow,
    page,
    getMenu,
    setMenu,
    menuOf,
    settings,
    saveUi,
    render,
    paint,
    run,
    retriable,
    update,
    announce,
    showError,
    showFailure,
    getFailed,
    reloadTodos,
    focusTrigger,
    openPage,
    getAgentLoads,
    getRunning,
    getRunningError,
    getSendNote,
    getCopied,
    say,
    flashCopied,
    makingFor,
    getStatuses,
    scopedProblems,
    beginPending,
    endPending
  } = deps

  let codeFound: Record<string, boolean> = {}
  const badFolders = new Map<string, FolderError>()
  const badChecks = new Map<string, string>()
  let importFor: string | null = null
  let importFile: string | null = null
  let refreshing = false

  let notesEnabled = true
  let notifyEnabled = true
  let notifyTest: NotifyTestState = 'idle'
  let notifyTestRun = 0
  let reportsEnabled = true
  let cliEnabled = false
  let resumeEnabled = false
  let tickEnabled = true
  let gateEnabled = false
  let reviewEnabled = false
  let dataView: DataState = {}
  let cliCommand: string | null = null
  let agentsOpen = false
  let agentFilter = ''

  let refState: RefState = { prefixes: {}, next: {} }
  let prefixErrors: Record<string, string> = {}
  let prefixDraft: string | null = null
  let prefixEntered = false

  let repos: string[] | null = null
  let reposError: string | null = null
  let repoMenu = false

  let connectPage: ConnectPageState | null = null
  let connectToken = 0
  let folderScan: { key: string; list: FolderSuggestion[] | null; error: string | null } | null = null

  let offers: Offer[] = []
  let offersBusy = false
  let offerLoads = 0
  let defaultFolder: string | null = null
  let defaultFolderSaved = false
  let defaultFolderSavedRun = 0
  let defaultFolderSavedTimer: ReturnType<typeof setTimeout> | undefined

  let problemsOpen: string | null = null
  let convertSending = false
  let renaming: string | null = null
  let prefixing: string | null = null
  let projectPalette: string | null = null
  let confirmingProject: string | null = null
  let adding: TagColor | null = null

  const scanKey = (repo: string, p: Project | null): string => `${p?.name.toLowerCase() ?? ''}\n${repo}`

  /** The Connect page's repo, folder and project: the picks, else the prefill; `list` is the folder scan, null while scanning; `name` is the new project Connect creates when `p` is null. */
  function connectPicks(): { p: Project | null; name: string | null; repo: string | null; folder: string | null; list: FolderSuggestion[] | null; error: string | null } {
    const projects = getProjects()
    const c = connectPage
    const byName = (name: string | null | undefined): Project | null => (name ? (projects.find((r) => r.name.toLowerCase() === name.toLowerCase()) ?? null) : null)
    const opened = byName(c?.opened)
    const repo = c?.repo ?? connectRepoFor(opened)
    const p = byName(c?.project) ?? connectProjectPick(projects, repo, opened)
    const scan = repo && folderScan?.key === scanKey(repo, p) ? folderScan : null
    const list = scan?.list ?? null
    return { p, name: !p && repo ? connectNewName(repo) : null, repo, folder: c?.folder ?? connectFolderFor(p, repo, list), list, error: scan?.error ?? null }
  }

  function connectHtml(nav: string): string {
    const projects = getProjects()
    const menu = getMenu()
    const running = getRunning()
    const runningError = getRunningError()
    const copied = getCopied()
    const sendNote = getSendNote()
    const c = connectPage
    const { p, name, repo, folder, list, error } = connectPicks()
    if (repo && list === null && !error) scanFolders(p, repo)
    const key = p?.name.toLowerCase() ?? null
    const convert =
      key && problemsOpen === key
        ? { open: true, running, runningError, active: menu?.name === CONVERT_MENU ? menu.active : null, sending: convertSending, makingList: makingFor(problemsOpen), copied: copied?.what === 'convert' ? copied.result : null, note: null }
        : null
    return connectPageHtml(
      {
        projects,
        project: p ? (infos().find((i) => i.name === p.name) ?? null) : null,
        naming: c?.naming ?? false,
        repo,
        repos,
        reposError,
        folder,
        suggestions: list,
        scanError: error,
        newProject: name,
        otherField: c?.otherField ?? false,
        menu: menu?.name.startsWith('connect-') ? menu : null,
        running,
        busy: c?.busy ?? null,
        result: c?.result ?? null,
        convert,
        note: sendNote
      },
      nav
    )
  }

  /** The page as opened for `project`, else for the focused one. */
  const freshConnect = (project: string | null): ConnectPageState => ({
    opened: connectProjectFor(getProjects(), project, scopeNow())?.name ?? null,
    project: null,
    naming: false,
    repo: null,
    folder: null,
    otherField: false,
    busy: null,
    token: ++connectToken,
    result: null
  })

  function renderProjectsRows(): void {
    const rows = element('#p-rows', detailsView)
    const field = rows.querySelector('#p-rename')
    // A code folder being typed is never redrawn.
    const typingPath = document.activeElement instanceof HTMLInputElement && document.activeElement.classList.contains('proj-path') && rows.contains(document.activeElement)
    const prefixField = rows.querySelector('.proj-prefix-input')
    const menu = getMenu()
    const running = getRunning()
    const runningError = getRunningError()
    const copied = getCopied()
    const sendNote = getSendNote()
    if (!((renaming && field && document.activeElement === field) || (prefixField && document.activeElement === prefixField)) && !typingPath) {
      const open = menu?.name.startsWith('proj:') ? { ...menu, ...menuOf(menu.name) } : null
      const convert = {
        open: true,
        running,
        runningError,
        active: menu?.name === CONVERT_MENU ? menu.active : null,
        sending: convertSending,
        makingList: makingFor(problemsOpen),
        copied: copied?.what === 'convert' ? copied.result : null,
        note: sendNote
      }
      paint(
        rows,
        projectRowsHtml({
          projects: infos().map((p) => (badChecks.has(p.name) ? { ...p, check: badChecks.get(p.name) } : p)),
          menu: open,
          renaming,
          palette: projectPalette,
          confirming: confirmingProject,
          problems: problemsOpen,
          convert,
          importing: importFor ? { name: importFor, view: { busy: importFile, note: sendNote } } : null,
          prefixing,
          prefixes: prefixViews(),
          prefixErrors,
          folderErrors: Object.fromEntries([...badFolders].flatMap(([field, bad]) => (field.startsWith('project:') ? [[field.slice(8), bad]] : []))),
          prefixDraft
        })
      )
    }
    paint(element('#p-add', detailsView), newProjectHtml(adding))
  }

  /** Asks which repos can be connected from their declared or default folder; the panel only. */
  function loadOffers(): void {
    if (mode !== 'panel') return
    const ask = ++offerLoads
    orca.plugin.request('folders.offers').then(
      (result) => {
        if (ask !== offerLoads) return
        offers = parseOffers(result)
        render()
      },
      () => undefined
    )
  }

  /** Connects every offered repo; the bar asks again once they are in. */
  function connectOffers(): void {
    if (offersBusy || offers.length === 0) return
    offersBusy = true
    render()
    const request = orca.plugin.request('folders.connectOffers', { repos: offers.map((o) => o.repo) }).finally(() => {
      offersBusy = false
      render()
      loadOffers()
    })
    run(request)
  }

  /** Dismisses every offered repo; they are not offered again. */
  function dismissOffers(): void {
    const repos = offers.map((o) => o.repo)
    if (offersBusy || repos.length === 0) return
    const bar = list?.querySelector<HTMLElement>('.offers')
    const box = bar?.getBoundingClientRect()
    offers = []
    render()
    if (bar && box && !bar.isConnected) depart(bar, box)
    addInput.focus()
    run(Promise.all(repos.map((repo) => orca.plugin.request('folders.dismissOffer', { repo }))), loadOffers)
  }

  async function loadDefaultFolder(): Promise<void> {
    const folder = fieldsOf(await orca.plugin.request('folders.default').catch(() => null)).folder
    defaultFolder = typeof folder === 'string' ? folder : null
    render()
  }

  const FOLDER_SAVED_MS = 2000
  function clearDefaultFolderSaved(): void {
    clearTimeout(defaultFolderSavedTimer)
    defaultFolderSavedTimer = undefined
    defaultFolderSaved = false
    defaultFolderSavedRun++
  }

  /** Saves the Default folder field (empty clears it); the field shows the folder as the worker kept it. */
  function saveDefaultFolder(field: HTMLInputElement): void {
    const folder = field.value.trim() || null
    if (folder === defaultFolder) {
      if (badFolders.delete('default')) render()
      return
    }
    clearDefaultFolderSaved()
    const run = defaultFolderSavedRun
    orca.plugin.request('folders.setDefault', { folder }).then(
      (result) => {
        if (run !== defaultFolderSavedRun) return
        const saved = fieldsOf(result).folder
        defaultFolder = typeof saved === 'string' ? saved : null
        badFolders.delete('default')
        if (document.activeElement !== field) field.value = defaultFolder ?? ''
        showError(null)
        defaultFolderSaved = true
        announce('Default folder saved.')
        render()
        defaultFolderSavedTimer = setTimeout(() => {
          if (run !== defaultFolderSavedRun) return
          defaultFolderSaved = false
          defaultFolderSavedTimer = undefined
          const status = detailsView.querySelector('#s-folder-status')
          if (status) status.textContent = ''
          drawn.delete(detailsView)
          render()
        }, FOLDER_SAVED_MS)
        loadOffers()
      },
      (error: unknown) => {
        if (run !== defaultFolderSavedRun) return
        clearDefaultFolderSaved()
        badFolders.set('default', { typed: field.value, why: error instanceof Error ? error.message : 'The default folder could not be saved.' })
        render()
      }
    )
  }

  /** Saves a project's prefix on Enter or leaving the field; a refusal shows under its row. */
  function savePrefix(field: HTMLInputElement): void {
    const project = getProjects().find((p) => p.name === field.dataset.tag)
    if (!project) return
    const key = project.name.toLowerCase()
    const prefix = field.value.trim().toUpperCase()
    field.value = prefix
    if (prefix === (refState.prefixes[key] ?? '')) {
      if (prefixing === key) prefixing = null
      render()
      return
    }
    const entered = prefixEntered
    if (!prefix) {
      refusePrefix(key, prefix, 'Prefix must be 2 to 6 letters or digits, starting with a letter.', entered)
      return
    }
    beginPending()
    orca.plugin
      .request('projects.setPrefix', { name: project.name, prefix })
      .then(
        (result) => {
          const reply = fieldsOf(result)
          const saved = typeof reply.prefix === 'string' ? reply.prefix : prefix
          const next = typeof reply.next === 'number' ? reply.next : 1
          refState = { ...refState, prefixes: { ...refState.prefixes, [key]: saved }, next: { ...refState.next, [saved]: next } }
          delete prefixErrors[key]
          if (prefixing === key) prefixing = null
          render()
        },
        (error: unknown) => refusePrefix(key, prefix, error instanceof Error ? error.message : 'The prefix could not be saved.', entered)
      )
      .finally(endPending)
  }

  /** Shows why under the row and keeps what was typed; after Enter the field takes the focus back. */
  function refusePrefix(key: string, typed: string, why: string, entered: boolean): void {
    prefixErrors[key] = why
    if (prefixing !== key) return render()
    prefixDraft = typed
    render()
    if (entered && document.activeElement === document.body) detailsView.querySelector<HTMLInputElement>('.proj-prefix-input')?.focus()
  }

  async function readSettings(): Promise<void> {
    notesEnabled = (await orca.settings.get(NOTES_SETTING)) !== false
    notifyEnabled = (await orca.settings.get(NOTIFICATIONS_SETTING)) !== false
    if (!notifyEnabled) {
      notifyTest = 'idle'
      notifyTestRun++
    }
    reportsEnabled = (await orca.settings.get(REPORTS_SETTING)) === true
    cliEnabled = (await orca.settings.get(CLI_SETTING)) === true
    resumeEnabled = (await orca.settings.get(QUEUE_RESUME_SETTING)) === true
    tickEnabled = (await orca.settings.get(TICK_SETTING)) !== false
    gateEnabled = (await orca.settings.get(GATE_SETTING)) === true
    reviewEnabled = (await orca.settings.get(AUTO_REVIEW_SETTING)) === true
    agentContext.changed()
    render()
  }

  /** Optimistic; Orca's Settings and the Notes pane hear it through `onDidChange`. */
  function setSetting(key: SettingKey, value: boolean): void {
    if (key === NOTES_SETTING) notesEnabled = value
    else if (key === REPORTS_SETTING) {
      reportsEnabled = value
      agentContext.changed()
    } else if (key === CLI_SETTING) cliEnabled = value
    else if (key === QUEUE_RESUME_SETTING) resumeEnabled = value
    else if (key === TICK_SETTING) tickEnabled = value
    else if (key === GATE_SETTING) gateEnabled = value
    else if (key === AUTO_REVIEW_SETTING) reviewEnabled = value
    else notifyEnabled = value
    render()
    orca.settings.set(key, value).catch((error: unknown) => {
      showFailure(error, 'The setting could not be saved.')
      void readSettings()
    })
  }

  const reasonOf = (error: unknown, fallback: string): string => {
    const { message } = fieldsOf(error)
    return typeof message === 'string' && message ? message : fallback
  }

  function exportData(): void {
    if (dataView.exporting) return
    dataView = { ...dataView, exporting: true, exportError: undefined }
    render()
    orca.plugin.request('data.export').then(
      (result) => {
        dataView = { ...dataView, exporting: false, exported: result as unknown as DataState['exported'] }
        render()
      },
      (error: unknown) => {
        dataView = { ...dataView, exporting: false, exported: undefined, exportError: reasonOf(error, 'The export could not be saved.') }
        render()
      }
    )
  }

  /** Runs `change`, which redraws, and sends off a copy of the `selector` element if that took it away. */
  function departing(selector: string, change: () => void): void {
    const el = detailsView.querySelector<HTMLElement>(selector)
    const box = el?.getBoundingClientRect()
    const copy = el?.cloneNode(true) as HTMLElement | undefined
    change()
    if (!box || !copy || detailsView.querySelector(selector)) return
    for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id')
    depart(copy, box)
  }

  /** Opens the Restore field with the newest export in it, unless a path was typed. */
  function toggleRestore(): void {
    departing('.setting-restore', () => {
      const nextOpen = !dataView.open
      dataView = { ...dataView, open: nextOpen, ...(nextOpen ? {} : { error: undefined }) }
      render()
    })
    if (dataView.open) arrive(detailsView.querySelector('.setting-restore'))
    if (!dataView.open || dataView.path) return
    orca.plugin.request('data.exports').then(
      (result) => {
        const { latest } = fieldsOf(result)
        if (typeof latest !== 'string' || dataView.path) return
        dataView = { ...dataView, path: latest }
        render()
      },
      () => undefined
    )
  }

  function restoreData(): void {
    if (dataView.restoring) return
    dataView = { ...dataView, restoring: true, error: undefined, report: undefined }
    render()
    orca.plugin.request('data.restore', { path: dataView.path ?? '' }).then(
      (result) => {
        dataView = { ...dataView, restoring: false, report: result as unknown as DataState['report'] }
        render()
      },
      (error: unknown) => {
        dataView = { ...dataView, restoring: false, error: reasonOf(error, 'The file could not be restored.') }
        render()
      }
    )
  }

  function testNotify(): void {
    if (notifyTest === 'sending' || !notifyEnabled) return
    const runId = ++notifyTestRun
    notifyTest = 'sending'
    render()
    void orca.plugin
      .request('notify.test')
      .then((res) => {
        if (runId !== notifyTestRun) return
        const r = fieldsOf(res)
        notifyTest = r.delivered === true ? 'sent' : r.supported === true ? 'blocked' : 'error'
        announce(
          notifyTest === 'sent'
            ? 'Test notification sent.'
            : notifyTest === 'blocked'
              ? 'Test notification not delivered; check your OS notification settings.'
              : 'Could not send a test notification.'
        )
        render()
      })
      .catch(() => {
        if (runId !== notifyTestRun) return
        notifyTest = 'error'
        announce('Could not send a test notification.')
        render()
      })
  }

  /** Project records with their folder status. */
  const infos = (): ProjectInfo[] => {
    const statuses = getStatuses()
    return projectInfos(getProjects(), getTodos()).map((p) => {
      // Own keys only: a project named constructor or __proto__ must not read an inherited member.
      const key = p.name.toLowerCase()
      const found = p.codeFolder && Object.hasOwn(codeFound, key) ? codeFound[key] : undefined
      return { ...p, sync: Object.hasOwn(statuses, key) ? (statuses[key] ?? null) : null, ...(found === undefined ? {} : { codeFolderFound: found }) }
    })
  }

  /** Each project's stored prefix and the next number a new to-do gets, by lower-case name. */
  const prefixViews = (): Record<string, { prefix: string; next: number }> =>
    Object.fromEntries(
      getProjects().map((p): [string, { prefix: string; next: number }] => {
        const prefix = refState.prefixes[p.name.toLowerCase()] ?? ''
        return [p.name.toLowerCase(), { prefix, next: prefix ? (refState.next[prefix] ?? 1) : 1 }]
      })
    )

  /** Scans the repo for folders that hold to-dos, once per repo and project; it always ends in suggestions or an error (15 s at most). */
  function scanFolders(p: Project | null, repo: string): void {
    const key = scanKey(repo, p)
    if (folderScan?.key === key) return
    folderScan = { key, list: null, error: null }
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Scanning the repo took too long.')), 15_000)
    })
    Promise.race([orca.plugin.request('projects.folders', { repo, ...(p ? { name: p.name } : {}) }), timeout])
      .then(
        (result) => {
          if (folderScan?.key !== key) return
          folderScan = { key, list: parseSuggestions(fieldsOf(result).suggestions), error: null }
        },
        (error: unknown) => {
          if (folderScan?.key !== key) return
          folderScan = { key, list: null, error: error instanceof Error && error.message ? error.message : 'Could not scan the repo.' }
        }
      )
      .finally(() => {
        clearTimeout(timer)
        render()
      })
  }

  /** A pick on the Connect page; New project… and Other folder… open their field. */
  function pickConnect(name: string, value: string): void {
    const c = connectPage
    if (!c) return render()
    if (name === CONNECT_AGENT) return value === COPY_PROMPT ? copySetup() : setup(value)
    if (value === NEW_PROJECT || value === OTHER_FOLDER) {
      connectPage = value === NEW_PROJECT ? { ...c, naming: true } : openFolderField(c)
      render()
      const field = detailsView.querySelector<HTMLInputElement>(value === NEW_PROJECT ? '#c-new' : '#c-folder')
      field?.focus()
      field?.select()
      return
    }
    if (name === CONNECT_PROJECT) connectPage = { ...c, project: value }
    else if (name === CONNECT_REPO) connectPage = { ...c, repo: value, folder: null, otherField: false }
    else connectPage = { ...c, folder: value }
    showError(null)
    render()
    focusTrigger(name)
  }

  /** Enter in New project…: creates it and picks it. */
  function commitConnectProject(field: HTMLInputElement): void {
    const name = createProject(field.value, randomProjectColor())
    if (!name || !connectPage) return
    connectPage = { ...connectPage, naming: false, project: name }
    render()
    focusTrigger(CONNECT_PROJECT)
  }

  /** Enter in Other folder…: a folder inside the repo. */
  function commitConnectFolder(field: HTMLInputElement): void {
    if (!connectPage) return
    const done = commitFolder(connectPage, field.value)
    if ('error' in done) return showError(done.error)
    connectPage = done.page
    showError(null)
    render()
    focusTrigger(CONNECT_FOLDER)
  }

  /** The folder to connect: one still in Other folder… is checked first; an empty or unusable one says why, and nothing connects. */
  function typedFolder(folder: string): string | null {
    if (!connectPage?.otherField) return folder
    const done = folderToConnect(connectPage, folder)
    if ('error' in done) {
      showError(done.error)
      return null
    }
    connectPage = done.page
    showError(null)
    return done.folder
  }

  /** Connect: links the repo, then reads and writes the folder; the page then shows what it read. */
  function connectGo(): void {
    const { p, name, repo, folder: picked } = connectPicks()
    if (!connectPage || connectPage.busy || !repo || picked === null || !(p || name)) return
    const folder = typedFolder(picked)
    if (!folder) return
    const owner = folderOwner(getProjects(), repo, folder, p ?? undefined)
    if (owner) return showError(`${folder} is already connected to ${owner.name}.`)
    connectPage = { ...connectPage, busy: 'connect' }
    const { token } = connectPage
    render()
    connectProject(token, p, name, repo)
      .then((target) => orca.plugin.request('projects.connect', { name: target.name, repo, folder }).then((result) => connected(token, target, result)))
      .catch((error: unknown) => connectFailed(token, error, 'Could not connect the folder.'))
  }

  /** The picked project, else the new one named after the repo, created with it first; `token`: the page that asked. */
  async function connectProject(token: number, p: Project | null, name: string | null, repo: string): Promise<Project> {
    if (p) return p
    const projects = getProjects()
    const checked = checkProjectName(projects, name ?? '')
    if (typeof checked === 'string') throw new Error(`${checked[0].toUpperCase()}${checked.slice(1)}.`)
    const color = randomProjectColor()
    await orca.plugin.request('projects.add', { name: checked.name, repo, color })
    const made: Project = { name: checked.name, color, repo, folder: null, createdAt: Date.now() }
    setProjects([...getProjects(), made])
    if (connectPage?.token === token) connectPage = { ...connectPage, project: made.name }
    return made
  }

  /** Let an agent set it up: connects like Connect, then pastes the setup prompt into the agent. */
  function setup(terminalId: string): void {
    const { p, name, repo, folder: picked } = connectPicks()
    if (!connectPage || connectPage.busy) return render()
    if (!repo || picked === null || !(p || name)) {
      showError('Choose a repo and a folder first.')
      return render()
    }
    const folder = typedFolder(picked)
    if (!folder) return render()
    const agent = agentName(getRunning()?.find((a) => a.terminalId === terminalId)?.agent ?? null)
    connectPage = { ...connectPage, busy: 'setup' }
    const { token } = connectPage
    render()
    connectProject(token, p, name, repo)
      .then((target) =>
        orca.plugin.request('projects.setup', { name: target.name, repo, folder, terminalId }).then((result) => {
          connected(token, target, result)
          if (connectPage?.token === token) say(`Sent to ${agent}`, false)
        })
      )
      .catch((error: unknown) => connectFailed(token, error, `Could not send to ${agent}.`))
  }

  function connected(token: number, p: Project, result: unknown): void {
    const reply = fieldsOf(result)
    const read = parseSummary(reply.read)
    if (connectPage?.token === token) {
      connectPage = { ...connectPage, busy: null, result: { read, written: typeof reply.written === 'number' ? reply.written : 0 } }
      problemsOpen = read.errors.length ? p.name.toLowerCase() : null
    }
    showError(keptText(reply.read) || null)
    reloadTodos()
  }

  function connectFailed(token: number, error: unknown, fallback: string): void {
    if (connectPage?.token === token) connectPage = { ...connectPage, busy: null }
    showFailure(error, fallback)
    render()
  }

  /** Copy prompt: the setup prompt the agent would get. */
  function copySetup(): void {
    const { p, name, repo, folder } = connectPicks()
    const project = p?.name ?? name
    if (!project || !repo) {
      showError('Choose a repo first.')
      return render()
    }
    if (folder === null) return showError('Choose a folder first.')
    const checked = typedFolder(folder)
    if (!checked) return render()
    render()
    void copyText(setupBrief({ repo, folder: checked, project })).then((ok) => say(ok ? 'Prompt copied' : 'Could not copy the prompt.', !ok))
  }

  /** Back to In Dandori; no files are deleted. */
  function disconnect(p: Project): void {
    setProjects(getProjects().map((r) => (r === p ? { ...r, folder: null } : r)))
    render()
    retriable(() => orca.plugin.request('projects.disconnect', { name: p.name }))
  }

  /** Pastes the conversion brief into a running agent. */
  function sendConvert(terminalId: string): void {
    if (convertSending) return render()
    const p = getProjects().find((r) => r.name.toLowerCase() === problemsOpen)
    if (!p) return render()
    const load = getAgentLoads()
    const name = agentName(getRunning()?.find((a) => a.terminalId === terminalId)?.agent ?? null)
    convertSending = true
    importFor = null
    render()
    orca.plugin
      .request('projects.convert', { name: p.name, terminalId })
      .then(
        () => {
          if (load === getAgentLoads() && (page() === 'projects' || page() === 'connect')) say(`Sent to ${name}`, false)
        },
        (error: unknown) => {
          if (load === getAgentLoads() && (page() === 'projects' || page() === 'connect')) say(error instanceof Error ? error.message : `Could not send to ${name}.`, true)
        }
      )
      .finally(() => {
        convertSending = false
        render()
      })
  }

  /** Imports a todo.txt into the project's folder; the status reloads without it. */
  function importTodoTxt(name: string, file: string): void {
    if (importFile) return
    const load = getAgentLoads()
    importFor = name.toLowerCase()
    importFile = file
    render()
    orca.plugin
      .request('projects.importTodoTxt', { name, file })
      .then(
        (result) => {
          const n = fieldsOf(result).written
          const written = typeof n === 'number' ? n : 0
          showError(keptText(fieldsOf(result).read) || null)
          if (load === getAgentLoads() && (page() === 'projects' || page() === 'connect')) say(`Imported ${written} to-do${written === 1 ? '' : 's'}`, false)
        },
        (error: unknown) => {
          importFor = null
          showFailure(error, `Could not import ${file}.`)
        }
      )
      .finally(() => {
        importFile = null
        render()
      })
  }

  /** Copy brief: the same brief Send to agent pastes. */
  function copyConvert(): void {
    const p = getProjects().find((r) => r.name.toLowerCase() === problemsOpen)
    const problems = p ? (getStatuses()[p.name.toLowerCase()]?.problems ?? []) : []
    if (!p || !isConnected(p) || problems.length === 0) return
    // Only the files that fail, as Send to agent lists them: a warned file reads already.
    const files = briefFiles(problems)
    if (files.length === 0) return showError(`${p.folder} has no files that need converting.`)
    const brief = convertBrief({ repo: p.repo, folder: p.folder, project: p.name, files })
    void copyText(brief).then((ok) => {
      flashCopied('convert', ok)
      announce(ok ? 'Brief copied.' : 'Could not copy the brief.')
    })
  }

  /** Once per Manage projects opening, for the Repository menus. */
  function loadRepos(): void {
    const load = getAgentLoads()
    repos = null
    reposError = null
    orca.plugin.request('projects.list').then(
      (result) => {
        if (load !== getAgentLoads()) return
        codeFound = parseFound(result)
        render()
      },
      () => undefined
    )
    orca.plugin.request('workspaces.list').then(
      (result) => {
        if (load !== getAgentLoads()) return
        repos = parseRepos(result)
        reposError = null
        render()
      },
      (error: unknown) => {
        if (load !== getAgentLoads()) return
        repos = []
        reposError = error instanceof Error && error.message ? error.message : 'Could not list the open repositories.'
        if (page() === 'projects' || page() === 'connect') showFailure(error, 'Could not list the open repositories.', loadRepos)
        render()
      }
    )
  }

  /** Moves the focus on a renamed project: this view's, else the one the other view stored since this one last read the settings. */
  function followRename(was: string, to: string): void {
    const old = `project:${was.toLowerCase()}`
    if (getUi().scope.toLowerCase() === old) return saveUi({ scope: `project:${to}` })
    void settings
      .read()
      .then((stored: Ui | null) => (stored?.scope.toLowerCase() === old ? settings.save({ scope: `project:${to}` }) : undefined))
      .catch(() => undefined)
  }

  /** Optimistic: shows the change (a rename moves its to-dos and the focus on it), then sends it. */
  function changeProject(name: string, patch: { rename?: string; color?: TagColor; repo?: string | null }): void {
    const projects = getProjects()
    const p = projects.find((r) => r.name === name)
    if (!p) return
    const next: Project = { ...p, name: patch.rename ?? p.name, color: patch.color ?? p.color, repo: patch.repo === undefined ? p.repo : patch.repo }
    setProjects(projects.map((r) => (r === p ? next : r)))
    if (patch.rename) {
      setTodos(renameTodos(getTodos(), p.name, patch.rename))
      if (getUi().scope.toLowerCase() === `project:${p.name.toLowerCase()}`) saveUi({ scope: `project:${patch.rename}` })
    }
    render()
    // A Retry that succeeds follows the rename again: the failure below took the view back to the old name.
    const follow = (): void => {
      if (patch.rename) followRename(p.name, patch.rename)
    }
    retriable(() => orca.plugin.request('projects.update', { name, ...patch }), follow, () => {
      // Refused rename: the project keeps its old name, so the focus goes back to it.
      if (patch.rename && getUi().scope === `project:${patch.rename}`) saveUi({ scope: `project:${p.name}` })
    })
  }

  /** Enter keeps the field open on a taken name; leaving it gives the rename up. */
  function commitRename(field: HTMLInputElement, keepOnError: boolean): void {
    const projects = getProjects()
    const p = projects.find((r) => r.name === field.dataset.tag)
    const name = cleanProjectName(field.value)
    const checked = p && name ? checkProjectName(projects, name, p) : null
    if (typeof checked === 'string') {
      showError(`${checked[0].toUpperCase()}${checked.slice(1)}.`)
      if (keepOnError) return
    }
    renaming = null
    if (p && checked && typeof checked === 'object' && checked.name !== p.name) changeProject(p.name, { rename: checked.name })
    else render()
    if (keepOnError) focusTrigger(projectMenu(typeof checked === 'object' && checked ? checked.name : (p?.name ?? '')))
  }

  /** Adds a project with `color`; null (and why, in the error bar) when the name is empty or taken. */
  function createProject(typed: string, color: TagColor): string | null {
    const projects = getProjects()
    const name = cleanProjectName(typed)
    if (!name) return null
    const checked = checkProjectName(projects, name)
    if (typeof checked === 'string') {
      showError(`${checked[0].toUpperCase()}${checked.slice(1)}.`)
      return null
    }
    setProjects([...projects, { name: checked.name, color, repo: null, folder: null, createdAt: Date.now() }])
    run(orca.plugin.request('projects.add', { name: checked.name, color }))
    return checked.name
  }

  /** Creates the project with the colour its mark shows; a taken name keeps the field open. */
  function commitNew(field: HTMLInputElement): void {
    if (!adding || !createProject(field.value, adding)) return
    adding = null
    render()
    detailsView.querySelector<HTMLElement>('.proj-add')?.focus()
  }

  function deleteProject(name: string): void {
    const projects = getProjects()
    const p = projects.find((r) => r.name === name)
    confirmingProject = null
    if (!p) return render()
    const removed = removeProject(getTodos(), projects, p)
    setTodos(removed.todos)
    setProjects(removed.projects)
    if (getUi().scope.toLowerCase() === `project:${p.name.toLowerCase()}`) saveUi({ scope: 'all' })
    render()
    retriable(() => orca.plugin.request('projects.remove', { name }))
  }

  /** A pick in a project's ⋯ menu; Repository and Folder turn the same menu into their lists. */
  function pickProject(name: string, value: string): void {
    const projects = getProjects()
    const p = projects.find((r) => projectMenu(r.name) === name)
    if (!p) return render()
    const key = p.name.toLowerCase()
    if (value === 'rename') {
      prefixing = null
      renaming = key
      render()
      const field = detailsView.querySelector<HTMLInputElement>('#p-rename')
      field?.focus()
      field?.select()
    } else if (value === 'prefix') {
      delete prefixErrors[key]
      renaming = null
      prefixing = key
      prefixDraft = null
      render()
      const field = detailsView.querySelector<HTMLInputElement>('#p-prefix')
      field?.focus()
      field?.select()
    } else if (value === 'color') {
      projectPalette = projectPalette === key ? null : key
      render()
      detailsView.querySelector<HTMLElement>('.proj-list .swatch.is-on')?.focus()
    } else if (value === 'delete') {
      confirmingProject = key
      render()
      detailsView.querySelector<HTMLElement>('.proj-row.is-confirm .text-btn')?.focus()
    } else if (value === 'repo') {
      repoMenu = true
      const { items, current } = menuOf(name)
      setMenu({ name, active: items.findIndex((i) => i.value === current) })
      if (repos === null) loadRepos()
      render()
      focusTrigger(name)
    } else if (value.startsWith('repo:')) {
      const repo = value.slice('repo:'.length) || null
      const owner = repo ? repoOwner(projects, repo, p) : undefined
      if (owner) {
        showError(`${repo} is already linked to ${owner.name}.`)
        render()
      } else changeProject(p.name, { repo })
      focusTrigger(name)
    } else if (value === 'folder') {
      openPage('connect', p.name)
    } else if (value === 'disconnect') {
      disconnect(p)
      focusTrigger(name)
    }
  }

  /** Esc or Cancel on a project's delete question, or Esc in its colours: focus goes back to that project's menu. */
  function closeProjectAsk(): void {
    const key = confirmingProject ?? projectPalette
    projectPalette = null
    confirmingProject = null
    render()
    const p = getProjects().find((r) => r.name.toLowerCase() === key)
    if (p) focusTrigger(projectMenu(p.name))
  }

  /** A bad path stays in the field, with why under it: the error bar at the top is scrolled out of view this far down. */
  function saveCodeFolder(field: HTMLInputElement): void {
    const todo = getSelected()
    if (!todo) return
    const raw = field.value
    const path = raw.trim()
    const cleaned = cleanCodeFolder(path)
    if (cleaned !== null && typeof cleaned === 'object') {
      badFolders.set(`todo:${todo.id}`, { typed: raw, why: cleaned.error.replace(/^codeFolder/, 'The code folder') })
      render()
      return
    }
    badFolders.delete(`todo:${todo.id}`)
    if (path !== (todo.codeFolder ?? '')) {
      update(
        todo.id,
        { codeFolder: path || null },
        () => {
          const failed = getFailed()
          const why = failed ? reasonOf(failed.error, 'The code folder could not be saved.') : 'The code folder could not be saved.'
          badFolders.set(`todo:${todo.id}`, { typed: raw, why })
          render()
        },
        () => {
          if (badFolders.get(`todo:${todo.id}`)?.typed === raw) {
            badFolders.delete(`todo:${todo.id}`)
            render()
          }
        }
      )
    } else render()
    field.value = getSelected()?.codeFolder ?? ''
  }

  function saveProjectCheck(input: HTMLInputElement): void {
    const projects = getProjects()
    const p = projects.find((r) => r.name === input.dataset.tag)
    const raw = input.value
    const check = raw.trim()
    if (!p || check === (p.check ?? '')) {
      if (p) badChecks.delete(p.name)
      return
    }
    badChecks.delete(p.name)
    const { check: _old, ...rest } = p
    setProjects(projects.map((r) => (r === p ? { ...rest, ...(check ? { check } : {}) } : r)))
    render()
    run(
      orca.plugin.request('projects.update', { name: p.name, check }),
      undefined,
      () => {
        badChecks.set(p.name, raw)
        render()
      }
    )
  }

  /** Writes or clears the reason under a project's folder field by hand: the rows are not redrawn while the Check field beside it is typed in. */
  function sayProjectFolder(field: HTMLInputElement, why: string | null): void {
    const row = field.closest('.proj-code')
    const shown = row?.nextElementSibling?.classList.contains('proj-code-error') ? row.nextElementSibling : null
    const errId = `proj-path-error-${menuId((field.dataset.tag ?? '').toLowerCase())}`
    if (why === null) {
      shown?.remove()
      setFieldError(field, errId, false)
      return
    }
    const line = shown ?? Object.assign(document.createElement('p'), { className: 'error proj-code-error' })
    line.id = errId
    line.setAttribute('role', 'alert')
    line.textContent = why
    if (!shown) row?.after(line)
    setFieldError(field, errId, true)
  }

  /** A project's code folder from the Projects page; the worker says whether it finds it. */
  function saveProjectFolder(field: HTMLInputElement): void {
    const projects = getProjects()
    const p = projects.find((r) => r.name === field.dataset.tag)
    if (!p) return
    const raw = field.value
    const cleaned = cleanCodeFolder(raw)
    if (cleaned !== null && typeof cleaned === 'object') {
      const why = cleaned.error.replace(/^codeFolder/, 'The code folder')
      badFolders.set(`project:${p.name}`, { typed: raw, why })
      sayProjectFolder(field, why)
      return
    }
    badFolders.delete(`project:${p.name}`)
    sayProjectFolder(field, null)
    if ((cleaned ?? '') === (p.codeFolder ?? '')) {
      field.value = p.codeFolder ?? ''
      return
    }
    const { codeFolder: _old, ...rest } = p
    setProjects(projects.map((r) => (r === p ? { ...rest, ...(cleaned ? { codeFolder: cleaned } : {}) } : r)))
    const key = p.name.toLowerCase()
    delete codeFound[key]
    render()
    run(
      orca.plugin.request('projects.update', { name: p.name, codeFolder: cleaned }).then((info) => {
        const found = parseFound([info])
        if (Object.hasOwn(found, key)) codeFound = { ...codeFound, [key]: found[key] }
        render()
      }),
      undefined,
      () => {
        const failed = getFailed()
        const why = failed ? reasonOf(failed.error, 'The code folder could not be saved.') : 'The code folder could not be saved.'
        badFolders.set(`project:${p.name}`, { typed: raw, why })
        render()
      }
    )
  }

  function menuFor(name: string): { items: MenuItem[]; current: string } | null {
    const projects = getProjects()
    if (name === CONNECT_PROJECT) return { items: connectProjectItems(projects), current: connectPicks().p?.name ?? '' }
    if (name === CONNECT_REPO) {
      const { p, repo } = connectPicks()
      return { items: connectRepoItems(repos ?? [], p, projects), current: repo ?? '' }
    }
    if (name === CONNECT_FOLDER) {
      const { p, repo, folder, list } = connectPicks()
      return { items: connectFolderItems(list, folder, p, repo, projects), current: folder ?? '' }
    }
    if (name === CONNECT_AGENT) return { items: connectAgentItems(getRunning() ?? []), current: '' }
    if (name.startsWith('proj:')) {
      const p = projects.find((r) => projectMenu(r.name) === name)
      if (!p) return { items: [], current: '' }
      return repoMenu ? { items: repoItems(p, repos, projects), current: `repo:${p.repo ?? ''}` } : { items: projectActions(p), current: '' }
    }
    return null
  }

  const SPIN_MS = 700
  /** Reads the connected folders; the icon turns until they are in, ending on a whole turn. */
  function refresh(): void {
    if (refreshing) return
    refreshing = true
    const began = performance.now()
    render()
    let answer: unknown
    const read = orca.plugin.request('todos.refresh').then((summary) => void (answer = summary))
    const unread = (): string => {
      const { errors } = fieldsOf(answer)
      const connected = getProjects().filter(isConnected)
      const where = connected.length === 1 ? ` in ${connected[0].folder}` : ''
      // The list of all work shows every folder's problems bar (its status may not be reloaded yet); a narrower one, only what it has.
      const barShows = !!list && !list.hidden && !listView?.hidden && (scopeNow() === 'all' || scopedProblems(scopeNow()).length > 0)
      const bad = Array.isArray(errors) ? refreshProblemText(errors, where, barShows) : ''
      // A file that stayed after its to-do was deleted or moved: said here, as nothing else would show why.
      return [bad, keptText(answer)].filter(Boolean).join('. ')
    }
    const settled = read.finally(
      () => new Promise<void>((resolve) => setTimeout(resolve, SPIN_MS - ((performance.now() - began) % SPIN_MS)))
    )
    run(
      settled.finally(() => {
        refreshing = false
        render()
      }),
      () => {
        const said = unread()
        if (said) showError(said)
      },
      () => {
        const failed = getFailed()
        if (failed) showFailure(failed.error, failed.fallback, () => refresh())
      },
      'Could not refresh the folders.'
    )
  }

  return {
    reasonOf,
    connectPicks,
    connectHtml,
    renderProjectsRows,
    openConnect: (arg: string | null) => { connectPage = freshConnect(arg) },
    retryFolderScan: () => {
      folderScan = null
      render()
    },
    resetOnNavigate: (to: string) => {
      repoMenu = false
      if (to !== 'connect') connectPage = null
      else if (!connectPage) connectPage = freshConnect(null)
      badFolders.clear()
      badChecks.clear()
      problemsOpen = null
      renaming = null
      prefixing = null
      projectPalette = null
      confirmingProject = null
      adding = null
    },
    leaveSettings: () => {
      notifyTest = 'idle'
      notifyTestRun++
      clearDefaultFolderSaved()
      dataView = { ...dataView, exportError: undefined, error: undefined, exported: undefined, report: undefined }
    },
    clearRepoMenu: () => { repoMenu = false },
    menuFor,
    loadOffers,
    connectOffers,
    dismissOffers,
    getOffers: () => offers,
    isOffersBusy: () => offersBusy,
    loadDefaultFolder,
    clearDefaultFolderSaved,
    saveDefaultFolder,
    getDefaultFolder: () => defaultFolder,
    isDefaultFolderSaved: () => defaultFolderSaved,
    savePrefix,
    setRefState: (next: RefState) => { refState = next },
    getRefState: () => refState,
    setPrefixEntered: (v: boolean) => { prefixEntered = v },
    cancelPrefix: (name: string | undefined) => {
      prefixing = null
      return name ? (refState.prefixes[name.toLowerCase()] ?? '') : ''
    },
    onPrefixInput: (field: HTMLInputElement) => {
      const upper = field.value.toUpperCase()
      if (field.value !== upper) field.value = upper
      prefixDraft = upper
      const key = (field.dataset.tag ?? '').toLowerCase()
      const stored = refState.prefixes[key]
      const next = field.parentElement?.querySelector('.proj-prefix-next')
      if (next) next.textContent = upper ? `Next: ${upper}-${upper === stored ? (refState.next[upper] ?? 1) : 1}` : ''
    },
    onPrefixBlur: (field: HTMLInputElement) => {
      if (!document.hasFocus() || !prefixing) return
      const p = getProjects().find((r) => r.name === field.dataset.tag)
      if (field.value.trim().toUpperCase() === (p ? (refState.prefixes[p.name.toLowerCase()] ?? '') : '')) {
        prefixing = null
        render()
      }
    },
    readSettings,
    applyPrefs: (p: { notes: unknown; notify: unknown; reports: unknown; cli: unknown; resume: unknown; tick: unknown; gate: unknown; review: unknown }) => {
      notesEnabled = p.notes !== false
      notifyEnabled = p.notify !== false
      reportsEnabled = p.reports === true
      cliEnabled = p.cli === true
      resumeEnabled = p.resume === true
      tickEnabled = p.tick !== false
      gateEnabled = p.gate === true
      reviewEnabled = p.review === true
    },
    setSetting,
    toggleNotify: () => {
      if (notifyEnabled) {
        notifyTest = 'idle'
        notifyTestRun++
      }
      setSetting(NOTIFICATIONS_SETTING, !notifyEnabled)
    },
    testNotify,
    exportData,
    toggleRestore,
    restoreData,
    departing,
    onRestoreInput: (field: HTMLInputElement) => {
      const hadError = dataView.error !== undefined
      dataView = { ...dataView, path: field.value, error: undefined }
      if (hadError) {
        detailsView.querySelector('#s-restore-error')?.remove()
        setFieldError(field, 's-restore-error', false)
        drawn.delete(detailsView)
      }
    },
    setCliCommand: (cmd: string | null) => { cliCommand = cmd },
    getCliCommand: () => cliCommand,
    isNotesEnabled: () => notesEnabled,
    isReportsEnabled: () => reportsEnabled,
    isCliEnabled: () => cliEnabled,
    isResumeEnabled: () => resumeEnabled,
    isTickEnabled: () => tickEnabled,
    isGateEnabled: () => gateEnabled,
    isReviewEnabled: () => reviewEnabled,
    getAgentsOpen: () => agentsOpen,
    toggleAgentsOpen: () => {
      agentsOpen = !agentsOpen
      if (!agentsOpen) agentFilter = ''
    },
    getAgentFilter: () => agentFilter,
    setAgentFilter: (v: string) => { agentFilter = v },
    settingsProps: () => ({
      notes: notesEnabled,
      notify: notifyEnabled,
      notifyTest,
      reports: reportsEnabled,
      resume: resumeEnabled,
      tick: tickEnabled,
      gate: gateEnabled,
      review: reviewEnabled,
      data: dataView,
      cli: cliEnabled,
      cliCommand,
      folder: defaultFolder,
      folderError: badFolders.get('default'),
      defaultFolderSaved,
      agentsOpen,
      agentFilter
    }),
    pickConnect,
    commitConnectProject,
    commitConnectFolder,
    escapeConnectField: (id: 'c-folder' | 'c-new') => {
      if (!connectPage) return false
      if (id === 'c-folder') showError(null)
      connectPage = escapeField(connectPage, id)
      return true
    },
    onConnectFolderInput: (val: string) => {
      if (connectPage) connectPage = typeFolder(connectPage, val)
    },
    onConnectNewBlur: () => {
      if (!document.hasFocus() || !connectPage) return
      connectPage = { ...connectPage, naming: false }
      render()
    },
    connectGo,
    sendConvert,
    importTodoTxt,
    copyConvert,
    loadRepos,
    changeProject,
    commitRename,
    commitNew,
    cancelProjectName: () => {
      renaming = null
      adding = null
    },
    onProjectNameBlur: (field: HTMLInputElement) => {
      if (!document.hasFocus()) return
      if (field.id === 'p-rename' && renaming) commitRename(field, false)
      else if (field.id === 'p-new' && adding && !field.value.trim()) {
        adding = null
        render()
      }
    },
    deleteProject,
    pickProject,
    closeProjectAsk,
    isProjectBusy: () => projectPalette !== null || confirmingProject !== null,
    toggleProblems: (key: string | null) => {
      problemsOpen = problemsOpen === key ? null : key
      render()
    },
    startNewProject: () => {
      adding = randomProjectColor()
      render()
      detailsView.querySelector<HTMLInputElement>('#p-new')?.focus()
    },
    applyProjectColor: (name: string | undefined, value: string | undefined) => {
      projectPalette = null
      if (name && isTagColor(value)) changeProject(name, { color: value })
      else render()
      if (name) focusTrigger(projectMenu(name))
    },
    saveCodeFolder,
    saveProjectCheck,
    sayProjectFolder,
    saveProjectFolder,
    badFolderOf: (key: string) => badFolders.get(key),
    deleteBadFolder: (key: string) => badFolders.delete(key),
    deleteBadCheck: (key: string) => badChecks.delete(key),
    isRefreshing: () => refreshing,
    refresh
  }
}
