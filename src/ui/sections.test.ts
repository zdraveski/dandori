import { assert, test } from 'orca/testing'
import { foldFor, LIST_MIN, SETTLE_MS, startSections, type SectionsEnv } from './sections'

test('a section folds only when the list would drop below its minimum, the lowest open one first', () => {
  assert.equal(LIST_MIN, 120)
  assert.equal(foldFor(120, [true, true]), -1, 'at the minimum: room enough')
  assert.equal(foldFor(119, [true, true]), 1, 'the lowest open one')
  assert.equal(foldFor(80, [true, false]), 0, 'skips a folded one')
  assert.equal(foldFor(40, [false, false]), -1, 'all folded: nothing left to fold')
  assert.equal(foldFor(40, []), -1, 'no sections')
})

/** The least DOM startSections reads, with observers, frames and timeouts fired by hand. */
function setup(keys: string[], opts: { notesOpen?: boolean } = {}) {
  const classes = new Set<string>(opts.notesOpen ? [] : ['is-collapsed'])
  const notes = { hidden: false, classList: { contains: (c: string) => classes.has(c) } }
  const list = { clientHeight: 300, offsetParent: {} }
  const top = { scrollHeight: 500, clientHeight: 500 }
  let onEnd: (e: { target: unknown }) => void = () => {}
  const container = {
    hidden: false,
    scrollHeight: 0,
    clientHeight: 0,
    querySelectorAll: () => keys.map((key) => ({ dataset: { key } })),
    addEventListener: (_type: string, fn: (e: { target: unknown }) => void) => void (onEnd = fn)
  }
  let resized = (): void => {}
  let mutated = (): void => {}
  let frames: (() => void)[] = []
  const timeouts = new Map<number, () => void>()
  let nextId = 1
  const env: SectionsEnv = {
    observeResize: (_els, fn) => void (resized = fn),
    observeAttrs: (_el, fn) => void (mutated = fn),
    frame: (fn) => void frames.push(fn),
    later: (fn) => (timeouts.set(nextId, fn), nextId++),
    cancel: (h) => void timeouts.delete(h as number)
  }
  let redraws = 0
  const s = startSections(container as never, list as never, top as never, notes as never, () => redraws++, env)
  return {
    s,
    /** The list's height: what the next resize measures. */
    room: (px: number) => (list.clientHeight = px),
    /** How much of the sections their height cap hides, to be scrolled to. */
    hides: (px: number) => (container.scrollHeight = px),
    resize: () => resized(),
    notes: (open: boolean) => (open ? classes.delete('is-collapsed') : classes.add('is-collapsed'), mutated()),
    flush: () => {
      const run = frames
      frames = []
      for (const fn of run) fn()
    },
    pendingFrames: () => frames.length,
    transitionEnd: () => onEnd({ target: { classList: { contains: (c: string) => c === 'sec-body' } } }),
    fireTimeouts: () => {
      const run = [...timeouts.values()]
      timeouts.clear()
      for (const fn of run) fn()
    },
    pendingTimeouts: () => timeouts.size,
    redraws: () => redraws,
    shut: () => keys.filter((k) => s.isShut(k))
  }
}

test('opening Notes folds every section; closing it opens them again', () => {
  const t = setup(['agents', 'today'])
  t.notes(true)
  assert.deepEqual(t.shut(), ['agents', 'today'])
  t.flush()
  assert.equal(t.redraws(), 1)
  t.notes(false)
  assert.deepEqual(t.shut(), [])
})

test('closing Notes opens only what Notes folded, not a section the user folded by hand', () => {
  const t = setup(['agents', 'today'])
  t.s.toggle('today')
  t.notes(true)
  t.notes(false)
  assert.deepEqual(t.shut(), ['today'], 'the hand-folded one stays folded')
  t.notes(true)
  t.s.toggle('agents')
  t.s.toggle('agents')
  t.notes(false)
  assert.deepEqual(t.shut(), ['agents', 'today'], 'one the user opened and folded again while Notes was open is theirs now')
})

test('a section first showing while Notes is open starts folded', () => {
  const t = setup(['agents'], { notesOpen: true })
  assert.equal(t.s.isShut('agents'), true)
  t.notes(false)
  assert.equal(t.s.isShut('agents'), false)
  assert.equal(t.s.isShut('today'), false, 'Notes closed: a new one starts open')
})

test('the 120 px rule folds the lowest open section, redrawing on the next frame, at most one pending', () => {
  const t = setup(['agents', 'today'])
  t.resize()
  assert.deepEqual(t.shut(), [], 'room enough')
  t.room(100)
  t.resize()
  assert.deepEqual(t.shut(), ['today'])
  assert.equal(t.redraws(), 0, 'not inside the resize callback')
  t.notes(true)
  t.notes(false)
  assert.equal(t.pendingFrames(), 1, 'one frame pending at most')
  t.flush()
  assert.equal(t.redraws(), 1)
})

test('sections held to their height cap scroll, they do not fold: the list keeps its room', () => {
  const t = setup(['agents', 'today'])
  t.room(150)
  t.hides(60)
  t.resize()
  assert.deepEqual(t.shut(), [])
})

test('no cascade: while a fold eases, resizes are ignored; once it ends the list is measured again', () => {
  const t = setup(['a', 'b', 'c'])
  t.room(100)
  t.resize()
  t.flush()
  // Mid-animation the list still looks short: no second fold.
  t.resize()
  t.resize()
  assert.deepEqual(t.shut(), ['c'])
  // The fold ended and gave the list its room: nothing more folds.
  t.room(200)
  t.transitionEnd()
  assert.deepEqual(t.shut(), ['c'])
  assert.equal(t.pendingTimeouts(), 0, 'the fallback is cleared')
  // Still short after a settled fold: the next one folds, then waits again.
  t.room(100)
  t.resize()
  assert.deepEqual(t.shut(), ['b', 'c'])
  t.resize()
  assert.deepEqual(t.shut(), ['b', 'c'])
  // No transition (reduced motion): the timeout ends the wait and the list is measured again.
  t.fireTimeouts()
  assert.deepEqual(t.shut(), ['a', 'b', 'c'])
  t.fireTimeouts()
  assert.ok(SETTLE_MS > 220, 'longer than the fold transition')
})
