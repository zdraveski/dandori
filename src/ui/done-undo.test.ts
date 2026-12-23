// A tick to Done is held like a delete: nothing is stored until the Undo window ends, so Undo leaves the old status.
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { pendingDelete, UNDO_MS } from './pending-delete'
import type { Status, Todo } from '../model'

const todo = (id: string, status: Status = 'doing', over: Partial<Todo> = {}): Todo =>
  ({ id, ref: id.toUpperCase(), title: id, status, priority: null, tags: [], links: [], description: '', notes: '', sessions: [], project: null, parentId: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...over }) as Todo

function held() {
  const log: string[] = []
  const timers: (() => void)[] = []
  const pending = pendingDelete(
    (id) => void log.push(`delete ${id}`),
    () => void log.push('ended'),
    { set: (fn, ms) => (assert.equal(ms, UNDO_MS), timers.push(fn)), clear: () => {} },
    { held: (_, tick) => void log.push(tick ? 'ticking' : 'held'), freed: (_, tick) => void log.push(tick ? 'unticked' : 'freed') }
  )
  const send = (id: string) => () => void log.push(`done ${id}`)
  const tick = (list: Todo[], id: string, beforeId?: string | null) =>
    pending.holdTick(list, id, beforeId === undefined ? null : { beforeId }, send(id), () => void log.push(`left ${id}`))
  return { pending, log, tick, end: () => timers.at(-1)!() }
}

const state = (list: readonly Todo[]) => list.map((t) => `${t.id}:${t.status}`)

test('a tick shows done, sends nothing until the window ends, and Undo leaves the old status', () => {
  for (const was of ['doing', 'review', 'backlog', 'ready'] as const) {
    const s = held()
    const stored = [todo('a', was, { repeat: 'daily', due: '2026-01-01' })]
    const shown = s.tick(stored, 'a')
    assert.deepEqual(state(shown), ['a:done'], 'no next copy while held')
    assert.equal(shown[0].repeat, 'daily')
    assert.equal(s.pending.ticked('a'), true)
    assert.deepEqual(state(s.pending.hide(stored)), ['a:done'], 'a re-read keeps it drawn done')
    assert.equal(s.pending.undo(), 'a')
    assert.deepEqual(state(s.pending.hide(stored)), [`a:${was}`])
    assert.equal(s.pending.undo(), null, 'a second press does nothing')
    s.pending.commit()
    assert.deepEqual(s.log, ['ticking', 'unticked'], 'nothing was ever sent')
  }
})

test('the window ending sends the tick once', () => {
  const s = held()
  s.tick([todo('a')], 'a')
  s.end()
  s.pending.commit()
  assert.deepEqual(s.log, ['ticking', 'done a', 'ended'])
  assert.equal(s.pending.ticked('a'), false)
})

test('quick ticks: the earlier one is sent and Undo takes back the last', () => {
  const s = held()
  const stored = [todo('a'), todo('b', 'review')]
  s.tick(s.tick(stored, 'a'), 'b')
  assert.deepEqual(s.log, ['ticking', 'done a', 'ended', 'ticking'])
  assert.equal(s.pending.ticked('a'), false)
  assert.equal(s.pending.undo(), 'b')
})

test('a tick and a delete share the one Undo: the later action sends the earlier', () => {
  const s = held()
  s.pending.hold([todo('a'), todo('b')], 'a')
  s.tick([todo('b')], 'b')
  assert.deepEqual(s.log, ['held', 'delete a', 'ended', 'ticking'])
  assert.equal(s.pending.ticked('b'), true)
  s.pending.hold([todo('b')], 'b')
  assert.equal(s.pending.ticked('b'), false, 'a delete is no tick')
  assert.deepEqual(s.log.slice(4), ['done b', 'ended', 'held'])
})

test('a request made next sends a held tick first', () => {
  const s = held()
  s.tick([todo('a')], 'a')
  s.pending.settle()
  assert.deepEqual(s.log, ['ticking', 'done a', 'ended'])
})

test('a held tick survives other edits, such as an agent’s session or its turn ending', () => {
  for (const newer of [todo('a', 'doing', { updatedAt: 2, notes: 'x' }), todo('a', 'review', { updatedAt: 2 })]) {
    const s = held()
    s.pending.hide([todo('a')])
    s.tick([todo('a')], 'a')
    assert.deepEqual(state(s.pending.hide([newer])), ['a:done'])
    assert.equal(s.pending.ticked('a'), true)
    assert.equal(s.pending.hide([newer])[0].notes, newer.notes, 'the newer text shows')
  }
})

test('a held tick gives way to a status set elsewhere, and to a delete', () => {
  const moved = held()
  moved.tick([todo('a')], 'a')
  assert.deepEqual(state(moved.pending.hide([todo('a', 'backlog', { updatedAt: 2 })])), ['a:backlog'])
  assert.deepEqual(moved.log, ['ticking', 'unticked', 'left a', 'ended'])

  for (const list of [[], [todo('a', 'done', { updatedAt: 2 })]]) {
    const s = held()
    s.tick([todo('a')], 'a')
    s.pending.hide(list)
    assert.deepEqual(s.log, ['ticking', 'unticked', 'ended'], 'gone or already done: nothing to say or send')
    assert.equal(s.pending.undo(), null)
  }
})

test('a status the panel drew but had not yet read back is not someone else’s', () => {
  const s = held()
  s.pending.hide([todo('a', 'ready')])
  s.tick([todo('a', 'doing')], 'a')
  s.pending.hide([todo('a', 'ready')])
  s.pending.hide([todo('a', 'doing', { updatedAt: 2 })])
  assert.equal(s.pending.ticked('a'), true)
})

test('a drop into Done keeps its place while held', () => {
  const s = held()
  const stored = [todo('a'), todo('b', 'done', { order: 1 }), todo('c', 'done', { order: 2 })]
  const shown = s.tick(stored, 'a', 'c')
  const done = shown.filter((t) => t.status === 'done').sort((x, y) => x.order - y.order)
  assert.deepEqual(done.map((t) => t.id), ['b', 'a', 'c'])
})

test('a sent tick is left to the save to end: the panel does not say it is free before the worker has it', () => {
  const s = held()
  s.tick([todo('a')], 'a')
  s.end()
  s.pending.hide([todo('a', 'done', { updatedAt: 2 })])
  assert.equal(s.log.includes('unticked'), false)
})

test('a sent tick whose status was set elsewhere is not drawn done', () => {
  const pending = pendingDelete(() => {}, () => {}, { set: () => 0, clear: () => {} })
  const stored = [todo('a')]
  pending.hide(stored)
  pending.holdTick(stored, 'a', null, () => new Promise(() => {}))
  pending.commit()
  assert.deepEqual(state(pending.hide(stored)), ['a:done'], 'on its way: still drawn done')
  assert.deepEqual(state(pending.hide([todo('a', 'backlog', { updatedAt: 2 })])), ['a:backlog'])
})

test('app: telling of a hold, and a read, leave a held tick held', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const set = app.match(/const NO_SETTLE: ReadonlySet<string> = new Set\(\[([^\]]*)\]\)/)?.[1] ?? ''
  for (const name of ['runs.deleting', 'runs.kept', 'runs.ticking', 'runs.unticked', 'folders.default', 'folders.offers']) {
    assert.match(set, new RegExp(`'${name.replace('.', '\\.')}'`), name)
  }
})

test('app: the save of a held tick says it ends the hold, on the first try only', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const tickDone = app.slice(app.indexOf('function tickDone('), app.indexOf('async function undoDelete('))
  assert.match(tickDone, /let end: \{ ticked\?: true \} = \{ ticked: true \}/)
  assert.match(tickDone, /const flag = end\n\s+end = \{\}/)
  assert.equal(tickDone.match(/status: 'done'[^)]*\.\.\.flag \}/g)?.length, 2, 'the move and the update')
})

test('app: another status for a held tick drops the tick instead of sending it first', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /if \(patch\.status && patch\.status !== 'done'\) dropTick\(id\)/)
  assert.match(app, /if \(move\.status !== 'done'\) dropTick\(id\)/)
  assert.match(app, /if \(drop\.status !== 'done'\) dropTick\(id\)/)
  assert.match(app, /function dropTick\(id: string\): void \{\n\s+if \(!deletion\.ticked\(id\)\) return\n\s+deletion\.undo\(\)/)
})

test('app: Ctrl/Cmd+Z does nothing while a menu, a list or the notes pane has the keys', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /event\.key\.toLowerCase\(\) === 'z' && deletion\.id\(\) !== null && !busy/)
})

test('app: every way to tick one to-do is held, and unticking it undoes', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /if \(deletion\.ticked\(todo\.id\)\) return void undoDelete\(false, true\)/)
  assert.match(app, /patch\.status === 'done' && [^\n]*return tickDone\(id\)/)
  assert.equal(app.match(/tickDone\(id, \{ beforeId/g)?.length, 2, 'keyboard move and drop')
  assert.match(app, /Marked \$\{todo\.title\} done\. Undo is available\./)
  assert.match(app, /event\.key\.toLowerCase\(\) === 'z'/)
})
