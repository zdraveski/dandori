import { assert, test } from 'orca/testing'
import {
  createdWorkspaceOf,
  nextWorktreeName,
  parseWorktreePrefs,
  subfolderLine,
  subfolderOf,
  withoutCreated,
  withWorktreePref,
  WORKTREE_NAME_MAX,
  WORKTREE_PREFS_MAX,
  worktreeName,
  worktreeTarget,
  type OrcaProject
} from './worktree'

test('the worktree name is the address then the title, lowercase ASCII with hyphens', () => {
  assert.equal(worktreeName({ ref: 'AR-12', title: 'Fix the login page' }), 'ar-12-fix-the-login-page')
  assert.equal(worktreeName({ ref: '', title: 'Fix: the *login* page!' }), 'fix-the-login-page')
})

test('the worktree name drops accents and other scripts', () => {
  assert.equal(worktreeName({ ref: 'AR-3', title: 'Café crème über naïve' }), 'ar-3-cafe-creme-uber-naive')
  assert.equal(worktreeName({ ref: 'AR-4', title: '日本語のタイトル' }), 'ar-4')
  assert.equal(worktreeName({ ref: 'AR-5', title: 'emoji 🎉 party' }), 'ar-5-emoji-party')
})

test('a long title is cut at a word break, with no trailing hyphen', () => {
  const name = worktreeName({ ref: 'AR-12', title: 'Start a to-do in a fresh worktree of its own project every single time' })
  assert.ok(name.length <= WORKTREE_NAME_MAX, name)
  assert.ok(name.startsWith('ar-12-start-a-to-do'), name)
  assert.ok(!name.endsWith('-'), name)
  assert.equal(name, 'ar-12-start-a-to-do-in-a-fresh-worktree')
  const word = worktreeName({ ref: '', title: 'a'.repeat(60) })
  assert.equal(word, 'a'.repeat(WORKTREE_NAME_MAX), 'one long word is cut where it must be')
})

test('an empty or unreadable title still gives a name', () => {
  assert.equal(worktreeName({ ref: 'AR-7', title: '' }), 'ar-7')
  assert.equal(worktreeName({ ref: '', title: '' }), 'todo')
  assert.equal(worktreeName({ ref: '', title: '!!! ???' }), 'todo')
})

test('a taken name gets -2, still within the limit', () => {
  assert.equal(nextWorktreeName('ar-12-fix'), 'ar-12-fix-2')
  const long = worktreeName({ ref: 'AR-12', title: 'Start a to-do in a fresh worktree of its own' })
  const next = nextWorktreeName(long)
  assert.ok(next.length <= WORKTREE_NAME_MAX, next)
  assert.ok(next.endsWith('-2') && !next.includes('--'), next)
})

const git = (over: Partial<OrcaProject>): OrcaProject => ({ id: 'p1', name: 'web', kind: 'git', hostId: 'local', path: '/w/web', ...over })

const reasonOf = (t: ReturnType<typeof worktreeTarget>): string => ('reason' in t ? t.reason : `project ${t.project.id}`)
const own = (path = 'C:\\Code\\api') => ({ path, from: 'todo' as const })
const holder = (projectId: string, hostId: string | null = 'local', path = 'C:\\Code\\api') => ({ projectId, hostId, path })

test('the target is the project of the code folder’s workspace, else the repo’s, local first', () => {
  const projects = [git({ id: 'remote', hostId: 'ssh:box' }), git({ id: 'here' }), git({ id: 'api', name: 'api' })]
  assert.deepEqual(worktreeTarget(projects, { folder: own(), holder: holder('api'), repo: 'web' }), { project: projects[2] })
  assert.deepEqual(worktreeTarget(projects, { folder: null, holder: null, repo: 'WEB' }), { project: projects[1] })
  assert.deepEqual(worktreeTarget([projects[0]], { folder: null, holder: null, repo: 'web' }), { project: projects[0] }, 'a remote project is allowed')
  const viaRepo = worktreeTarget(projects, { folder: { path: '/w/web', from: 'repo' }, holder: holder('here', null, '/w/web'), repo: 'web' })
  assert.deepEqual(viaRepo, { project: projects[1] }, 'a null host is this computer')
})

test('a code folder no Orca workspace holds gives a reason, never the repo’s project', () => {
  const projects = [git({ id: 'here' })]
  assert.match(reasonOf(worktreeTarget(projects, { folder: own(), holder: null, repo: 'web' })), /code folder is not open in Orca/)
  assert.match(reasonOf(worktreeTarget(projects, { folder: { path: 'C:\\x', from: 'project' }, holder: null, repo: 'web' })), /not open in Orca/)
})

test('the project is matched by id and host', () => {
  const projects = [git({ id: 'same', hostId: 'ssh:box' }), git({ id: 'same', hostId: 'local', name: 'here' })]
  assert.equal(reasonOf(worktreeTarget(projects, { folder: own(), holder: holder('same', null), repo: null })), 'project same')
  assert.deepEqual(worktreeTarget(projects, { folder: own(), holder: holder('same', null), repo: null }), { project: projects[1] })
  assert.match(reasonOf(worktreeTarget([projects[0]], { folder: own(), holder: holder('same', 'local'), repo: null })), /belongs to no Orca project/)
})

test('two projects of the repo’s name give a reason instead of a guess', () => {
  const two = [git({ id: 'a' }), git({ id: 'b', hostId: null })]
  assert.match(reasonOf(worktreeTarget(two, { folder: null, holder: null, repo: 'web' })), /More than one Orca project is named web/)
  const remote = [git({ id: 'a' }), git({ id: 'b', hostId: 'ssh:box' })]
  assert.deepEqual(worktreeTarget(remote, { folder: null, holder: null, repo: 'web' }), { project: remote[0] }, 'one here and one remote: the one here')
})

test('no project, a folder project, or no project list gives the reason instead', () => {
  assert.match(reasonOf(worktreeTarget([], { folder: null, holder: null, repo: null })), /No Git project/)
  assert.match(reasonOf(worktreeTarget([git({ kind: 'folder' })], { folder: own(), holder: holder('p1'), repo: null })), /web is a folder project/)
  assert.match(reasonOf(worktreeTarget(null, { folder: null, holder: null, repo: 'web' })), /Could not list your Orca projects/)
})

test('a code folder below the repo root is named relative to it', () => {
  assert.equal(subfolderOf('C:\\Code\\web', 'c:\\code\\web\\packages\\api\\'), 'packages/api')
  assert.equal(subfolderOf('/w/web', '/w/web/src'), 'src')
  assert.equal(subfolderOf('C:\\Code\\web', 'C:\\Code\\web'), null)
  assert.equal(subfolderOf('C:\\Code\\web', 'C:\\Code\\webapp'), null)
  assert.equal(subfolderOf('/w/web', '/w/web/../../etc'), null)
  assert.equal(subfolderOf('C:\\Code\\web', 'C:\\Code\\web\\a\\..\\b'), 'b')
  assert.equal(subfolderOf('C:\\Users\\\u0130rem\\repo', 'C:\\Users\\\u0130rem\\repo\\packages\\web'), 'packages/web')
  assert.equal(subfolderOf('C:\\Users\\\u0130rem\\repo', 'C:\\Users\\i\u0307rem\\repo\\packages\\web'), 'packages/web')
  assert.equal(subfolderOf('C:\\', 'C:\\sub'), 'sub')
  assert.equal(subfolderOf('/', '/sub'), 'sub')
  assert.equal(subfolderOf('\\\\wsl.localhost\\Ubuntu\\home\\me\\app', '\\\\wsl.localhost\\Ubuntu\\home\\me\\app\\sub'), 'sub')
  assert.equal(subfolderLine('packages/api'), 'Work in the "packages/api" folder of this worktree: change to it before anything else.')
})

test('the per-project choice is stored as project ids, newest last, deduped and capped', () => {
  assert.deepEqual(parseWorktreePrefs(['p1', 3, '', 'p1', 'p2']), ['p1', 'p2'])
  assert.deepEqual(parseWorktreePrefs('p1'), [])
  assert.deepEqual(withWorktreePref(['p1', 'p2'], 'p1', true), ['p2', 'p1'])
  assert.deepEqual(withWorktreePref(['p1', 'p2'], 'p1', false), ['p2'])
  const many = Array.from({ length: WORKTREE_PREFS_MAX }, (_, i) => `p${i}`)
  const next = withWorktreePref(many, 'new', true)
  assert.equal(next.length, WORKTREE_PREFS_MAX)
  assert.equal(next[next.length - 1], 'new')
  assert.ok(!next.includes('p0'), 'the oldest choice goes')
})

test('the workspace Orca made before the agent failed is read from its error', () => {
  assert.equal(createdWorkspaceOf('agent not found; the workspace was created: wt_9'), 'wt_9')
  assert.equal(createdWorkspaceOf('project not found'), null)
  const spaced = 'agent did not start; the workspace was created: r::C:\\a  b\\x'
  assert.equal(createdWorkspaceOf(spaced), 'r::C:\\a  b\\x', 'an id holding a path with a double space is kept whole')
  assert.equal(withoutCreated(spaced), 'agent did not start')
})
