// Input, change, keydown, paste, focusin, and focusout DOM event handlers for #add, #search, and #details-view.
import { minutesText } from '../../effort'
import type { Todo } from '../../model'
import type { Project } from '../../projects'
import { fillTemplate, type Template } from '../../templates'
import { applyFormat, enterInList, formatKey, moveInBar } from '../md-format'
import { CONNECT_FOLDER, CONNECT_PROJECT, projectMenu } from '../view'
import { localInput, type WaitChange } from '../wait-edit'
import type { createDetailsFieldsController } from './details-fields'
import type { createProjectsSettingsController } from './projects-settings'
import { element, fieldMenu, linksFrom, TODO_PICKERS } from './parsers'

export type DetailsEventsDeps = {
  orca: typeof globalThis.orca
  head: HTMLElement
  detailsView: HTMLElement
  addInput: HTMLInputElement
  searchInput: HTMLInputElement
  drawn: WeakMap<HTMLElement, string>
  projSettings: ReturnType<typeof createProjectsSettingsController>
  detailsFields: ReturnType<typeof createDetailsFieldsController>
  getProjects: () => Project[]
  getSelected: () => Todo | undefined
  getTemplates: () => Template[]
  getMenu: () => { name: string; active: number } | null
  setMenu: (next: { name: string; active: number } | null) => void
  getActivityLog: () => { id: string; estimate?: number } | null
  updateActivityEstimate: (id: string, estimate: number | undefined) => void
  estimateErrors: Map<string, { typed: string; why: string }>
  replyDrafts: Map<string, string>
  scopeNow: () => string
  isBacklogList: () => boolean
  setQuery: (q: string) => void
  scheduleSearchRender: () => void
  scheduleTypingRender: () => void
  openSearch: (open: boolean) => void
  noteLanded: (result: unknown) => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void) => void
  render: () => void
  focusTrigger: (name: string) => void
  menuKey: (event: KeyboardEvent) => boolean
}

export function attachDetailsEvents(deps: DetailsEventsDeps): void {
  const {
    orca,
    head,
    detailsView,
    addInput,
    searchInput,
    drawn,
    projSettings,
    detailsFields,
    getProjects,
    getSelected,
    getTemplates,
    getMenu,
    setMenu,
    getActivityLog,
    updateActivityEstimate,
    estimateErrors,
    replyDrafts,
    scopeNow,
    isBacklogList,
    setQuery,
    scheduleSearchRender,
    scheduleTypingRender,
    openSearch,
    noteLanded,
    run,
    render,
    focusTrigger,
    menuKey
  } = deps

  const {
    clearDueError,
    clearRepeatError,
    saveDue,
    saveRepeat,
    sayWait,
    showStored,
    saveWait,
    ofShown,
    saveWaitUntil,
    autosize,
    saveEditor,
    closeEditor,
    closeEditorByKey,
    saveTitle,
    sayLink,
    addLinks,
    saveProject,
    addLabels,
    addSubIssue
  } = detailsFields

  const {
    clearDefaultFolderSaved,
    saveDefaultFolder,
    savePrefix,
    restoreData,
    commitConnectProject,
    commitConnectFolder,
    commitRename,
    commitNew,
    saveCodeFolder,
    saveProjectCheck,
    sayProjectFolder,
    saveProjectFolder
  } = projSettings

  addInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) addInput.value = ''
    if (event.key !== 'Enter' || event.isComposing) return
    const text = addInput.value
    if (!text.trim()) return
    addInput.value = ''
    // A focused project applies unless the text has its own `+project`.
    const scope = scopeNow()
    const project = scope.startsWith('project:') ? scope.slice('project:'.length) : null
    // The Backlog tab adds to the backlog.
    const status = isBacklogList() ? 'backlog' : 'ready'
    run(orca.plugin.request('todos.add', { text, project, status }).then(noteLanded), undefined, () => {
      if (!addInput.value) addInput.value = text // refused: give the text back, unless typing began again
    })
  })

  // Keys typed in the same frame (fast typing, a paste) draw once, with the latest text.
  searchInput.addEventListener('input', () => {
    setQuery(searchInput.value)
    scheduleSearchRender()
  })
  searchInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return
    openSearch(false)
    // The box that had focus is hidden now.
    head.querySelector<HTMLElement>('[data-action="search"]')?.focus()
  })

  // The estimate is saved on leaving the field or Enter; a refused one stays in the field with the reason under it.
  detailsView.addEventListener('change', (event) => {
    const field = event.target as HTMLInputElement
    const id = getSelected()?.id
    if (field.id !== 'd-estimate' || !id) return
    const typed = field.value
    orca.plugin.request('todos.estimate', { id, estimate: typed }).then(
      (result) => {
        estimateErrors.delete(id)
        const estimate = (result as { estimate?: unknown })?.estimate
        updateActivityEstimate(id, typeof estimate === 'number' ? estimate : undefined)
        render()
      },
      (error: unknown) => {
        estimateErrors.set(id, { typed, why: error instanceof Error ? error.message : 'That is not a time' })
        render()
      }
    )
  })

  detailsView.addEventListener('change', (event) => {
    if (event.target instanceof HTMLSelectElement && event.target.id === 'd-template') {
      const name = event.target.value
      const template = getTemplates().find((t) => t.name === name)
      const todo = getSelected()
      const box = detailsView.querySelector<HTMLTextAreaElement>('#d-prompt-text')
      if (!template || !todo || !box) return
      box.value = fillTemplate(template.text, todo)
      box.dataset.edited = '1'
      const field = detailsView.querySelector<HTMLInputElement>('#d-template-name')
      if (field) field.value = template.name
      render()
      return
    }
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-project') saveProject(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-code-folder') saveCodeFolder(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-tag-add') addLabels(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-sub-add') addSubIssue(event.target)
    const shown = getSelected()
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-link-add' && shown && event.target.value.trim()) addLinks(shown, event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 'd-wait-for' && ofShown(event.target)) saveWait({ for: event.target.value })
    if (event.target instanceof HTMLInputElement && event.target.classList.contains('proj-path')) event.target.classList.contains('proj-check') ? saveProjectCheck(event.target) : saveProjectFolder(event.target)
    if (event.target instanceof HTMLInputElement && event.target.id === 's-folder') saveDefaultFolder(event.target)
    if (event.target instanceof HTMLInputElement && event.target.classList.contains('proj-prefix-input')) savePrefix(event.target)
  })

  detailsView.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLInputElement && (event.target.id === 'd-project' || Object.hasOwn(TODO_PICKERS, event.target.id))) {
      setMenu({ name: TODO_PICKERS[event.target.id] ?? 'project', active: -1 })
      render()
    }
  })

  detailsView.addEventListener('keydown', (event) => {
    // Escape or Enter that ends an input method's composition is not the panel's.
    if (event.isComposing) return
    const field = event.target
    // Enter saves a prefix, through its change on blur.
    if (field instanceof HTMLInputElement && field.id === 's-agent-filter') {
      if (event.key === 'Escape' && field.value) {
        event.preventDefault()
        event.stopPropagation()
        projSettings.setAgentFilter('')
        field.value = ''
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.classList.contains('proj-prefix-input')) {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        projSettings.setPrefixEntered(true)
        field.blur()
        projSettings.setPrefixEntered(false)
      } else if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        const name = field.dataset.tag
        // The saved prefix goes back before the field loses focus, so leaving it saves nothing.
        const saved = projSettings.cancelPrefix(name)
        if (name) field.value = saved
        field.blur()
        render()
        if (name) focusTrigger(projectMenu(name))
      }
      return
    }
    // Enter saves the Default folder, through its change on blur. Esc in it or in a Code folder puts the saved one back.
    if (field instanceof HTMLInputElement && field.id === 's-restore') {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        // A focused field holds off redraws.
        field.blur()
        restoreData()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-folder') {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        projSettings.deleteBadFolder('default')
        clearDefaultFolderSaved()
        field.value = projSettings.getDefaultFolder() ?? ''
        field.blur()
        render()
      } else if (event.key === 'Enter') field.blur()
      return
    }
    if (field instanceof HTMLInputElement && field.classList.contains('proj-path')) {
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!field.classList.contains('proj-check')) {
          projSettings.deleteBadFolder(`project:${field.dataset.tag}`)
          sayProjectFolder(field, null)
        } else if (field.dataset.tag) {
          projSettings.deleteBadCheck(field.dataset.tag)
        }
        field.value = getProjects().find((p) => p.name === field.dataset.tag)?.[field.classList.contains('proj-check') ? 'check' : 'codeFolder'] ?? ''
        field.blur()
        // The rows are not redrawn while a path is typed.
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'c-new' || field.id === 'c-folder')) {
      if (event.isComposing) return
      if (event.key === 'Enter') {
        event.preventDefault()
        if (field.id === 'c-new') commitConnectProject(field)
        else commitConnectFolder(field)
      } else if (event.key === 'Escape' && projSettings.escapeConnectField(field.id === 'c-folder' ? 'c-folder' : 'c-new')) {
        event.preventDefault()
        event.stopPropagation()
        // Escape in the name field leaves an open folder field open, so its text is still checked at Connect.
        render()
        focusTrigger(field.id === 'c-new' ? CONNECT_PROJECT : CONNECT_FOLDER)
      }
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'p-rename' || field.id === 'p-new')) {
      if (event.isComposing) return
      if (event.key === 'Enter') {
        event.preventDefault()
        if (field.id === 'p-rename') commitRename(field, true)
        else commitNew(field)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        const name = field.dataset.tag
        projSettings.cancelProjectName()
        render()
        if (name) focusTrigger(projectMenu(name))
        else detailsView.querySelector<HTMLElement>('.proj-add')?.focus()
      }
      return
    }
    const todo = getSelected()
    if (!todo) return
    if (field instanceof HTMLInputElement && field.id === 'd-code-folder') {
      if (event.key === 'Escape') {
        projSettings.deleteBadFolder(`todo:${todo.id}`)
        field.value = todo.codeFolder ?? ''
        field.blur()
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-estimate') {
      if (event.key === 'Escape' && !event.isComposing) {
        estimateErrors.delete(todo.id)
        // The stored estimate goes back first: leaving the field then has nothing typed to save.
        const log = getActivityLog()
        const stored = log?.id === todo.id ? log.estimate : undefined
        field.value = stored ? minutesText(stored) : ''
        field.blur()
        render()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-wait-for') {
      if (event.key === 'Escape' && !event.isComposing) {
        sayWait(null)
        showStored(field, todo.wait?.for ?? '')
        field.blur()
        // A text set elsewhere while the field had focus is not overwritten by the old one still in it.
      } else if (event.key === 'Enter' && !event.isComposing && field.value !== field.dataset.shown) saveWait({ for: field.value })
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-repeat-custom') {
      if (event.key === 'Escape') {
        clearRepeatError(true)
        field.blur()
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        saveRepeat(field)
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-due') {
      if (event.key === 'Escape') {
        clearDueError()
        field.value = todo.due ?? ''
        field.blur()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        saveDue(field)
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') {
      if (event.key === 'Escape') {
        sayWait(null)
        showStored(field, localInput(todo.wait?.until))
        field.blur()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        saveWaitUntil(field)
      }
      return
    }
    if (field instanceof HTMLInputElement && Object.hasOwn(TODO_PICKERS, field.id)) {
      const name = TODO_PICKERS[field.id]
      if (getMenu()?.name === name && menuKey(event)) return
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setMenu({ name, active: 0 })
        render()
      } else if (event.key === 'Escape') {
        field.value = ''
        field.blur()
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-sub-add') {
      if (event.key === 'Escape') {
        field.value = ''
        field.blur()
      } else if (event.key === 'Enter' && !event.isComposing) addSubIssue(field)
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-project') {
      if (getMenu()?.name === 'project' && menuKey(event)) return
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setMenu({ name: 'project', active: 0 })
        render()
      } else if (event.key === 'Enter' && !event.isComposing) {
        // The change event saves what was typed.
        setMenu(null)
        render()
      } else if (event.key === 'Escape') {
        field.value = todo.project ?? ''
        field.blur()
      }
      return
    }
    if (field instanceof HTMLTextAreaElement && field.id === 'd-title') {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        // Leaving saves; focus comes back, as Enter is not a way out of the field.
        field.blur()
        field.focus()
      }
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopPropagation()
        detailsFields.escapeTitle(todo, field)
        field.blur()
      }
      return
    }
    const barButton = field instanceof Element ? field.closest<HTMLElement>('.md-field .format-bar [data-format]') : null
    if (barButton) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeEditorByKey()
      } else moveInBar(event, barButton)
      return
    }
    const format = field instanceof HTMLTextAreaElement && field.classList.contains('md-editor') && !event.isComposing ? formatKey(event) : null
    if (format && field instanceof HTMLTextAreaElement) {
      event.preventDefault()
      event.stopPropagation()
      applyFormat(field, format)
      return
    }
    if (field instanceof HTMLTextAreaElement) {
      if ((event.key === 'Escape' && !event.isComposing) || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault()
        event.stopPropagation()
        // Only a markdown editor has a view to go back to.
        if (field.classList.contains('md-editor')) closeEditorByKey()
        else field.blur()
      } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        if (enterInList(field)) event.preventDefault()
      }
      return
    }
    if (!(field instanceof HTMLInputElement) || (field.id !== 'd-tag-add' && field.id !== 'd-link-add')) return
    if (event.key === 'Escape') {
      field.value = ''
      if (field.id === 'd-link-add') sayLink(null)
      field.blur()
    }
    if (event.key !== 'Enter' || event.isComposing) return
    if (field.id === 'd-link-add') {
      addLinks(todo, field)
      return
    }
    addLabels(field)
  })

  // Pasting links into the empty field adds them at once.
  detailsView.addEventListener('paste', (event) => {
    const field = event.target
    const todo = getSelected()
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!todo || !(field instanceof HTMLInputElement) || field.id !== 'd-link-add' || field.value.trim()) return
    const { urls, bad } = linksFrom(text)
    if (bad || urls.length === 0) return
    event.preventDefault()
    field.value = text
    addLinks(todo, field)
  })

  detailsView.addEventListener('input', (event) => {
    const field = event.target
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') field.toggleAttribute('data-empty', !field.value)
    if (field instanceof HTMLInputElement && field.id === 'd-link-add') sayLink(null)
    if (field instanceof HTMLInputElement && field.id === 'd-repeat-custom') clearRepeatError(false)
    if (field instanceof HTMLInputElement && field.id === 's-folder') {
      const wasSaved = projSettings.isDefaultFolderSaved()
      clearDefaultFolderSaved()
      if (wasSaved) {
        const status = detailsView.querySelector('#s-folder-status')
        if (status) status.textContent = ''
        drawn.delete(detailsView)
      }
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-restore') {
      projSettings.onRestoreInput(field)
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'd-project' || Object.hasOwn(TODO_PICKERS, field.id))) {
      setMenu({ name: TODO_PICKERS[field.id] ?? 'project', active: -1 })
      scheduleTypingRender()
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-agent-filter') {
      projSettings.setAgentFilter(field.value)
      scheduleTypingRender()
      return
    }
    if (field instanceof HTMLInputElement && field.classList.contains('proj-prefix-input')) {
      projSettings.onPrefixInput(field)
      return
    }
    // Kept as typed, so leaving the field or a redraw loses nothing; checked on Enter, Connect or setup.
    if (field instanceof HTMLInputElement && field.id === 'c-folder') {
      projSettings.onConnectFolderInput(field.value)
      return
    }
    if (!(field instanceof HTMLTextAreaElement)) return
    const replyTo = field.id === 'd-reply-text' ? getSelected() : undefined
    if (replyTo) {
      if (field.value) replyDrafts.set(replyTo.id, field.value)
      else replyDrafts.delete(replyTo.id)
    }
    if (field.id === 'd-prompt-text') {
      field.dataset.edited = '1'
      element('#d-prompt summary', detailsView).textContent = 'Prompt (edited: Start sends this)'
      return
    }
    autosize(field)
    if (field.classList.contains('md-editor')) detailsFields.scheduleEditorSave()
  })

  detailsView.addEventListener('focusout', (event) => {
    const field = event.target
    // Leaving the app keeps a rename or a new name open.
    // The folder field stays open with what was typed; a redraw here would also swallow the click on Connect.
    if (field instanceof HTMLInputElement && field.id === 'c-new') {
      projSettings.onConnectNewBlur()
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'p-rename' || field.id === 'p-new')) {
      projSettings.onProjectNameBlur(field)
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-repeat-custom') {
      if (document.hasFocus()) saveRepeat(field)
      return
    }
    if (field instanceof HTMLInputElement && field.id === 'd-due') {
      if (document.hasFocus()) saveDue(field)
      return
    }
    // Its `change` saves what was typed; left untouched, it takes a text set elsewhere while it had focus.
    if (field instanceof HTMLInputElement && field.id === 'd-wait-for' && document.hasFocus() && ofShown(field) && field.value === field.dataset.shown) {
      showStored(field, getSelected()?.wait?.for ?? '')
    }
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') {
      // The window losing focus (another app, a screenshot) is not leaving the field: a half-typed time stays.
      if (document.hasFocus()) saveWaitUntil(field)
      return
    }
    if (field instanceof HTMLInputElement && field.id === 's-agent-filter') return
    if (field instanceof HTMLInputElement && field.classList.contains('proj-prefix-input')) {
      projSettings.onPrefixBlur(field)
      return
    }
    if (field instanceof HTMLInputElement && (field.id === 'd-project' || Object.hasOwn(TODO_PICKERS, field.id)) && fieldMenu(getMenu()?.name)) {
      setMenu(null)
      render()
      return
    }
    // The editor's toolbar: focus moving between it and its text stays in the editor; anywhere else closes it.
    const editing = detailsFields.getEditing()
    const inField = (el: EventTarget | null): boolean => el instanceof Element && editing !== null && el.closest(`#d-${editing}`) !== null
    if (field instanceof HTMLElement && field.closest('.md-field .format-bar')) {
      if (!editing || inField(event.relatedTarget)) return
      if (document.hasFocus()) closeEditor()
      else saveEditor()
      return
    }
    if (!(field instanceof HTMLTextAreaElement)) return
    if (field.id === 'd-title') {
      saveTitle(field)
      return
    }
    if (!editing) return
    if (inField(event.relatedTarget)) return
    // Leaving the app keeps the editor open.
    if (document.hasFocus()) closeEditor()
    else saveEditor()
  })
}
