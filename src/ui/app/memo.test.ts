import { assert, test } from 'orca/testing'
import type { Todo } from '../../model'
import type { Project } from '../../projects'
import { createRenderMemo } from './memo'

const makeTodo = (i: number): Todo => ({
  id: `t-${i}`,
  ref: `DD-${i}`,
  title: `Task ${i}`,
  status: i % 3 === 0 ? 'doing' : i % 3 === 1 ? 'ready' : 'backlog',
  priority: i % 4 === 0 ? 'high' : null,
  tags: i % 5 === 0 ? ['perf'] : [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: i % 2 === 0 ? 'Web' : 'API',
  parentId: null,
  order: i,
  createdAt: 1000,
  updatedAt: 1000,
  doneAt: null
})

test('render memo: caches scoped/visible/counts by reference and invalidates cleanly on immutable update', () => {
  const memo = createRenderMemo()
  const projects: Project[] = [{ name: 'Web', color: 'blue', repo: 'acme/web', folder: null, createdAt: 1 } as Project]
  const todos = Array.from({ length: 500 }, (_, i) => makeTodo(i))

  const s1 = memo.scoped(todos, projects, 'project:Web')
  const s2 = memo.scoped(todos, projects, 'project:Web')
  assert.equal(s1, s2, 'same todos+projects+scope returns exact cached array')
  assert.equal(s1.length, 250)

  const v1 = memo.visible(s1, 'active', '#perf', { priority: 'any', due: 'any', sort: 'manual' })
  const v2 = memo.visible(s1, 'active', '#perf', { priority: 'any', due: 'any', sort: 'manual' })
  assert.equal(v1, v2, 'same visible query returns exact cached array')

  const c1 = memo.countsOf(s1)
  const c2 = memo.countsOf(s1)
  assert.equal(c1, c2, 'same list returns exact cached counts')

  const nextTodos = [...todos, makeTodo(500)]
  const s3 = memo.scoped(nextTodos, projects, 'project:Web')
  assert.notEqual(s3, s1, 'new todos reference invalidates scope cache')
  assert.equal(s3.length, 251)

  assert.equal(memo.find(todos, 't-499')?.ref, 'DD-499')
  assert.equal(memo.find(todos, 't-500'), undefined)
  assert.equal(memo.find(nextTodos, 't-500')?.ref, 'DD-500')
  assert.equal(memo.find(nextTodos, null), undefined)

  const m1 = memo.colors(projects)
  const m2 = memo.colors(projects)
  assert.equal(m1, m2, 'same projects reference returns cached project color map')

  const sc1 = memo.scopes(todos, projects)
  const sc2 = memo.scopes(todos, projects)
  assert.equal(sc1, sc2, 'same todos+projects reference returns cached scopesOf')
  assert.notEqual(memo.scopes(nextTodos, projects), sc1, 'new todos reference invalidates scopes cache')
})
