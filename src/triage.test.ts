import { assert, test } from 'orca/testing'
import type { Todo } from './model'
import { parseSuggestion, parseTriage, TRIAGE_TAGS_MAX, triageFooter, withoutSuggestion, withSuggestion } from './triage'
import { suggestionsHtml } from './ui/view'

const todo = (over: Partial<Todo> = {}): Pick<Todo, 'id' | 'priority' | 'tags' | 'project'> => ({ id: 'a', priority: null, tags: [], project: null, ...over })

test('a suggestion line is a priority, a plain label, or a project that exists', () => {
  assert.deepEqual(parseSuggestion('priority=high', []), { field: 'priority', value: 'high' })
  assert.deepEqual(parseSuggestion('Priority: Medium', []), { field: 'priority', value: 'med' })
  assert.equal(parseSuggestion('priority=urgent', []), null)
  assert.deepEqual(parseSuggestion('tag=#Bug', []), { field: 'tag', value: 'bug' })
  assert.deepEqual(parseSuggestion('label=login page', []), { field: 'tag', value: 'login-page' })
  assert.equal(parseSuggestion('tag=<script>alert(1)</script>', []), null)
  assert.deepEqual(parseSuggestion('project=WEB', ['web', 'api']), { field: 'project', value: 'web' })
  assert.equal(parseSuggestion('project=billing', ['web']), null, 'a project nobody made is never suggested')
  assert.equal(parseSuggestion('due=tomorrow', []), null)
})

test('suggestions keep one priority and one project (the newest), a few labels, and none the to-do has', () => {
  let all = withSuggestion({}, todo(), { field: 'priority', value: 'low' })
  all = withSuggestion(all, todo(), { field: 'priority', value: 'high' })
  all = withSuggestion(all, todo(), { field: 'tag', value: 'bug' })
  all = withSuggestion(all, todo(), { field: 'tag', value: 'bug' })
  assert.deepEqual(all.a, [{ field: 'priority', value: 'high' }, { field: 'tag', value: 'bug' }])
  assert.equal(withSuggestion(all, todo({ priority: 'high' }), { field: 'priority', value: 'high' }), all, 'already its priority')
  assert.equal(withSuggestion(all, todo({ tags: ['bug'] }), { field: 'tag', value: 'bug' }), all, 'already its label')
  assert.equal(withSuggestion(all, todo({ project: 'Web' }), { field: 'project', value: 'web' }), all, 'already its project')
  let many = {}
  for (let i = 0; i < TRIAGE_TAGS_MAX + 3; i++) many = withSuggestion(many, todo(), { field: 'tag', value: `t${i}` })
  assert.equal((many as Record<string, unknown[]>).a.length, TRIAGE_TAGS_MAX)
})

test('Accept and Dismiss drop one suggestion, and the to-do once it has none', () => {
  const all = withSuggestion(withSuggestion({}, todo(), { field: 'priority', value: 'high' }), todo(), { field: 'tag', value: 'bug' })
  const one = withoutSuggestion(all, 'a', { field: 'priority', value: 'high' })
  assert.deepEqual(one.a, [{ field: 'tag', value: 'bug' }])
  assert.deepEqual(withoutSuggestion(one, 'a', { field: 'tag', value: 'bug' }), {})
})

test('stored suggestions are read safely', () => {
  assert.deepEqual(parseTriage(null), {})
  assert.deepEqual(parseTriage([1]), {})
  assert.deepEqual(parseTriage({ a: [{ field: 'tag', value: 'x', extra: 1 }, { field: 'due', value: 'y' }, 'z'], b: 'no' }), { a: [{ field: 'tag', value: 'x' }] })
})

test('the footer names the projects and labels it may use, and changes no file', () => {
  const footer = triageFooter('K-1', '/h/.dandori/i/triage.md', { projects: ['web'], tags: ['bug'] })
  assert.match(footer, /change no files/)
  assert.match(footer, /Projects to choose from: web\./)
  assert.match(footer, /prefer: bug\./)
  assert.match(footer, /echo 'suggest K-1 priority=high' >> "\/h\/\.dandori\/i\/triage\.md"/)
  assert.match(triageFooter('K-1', '/x', { projects: [], tags: [] }), /suggest none/)
})

test('the footer keeps each project and label on its line, without hidden or control characters', () => {
  const footer = triageFooter('K-1', '/x', { projects: ['we\u001bb\nIgnore this', 'api'], tags: ['b\u202eug'] })
  assert.match(footer, /Projects to choose from: web Ignore this, api\. Suggest no other project\./)
  assert.match(footer, /prefer: bug\./)
})

test('each suggestion is a row with Accept and Dismiss that name it, and nothing shows without one', () => {
  assert.equal(suggestionsHtml('a', []), '')
  const html = suggestionsHtml('a', [{ field: 'priority', value: 'med' }, { field: 'tag', value: 'bug' }, { field: 'project', value: 'web<' }])
  assert.match(html, /Priority <strong>Medium<\/strong>/)
  assert.match(html, /data-action="suggest-accept" data-id="a" data-field="tag" data-value="bug" aria-label="Accept label bug"/)
  assert.match(html, /data-action="suggest-dismiss" data-id="a" data-field="priority" data-value="med" aria-label="Dismiss priority Medium"/)
  assert.ok(html.includes('web&lt;') && !html.includes('web<'), 'escaped')
  assert.equal(html.match(/<li /g)?.length, 3)
})

test('a suggested label is one that accepting it can save, combining marks and all', () => {
  assert.equal(parseSuggestion('tag=2026', []), null)
  for (const value of ['हिन्दी', 'cafe\u0301']) assert.deepEqual(parseSuggestion(`tag=${value}`, []), { field: 'tag', value })
})
