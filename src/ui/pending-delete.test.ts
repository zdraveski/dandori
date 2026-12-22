import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import type { Todo } from '../model'
import { pendingDelete, UNDO_MS } from './pending-delete'

const todo = (id: string, parentId: string | null = null): Todo => ({ id, title: id, parentId }) as Todo

/** The controller over a hand-cranked timer, with what it sent and how often its window ended. */
function setup() {
  const sent: string[] = []
  let ended = 0
  let timer: { fn: () => void; ms: number } | null = null
  const pending = pendingDelete(
    (id) => void sent.push(id),
    () => ended++,
    {
      set: (fn, ms) => (timer = { fn, ms }),
      clear: (handle) => {
        if (timer === handle) timer = null
      }
    }
  )
  const elapse = (): void => {
    const due = timer
    timer = null
    due?.fn()
  }
  return { pending, sent, elapse, ended: () => ended, waiting: () => timer?.ms ?? null }
}

test('delete hides the to-do, makes its sub-issues top level, and sends nothing until the window ends', () => {
  const s = setup()
  const shown = s.pending.hold([todo('a'), todo('b', 'a'), todo('c')], 'a')
  assert.deepEqual(shown.map((t) => [t.id, t.parentId]), [['b', null], ['c', null]])
  assert.deepEqual([s.sent, s.pending.id(), s.waiting()], [[], 'a', UNDO_MS])
  s.elapse()
  assert.deepEqual([s.sent, s.pending.id(), s.ended()], [['a'], null, 1])
})

test('undo sends nothing, and the stored list shows as it is again', () => {
  const s = setup()
  const stored = [todo('a'), todo('b', 'a')]
  s.pending.hold(stored, 'a')
  assert.equal(s.pending.undo(), 'a')
  s.elapse()
  assert.deepEqual([s.sent, s.pending.id(), s.waiting()], [[], null, null])
  assert.deepEqual(s.pending.hide(stored), stored)
  assert.equal(s.pending.undo(), null)
})

test('a list reloaded during the window keeps the to-do hidden; one that no longer has it ends the window unsent', () => {
  const s = setup()
  s.pending.hold([todo('a'), todo('b')], 'a')
  assert.deepEqual(s.pending.hide([todo('a'), todo('b')]).map((t) => t.id), ['b'])
  assert.deepEqual(s.pending.hide([todo('b')]).map((t) => t.id), ['b'])
  assert.deepEqual([s.sent, s.pending.id(), s.waiting(), s.ended()], [[], null, null, 1])
})

test('a second delete sends the first at once; closing the panel sends what is held, once', () => {
  const s = setup()
  const first = s.pending.hold([todo('a'), todo('b'), todo('c')], 'a')
  const second = s.pending.hold(first, 'b')
  assert.deepEqual([s.sent, s.pending.id(), second.map((t) => t.id)], [['a'], 'b', ['c']])
  s.pending.commit()
  s.pending.commit()
  s.elapse()
  assert.deepEqual(s.sent, ['a', 'b'])
})

test('the window waits while focus is on the bar, and starts over when it leaves', () => {
  const s = setup()
  s.pending.hold([todo('a')], 'a')
  s.pending.pause()
  assert.equal(s.waiting(), null)
  s.pending.resume()
  assert.equal(s.waiting(), UNDO_MS)
  s.pending.undo()
  s.pending.resume()
  assert.equal(s.waiting(), null, 'nothing held, nothing to time')
})

test('app: Delete to-do holds the request, reloads stay hidden, closing sends it, and a keyboard delete lands on Undo', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const from = app.indexOf("case 'delete':")
  const part = app.slice(from, app.indexOf("case 'filter':", from))
  assert.match(part, /deleteTodo\(todo, event\.detail === 0\)/)
  assert.ok(!part.includes('todos.remove'), 'the click itself sends nothing')
  assert.match(app, /todos = deletion\.hide\(parseTodos\(stored\), readSeq\)/)
  assert.match(app, /addEventListener\('pagehide', \(\) => deletion\.commit\(\)\)/)
  assert.match(app, /if \(byKey\) undoButton\?\.focus\(\)/)
  assert.match(app, /announce\(`Deleted \$\{todo\.title\}\. Undo is available\.`\)/)
})

test('a held delete leaves a to-do that changed meanwhile: it shows again, is told, and nothing is sent', () => {
  const s = setup()
  const told: [number, number][] = []
  const at = (updatedAt: number): Todo => ({ ...todo('a'), updatedAt }) as Todo
  s.pending.hide([at(1)])
  s.pending.hold([at(1)], 'a', (left, remaining) => void told.push([left, remaining]))
  assert.deepEqual(s.pending.hide([at(2)]).map((t) => t.id), ['a'])
  assert.deepEqual([told, s.waiting(), s.pending.id(), s.ended()], [[[1, 0]], null, null, 1])
  s.elapse()
  assert.deepEqual(s.sent, [])
})

test('a single delete sends what the to-do was when clicked, so the worker can refuse a newer one', () => {
  const stamps: unknown[] = []
  let timer: (() => void) | null = null
  const pending = pendingDelete(
    (id, sent) => void stamps.push([id, sent.seen, typeof sent.at]),
    () => {},
    { set: (fn) => (timer = fn), clear: () => (timer = null) }
  )
  const stored = [{ ...todo('a'), updatedAt: 7 } as Todo]
  pending.hide(stored)
  pending.hold(stored, 'a')
  pending.commit()
  assert.deepEqual(stamps, [['a', { a: [7] }, 'number']])
  assert.equal(timer, null)
})

test('app: a single delete goes as a one-to-do bulk delete, with its stamps, and says when the to-do was kept', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.ok(!app.includes("'todos.remove'"), 'nothing deletes without saying what it saw')
  assert.match(app, /request\('todos\.bulk', \{ ids: \[id\], delete: true, \.\.\.stamps \}\)/)
  assert.match(app, /The to-do was not deleted: it changed after you chose this\./)
})

test('both pages hold the undo bar outside what the drawer makes inert', async () => {
  for (const page of ['src/ui/panel.html', 'src/ui/board.html']) {
    const html = await readFile(page, 'utf8')
    assert.ok(html.indexOf('id="todo-undo"') > html.indexOf('</main>'), page)
    assert.match(html, /<button type="button" data-undo-delete>Undo<\/button>/)
  }
})

test('a sent delete stays hidden until the worker answers, and shows again if it refused', async () => {
  const answers: { ok: () => void; no: () => void }[] = []
  const pending = pendingDelete(
    () => new Promise<void>((ok, no) => answers.push({ ok, no: () => no(new Error('refused')) })),
    () => {},
    { set: () => 0, clear: () => {} }
  )
  const stored = [todo('a'), todo('b'), todo('c')]
  const ids = (): string[] => pending.hide(stored).map((t) => t.id)
  pending.hold(stored, 'a')
  pending.hold(stored, 'b')
  pending.commit()
  assert.deepEqual(ids(), ['c'])
  answers[0].no()
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(ids(), ['a', 'c'])
  answers[1].ok()
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(ids(), ['a', 'b', 'c'], 'a to-do Refresh brought back shows')
})

/** The worker's answer to the panel's own change: the to-do as stored, and the `updatedAt` it was applied to. */
const answer = (was: number, updatedAt: number): unknown => ({ id: 'a', was, updatedAt })
const versionOf = (updatedAt: number): Todo => ({ ...todo('a'), updatedAt }) as Todo

/** Deletes `a` as last read at 1, after `before` ran, and returns the `updatedAt` values it sends and the list after a re-read. */
function deleteAfter(before: (pending: ReturnType<typeof pendingDelete>) => void, after: (pending: ReturnType<typeof pendingDelete>) => void = () => {}) {
  let seen: number[] | undefined
  const pending = pendingDelete((id, stamps) => void (seen = stamps.seen[id]), () => {}, { set: () => 0, clear: () => {} })
  pending.hide([versionOf(1)])
  before(pending)
  pending.hold([versionOf(1)], 'a')
  after(pending)
  pending.commit()
  return seen
}

test('a delete counts the panel’s own edits as seen, before the list is re-read', () => {
  assert.deepEqual(deleteAfter((p) => p.wrote(answer(1, 2))), [1, 2])
  assert.deepEqual(deleteAfter((p) => (p.wrote(answer(1, 2)), p.wrote(answer(2, 3)))), [1, 2, 3], 'one edit on another')
  assert.deepEqual(deleteAfter(() => {}, (p) => p.wrote(answer(1, 2))), [1, 2], 'answered during the window')
  assert.deepEqual(deleteAfter(() => {}, (p) => (p.wrote(answer(1, 2)), p.hide([versionOf(2)]))), [1, 2], 're-read after the answer')
})

test('an edit made on top of someone else’s change, not yet read, does not count as seen', () => {
  assert.deepEqual(deleteAfter((p) => p.wrote(answer(5, 6))), [1])
  assert.deepEqual(deleteAfter((p) => (p.wrote(answer(5, 6)), p.wrote(answer(6, 7)))), [1])
  assert.deepEqual(deleteAfter((p) => (p.wrote(answer(1, 2)), p.wrote(answer(5, 6)))), [1, 2], 'changed between two of the panel’s edits')
  assert.deepEqual(deleteAfter((p) => (p.hide([versionOf(4)]), p.hide([versionOf(1)]), p.wrote(answer(4, 8)))), [1, 8], 'a version the panel did read counts')
  assert.deepEqual(deleteAfter((p) => (p.wrote(undefined), p.wrote({ id: 'a', updatedAt: 9 }))), [1], 'an answer that says nothing')
})

test('app: every change to one to-do tells the delete what the worker made of it', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  for (const type of ['todos.update', 'todos.move', 'todos.linkSession', 'todos.unlinkSession', 'todos.send']) {
    const calls = [...app.matchAll(new RegExp("request\\('" + type.replace('.', '\\.') + "'", 'g'))]
    assert.ok(calls.length > 0, type)
    for (const call of calls) assert.match(app.slice(call.index - 60, call.index), /own\(\s*orca\.plugin\s*\.$/, type)
  }
  assert.match(app, /request\.then\(\(answer\) => \{\s+deletion\.wrote\(answer\)/)
})

/** The controller, with what it told of the deletes it holds. */
function telling() {
  const told: string[] = []
  const pending = pendingDelete(() => {}, () => {}, { set: () => 0, clear: () => {} }, {
    held: (ids, tick) => void told.push(`held ${ids.join()}${tick ? ' true' : ''}`),
    freed: (ids, tick) => void told.push(`freed ${ids.join()}${tick ? ' true' : ''}`)
  })
  return { pending, told }
}

test('a held delete is told at once, and freed only when it is never sent', () => {
  const stored = [todo('a'), todo('b'), todo('c')]
  const undone = telling()
  undone.pending.hold(stored, 'a')
  assert.deepEqual(undone.told, ['held a'])
  undone.pending.undo()
  assert.deepEqual(undone.told, ['held a', 'freed a'])

  const sent = telling()
  sent.pending.holdBulk(stored, ['a', 'b'], { delete: true }, () => {})
  sent.pending.commit()
  assert.deepEqual(sent.told, ['held a,b'], 'the delete itself ends the hold in the worker')

  const gone = telling()
  gone.pending.holdBulk(stored, ['a', 'b'], { delete: true }, () => {})
  gone.pending.hide([todo('b'), todo('c')])
  gone.pending.hide([todo('c')])
  assert.deepEqual(gone.told, ['held a,b', 'freed a', 'freed b'])
})

test('a held edit that ticks nothing is no delete: nothing is told', () => {
  const s = telling()
  s.pending.holdBulk([todo('a')], ['a'], { patch: { status: 'doing' } }, () => {})
  s.pending.undo()
  assert.deepEqual(s.told, [])
})

test('a held bulk Done is told as a tick, and freed only when it is never sent', () => {
  const stored = [todo('a'), todo('b')]
  const undone = telling()
  undone.pending.holdBulk(stored, ['a', 'b'], { patch: { status: 'done' } }, () => {})
  assert.deepEqual(undone.told, ['held a,b true'])
  const id = undone.pending.undo()
  assert.equal(id, 'a')
  assert.deepEqual(undone.told, ['held a,b true', 'freed a,b true'])

  const sent = telling()
  sent.pending.holdBulk(stored, ['a', 'b'], { patch: { status: 'done' } }, () => {})
  sent.pending.commit()
  assert.deepEqual(sent.told, ['held a,b true'], 'the save ends the hold in the worker')
})

test('app: a bulk Done says it is a tick, so its save ends the hold', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /change\.patch\.status === 'done'\s+const sent = orca\.plugin\.request\('todos\.bulk', done \? \{ \.\.\.request, ticked: true \}/)
})

test('app: the worker is told of every held delete and of each one let go', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /held: \(ids, tick\) => tellRunner\(tick \? 'runs\.ticking' : 'runs\.deleting', ids\)/)
  assert.match(app, /freed: \(ids, tick\) => tellRunner\(tick \? 'runs\.unticked' : 'runs\.kept', ids\)/)
  // Not through `run`: its success clears the error bar, and with it what the delete itself just said.
  const tell = app.slice(app.indexOf('const tellRunner'), app.indexOf('const deletion = pendingDelete'))
  assert.match(tell, /orca\.plugin\.request\(type, \{ ids \}\)\.catch\(/)
  assert.ok(!/\brun\(/.test(tell))
})

test('a stale read started before commit resolved does not resurrect a deleted to-do', async () => {
  let resolveSend!: () => void
  const timers = new Map<number, () => void>()
  let nextId = 1
  const pending = pendingDelete(
    () => new Promise<void>((r) => { resolveSend = r }),
    () => {},
    {
      set: (fn) => {
        const id = nextId++
        timers.set(id, fn)
        return id
      },
      clear: (id) => {
        timers.delete(id as number)
      }
    }
  )
  const list = [todo('a'), todo('b')]
  pending.hide(list, pending.beginRead())
  pending.hold(list, 'a')
  // Read 2 starts BEFORE commit resolves, and lands with the stale list [a, b] AFTER commit resolves.
  const staleRead = pending.beginRead()
  pending.commit()
  resolveSend()
  await Promise.resolve()
  assert.deepEqual(pending.hide(list, staleRead).map((t) => t.id), ['b'], 'stale read started before resolve keeps overlay')
  // A fresh read started after resolve drops the overlay.
  const freshRead = pending.beginRead()
  assert.deepEqual(pending.hide([todo('a'), todo('b')], freshRead).map((t) => t.id), ['a', 'b'], 'fresh read clears answered overlay')
})

test('an answered overlay drops via fallback timer if no storage read follows, and own/read history is bounded', async () => {
  let resolveSend!: () => void
  const timers = new Map<number, () => void>()
  let nextId = 1
  const pending = pendingDelete(
    () => new Promise<void>((r) => { resolveSend = r }),
    () => {},
    {
      set: (fn) => {
        const id = nextId++
        timers.set(id, fn)
        return id
      },
      clear: (id) => {
        timers.delete(id as number)
      }
    }
  )
  const list = [todo('a'), todo('b')]
  pending.hide(list, pending.beginRead())
  pending.hold(list, 'a')
  pending.commit()
  resolveSend()
  await Promise.resolve()
  assert.equal(timers.size, 1, 'fallback timer armed after answer')
  for (const fn of [...timers.values()]) fn()
  // Even a stale-seq read now sees storage directly because the fallback cleared the overlay.
  assert.deepEqual(pending.hide(list, 1).map((t) => t.id), ['a', 'b'])
  // Over 60 reads of 'b' keep capping bounded and prune deleted 'a' without throwing.
  for (let i = 1; i <= 60; i++) pending.hide([{ ...todo('b'), updatedAt: i }])
  assert.deepEqual(pending.hide([{ ...todo('b'), updatedAt: 61 }]).map((t) => t.id), ['b'])
})
