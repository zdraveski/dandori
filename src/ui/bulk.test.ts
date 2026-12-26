// Bulk edit in the panel: the selection rows and bar, what a menu pick means, and the held change Undo drops.
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { readUiApp } from './test-css'
import type { BulkChange, Todo } from '../model'
import { bulkItems, bulkPatchOf, bulkText, clearable, leftText, pickBarHtml, rangeOf, sendInParts } from './bulk'
import { letterKey } from './keys'
import { pendingDelete, UNDO_MS } from './pending-delete'
import { listHtml } from './view'

const todo = (id: string, more: Partial<Todo> = {}): Todo =>
  ({ id, ref: '', title: id, status: 'ready', priority: null, tags: [], description: '', notes: '', links: [], sessions: [], project: null, parentId: null, order: 0, createdAt: 1, updatedAt: 1, doneAt: null, ...more }) as Todo

const list = (todos: Todo[], picked: ReadonlySet<string> | null): string =>
  listHtml(todos, 'active', '', 'any', {}, true, new Map(), {}, false, todos, null, Date.now(), null, new Map(), picked)

test('sendInParts: thousands of ids go in messages under Orca’s 65,536 bytes, and the answers add up', async () => {
  const ids = Array.from({ length: 5000 }, (_, i) => `mbz1k2x${i % 10}-${String(i).padStart(6, '0')}`)
  const seen = Object.fromEntries(ids.map((id) => [id, [1_800_000_000_000, 1_800_000_000_001]]))
  const sent: { ids: string[]; seen: Record<string, unknown>; delete: boolean }[] = []
  const answer = await sendInParts({ ids, seen, delete: true }, async (part) => {
    sent.push(part)
    return { changed: part.ids.length - 1, missing: [part.ids[0]] }
  })
  assert.ok(sent.length > 1)
  for (const part of sent) {
    assert.ok(JSON.stringify(part).length < 60_000, `${JSON.stringify(part).length} bytes`)
    assert.deepEqual(Object.keys(part.seen), part.ids)
    assert.equal(part.delete, true)
  }
  // The last part first: a new status puts each at the top of its column, so they end up in the order given.
  assert.deepEqual([...sent].reverse().flatMap((p) => p.ids), ids)
  const { changed, missing, skipped } = answer as { changed: number; missing: string[]; skipped: string[] }
  assert.deepEqual([changed, missing.length, skipped], [5000 - sent.length, sent.length, []])
})

test('sendInParts: a short list is one message, sent and answered as it is', async () => {
  const request = { ids: ['a', 'b'] }
  const sent: unknown[] = []
  assert.equal(await sendInParts(request, async (part) => (sent.push(part), null)), null)
  assert.ok(sent.length === 1 && sent[0] === request)
})

test('clearable: Clear done takes only the done to-dos the search and priority filter show', () => {
  const todos = [todo('a', { status: 'done', title: 'alpha', priority: 'high' }), todo('b', { status: 'done', title: 'beta' }), todo('c', { title: 'alpha' })]
  assert.deepEqual(clearable(todos, '', 'any').map((t) => t.id), ['a', 'b'])
  assert.deepEqual(clearable(todos, 'alpha', 'any').map((t) => t.id), ['a'])
  assert.deepEqual(clearable(todos, '', { priority: 'high', due: 'any' }).map((t) => t.id), ['a'])
})

test('app: bulk sends and the runner messages go in parts; Clear done counts and deletes what is shown', async () => {
  const app = await readUiApp()
  const bridge = app.slice(app.indexOf('const PARTED'), app.indexOf('const SWIPE_IDLE_MS'))
  for (const type of ['todos.bulk', 'runs.deleting', 'runs.kept', 'runs.ticking', 'runs.unticked']) assert.ok(bridge.includes(`'${type}'`), type)
  assert.match(bridge, /PARTED\.has\(type\) \? sendInParts\(args\[1\][^\n]*\(part\) => send\(type, part\)\) : send\(\.\.\.args\)/)
  assert.match(app, /doneRows = filter === 'done' \|\| filter === 'all' \? clearable\(inScope, query, narrow\(\)\) : \[\]/)
  assert.match(app, /footHtml\(\{\s*done: doneRows\.length/)
  assert.match(app.slice(app.indexOf("case 'clear-confirm':"), app.indexOf("case 'delete-none':")), /clearable\(scoped\(\), getQuery\(\), narrow\(\)\)/)
})

test('select rows: each is one named checkbox with no other control, ticked when picked', () => {
  const todos = [todo('a', { title: 'Fix <login>', priority: 'high', project: 'Web', tags: ['ui'] }), todo('b')]
  const html = list(todos, new Set(['a']))
  assert.equal(html.match(/role="checkbox"/g)?.length, 2)
  assert.equal(html.match(/<button/g)?.length, 2)
  assert.match(html, /aria-checked="true"[^>]*data-action="pick" data-id="a" aria-labelledby="pick-title-a" aria-describedby="pick-meta-a"/)
  assert.match(html, /aria-checked="false"[^>]*data-id="b"/)
  assert.match(html, /class="row is-picking is-picked"/)
  assert.match(html, /class="pick-box"[^>]*><svg/)
  assert.match(html, /Fix &lt;login&gt;/)
  assert.ok(!html.includes('draggable'), 'no drag while selecting')
  assert.ok(!list(todos, null).includes('data-action="pick"'), 'outside selection the rows are as before')
})

test('select bar: the count, select all shown and leave; the actions are off with nothing picked', () => {
  const none = pickBarHtml(0, 3, null, [], [])
  assert.match(none, /0 selected/)
  assert.match(none, /<fieldset[^>]*disabled/)
  const some = pickBarHtml(2, 3, null, [], [])
  assert.match(some, /2 selected/)
  assert.ok(!/<fieldset[^>]*disabled/.test(some))
  for (const action of ['pick-all', 'pick-done', 'pick-delete']) assert.match(some, new RegExp(`data-action="${action}"`))
  for (const name of ['pick:status', 'pick:priority', 'pick:project', 'pick:due']) assert.match(some, new RegExp(`data-menu="${name}"`))
  assert.match(pickBarHtml(3, 3, null, [], []), /data-action="pick-all"[^>]*disabled/)
})

test('select menus: what each choice changes, clearing included', () => {
  const todos = [todo('a', { project: 'Web' })]
  assert.deepEqual(bulkItems('pick:status', todos, []).map((i) => i.value), ['backlog', 'ready', 'doing', 'review', 'done'])
  assert.deepEqual(bulkItems('pick:priority', todos, []).map((i) => i.value), ['high', 'med', 'low', 'none'])
  assert.deepEqual(bulkItems('pick:project', todos, []).map((i) => i.value), ['project:Web', 'none'])
  assert.deepEqual(bulkItems('pick:due', todos, []).map((i) => i.value), ['today', 'tomorrow', 'date', 'none'])
  const now = new Date(2027, 0, 31, 12).getTime()
  assert.deepEqual(bulkPatchOf('pick:status', 'done', now), { status: 'done' })
  assert.deepEqual(bulkPatchOf('pick:priority', 'none', now), { priority: null })
  assert.deepEqual(bulkPatchOf('pick:priority', 'med', now), { priority: 'med' })
  assert.deepEqual(bulkPatchOf('pick:project', 'project:none', now), { project: 'none' })
  assert.deepEqual(bulkPatchOf('pick:project', 'none', now), { project: null })
  assert.deepEqual(bulkPatchOf('pick:due', 'tomorrow', now), { due: '2027-02-01' })
  assert.deepEqual(bulkPatchOf('pick:due', 'none', now), { due: null })
  assert.deepEqual(bulkPatchOf('pick:due', '2027-03-04', now), { due: '2027-03-04' })
  assert.equal(bulkPatchOf('pick:due', 'date', now), null)
  assert.equal(bulkPatchOf('pick:due', '2027-02-30', now), null)
})

test('select text: the Undo bar says what happened to how many', () => {
  assert.equal(bulkText({ delete: true }, 1), '1 to-do deleted')
  assert.equal(bulkText({ patch: { status: 'doing' } }, 3), '3 to-dos set to In progress')
  assert.equal(bulkText({ patch: { priority: null } }, 2), '2 to-dos: priority cleared')
  assert.equal(bulkText({ patch: { priority: 'high' } }, 2), '2 to-dos: priority High')
  assert.equal(bulkText({ patch: { project: 'Web' } }, 2), '2 to-dos moved to Web')
  assert.equal(bulkText({ patch: { project: null } }, 2), '2 to-dos: project cleared')
  assert.equal(bulkText({ patch: { due: null } }, 2), '2 to-dos: due date cleared')
  assert.match(bulkText({ patch: { due: '2027-03-04' } }, 2), /^2 to-dos: due .*4/)
})

test('select range: from the last picked to this one, either way; without the first, only this one', () => {
  const order = ['a', 'b', 'c', 'd']
  assert.deepEqual(rangeOf(order, 'b', 'd'), ['b', 'c', 'd'])
  assert.deepEqual(rangeOf(order, 'd', 'b'), ['b', 'c', 'd'])
  assert.deepEqual(rangeOf(order, 'gone', 'c'), ['c'])
  assert.deepEqual(rangeOf(order, null, 'c'), ['c'])
})

test('keys: x selects the focused row', () => {
  const x = { key: 'x', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, isComposing: false }
  assert.equal(letterKey(x, false), 'select')
  assert.equal(letterKey(x, true), null)
})

function setup() {
  const sent: string[][] = []
  const single: string[] = []
  let timer: { fn: () => void; ms: number } | null = null
  const pending = pendingDelete(
    (id) => void single.push(id),
    () => undefined,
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
  const send = (ids: readonly string[]): void => void sent.push([...ids])
  return { pending, sent, single, send, elapse, waiting: () => timer?.ms ?? null }
}

test('held bulk change: shows at once, sends nothing until the window ends, and Undo leaves storage as it is', () => {
  const s = setup()
  const stored = [todo('a'), todo('b'), todo('c')]
  const shown = s.pending.holdBulk(stored, ['a', 'b'], { patch: { status: 'done' } }, s.send)
  assert.deepEqual(shown.map((t) => t.status), ['done', 'done', 'ready'])
  assert.deepEqual([s.sent, s.waiting()], [[], UNDO_MS])
  assert.equal(s.pending.undo(), 'a')
  s.elapse()
  assert.deepEqual(s.sent, [])
  assert.deepEqual(s.pending.hide(stored), stored)
})

test('held bulk change: an edit made meanwhile survives Undo, and shows under the held change', () => {
  const s = setup()
  s.pending.holdBulk([todo('a')], ['a'], { patch: { priority: 'high' } }, s.send)
  const edited = [todo('a', { title: 'renamed' })]
  assert.deepEqual(s.pending.hide(edited).map((t) => [t.title, t.priority]), [['renamed', 'high']])
  s.pending.undo()
  assert.deepEqual(s.pending.hide(edited), edited)
})

test('held bulk change: a to-do deleted elsewhere leaves it; none left ends the window unsent', () => {
  const s = setup()
  s.pending.holdBulk([todo('a'), todo('b')], ['a', 'b'], { delete: true }, s.send)
  assert.deepEqual(s.pending.hide([todo('b'), todo('c')]).map((t) => t.id), ['c'])
  s.elapse()
  assert.deepEqual(s.sent, [['b']])
  s.pending.holdBulk([todo('a')], ['a'], { delete: true }, s.send)
  s.pending.hide([todo('c')])
  assert.equal(s.waiting(), null)
  s.elapse()
  assert.equal(s.sent.length, 1)
})

/** A held controller that keeps what each bulk request said, and what the panel was told. */
function watched() {
  const s = setup()
  const sent: { ids: string[]; seen: Record<string, number[]>; at: number }[] = []
  const told: [number, number][] = []
  const hold = (todos: Todo[], ids: string[], change: BulkChange): Todo[] =>
    s.pending.holdBulk(todos, ids, change, (held, stamps) => void sent.push({ ids: [...held], ...stamps }), (left, remaining) => void told.push([left, remaining]))
  return { ...s, sent, told, hold }
}

test('held bulk change: sends the updatedAt each to-do had in the list last read, not one the panel drew', () => {
  const s = watched()
  s.pending.hide([todo('a', { updatedAt: 10 }), todo('b', { updatedAt: 20 })])
  const before = Date.now()
  s.hold([todo('a', { updatedAt: 99 }), todo('b', { updatedAt: 20 })], ['a', 'b'], { patch: { status: 'done' } })
  s.elapse()
  assert.deepEqual(s.sent.map((r) => [r.ids, r.seen]), [[['a', 'b'], { a: [10], b: [20] }]])
  assert.ok(s.sent[0].at >= before && s.sent[0].at <= Date.now())
})

test('held bulk change: a to-do changed elsewhere stops showing the held value at once, stays unsent, and is counted', () => {
  const s = watched()
  s.pending.hide([todo('a'), todo('b'), todo('c')])
  s.hold([todo('a'), todo('b'), todo('c')], ['a', 'b', 'c'], { patch: { priority: 'high' } })
  const changed = [todo('a', { priority: 'low', updatedAt: 2 }), todo('b'), todo('c')]
  assert.deepEqual(s.pending.hide(changed).map((t) => t.priority), ['low', 'high', 'high'])
  s.pending.hide(changed)
  assert.deepEqual(s.told, [[1, 2]], 'told once')
  s.pending.hide([changed[0], todo('b', { updatedAt: 3 }), todo('c')])
  assert.deepEqual(s.told, [[1, 2], [2, 1]])
  s.elapse()
  assert.deepEqual(s.sent.map((r) => r.ids), [['c']])
})

test('held bulk delete: a to-do changed elsewhere shows again; all changed ends the window unsent', () => {
  const s = watched()
  s.pending.hide([todo('a'), todo('b')])
  s.hold([todo('a'), todo('b')], ['a', 'b'], { delete: true })
  assert.deepEqual(s.pending.hide([todo('a', { updatedAt: 2 }), todo('b')]).map((t) => t.id), ['a'])
  assert.deepEqual(s.pending.hide([todo('a', { updatedAt: 2 }), todo('b', { updatedAt: 2 })]).map((t) => t.id), ['a', 'b'])
  assert.deepEqual([s.told, s.waiting(), s.pending.id()], [[[1, 1], [2, 0]], null, null])
  s.elapse()
  assert.deepEqual(s.sent, [])
})

test('held bulk change: the panel’s own bulk request sent ahead is no change elsewhere', () => {
  const s = watched()
  s.pending.hide([todo('a')])
  s.hold([todo('a')], ['a'], { patch: { priority: 'high' } })
  s.hold([todo('a', { priority: 'high' })], ['a'], { patch: { status: 'done' } })
  const first = s.sent[0].at
  const saved = todo('a', { priority: 'high', updatedAt: first })
  assert.deepEqual(s.pending.hide([saved]).map((t) => t.status), ['done'])
  s.elapse()
  assert.deepEqual([s.sent[1].seen, s.told], [{ a: [1, first] }, []])
  // Held after the save was read: that is what the person saw.
  s.pending.hide([saved])
  s.hold([saved], ['a'], { delete: true })
  s.elapse()
  assert.equal(s.sent[2].seen.a[0], first)
})

test('sent bulk change: stops showing over a to-do changed since, without counting it (the worker’s answer does)', () => {
  const s = setup()
  const told: number[] = []
  s.pending.hide([todo('a')])
  s.pending.holdBulk([todo('a')], ['a'], { patch: { priority: 'high' } }, () => new Promise<void>(() => undefined), (left) => void told.push(left))
  s.elapse()
  assert.deepEqual(s.pending.hide([todo('a', { priority: 'low', updatedAt: 2 })]).map((t) => t.priority), ['low'])
  assert.deepEqual(told, [])
})

test('select text: what was left and why, and whether the rest were changed or deleted', () => {
  const edit = { patch: { priority: 'high' } } as const
  assert.equal(leftText(edit, 0, 1, 2), '1 of the selected to-dos was left as it is: it changed after you chose this. The rest were changed.')
  assert.equal(leftText({ delete: true }, 0, 2, 0), '2 of the selected to-dos were left as they are: they changed after you chose this.')
  assert.equal(leftText({ delete: true }, 2, 0, 3), '2 of the selected to-dos were already gone. The rest were deleted.')
  assert.equal(leftText(edit, 1, 1, 0), '1 of the selected to-dos was left as it is: it changed after you chose this. 1 was already gone.')
})

test('held bulk change: settle sends a held edit before another request, never a held delete', () => {
  const s = setup()
  s.pending.holdBulk([todo('a')], ['a'], { patch: { status: 'done' } }, s.send)
  s.pending.settle()
  assert.deepEqual(s.sent, [['a']])
  s.pending.holdBulk([todo('a')], ['a'], { delete: true }, s.send)
  s.pending.settle()
  s.pending.hold([todo('a'), todo('b')], 'b')
  s.pending.settle()
  assert.deepEqual([s.sent, s.single, s.pending.id()], [[['a'], ['a']], [], 'b'])
})

test('held bulk change: one at a time with the single delete; the next sends the last', () => {
  const s = setup()
  s.pending.hold([todo('a'), todo('b')], 'a')
  s.pending.holdBulk([todo('b')], ['b'], { delete: true }, s.send)
  assert.deepEqual(s.single, ['a'])
  s.pending.hold([todo('c')], 'c')
  assert.deepEqual(s.sent, [['b']])
})

test('app: selection acts only on rows that are drawn, and every request goes after a held edit', async () => {
  const app = await readUiApp()
  assert.match(app, /const shownPicks = /)
  assert.match(app, /for \(const id of picked\) if \(!shown\.has\(id\)\)/)
  assert.match(app, /deletion\.settle\(\)/)
  const html = await readFile('src/ui/panel.html', 'utf8')
  assert.match(html, /id="pick-start"/)
  assert.match(html, /id="pick-bar"/)
})
