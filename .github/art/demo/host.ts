// A stand-in for Orca's frame API with neutral demo data; the page's hash picks the theme and the stored view state.
import * as notesModel from '../../../src/notes'
import type { Note, NotesUi } from '../../../src/notes'
import type { Project } from '../../../src/projects'
import { addTodo, type Status, type Todo } from '../../../src/model'
import { fileView, serializeTodo } from '../../../src/todofile'

type Seed = { theme?: 'light' | 'dark'; ui?: Record<string, unknown>; notesUi?: Partial<NotesUi>; offers?: boolean; live?: boolean; agents?: boolean; story?: boolean; hold?: string[]; gone?: string[]; limited?: number }
const seed: Seed = location.hash.length > 1 ? JSON.parse(decodeURIComponent(location.hash.slice(1))) : {}
document.documentElement.classList.add(seed.theme === 'dark' ? 'dark' : 'light')

const now = Date.now()
const min = 60_000
const day = 24 * 60 * min

const ymd = (offset: number): string => {
  const d = new Date(now + offset * day)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

let order = 0
function todo(ref: string, title: string, status: Todo['status'], fields: Partial<Todo> = {}): Todo {
  const createdAt = now - (12 - order) * day
  return {
    id: ref.toLowerCase(),
    ref,
    title,
    status,
    priority: null,
    tags: [],
    description: '',
    notes: '',
    links: [],
    sessions: [],
    project: { WEB: 'Web', API: 'API', DOC: 'Docs' }[ref.split('-')[0]] ?? null,
    parentId: null,
    order: order++,
    createdAt,
    updatedAt: createdAt,
    doneAt: status === 'done' ? createdAt + day : null,
    ...fields
  }
}

const todos: Todo[] = [
  todo('WEB-1', 'Work around router.push after Back', 'backlog', { priority: 'high', tags: ['bug'], links: ['https://github.com/vercel/next.js/issues/102645'] }),
  todo('WEB-2', 'Ship dark mode', 'doing', {
    priority: 'high',
    tags: ['ui'],
    description: 'Follow the Orca theme in every view.\n\n- [x] Check contrast in light mode\n- [ ] Screenshot both themes',
    notes: 'Contrast holds in light mode; dark still to check.',
    sessions: [{ workspaceId: 'ws-web', workspace: 'web', branch: 'feat/login', agent: 'claude', terminalId: 'term-claude', sessionId: 'session-claude', state: 'working', at: now - 4 * min }]
  }),
  todo('WEB-3', 'Fix flaky tests', 'ready', { priority: 'med', tags: ['ci'], due: ymd(0), links: ['https://github.com/tailwindlabs/tailwindcss/pull/20752'] }),
  todo('WEB-4', 'Set up preview deploys', 'done', { tags: ['ci'], doneAt: now - 2 * 60 * min, doneBy: 'Claude' }),
  todo('API-1', 'Rate-limit public endpoints', 'review', { priority: 'med', tags: ['security'] }),
  todo('API-2', 'Pin Vitest until the spy fix lands', 'ready', { priority: 'low', tags: ['ci'], due: ymd(-1), links: ['https://github.com/vitest-dev/vitest/issues/12188'] }),
  todo('API-3', 'Retry webhooks with backoff', 'doing', {
    priority: 'med',
    tags: ['backend'],
    sessions: [{ workspaceId: 'ws-api', workspace: 'api', branch: 'feat/webhook-retry', agent: 'codex', terminalId: 'term-codex', sessionId: 'session-codex', state: 'working', at: now - 34 * min }]
  }),
  todo('API-4', 'Migrate to Postgres 17', 'done', { tags: ['backend'], doneAt: now - day, doneBy: 'Codex' }),
  todo('DOC-1', 'Write the getting-started guide', 'ready', { priority: 'med', tags: ['docs'] }),
  todo('DOC-2', 'Add search to the docs', 'backlog', { tags: ['docs'] }),
  todo('WEB-5', 'Theme tokens', 'done', { tags: ['ui'], parentId: 'web-2', createdAt: now - 6 * day, doneAt: now - 2 * day, doneBy: 'Claude' }),
  todo('WEB-6', 'Board and cards', 'done', { tags: ['ui'], parentId: 'web-2', createdAt: now - 5 * day, doneAt: now - day - 3 * 60 * min }),
  todo('WEB-7', 'Details drawer', 'doing', {
    tags: ['ui'],
    parentId: 'web-2',
    createdAt: now - 4 * day,
    sessions: [{ workspaceId: 'ws-web', workspace: 'web', branch: 'feat/login', agent: 'claude', terminalId: 'term-claude', sessionId: 'session-claude', state: 'working', at: now - 2 * min }]
  })
]

if (seed.answered) {
  todos.find((t) => t.id === 'api-1')!.sessions = [{ workspaceId: 'ws-api', workspace: 'api', branch: 'feat/rate-limit', agent: 'claude', terminalId: 'term-claude', sessionId: 'session-claude', state: 'done', at: now - 3 * 60 * min }]
}

// The README's story pictures: one agent that needs you, one review with a question, two to-dos done today.
if (seed.story) {
  const byId = (id: string) => todos.find((t) => t.id === id) as Todo
  byId('api-3').sessions[0].state = 'blocked'
  byId('api-1').notes = 'Needs you: confirm the limit per API key'
  byId('api-4').doneAt = now - 3 * 60 * min
  byId('api-4').updatedAt = now - 3 * 60 * min
}

const projects: Project[] = [
  { name: 'Web', color: 'teal', repo: 'acme/web', folder: 'agent/todos', createdAt: now - 30 * day },
  { name: 'API', color: 'yellow', repo: 'acme/api', folder: '.dandori/todos', createdAt: now - 30 * day },
  { name: 'Docs', color: 'green', repo: null, folder: null, createdAt: now - 30 * day },
  { name: 'Mobile', color: 'blue', repo: null, folder: null, createdAt: now - 2 * day }
]

const note = (id: string, title: string, body: string, ago: number, pinned?: true): Note => ({ id, title, body, source: null, createdAt: now - ago, updatedAt: now - ago, ...(pinned && { pinned }) })
const notes: Note[] = [
  note('release', 'Release checklist', '# Release checklist\n\n- [x] Bump the version\n- [x] Update the changelog\n- [ ] Tag the release\n\n```sh\ngit tag v1.2.0 && git push --tags\n```', 2 * 60 * min, true),
  note('api-ideas', 'API ideas', '# API ideas\n\n- Cursor pagination for list endpoints\n- ETags on reads', day),
  note('meeting', 'Meeting notes', '# Meeting notes\n\n- Docs search before the next release', day + 3 * 60 * min)
]

const storage: Record<string, unknown> = {
  todos,
  projects,
  notes,
  tagColors: {},
  // The queue (only where a scene asks): two agents at work, two to-dos waiting for a slot.
  queue: !seed.agents ? null : {
    on: true,
    why: null,
    limit: 2,
    started: 2,
    items: [
      { id: 'api-2', agent: 'codex' },
      { id: 'doc-1', agent: 'claude' }
    ],
    active: [
      { id: 'web-7', agent: 'claude', workspaceId: 'ws-web', terminalId: 'term-claude', since: now - 2 * min, worked: true, quiet: null },
      { id: 'api-3', agent: 'codex', workspaceId: 'ws-api', terminalId: 'term-codex', since: now - 9 * min, worked: true, quiet: null }
    ],
    after: []
  },
  refs: { prefixes: { web: 'WEB', api: 'API', docs: 'DOC', mobile: 'MOB' }, next: { WEB: 8, API: 3, DOC: 2 } },
  'folders.status': {
    web: {
      state: 'ok',
      files: 9,
      problems: seed.story
        ? []
        : seed.live
        ? [
            { file: 'todo-list.md', error: 'looks like a to-do but is not read; write `- [ ] ` (or `- [x] `) then the title', level: 'error', line: 12, ref: 'WEB-8' },
            { file: 'todo-list.md', error: '`!urgent` is not a priority; priority is !high, !med or !low', level: 'warning', line: 7, ref: 'WEB-3' }
          ]
        : [
            { file: 'TODO.md', error: 'holds 7 tasks; add "dandori: list" to its front matter to read it as a list, or split it into files', tasks: 7 },
            { file: 'old-plan.md', error: 'missing frontmatter: add a --- block with a title' },
            { file: 'notes/ideas.md', error: 'unknown status "someday": use backlog, ready, doing, review or done' }
          ],
      at: now - 5 * min
    },
    api: { state: 'ok', files: 4, problems: [], at: now - 5 * min }
  },
  ...(seed.live && {
    'folders.conflicts': {
      'web-3': {
        file: '/Users/demo/code/web/agent/todos/todo-list.md#WEB-3',
        mine: { id: 'web-3', ref: 'WEB-3', parent: null, title: 'Fix flaky tests', status: 'doing', priority: 'high', tags: ['ci'], links: [], description: '', notes: '', createdAt: now - 3 * day, updatedAt: now - min, doneAt: null },
        fields: ['status', 'priority'],
        at: now - min
      }
    }
  }),
  ui: { filter: 'active', appearance: 'auto', scope: 'all', layout: 'list', tabLayout: 'board', agent: 'claude', ...seed.ui },
  notesUi: { split: 0.24, collapsed: true, selected: null, ...seed.notesUi }
}
const settings: Record<string, unknown> = { 'notes.enabled': true, 'notifications.enabled': true, 'reports.enabled': true, 'reports.tick': true, 'cli.enabled': false }

const requests: Record<string, unknown> = {
  'data.export': { path: 'C:\\Users\\you\\.dandori\\exports\\dandori-export-20261219-153000-123-ab12.json', counts: { todos: 182, notes: 4, projects: 3 } },
  'data.exports': { latest: 'C:\\Users\\you\\.dandori\\exports\\dandori-export-20261219-153000-123-ab12.json' },
  'data.restore': { added: { todos: 2, notes: 1, projects: 0, views: 0, templates: 0, colors: 0 }, already: { todos: 180, notes: 3, projects: 3, views: 1, templates: 0, colors: 5 }, notes: ['1 to-do got a new address: the old one was in use here.'] },
  'workspaces.list': {
    workspaces: [
      { id: 'ws-web', name: 'web', branch: 'feat/login', project: 'acme/web' },
      { id: 'ws-api', name: 'api', branch: 'main', project: 'acme/api' },
      { id: 'ws-docs', name: 'docs', branch: 'main', project: 'acme/docs' }
    ],
    focused: 'ws-web'
  },
  'sessions.recent': [],
  'agents.running': [
    { terminalId: 'term-claude', agent: 'claude', title: 'Ship dark mode', state: 'working', workspace: 'web', branch: 'feat/login' },
    { terminalId: 'term-codex', agent: 'codex', title: 'Retry webhooks', state: 'working', workspace: 'api', branch: 'feat/webhook-retry' }
  ],
  // Working times for Agents now, and one agent that is on no to-do.
  'agents.live': {
    terminals: ['term-claude', 'term-codex', 'term-free'].filter((id) => !seed.gone?.includes(id)),
    failed: [],
    working: { 'term-claude': now - 12 * min, 'term-codex': now - 34 * min },
    agents: seed.story ? [] : [{ terminalId: 'term-free', sessionId: null, agent: 'claude', title: 'Update the API reference', state: 'working', workspaceId: 'ws-docs', workspace: 'docs', branch: 'main', repo: 'acme/docs', since: now - 6 * min }]
  },
  // A blocked agent's line reads "asks to run <tool>".
  'agents.tools': { 'term-claude': 'Edit src/theme.ts', 'term-codex': seed.story ? 'npm test' : 'Run npm test' }
}

const info = (name: string) => {
  const p = (storage.projects as Project[]).find((r) => r.name.toLowerCase() === name.toLowerCase())
  return p && { ...p, open: 0, total: 0, sync: null }
}
// What connecting Web reads: 12 to-dos, a checklist that can be read as a list, and 2 files to convert.
const read = {
  added: 12,
  updated: 0,
  removed: 0,
  errors: [
    { file: 'TODO.md', error: 'holds 7 tasks; add "dandori: list" to its front matter to read it as a list, or split it into files', tasks: 7 },
    ...['docs/plan.md', 'notes/ideas.md'].map((file) => ({ file, error: 'missing frontmatter: add a --- block with a title' }))
  ]
}
// Repos declaring their folder in .dandori/config.json, until connected or dismissed; only scenes that ask show them.
let offers = seed.offers === true ? [
  { repo: 'acme/api', folder: 'agent/todos', project: 'API', source: 'config' },
  { repo: 'acme/docs', folder: 'agent/todos', project: 'Docs', source: 'config' }
] : []
let defaultFolder: string | null = 'agent/todos'
// The panel redraws from storage when the worker writes it, so the demo's add tells its listeners.
const watchers: ((change: { key: string }) => void)[] = []

const replies: Record<string, (input: Record<string, unknown>) => unknown> = {
  'todos.activity': () => ({ entries: [{ at: Date.now() - 3 * 60 * 60 * 1000, what: 'Created' }, { at: Date.now() - 60 * 60 * 1000, what: 'Done', by: 'Claude' }], estimate: 60, spent: 80 * 60_000 }),
  'effort.all': () => ({}),
  'notify.test': () => ({ supported: true, delivered: true }),
  'todos.evidence': () => null,
  'todos.estimate': ({ estimate }) => {
    if (estimate === 'soon') throw new Error('Write a time such as 45m, 2h, 1h30m or 1d; at most 40 days')
    return { estimate: 120 }
  },
  'todos.attach': ({ part, parts }) => (part === (parts as number) - 1 ? { path: '/.dandori/images/WEB-2-20261220-pasted.png' } : {}),
  'todos.image': () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 800
    const draw = canvas.getContext('2d')!
    draw.fillStyle = '#4682b4'
    draw.fillRect(0, 0, 1600, 800)
    return { type: 'image/png', parts: 1, data: canvas.toDataURL().split(',')[1] }
  },
  'todos.openImage': () => ({ opened: true }),
  // Quick add as the worker does it: the plugin's own parser, and the project's next address.
  'todos.add': ({ text, status }) => {
    const list = storage.todos as Todo[]
    const added = addTodo(list, String(text), now, 'web-8', null, status as Status)
    if (!added) return null
    storage.todos = [...list, { ...added, ref: 'WEB-8' }]
    setTimeout(() => watchers.forEach((w) => w({ key: 'todos' })))
    return added
  },
  'projects.folders': async () => {
    await new Promise((r) => setTimeout(r, 1500))
    return {
      repo: 'acme/web',
      root: '/Users/demo/code/web',
      suggestions: [
        { path: 'agent/todos', files: 4, todos: 12, own: 12, convert: 0, lists: 1 },
        { path: 'todo', files: 1, todos: 12, own: 0, convert: 0, lists: 1 },
        { path: 'docs/tasks', files: 8, todos: 5, own: 0, convert: 3 },
        { path: '.dandori/todos', files: 0, todos: 0, own: 0, convert: 0 }
      ],
      truncated: false
    }
  },
  'projects.connect': ({ name }) => ({ project: info(String(name)), read, written: 0 }),
  'projects.setup': ({ name }) => ({ project: info(String(name)), read, written: 0, sent: true }),
  'todos.openFile': () => ({ opened: true }),
  'todos.stopSession': ({ id, key }) => {
    const list = (storage.todos as Todo[]).map((t) => (t.id === id ? { ...t, sessions: t.sessions.filter((s) => s.terminalId !== key) } : t))
    storage.todos = list
    setTimeout(() => changed('todos'))
    return list.find((t) => t.id === id)
  },
  // To-dos in Web live in its folder, named after their titles; WEB-3 is an item of its list file.
  'todos.get': ({ id }) => {
    const t = (storage.todos as Todo[]).find((x) => x.id === id)
    if (!t) return null
    if (t.id === 'web-3') return { ...t, file: '/Users/demo/code/web/agent/todos/todo-list.md', list: true }
    const slug = t.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    return t.project === 'Web' ? { ...t, file: `/Users/demo/code/web/agent/todos/${slug}.md` } : t
  },
  'projects.disconnect': ({ name }) => info(String(name)),
  'projects.convert': () => ({ sent: true, files: 2 }),
  'folders.offers': () => ({ offers }),
  'folders.connectOffers': ({ repos }) => {
    const picked = offers.filter((o) => !Array.isArray(repos) || repos.includes(o.repo))
    offers = offers.filter((o) => !picked.includes(o))
    return { connected: picked.map((o) => info(o.project)) }
  },
  'folders.dismissOffer': ({ repo }) => void (offers = offers.filter((o) => o.repo !== repo)),
  'folders.default': () => ({ folder: defaultFolder }),
  'folders.setDefault': ({ folder }) => {
    if (typeof folder === 'string' && folder.includes('..')) throw new Error('folder must not leave the repo')
    return { folder: (defaultFolder = typeof folder === 'string' ? folder : null) }
  },
  'todos.folder': () => ({}),
  // Notes as the worker writes them: a big body in parts, and a text written elsewhere since is never replaced.
  'notes.part': ({ upload, index, text }) => {
    const parts = index === 0 ? [] : (uploads.get(String(upload)) ?? [])
    parts.push(String(text))
    uploads.set(String(upload), parts)
    return { received: parts.length }
  },
  'notes.update': (sentIn) => {
    const { upload, parts: _parts, ...input } = sentIn
    if (upload !== undefined) input.body = (uploads.get(String(upload)) ?? []).join('')
    const list = storage.notes as Note[]
    const current = list.find((n) => n.id === input.id)
    if (!current) throw new Error(`no note with id ${input.id}`)
    let body = input.body as string | undefined
    // Read off the module: an older one has no textMark, and check.mjs also runs against older versions.
    const mark = (notesModel as { textMark?: (text: string) => string }).textMark
    if (mark && body !== undefined && body !== current.body && Array.isArray(input.bases) && !input.bases.includes(mark(current.body))) {
      if (input.unchanged !== true) throw new Error('The note was changed elsewhere since you opened it, so your text did not replace it.')
      body = undefined
    }
    const next = { ...current, ...(typeof input.title === 'string' && { title: input.title }), ...(body !== undefined && { body }), updatedAt: Date.now() }
    storage.notes = list.map((n) => (n.id === next.id ? next : n))
    setTimeout(() => changed('notes'))
    return next
  },
  // With `ifEmpty` a note that holds something by then is kept.
  'notes.remove': ({ id, ifEmpty }) => {
    const list = storage.notes as Note[]
    if (ifEmpty === true && list.find((n) => n.id === id)?.body.trim()) return { removed: 0 }
    storage.notes = list.filter((n) => n.id !== id)
    setTimeout(() => changed('notes'))
    return { removed: 1 }
  }
}

// For check.mjs: what the page asked the worker, an answer it can hold back, and writes as another view would make them.
const uploads = new Map<string, string[]>()
const sent: { name: string; input: Record<string, unknown>; bytes: number }[] = []
const held = new Map<string, Promise<void>>()
const releases = new Map<string, () => void>()
const hold = (name: string) => void held.set(name, new Promise<void>((done) => releases.set(name, done)))
const release = (name: string) => (held.delete(name), releases.get(name)?.())
const changed = (key: string) => watchers.forEach((w) => w({ key }))
for (const name of seed.hold ?? []) hold(name)
/** Orca refuses a panel message over this. */
const MESSAGE_MAX = 65_536
const request = async (name: string, input: Record<string, unknown> = {}) => {
  const bytes = new TextEncoder().encode(JSON.stringify({ name, input })).length
  sent.push({ name, input: structuredClone(input), bytes })
  if (bytes > MESSAGE_MAX) throw new Error('Message too large')
  await held.get(name)
  return structuredClone(replies[name] ? await replies[name](input) : (requests[name] ?? null))
}
Object.assign(globalThis, { demo: { storage, sent, hold, release, changed, replies } })

// WEB-2 as its folder's file holds it, written by the plugin's own serializer.
Object.assign(globalThis, { demoFile: serializeTodo(fileView(todos, todos.find((t) => t.id === 'web-2') as Todo)) })

const quiet = { dispose: () => undefined }
// Orca's budget of panel messages spent: the first reads are refused.
let limited = seed.limited ?? 0
const refuse = () => Object.assign(new Error('too many panel requests'), { code: 'rate_limited' })
Object.assign(globalThis, {
  orca: {
    storage: {
      get: async (key: string) => {
        if (limited > 0 && limited--) throw refuse()
        return structuredClone(storage[key] ?? null)
      },
      set: async (key: string, value: unknown) => void (storage[key] = value),
      onDidChange: (handler: (change: { key: string }) => void) => (watchers.push(handler), quiet)
    },
    settings: {
      get: async (key: string) => settings[key],
      set: async (key: string, value: unknown) => void (settings[key] = value),
      onDidChange: () => quiet
    },
    plugin: { on: () => quiet, request },
    // Orca names the focused workspace to each new subscriber: web, on its feature branch.
    on: (event: string, handler: (payload: unknown) => void) => {
      if (event === 'workspace.changed') setTimeout(() => handler({ context: { workspaceId: 'ws-web', branch: 'feat/login', displayName: 'web', terminals: [{ id: 'term-claude' }] } }))
      return quiet
    },
    shell: { openExternal: async () => undefined },
    document: { get: async () => '' }
  }
})
