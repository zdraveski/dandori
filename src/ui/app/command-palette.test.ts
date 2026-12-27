import { assert, test } from 'orca/testing'
import type { Todo } from '../../model'
import type { Project } from '../../projects'
import type { SavedView } from '../../views'
import { buildPaletteItems, createCommandPalette, highlightText, paletteResultsHtml, parsePaletteQuery, rankPaletteItems, type PaletteSources } from './command-palette'

const todo = (id: string, ref: string, title: string, extra: Partial<Todo> = {}): Todo => ({
  id,
  ref,
  title,
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  parentId: null,
  order: 0,
  createdAt: 1,
  updatedAt: 100,
  doneAt: null,
  ...extra
})

const noop = () => {}

const sources = (overrides: Partial<PaletteSources> = {}): PaletteSources => ({
  isMac: false,
  mode: 'panel',
  layout: 'list',
  appearance: 'auto',
  notesEnabled: true,
  hasConnected: true,
  queueOn: false,
  queueHasItems: true,
  todos: [
    todo('t1', 'WEB-12', 'Fix login redirect', { project: 'Web', tags: ['auth'], status: 'doing', updatedAt: 300 }),
    todo('t2', 'API-4', 'Ship rate limiter', { project: 'API', status: 'done', doneAt: 200, updatedAt: 200 }),
    todo('t3', 'WEB-18', 'Polish dark contrast', { project: 'Web', status: 'review', updatedAt: 400 })
  ],
  projects: [
    { name: 'Web', color: 'blue', repo: 'acme/web', folder: 'todos', createdAt: 1 } as Project,
    { name: 'API', color: 'green', repo: null, folder: null, createdAt: 2 } as Project
  ],
  views: [
    { id: 'v1', name: 'High priority bugs', filter: 'active', scope: 'all', priority: 'high', due: 'any', sort: 'manual', query: '#bug' } as SavedView
  ],
  actions: {
    newTodo: noop,
    search: noop,
    toggleLayout: noop,
    openPage: noop,
    openKeys: noop,
    toggleTheme: noop,
    refreshFiles: noop,
    toggleQueue: noop,
    openTodo: noop,
    applyView: noop,
    pickScope: noop,
    toggleScratchpad: noop
  },
  ...overrides
})

test('command palette: empty query shows top actions, saved views, and open to-dos (excluding done)', () => {
  const items = buildPaletteItems(sources())
  const ranked = rankPaletteItems(items, '')
  assert.ok(ranked.some((i) => i.group === 'Actions' && i.id === 'act:new'))
  assert.ok(ranked.some((i) => i.group === 'Views' && i.title === 'Today'))
  assert.ok(ranked.some((i) => i.group === 'Views' && i.title === 'High priority bugs'))
  assert.ok(ranked.some((i) => i.group === 'To-dos' && i.ref === 'WEB-12'))
  assert.ok(!ranked.some((i) => i.group === 'To-dos' && i.ref === 'API-4'), 'done to-dos stay out of empty state')
})

test('command palette: exact ref and exact title rank their group first', () => {
  const items = buildPaletteItems(
    sources({
      todos: [
        todo('t1', 'WEB-12', 'Fix login redirect', { project: 'Web', tags: ['auth'], status: 'doing', updatedAt: 300 }),
        todo('t2', 'API-4', 'Ship rate limiter', { project: 'API', status: 'done', doneAt: 200, updatedAt: 200 }),
        todo('t3', 'WEB-18', 'Settings polish', { project: 'Web', status: 'review', updatedAt: 400 })
      ]
    })
  )
  // Exact ref match puts To-dos group above any matching Actions/Focus items.
  const byRef = rankPaletteItems(items, 'web-12')
  assert.equal(byRef[0]?.ref, 'WEB-12')
  assert.equal(byRef[0]?.group, 'To-dos')
  // Exact title match ("Web") puts Focus: Web first above WEB-12 prefix matches.
  const byProject = rankPaletteItems(items, 'Web')
  assert.equal(byProject[0]?.id, 'scope:project:Web')
  // Exact action title ("Settings") puts Actions: Settings above "Settings polish" to-do.
  const byAction = rankPaletteItems(items, 'Settings')
  assert.equal(byAction[0]?.id, 'act:settings')
  // Done to-do still found when searched directly.
  const doneHit = rankPaletteItems(items, 'API-4')
  assert.equal(doneHit[0]?.ref, 'API-4')
})

test('command palette: multi-word query matches across ref, project, tags, and actions', () => {
  const items = buildPaletteItems(sources())
  const hits = rankPaletteItems(items, 'login auth')
  assert.equal(hits.length, 1)
  assert.equal(hits[0]?.id, 'todo:t1')
  const boardHit = rankPaletteItems(items, 'kanban')
  assert.ok(boardHit.some((i) => i.id === 'act:layout'))
})

test('command palette: results HTML escapes text and marks active option with ARIA selected', () => {
  const items = buildPaletteItems(sources({ todos: [todo('x', 'X-1', '<script>alert(1)</script>')] }))
  const hits = rankPaletteItems(items, 'X-1')
  const html = paletteResultsHtml(hits, 0, 'X-1')
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('id="cmd-opt-0"'))
  assert.ok(html.includes('aria-selected="true"'))
  assert.match(paletteResultsHtml([], -1, '<nope>'), /Nothing matches “&lt;nope&gt;”\./)
})

test('command palette: subsequence fuzzy matching + XSS-safe highlightText', () => {
  const items = buildPaletteItems(
    sources({
      todos: [
        ...sources().todos,
        todo('t4', 'WEB-3', 'Fix flaky tests', { project: 'Web', status: 'doing', updatedAt: 500 })
      ]
    })
  )
  const fuzzy = rankPaletteItems(items, 'flr')
  assert.ok(fuzzy.some((i) => i.id === 'todo:t1'), 'flr matches Fix login redirect')
  const compact = rankPaletteItems(items, 'flk')
  assert.equal(compact[0]?.ref, 'WEB-3', 'compact word-boundary match ("flaky") beats sprawling match ("Follow workspace")')
  assert.equal(highlightText('Fix flaky tests', 'flk'), 'Fix <mark class="cmd-hi">fl</mark>a<mark class="cmd-hi">k</mark>y tests')
  const hi = highlightText('Fix <login> redirect', 'flr')
  assert.ok(!hi.includes('<login>'), 'escapes raw HTML tags')
  assert.match(hi, /<mark class="cmd-hi">F<\/mark>/)
  assert.match(hi, /<mark class="cmd-hi">l<\/mark>/)
  assert.match(hi, /<mark class="cmd-hi">r<\/mark>/)
})

test('command palette: contextual open-todo actions, MRU recents, and quick-create fallback', () => {
  const openTodo = todo('t1', 'WEB-12', 'Fix login redirect', { status: 'doing' })
  let created = ''
  const items = buildPaletteItems(
    sources({
      selectedTodo: openTodo,
      actions: {
        ...sources().actions,
        toggleTodo: noop,
        copyTodoRef: noop,
        copyTodoHandoff: noop,
        duplicateTodo: noop,
        deleteTodo: noop
      }
    })
  )
  const empty = rankPaletteItems(items, '', 40, ['todo:t3', 'act:calendar'])
  assert.equal(empty[0]?.group, 'Current to-do')
  assert.match(empty[0]?.title ?? '', /Mark WEB-12 done/)
  const recentIdx = empty.findIndex((i) => i.group === 'Recent')
  assert.ok(recentIdx > 0 && empty[recentIdx]?.id === 'todo:t3', 'MRU recent item surfaces cleanly')

  // Unmatched query auto-selects Quick-create as option 0.
  const quick = rankPaletteItems(items, 'Ship OAuth PKCE #auth !high', 40, [], (text) => {
    created = text
  })
  assert.equal(quick.length, 1)
  assert.equal(quick[0]?.group, 'Create')
  quick[0]?.run()
  assert.equal(created, 'Ship OAuth PKCE #auth !high')
})

test('command palette v3: > actions mode, @ focus mode, open-todo status/priority, and filter/sort jumps', () => {
  assert.deepEqual(parsePaletteQuery('>sort due'), { mode: 'actions', text: 'sort due' })
  assert.deepEqual(parsePaletteQuery('@Web'), { mode: 'focus', text: 'Web' })
  assert.deepEqual(parsePaletteQuery('plain'), { mode: 'all', text: 'plain' })

  const openTodo = todo('t1', 'WEB-12', 'Fix login redirect', { status: 'doing', priority: 'low' })
  let movedTo = ''
  let prioSet: string | null = 'unset'
  let sortSet = ''
  let filterSet = ''
  const items = buildPaletteItems(
    sources({
      selectedTodo: openTodo,
      hasActiveFilters: true,
      currentSort: 'manual',
      actions: {
        ...sources().actions,
        toggleTodo: noop,
        setTodoStatus: (_t, st) => { movedTo = st },
        setTodoPriority: (_t, p) => { prioSet = p },
        setSort: (s) => { sortSet = s },
        setFilter: (f) => { filterSet = f },
        setPriorityFilter: noop,
        setDueFilter: noop,
        clearFilters: noop
      }
    })
  )

  // Empty state hides searchOnly items (status/priority/tab/sort actions) to keep default list clean.
  const empty = rankPaletteItems(items, '')
  assert.ok(!empty.some((i) => i.id.startsWith('cur:status:') || i.id.startsWith('act:sort:')))
  assert.ok(empty.some((i) => i.id === 'act:clear-filters'), 'active Clear filters surfaces in empty state')

  // `>` prefix restricts results to Current to-do + Actions and suppresses quick-create.
  const moveHits = rankPaletteItems(items, '>move review', 40, [], noop)
  assert.ok(moveHits.every((i) => i.group === 'Current to-do' || i.group === 'Actions'))
  assert.equal(moveHits[0]?.id, 'cur:status:t1:review')
  moveHits[0]?.run()
  assert.equal(movedTo, 'review')

  const prioHits = rankPaletteItems(items, '>priority high', 40, [], noop)
  assert.ok(prioHits.some((i) => i.id === 'cur:prio:t1:high'))
  prioHits.find((i) => i.id === 'cur:prio:t1:high')?.run()
  assert.equal(prioSet, 'high')

  const sortHits = rankPaletteItems(items, '>sort due', 40, [], noop)
  assert.equal(sortHits[0]?.id, 'act:sort:due')
  sortHits[0]?.run()
  assert.equal(sortSet, 'due')

  const tabHits = rankPaletteItems(items, '>tab needs', 40, [], noop)
  assert.equal(tabHits[0]?.id, 'act:tab:needs')
  tabHits[0]?.run()
  assert.equal(filterSet, 'needs')

  // `@` prefix restricts results to Focus items only and suppresses quick-create.
  const focusHits = rankPaletteItems(items, '@Web', 40, [], noop)
  assert.ok(focusHits.length >= 1 && focusHits.every((i) => i.group === 'Focus'))
  assert.equal(focusHits[0]?.id, 'scope:project:Web')

  // Highlight strips leading prefix cleanly.
  assert.match(highlightText('Sort: Due date', '>sort'), /<mark class="cmd-hi">Sort<\/mark>/)
})

test('command palette: fuzzyMatch handles boundary overshoot without false negatives and stays fast on long matching and non-matching queries', () => {
  // Boundary-jump overshoot regression: trailing word-boundary 'b' after last 'd' must not discard valid matches.
  const tricky = buildPaletteItems(
    sources({
      todos: [
        todo('b1', 'B-1', 'update authbox ab d -b'),
        todo('b2', 'B-2', 'axb ab d b')
      ]
    })
  )
  const hitsTricky = rankPaletteItems(tricky, 'abd')
  assert.ok(hitsTricky.some((i) => i.id === 'todo:b1'), 'matches update authbox ab d -b')
  assert.ok(hitsTricky.some((i) => i.id === 'todo:b2'), 'matches axb ab d b')
  assert.match(highlightText('update authbox ab d -b', 'abd'), /<mark class="cmd-hi">ab<\/mark> <mark class="cmd-hi">d<\/mark>/)

  // Non-matching long query across 500 long titles.
  const longTodos = Array.from({ length: 500 }, (_, i) => todo(`l-${i}`, `L-${i}`, `${'a'.repeat(260)} task ${i}`))
  const items = buildPaletteItems(sources({ todos: longTodos }))
  const t0 = performance.now()
  const hits = rankPaletteItems(items, `${'a'.repeat(40)}z`)
  const elapsedNonMatch = performance.now() - t0
  assert.equal(hits.length, 0)
  assert.ok(elapsedNonMatch < 100, `long non-matching query took ${elapsedNonMatch.toFixed(1)}ms`)

  // Matching long subsequence query across 500 repeating-letter titles.
  const repeatTodos = Array.from({ length: 500 }, (_, i) => todo(`r-${i}`, `R-${i}`, `${'ax'.repeat(130)}z`))
  const repeatItems = buildPaletteItems(sources({ todos: repeatTodos }))
  const t1 = performance.now()
  const repeatHits = rankPaletteItems(repeatItems, `${'a'.repeat(40)}z`)
  const elapsedMatch = performance.now() - t1
  assert.ok(repeatHits.length > 0)
  assert.ok(elapsedMatch < 200, `long matching subsequence query took ${elapsedMatch.toFixed(1)}ms`)
})

test('command palette DOM: IME composition, Home/End, fallback pointer light-dismiss, focus preserve/restore, and open-todo Recent exclusion', async () => {
  type Listener = (ev: Record<string, unknown>) => void
  const listeners = new Map<string, Listener[]>()
  const emit = (type: string, ev: Record<string, unknown> = {}) => {
    for (const fn of listeners.get(type) ?? []) fn(ev)
  }
  const flush = () => new Promise<void>((r) => queueMicrotask(r))

  let focusCount = 0
  let navFocusCount = 0
  const opener = { isConnected: true, focus: () => { focusCount++; doc.activeElement = opener }, closest: () => null }
  const navTarget = { isConnected: true, focus: () => { navFocusCount++; doc.activeElement = navTarget } }
  const body = { tagName: 'BODY' }
  const doc = { activeElement: opener as unknown, body, documentElement: { tagName: 'HTML' } }
  const inputAttrs = new Map<string, string>()
  const fakeInput = {
    id: 'cmd-input',
    value: '',
    focus: () => { doc.activeElement = fakeInput },
    setAttribute: (k: string, v: string) => inputAttrs.set(k, v),
    removeAttribute: (k: string) => inputAttrs.delete(k)
  }
  const fakeList = {
    innerHTML: '',
    querySelector: () => null
  }
  let closedCount = 0
  const fakeDialog = {
    open: false,
    returnValue: '',
    innerHTML: '',
    showModal() { this.open = true },
    close() {
      if (!this.open) return
      this.open = false
      closedCount++
      doc.activeElement = body
      // Real browsers dispatch dialog 'close' asynchronously after picked.run() completes.
      queueMicrotask(() => emit('close'))
    },
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn])
    },
    querySelector(sel: string) {
      if (sel === '#cmd-input') return fakeInput
      if (sel === '#cmd-list') return fakeList
      return null
    },
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 500, bottom: 400 })
  }

  const prevDoc = (globalThis as Record<string, unknown>).document
  const prevWin = (globalThis as Record<string, unknown>).window
  const prevHtmlEl = (globalThis as Record<string, unknown>).HTMLElement
  const prevInputEl = (globalThis as Record<string, unknown>).HTMLInputElement
  const prevEl = (globalThis as Record<string, unknown>).Element
  const prevDialogEl = (globalThis as Record<string, unknown>).HTMLDialogElement
  class FakeBase {}
  Object.setPrototypeOf(opener, FakeBase.prototype)
  Object.setPrototypeOf(fakeInput, FakeBase.prototype)
  try {
    Object.assign(globalThis, {
      document: doc,
      window: { addEventListener: () => {} },
      HTMLElement: FakeBase,
      HTMLInputElement: FakeBase,
      Element: FakeBase,
      HTMLDialogElement: class FakeDialog {}
    })

    let themeRuns = 0
    let openedId: string | null = null
    const ctrl = createCommandPalette(
      fakeDialog as unknown as HTMLDialogElement,
      () =>
        sources({
          selectedTodo: openedId ? todo(openedId, 'WEB-12', 'Fix login redirect') : null,
          actions: {
            ...sources().actions,
            newTodo: () => { themeRuns++ }, // in-place stub (leaves document.body focused)
            toggleTheme: () => { themeRuns++ },
            openTodo: (id) => { openedId = id; navTarget.focus() }
          }
        }),
      () => {}
    )

    ctrl.open()
    assert.equal(ctrl.isOpen(), true)

    // 1. IME composing Enter must NOT run the active item or close the palette.
    let prevented = false
    emit('keydown', { key: 'Enter', isComposing: true, preventDefault: () => { prevented = true } })
    assert.equal(prevented, false)
    assert.equal(ctrl.isOpen(), true)
    assert.equal(themeRuns, 0)

    // 2. Home / End must NOT be hijacked (stay with #cmd-input cursor movement).
    for (const key of ['Home', 'End']) {
      prevented = false
      emit('keydown', { key, isComposing: false, preventDefault: () => { prevented = true } })
      assert.equal(prevented, false, `${key} stays with text input`)
    }

    // 3. Dragging text out of #cmd-input (pointerdown inside -> pointerup outside + backdrop click) must NOT close.
    emit('pointerdown', { button: 0, isPrimary: true, pointerId: 1, clientX: 200, clientY: 150 })
    emit('pointerup', { button: 0, isPrimary: true, pointerId: 1, clientX: 20, clientY: 20 })
    emit('click', { target: fakeDialog })
    assert.equal(ctrl.isOpen(), true, 'drag-out selection does not dismiss dialog')

    // 3b. Genuine outside backdrop press + release dismisses dialog in fallback light-dismiss mode.
    emit('pointerdown', { button: 0, isPrimary: true, pointerId: 2, clientX: 20, clientY: 20 })
    emit('pointerup', { button: 0, isPrimary: true, pointerId: 2, clientX: 20, clientY: 20 })
    assert.equal(ctrl.isOpen(), false, 'outside pointerdown+pointerup closes dialog')
    await flush()
    assert.equal(focusCount, 1, 'backdrop close restores focus to opener')

    // 4. In-place command restores focus to opener instead of leaving document.body focused.
    ctrl.open()
    focusCount = 0
    emit('keydown', { key: 'Enter', isComposing: false, preventDefault: () => {} })
    await flush()
    assert.equal(ctrl.isOpen(), false)
    assert.equal(themeRuns, 1)
    assert.equal(focusCount, 1, 'in-place action restores focus to opener')

    // 5. Navigating to todo t1 preserves focus on navTarget (does NOT bounce back to opener) and excludes todo:t1 from Recent.
    ctrl.open()
    focusCount = 0
    fakeInput.value = 'WEB-12'
    emit('input', { target: fakeInput })
    emit('keydown', { key: 'Enter', isComposing: false, preventDefault: () => {} })
    await flush()
    assert.equal(openedId, 't1')
    assert.equal(navFocusCount, 1)
    assert.equal(focusCount, 0, 'navigation command keeps focus on navTarget instead of bouncing to opener')
    assert.equal(doc.activeElement, navTarget)

    ctrl.open()
    const recentStart = fakeList.innerHTML.indexOf('>Recent<')
    const recentBlock = recentStart >= 0 ? fakeList.innerHTML.slice(recentStart, fakeList.innerHTML.indexOf('<div class="cmd-group"', recentStart)) : ''
    assert.ok(!recentBlock.includes('WEB-12'), 'currently open todo is excluded from Recent')
    ctrl.close()
    await flush()
    assert.ok(closedCount >= 4)
  } finally {
    Object.assign(globalThis, {
      document: prevDoc,
      window: prevWin,
      HTMLElement: prevHtmlEl,
      HTMLInputElement: prevInputEl,
      Element: prevEl,
      HTMLDialogElement: prevDialogEl
    })
  }
})
