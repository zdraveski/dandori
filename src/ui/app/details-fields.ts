// Details view field renderers, editors, autosize, and save logic (due, repeat, wait, title, markdown, links, labels, sub-issues).
import { dueInput, isDate } from '../../due'
import { isDone, parsePatch, updateTodo, type TextField, type Todo } from '../../model'
import { repeatInput } from '../../repeat'
import { holdRefused, openEdit, syncEditor, typedEdit, type EditState } from '../editsync'
import { lineBox, lineEndOffset } from '../markdown'
import { formatBar } from '../md-format'
import {
  detailsRepeatHtml,
  dueTip,
  markdownViewHtml,
  menuListHtml,
  parseTagInput,
  repeatNote,
  waitNote,
  type MenuItem
} from '../view'
import { editWait, localInput, waitByHtml, waitRefusal, type WaitChange } from '../wait-edit'
import { element, isMac, isTextField, linksFrom, setFieldError } from './parsers'

export type DetailsFieldsDeps = {
  orca: typeof globalThis.orca
  detailsView: HTMLElement
  drawn: WeakMap<HTMLElement, string>
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  getSelected: () => Todo | undefined
  getSelectedId: () => string | null
  getMenu: () => { name: string; active: number } | null
  menuOf: (name: string) => { items: MenuItem[]; current: string }
  pointTo: (field: HTMLElement, name: string, open: boolean, active: number) => void
  paint: (el: HTMLElement, html: string) => void
  render: () => void
  update: (id: string, patch: Record<string, string | null | string[]>, onFail?: () => void, onOk?: () => void) => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  own: (req: Promise<unknown>) => Promise<unknown>
  showError: (message: string | null) => void
  showThumbnails: () => void
}

export function createDetailsFieldsController(deps: DetailsFieldsDeps) {
  const {
    orca,
    detailsView,
    drawn,
    getTodos,
    setTodos,
    getSelected,
    getSelectedId,
    getMenu,
    menuOf,
    pointTo,
    paint,
    render,
    update,
    run,
    own,
    showError,
    showThumbnails
  } = deps

  let editing: TextField | null = null
  let caretLine: number | null = null
  /** The text the open description or notes editor started from, or was last synced or saved to; only text typed past it is sent (editsync.ts). */
  let editBase = ''
  /** Description and notes texts the save refused, by to-do and field, until one saves. */
  const refusedEdits = new Map<string, EditState>()
  /** The same for the title field: what it last matched in storage. */
  let titleBase = ''
  let saveTimer: ReturnType<typeof setTimeout> | undefined

  function clearDueError(): void {
    const err = detailsView.querySelector<HTMLElement>('#d-due-error')
    if (err) {
      err.textContent = ''
      err.hidden = true
    }
    setFieldError(detailsView.querySelector<HTMLElement>('#d-due'), 'd-due-error', false)
  }

  function clearRepeatError(clearField = false): void {
    const err = detailsView.querySelector<HTMLElement>('#d-repeat-error')
    if (err) {
      err.textContent = ''
      err.hidden = true
    }
    const field = detailsView.querySelector<HTMLInputElement>('#d-repeat-custom')
    if (clearField && field) field.value = ''
    setFieldError(field, 'd-repeat-error', false)
  }

  function renderDue(todo: Todo): void {
    const row = element('#d-due-row', detailsView)
    const field = element<HTMLInputElement>('#d-due', detailsView)
    if (row.dataset.todo !== todo.id) {
      element('#d-due-error', detailsView).hidden = true
      setFieldError(field, 'd-due-error', false)
    }
    row.dataset.todo = todo.id
    if (document.activeElement !== field) showStored(field, todo.due ?? '')
    field.classList.toggle('is-empty', !field.value)
    element('#d-due-clear', detailsView).hidden = !todo.due
    const now = Date.now()
    for (const pick of row.querySelectorAll<HTMLButtonElement>('.due-pick')) {
      const value = pick.dataset.value ?? ''
      pick.title = dueTip(value, now)
      pick.setAttribute('aria-pressed', String(Boolean(todo.due && dueInput(value, now) === todo.due)))
    }
  }

  /** On leaving the field or Enter, not on each change: a half-typed year is a change too. */
  function saveDue(field: HTMLInputElement): void {
    const todo = getSelected()
    if (!todo || field.closest<HTMLElement>('#d-due-row')?.dataset.todo !== todo.id) return
    const bad = field.validity.badInput || (field.value !== '' && !isDate(field.value))
    const error = element('#d-due-error', detailsView)
    error.textContent = bad ? 'Fill in a whole date.' : ''
    error.hidden = !bad
    setFieldError(field, 'd-due-error', bad)
    if (bad) field.value = todo.due ?? ''
    // Untouched: a date set elsewhere while the field had focus is not overwritten by the old one still in it, and shows.
    else if (field.value === field.dataset.shown) showStored(field, todo.due ?? '')
    else if (field.value !== (todo.due ?? '')) {
      field.dataset.shown = field.value
      update(todo.id, { due: field.value || null })
    }
  }

  /** Repeat and Waiting on stay folded while unset. Opens for a to-do that has one, or when one arrives; else stays as left. */
  function renderMore(todo: Todo): void {
    const box = element<HTMLDetailsElement>('#d-more', detailsView)
    const set = [todo.repeat && 'repeat', todo.wait && 'wait'].filter((name): name is string => Boolean(name))
    const had = (box.dataset.set ?? '').split(' ')
    if (box.dataset.todo !== todo.id) box.open = set.length > 0
    else if (set.some((name) => !had.includes(name))) box.open = true
    box.dataset.todo = todo.id
    box.dataset.set = set.join(' ')
    box.hidden = isDone(todo)
  }

  /** A done to-do has passed its rule on, so it has no Repeat row. */
  function renderRepeat(todo: Todo): void {
    const row = element('#d-repeat-row', detailsView)
    const field = element<HTMLInputElement>('#d-repeat-custom', detailsView)
    if (row.dataset.todo !== todo.id) {
      field.value = ''
      element('#d-repeat-error', detailsView).hidden = true
      setFieldError(field, 'd-repeat-error', false)
    }
    row.hidden = isDone(todo)
    row.dataset.todo = todo.id
    paint(element('#d-repeat', detailsView), detailsRepeatHtml(todo))
    const note = element('#d-repeat-note', detailsView)
    note.textContent = repeatNote(todo, Date.now())
    note.hidden = !todo.repeat
  }

  /** A typed rule, on leaving the field or Enter; one that is not a rule stays in the field to be fixed. */
  function saveRepeat(field: HTMLInputElement): void {
    const todo = getSelected()
    if (!todo || field.closest<HTMLElement>('#d-repeat-row')?.dataset.todo !== todo.id) return
    const typed = field.value.trim()
    const rule = typed ? repeatInput(typed) : null
    const error = element('#d-repeat-error', detailsView)
    const bad = Boolean(typed && !rule)
    error.textContent = bad ? 'Use a count and d, w, m or y, such as 2w.' : ''
    error.hidden = !bad
    setFieldError(field, 'd-repeat-error', bad)
    if (!rule) return
    field.value = ''
    update(todo.id, { repeat: rule })
  }

  /** A done to-do never waits, so it has no Waiting on row. */
  function renderWait(todo: Todo): void {
    const row = element('#d-wait-row', detailsView)
    row.hidden = isDone(todo)
    row.dataset.todo = todo.id
    const what = element<HTMLInputElement>('#d-wait-for', detailsView)
    if (document.activeElement !== what) showStored(what, todo.wait?.for ?? '')
    const until = element<HTMLInputElement>('#d-wait-until', detailsView)
    if (document.activeElement !== until) showStored(until, localInput(todo.wait?.until))
    const blocker = waitByHtml(todo, getTodos())
    paint(element('#d-wait-by', detailsView), blocker)
    const find = element<HTMLInputElement>('#d-wait-find', detailsView)
    find.hidden = blocker !== ''
    const menu = getMenu()
    const picking = menu?.name === 'wait-by' ? menu.active : null
    const items = picking === null ? [] : menuOf('wait-by').items
    paint(element('#d-wait-menu', detailsView), picking === null ? '' : menuListHtml('wait-by', items, '', picking, 'No to-dos to pick'))
    find.setAttribute('aria-expanded', String(picking !== null))
    pointTo(find, 'wait-by', picking !== null, picking !== null && picking < items.length ? picking : -1)
    element('#d-wait-clear', detailsView).hidden = !todo.wait
    const note = element('#d-wait-note', detailsView)
    note.textContent = waitNote(todo)
    note.hidden = !todo.wait
  }

  /** A refusal shows in the row itself: the error bar at the top may be scrolled out of view. */
  function sayWait(message: string | null): void {
    const line = element('#d-wait-error', detailsView)
    line.textContent = message ?? ''
    line.hidden = message === null
    const invalid = message !== null
    for (const selector of ['#d-wait-for', '#d-wait-until', '#d-wait-find']) {
      setFieldError(detailsView.querySelector<HTMLElement>(selector), 'd-wait-error', invalid)
    }
  }

  /** Puts a stored value in a "Waiting on" field, and keeps what was put there: a field left as it was saves nothing. */
  function showStored(field: HTMLInputElement, value: string): void {
    field.value = field.dataset.shown = value
    field.toggleAttribute('data-empty', !value)
  }

  /** Changes one part of the selected to-do's wait (null: all of it); a refusal shows and the fields go back. */
  function saveWait(change: WaitChange | null): void {
    const todo = getSelected()
    if (!todo) return
    const todos = getTodos()
    const edit = editWait(todos, todo.id, change, Date.now())
    if (!edit) return
    sayWait('error' in edit ? edit.error : null)
    if (!('error' in edit)) {
      const next = updateTodo(todos, todo.id, { wait: edit.wait }, Date.now(), { answer: true })
      if (next) setTodos(next.todos)
      run(
        own(orca.plugin.request('todos.update', { id: todo.id, wait: edit.wait, ...(change ? { waitBase: todo.wait ?? {} } : {}) })).catch((error: unknown) => {
          const code = (error as { code?: unknown } | null)?.code
          throw Object.assign(new Error(waitRefusal(error instanceof Error ? error.message : 'The change could not be saved.')), { code })
        })
      )
    }
    // A field still focused is not redrawn, so it is put back here.
    const stored = getSelected()?.wait
    const field = document.activeElement
    if (field instanceof HTMLInputElement && field.id === 'd-wait-for') showStored(field, stored?.for ?? '')
    if (field instanceof HTMLInputElement && field.id === 'd-wait-until') showStored(field, localInput(stored?.until))
    render()
  }

  /** False for a field of a to-do no longer shown: a redraw that removes the focused field still fires its events. */
  const ofShown = (field: HTMLElement): boolean => field.closest<HTMLElement>('#d-wait-row')?.dataset.todo === getSelected()?.id

  /** On leaving the field or Enter, not on each change: a half-typed year is a change too. */
  function saveWaitUntil(field: HTMLInputElement): void {
    if (!ofShown(field)) return
    if (field.validity.badInput) {
      sayWait('Fill in both the date and the time.')
      showStored(field, localInput(getSelected()?.wait?.until))
      return
    }
    // A time set elsewhere while the field had focus is not overwritten by the old one still in it, and shows.
    if (field.value === field.dataset.shown) return showStored(field, localInput(getSelected()?.wait?.until))
    saveWait({ until: field.value })
  }

  /** Removing the blocker or the wait hides its own button: focus goes to the first field. */
  function dropWait(change: WaitChange | null): void {
    saveWait(change)
    detailsView.querySelector<HTMLInputElement>('#d-wait-for')?.focus()
  }

  /** Never redrawn while being edited. */
  function renderField(todo: Todo, field: TextField): void {
    const box = element(`#d-${field}`, detailsView)
    if (editing !== field) {
      paint(box, markdownViewHtml(field, todo[field], todo.parentId === null))
      showThumbnails()
      return
    }
    const open = box.querySelector('textarea')
    if (open) {
      // An edit made elsewhere reaches an editor nothing was typed in; typed text is kept (and sent on save).
      const synced = syncEditor({ typed: open.value, base: editBase }, todo[field])
      if (open.value !== synced.typed) {
        const { selectionStart, selectionEnd } = open
        open.value = synced.typed
        open.setSelectionRange(Math.min(selectionStart, synced.typed.length), Math.min(selectionEnd, synced.typed.length))
        autosize(open)
      }
      editBase = synced.base
      return
    }
    editBase = todo[field]
    // A text the save refused (too long) comes back to be trimmed.
    const draft = openEdit(refusedEdits, `${todo.id}:${field}`, todo[field])
    editBase = draft.base
    drawn.delete(box)
    const area = document.createElement('textarea')
    area.className = 'md-editor'
    area.value = draft.typed
    area.placeholder = field === 'description' ? 'Write a description… Markdown and - [ ] checklists work.' : 'Notes…'
    area.setAttribute('aria-label', field === 'description' ? 'Description' : 'Notes')
    // The toolbar over the text, as in Notes; focus moving into it keeps the editor open (focusout below).
    const bar = formatBar(() => box.querySelector('textarea'))
    if (isMac) {
      for (const [format, label] of [
        ['bold', 'Bold (⌘B)'],
        ['italic', 'Italic (⌘I)']
      ] as const) {
        const btn = bar.querySelector<HTMLElement>(`[data-format="${format}"]`)
        if (btn) {
          btn.title = label
          btn.setAttribute('aria-label', label)
        }
      }
    }
    box.replaceChildren(bar, area)
    autosize(area)
    area.focus()
    const at = caretLine === null ? area.value.length : lineEndOffset(area.value, caretLine)
    area.setSelectionRange(at, at)
  }

  /** Last value & container width measured by `autosize`, so steady-state redraws avoid forced synchronous reflow. */
  const sizedTextareas = new WeakMap<HTMLTextAreaElement, { value: string; width: number }>()
  const hasResizeObserver = typeof ResizeObserver === 'function'
  let detailsWidth = 0
  if (hasResizeObserver) {
    new ResizeObserver((entries) => {
      const width = Math.round(entries[0]?.contentRect.width ?? 0)
      if (!width || width === detailsWidth) return
      detailsWidth = width
      const title = detailsView.querySelector<HTMLTextAreaElement>('#d-title')
      if (title && !detailsView.hidden) autosize(title)
    }).observe(detailsView)
  }

  /** Fits a textarea to its text. Measuring folds it for a moment, which would scroll a long one back: what scrolls around it stays put. */
  function autosize(area: HTMLTextAreaElement): void {
    const scrolled: [Element, number][] = []
    for (let el = area.parentElement; el; el = el.parentElement) if (el.scrollTop) scrolled.push([el, el.scrollTop])
    area.style.height = 'auto'
    area.style.height = `${area.scrollHeight}px`
    for (const [el, top] of scrolled) el.scrollTop = top
    sizedTextareas.set(area, { value: area.value, width: hasResizeObserver ? detailsWidth : area.clientWidth })
  }

  function syncTitleField(todo: Todo, title: HTMLTextAreaElement): void {
    const refusedTitle = refusedEdits.get(`${todo.id}:title`)
    if (document.activeElement !== title) {
      if (refusedTitle) {
        if (title.value !== refusedTitle.typed) title.value = refusedTitle.typed
        titleBase = refusedTitle.base
      } else {
        if (title.value !== todo.title) title.value = todo.title
        titleBase = todo.title
      }
    } else {
      // Focused: kept as typed, but untouched it follows a rename made elsewhere.
      const synced = syncEditor({ typed: title.value, base: titleBase }, todo.title)
      if (title.value !== synced.typed) title.value = synced.typed
      titleBase = synced.base
    }
  }

  function saveEditor(): void {
    clearTimeout(saveTimer)
    const field = editing
    const todo = getSelected()
    if (!field || !todo) return
    const area = element(`#d-${field}`, detailsView).querySelector('textarea')
    const typed = area ? typedEdit({ typed: area.value, base: editBase }) : null
    const key = `${todo.id}:${field}`
    if (area) holdRefused(refusedEdits, key, null)
    if (typed === null) return
    // Refused before it counts as saved: the text is kept for the next editor, not lost with this one.
    const refused = parsePatch({ [field]: typed })
    if (typeof refused === 'string') {
      holdRefused(refusedEdits, key, { typed, base: editBase })
      showError(`${refused}. Your text is kept: open the editor again to trim it.`)
      return
    }
    const base = editBase
    editBase = typed
    update(
      todo.id,
      { [field]: typed, [`${field}Base`]: base },
      () => {
        // Worker rejected the edit: keep typed text so the reload does not wipe the open editor.
        if (editing === field && getSelectedId() === todo.id) editBase = base
        holdRefused(refusedEdits, key, { typed, base })
      },
      () => {
        // Retry succeeded: drop this attempt's refused draft so reopening later does not load stale text.
        const saved = refusedEdits.get(key)
        if (saved && saved.typed === typed && saved.base === base) holdRefused(refusedEdits, key, null)
      }
    )
  }

  function closeEditor(): void {
    saveEditor()
    editing = null
    caretLine = null
    render()
  }

  /** Closed by keyboard, focus goes to the field's pencil, not to the page. */
  function closeEditorByKey(): void {
    const field = editing
    closeEditor()
    // An emptied field has its prompt button in the pencil's place.
    detailsView.querySelector<HTMLElement>(`#d-${field} .md-edit, #d-${field} .md-empty`)?.focus()
  }

  function saveTitle(area: HTMLTextAreaElement): void {
    const todo = getSelected()
    if (!todo) return
    const key = `${todo.id}:title`
    // Nothing typed since the field matched storage: a rename made elsewhere stays.
    if (typedEdit({ typed: area.value, base: titleBase }) === null) return
    const title = area.value.replace(/\s+/g, ' ').trim()
    if (!title) {
      holdRefused(refusedEdits, key, null)
      area.value = todo.title
      titleBase = todo.title
    } else {
      const typed = area.value
      const base = titleBase
      titleBase = typed
      holdRefused(refusedEdits, key, null)
      if (title !== todo.title) {
        update(
          todo.id,
          { title },
          () => {
            if (getSelectedId() === todo.id && document.activeElement === area) titleBase = base
            holdRefused(refusedEdits, key, { typed, base })
          },
          () => {
            const saved = refusedEdits.get(key)
            if (saved && saved.typed === typed && saved.base === base) holdRefused(refusedEdits, key, null)
          }
        )
      }
    }
  }

  /** Under the link field, where it is seen: the top bar is off screen this far down a to-do. */
  function sayLink(message: string | null): void {
    const error = element('#d-link-error', detailsView)
    error.textContent = message ?? ''
    error.hidden = message === null
    setFieldError(detailsView.querySelector<HTMLElement>('#d-link-add'), 'd-link-error', message !== null)
  }

  /** Non-links stay in the field and say so under it. */
  function addLinks(todo: Todo, field: HTMLInputElement): void {
    const raw = field.value
    const { urls, bad } = linksFrom(raw)
    sayLink(bad ? `Not a link: ${bad}. Paste a URL, or write owner/repo#123.` : null)
    if (bad) return
    field.value = ''
    const added = urls.filter((url) => !todo.links.includes(url))
    if (added.length) {
      update(todo.id, { links: [...todo.links, ...added] }, () => {
        if (field.isConnected && !field.value) field.value = raw
      })
    }
  }

  function saveProject(field: HTMLInputElement): void {
    const todo = getSelected()
    if (!todo) return
    const name = field.value.replace(/\s+/g, ' ').trim()
    if (name !== (todo.project ?? '')) update(todo.id, { project: name || null })
    field.value = getSelected()?.project ?? ''
  }

  /* A label, sub-issue or link is added on Enter or on leaving its field: typed text is not left behind. */
  function addLabels(field: HTMLInputElement): void {
    const todo = getSelected()
    if (!todo) return
    const raw = field.value
    const added = parseTagInput(raw).filter((t) => !todo.tags.includes(t))
    field.value = ''
    if (added.length) {
      update(todo.id, { tags: [...todo.tags, ...added] }, () => {
        if (field.isConnected && !field.value) field.value = raw
      })
    }
  }

  function addSubIssue(field: HTMLInputElement): void {
    const todo = getSelected()
    const text = field.value
    if (!todo || !text.trim()) return
    run(orca.plugin.request('todos.add', { text, parent: todo.id }), undefined, () => {
      if (field.isConnected && !field.value) field.value = text
    })
    field.value = ''
  }

  /** Opens a to-do's description or notes editor; `line` puts the caret on that markdown line, null at the end. */
  function openField(field: string | undefined, line: number | null): void {
    if (!isTextField(field) || editing === field) return
    if (editing) closeEditor()
    editing = field
    caretLine = line
    render()
  }

  /** How long a click on a checklist line's words waits for a second click before it ticks the box; about the system double-click time. */
  const WORD_TICK_MS = 250
  /** The checklist line whose words were clicked and whose tick waits out the double-click time (its box, and the timer). */
  let wordTick: { box: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null

  const sameLine = (a: HTMLElement, b: HTMLElement): boolean => a.dataset.field === b.dataset.field && a.dataset.index === b.dataset.index

  /** Ends the waiting word tick: ticks its box now (`tick`), or drops it because a double-click on its line edits the line instead. */
  function endWordTick(tick: boolean): void {
    if (!wordTick) return
    const { box, timer } = wordTick
    wordTick = null
    clearTimeout(timer)
    if (tick && box.isConnected) box.click()
  }

  /**
   * A click on the words of a checklist line: its tick waits for a second click on the same line. A tick still waiting for another
   * line is not a double-click's first half, so it ticks now; its redraw replaces this line's box too, so this one is found again.
   */
  function waitWordTick(clicked: HTMLElement): void {
    let box = clicked
    if (wordTick && !sameLine(wordTick.box, clicked)) {
      endWordTick(true)
      if (!box.isConnected) box = detailsView.querySelector<HTMLElement>(`[data-action="check-item"][data-field="${CSS.escape(clicked.dataset.field ?? '')}"][data-index="${CSS.escape(clicked.dataset.index ?? '')}"]`) ?? box
    } else endWordTick(false)
    wordTick = { box, timer: setTimeout(() => endWordTick(true), WORD_TICK_MS) }
  }

  document.addEventListener('dblclick', (event) => {
    const words = event.target instanceof Element ? lineBox(event.target) : null
    if (wordTick && words && sameLine(wordTick.box, words)) endWordTick(false)
    const md = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-dblclick="edit-field"]') : null
    if (!md || !getSelected() || !(event.target instanceof Element) || event.target.closest('a, button')) return
    // The double-click selected a word; the editor takes over from here.
    window.getSelection()?.removeAllRanges()
    const line = event.target.closest<HTMLElement>('[data-line]')?.dataset.line
    openField(md.dataset.field, line === undefined ? null : Number(line))
  })

  return {
    getEditing: () => editing,
    clearEditing: () => { editing = null },
    sizedTextareas,
    hasResizeObserver,
    getDetailsWidth: () => detailsWidth,
    syncTitleField,
    escapeTitle: (todo: Todo, field: HTMLTextAreaElement) => {
      holdRefused(refusedEdits, `${todo.id}:title`, null)
      field.value = todo.title
      titleBase = todo.title
    },
    scheduleEditorSave: () => {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(saveEditor, 600)
    },
    clearDueError,
    clearRepeatError,
    renderDue,
    saveDue,
    renderMore,
    renderRepeat,
    saveRepeat,
    renderWait,
    sayWait,
    showStored,
    saveWait,
    ofShown,
    saveWaitUntil,
    dropWait,
    renderField,
    autosize,
    saveEditor,
    closeEditor,
    closeEditorByKey,
    saveTitle,
    sayLink,
    addLinks,
    saveProject,
    addLabels,
    addSubIssue,
    openField,
    waitWordTick,
    cancelWordTickOnDblClick: (event: MouseEvent) => {
      const line = event.target instanceof Element ? lineBox(event.target) : null
      if (event.detail >= 2 && wordTick && line && sameLine(wordTick.box, line)) endWordTick(false)
    }
  }
}
