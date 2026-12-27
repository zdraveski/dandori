// Mod+K Command Palette v3: prefix modes (> actions, @ focus), compact fuzzy match + highlights, open-todo commands, filters/sort, MRU recents, and quick-create.
import { foldText } from '../../fold'
import { isDone, STATUS_NAME, type DueFilter, type Filter, type Priority, type PriorityFilter, type Scope, type Sort, type Status, type Todo } from '../../model'
import type { Project } from '../../projects'
import { TODAY_VIEW, type SavedView } from '../../views'
import { esc } from '../markdown'
import { STATUS_COLOR } from '../view'

export type PaletteGroup = 'Current to-do' | 'Recent' | 'Actions' | 'Views' | 'Focus' | 'To-dos' | 'Create'

export type PaletteItem = {
  id: string
  group: PaletteGroup
  title: string
  subtitle?: string
  shortcut?: string
  keywords?: string
  dotColor?: string
  ref?: string
  done?: boolean
  searchOnly?: boolean
  run: () => void
}

export type PaletteSources = {
  isMac: boolean
  mode: 'panel' | 'board'
  layout: 'list' | 'board'
  appearance: 'light' | 'auto'
  notesEnabled: boolean
  hasConnected: boolean
  queueOn: boolean
  queueHasItems: boolean
  hasActiveFilters?: boolean
  currentSort?: Sort
  selectedTodo?: Todo | null
  todos: readonly Todo[]
  projects: readonly Project[]
  views: readonly SavedView[]
  actions: {
    newTodo: () => void
    createTodo?: (text: string) => void
    search: () => void
    toggleLayout: () => void
    openPage: (page: 'settings' | 'projects' | 'connect' | 'report' | 'calendar' | 'guide') => void
    openKeys: () => void
    toggleTheme: () => void
    refreshFiles: () => void
    toggleQueue: () => void
    openTodo: (id: string) => void
    applyView: (view: SavedView) => void
    pickScope: (scope: Scope | 'follow') => void
    setFilter?: (filter: Filter) => void
    setPriorityFilter?: (priority: PriorityFilter) => void
    setDueFilter?: (due: DueFilter) => void
    clearFilters?: () => void
    setSort?: (sort: Sort) => void
    toggleScratchpad?: () => void
    toggleTodo?: (todo: Todo) => void
    setTodoStatus?: (todo: Todo, status: Status) => void
    setTodoPriority?: (todo: Todo, priority: Priority | null) => void
    copyTodoRef?: (todo: Todo) => void
    copyTodoHandoff?: (todo: Todo) => void
    duplicateTodo?: (todo: Todo) => void
    deleteTodo?: (todo: Todo) => void
  }
}

const GROUP_ORDER: readonly PaletteGroup[] = ['Current to-do', 'Recent', 'Actions', 'Views', 'Focus', 'To-dos', 'Create']
const RECENT_MAX = 5

/** Builds the live list of searchable palette items from current app state. */
export function buildPaletteItems(s: PaletteSources): PaletteItem[] {
  const mod = s.isMac ? '⌘' : 'Ctrl+'
  const items: PaletteItem[] = []

  // Contextual actions for the currently open to-do in Details.
  const open = s.selectedTodo
  if (open) {
    const label = open.ref || open.title
    if (s.actions.toggleTodo) {
      const done = isDone(open)
      items.push({
        id: `cur:toggle:${open.id}`,
        group: 'Current to-do',
        title: done ? `Reopen ${label}` : `Mark ${label} done`,
        subtitle: open.title,
        keywords: `complete finish check status ${open.ref} ${open.title}`,
        run: () => s.actions.toggleTodo?.(open)
      })
    }
    if (open.ref && s.actions.copyTodoRef) {
      items.push({
        id: `cur:ref:${open.id}`,
        group: 'Current to-do',
        title: `Copy ${open.ref} address`,
        subtitle: open.title,
        keywords: `copy id link ref ${open.ref}`,
        run: () => s.actions.copyTodoRef?.(open)
      })
    }
    if (s.actions.copyTodoHandoff) {
      items.push({
        id: `cur:handoff:${open.id}`,
        group: 'Current to-do',
        title: `Copy ${label} for agent`,
        subtitle: 'Handoff prompt + context',
        keywords: `copy prompt agent handoff ${open.ref}`,
        run: () => s.actions.copyTodoHandoff?.(open)
      })
    }
    if (s.actions.duplicateTodo) {
      items.push({
        id: `cur:dup:${open.id}`,
        group: 'Current to-do',
        title: `Duplicate ${label}`,
        subtitle: open.title,
        keywords: `clone copy ${open.ref}`,
        run: () => s.actions.duplicateTodo?.(open)
      })
    }
    if (s.actions.deleteTodo) {
      items.push({
        id: `cur:del:${open.id}`,
        group: 'Current to-do',
        title: `Delete ${label}`,
        subtitle: open.title,
        keywords: `remove trash ${open.ref}`,
        run: () => s.actions.deleteTodo?.(open)
      })
    }
    if (s.actions.setTodoStatus) {
      for (const st of ['doing', 'review', 'ready', 'backlog'] as const) {
        if (open.status === st) continue
        items.push({
          id: `cur:status:${open.id}:${st}`,
          group: 'Current to-do',
          title: `Move ${label} to ${STATUS_NAME[st]}`,
          subtitle: open.title,
          dotColor: STATUS_COLOR[st],
          keywords: `status move column ${st} ${STATUS_NAME[st]} ${open.ref}`,
          searchOnly: true,
          run: () => s.actions.setTodoStatus?.(open, st)
        })
      }
    }
    if (s.actions.setTodoPriority) {
      const prios: readonly { value: Priority | null; name: string }[] = [
        { value: 'high', name: 'High' },
        { value: 'med', name: 'Medium' },
        { value: 'low', name: 'Low' },
        { value: null, name: 'None' }
      ]
      for (const p of prios) {
        if (open.priority === p.value) continue
        items.push({
          id: `cur:prio:${open.id}:${p.value ?? 'none'}`,
          group: 'Current to-do',
          title: `Set ${label} priority: ${p.name}`,
          subtitle: open.title,
          keywords: `priority urgent ${p.name} ${open.ref}`,
          searchOnly: true,
          run: () => s.actions.setTodoPriority?.(open, p.value)
        })
      }
    }
  }

  items.push(
    ...(s.hasActiveFilters && s.actions.clearFilters
      ? [
          {
            id: 'act:clear-filters',
            group: 'Actions' as const,
            title: 'Clear active filters',
            keywords: 'reset filter priority due search',
            run: s.actions.clearFilters
          }
        ]
      : []),
    { id: 'act:new', group: 'Actions', title: 'Add a to-do', shortcut: 'n', keywords: 'create new task composer', run: s.actions.newTodo },
    { id: 'act:search', group: 'Actions', title: 'Search to-dos', shortcut: '/', keywords: 'find filter query', run: s.actions.search },
    {
      id: 'act:layout',
      group: 'Actions',
      title: s.layout === 'board' ? 'Switch to List view' : 'Switch to Board view',
      keywords: 'kanban columns list layout',
      run: s.actions.toggleLayout
    },
    ...(s.queueHasItems
      ? [
          {
            id: 'act:queue',
            group: 'Actions' as const,
            title: s.queueOn ? 'Pause the queue' : 'Start the queue',
            keywords: 'agents run batch worktree',
            run: s.actions.toggleQueue
          }
        ]
      : []),
    ...(s.hasConnected
      ? [
          {
            id: 'act:refresh',
            group: 'Actions' as const,
            title: 'Reload to-dos from connected folders',
            shortcut: `${mod}⇧P`,
            keywords: 'sync files markdown git',
            run: s.actions.refreshFiles
          }
        ]
      : []),
    { id: 'act:report', group: 'Actions', title: 'Standup report', keywords: 'recap done today week tokens', run: () => s.actions.openPage('report') },
    { id: 'act:calendar', group: 'Actions', title: 'Calendar', keywords: 'due dates month schedule', run: () => s.actions.openPage('calendar') },
    { id: 'act:projects', group: 'Actions', title: 'Manage projects', keywords: 'repos folders prefix check command', run: () => s.actions.openPage('projects') },
    { id: 'act:connect', group: 'Actions', title: 'Connect a folder', keywords: 'repo sync markdown files', run: () => s.actions.openPage('connect') },
    { id: 'act:settings', group: 'Actions', title: 'Settings', keywords: 'preferences notifications agents cli', run: () => s.actions.openPage('settings') },
    { id: 'act:guide', group: 'Actions', title: 'Open Guide', keywords: 'help docs instructions cli', run: () => s.actions.openPage('guide') },
    { id: 'act:keys', group: 'Actions', title: 'Keyboard shortcuts', shortcut: '?', keywords: 'hotkeys keys help kbd', run: s.actions.openKeys },
    {
      id: 'act:theme',
      group: 'Actions',
      title: s.appearance === 'light' ? 'Theme: Match Orca' : 'Theme: Light',
      keywords: 'dark light appearance colour color',
      run: s.actions.toggleTheme
    }
  )

  if (s.mode === 'panel' && s.notesEnabled && s.actions.toggleScratchpad) {
    items.push({
      id: 'act:scratchpad',
      group: 'Actions',
      title: 'Toggle Scratchpad pane',
      keywords: 'notes markdown pane',
      run: s.actions.toggleScratchpad
    })
  }

  // Keyboard-first filter, tab, and sort jumps (searchable via plain query or `>` prefix).
  if (s.actions.setFilter) {
    const tabs: readonly { id: Filter; name: string; kw: string }[] = [
      { id: 'active', name: 'Tab: Active', kw: 'filter tab open doing ready review' },
      { id: 'needs', name: 'Tab: Needs you', kw: 'filter tab review attention waiting agent' },
      { id: 'waiting', name: 'Tab: Waiting', kw: 'filter tab blocked snoozed' },
      { id: 'backlog', name: 'Tab: Backlog', kw: 'filter tab later icebox' },
      { id: 'done', name: 'Tab: Done', kw: 'filter tab completed finished' },
      { id: 'all', name: 'Tab: All', kw: 'filter tab everything' }
    ]
    for (const tab of tabs) {
      items.push({
        id: `act:tab:${tab.id}`,
        group: 'Actions',
        title: tab.name,
        keywords: tab.kw,
        searchOnly: true,
        run: () => s.actions.setFilter?.(tab.id)
      })
    }
  }
  if (s.actions.setPriorityFilter) {
    items.push(
      { id: 'act:prio:high', group: 'Actions', title: 'Filter: High priority', keywords: 'filter priority urgent high', searchOnly: true, run: () => s.actions.setPriorityFilter?.('high') },
      { id: 'act:prio:med', group: 'Actions', title: 'Filter: Medium priority', keywords: 'filter priority medium med', searchOnly: true, run: () => s.actions.setPriorityFilter?.('med') }
    )
  }
  if (s.actions.setDueFilter) {
    items.push(
      { id: 'act:due:overdue', group: 'Actions', title: 'Filter: Overdue', keywords: 'filter due late past', searchOnly: true, run: () => s.actions.setDueFilter?.('overdue') },
      { id: 'act:due:today', group: 'Actions', title: 'Filter: Due today', keywords: 'filter due today schedule', searchOnly: true, run: () => s.actions.setDueFilter?.('today') },
      { id: 'act:due:week', group: 'Actions', title: 'Filter: Due this week', keywords: 'filter due week upcoming', searchOnly: true, run: () => s.actions.setDueFilter?.('week') }
    )
  }
  if (s.actions.setSort) {
    const sorts: readonly { id: Sort; name: string; kw: string }[] = [
      { id: 'manual', name: 'Sort: Manual order', kw: 'order drag custom' },
      { id: 'priority', name: 'Sort: Priority', kw: 'order high urgent' },
      { id: 'due', name: 'Sort: Due date', kw: 'order deadline schedule' },
      { id: 'newest', name: 'Sort: Newest', kw: 'order recent created' },
      { id: 'oldest', name: 'Sort: Oldest', kw: 'order first created' }
    ]
    for (const sort of sorts) {
      if (s.currentSort === sort.id) continue
      items.push({
        id: `act:sort:${sort.id}`,
        group: 'Actions',
        title: sort.name,
        keywords: sort.kw,
        searchOnly: true,
        run: () => s.actions.setSort?.(sort.id)
      })
    }
  }

  for (const view of [TODAY_VIEW, ...s.views]) {
    items.push({
      id: `view:${view.id}`,
      group: 'Views',
      title: view.name,
      subtitle: 'Saved view',
      keywords: `view filter ${view.query}`,
      run: () => s.actions.applyView(view)
    })
  }

  items.push(
    { id: 'scope:all', group: 'Focus', title: 'All work', subtitle: 'Focus', keywords: 'scope all projects', run: () => s.actions.pickScope('all') },
    { id: 'scope:follow', group: 'Focus', title: 'Follow workspace', subtitle: 'Focus', keywords: 'scope auto workspace repo', run: () => s.actions.pickScope('follow') },
    { id: 'scope:none', group: 'Focus', title: 'No project', subtitle: 'Focus', keywords: 'scope unassigned none', run: () => s.actions.pickScope('none') }
  )

  for (const p of s.projects) {
    items.push({
      id: `scope:project:${p.name}`,
      group: 'Focus',
      title: p.name,
      subtitle: p.repo ? `Project · ${p.repo}` : 'Project',
      dotColor: p.color,
      keywords: `project scope focus ${p.repo ?? ''}`,
      run: () => s.actions.pickScope(`project:${p.name}`)
    })
  }

  // Open to-dos first (most recently updated), then Done.
  const ordered = [...s.todos].sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || b.updatedAt - a.updatedAt)
  for (const t of ordered) {
    const parts = [STATUS_NAME[t.status]]
    if (t.project) parts.push(t.project)
    if (t.tags.length) parts.push(t.tags.map((g) => `#${g}`).join(' '))
    items.push({
      id: `todo:${t.id}`,
      group: 'To-dos',
      title: t.title,
      ref: t.ref || undefined,
      subtitle: parts.join(' · '),
      dotColor: STATUS_COLOR[t.status],
      done: isDone(t),
      keywords: `${t.ref} ${t.project ?? ''} ${t.tags.join(' ')} ${STATUS_NAME[t.status]}`,
      run: () => s.actions.openTodo(t.id)
    })
  }

  return items
}

/** Subsequence fuzzy match on folded text; returns matched char indices or null. Prefers compact runs and word boundaries. */
function fuzzyMatch(text: string, needle: string): { score: number; indices: number[] } | null {
  const n = needle.length
  if (!n || n > text.length) return null
  // First check exact contiguous substring (best match for highlighting).
  const sub = text.indexOf(needle)
  if (sub >= 0) {
    const indices = Array.from({ length: n }, (_, k) => sub + k)
    const boundary = sub === 0 || /[\s\-_/:.]/.test(text[sub - 1]!)
    return { score: boundary ? 52 : 38, indices }
  }
  // Backward O(|text|) pass rejects non-matches and records the latest valid index for every query char so jumps never overshoot.
  const lastPos = new Int32Array(n)
  let tail = text.length - 1
  for (let i = n - 1; i >= 0; i--) {
    const hit = text.lastIndexOf(needle[i]!, tail)
    if (hit < 0) return null
    lastPos[i] = hit
    tail = hit - 1
  }
  const isBoundary = (idx: number): boolean => idx === 0 || /[\s\-_/:.]/.test(text[idx - 1]!)
  // Collect bounded candidate start positions <= lastPos[0]: first hit, up to 10 word-boundary hits, and lastPos[0].
  const starts: number[] = []
  const maxStart = lastPos[0]!
  const firstStart = text.indexOf(needle[0]!)
  if (firstStart >= 0 && firstStart <= maxStart) starts.push(firstStart)
  for (let s = text.indexOf(needle[0]!, firstStart + 1); s >= 0 && s <= maxStart && starts.length < 11; s = text.indexOf(needle[0]!, s + 1)) {
    if (isBoundary(s)) starts.push(s)
  }
  if (starts[starts.length - 1] !== maxStart) starts.push(maxStart)

  let best: { score: number; indices: number[] } | null = null
  for (const start of starts) {
    const indices = [start]
    let pos = start + 1
    let bonus = isBoundary(start) ? 5 : 0
    for (let i = 1; i < n; i++) {
      const ch = needle[i]!
      const limit = lastPos[i]!
      const found = text.indexOf(ch, pos)
      if (found < 0 || found > limit) break
      let pick = found
      if (found !== pos && !isBoundary(found)) {
        for (let hops = 0, j = text.indexOf(ch, found + 1); j >= 0 && j <= limit && hops < 8; j = text.indexOf(ch, j + 1), hops++) {
          if (isBoundary(j)) {
            pick = j
            break
          }
        }
      }
      if (pick === indices[indices.length - 1]! + 1) bonus += 5
      if (isBoundary(pick)) bonus += 4
      indices.push(pick)
      pos = pick + 1
    }
    if (indices.length !== n) continue
    const span = indices[n - 1]! - indices[0]! + 1
    if (n >= 2 && span > n * 6 && bonus < n * 2) continue
    const compactness = Math.max(0, 8 - Math.floor((span - n) / 2))
    const score = 16 + Math.min(18, bonus) + compactness
    if (!best || score > best.score) best = { score, indices }
  }
  return best
}

/** Scores `item` against folded whitespace-separated search terms; -1 when any term misses. */
function scoreItem(item: PaletteItem, terms: readonly string[]): number {
  const title = foldText(item.title)
  const ref = foldText(item.ref ?? '')
  const hay = foldText(`${item.ref ?? ''} ${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''} ${item.group}`)
  let score = 0
  for (const term of terms) {
    if (ref && ref === term) {
      score += 120
      continue
    }
    if (title === term) {
      score += 100
      continue
    }
    if (ref && ref.startsWith(term)) {
      score += 80
      continue
    }
    if (title.startsWith(term)) {
      score += 60
      continue
    }
    const fuzzy = fuzzyMatch(title, term)
    if (fuzzy) {
      score += fuzzy.score
      continue
    }
    if (hay.includes(term)) {
      score += 15
      continue
    }
    return -1
  }
  // Contextual open-todo and action items rise gently on ties; done to-dos sit below open ones.
  if (item.group === 'Current to-do') score += 6
  if (item.group === 'Actions') score += 4
  if (item.done) score -= 10
  return score
}

/** Parses optional leading prefix mode (`>` actions only, `@` focus/projects only). */
export function parsePaletteQuery(raw: string): { mode: 'all' | 'actions' | 'focus'; text: string } {
  const trimmed = raw.trim()
  if (trimmed.startsWith('>')) return { mode: 'actions', text: trimmed.slice(1).trim() }
  if (trimmed.startsWith('@')) return { mode: 'focus', text: trimmed.slice(1).trim() }
  return { mode: 'all', text: trimmed }
}

/** Highlights matched characters of `text` safely using `<mark class="cmd-hi">`. */
export function highlightText(text: string, query: string): string {
  const { text: clean } = parsePaletteQuery(query)
  const terms = foldText(clean).trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return esc(text)
  const folded = foldText(text)
  // Guard: if unicode folding changed character count (rare ligature), fall back cleanly to plain escaped text.
  if (folded.length !== text.length) return esc(text)
  const mark = new Uint8Array(text.length)
  for (const term of terms) {
    const hit = fuzzyMatch(folded, term)
    if (!hit) continue
    for (const idx of hit.indices) mark[idx] = 1
  }
  let out = ''
  let i = 0
  while (i < text.length) {
    if (!mark[i]) {
      let j = i + 1
      while (j < text.length && !mark[j]) j++
      out += esc(text.slice(i, j))
      i = j
    } else {
      let j = i + 1
      while (j < text.length && mark[j]) j++
      out += `<mark class="cmd-hi">${esc(text.slice(i, j))}</mark>`
      i = j
    }
  }
  return out
}

/** Filters and ranks palette items, optionally including recent MRU picks (empty query) and quick-create (non-empty query). */
export function rankPaletteItems(
  items: readonly PaletteItem[],
  query: string,
  limit = 40,
  recentIds: readonly string[] = [],
  onCreate?: (text: string) => void
): PaletteItem[] {
  const parsed = parsePaletteQuery(query)
  const pool =
    parsed.mode === 'actions'
      ? items.filter((i) => i.group === 'Current to-do' || i.group === 'Actions')
      : parsed.mode === 'focus'
        ? items.filter((i) => i.group === 'Focus')
        : items
  const terms = foldText(parsed.text).split(/\s+/).filter(Boolean)
  if (!terms.length) {
    if (parsed.mode === 'actions') return pool.slice(0, limit)
    if (parsed.mode === 'focus') return pool.slice(0, limit)
    const out: PaletteItem[] = []
    const used = new Set<string>()
    // 1. Primary contextual current-todo actions first when details are open.
    for (const item of pool) {
      if (item.group !== 'Current to-do' || item.searchOnly) continue
      out.push(item)
      used.add(item.id)
    }
    // 2. Top 3 recent jumps from this session.
    let recents = 0
    for (const id of recentIds) {
      if (recents >= 3) break
      const found = pool.find((i) => i.id === id && !used.has(i.id))
      if (!found) continue
      out.push({ ...found, group: 'Recent' })
      used.add(found.id)
      recents++
    }
    // 3. Key actions, saved views, and top open to-dos cleanly grouped.
    const actions = pool.filter((i) => i.group === 'Actions' && !i.searchOnly && !used.has(i.id)).slice(0, 8)
    const views = pool.filter((i) => i.group === 'Views' && !used.has(i.id)).slice(0, 4)
    const todos = pool.filter((i) => i.group === 'To-dos' && !i.done && !used.has(i.id)).slice(0, 10)
    return [...out, ...actions, ...views, ...todos]
  }

  const scored = pool
    .map((item, idx) => ({ item, idx, score: scoreItem(item, terms) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score || GROUP_ORDER.indexOf(a.item.group) - GROUP_ORDER.indexOf(b.item.group) || a.idx - b.idx)
    .slice(0, limit)

  // Order groups by each group's top match score so Enter always activates the highest-ranked hit.
  const groupBest = new Map<PaletteGroup, number>()
  for (const entry of scored) {
    if (!groupBest.has(entry.item.group)) groupBest.set(entry.item.group, entry.score)
  }
  const orderedGroups = [...groupBest.keys()].sort(
    (a, b) => (groupBest.get(b) ?? 0) - (groupBest.get(a) ?? 0) || GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b)
  )
  const out: PaletteItem[] = []
  for (const group of orderedGroups) {
    for (const entry of scored) if (entry.item.group === group) out.push(entry.item)
  }

  // Quick-create option: only in default mode (not > actions or @ focus), auto-selected when nothing matches.
  if (onCreate && parsed.mode === 'all' && parsed.text.length >= 2) {
    out.push({
      id: `create:${parsed.text}`,
      group: 'Create',
      title: `Create to-do: “${parsed.text}”`,
      subtitle: 'Supports #tag !high +project due:today',
      run: () => onCreate(parsed.text)
    })
  }

  return out
}

export function paletteResultsHtml(items: readonly PaletteItem[], active: number, query: string): string {
  if (!items.length) {
    return `<p class="cmd-empty">Nothing matches “${esc(query.trim())}”.</p>`
  }
  let lastGroup: PaletteGroup | null = null
  return items
    .map((item, i) => {
      const head = item.group !== lastGroup ? `<div class="cmd-group" role="presentation">${esc(item.group)}</div>` : ''
      lastGroup = item.group
      const dot = item.dotColor ? `<span class="cmd-dot" data-color="${esc(item.dotColor)}" aria-hidden="true"></span>` : ''
      const ref = item.ref ? `<span class="cmd-ref">${highlightText(item.ref, query)}</span>` : ''
      const label = item.group === 'Create' ? esc(item.title) : highlightText(item.title, query)
      const sub = item.subtitle ? `<span class="cmd-sub">${esc(item.subtitle)}</span>` : ''
      const key = item.shortcut ? `<kbd class="cmd-key">${esc(item.shortcut)}</kbd>` : ''
      const sel = i === active
      return `${head}<button class="cmd-item${sel ? ' is-active' : ''}${item.done ? ' is-done' : ''}" id="cmd-opt-${i}" type="button" role="option" aria-selected="${sel}" data-cmd-idx="${i}">${dot}<span class="cmd-main"><span class="cmd-title">${ref}<span class="cmd-label">${label}</span></span>${sub}</span>${key}</button>`
    })
    .join('')
}

export type CommandPaletteController = {
  open: (fromMenu?: string | null) => void
  close: () => void
  isOpen: () => boolean
}

export function createCommandPalette(
  dialog: HTMLDialogElement | null,
  getSources: () => PaletteSources,
  focusTrigger: (menu: string) => void
): CommandPaletteController {
  let allItems: PaletteItem[] = []
  let shown: PaletteItem[] = []
  let recentIds: string[] = []
  let openTodoId: string | null = null
  let createTodoFn: ((text: string) => void) | undefined
  let active = 0
  let query = ''
  let opener: HTMLElement | null = null
  let openerMenu: string | null = null
  let wired = false

  function renderList(): void {
    if (!dialog) return
    const list = dialog.querySelector<HTMLElement>('#cmd-list')
    const input = dialog.querySelector<HTMLInputElement>('#cmd-input')
    if (!list || !input) return
    const recents = openTodoId ? recentIds.filter((id) => id !== `todo:${openTodoId}`) : recentIds
    shown = rankPaletteItems(allItems, query, 40, recents, createTodoFn)
    active = shown.length ? Math.min(Math.max(active, 0), shown.length - 1) : -1
    list.innerHTML = paletteResultsHtml(shown, active, query)
    if (active >= 0) input.setAttribute('aria-activedescendant', `cmd-opt-${active}`)
    else input.removeAttribute('aria-activedescendant')
    list.querySelector<HTMLElement>('.cmd-item.is-active')?.scrollIntoView({ block: 'nearest' })
  }

  function setActive(next: number, scroll = true): void {
    if (!dialog || !shown.length) return
    const list = dialog.querySelector<HTMLElement>('#cmd-list')
    const input = dialog.querySelector<HTMLInputElement>('#cmd-input')
    if (!list || !input) return
    const clamped = Math.min(Math.max(next, 0), shown.length - 1)
    if (clamped === active) return
    const prevEl = active >= 0 ? list.querySelector<HTMLElement>(`#cmd-opt-${active}`) : null
    if (prevEl) {
      prevEl.classList.remove('is-active')
      prevEl.setAttribute('aria-selected', 'false')
    }
    active = clamped
    const nextEl = list.querySelector<HTMLElement>(`#cmd-opt-${active}`)
    if (nextEl) {
      nextEl.classList.add('is-active')
      nextEl.setAttribute('aria-selected', 'true')
      if (scroll) nextEl.scrollIntoView({ block: 'nearest' })
    }
    input.setAttribute('aria-activedescendant', `cmd-opt-${active}`)
  }

  function recordRecent(item: PaletteItem): void {
    if (item.group === 'Create' || item.group === 'Current to-do') return
    recentIds = [item.id, ...recentIds.filter((id) => id !== item.id)].slice(0, RECENT_MAX)
  }

  function runAt(index: number): void {
    const picked = shown[index]
    if (!picked || !dialog) return
    recordRecent(picked)
    dialog.returnValue = 'ran'
    dialog.close()
    picked.run()
  }

  function wire(): void {
    if (wired || !dialog) return
    wired = true
    dialog.addEventListener('input', (event) => {
      if (!(event.target instanceof HTMLInputElement) || event.target.id !== 'cmd-input') return
      query = event.target.value
      active = 0
      renderList()
    })
    dialog.addEventListener('keydown', (event) => {
      if (event.isComposing) return
      if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) {
        if (!shown.length) return
        event.preventDefault()
        setActive((active + 1) % shown.length)
      } else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) {
        if (!shown.length) return
        event.preventDefault()
        setActive((active - 1 + shown.length) % shown.length)
      } else if (event.key === 'Enter') {
        if (active < 0 || !shown[active]) return
        event.preventDefault()
        runAt(active)
      }
    })
    dialog.addEventListener('mousemove', (event) => {
      const btn = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-cmd-idx]') : null
      if (!btn) return
      const idx = Number(btn.dataset.cmdIdx)
      if (Number.isInteger(idx) && idx !== active) setActive(idx, false)
    })
    dialog.addEventListener('click', (event) => {
      const btn = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-cmd-idx]') : null
      if (btn) {
        const idx = Number(btn.dataset.cmdIdx)
        if (Number.isInteger(idx)) runAt(idx)
      }
    })
    // Light-dismiss fallback for browsers without native <dialog closedby="any">; avoids closing when drag-selecting text out of #cmd-input.
    if (typeof HTMLDialogElement === 'undefined' || !('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent): boolean => {
        const r = dialog.getBoundingClientRect()
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
      }
      let pressedPointer: number | null = null
      dialog.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.isPrimary === false) return
        pressedPointer = outside(e) ? e.pointerId : null
      })
      dialog.addEventListener('pointerup', (e) => {
        const matched = pressedPointer !== null && e.pointerId === pressedPointer
        if (matched) pressedPointer = null
        if (matched && outside(e)) dialog.close()
      })
      dialog.addEventListener('pointercancel', (e) => {
        if (e.pointerId === pressedPointer) pressedPointer = null
      })
      dialog.addEventListener('close', () => {
        pressedPointer = null
      })
      window.addEventListener('blur', () => {
        pressedPointer = null
      })
    }
    dialog.addEventListener('close', () => {
      const ran = dialog.returnValue === 'ran'
      dialog.returnValue = ''
      const activeEl = document.activeElement
      if (ran && activeEl && activeEl !== document.body && activeEl !== document.documentElement) return
      if (opener?.isConnected) opener.focus()
      else if (openerMenu) focusTrigger(openerMenu)
    })
  }

  return {
    isOpen: () => Boolean(dialog?.open),
    close: () => {
      if (dialog?.open) dialog.close()
    },
    open: (fromMenu = null) => {
      if (!dialog || typeof dialog.showModal !== 'function') return
      if (dialog.open) return dialog.close()
      wire()
      const el = document.activeElement
      opener = el instanceof HTMLElement && el !== document.body && el !== document.documentElement ? el : null
      openerMenu = fromMenu ?? opener?.closest<HTMLElement>('.menu[data-menu]')?.dataset.menu ?? null
      const sources = getSources()
      allItems = buildPaletteItems(sources)
      openTodoId = sources.selectedTodo?.id ?? null
      createTodoFn = sources.actions.createTodo
      query = ''
      active = 0
      const mod = sources.isMac ? '⌘K' : 'Ctrl+K'
      dialog.innerHTML = `<div class="cmd-shell">
  <div class="cmd-head">
    <input id="cmd-input" class="cmd-input" type="text" autocomplete="off" spellcheck="false" placeholder="Jump to a to-do, action, view, or type to create…" aria-label="Command palette" role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-autocomplete="list" />
    <kbd class="cmd-badge" aria-hidden="true">${esc(mod)}</kbd>
  </div>
  <div id="cmd-list" class="cmd-list" role="listbox" aria-label="Results"></div>
  <div class="cmd-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>Enter</kbd> run</span><span><kbd>&gt;</kbd> actions</span><span><kbd>@</kbd> focus</span><span><kbd>Esc</kbd> close</span></div>
</div>`
      dialog.returnValue = ''
      renderList()
      dialog.showModal()
      dialog.querySelector<HTMLInputElement>('#cmd-input')?.focus()
    }
  }
}
