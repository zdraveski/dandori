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

test('A3-input-touch-scale-07: secondary pointers do not start or hijack an active divider drag', () => {
  const idle = setup()
  idle.fire('pointerdown', { pointerId: 2, button: 0, isPrimary: false, clientY: 100 })
  assert.ok(!idle.classes.has('is-dragging') && !idle.captured.has(2), 'secondary touch ignored when idle')
  assert.deepEqual(idle.grabs, [])

  const active = setup()
  active.fire('pointerdown', { pointerId: 1, button: 0, isPrimary: true, clientY: 200 })
  active.fire('pointermove', { pointerId: 1, clientY: 220 })
  // Second finger lands and moves while primary drag is active.
  active.fire('pointerdown', { pointerId: 2, button: 0, isPrimary: false, clientY: 300 })
  active.fire('pointermove', { pointerId: 2, clientY: 340 })
  assert.ok(active.classes.has('is-dragging') && active.captured.has(1) && !active.captured.has(2))
  assert.deepEqual(active.grabs, [200], 'primary drag is not restarted by second finger')
  assert.deepEqual(active.log, ['move220'], 'second finger neither ends nor moves primary drag')

  active.fire('pointermove', { pointerId: 1, clientY: 250 })
  active.fire('pointerup', { pointerId: 1 })
  assert.deepEqual(active.log, ['move220', 'move250', 'end'])
})

test('A3-input-touch-scale-07: setPointerCapture failure leaves drag state unwedged and allows later drags', () => {
  const handlers = new Map<string, (e: any) => void>()
  const captured = new Set<number>()
  const classes = new Set<string>()
  const log: string[] = []
  const grabs: number[] = []
  let failCapture = true
  const el = {
    addEventListener: (t: string, l: (e: any) => void) => void handlers.set(t, l),
    setPointerCapture: (id: number) => {
      if (failCapture) throw new Error('NotFoundError')
      captured.add(id)
    },
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => void captured.delete(id),
    classList: { add: (n: string) => void classes.add(n), remove: (n: string) => void classes.delete(n) }
  }
  attachDividerDrag(el, { win: { addEventListener: () => {} } }, {
    start: (y) => void grabs.push(y),
    move: (y) => log.push('move' + y),
    end: (c) => log.push(c ? 'cancel' : 'end')
  })
  const fire = (t: string, e: any = {}) => handlers.get(t)!({ pointerId: 1, clientY: 0, preventDefault() {}, ...e })

  fire('pointerdown', { pointerId: 1, clientY: 150 })
  assert.ok(!classes.has('is-dragging') && !captured.has(1), 'no dragging state after failed capture')
  assert.deepEqual(grabs, [], 'start not called when capture fails')
  fire('pointermove', { pointerId: 1, clientY: 180 })
  fire('pointerup', { pointerId: 1 })
  assert.deepEqual(log, [], 'pointer cleared so subsequent moves/up are ignored')

  failCapture = false
  fire('pointerdown', { pointerId: 2, clientY: 210 })
  fire('pointermove', { pointerId: 2, clientY: 240 })
  fire('pointerup', { pointerId: 2 })
  assert.deepEqual(grabs, [210])
  assert.deepEqual(log, ['move240', 'end'])
})

test('CTRL-17: hybrid second primary pointer does not hijack an active captured drag', () => {
  const s = setup()
  s.fire('pointerdown', { pointerId: 1, button: 0, isPrimary: true, clientY: 120 })
  s.fire('pointermove', { pointerId: 1, clientY: 140 })
  // Second primary pointer (e.g. touch arriving while mouse holds capture) is ignored.
  s.fire('pointerdown', { pointerId: 2, button: 0, isPrimary: true, clientY: 300 })
  s.fire('pointermove', { pointerId: 2, clientY: 350 })
  assert.ok(s.classes.has('is-dragging') && s.captured.has(1) && !s.captured.has(2))
  assert.deepEqual(s.grabs, [120], 'active primary drag is not restarted by second primary pointer')
  assert.deepEqual(s.log, ['move140'], 'second primary pointer neither ends nor moves active drag')
  s.fire('pointermove', { pointerId: 1, clientY: 160 })
  s.fire('pointerup', { pointerId: 1 })
  assert.deepEqual(s.log, ['move140', 'move160', 'end'])
})

test('CTRL-17: releasePointerCapture throwing still invokes on.end and permits subsequent drags', () => {
  const handlers = new Map<string, (e: any) => void>()
  const captured = new Set<number>()
  const classes = new Set<string>()
  const log: string[] = []
  const grabs: number[] = []
  const el = {
    addEventListener: (t: string, l: (e: any) => void) => void handlers.set(t, l),
    setPointerCapture: (id: number) => void captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => {
      captured.delete(id)
      throw new Error('InvalidPointerId')
    },
    classList: { add: (n: string) => void classes.add(n), remove: (n: string) => void classes.delete(n) }
  }
  attachDividerDrag(el, { win: { addEventListener: () => {} } }, {
    start: (y) => void grabs.push(y),
    move: (y) => log.push('move' + y),
    end: (c) => log.push(c ? 'cancel' : 'end')
  })
  const fire = (t: string, e: any = {}) => handlers.get(t)!({ pointerId: 1, clientY: 0, preventDefault() {}, ...e })

  fire('pointerdown', { pointerId: 1, clientY: 100 })
  fire('pointermove', { pointerId: 1, clientY: 130 })
  fire('pointerup', { pointerId: 1 })
  assert.ok(!classes.has('is-dragging'), 'dragging class cleared even when releasePointerCapture throws')
  assert.deepEqual(log, ['move130', 'end'], 'on.end still runs after releasePointerCapture throws')

  fire('pointerdown', { pointerId: 2, clientY: 200 })
  fire('pointermove', { pointerId: 2, clientY: 220 })
  fire('pointerup', { pointerId: 2 })
  assert.deepEqual(grabs, [100, 200], 'subsequent drag starts cleanly')
  assert.deepEqual(log, ['move130', 'end', 'move220', 'end'])
})
