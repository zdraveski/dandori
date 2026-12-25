import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { moveTodo, type Status, type Todo } from '../model'
import { GUIDE_SECTIONS } from './guide'
import { dragMove, endText, grabbed, keyMove, movedText, stepMove, type Slot, type Step } from './reorder'
import { boardHtml, listHtml } from './view'

const ids = ['a', 'b', 'c', 'd']

test('stepMove: up lands before the one above', () => {
  assert.deepEqual(stepMove(ids, 'c', -1), { beforeId: 'b', position: 2, total: 4 })
  assert.deepEqual(stepMove(ids, 'b', -1), { beforeId: 'a', position: 1, total: 4 })
})

test('stepMove: down lands before the one after next, or at the end', () => {
  assert.deepEqual(stepMove(ids, 'a', 1), { beforeId: 'c', position: 2, total: 4 })
  assert.deepEqual(stepMove(ids, 'c', 1), { beforeId: null, position: 4, total: 4 })
})

test('stepMove: nothing moves past either end, or for an id not in the list', () => {
  assert.equal(stepMove(ids, 'a', -1), null)
  assert.equal(stepMove(ids, 'd', 1), null)
  assert.equal(stepMove(ids, 'x', 1), null)
  assert.equal(stepMove(['a'], 'a', 1), null)
})

test('the announcements say what moved and where, in plain words', () => {
  assert.equal(movedText('Fix login', 3, 7), 'Moved Fix login to position 3 of 7')
  assert.equal(endText('Fix login', -1), 'Fix login is already first')
  assert.equal(endText('Fix login', 1), 'Fix login is already last')
})

for (const page of ['panel', 'board']) {
  test(`${page}: a polite status region announces moves`, async () => {
    const html = await readFile(`src/ui/${page}.html`, 'utf8')
    const region = /<[a-z]+ id="announce"[^>]*>/.exec(html)?.[0] ?? ''
    assert.match(region, /role="status"/)
    assert.match(region, /class="sr-only"/)
  })
}

test('the Guide lists Alt+Up and Alt+Down', () => {
  const keys = GUIDE_SECTIONS.find((s) => s.id === 'keys')?.keys ?? []
  const move = keys.find((k) => k.keys.includes('⌥↑'))
  assert.ok(move, 'no Alt+↑ line')
  assert.ok(move?.keys.includes('⌥↓'))
  assert.match(move?.text ?? '', /up or down one place/)
})

test('docs/guide.md lists the keys too', async () => {
  const md = await readFile('docs/guide.md', 'utf8')
  assert.match(md, /Alt\+↑/)
  assert.match(md, /Alt\+↓/)
})

const todo = (over: Partial<Todo>): Todo => ({
  id: 'x',
  ref: '',
  title: 'x',
  status: 'ready',
  priority: null,
  tags: [],
  description: '',
  notes: '',
  links: [],
  sessions: [],
  project: null,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
  doneAt: null,
  parentId: null,
  ...over
})

/** The rows of the drop zone `status` in `html`, in the order drawn, read as reorderKey reads them. */
function slotsIn(html: string, status: Status): Slot[] {
  const zone = html.split('data-drop-status="').find((part) => part.startsWith(`${status}"`)) ?? ''
  return [...zone.matchAll(/<div class="row([^"]*)"[^>]*data-drag-id="([^"]+)">/g)].map((m) => ({
    id: m[2],
    child: /\bis-child\b/.test(m[1]),
    leaving: /\bis-leaving\b/.test(m[1])
  }))
}

const nested = (todos: Todo[]): string => listHtml(todos, 'all', '', 'any', {}, true, new Map(), {}, true)

/** Alt+Up or Alt+Down on `id` in the nested list, sent through moveTodo as reorderKey sends it: the to-dos after, and what is said. */
function press(todos: Todo[], id: string, zone: Status, step: Step): { todos: Todo[]; said: string; status?: Status } {
  const key = keyMove(slotsIn(nested(todos), zone), id, zone, step, (key) => todos.find((t) => t.id === key))
  assert.ok(key, `${id} is not in the ${zone} zone`)
  if (!key?.move) return { todos, said: key?.said ?? '' }
  const moved = moveTodo(todos, id, key.move.status, key.move.beforeId, 1, { answer: true })
  return { todos: moved?.todos ?? todos, said: key.said, status: key.move.status }
}

/** The sub-issues of `parent` with `status`, in the order the nested list draws them. */
const kidsIn = (todos: Todo[], parent: string, status: Status): string[] =>
  slotsIn(nested(todos), todos.find((t) => t.id === parent)?.status ?? 'ready')
    .filter((s) => s.child && todos.find((t) => t.id === s.id)?.status === status)
    .map((s) => s.id)

// The nested list draws a sub-issue in its parent's status group: a Ready sub-issue under an In progress parent sits in the doing zone.
const family = (): Todo[] => [
  todo({ id: 'p', title: 'Parent', status: 'doing', order: 0 }),
  todo({ id: 'k1', title: 'Kid one', status: 'ready', parentId: 'p', order: 1 }),
  todo({ id: 'k2', title: 'Kid two', status: 'doing', parentId: 'p', order: 2 }),
  todo({ id: 'k3', title: 'Kid three', status: 'ready', parentId: 'p', order: 3 }),
  todo({ id: 'o', title: 'Other', status: 'ready', order: 5 })
]

test('keyMove: a sub-issue in its parent’s group keeps its own status when it moves', () => {
  assert.deepEqual(
    slotsIn(nested(family()), 'doing').map((s) => s.id),
    ['p', 'k1', 'k2', 'k3'],
    'the Ready sub-issues sit in the doing zone, under their parent'
  )
  const up = press(family(), 'k3', 'doing', -1)
  assert.equal(up.status, 'ready', 'sent with its own status, not the zone’s')
  assert.equal(up.todos.find((t) => t.id === 'k3')?.status, 'ready', 'still Ready after the move')
  const down = press(family(), 'k1', 'doing', 1)
  assert.equal(down.todos.find((t) => t.id === 'k1')?.status, 'ready')
})

test('keyMove: a sub-issue moves among its parent’s sub-issues of its own status, in the right order', () => {
  assert.deepEqual(kidsIn(family(), 'p', 'ready'), ['k1', 'k3'])
  const up = press(family(), 'k3', 'doing', -1)
  assert.deepEqual(kidsIn(up.todos, 'p', 'ready'), ['k3', 'k1'], 'up one place, past the Ready one above, not the In progress one')
  assert.equal(up.said, 'Moved Kid three to position 1 of 2')
  const down = press(family(), 'k1', 'doing', 1)
  assert.deepEqual(kidsIn(down.todos, 'p', 'ready'), ['k3', 'k1'], 'down one place')
  assert.equal(down.said, 'Moved Kid one to position 2 of 2')
  assert.deepEqual(kidsIn(down.todos, 'p', 'doing'), ['k2'], 'the In progress sibling stays put')
  assert.equal(down.todos.find((t) => t.id === 'k2')?.order, 2)
})

test('keyMove: a sub-issue alone in its status, or at either end of it, says so and does not move', () => {
  const first = press(family(), 'k1', 'doing', -1)
  assert.equal(first.said, 'Kid one is already first')
  assert.equal(first.status, undefined, 'nothing sent')
  assert.equal(press(family(), 'k3', 'doing', 1).said, 'Kid three is already last')
  // The In progress sub-issue is the only one of its status: both ways are an end, though Ready siblings sit around it.
  assert.equal(press(family(), 'k2', 'doing', -1).said, 'Kid two is already first')
  assert.equal(press(family(), 'k2', 'doing', 1).said, 'Kid two is already last')
})

test('keyMove: top rows move among the top rows of their zone, in its status', () => {
  const todos = [
    todo({ id: 'a', title: 'A', status: 'ready', order: 1 }),
    todo({ id: 'k', title: 'K', status: 'ready', parentId: 'a', order: 2 }),
    todo({ id: 'b', title: 'B', status: 'ready', order: 3 })
  ]
  const html = nested(todos)
  const key = keyMove(slotsIn(html, 'ready'), 'b', 'ready', -1, (id) => todos.find((t) => t.id === id))
  assert.deepEqual(key, { move: { status: 'ready', beforeId: 'a' }, said: 'Moved B to position 1 of 2' }, 'the sub-issue between them is not a place')
})

test('keyMove: a row on its way out is no place to land, and one not drawn moves nowhere', () => {
  const find = (id: string): Pick<Todo, 'title' | 'parentId' | 'status'> | undefined => ({ title: id.toUpperCase(), parentId: null, status: 'ready' })
  const slots: Slot[] = [
    { id: 'a', child: false, leaving: false },
    { id: 'b', child: false, leaving: true },
    { id: 'c', child: false, leaving: false }
  ]
  assert.deepEqual(keyMove(slots, 'c', 'ready', -1, find), { move: { status: 'ready', beforeId: 'a' }, said: 'Moved C to position 1 of 2' })
  assert.equal(keyMove(slots, 'x', 'ready', -1, find), null)
})

/** Dropping `id` in the `zone` of the nested list with the pointer above `over` (null: below all), sent through moveTodo as the drop handler sends it. */
function drop(todos: Todo[], id: string, zone: Status, over: string | null): { todos: Todo[]; status?: Status } {
  const html = nested(todos)
  const child = slotsIn(html, zone).find((s) => s.id === id)?.child ?? false
  const sent = dragMove(slotsIn(html, zone), id, child, over, zone, (key) => todos.find((t) => t.id === key))
  if (!sent) return { todos }
  const moved = moveTodo(todos, id, sent.status, sent.beforeId, 1, { answer: true })
  return { todos: moved?.todos ?? todos, status: sent.status }
}

test('dragMove: a sub-issue dropped in its parent’s group keeps its own status', () => {
  const a = drop(family(), 'k3', 'doing', 'k1')
  assert.equal(a.status, 'ready', 'sent with its own status, not the group’s')
  assert.equal(a.todos.find((t) => t.id === 'k3')?.status, 'ready')
  assert.deepEqual(kidsIn(a.todos, 'p', 'ready'), ['k3', 'k1'])
  const b = drop(family(), 'k1', 'doing', null)
  assert.equal(b.todos.find((t) => t.id === 'k1')?.status, 'ready')
  assert.deepEqual(kidsIn(b.todos, 'p', 'ready'), ['k3', 'k1'], 'below them all: last among the Ready ones')
})

test('dragMove: a sub-issue lands before the next sibling of its own status, skipping others', () => {
  const todos = [...family(), todo({ id: 'k4', title: 'Kid four', status: 'ready', parentId: 'p', order: 4 })]
  // Pointer above the In progress sibling k2: the first Ready sibling at or after it is k3.
  const a = drop(todos, 'k4', 'doing', 'k2')
  assert.deepEqual(kidsIn(a.todos, 'p', 'ready'), ['k1', 'k4', 'k3'])
  assert.deepEqual(kidsIn(a.todos, 'p', 'doing'), ['k2'])
  assert.equal(a.todos.find((t) => t.id === 'k2')?.order, 2, 'the In progress sibling stays put')
})

test('dragMove: a sub-issue dropped where it already is does nothing', () => {
  assert.equal(drop(family(), 'k3', 'doing', null).status, undefined, 'already last of the Ready ones')
  assert.equal(drop(family(), 'k1', 'doing', 'k2').status, undefined, 'already before k3, the next Ready one')
  assert.equal(drop(family(), 'k1', 'doing', 'k3').status, undefined)
})

test('dragMove: a top row or card is dropped in the zone’s status, before the row under the pointer', () => {
  const todos = family()
  assert.deepEqual(dragMove(slotsIn(nested(todos), 'ready'), 'o', false, null, 'ready', (id) => todos.find((t) => t.id === id)), { status: 'ready', beforeId: null })
  assert.deepEqual(dragMove(slotsIn(nested(todos), 'doing'), 'o', false, 'p', 'doing', (id) => todos.find((t) => t.id === id)), { status: 'doing', beforeId: 'p' })
})

test('dragMove: a top row dropped on a nested sub-issue lands beside its parent’s group, not at the end of the zone', () => {
  const todos = [...family(), todo({ id: 'q', title: 'Next top row', status: 'doing', order: 6 }), todo({ id: 'z', title: 'Last top row', status: 'doing', order: 7 })]
  const find = (id: string) => todos.find((t) => t.id === id)
  const zone = slotsIn(nested(todos), 'doing')
  assert.deepEqual(
    zone.map((s) => s.id),
    ['p', 'k1', 'k2', 'k3', 'q', 'z']
  )
  // The pointer is below p's middle and above a sub-issue's: after p's last sub-issue, before the next top row.
  for (const over of ['k1', 'k2', 'k3']) assert.deepEqual(dragMove(zone, 'o', false, over, 'doing', find), { status: 'doing', beforeId: 'q' }, `above ${over}`)
  const moved = moveTodo(todos, 'o', 'doing', 'q', 1, { answer: true })
  assert.deepEqual(
    slotsIn(nested(moved?.todos ?? todos), 'doing').map((s) => s.id),
    ['p', 'k1', 'k2', 'k3', 'o', 'q', 'z']
  )
  // Top rows keep the old rule; the last group has no top row after it: the end.
  assert.deepEqual(dragMove(zone, 'o', false, 'q', 'doing', find), { status: 'doing', beforeId: 'q' })
  const alone = slotsIn(nested(family()), 'doing')
  assert.deepEqual(dragMove(alone, 'o', false, 'k2', 'doing', find), { status: 'doing', beforeId: null }, 'nothing after the group: the end')
})

test('dragMove: a sub-issue dropped in a group that is not its parent’s does nothing', () => {
  const todos = family()
  const find = (id: string) => todos.find((t) => t.id === id)
  // k1 is drawn in its parent's zone (doing); the ready zone holds only the top row o.
  const other = slotsIn(nested(todos), 'ready')
  assert.deepEqual(
    other.map((s) => s.id),
    ['o']
  )
  assert.equal(dragMove(other, 'k1', true, null, 'ready', find), null, 'below all of them')
  assert.equal(dragMove(other, 'k1', true, 'o', 'ready', find), null, 'above the row there')
  assert.equal(dragMove([], 'k1', true, null, 'review', find), null, 'an empty zone')
  // Its own group still moves it.
  const own = slotsIn(nested(todos), 'doing')
  assert.deepEqual(dragMove(own, 'k3', true, 'k1', 'doing', find), { status: 'ready', beforeId: 'k1' })
})

/** The row or card `id` in `html`, as dragstart reads it: its id and its classes. */
function elementIn(html: string, id: string): { dataset: { dragId?: string }; classList: { contains(name: string): boolean } } {
  const m = new RegExp(`<(?:div|article) class="(?:row|card)([^"]*)"[^>]*data-drag-id="${id}"`).exec(html)
  assert.ok(m, `${id} is not drawn`)
  const classes = new Set((m?.[1] ?? '').split(' '))
  return { dataset: { dragId: id }, classList: { contains: (c) => classes.has(c) } }
}

/** The cards of the board column `status` in `html`, in the order drawn. */
function cardsIn(html: string, status: Status): Slot[] {
  const zone = html.split('data-drop-status="').find((part) => part.startsWith(`${status}"`)) ?? ''
  return [...zone.split('</section>')[0].matchAll(/<article class="card([^"]*)"[^>]*data-drag-id="([^"]+)"/g)].map((m) => ({
    id: m[2],
    child: /\bis-child\b/.test(m[1]),
    leaving: /\bis-leaving\b/.test(m[1])
  }))
}

test('grabbed: a drag takes its id and whether it is nested from the item the pointer took, not from another copy of it', () => {
  const todos = family()
  // With Sub-issues set to "Under their parent" the board tab also paints the nested list, hidden: the same sub-issue is drawn twice.
  const list = nested(todos)
  const board = boardHtml(todos, '', 'any', {}, true, new Map(), {}, todos)
  assert.deepEqual(grabbed(elementIn(list, 'k1')), { id: 'k1', child: true }, 'its row in the nested list')
  assert.deepEqual(grabbed(elementIn(board, 'k1')), { id: 'k1', child: false }, 'its card on the board is not nested')
  assert.equal(grabbed({ dataset: {}, classList: { contains: () => false } }), null, 'nothing to drag without an id')
})

test('dragMove: a sub-issue card dropped in a board column changes status, though its hidden list row is nested', () => {
  const todos = family()
  const find = (id: string) => todos.find((t) => t.id === id)
  const list = nested(todos)
  const board = boardHtml(todos, '', 'any', {}, true, new Map(), {}, todos)
  assert.equal(slotsIn(list, 'doing').find((s) => s.id === 'k1')?.child, true, 'the hidden row is nested')
  const grab = grabbed(elementIn(board, 'k1'))
  assert.ok(grab)
  const column = cardsIn(board, 'doing')
  assert.deepEqual(
    column.map((s) => s.id),
    ['p', 'k2']
  )
  const sent = dragMove(column, 'k1', grab?.child ?? true, 'k2', 'doing', find)
  assert.deepEqual(sent, { status: 'doing', beforeId: 'k2' }, 'the column’s status, before the card under the pointer')
  assert.equal(dragMove(column, 'k1', grab?.child ?? true, null, 'doing', find)?.status, 'doing')
  const moved = moveTodo(todos, 'k1', 'doing', 'k2', 1, { answer: true })
  assert.equal(moved?.todos.find((t) => t.id === 'k1')?.status, 'doing')
})

test('app: dragstart records whether the item is nested, and the drop reads it back instead of searching the page', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  assert.match(app, /grabbed\(item\)/, 'dragstart reads the item it was given')
  const drop = app.slice(app.indexOf('function dropped('), app.indexOf("document.addEventListener('drop'"))
  assert.ok(drop.length > 100, 'found the drop handler')
  assert.ok(!/document\.querySelector(<[^>\n]*>)?\([^\n]*data-drag-id/.test(drop), 'no page-wide search for the dragged item: the board tab draws the same to-do twice')
  assert.match(drop, /dragMove\(slots, id, dragChild,/, 'the drop passes what dragstart recorded')
  const end = app.slice(app.indexOf('function endDrag('))
  assert.match(end.slice(0, 200), /dragChild = false/, 'the end of a drag forgets it')
})

test('app: the drag ends in the drop itself and on dragend; a redraw that replaced the dragged item keeps it going, and the first mouse or key event ends it', async () => {
  const app = await readFile('src/ui/app.ts', 'utf8')
  const listener = app.slice(app.indexOf("document.addEventListener('drop'"), app.indexOf("document.addEventListener('dragend'"))
  assert.match(listener, /finally \{\s*endDrag\(\)/, 'the drop ends the drag even when it redraws or throws')
  assert.match(app, /document\.addEventListener\('dragend', endDrag\)/, 'dragend still ends it')
  assert.match(app, /dragNode = item/, 'dragstart keeps the dragged node')
  assert.ok(!app.includes('endLostDrag'), 'a redraw no longer ends the drag at once: Chromium keeps it going after its source is removed, and the user’s drop must still land')
  const follow = app.slice(app.indexOf('function followDrag('), app.indexOf('function dropped('))
  assert.ok(follow.length > 200, 'found followDrag')
  assert.match(follow, /dragId === null \|\| dragNode\?\.isConnected\) return/, 'a drag whose item is still drawn is left alone')
  assert.match(follow, /dragNode = itemOf\(dragId\)/, 'the drag follows the redrawn item')
  assert.match(follow, /dragNode\?\.classList\.add\('is-dragging'\)/, 'the redrawn item is marked as dragged again')
  assert.ok(!/endDrag\(\)/.test(follow), 'the redraw itself never ends the drag: dragover would refuse the drop')
  assert.match(follow, /\['mousemove', 'pointerdown', 'keydown'\]/, 'the first mouse or key event after the replacement ends it, since no dragend is heard')
  assert.match(follow, /document\.addEventListener\(type, endDrag, \{ signal: watch\.signal \}\)/, 'those listeners end the drag and go away with it')
  const end = app.slice(app.indexOf('function endDrag('), app.indexOf('function followDrag('))
  assert.match(end, /dragWatch\?\.abort\(\)\s*dragWatch = null/, 'the end of a drag removes those listeners')
  const start = app.slice(app.indexOf("document.addEventListener('dragstart'"), app.indexOf("document.addEventListener('dragover'"))
  assert.match(start, /dragWatch\?\.abort\(\)/, 'a new drag drops the old drag’s listeners')
  const draw = app.slice(app.indexOf('function draw()'), app.indexOf('function markHeld()'))
  assert.match(draw, /markHeld\(\)\s*followDrag\(\)/, 'every redraw checks it')
})

test('CTRL-20: dragMove returns null when find(id) is undefined (deleted item)', () => {
  const todos = family()
  const missing = (): undefined => undefined
  const readySlots = slotsIn(nested(todos), 'ready')
  const doingSlots = slotsIn(nested(todos), 'doing')
  assert.equal(dragMove(readySlots, 'o', false, null, 'ready', missing), null, 'deleted top-level item produces no move')
  assert.equal(dragMove(doingSlots, 'k1', true, 'k3', 'doing', missing), null, 'deleted nested sub-issue produces no move')
})
