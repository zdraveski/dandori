import { assert, test } from 'orca/testing'
import { attachDividerDrag } from './divider-drag'

function setup() {
  const handlers = new Map<string, (e: any) => void>()
  const winHandlers = new Map<string, (e: any) => void>()
  const winOptions = new Map<string, unknown>()
  const captured = new Set<number>()
  const classes = new Set<string>()
  const log: string[] = []
  const grabs: number[] = []
  const el = {
    addEventListener: (t: string, l: (e: any) => void) => void handlers.set(t, l),
    setPointerCapture: (id: number) => void captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => void captured.delete(id),
    classList: { add: (n: string) => void classes.add(n), remove: (n: string) => void classes.delete(n) }
  }
  attachDividerDrag(el, { win: { addEventListener: (t, l, o) => void (winHandlers.set(t, l), winOptions.set(t, o)) } }, {
    start: (y) => void grabs.push(y),
    move: (y) => log.push('move' + y),
    end: (c) => log.push(c ? 'cancel' : 'end')
  })
  const fire = (t: string, e: any = {}) => handlers.get(t)!({ pointerId: 1, clientY: 0, preventDefault() {}, ...e })
  const win = (t: string, e: any = {}) => {
    e.stopPropagation ??= () => {}
    e.preventDefault ??= () => {}
    return winHandlers.get(t)!(e)
  }
  return { fire, win, winOptions, captured, classes, log, grabs }
}

test('a drag begins with where the pointer took hold', () => {
  const s = setup()
  s.fire('pointerdown', { clientY: 312 })
  assert.deepEqual(s.grabs, [312])
})

test('a divider drag follows the pointer and ends on release', () => {
  const s = setup()
  s.fire('pointerdown')
  assert.ok(s.classes.has('is-dragging') && s.captured.has(1))
  s.fire('pointermove', { clientY: 40 })
  s.fire('pointerup')
  assert.deepEqual(s.log, ['move40', 'end'])
  assert.ok(!s.classes.has('is-dragging') && !s.captured.has(1))
  s.fire('pointermove', { clientY: 99 })
  assert.deepEqual(s.log, ['move40', 'end'], 'no following after release')
})

test('a cancelled pointer, lost capture, window blur each end the drag once and clean up', () => {
  for (const [name, fire] of [
    ['pointercancel', (s: ReturnType<typeof setup>) => s.fire('pointercancel')],
    ['lostpointercapture', (s: ReturnType<typeof setup>) => s.fire('lostpointercapture')],
    ['blur', (s: ReturnType<typeof setup>) => s.win('blur')]
  ] as const) {
    const s = setup()
    s.fire('pointerdown')
    fire(s)
    assert.deepEqual(s.log, ['end'], name)
    assert.ok(!s.classes.has('is-dragging') && !s.captured.has(1), name)
    s.fire('pointerup')
    s.fire('lostpointercapture')
    assert.deepEqual(s.log, ['end'], name + ': a second end is ignored')
    s.fire('pointermove', { clientY: 5 })
    assert.deepEqual(s.log, ['end'], name + ': moves ignored')
  }
})

test('Escape cancels a drag; Escape with no drag, and another pointer, do nothing', () => {
  const s = setup()
  s.win('keydown', { key: 'Escape' })
  s.fire('pointerup')
  assert.deepEqual(s.log, [])
  s.fire('pointerdown')
  s.fire('pointercancel', { pointerId: 2 })
  assert.deepEqual(s.log, [])
  s.win('keydown', { key: 'a' })
  assert.deepEqual(s.log, [])
  s.win('keydown', { key: 'Escape' })
  assert.deepEqual(s.log, ['cancel'])
  assert.ok(!s.classes.has('is-dragging') && !s.captured.has(1))
})

test('Escape is heard in the capture phase and, during a drag only, stopped and prevented', () => {
  const s = setup()
  assert.deepEqual(s.winOptions.get('keydown'), { capture: true }, 'registered with capture')
  const idle = { key: 'Escape', stopped: false, prevented: false, stopPropagation() { this.stopped = true }, preventDefault() { this.prevented = true } }
  s.win('keydown', idle)
  assert.ok(!idle.stopped && !idle.prevented, 'no drag: Escape passes on to the rest of the page')
  s.fire('pointerdown')
  const other = { key: 'a', stopped: false, prevented: false, stopPropagation() { this.stopped = true }, preventDefault() { this.prevented = true } }
  s.win('keydown', other)
  assert.ok(!other.stopped && !other.prevented, 'another key is never swallowed')
  const esc = { key: 'Escape', stopped: false, prevented: false, stopPropagation() { this.stopped = true }, preventDefault() { this.prevented = true } }
  s.win('keydown', esc)
  assert.deepEqual(s.log, ['cancel'])
  assert.ok(esc.stopped && esc.prevented, 'during a drag: cancels and swallows Escape')
})

test('only the primary button starts a divider drag', () => {
  for (const button of [1, 2]) {
    const s = setup()
    s.fire('pointerdown', { button })
    assert.ok(!s.classes.has('is-dragging') && !s.captured.has(1), 'button ' + button)
    s.fire('pointermove', { clientY: 9 })
    assert.deepEqual(s.log, [], 'button ' + button + ': no following')
  }
  const s = setup()
  s.fire('pointerdown', { button: 0 })
  assert.ok(s.classes.has('is-dragging'))
})
