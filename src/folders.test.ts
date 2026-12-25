import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { LEGACY_IGNORE_FILE, LEGACY_TODO_DIR } from './legacy'
import { tmpdir } from 'node:os'
import { assert, test } from 'orca/testing'
import { scanTree } from './filesync'
import { type DirSample, rankFolders, SCAN_LIMITS, skipDir } from './folders'

const own = (n: number) => ({ name: `WEB-${n}.md`, text: `---\nid: k${n}\nref: WEB-${n}\ntitle: Dandori ${n}\n---\n` })
const plain = (n: number) => ({ name: `task-${n}.md`, text: `---\ntitle: Task ${n}\nstatus: ready\n---\nBody\n` })
const prose = (n: number) => ({ name: `note-${n}.md`, text: `---\ntitle: "broken ${n}\n---\n` })
const dir = (path: string, samples: { name: string; text: string }[], extra: string[] = []): DirSample => ({
  path,
  md: [...samples.map((s) => s.name), ...extra],
  samples
})

test('ranks Dandori folders, then mostly to-dos, then .dandori/todos, then the rest', () => {
  const ranked = rankFolders(
    [
      dir('docs/notes', [plain(1), prose(1), prose(2), prose(3), prose(4)]),
      dir('work/todos', [plain(1), plain(2), plain(3)]),
      dir('work/few', [plain(1)]),
      dir('own', [own(1), own(2)]),
      dir('backlog', [prose(1)])
    ],
    null
  )
  assert.deepEqual(
    ranked.map((s) => s.path),
    ['own', 'work/todos', 'work/few', '.dandori/todos', 'docs/notes', 'backlog']
  )
  assert.deepEqual(ranked[3], { path: '.dandori/todos', files: 0, todos: 0, own: 0, convert: 0 })
  assert.deepEqual(ranked[0], { path: 'own', files: 2, todos: 2, own: 2, convert: 0 })
})

test('plain markdown counts only in folders named like to-dos, and front matter ranks first', () => {
  const md = (n: number) => ({ name: `page-${n}.md`, text: `# Page ${n}\n\nSome prose.\n` })
  const five = [1, 2, 3, 4, 5].map(md)
  const ranked = rankFolders([dir('docs', five), dir('todos', five), dir('work/items', [plain(1), plain(2), plain(3)])], null)
  assert.equal(ranked.some((s) => s.path === 'docs'), false)
  assert.deepEqual(ranked.find((s) => s.path === 'todos'), { path: 'todos', files: 5, todos: 5, own: 0, convert: 0 })
  assert.deepEqual(ranked.map((s) => s.path), ['work/items', 'todos', '.dandori/todos'])
})

test('counts describe only the files read, and say how many were', () => {
  const valid = Array.from({ length: 19 }, (_, i) => own(i + 1))
  const d = dir('.dandori/todos', valid.slice(0, 12), valid.slice(12).map((s) => s.name))
  const s = rankFolders([d], null).find((x) => x.path === '.dandori/todos')
  assert.deepEqual(s, { path: '.dandori/todos', files: 19, todos: 12, own: 12, convert: 0, sampled: 12 })
})

test('documents with title/date front matter and prose plans are not offered; status files are', () => {
  const doc = (n: number) => ({ name: `idea-${n}.md`, text: `---\ntitle: Idea ${n}\ndate: 2026-01-0${n}\nauthor: me\n---\nText\n` })
  const plan = (n: number) => ({ name: `plan-${n}.md`, text: `# Plan ${n}\n\nWe will do things.\n` })
  const ranked = rankFolders(
    [dir('docs/brainstorms', [1, 2, 3, 4].map(doc)), dir('docs/plans', [1, 2, 3, 4].map(plan)), dir('work/items', [plain(1), plain(2), plain(3)])],
    null
  )
  assert.equal(ranked.some((s) => s.path === 'docs/brainstorms'), false)
  assert.equal(ranked.some((s) => s.path === 'docs/plans'), false)
  assert.deepEqual(ranked.find((s) => s.path === 'work/items'), { path: 'work/items', files: 3, todos: 3, own: 0, convert: 0 })
})

test('in other folders plain files count for converting only beside to-dos, and alone are not offered', () => {
  const idea = { name: 'idea.md', text: '# Idea\n' }
  const ranked = rankFolders([dir('notes', [plain(1), plain(2), idea]), dir('ideas', [idea, { name: 'more.md', text: '# More\n' }])], null)
  assert.deepEqual(ranked.find((s) => s.path === 'notes'), { path: 'notes', files: 3, todos: 2, own: 0, convert: 1 })
  assert.equal(ranked.some((s) => s.path === 'ideas'), false)
})

test('README and friends are not counted, and a folder with only them is no candidate', () => {
  const readme = { name: 'README.md', text: '---\ntitle: Readme\n---\n' }
  const ranked = rankFolders([dir('a', [readme, plain(1)]), dir('b', [readme])], null)
  assert.deepEqual(ranked.find((s) => s.path === 'a'), { path: 'a', files: 1, todos: 1, own: 0, convert: 0 })
  assert.equal(ranked.some((s) => s.path === 'b'), false)
})

test('at most 8, and the current folder always stays', () => {
  const dirs = Array.from({ length: 12 }, (_, i) => dir(`d${i}`, [plain(1)]))
  assert.equal(rankFolders(dirs, null).length, 8)
  const ranked = rankFolders(dirs, 'd11')
  assert.equal(ranked.length, 8)
  assert.ok(ranked.some((s) => s.path === 'd11'))
  assert.ok(rankFolders(dirs, 'gone/away').some((s) => s.path === 'gone/away'))
})

test('skips .github, node_modules and dot-dirs but keeps .dandori and .agents', () => {
  for (const name of ['.github', 'node_modules', '.git', '.vscode', 'dist']) assert.equal(skipDir(name), true)
  for (const name of ['.dandori', '.agents', 'docs', 'todos']) assert.equal(skipDir(name), false)
})

test('scanTree stops at depth 3, never follows a symlink loop, and skips build folders', async () => {
  const root = await mkdtemp(`${tmpdir()}/dandori-scan-`)
  try {
    const md = '---\ntitle: T\n---\n'
    await mkdir(`${root}/a/b/c/d`, { recursive: true })
    await mkdir(`${root}/node_modules/x`, { recursive: true })
    await mkdir(`${root}/.dandori/todos`, { recursive: true })
    await writeFile(`${root}/top.md`, md)
    await writeFile(`${root}/a/b/c/c.md`, md)
    await writeFile(`${root}/a/b/c/d/d.md`, md)
    await writeFile(`${root}/node_modules/x/x.md`, md)
    await writeFile(`${root}/.dandori/todos/WEB-1.md`, md)
    // A junction on Windows, which needs no admin right there; elsewhere the type is ignored.
    await symlink(root, `${root}/a/loop`, 'junction')
    const { dirs, truncated } = await scanTree(root)
    assert.deepEqual(dirs.map((d) => d.path).sort(), ['.dandori/todos', 'a/b/c'])
    assert.equal(truncated, true)
    const shallow = await scanTree(root, { ...SCAN_LIMITS, depth: 5 })
    assert.deepEqual(shallow.dirs.map((d) => d.path).sort(), ['.dandori/todos', 'a/b/c', 'a/b/c/d'])
    assert.equal(shallow.truncated, false)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('scanTree leaves out the names a folder\'s .dandoriignore lists', async () => {
  const root = await mkdtemp(`${tmpdir()}/dandori-ignore-`)
  try {
    await mkdir(`${root}/todos`, { recursive: true })
    await writeFile(`${root}/todos/TODO.md`, '- [ ] a\n- [ ] b\n')
    await writeFile(`${root}/todos/fix-login.md`, '---\ntitle: Fix login\n---\n')
    await writeFile(`${root}/todos/.dandoriignore`, '# split\ntodo.md\n')
    const { dirs } = await scanTree(root)
    assert.deepEqual(dirs.map((d) => [d.path, d.md, d.samples.map((s) => s.name)]), [['todos', ['fix-login.md'], ['fix-login.md']]])
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('scanTree reads the old ignore file name too, and keeps the old hidden folder', async () => {
  const root = await mkdtemp(`${tmpdir()}/dandori-legacy-`)
  try {
    await mkdir(`${root}/todos`, { recursive: true })
    await writeFile(`${root}/todos/TODO.md`, '- [ ] a\n- [ ] b\n')
    await writeFile(`${root}/todos/fix-login.md`, '---\ntitle: Fix login\n---\n')
    await writeFile(`${root}/todos/${LEGACY_IGNORE_FILE}`, 'todo.md\n')
    await mkdir(`${root}/${LEGACY_TODO_DIR}`, { recursive: true })
    await writeFile(`${root}/${LEGACY_TODO_DIR}/WEB-1.md`, '---\nid: k1\nref: WEB-1\ntitle: One\n---\n')
    const { dirs } = await scanTree(root)
    assert.deepEqual(dirs.map((d) => d.path).sort(), [LEGACY_TODO_DIR, 'todos'])
    assert.deepEqual(dirs.find((d) => d.path === 'todos')?.md, ['fix-login.md'])
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('a list file counts its items as to-dos, its addressed ones as Dandori, and itself as a list', () => {
  const list = { name: 'todo-list.md', text: '---\ndandori: list\n---\n\n## Ready\n- [ ] WEB-1 One\n- [ ] Two\n\n## Done\n- [x] Three\n' }
  const ranked = rankFolders([dir('work/plan', [list, plain(1), prose(1)]), dir('work/items', [plain(1)])], null)
  assert.deepEqual(ranked.find((s) => s.path === 'work/plan'), { path: 'work/plan', files: 3, todos: 4, own: 1, convert: 1, lists: 1 })
  assert.equal(ranked[0].path, 'work/plan')
  assert.equal('lists' in ranked.find((s) => s.path === 'work/items')!, false)
})

test('asked as Connect reads them, files that parse count as to-dos, not as files to convert', () => {
  const ideas = [1, 2, 3, 4, 5].map((n) => ({ name: `idea-${n}.md`, text: `# Idea ${n}\n` }))
  const found = rankFolders([dir('docs', [plain(1), ...ideas, prose(1)])], null, true).find((s) => s.path === 'docs')
  assert.deepEqual(found, { path: 'docs', files: 7, todos: 6, own: 0, convert: 1 })
})

test('scanTree skips conflict copies and READMEs before sampling so valid lowercase to-dos are found', async () => {
  const root = await mkdtemp(`${tmpdir()}/dandori-skip-budget-`)
  try {
    await mkdir(`${root}/work`, { recursive: true })
    for (let i = 1; i <= 12; i++) await writeFile(`${root}/work/_WEB-1-copy-${i}.md`, '---\ntitle: Copy\n---\n')
    await writeFile(`${root}/work/README.md`, '# Docs\n')
    for (let i = 1; i <= 5; i++) await writeFile(`${root}/work/task-${i}.md`, `---\ntitle: Task ${i}\nstatus: ready\n---\n`)
    const { dirs, truncated } = await scanTree(root)
    assert.equal(truncated, false)
    const work = dirs.find((d) => d.path === 'work')
    assert.ok(work)
    assert.deepEqual(work.samples.map((s) => s.name), ['task-1.md', 'task-2.md', 'task-3.md', 'task-4.md', 'task-5.md'])
    const ranked = rankFolders(dirs, null, true)
    assert.deepEqual(ranked.find((s) => s.path === 'work'), { path: 'work', files: 5, todos: 5, own: 0, convert: 0 })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

test('rankFolders uses sampled count for the mostly-todos ratio so folders with 25+ hand-written to-dos rank above empty .dandori/todos', () => {
  const sampled = Array.from({ length: 12 }, (_, i) => plain(i + 1))
  const unsampled = Array.from({ length: 18 }, (_, i) => `task-${i + 13}.md`)
  const ranked = rankFolders([dir('work/many', sampled, unsampled)], null)
  assert.deepEqual(ranked.map((s) => s.path), ['work/many', '.dandori/todos'])
})

test('rankFolders does not count broken list files as valid lists and counts them as convertible/unreadable', () => {
  const unclosedList = { name: 'unclosed.md', text: '---\ndandori: list\n- [ ] Task\n' }
  const conflictedList = { name: 'conflict.md', text: '---\ndandori: list\n---\n<<<<<<< HEAD\n- [ ] A\n=======\n- [ ] B\n>>>>>>> main\n' }
  const emptyValidList = { name: 'empty.md', text: '---\ndandori: list\n---\n' }

  const broken = rankFolders([dir('work/broken', [plain(1), unclosedList, conflictedList])], null, true).find((s) => s.path === 'work/broken')
  assert.deepEqual(broken, { path: 'work/broken', files: 3, todos: 1, own: 0, convert: 2 })
  assert.equal('lists' in broken!, false)

  const empty = rankFolders([dir('work/empty', [plain(1), emptyValidList])], null, true).find((s) => s.path === 'work/empty')
  assert.deepEqual(empty, { path: 'work/empty', files: 2, todos: 1, own: 0, convert: 0, lists: 1 })
})
