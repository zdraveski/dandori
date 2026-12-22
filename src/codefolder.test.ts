import { assert, test } from 'orca/testing'
import { DATA_NOTE } from './untrusted'
import { cleanCodeFolder, folderLine, quotePath, resolveCodeFolder, workspaceFor } from './codefolder'
import { agentPrompt, parseTodos, type Todo } from './model'
import { parseProjects, type Project } from './projects'

const todo = (over: Partial<Todo>): Todo => ({
  id: 'a',
  ref: '',
  title: 'Fix login',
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
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  ...over
})
const project = (over: Partial<Project>): Project => ({ name: 'Web', color: 'blue', repo: null, folder: null, createdAt: 0, ...over })

test('code folder: a full path is kept without its last slash; empty clears; a part path, ~ or control characters are refused', () => {
  assert.equal(cleanCodeFolder('  C:\\Users\\Sam Lee\\Code\\web\\ '), 'C:\\Users\\Sam Lee\\Code\\web')
  assert.equal(cleanCodeFolder('/home/sam/web/'), '/home/sam/web')
  assert.equal(cleanCodeFolder('\\\\server\\share\\web'), '\\\\server\\share\\web')
  assert.equal(cleanCodeFolder('C:\\'), 'C:\\', 'a drive root keeps its slash')
  assert.equal(cleanCodeFolder('/'), '/')
  assert.equal(cleanCodeFolder(''), null)
  assert.equal(cleanCodeFolder('   '), null)
  assert.equal(cleanCodeFolder(null), null)
  for (const bad of ['web', 'src/web', '~/web', 'C:web', '.\\web', 'C:\\a\u0007b', 42]) {
    assert.equal(typeof cleanCodeFolder(bad), 'object', String(bad))
    assert.notEqual(cleanCodeFolder(bad), null, String(bad))
  }
  assert.match((cleanCodeFolder('web') as { error: string }).error, /full path/)
})

test('code folder: the to-do’s own wins, then its parent’s, then its project’s, then its project’s repo, else none', () => {
  const parent = todo({ id: 'p', project: 'Web', codeFolder: 'D:\\parent' })
  const child = todo({ id: 'c', project: 'Web', parentId: 'p' })
  const projects = [project({ codeFolder: 'D:\\project', repo: 'web' })]
  const root = (repo: string): string | null => (repo === 'web' ? 'D:\\checkout\\web' : null)
  const all = [parent, child]
  assert.deepEqual(resolveCodeFolder({ ...child, codeFolder: 'D:\\own' }, all, projects, root), { path: 'D:\\own', from: 'todo' })
  assert.deepEqual(resolveCodeFolder(child, all, projects, root), { path: 'D:\\parent', from: 'parent' })
  const orphan = [{ ...parent, codeFolder: undefined }, child]
  assert.deepEqual(resolveCodeFolder(child, orphan, projects, root), { path: 'D:\\project', from: 'project' })
  assert.deepEqual(resolveCodeFolder(child, orphan, [project({ name: 'web', repo: 'web' })], root), { path: 'D:\\checkout\\web', from: 'repo' }, 'case-insensitive project, its repo’s folder')
  assert.equal(resolveCodeFolder(child, orphan, [project({ repo: 'gone' })], root), null, 'repo not open here')
  assert.equal(resolveCodeFolder(todo({}), [], projects, root), null, 'no project, no folder')
})

test('code folder: the workspace whose folder is it wins, else the closest one that holds it; only on this computer', () => {
  const ws = [
    { id: 'home', path: 'C:\\Users\\Sam Lee', hostId: null },
    { id: 'code', path: 'C:/Users/Sam Lee/Code', hostId: 'local' },
    { id: 'web', path: 'c:\\users\\sam lee\\code\\web\\', hostId: 'local' },
    { id: 'remote', path: 'C:\\Users\\Sam Lee\\Code\\api', hostId: 'ssh:box' }
  ]
  assert.equal(workspaceFor('C:\\Users\\Sam Lee\\Code\\web', ws), 'web', 'same folder, any case and slash')
  assert.equal(workspaceFor('C:\\Users\\Sam Lee\\Code\\web\\src', ws), 'web', 'closest holder')
  assert.equal(workspaceFor('C:\\Users\\Sam Lee\\Code\\api', ws), 'code', 'a remote workspace is never picked')
  assert.equal(workspaceFor('C:\\Users\\Sam Lee\\Codex', ws), 'home', 'Codex is not inside Code')
  assert.equal(workspaceFor('D:\\other', ws), null)
  assert.equal(workspaceFor('/home/Sam/web', [{ id: 'x', path: '/home/sam/web', hostId: null }]), null, 'Unix paths keep their case')
})

test('code folder: a drive or share path with "<>|?* or a colon after the drive is refused; so are C1 controls and line separators', () => {
  for (const bad of ['C:\\a"b', 'C:\\a<b', 'C:\\a>b', 'C:\\a|b', 'C:\\a?b', 'C:\\a*b', 'C:\\a:b', 'C:\\a\\file.txt:stream', '\\\\nas\\code:x', '\\\\nas\\c|d']) {
    assert.match((cleanCodeFolder(bad) as { error: string }).error, /must not contain/, bad)
  }
  for (const bad of ['C:\\a\u0085b', 'C:\\a\u009fb', '/home/a\u0080b', 'C:\\a\u2028b', '/a\u2029b', '/tmp/say "hi"']) {
    assert.equal(typeof cleanCodeFolder(bad), 'object', JSON.stringify(bad))
  }
  assert.equal(cleanCodeFolder("C:\\Code\\it's web"), "C:\\Code\\it's web", 'a single quote is fine')
  assert.equal(cleanCodeFolder('/tmp/a:b'), '/tmp/a:b', 'a colon is fine in a Unix path')
})

test('code folder: .. is resolved before a workspace is matched; //server/share compares like \\\\server\\share, in any case', () => {
  const ws = [
    { id: 'web', path: 'C:\\Code\\web', hostId: null },
    { id: 'share', path: '\\\\NAS\\Code', hostId: null },
    { id: 'unix', path: '/src/web', hostId: null }
  ]
  assert.equal(workspaceFor('C:\\Code\\web\\..\\api', ws), null, 'api is not inside web')
  assert.equal(workspaceFor('C:\\Code\\api\\..\\web\\src', ws), 'web')
  assert.equal(workspaceFor('C:\\Code\\web\\.\\src', ws), 'web')
  assert.equal(workspaceFor('//nas/code/web', ws), 'share')
  assert.equal(workspaceFor('\\\\nas\\CODE', ws), 'share')
  assert.equal(workspaceFor('/src/web/../api', ws), null)
  assert.equal(workspaceFor('/src/api/../web/x', ws), 'unix')
})

test('the prompt begins with the folder line, the path quoted whole even with two spaces', () => {
  const path = 'C:\\Users\\Sam Lee\\Documents\\Projects\\todo-dandori'
  assert.equal(quotePath(path), `"${path}"`)
  assert.equal(quotePath("/tmp/it's"), `"/tmp/it's"`, 'always double quotes')
  assert.equal(folderLine(path), `Work in "${path}": change to that folder before anything else.`)
  const t = todo({ ref: 'WEB-12', description: 'Steps' })
  const body = ['Dandori to-do WEB-12: Fix login', DATA_NOTE, '<dandori-data part="description">\nSteps\n</dandori-data>'].join('\n\n')
  assert.equal(agentPrompt(t, path), `Work in "${path}": change to that folder before anything else.\n\n${body}`)
  assert.equal(agentPrompt(t), body, 'no folder: the address line first')
  assert.equal(agentPrompt(t, null), body)
})

test('old to-dos and projects without a code folder still load; a stored one that is not a full path is dropped', () => {
  const [old] = parseTodos([{ id: 'a', title: 'Old', status: 'ready' }])
  assert.ok(!('codeFolder' in old))
  const [kept, dropped] = parseTodos([
    { id: 'a', title: 'A', codeFolder: 'C:\\Code\\web' },
    { id: 'b', title: 'B', codeFolder: 'web' }
  ])
  assert.equal(kept.codeFolder, 'C:\\Code\\web')
  assert.ok(!('codeFolder' in dropped))
  const [p, q] = parseProjects([{ name: 'Web', color: 'blue' }, { name: 'Api', codeFolder: '/src/api/' }])
  assert.deepEqual(p, { name: 'Web', color: 'blue', repo: null, folder: null, createdAt: 0 })
  assert.equal(q.codeFolder, '/src/api')
})
