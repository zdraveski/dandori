// flip.ts against a small stand-in for the DOM (the test runner has none): what it measures and which animations it starts.
// Not covered here: real layout, CSS, and how the animations look; the frame captures in the motion harness cover those.

import { assert, test } from 'orca/testing'
import { barShot, exitGhost, measure, play, prepareGrowBar, preparePlay, type KeyOf } from './flip'
import { springOr } from './motion'

type Rect = { left: number; top: number; width: number; height: number }
type Played = { frames: Keyframe[]; options: KeyframeAnimationOptions; id: string }

/** Just enough of an element for flip.ts: boxes, attributes, classes, children, clones and recorded animations. */
class Fake {
  attrs = new Map<string, string>()
  classes = new Set<string>()
  children: Fake[] = []
  parentElement: Fake | null = null
  played: Played[] = []
  style: Record<string, string> = {}
  inert = false
  hidden = false
  isConnected = true
  scrollLeft = 0
  scrollTop = 0
  clientLeft = 0
  clientTop = 0
  offsetLeft = 0
  offsetTop = 0
  offsetWidth = 0
  offsetHeight = 0
  offsetParent: Fake | null = null
  listeners = new Map<string, Set<(e: Event) => void>>()
  rect: Rect
  constructor(rect: Rect, attrs: Record<string, string> = {}) {
    this.rect = rect
    this.offsetLeft = rect.left
    this.offsetTop = rect.top
    this.offsetWidth = rect.width
    this.offsetHeight = rect.height
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
  }
  get classList() {
    return { add: (c: string) => this.classes.add(c), remove: (c: string) => this.classes.delete(c), contains: (c: string) => this.classes.has(c) }
  }
  add(...kids: Fake[]): this {
    for (const kid of kids) {
      kid.parentElement = this
      this.children.push(kid)
    }
    return this
  }
  append(kid: Fake): void {
    this.add(kid)
  }
  after(sibling: Fake): void {
    if (!this.parentElement) return
    const at = this.parentElement.children.indexOf(this)
    sibling.parentElement = this.parentElement
    this.parentElement.children.splice(at + 1, 0, sibling)
  }
  remove(): void {
    if (!this.parentElement) return
    const at = this.parentElement.children.indexOf(this)
    if (at >= 0) this.parentElement.children.splice(at, 1)
    this.parentElement = null
    this.isConnected = false
  }
  addEventListener(type: string, fn: (e: Event) => void): void {
    let set = this.listeners.get(type)
    if (!set) this.listeners.set(type, (set = new Set()))
    set.add(fn)
  }
  removeEventListener(type: string, fn: (e: Event) => void): void {
    this.listeners.get(type)?.delete(fn)
  }
  dispatch(type: string, event: Record<string, unknown>): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ target: this, ...event } as unknown as Event)
  }
  all(): Fake[] {
    return this.children.flatMap((c) => [c, ...c.all()])
  }
  /** `[k]` finds the followed elements; `*` every descendant. */
  querySelectorAll(selector: string): Fake[] {
    return selector === '*' ? this.all() : this.all().filter((e) => e.attrs.has('k'))
  }
  getBoundingClientRect() {
    return this.rect
  }
  getClientRects() {
    return this.rect.width > 0 ? [this.rect] : []
  }
  closest(selector: string): Fake | null {
    const cls = selector.replace(/^\./, '')
    for (let e: Fake | null = this; e; e = e.parentElement) if (e.classes.has(cls)) return e
    return null
  }
  getAttributeNames(): string[] {
    return [...this.attrs.keys()]
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name)
  }
  cloneNode(): Fake {
    const copy = new Fake({ ...this.rect }, Object.fromEntries(this.attrs))
    for (const c of this.classes) copy.classes.add(c)
    for (const kid of this.children) copy.add(kid.cloneNode())
    return copy
  }
  animate(frames: Keyframe[], options: KeyframeAnimationOptions) {
    const record: Played = { frames, options, id: '' }
    this.played.push(record)
    const anim = {
      finished: new Promise<void>(() => {}),
      cancel: () => {},
      get id() {
        return record.id
      },
      set id(v: string) {
        record.id = v
      }
    }
    return anim
  }
  getAnimations() {
    return []
  }
}

const g = globalThis as unknown as { innerHeight?: number }
g.innerHeight = 800

const keyOf: KeyOf = (el) => el.getAttribute('k')
const box = (left: number, top: number, width = 200, height = 30): Rect => ({ left, top, width, height })
const asEl = (f: Fake): HTMLElement => f as unknown as HTMLElement

test('measure: boxes relative to the region, its scroll counted; hidden, unnamed and copied elements skipped; nesting noted', () => {
  const root = new Fake(box(100, 50, 400, 400))
  root.scrollTop = 20
  const column = new Fake(box(100, 50, 200, 300), { k: 'col' })
  const card = new Fake(box(110, 80), { k: 'a' })
  column.add(card)
  const hidden = new Fake(box(0, 0, 0, 0), { k: 'h' })
  const ghost = new Fake(box(100, 50), { k: 'g' })
  ghost.classes.add('flip-ghost')
  const unnamed = new Fake(box(100, 50))
  unnamed.attrs.set('k', '')
  root.add(column, hidden, ghost, unnamed)
  const shot = measure(asEl(root), '[k]', keyOf)
  assert.deepEqual([...(shot?.items.keys() ?? [])], ['col', 'a'])
  assert.deepEqual(shot?.items.get('a')?.box, { x: 10, y: 50, w: 200, h: 30 })
  assert.equal(shot?.items.get('a')?.parent, 'col')
  assert.equal(measure(asEl(new Fake(box(0, 0, 0, 0))), '[k]', keyOf), null, 'a hidden region: nothing to measure')
})

test('play: a moved element glides from where it was; one that stayed is left alone', () => {
  const root = new Fake(box(0, 0, 400, 400))
  const a = new Fake(box(0, 0), { k: 'a' })
  const b = new Fake(box(0, 30), { k: 'b' })
  root.add(a, b)
  const before = measure(asEl(root), '[k]', keyOf)
  a.rect = box(0, 30)
  b.rect = box(0, 30.4)
  play(before, asEl(root), '[k]', keyOf)
  assert.equal(a.played.length, 1)
  assert.deepEqual(a.played[0]?.frames, [{ transform: 'translate(0px, -30px)' }, { transform: 'none' }])
  assert.equal(a.played[0]?.id, 'flip')
  assert.equal(b.played.length, 0, 'under a pixel: no glide')
})

test('play: a settling element springs in and is marked landing; a landing one starts from the drop point', () => {
  const root = new Fake(box(0, 0, 400, 400))
  const a = new Fake(box(0, 0), { k: 'a' })
  const keep = new Fake(box(0, 100), { k: 'keep' })
  root.add(a, keep)
  const before = measure(asEl(root), '[k]', keyOf)
  a.rect = box(0, 60)
  play(before, asEl(root), '[k]', keyOf, { landing: { key: 'a', left: 50, top: 200 }, settle: new Set(['a', 'keep']) })
  assert.deepEqual(a.played[0]?.frames, [{ transform: 'translate(50px, 140px) scale(1.03)' }, { transform: 'none' }], 'two-keyframe settle from under the pointer')
  assert.ok(a.classes.has('is-landing'))
  assert.ok(keep.classes.has('is-landing'), 'settles where it is even without a move')
  assert.equal(keep.played.length, 0)

  // Unrelated CSS animationend on el must not clear is-landing; only land-glow clears it.
  a.dispatch('animationend', { animationName: 'ring-in' })
  assert.ok(a.classes.has('is-landing'), 'ring-in keeps is-landing')
  a.dispatch('animationend', { animationName: 'done-flush' })
  assert.ok(a.classes.has('is-landing'), 'done-flush keeps is-landing')
  a.dispatch('animationend', { animationName: 'land-glow' })
  assert.ok(!a.classes.has('is-landing'), 'land-glow clears is-landing')
})

test('play: a glide still under way is stopped before the new place is measured, so it turns back without a jump', () => {
  const root = new Fake(box(0, 0, 400, 400))
  const a = new Fake(box(0, 0), { k: 'a' })
  root.add(a)
  // Where the old glide holds it: 26px above its place.
  const before = measure(asEl(root), '[k]', keyOf)
  a.rect = box(0, 30)
  let gliding = true
  a.getBoundingClientRect = () => (gliding ? box(0, 4) : a.rect)
  a.getAnimations = () => (gliding ? [{ id: 'flip', cancel: () => (gliding = false) } as never] : [])
  play(before, asEl(root), '[k]', keyOf)
  assert.equal(a.played[0]?.frames[0]?.transform, 'translate(0px, -30px)')
})

test('play: a row still fading in when the list is drawn again goes on from there', () => {
  const root = new Fake(box(0, 0, 400, 400))
  const keep = new Fake(box(0, 0), { k: 'keep' })
  root.add(keep)
  const before = measure(asEl(root), '[k]', keyOf)
  const fresh = new Fake(box(0, 30), { k: 'new' })
  root.add(fresh)
  play(before, asEl(root), '[k]', keyOf)
  assert.equal(fresh.played[0]?.id, 'enter')

  // 70 ms in, the list is drawn again with a new element for the row.
  fresh.getAnimations = () => [{ id: 'enter', playState: 'running', currentTime: 70 } as never]
  const mid = measure(asEl(root), '[k]', keyOf)
  const again = new Fake(box(0, 30), { k: 'new' })
  root.children = [keep, again]
  let resumed = {} as { currentTime?: number }
  const animate = again.animate.bind(again)
  again.animate = (frames, options) => (resumed = animate(frames, options) as never)
  play(mid, asEl(root), '[k]', keyOf)
  assert.equal(again.played.length, 1)
  assert.equal(again.played[0]?.frames[0]?.opacity, 0)
  assert.equal(resumed.currentTime, 70)

  // The element was kept: its fade goes on by itself.
  const same = measure(asEl(root), '[k]', keyOf)
  again.getAnimations = () => [{ id: 'enter', playState: 'running', currentTime: 90, cancel: () => assert.fail('cancelled') } as never]
  const kept = measure(asEl(root), '[k]', keyOf)
  play(kept ?? same, asEl(root), '[k]', keyOf)
  assert.equal(again.played.length, 1)
})

test('play: a gone element fades as an inert copy that keeps its colour and status, never its id or other data', () => {
  const root = new Fake(box(0, 0, 400, 400))
  const a = new Fake(box(0, 0), { k: 'a', id: 'row-a', 'data-color': 'blue', 'data-status': 'ready', 'data-drag-id': 'a' })
  const dot = new Fake(box(0, 0, 8, 8), { 'data-color': 'red', 'data-id': 'a' })
  a.add(dot)
  const b = new Fake(box(0, 30), { k: 'b' })
  root.add(a, b)
  const before = measure(asEl(root), '[k]', keyOf)
  root.children = [b]
  a.isConnected = false
  play(before, asEl(root), '[k]', keyOf)
  const copy = root.children.find((c) => c.classes.has('flip-ghost'))
  assert.ok(copy, 'a copy stands where it was')
  assert.equal(copy?.inert, true)
  assert.deepEqual(copy?.getAttributeNames().sort(), ['aria-hidden', 'data-color', 'data-status', 'k'])
  assert.deepEqual(copy?.children[0]?.getAttributeNames(), ['data-color'])
  assert.equal(copy?.played[0]?.frames[1]?.opacity, 0)
})

test('the spring easing is used only where the browser reads linear(); otherwise the ease-out curve', () => {
  assert.equal(springOr(true, 'linear(0, 1)', 'ease'), 'linear(0, 1)')
  assert.equal(springOr(false, 'linear(0, 1)', 'ease'), 'ease')
  assert.equal(springOr(true, '', 'ease'), 'ease', 'no token: ease-out')
})

test('exitGhost positions fixed using getBoundingClientRect regardless of scroll container offsetTop', () => {
  const host = new Fake(box(0, 0, 400, 600))
  const search = new Fake(box(12, 48, 320, 34), { id: 'search-row', role: 'search' })
  // Simulate a scrolled .split-top where offsetTop ignores scrollTop (180px vs 48px viewport top).
  search.offsetParent = host
  search.offsetTop = 180
  search.offsetLeft = 12
  host.add(search)

  exitGhost(asEl(search), [{ opacity: 1 }, { opacity: 0 }])
  const copy = host.children.find((c) => c.classes.has('flip-ghost'))
  assert.ok(copy)
  assert.equal(copy?.style.position, 'fixed')
  assert.equal(copy?.style.left, '12px')
  assert.equal(copy?.style.top, '48px')
  assert.equal(copy?.style.width, '320px')
  assert.equal(copy?.style.height, '34px')
  assert.equal(copy?.style.zIndex, '4')
  assert.equal(copy?.getAttribute('id'), null)
  assert.equal(copy?.getAttribute('role'), null)

  // Fixed element (no offsetParent) keeps stylesheet z-index (empty inline zIndex).
  const fixedEl = new Fake(box(20, 500, 300, 40), { id: 'error', role: 'alert' })
  fixedEl.offsetParent = null
  host.add(fixedEl)
  exitGhost(asEl(fixedEl), [{ opacity: 1 }, { opacity: 0 }])
  const fixedCopy = host.children.filter((c) => c.classes.has('flip-ghost'))[1]
  assert.equal(fixedCopy?.style.position, 'fixed')
  assert.equal(fixedCopy?.style.top, '500px')
  assert.equal(fixedCopy?.style.zIndex, '')
})

test('D2-perf-06: preparePlay hoists scrollTop/clientTop reads outside plan.moves and defers all writes until commit', () => {
  const root = new Fake(box(0, 0, 400, 400))
  const a = new Fake(box(0, 0), { k: 'a' })
  const b = new Fake(box(0, 40), { k: 'b' })
  const c = new Fake(box(0, 80), { k: 'c' })
  root.add(a, b, c)
  const before = measure(asEl(root), '[k]', keyOf)
  a.rect = box(0, 40)
  b.rect = box(0, 80)
  root.children = [a, b]
  c.isConnected = false

  let scrollReads = 0
  let clientTopReads = 0
  Object.defineProperty(root, 'scrollTop', {
    get() {
      scrollReads++
      return 0
    }
  })
  Object.defineProperty(root, 'clientTop', {
    get() {
      clientTopReads++
      return 0
    }
  })

  const commit = preparePlay(before, asEl(root), '[k]', keyOf, { settle: new Set(['a', 'b']) })
  assert.ok(commit, 'preparePlay returns write-phase runner')
  assert.equal(a.played.length, 0, 'no animations started during read phase')
  assert.equal(a.classes.has('is-landing'), false, 'no is-landing write during read phase')
  assert.equal(root.children.filter((n) => n.classes.has('flip-ghost')).length, 0, 'no ghost appended during read phase')
  const readsBeforeCommit = scrollReads
  const clientReadsBeforeCommit = clientTopReads
  assert.equal(readsBeforeCommit, 2, 'scrollTop read once in measure() and once in preparePlay()')
  assert.equal(clientReadsBeforeCommit, 2, 'clientTop read once in measure() and once in preparePlay()')

  commit()
  assert.equal(scrollReads, readsBeforeCommit, 'zero scrollTop reads during write/markLanding loop')
  assert.equal(clientTopReads, clientReadsBeforeCommit, 'zero clientTop reads during write/markLanding loop')
  assert.equal(a.played.length, 1)
  assert.equal(b.played.length, 1)
  assert.ok(a.classes.has('is-landing'))
  assert.ok(b.classes.has('is-landing'))
  assert.equal(root.children.filter((n) => n.classes.has('flip-ghost')).length, 1)
})

test('D2-perf-06: prepareGrowBar measures segments without starting animations until commit', () => {
  const bar = new Fake(box(0, 0, 200, 6))
  const seg = new Fake(box(0, 0, 50, 6), { k: 'ready' })
  ;(seg as unknown as { dataset: Record<string, string> }).dataset = { status: 'ready' }
  bar.add(seg)
  const before = barShot(asEl(bar))
  seg.rect = box(0, 0, 100, 6)

  const commit = prepareGrowBar(before, asEl(bar))
  assert.ok(commit)
  assert.equal(seg.played.length, 0, 'no bar animation started in read phase')
  commit()
  assert.equal(seg.played.length, 1)
  assert.equal(seg.played[0]?.id, 'flip')
})
