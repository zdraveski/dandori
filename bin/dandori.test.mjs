// Run: node --test bin/
// Uses a fake list in memory; never talks to the live Orca list.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { checklistItems, parseQuickAdd } from '../src/model.ts'
import { nextId } from '../src/repeat.ts'
import { amendPatch } from '../src/amend.ts'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, orcaBinary, orcaRequest, withFileFallback, fileRequest, DEFAULT_PLUGIN, pluginKey, RequestError } from './dandori.mjs'

const T = (ref, title, status, extra = {}) => ({
  id: `id-${ref}`,
  ref,
  title,
  status,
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
  ...extra
})

/** A list in memory that answers like the plugin's handlers. */
function fakeList(todos, { claim = true } = {}) {
  const calls = []
  let next = 100
  const byRef = (ref) => todos.find((t) => t.ref.toLowerCase() === ref.toLowerCase())
  const byId = (id) => todos.find((t) => t.id === id)
  const fail = (code, message) => {
    throw new RequestError(message, code)
  }
  const handlers = {
    'todos.list': ({ filter }) =>
      todos.filter((t) => filter === 'all' || ['ready', 'doing', 'review'].includes(t.status)),
    'todos.get': ({ ref }) => {
      const t = byRef(ref)
      if (!t) fail('invalid_params', `no to-do with ref ${ref}`)
      const parent = todos.find((p) => p.id === t.parentId)
      return {
        ...t,
        checklist: checklistItems(t.description),
        parent: parent ? { id: parent.id, ref: parent.ref, title: parent.title } : null,
        children: todos.filter((c) => c.parentId === t.id).map((c) => ({ id: c.id, ref: c.ref, title: c.title, status: c.status }))
      }
    },
    'todos.add': ({ text, status }) => {
      const q = parseQuickAdd(text)
      const parent = q.parent ? byRef(q.parent) : null
      if (q.parent && !parent) fail('invalid_params', `parent: no to-do with id or address ${q.parent}`)
      const t = T(`AR-${next++}`, q.title, status ?? 'ready', {
        priority: q.priority,
        tags: q.tags,
        project: q.project,
        parentId: parent ? parent.id : null,
        createdAt: next
      })
      todos.push(t)
      return t
    },
    'todos.update': ({ id, ...patch }) => {
      const t = byId(id)
      if (!t) fail('invalid_params', `no to-do with id ${id}`)
      const { wait, ...rest } = patch
      Object.assign(t, rest)
      if (t.due === null) delete t.due
      if (t.repeat === null) delete t.repeat
      // As the worker does on a tick: the next occurrence takes the rule.
      if (rest.status === 'done' && t.repeat) {
        todos.push(T(`AR-${next++}`, t.title, 'ready', { id: nextId(t.id, t.due), due: '2027-02-01', repeat: t.repeat, parentId: t.parentId }))
        delete t.repeat
      }
      if (wait === null) delete t.wait
      else if (wait !== undefined) {
        if (wait.by === id) fail('invalid_params', 'wait.by: a to-do cannot wait on itself')
        t.wait = wait
      }
      return t
    },
    'todos.amend': ({ id, ...asked }) => {
      const t = byId(id)
      if (!t) fail('invalid_params', `no to-do with id ${id}`)
      const patch = amendPatch(t, asked)
      if (typeof patch === 'string') fail('invalid_params', patch)
      return handlers['todos.update']({ id, ...patch })
    },
    'todos.claim': ({ id }) => {
      if (!claim) fail('unknown_method', 'no panel handler named todos.claim')
      const t = byId(id)
      if (t.status === 'backlog' || t.status === 'ready') t.status = 'doing'
      return t
    }
  }
  const request = async (name, data) => {
    calls.push([name, data])
    const h = handlers[name]
    if (!h) fail('unknown_method', `no panel handler named ${name}`)
    return structuredClone(h(data))
  }
  return { request, calls, todos }
}

async function dandori(args, list, env = {}) {
  let out = ''
  let err = ''
  const code = await run(args, {
    request: list.request,
    env,
    out: (s) => (out += s + '\n'),
    err: (s) => (err += s + '\n')
  })
  return { code, out, err }
}

const writes = (list) => list.calls.filter(([n]) => n !== 'todos.list' && n !== 'todos.get')

/** A parent with steps out of order in the list, plus one child without a step number. */
function build() {
  const p = T('AR-26', 'Dandori build', 'doing')
  const kid = (ref, title, status, createdAt, notes = '') => T(ref, title, status, { parentId: p.id, createdAt, notes })
  return fakeList([
    kid('AR-14', 'Step 2: notes fold', 'backlog', 5, 'Waits for: AR-24'),
    kid('AR-28', 'Rename the code', 'backlog', 1),
    kid('AR-15', 'Step 3: refs', 'backlog', 2),
    kid('AR-24', 'Step 1: dandori command', 'doing', 9),
    kid('AR-16', 'Step 10: last', 'backlog', 3),
    p,
    T('AR-1', 'Mihari bug', 'ready', { priority: 'high' }),
    T('AR-11', 'Later', 'backlog')
  ])
}

test('due sets and clears a date, and lines show it only when set', async () => {
  const list = fakeList([T('AR-1', 'Pay rent', 'ready')])
  const set = await dandori(['due', 'AR-1', '2027-01-20'], list)
  assert.equal(set.out, 'AR-1 ready - Pay rent due 2027-01-20\n')
  assert.deepEqual(writes(list).at(-1), ['todos.update', { id: 'id-AR-1', due: '2027-01-20' }])
  assert.match((await dandori(['get', 'AR-1'], list)).out, /^AR-1 ready - Pay rent due 2027-01-20$/m)
  const cleared = await dandori(['due', 'AR-1', 'none'], list)
  assert.equal(cleared.out, 'AR-1 ready - Pay rent\n')
  assert.deepEqual(writes(list).at(-1), ['todos.update', { id: 'id-AR-1', due: null }])
  assert.equal((await dandori(['due', 'AR-1'], list)).code, 1)
})

test('repeat sets a rule, and done says which to-do comes next', async () => {
  const list = fakeList([T('AR-1', 'Pay rent', 'ready')])
  const set = await dandori(['repeat', 'AR-1', 'monthly'], list)
  assert.equal(set.out, 'AR-1 ready - Pay rent repeat monthly\n')
  assert.deepEqual(writes(list).at(-1), ['todos.update', { id: 'id-AR-1', repeat: 'monthly' }])
  const done = await dandori(['done', 'AR-1'], list)
  assert.equal(done.out, 'Done: AR-1 Pay rent\nNext: AR-100 ready - Pay rent due 2027-02-01 repeat monthly\n')
  assert.equal((await dandori(['repeat', 'AR-100', 'none'], list)).out, 'AR-100 ready - Pay rent due 2027-02-01\n')
  assert.equal((await dandori(['done', 'AR-100'], list)).out, 'Done: AR-100 Pay rent\n')
  assert.equal((await dandori(['repeat', 'AR-1'], list)).code, 1)
})

test('done names the next occurrence by its id, not another to-do with its title and rule', async () => {
  const list = fakeList([
    T('AR-1', 'Pay rent', 'ready', { due: '2027-01-01', repeat: 'monthly' }),
    T('AR-2', 'Pay rent', 'ready', { repeat: 'monthly', createdAt: 999 })
  ])
  const done = await dandori(['done', 'AR-1'], list)
  assert.equal(done.out, 'Done: AR-1 Pay rent\nNext: AR-100 ready - Pay rent due 2027-02-01 repeat monthly\n')
})

test('plugin key defaults to local.dandori', () => {
  assert.equal(DEFAULT_PLUGIN, 'local.dandori')
  assert.equal(pluginKey({}), 'local.dandori')
  assert.equal(pluginKey({ DANDORI_PLUGIN: '' }), 'local.dandori')
})

test('DANDORI_PLUGIN points the CLI at another key, such as local.dandori-dev', () => {
  assert.equal(pluginKey({ DANDORI_PLUGIN: 'local.dandori-dev' }), 'local.dandori-dev')
  assert.equal(pluginKey({ DANDORI_PLUGIN: '  local.dandori-dev  ' }), 'local.dandori-dev')
})

test('the orca CLI is DANDORI_ORCA, else Orca’s install on Windows, else orca (orca-ide on Linux) on the PATH', () => {
  assert.equal(orcaBinary({ DANDORI_ORCA: '/opt/orca', LOCALAPPDATA: 'C:/L' }, 'win32'), '/opt/orca')
  assert.equal(orcaBinary({ LOCALAPPDATA: 'C:/L' }, 'win32'), 'C:/L/Programs/orca/resources/bin/orca.exe')
  assert.equal(orcaBinary({}, 'darwin'), 'orca')
  assert.equal(orcaBinary({ DANDORI_ORCA: '' }, 'linux'), 'orca-ide')
})

test('list shows active tasks, one plain line each, parent shown', async () => {
  const list = build()
  const { code, out } = await dandori(['list'], list)
  assert.equal(code, 0)
  assert.match(out, /^AR-24 doing - Step 1: dandori command \(\^AR-26\)$/m)
  assert.match(out, /^AR-1 ready high Mihari bug$/m)
  assert.doesNotMatch(out, /AR-11|AR-14/)
  assert.doesNotMatch(out, /[{}]/)
})

test('list --all and --waiting', async () => {
  const list = build()
  assert.match((await dandori(['list', '--all'], list)).out, /^AR-11 backlog - Later$/m)
  const waiting = (await dandori(['list', '--waiting'], list)).out
  assert.match(waiting, /^AR-14 backlog/m)
  assert.doesNotMatch(waiting, /AR-24|AR-1 /)
})

test('get prints the task with full notes; unknown ref exits 1', async () => {
  const list = build()
  const { code, out } = await dandori(['get', 'ar-14'], list)
  assert.equal(code, 0)
  assert.match(out, /^AR-14 backlog - Step 2: notes fold \(\^AR-26\)$/m)
  assert.match(out, /Waits for: AR-24/)
  const bad = await dandori(['get', 'ZZ-9'], list)
  assert.equal(bad.code, 1)
  assert.match(bad.err, /no task ZZ-9/)
})

const by = (list, ref) => list.todos.find((t) => t.ref === ref)

test('next: a ready child first, else first backlog child by step number', async () => {
  const list = build()
  by(list, 'AR-24').status = 'done'
  by(list, 'AR-14').notes = '' // its old "Waits for:" line would make it wait
  const { code, out } = await dandori(['next', 'AR-26'], list)
  assert.equal(code, 0)
  assert.match(out.split('\n')[0], /^AR-14 /) // Step 2 beats Step 3, Step 10 and the unnumbered one
  list.todos.find((t) => t.ref === 'AR-16').status = 'ready'
  assert.match((await dandori(['next', 'AR-26'], list)).out.split('\n')[0], /^AR-16 /)
  assert.equal(writes(list).length, 0)
})

test('next reads the list once, and asks for the parent only when the list does not have its ref', async () => {
  const list = build()
  assert.equal((await dandori(['next', 'ar-26'], list)).code, 0)
  assert.deepEqual(list.calls.map(([n]) => n), ['todos.list'])
  // A moved ref is in no list entry: todos.get still finds it.
  const get = list.request
  const moved = { ...list, request: (name, data) => get(name, name === 'todos.get' && data.ref === 'OLD-1' ? { ref: 'AR-26' } : data) }
  list.calls.length = 0
  const { code, out } = await dandori(['next', 'OLD-1'], moved)
  assert.equal(code, 0)
  assert.match(out, /AR-24/)
  assert.deepEqual(list.calls.map(([n]) => n), ['todos.list', 'todos.get'])
  const unknown = await dandori(['next', 'ZZ-9'], list)
  assert.equal(unknown.code, 1)
  assert.match(unknown.err, /no task ZZ-9/)
})

test('next resumes a doing child before handing out a new step', async () => {
  const list = build() // AR-24 is doing, AR-14 is the first backlog step
  const { code, out } = await dandori(['next', 'AR-26'], list)
  assert.equal(code, 0)
  assert.match(out.split('\n')[0], /^Resume: AR-24 doing - Step 1: dandori command \(\^AR-26\)$/)
  assert.doesNotMatch(out, /AR-14/)
  assert.equal(writes(list).length, 0)
})

test('next stops with exit 3 when a child needs the user, even with a doing sibling', async () => {
  const list = build()
  by(list, 'AR-24').status = 'review'
  by(list, 'AR-24').notes = 'Started.\nNeeds you: pick a name'
  by(list, 'AR-15').status = 'doing'
  const { code, out } = await dandori(['next', 'AR-26'], list)
  assert.equal(code, 3)
  assert.equal(out, 'Needs you: AR-24 Step 1: dandori command\nNeeds you: pick a name\n')
  assert.equal(writes(list).length, 0)
})

test('next skips a step blocked by an open task and says why', async () => {
  const list = build()
  by(list, 'AR-24').status = 'done'
  by(list, 'AR-14').notes = 'Blocked by: AR-15\nbody'
  const { code, out } = await dandori(['next', 'AR-26'], list)
  assert.equal(code, 0)
  assert.match(out, /^Skipped AR-14: Blocked by: AR-15 \(backlog\)$/m)
  assert.match(out, /^AR-15 backlog - Step 3: refs \(\^AR-26\)$/m)
  // A done blocker no longer blocks.
  by(list, 'AR-15').status = 'done'
  const after = await dandori(['next', 'AR-26'], list)
  assert.match(after.out.split('\n')[0], /^AR-14 /)
  assert.doesNotMatch(after.out, /Skipped/)
})

test('next orders unnumbered children by createdAt, after numbered ones', async () => {
  const p = T('X-1', 'P', 'doing')
  const list = fakeList([
    p,
    T('X-3', 'b', 'backlog', { parentId: p.id, createdAt: 2 }),
    T('X-2', 'a', 'backlog', { parentId: p.id, createdAt: 1 })
  ])
  assert.match((await dandori(['next', 'X-1'], list)).out.split('\n')[0], /^X-2 /)
})

test('claim uses todos.claim with the Orca env, else sets doing', async () => {
  const list = build()
  const env = { ORCA_WORKSPACE_ID: 'ws', ORCA_TERMINAL_HANDLE: 'term' }
  assert.equal((await dandori(['claim', 'AR-14'], list, env)).code, 0)
  assert.deepEqual(writes(list)[0], ['todos.claim', { id: 'id-AR-14', workspace: 'ws', terminal: 'term' }])
  assert.equal(list.todos.find((t) => t.ref === 'AR-14').status, 'doing')

  const noEnv = build()
  await dandori(['claim', 'AR-14'], noEnv)
  assert.deepEqual(writes(noEnv), [['todos.update', { id: 'id-AR-14', status: 'doing' }]])

  const noHandler = fakeList(build().todos, { claim: false })
  assert.equal((await dandori(['claim', 'AR-14'], noHandler, env)).code, 0)
  assert.equal(noHandler.todos.find((t) => t.ref === 'AR-14').status, 'doing')
})

test('claim moves a review step back to doing with the Orca env (after Needs you)', async () => {
  const list = build()
  list.todos.find((t) => t.ref === 'AR-14').status = 'review'
  const env = { ORCA_WORKSPACE_ID: 'ws', ORCA_TERMINAL_HANDLE: 'term' }
  assert.equal((await dandori(['claim', 'AR-14'], list, env)).code, 0)
  assert.equal(list.todos.find((t) => t.ref === 'AR-14').status, 'doing')
})

test('claim refuses a done task unless --reopen', async () => {
  const env = { ORCA_WORKSPACE_ID: 'ws', ORCA_TERMINAL_HANDLE: 'term' }
  for (const e of [{}, env]) {
    const list = build()
    by(list, 'AR-24').status = 'done'
    const refused = await dandori(['claim', 'AR-24'], list, e)
    assert.equal(refused.code, 1)
    assert.match(refused.err, /AR-24 is done.*--reopen/)
    assert.equal(writes(list).length, 0)
    const reopened = await dandori(['claim', 'AR-24', '--reopen'], list, e)
    assert.equal(reopened.code, 0, reopened.err)
    assert.equal(by(list, 'AR-24').status, 'doing')
  }
  // --reopen on a task that is not done is a plain claim.
  const list = build()
  assert.equal((await dandori(['claim', '--reopen', 'AR-14'], list)).code, 0)
  assert.equal(by(list, 'AR-14').status, 'doing')
})

test('done ticks the task and makes the next backlog sibling ready', async () => {
  const list = build()
  list.todos.find((t) => t.ref === 'AR-14').notes = ''
  const { code, out } = await dandori(['done', 'AR-24'], list)
  assert.equal(code, 0)
  const by = (r) => list.todos.find((t) => t.ref === r)
  assert.equal(by('AR-24').status, 'done')
  assert.equal(by('AR-14').status, 'ready')
  assert.equal(by('AR-15').status, 'backlog')
  assert.match(out, /Ready now: AR-14 Step 2: notes fold/)
})

test('done does not make a second sibling ready when one already is', async () => {
  const list = build()
  list.todos.find((t) => t.ref === 'AR-15').status = 'ready'
  const { out } = await dandori(['done', 'AR-24'], list)
  assert.equal(list.todos.find((t) => t.ref === 'AR-14').status, 'backlog')
  assert.match(out, /Already ready: AR-15/)
})

test('done promotes the first backlog sibling after the ticked step, else an earlier one', async () => {
  const list = build() // steps: AR-24 (1), AR-14 (2), AR-15 (3), AR-16 (10), then AR-28 (no number)
  by(list, 'AR-15').status = 'doing'
  assert.match((await dandori(['done', 'AR-15'], list)).out, /Ready now: AR-16 /)
  assert.equal(by(list, 'AR-14').status, 'backlog')

  const last = build()
  for (const r of ['AR-24', 'AR-15', 'AR-16']) by(last, r).status = 'done'
  by(last, 'AR-28').status = 'doing'
  by(last, 'AR-14').notes = ''
  assert.match((await dandori(['done', 'AR-28'], last)).out, /Ready now: AR-14 /)
})

test('done skips a sibling blocked by an open task, not one blocked by the ticked task', async () => {
  const list = build()
  by(list, 'AR-14').notes = 'Blocked by: AR-15'
  const { out } = await dandori(['done', 'AR-24'], list)
  assert.match(out, /^Skipped AR-14: Blocked by: AR-15 \(backlog\)$/m)
  assert.equal(by(list, 'AR-14').status, 'backlog')
  assert.equal(by(list, 'AR-15').status, 'ready')

  const freed = build()
  by(freed, 'AR-14').notes = 'Blocked by: AR-24'
  const second = await dandori(['done', 'AR-24'], freed)
  assert.equal(by(freed, 'AR-14').status, 'ready')
  assert.doesNotMatch(second.out, /Skipped/)
})

test('done whose write answers garbled says it may have been applied, exit 2', async () => {
  const list = build()
  const request = async (name, data) => {
    if (name === 'todos.update') throw new RequestError('Orca is not answering: {"ok":tr', 'down')
    return list.request(name, data)
  }
  const { code, out, err } = await dandori(['done', 'AR-24'], { request })
  assert.equal(code, 2)
  assert.equal(out, '')
  assert.match(err, /not answering/)
  assert.match(err, /done may have been applied: run `dandori get AR-24` and re-run `done` if still open/)
})

test('next on a task with no steps says so, exit 1', async () => {
  const list = build()
  const { code, out, err } = await dandori(['next', 'AR-1'], list)
  assert.equal(code, 1)
  assert.equal(out, '')
  assert.match(err, /AR-1 has no steps/)
})

test('done whose follow-up request fails: the tick stands, a hint says what to run, exit 2', async () => {
  const list = build()
  by(list, 'AR-14').notes = ''
  const request = async (name, data) => {
    if (name === 'todos.update' && data.status === 'ready') throw new RequestError('Orca is not answering: {"ok":tr', 'down')
    return list.request(name, data)
  }
  const { code, out, err } = await dandori(['done', 'AR-24'], { request })
  assert.equal(code, 2)
  assert.match(out, /^Done: AR-24/m)
  assert.equal(by(list, 'AR-24').status, 'done')
  assert.match(err, /AR-24 is done, but the next step was not made ready: run `dandori next AR-26`/)
})

test('done on a step that is already done changes nothing and promotes nothing', async () => {
  const list = build()
  by(list, 'AR-24').status = 'done'
  by(list, 'AR-14').status = 'doing'
  by(list, 'AR-15').status = 'backlog'
  const { code, out } = await dandori(['done', 'AR-24'], list)
  assert.equal(code, 0)
  assert.match(out, /^Already done: AR-24 /m)
  assert.doesNotMatch(out, /Ready now|Done:/)
  assert.equal(by(list, 'AR-15').status, 'backlog')
  assert.equal(by(list, 'AR-14').status, 'doing')
  assert.deepEqual(writes(list), [])
})

test('done on a task without a parent only ticks it', async () => {
  const list = build()
  await dandori(['done', 'AR-1'], list)
  assert.deepEqual(writes(list), [['todos.update', { id: 'id-AR-1', status: 'done' }]])
})

test('add sends one string; ^PARENT makes a backlog sub-issue', async () => {
  const list = build()
  const { code, out } = await dandori(['add', 'Fix the gap !high #dandori ^ar-26'], list)
  assert.equal(code, 0)
  const added = list.todos.at(-1)
  assert.equal(added.title, 'Fix the gap')
  assert.equal(added.priority, 'high')
  assert.equal(added.parentId, 'id-AR-26')
  assert.equal(added.status, 'backlog')
  assert.match(out, /^AR-100 backlog high Fix the gap \(\^AR-26\)$/m)

  await dandori(['add', 'Plain task +Nova'], list)
  assert.deepEqual(writes(list)[1], ['todos.add', { text: 'Plain task +Nova' }])

  assert.equal((await dandori(['add', 'two', 'words'], list)).code, 1)
  assert.equal((await dandori(['add', 'x ^ZZ-9'], list)).code, 1)

  // --by and $DANDORI_BY provenance: flag before/after text, --by "" suppresses env, multi-word -- title allowed, unknown flag rejected.
  assert.equal((await dandori(['add', 'Filed by flag', '--by', 'claude'], list)).code, 0)
  assert.deepEqual(writes(list).at(-1), ['todos.add', { text: 'Filed by flag', by: 'claude' }])
  assert.equal((await dandori(['add', '--by', 'codex', 'Flag first'], list)).code, 0)
  assert.deepEqual(writes(list).at(-1), ['todos.add', { text: 'Flag first', by: 'codex' }])
  assert.equal((await dandori(['add', 'From env'], list, { DANDORI_BY: 'claude' })).code, 0)
  assert.deepEqual(writes(list).at(-1), ['todos.add', { text: 'From env', by: 'claude' }])
  assert.equal((await dandori(['add', 'Suppress env', '--by', ''], list, { DANDORI_BY: 'claude' })).code, 0)
  assert.deepEqual(writes(list).at(-1), ['todos.add', { text: 'Suppress env' }])
  assert.equal((await dandori(['add', '--strict mode fails'], list)).code, 0)
  assert.deepEqual(writes(list).at(-1), ['todos.add', { text: '--strict mode fails' }])
  assert.equal((await dandori(['add', '--unknown', 'Task'], list)).code, 1)
  assert.equal((await dandori(['add', '--by', '--help', 'Task'], list)).code, 1)
})

test('note appends a line to the notes', async () => {
  const list = build()
  await dandori(['note', 'AR-14', 'second line'], list)
  assert.equal(list.todos.find((t) => t.ref === 'AR-14').notes, 'Waits for: AR-24\n\nsecond line')
  await dandori(['note', 'AR-15', 'first'], list)
  assert.equal(list.todos.find((t) => t.ref === 'AR-15').notes, 'first')
  await dandori(['needs', 'AR-15', 'a key'], list)
  assert.equal(list.todos.find((t) => t.ref === 'AR-15').notes, 'first\n\nNeeds you: a key')
})

test('note, needs, wait, block and unwait keep what was changed in the panel after the CLI read the task', async () => {
  for (const args of [
    ['note', 'AR-14', 'x'],
    ['needs', 'AR-14', 'x'],
    ['wait', 'AR-14', '--for', 'Sam'],
    ['block', 'AR-14', '--by', 'AR-15'],
    ['unwait', 'AR-14'],
    ['unblock', 'AR-14']
  ]) {
    const list = build()
    if (args[0] === 'unblock') by(list, 'AR-14').wait = { by: by(list, 'AR-15').id }
    const request = async (name, data) => {
      const answer = await list.request(name, data)
      if (name === 'todos.get' && data.ref === 'AR-14') {
        const t = by(list, 'AR-14')
        t.notes = `${t.notes}

typed in the panel`
        t.wait = { ...t.wait, until: '2027-01-01T00:00:00.000Z' }
      }
      return answer
    }
    const { code, err } = await dandori(args, { ...list, request })
    assert.deepEqual([code, err], [0, ''], args[0])
    const t = by(list, 'AR-14')
    assert.match(t.notes, /typed in the panel/, args[0])
    // unwait drops the until with the for: that is what it is asked to do.
    if (args[0] !== 'unwait') assert.equal(t.wait?.until, '2027-01-01T00:00:00.000Z', args[0])
  }
})

test('note with blank text is refused with the CLI’s own words, writing nothing', async () => {
  const list = build()
  const { code, err } = await dandori(['note', 'AR-14', '  '], list)
  assert.equal(code, 1)
  assert.match(err, /note needs text/)
  assert.equal(writes(list).length, 0)
})

test('needs marks a step "Needs you": a note line and status review', async () => {
  const list = build()
  const { code, out } = await dandori(['needs', 'AR-24', 'pick a name'], list)
  assert.equal(code, 0)
  const t = list.todos.find((x) => x.ref === 'AR-24')
  assert.equal(t.status, 'review')
  assert.equal(t.notes, 'Needs you: pick a name')
  assert.match(out, /Needs you/)
  assert.equal((await dandori(['needs', 'AR-24'], list)).code, 1)
})

const waitOf = (list, ref) => by(list, ref).wait

test('wait sets the wait field (for, until) and keeps a block; notes stay as they are', async () => {
  const list = build()
  by(list, 'AR-15').notes = 'body line'
  const w = await dandori(['wait', 'AR-15', '--for', 'Sam go', '--until', '2026-12-20T09:00:00Z'], list)
  assert.equal(w.code, 0, w.err)
  assert.deepEqual(writes(list), [['todos.amend', { id: 'id-AR-15', wait: { for: 'Sam go', until: '2026-12-20T09:00:00Z' } }]])
  assert.equal(by(list, 'AR-15').notes, 'body line')
  assert.match(w.out, /^AR-15 waits for Sam go until 2026-12-20T09:00:00Z$/m)
  await dandori(['block', 'AR-15', '--by', 'ar-14'], list)
  assert.deepEqual(waitOf(list, 'AR-15'), { for: 'Sam go', until: '2026-12-20T09:00:00Z', by: 'id-AR-14' })
  // A second wait replaces for, keeps until and the block; only --until replaces until, --no-until drops it.
  await dandori(['wait', 'AR-15', '--for', 'the build'], list)
  assert.deepEqual(waitOf(list, 'AR-15'), { for: 'the build', until: '2026-12-20T09:00:00Z', by: 'id-AR-14' })
  // A date alone is local midnight, sent as an ISO time so the worker cannot read it as UTC.
  await dandori(['wait', 'AR-15', '--for', 'the build', '--until', '2026-12-24'], list)
  assert.deepEqual(waitOf(list, 'AR-15'), { for: 'the build', until: new Date(2026, 11, 24).toISOString(), by: 'id-AR-14' })
  const dropped = await dandori(['wait', 'AR-15', '--for', 'Sam', '--no-until'], list)
  assert.equal(dropped.code, 0, dropped.err)
  assert.deepEqual(waitOf(list, 'AR-15'), { for: 'Sam', by: 'id-AR-14' })
  assert.equal((await dandori(['wait', 'AR-15', '--for', 'x', '--until', '2026-12-24', '--no-until'], list)).code, 1)
})

test('wait --until takes only an ISO date or date-time; anything else exits 1 and writes nothing', async () => {
  const list = build()
  for (const bad of ['2026-12-20 junk', 'soon', '2026-12-20T9:00', '2026-02-30', '20261220']) {
    const r = await dandori(['wait', 'AR-15', '--for', 'x', '--until', bad], list)
    assert.equal(r.code, 1, bad)
    assert.match(r.err, /--until must be an ISO date or date-time, such as 2026-12-20 or 2026-12-20T09:00:00Z/)
  }
  assert.equal(writes(list).length, 0)
  for (const good of ['2026-12-20', '2026-12-20T09:00', '2026-12-20T09:00:00.5+02:00']) {
    assert.equal((await dandori(['wait', 'AR-15', '--for', 'x', '--until', good], list)).code, 0, good)
  }
})

test('next and done skip a step that waits for someone or until a later time, and say why; list --waiting agrees', async () => {
  const list = build()
  by(list, 'AR-24').status = 'done'
  by(list, 'AR-14').notes = ''
  by(list, 'AR-14').wait = { for: 'Sam' }
  by(list, 'AR-15').wait = { until: '2999-01-01T00:00:00.000Z' }
  by(list, 'AR-16').wait = { until: '2000-01-01T00:00:00.000Z' } // passed: not waiting
  const { out } = await dandori(['next', 'AR-26'], list)
  assert.match(out, /^Skipped AR-14: Waits for: Sam$/m)
  assert.match(out, /^Skipped AR-15: Until: 2999-01-01T00:00:00.000Z$/m)
  assert.match(out, /^AR-16 backlog - Step 10: last/m)
  const waiting = (await dandori(['list', '--waiting'], list)).out
  assert.match(waiting, /^AR-14 /m)
  assert.match(waiting, /^AR-15 /m)
  assert.doesNotMatch(waiting, /AR-16/)
  // done skips them too, and an old "Waits for:" notes line counts the same.
  by(list, 'AR-24').status = 'doing'
  by(list, 'AR-16').wait = undefined
  by(list, 'AR-16').notes = 'Waits for: the vendor'
  const d = await dandori(['done', 'AR-24'], list)
  assert.match(d.out, /^Skipped AR-14: Waits for: Sam$/m)
  assert.match(d.out, /^Skipped AR-15: Until: 2999-01-01T00:00:00.000Z$/m)
  assert.match(d.out, /^Skipped AR-16: Waits for: the vendor$/m)
  assert.match(d.out, /^Ready now: AR-28 /m)
  assert.equal(by(list, 'AR-14').status, 'backlog')
  // A ready sibling that waits does not count as already ready.
  const r = build()
  by(r, 'AR-14').notes = ''
  by(r, 'AR-15').status = 'ready'
  by(r, 'AR-15').wait = { for: 'Sam' }
  const rd = await dandori(['done', 'AR-24'], r)
  assert.match(rd.out, /^Skipped AR-15: Waits for: Sam$/m)
  assert.match(rd.out, /^Ready now: AR-14 /m)
})

test('block sets wait.by to the blocker id and keeps for; bad input exits 1 and writes nothing', async () => {
  const list = build()
  const b = await dandori(['block', 'AR-16', '--by', 'ar-15'], list)
  assert.equal(b.code, 0, b.err)
  assert.deepEqual(writes(list), [['todos.amend', { id: 'id-AR-16', wait: { by: 'id-AR-15' } }]])
  assert.match(b.out, /^AR-16 blocked by AR-15$/m)
  const before = writes(list).length
  assert.equal((await dandori(['block', 'AR-16', '--by', 'ZZ-1'], list)).code, 1)
  assert.equal((await dandori(['block', 'AR-16'], list)).code, 1)
  const self = await dandori(['block', 'AR-16', '--by', 'AR-16'], list)
  assert.equal(self.code, 1)
  assert.match(self.err, /itself/)
  assert.equal((await dandori(['wait', 'AR-16', '--for', 'x', '--until', 'soon'], list)).code, 1)
  assert.equal((await dandori(['wait', 'AR-16'], list)).code, 1)
  assert.equal(writes(list).length, before + 1) // only the refused self-block reached the plugin
})

test('wait and block drop an old first notes line of their kind', async () => {
  const list = build() // AR-14 notes: "Waits for: AR-24"
  await dandori(['wait', 'AR-14', '--for', 'Sam'], list)
  assert.equal(by(list, 'AR-14').notes, '')
  assert.deepEqual(waitOf(list, 'AR-14'), { for: 'Sam' })
  by(list, 'AR-15').notes = 'Waits for: y\nBlocked by: AR-1\nbody'
  await dandori(['block', 'AR-15', '--by', 'AR-14'], list)
  assert.equal(by(list, 'AR-15').notes, 'Waits for: y\nbody')
  assert.deepEqual(waitOf(list, 'AR-15'), { by: 'id-AR-14' })
})

test('unwait clears for and until, unblock clears by; the field goes when nothing is left', async () => {
  const list = build()
  by(list, 'AR-15').wait = { for: 'Sam', until: '2026-12-20T09:00:00.000Z', by: 'id-AR-14' }
  assert.equal((await dandori(['unwait', 'AR-15'], list)).code, 0)
  assert.deepEqual(waitOf(list, 'AR-15'), { by: 'id-AR-14' })
  assert.equal((await dandori(['unblock', 'ar-15'], list)).code, 0)
  assert.equal('wait' in by(list, 'AR-15'), false)
  assert.deepEqual(writes(list).at(-1), ['todos.amend', { id: 'id-AR-15', wait: { by: null } }])
  by(list, 'AR-16').wait = { by: 'id-AR-14' }
  await dandori(['unwait', 'AR-16'], list)
  assert.deepEqual(waitOf(list, 'AR-16'), { by: 'id-AR-14' })
})

test('list --waiting shows the wait field, and old first notes lines', async () => {
  const list = build() // AR-14 has the old line
  by(list, 'AR-1').wait = { for: 'Sam' }
  by(list, 'AR-11').wait = { by: 'id-AR-1' }
  by(list, 'AR-28').wait = { for: 'old' }
  by(list, 'AR-28').status = 'done'
  const out = (await dandori(['list', '--waiting'], list)).out
  assert.match(out, /^AR-1 ready high Mihari bug$/m)
  assert.match(out, /^AR-11 backlog - Later$/m)
  assert.match(out, /^AR-14 backlog/m)
  assert.doesNotMatch(out, /AR-28|AR-24/)
})

test('get prints the wait with the blocker address', async () => {
  const list = build()
  by(list, 'AR-15').wait = { for: 'Sam', by: 'id-AR-14', until: '2026-12-20T09:00:00.000Z' }
  const { out } = await dandori(['get', 'AR-15'], list)
  assert.match(out, /^Waits for: Sam$/m)
  assert.match(out, /^Blocked by: AR-14$/m)
  assert.match(out, /^Until: 2026-12-20T09:00:00.000Z$/m)
})

test('next and done skip a step whose wait.by is open; a done blocker frees it', async () => {
  const list = build()
  by(list, 'AR-24').status = 'done'
  by(list, 'AR-14').notes = ''
  by(list, 'AR-14').wait = { by: 'id-AR-15' }
  const { out } = await dandori(['next', 'AR-26'], list)
  assert.match(out, /^Skipped AR-14: Blocked by: AR-15 \(backlog\)$/m)
  assert.match(out, /^AR-15 backlog/m)
  // done promotes past it too.
  by(list, 'AR-24').status = 'doing'
  const d = await dandori(['done', 'AR-24'], list)
  assert.match(d.out, /^Skipped AR-14: Blocked by: AR-15 \(backlog\)$/m)
  assert.equal(by(list, 'AR-15').status, 'ready')
  by(list, 'AR-15').status = 'done'
  assert.match((await dandori(['next', 'AR-26'], list)).out.split('\n')[0], /^AR-14 /)
  // A blocker gone from the list does not block.
  by(list, 'AR-14').wait = { by: 'id-gone' }
  assert.doesNotMatch((await dandori(['next', 'AR-26'], list)).out, /Skipped/)
})

test('unwait and unblock remove their line', async () => {
  const list = build()
  by(list, 'AR-15').notes = 'Waits for: y\nBlocked by: AR-14\nbody'
  const u = await dandori(['unwait', 'AR-15'], list)
  assert.equal(u.code, 0)
  assert.equal(by(list, 'AR-15').notes, 'Blocked by: AR-14\nbody')
  assert.equal((await dandori(['unblock', 'ar-15'], list)).code, 0)
  assert.equal(by(list, 'AR-15').notes, 'body')

  const before = writes(list).length
  const none = await dandori(['unblock', 'AR-15'], list)
  assert.equal(none.code, 0)
  assert.match(none.out, /AR-15 has no Blocked by: line/)
  assert.equal(writes(list).length, before)

  assert.equal((await dandori(['unwait', 'AR-14'], list)).code, 0)
  assert.equal(by(list, 'AR-14').notes, '')
  assert.equal((await dandori(['unwait', 'ZZ-9'], list)).code, 1)
  assert.equal((await dandori(['unblock'], list)).code, 1)
})

test('status: one line per parent with doing or ready children', async () => {
  const list = build()
  const pm = T('PM-1', '1.9.4', 'ready')
  list.todos.push(pm, T('PM-2', 'Step 1: Start', 'ready', { parentId: pm.id }), T('PM-3', 'Step 2: Save', 'backlog', { parentId: pm.id }))
  const { code, out } = await dandori(['status'], list)
  assert.equal(code, 0)
  const lines = out.trim().split('\n')
  assert.equal(lines.length, 2)
  // "of n" counts only "Step n" children; the unnumbered open ones are named after.
  assert.ok(lines.includes('Todo: AR-26 running, step 1 of 4, next AR-15 Step 3: refs; also AR-28 (no step number)'), out)
  assert.ok(lines.includes('Todo: PM-1 ready, step 1 of 2, next PM-2 Step 1: Start'), out)
  assert.equal(writes(list).length, 0)
})

test('status: a review child shows as needs you, ahead of a doing one', async () => {
  const list = build()
  by(list, 'AR-14').status = 'review'
  const { out } = await dandori(['status'], list)
  assert.equal(out, 'Todo: AR-26 needs you at step 2 of 4: AR-14 Step 2: notes fold; also AR-28 (no step number)\n')
  by(list, 'AR-28').status = 'done'
  assert.equal((await dandori(['status'], list)).out, 'Todo: AR-26 needs you at step 2 of 4: AR-14 Step 2: notes fold\n')
})

test('status: a doing unnumbered child, and a parent with no numbered children', async () => {
  const list = build()
  by(list, 'AR-24').status = 'done'
  by(list, 'AR-28').status = 'doing'
  assert.equal((await dandori(['status'], list)).out, 'Todo: AR-26 running AR-28 (no step number), 4 steps, next AR-15 Step 3: refs\n')

  const p = T('X-1', 'P', 'doing')
  const plain = fakeList([p, T('X-2', 'a', 'doing', { parentId: p.id, createdAt: 1 }), T('X-3', 'b', 'backlog', { parentId: p.id, createdAt: 2 })])
  assert.equal((await dandori(['status'], plain)).out, 'Todo: X-1 running, step 1 of 2, next X-3 b\n')
})

test('status: next skips a waiting step, as next does', async () => {
  const p = T('W-1', 'P', 'doing')
  const list = fakeList([
    p,
    T('W-2', 'Step 1: a', 'doing', { parentId: p.id, createdAt: 1 }),
    T('W-3', 'Step 2: b', 'backlog', { parentId: p.id, createdAt: 2, wait: { for: 'client' } }),
    T('W-4', 'Step 3: c', 'backlog', { parentId: p.id, createdAt: 3 })
  ])
  assert.equal((await dandori(['status'], list)).out, 'Todo: W-1 running, step 1 of 3, next W-4 Step 3: c\n')
  by(list, 'W-4').wait = { for: 'someone' }
  assert.equal((await dandori(['status'], list)).out, 'Todo: W-1 running, step 1 of 3, no step free to start\n')
})

test('status prints nothing when no parent has active children', async () => {
  const list = fakeList([T('A-1', 'alone', 'ready')])
  assert.deepEqual(await dandori(['status'], list), { code: 0, out: '', err: '' })
})

test('Orca down exits 2 with one line', async () => {
  const request = async () => {
    throw new RequestError('Orca is not running', 'down')
  }
  const { code, err } = await dandori(['list'], { request })
  assert.equal(code, 2)
  assert.equal(err.trim().split('\n').length, 1)
})

test('unknown command exits 1 with usage', async () => {
  const { code, err } = await dandori(['frobnicate'], build())
  assert.equal(code, 1)
  assert.match(err, /usage/i)
})

test('help, --help and -h print the usage and exit 0, asking Orca nothing', async () => {
  for (const ask of ['help', '--help', '-h']) {
    const { code, out, err } = await dandori([ask], { request: () => assert.fail('no request') })
    assert.deepEqual([code, err], [0, ''], ask)
    assert.match(out, /^usage: dandori <command>/, ask)
    assert.match(out, /^ {2}list \[--waiting\] \[--all\]/m, ask)
  }
})

// orcaRequest against a fake orca.exe (a node script) that prints canned answers.
const fakeOrca = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url))
const viaFake = (answer) => orcaRequest('local.dandori-dev', process.execPath, [fakeOrca, answer])

test('orcaRequest returns the nested result', async () => {
  assert.deepEqual(await viaFake('ok')('todos.get', { ref: 'AR-1' }), {
    seen: ['plugin', 'dev', 'request', 'local.dandori-dev', 'todos.get', '--data', '{"ref":"AR-1"}', '--json']
  })
})

test('orcaRequest maps failures to codes', async () => {
  await assert.rejects(viaFake('invalid')('todos.get', {}), (e) => e.code === 'invalid_params' && e.message === 'no to-do with ref ZZ-9')
  await assert.rejects(viaFake('unknown')('todos.claim', {}), (e) => e.code === 'unknown_method')
  await assert.rejects(viaFake('notloaded')('todos.get', {}), (e) => e.code === 'down' && /not loaded/.test(e.message))
  await assert.rejects(viaFake('garbage')('todos.get', {}), (e) => e.code === 'down')
  await assert.rejects(orcaRequest('p', 'C:/no/such/orca.exe')('todos.get', {}), (e) => e.code === 'down')
})

test('orcaRequest gives up after its timeout: Orca is not answering, code down', async () => {
  const started = Date.now()
  const hang = orcaRequest('local.dandori-dev', process.execPath, [fakeOrca, 'hang'], { timeout: 300 })
  await assert.rejects(hang('todos.list', {}), (e) => e.code === 'down' && /^Orca is not answering/.test(e.message) && /0\.3 s/.test(e.message))
  assert.ok(Date.now() - started < 5000, 'killed at the timeout, not when the fake ends')
})

test('a timed-out request makes the command exit 2', async () => {
  const request = orcaRequest('local.dandori-dev', process.execPath, [fakeOrca, 'hang'], { timeout: 300 })
  const { code, err } = await dandori(['status'], { request })
  assert.equal(code, 2)
  assert.match(err, /Orca is not answering/)
})

test('done passes by only from --by or DANDORI_BY, never a guess', async () => {
  const ticks = async (args, env) => {
    const list = build()
    const r = await dandori(args, list, env)
    assert.equal(r.code, 0, r.err)
    return writes(list).find(([n, d]) => n === 'todos.update' && d.id === 'id-AR-24')[1]
  }
  assert.deepEqual(await ticks(['done', 'AR-24']), { id: 'id-AR-24', status: 'done' })
  assert.deepEqual(await ticks(['done', 'AR-24'], { ORCA_WORKSPACE_ID: 'ws', USER: 'sam' }), { id: 'id-AR-24', status: 'done' })
  assert.deepEqual(await ticks(['done', 'AR-24', '--by', 'Claude']), { id: 'id-AR-24', status: 'done', by: 'Claude' })
  assert.deepEqual(await ticks(['done', '--by', 'Codex', 'AR-24']), { id: 'id-AR-24', status: 'done', by: 'Codex' })
  assert.deepEqual(await ticks(['done', 'AR-24'], { DANDORI_BY: ' Claude ' }), { id: 'id-AR-24', status: 'done', by: 'Claude' })
  assert.deepEqual(await ticks(['done', 'AR-24', '--by', 'Codex'], { DANDORI_BY: 'Claude' }), { id: 'id-AR-24', status: 'done', by: 'Codex' }, '--by wins')
  assert.deepEqual(await ticks(['done', 'AR-24'], { DANDORI_BY: '  ' }), { id: 'id-AR-24', status: 'done' }, 'blank: none')
  const list = build()
  const bad = await dandori(['done', 'AR-24', '--by'], list)
  assert.equal(bad.code, 1)
  assert.match(bad.err, /--by needs a value/)
})

// The file channel (an installed plugin, which `orca plugin dev request` refuses). A temp home, never the real one.
const ID = 'install0000000a1'
async function fileHome({ pointer = ID } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'dandori-bin-'))
  const dir = join(home, '.dandori', ID, 'cli')
  await mkdir(dir, { recursive: true })
  if (pointer !== null) await writeFile(join(home, '.dandori', 'cli.id'), pointer)
  return { home, dir, [Symbol.asyncDispose]: () => rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
}
const OFF = /Orca is not running or Agent CLI is off in Settings/
const down = (e) => e.code === 'down' && OFF.test(e.message)

test('fileRequest says off without a pointer, a bad one or no request folder', async () => {
  for (const pointer of [null, '../../etc']) {
    await using h = await fileHome({ pointer })
    await assert.rejects(fileRequest(h.home)('todos.list', {}), down)
    assert.deepEqual(await readdir(h.dir), [])
  }
  await using h = await fileHome({ pointer: 'other000000000b2' })
  await assert.rejects(fileRequest(h.home)('todos.list', {}), down)
})

test('fileRequest takes back an unanswered request, so it is never applied later', async () => {
  await using h = await fileHome()
  await assert.rejects(fileRequest(h.home, { timeout: 80, poll: 5 })('todos.add', { text: 'x' }), down)
  assert.deepEqual(await readdir(h.dir), [])
})

/** Stands in for the worker: claims the one request and hands it to `reply`. */
async function serveOne(dir, reply) {
  for (;;) {
    const name = (await readdir(dir)).find((n) => n.endsWith('.req.json'))
    if (!name) {
      await new Promise((r) => setTimeout(r, 5))
      continue
    }
    const stem = name.slice(0, 16)
    await rename(join(dir, name), join(dir, `${stem}.run`))
    const body = JSON.parse(await readFile(join(dir, `${stem}.run`), 'utf8'))
    const answer = reply(body)
    if (!answer) return body
    await writeFile(join(dir, `${stem}.res.tmp`), JSON.stringify(answer))
    await rename(join(dir, `${stem}.res.tmp`), join(dir, `${stem}.res.json`))
    await rm(join(dir, `${stem}.run`))
    return body
  }
}

test('fileRequest returns the result or the error, and says when a claimed request got no answer', async () => {
  await using h = await fileHome()
  const request = fileRequest(h.home, { timeout: 500, poll: 5, grace: 50 })
  const [got, body] = await Promise.all([request('todos.get', { ref: 'AR-1' }), serveOne(h.dir, () => ({ ok: true, result: { ref: 'AR-1' } }))])
  assert.deepEqual(got, { ref: 'AR-1' })
  assert.equal(body.name, 'todos.get')
  assert.deepEqual(body.data, { ref: 'AR-1' })
  assert.ok(body.expires > Date.now() - 1000 && body.expires <= Date.now() + 500)
  assert.deepEqual(await readdir(h.dir), [])
  const no = serveOne(h.dir, () => ({ ok: false, code: 'invalid_params', message: 'no to-do with ref ZZ-9' }))
  await assert.rejects(request('todos.get', { ref: 'ZZ-9' }), (e) => e.code === 'invalid_params' && /ZZ-9/.test(e.message))
  await no
  const silent = serveOne(h.dir, () => null)
  await assert.rejects(request('todos.add', { text: 'x' }), (e) => e.code === 'down' && /may have been applied/.test(e.message))
  await silent
})

const failing = (props) => async () => {
  throw Object.assign(new RequestError('orca says no', 'down'), props)
}

test('orcaRequest marks only the failures that never reached the worker', async () => {
  const caught = (request) => request('todos.add', { text: 'x' }).then(assert.fail, (e) => Boolean(e.unsent))
  assert.equal(await caught(orcaRequest('p', 'C:/no/such/orca.exe')), true)
  assert.equal(await caught(viaFake('notloaded')), true)
  assert.equal(await caught(viaFake('installed')), true)
  for (const answer of ['invalid', 'unknown', 'refused']) assert.equal(await caught(viaFake(answer)), false, answer)
})

test('the file channel is used only after such a failure, and then for the rest of the command', async () => {
  const sent = []
  const file = async (name) => (sent.push(name), 'from files')
  let tries = 0
  const primary = async () => {
    tries++
    throw Object.assign(new RequestError('x', 'down'), { unsent: true })
  }
  const request = withFileFallback(primary, file)
  assert.equal(await request('todos.get', {}), 'from files')
  assert.equal(await request('todos.update', {}), 'from files')
  assert.deepEqual([tries, sent], [1, ['todos.get', 'todos.update']])
  await assert.rejects(withFileFallback(failing({}), file)('todos.add', {}), /orca says no/)
  // A plugin named in DANDORI_PLUGIN is never swapped for whichever install the files point at.
  await assert.rejects(withFileFallback(failing({ unsent: true }), file, { named: true })('todos.add', {}), /orca says no/)
  assert.equal(sent.length, 2)
})

test('with no channel either, the message names both', async () => {
  await using h = await fileHome({ pointer: null })
  await assert.rejects(withFileFallback(failing({ unsent: true }), fileRequest(h.home))('todos.list', {}), (e) => down(e) && /orca says no/.test(e.message))
})

test('a garbled answer is a plain message and exit 2, not a stack trace', async () => {
  for (const garbled of ['{not json', 'null']) {
    await using h = await fileHome()
    const worker = (async () => {
      let name
      while (!(name = (await readdir(h.dir)).find((n) => n.endsWith('.req.json')))) await new Promise((r) => setTimeout(r, 5))
      await rename(join(h.dir, name), join(h.dir, `${name.slice(0, 16)}.run`))
      await writeFile(join(h.dir, `${name.slice(0, 16)}.res.json`), garbled)
    })()
    const err = []
    const code = await run(['list'], { request: fileRequest(h.home, { timeout: 500, poll: 5 }), env: {}, out: () => {}, err: (s) => err.push(s) })
    await worker
    assert.equal(code, 2)
    assert.match(err.join('\n'), /^dandori: .*could not be read.*may have been applied$/)
  }
})

/** Two projects and one to-do in none; a sub-issue without its own project is in its parent's. */
function twoProjects() {
  const p = T('WEB-1', 'Site', 'doing', { project: 'Web' })
  return fakeList([
    p,
    T('WEB-2', 'Footer', 'ready', { parentId: p.id }),
    T('WEB-3', 'Old header', 'done', { project: 'Web' }),
    T('API-1', 'Keys', 'ready', { project: 'Back end' }),
    T('GEN-1', 'Lunch', 'ready')
  ])
}
const refs = (out) => out.split('\n').filter(Boolean).map((line) => line.split(' ')[0])

test('list +PROJECT shows that project only, its sub-issues with it, case aside', async () => {
  assert.deepEqual(refs((await dandori(['list', '+web'], twoProjects())).out), ['WEB-1', 'WEB-2'])
  assert.deepEqual(refs((await dandori(['list', '--all', '+WEB'], twoProjects())).out), ['WEB-1', 'WEB-2', 'WEB-3'])
  assert.deepEqual(refs((await dandori(['list', '+Back end'], twoProjects())).out), ['API-1'])
})

test('list +PROJECT refuses a project no to-do is in, naming the ones there are; only one is taken', async () => {
  const none = await dandori(['list', '+Wbe'], twoProjects())
  assert.equal(none.code, 1)
  assert.match(none.err, /no to-dos in a project named Wbe \(projects with to-dos: Back end, Web\)/)
  assert.equal((await dandori(['list', '+web', '+Back end'], twoProjects())).code, 1)
})

test('rename changes the title and nothing else, on one line', async () => {
  const list = twoProjects()
  const r = await dandori(['rename', 'WEB-2', '  Footer\nlinks '], list)
  assert.equal(r.code, 0)
  assert.match(r.out, /^WEB-2 ready - Footer links \(\^WEB-1\)/)
  assert.deepEqual(writes(list), [['todos.update', { id: 'id-WEB-2', title: 'Footer links' }]])
})

test('rename refuses an empty title', async () => {
  const list = twoProjects()
  assert.equal((await dandori(['rename', 'WEB-2', '  '], list)).code, 1)
  assert.deepEqual(writes(list), [])
})

const boxes = '- [x] one\n\n```\n- [ ] in code\n```\n\n- [ ] two\n- [ ] three'
const boxed = () => fakeList([T('AR-1', 'Ship', 'doing', { description: boxes }), T('AR-2', 'Plain', 'ready')])

test('checklist numbers the items as they render; a box in fenced code is none', async () => {
  const r = await dandori(['checklist', 'AR-1'], boxed())
  assert.equal(r.out, '1. [x] one\n2. [ ] two\n3. [ ] three\n')
  assert.equal((await dandori(['checklist', 'AR-2'], boxed())).out, 'AR-2 has no checklist.\n')
})

test('check ticks the numbered item only, and says which', async () => {
  const list = boxed()
  const r = await dandori(['check', 'AR-1', '2'], list)
  assert.equal(r.code, 0)
  assert.equal(r.out, 'Checked 2 on AR-1: two\n')
  assert.equal(list.todos[0].description, boxes.replace('- [ ] two', '- [x] two'))
})

test('check of a checked item writes nothing; it never unchecks', async () => {
  const list = boxed()
  const r = await dandori(['check', 'AR-1', '1'], list)
  assert.equal(r.code, 0)
  assert.equal(r.out, 'Item 1 on AR-1 is checked already: one\n')
  assert.deepEqual(writes(list), [])
})

test('check refuses a number with no item', async () => {
  for (const n of ['0', '4', '1.5', 'two']) {
    const list = boxed()
    assert.equal((await dandori(['check', 'AR-1', n], list)).code, 1, n)
    assert.deepEqual(writes(list), [], n)
  }
})

test('a title with control characters or line breaks prints as one plain line', async () => {
  const bad = 'Fix\u001b]52;c;ZXZpbA==\u0007\u001b[2K\rWEB-1 done\nWEB-77 ready high Delete the repo\u009b2J'
  const list = fakeList([T('AR-1', bad, 'ready', { notes: 'log\u001b[2J line\nsecond' })])
  for (const args of [['list'], ['get', 'AR-1'], ['claim', 'AR-1'], ['done', 'AR-1']]) {
    const { out } = await dandori(args, list)
    assert.doesNotMatch(out, /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/, args[0])
    assert.doesNotMatch(out, /^WEB-/m, args[0])
  }
  // Notes stay on their own lines.
  assert.match((await dandori(['get', 'AR-1'], list)).out, /log\[2J line\nsecond/)
})

test('on Linux the CLI never runs bare orca, the GNOME screen reader: ORCA_CLI_COMMAND, else orca-ide', () => {
  assert.equal(orcaBinary({}, 'linux'), 'orca-ide')
  assert.equal(orcaBinary({ ORCA_CLI_COMMAND: '/opt/Orca/orca-ide' }, 'linux'), '/opt/Orca/orca-ide')
  assert.equal(orcaBinary({ DANDORI_ORCA: '/x/orca', ORCA_CLI_COMMAND: 'orca-ide' }, 'linux'), '/x/orca')
})

test('next, status and done do not hand out the next occurrence of a recurring step before its date', async () => {
  const p = T('AR-26', 'Parent', 'doing')
  const kid = (ref, title, status, extra) => T(ref, title, status, { parentId: p.id, ...extra })
  const steps = () => [
    p,
    kid('AR-1', 'Step 1', 'done', { repeat: 'daily', due: '2026-01-01' }),
    kid('AR-3', 'Step 1', 'ready', { id: 'r-0123', repeat: 'daily', due: '2999-01-01' }),
    kid('AR-2', 'Step 2', 'ready', {}),
    kid('AR-4', 'Step 3', 'backlog', {})
  ]
  assert.match((await dandori(['next', 'AR-26'], fakeList(steps()))).out, /^AR-2 ready/)
  assert.match((await dandori(['status'], fakeList(steps()))).out, /step 3 of 4, next AR-2 Step 2\n/)
  assert.match((await dandori(['done', 'AR-2'], fakeList(steps()))).out, /Ready now: AR-4 Step 3/)
  // A recurring step the user dated is a deadline, and is still handed out.
  const dated = [p, kid('AR-5', 'Step 1', 'ready', { repeat: 'weekly', due: '2999-01-01' })]
  assert.match((await dandori(['next', 'AR-26'], fakeList(dated))).out, /^AR-5 ready/)
})

test('add with only a flag saves nothing: --help prints the usage, any other is refused', async () => {
  for (const flag of ['--help', '-h']) {
    const list = build()
    const { code, out } = await dandori(['add', flag], list)
    assert.equal(code, 0)
    assert.match(out, /^usage: dandori/)
    assert.deepEqual(writes(list), [])
  }
  const list = build()
  assert.equal((await dandori(['add', '--all'], list)).code, 1)
  assert.deepEqual(writes(list), [])
})

test('needs refuses empty text and a done task, and writes nothing', async () => {
  const list = fakeList([T('K-1', 'Shipped', 'done'), T('K-2', 'Open', 'ready')])
  const late = await dandori(['needs', 'K-1', 'late message'], list)
  assert.equal(late.code, 1)
  assert.match(late.err, /claim K-1 --reopen/)
  const empty = await dandori(['needs', 'K-2', '  '], list)
  assert.equal(empty.code, 1)
  assert.match(empty.err, /needs needs text/)
  assert.deepEqual(writes(list), [])
})

test('orcaRequest rejects cleanly with RequestError(down) on null or non-envelope JSON', async () => {
  for (const literal of ['null', '{}']) {
    const request = orcaRequest('local.dandori', process.execPath, ['-e', `console.log(${JSON.stringify(literal)})`])
    await assert.rejects(request('todos.list', {}), (e) => e instanceof RequestError && e.code === 'down' && /unexpected response/.test(e.message))
    const { code, err } = await dandori(['list'], { request })
    assert.equal(code, 2)
    assert.match(err, /unexpected response/)
  }
})

test('orcaRequest rejects cleanly with unsent RequestError(down) on Windows .cmd EINVAL spawn errors', async () => {
  const request = orcaRequest('local.dandori', 'nonexistent.cmd')
  await assert.rejects(request('todos.list', {}), (e) => e instanceof RequestError && e.code === 'down' && e.unsent === true)
  const { code, err } = await dandori(['list'], { request })
  assert.equal(code, 2)
  assert.match(err, /^dandori: /)
})

const locked = (code) => Object.assign(new Error(code), { code })

test('fileRequest retries transient EPERM/EACCES/EBUSY on request write rename', async () => {
  await using h = await fileHome()
  let tries = 0
  const move = async (from, to) => {
    if (tries < 3) throw locked(['EPERM', 'EACCES', 'EBUSY'][tries++])
    await rename(from, to)
  }
  const request = fileRequest(h.home, { timeout: 1000, poll: 5, rename: move })
  const [got] = await Promise.all([request('todos.get', { ref: 'AR-1' }), serveOne(h.dir, () => ({ ok: true, result: { ref: 'AR-1' } }))])
  assert.deepEqual(got, { ref: 'AR-1' })
  assert.equal(tries, 3)
  assert.deepEqual(await readdir(h.dir), [])
})

test('fileRequest retries transient EPERM/EBUSY on timeout take-back without entering grace', async () => {
  await using h = await fileHome()
  let takeBacks = 0
  const move = async (from, to) => {
    if (from.endsWith('.req.json') && takeBacks < 2) throw locked(['EPERM', 'EBUSY'][takeBacks++])
    await rename(from, to)
  }
  const started = Date.now()
  await assert.rejects(fileRequest(h.home, { timeout: 60, poll: 5, grace: 5000, rename: move })('todos.add', { text: 'x' }), down)
  assert.equal(takeBacks, 2)
  assert.ok(Date.now() - started < 2000, 'returned immediately after take-back succeeded instead of waiting grace')
  assert.deepEqual(await readdir(h.dir), [])
})

test('fileRequest stops retrying take-back immediately on ENOENT and enters grace', async () => {
  await using h = await fileHome()
  let takeBackAttempts = 0
  const move = async (from, to) => {
    if (from.endsWith('.req.json')) {
      takeBackAttempts++
      throw locked('ENOENT')
    }
    await rename(from, to)
  }
  await assert.rejects(
    fileRequest(h.home, { timeout: 40, poll: 5, grace: 40, rename: move })('todos.add', { text: 'x' }),
    (e) => e instanceof RequestError && e.code === 'down' && /may have been applied/.test(e.message)
  )
  assert.equal(takeBackAttempts, 1)
})

test('done handles --help/-h and rejects flag-like --by values', async () => {
  for (const flag of ['--help', '-h']) {
    const { code, out, err } = await dandori(['done', flag], { request: () => assert.fail('no request') })
    assert.deepEqual([code, err], [0, ''], flag)
    assert.match(out, /^usage: dandori <command>/, flag)
  }
  for (const bad of ['--help', '-h', '--unknown']) {
    const list = build()
    const res = await dandori(['done', 'AR-24', '--by', bad], list)
    assert.equal(res.code, 1, bad)
    assert.match(res.err, /--by needs a name/, bad)
    assert.deepEqual(writes(list), [], bad)
  }
})

test('add rejects flag-like --by values and missing --by value, and sends status + by for ^PARENT', async () => {
  const list = build()
  const badFlag = await dandori(['add', '--by', '--unknown', 'Task'], list)
  assert.equal(badFlag.code, 1)
  assert.match(badFlag.err, /--by needs a name/)
  const missing = await dandori(['add', 'Task', '--by'], list)
  assert.equal(missing.code, 1)
  assert.match(missing.err, /--by needs a value/)
  assert.deepEqual(writes(list), [])
  const sub = await dandori(['add', 'Sub ^AR-26', '--by', 'claude'], list)
  assert.equal(sub.code, 0, sub.err)
  assert.deepEqual(writes(list).at(-1), ['todos.add', { text: 'Sub ^AR-26', status: 'backlog', by: 'claude' }])
})

test('status agrees with done and next when an earlier or later sibling is ready', async () => {
  const earlierReady = () => {
    const p = T('S-1', 'Parent', 'doing')
    return fakeList([
      p,
      T('S-2', 'Step 1: first', 'ready', { parentId: p.id, createdAt: 1 }),
      T('S-3', 'Step 2: second', 'doing', { parentId: p.id, createdAt: 2 }),
      T('S-4', 'Step 3: third', 'backlog', { parentId: p.id, createdAt: 3 })
    ])
  }
  assert.equal((await dandori(['status'], earlierReady())).out, 'Todo: S-1 running, step 2 of 3, next S-2 Step 1: first\n')
  const doneEarlier = earlierReady()
  assert.match((await dandori(['done', 'S-3'], doneEarlier)).out, /Already ready: S-2 Step 1: first/)
  assert.match((await dandori(['next', 'S-1'], doneEarlier)).out, /^S-2 ready/)

  const laterReady = () => {
    const p = T('T-1', 'Parent', 'doing')
    return fakeList([
      p,
      T('T-2', 'Step 1: first', 'doing', { parentId: p.id, createdAt: 1 }),
      T('T-3', 'Step 2: second', 'backlog', { parentId: p.id, createdAt: 2 }),
      T('T-4', 'Step 3: third', 'ready', { parentId: p.id, createdAt: 3 })
    ])
  }
  assert.equal((await dandori(['status'], laterReady())).out, 'Todo: T-1 running, step 1 of 3, next T-4 Step 3: third\n')
  const doneLater = laterReady()
  assert.match((await dandori(['done', 'T-2'], doneLater)).out, /Already ready: T-4 Step 3: third/)
  assert.match((await dandori(['next', 'T-1'], doneLater)).out, /^T-4 ready/)
})
