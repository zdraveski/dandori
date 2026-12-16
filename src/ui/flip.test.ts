// flip.ts against a small stand-in for the DOM (the test runner has none): what it measures and which animations it starts.
// Not covered here: real layout, CSS, and how the animations look; the frame captures in the motion harness cover those.

import { assert, test } from 'orca/testing'
import { measure, play, type KeyOf } from './flip'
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
  isConnected = true
  scrollLeft = 0
  scrollTop = 0
  clientLeft = 0
  clientTop = 0
  rect: Rect
  constructor(rect: Rect, attrs: Record<string, string> = {}) {
    this.rect = rect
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
  assert.equal(a.played[0]?.frames[0]?.transform, 'translate(50px, 140px) scale(1.03)', 'from under the pointer, not its old place')
  assert.ok(a.classes.has('is-landing'))
  assert.ok(keep.classes.has('is-landing'), 'settles where it is even without a move')
  assert.equal(keep.played.length, 0)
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
