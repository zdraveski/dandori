// hold.ts: what keeps a redraw from taking a control away from under the pointer. The page is a stand-in (the runner has no DOM).
import { assert, test } from 'orca/testing'
import { startPress, waitWhileOver, type PressPage } from './hold'

function page() {
  const heard = new Map<string, ((event: unknown) => void)[]>()
  const later: (() => void)[] = []
  const on: PressPage = {
    addEventListener: (type: string, listener: (event: never) => void) => {
      heard.set(type, [...(heard.get(type) ?? []), listener as (event: unknown) => void])
    }
  }
  return {
    on,
    later: (fn: () => void) => void later.push(fn),
    fire: (type: string, event: unknown = {}) => heard.get(type)?.forEach((fn) => fn(event)),
    run: () => later.splice(0).forEach((fn) => fn())
  }
}

const pressed = {}
const region = { contains: (node: unknown) => node === pressed }
const other = { contains: () => false }

test('a region under a pressed pointer waits, and is redrawn once after the release, past the click', () => {
  const p = page()
  let redraws = 0
  const press = startPress(p.on, () => redraws++, p.later)
  assert.equal(press.holds(region), false, 'nothing is pressed')
  p.fire('pointerdown', { button: 0, target: pressed })
  assert.equal(press.holds(other), false, 'another region redraws at once')
  assert.equal(press.pending, false)
  assert.equal(press.holds(region), true)
  assert.equal(press.holds(region), true)
  assert.equal(press.pending, true)
  p.fire('pointerup')
  assert.equal(redraws, 0, 'not before the click has had its turn')
  p.run()
  assert.equal(redraws, 1)
  assert.equal(press.pending, false)
  assert.equal(press.holds(region), false)
})

test('the click’s own redraw is not held; a release with nothing held redraws nothing', () => {
  const p = page()
  let redraws = 0
  const press = startPress(p.on, () => redraws++, p.later)
  p.fire('pointerdown', { button: 0, target: pressed })
  p.fire('pointerup')
  p.fire('click')
  assert.equal(press.holds(region), false)
  p.run()
  assert.equal(redraws, 0)
})

test('a drag, a scroll or a lost release lets the region go; another button holds nothing', () => {
  for (const [type, event] of [['pointercancel', {}], ['pointermove', { buttons: 0 }], ['keydown', {}]] as const) {
    const p = page()
    let redraws = 0
    const press = startPress(p.on, () => redraws++, p.later)
    p.fire('pointerdown', { button: 0, target: pressed })
    press.holds(region)
    p.fire('pointermove', { buttons: 1 })
    p.run()
    assert.equal(redraws, 0, 'still held while the button is down')
    p.fire(type, event)
    p.run()
    assert.equal(redraws, 1, type)
  }
  const p = page()
  const press = startPress(p.on, () => {}, p.later)
  p.fire('pointerdown', { button: 2, target: pressed })
  assert.equal(press.holds(region), false)
})

test('a modifier key alone does not let go of a press; another key does', () => {
  for (const [key, redrawn] of [['Shift', 0], ['Control', 0], ['Alt', 0], ['Meta', 0], ['a', 1], ['Escape', 1]] as const) {
    const p = page()
    let redraws = 0
    const press = startPress(p.on, () => redraws++, p.later)
    p.fire('pointerdown', { button: 0, target: pressed })
    press.holds(region)
    p.fire('keydown', { key })
    p.run()
    assert.equal(redraws, redrawn, key)
  }
})

test('a hidden page or an outside release lets the region go', () => {
  for (const by of ['visibilitychange', 'release'] as const) {
    const p = page()
    let redraws = 0
    const press = startPress(p.on, () => redraws++, p.later)
    p.fire('pointerdown', { button: 0, target: pressed })
    press.holds(region)
    if (by === 'release') press.release()
    else p.fire(by)
    p.run()
    assert.equal(redraws, 1, by)
  }
})

test('a new press before the last release was handled stays held', () => {
  const p = page()
  const press = startPress(p.on, () => {}, p.later)
  p.fire('pointerdown', { button: 0, target: pressed })
  p.fire('pointerup')
  p.fire('pointerdown', { button: 0, target: pressed })
  p.run()
  assert.equal(press.holds(region), true)
})

test('what arrives while the pointer is over an area waits until it leaves; only the latest is applied', () => {
  let over = false
  const applied: string[] = []
  const wait = waitWhileOver(() => over)
  wait.run(() => applied.push('now'))
  over = true
  wait.run(() => applied.push('old'))
  wait.run(() => applied.push('new'))
  assert.deepEqual(applied, ['now'])
  wait.left()
  assert.deepEqual(applied, ['now'], 'left one area for the other')
  over = false
  wait.left()
  wait.left()
  assert.deepEqual(applied, ['now', 'new'])
})

test('a pointer that rests over the area does not hold news back for good', () => {
  const applied: string[] = []
  let timers: (() => void)[] = []
  const later = (fn: () => void): number => timers.push(fn)
  const cancel = (): void => void (timers = [])
  const run = (): void => {
    const due = timers
    timers = []
    for (const fn of due) fn()
  }
  const wait = waitWhileOver(() => true, { later, cancel })
  wait.moved()
  assert.equal(timers.length, 0, 'nothing waits: no timer')
  wait.run(() => applied.push('old'))
  wait.run(() => applied.push('new'))
  assert.equal(timers.length, 1)
  wait.moved()
  assert.equal(timers.length, 1, 'a move starts the rest over')
  assert.deepEqual(applied, [])
  run()
  assert.deepEqual(applied, ['new'])
  wait.moved()
  assert.equal(timers.length, 0)
})
