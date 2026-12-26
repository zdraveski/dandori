import { assert, test } from 'orca/testing'
import { CLOCK_MS, showsTime, startClock, type ClockTimers } from './clock'
import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'

test('showsTime: a due chip or countdown in a shown board or open to-do keeps the clock running', () => {
  const region = (hidden: boolean, timed: boolean) => ({ closest: () => (hidden ? {} : null), querySelector: () => (timed ? {} : null) })
  assert.equal(showsTime(region(true, true), region(false, true)), true)
  assert.equal(showsTime(region(true, true), region(false, false), null), false)
})

test('app: the clock asks the list, the board and the details', async () => {
  const app = await readUiApp()
  const clock = app.slice(app.indexOf('const clock = startClock('), app.indexOf('busy:', app.indexOf('const clock = startClock(')))
  assert.match(clock, /showsTime\(list, board, detailsView\)/)
})

/** Fake timers: `advance` runs what falls due, in time order; `live` counts the timers set and not cleared. */
function fakeTimers(start: number) {
  let now = start
  let next = 1
  const pending = new Map<number, { at: number; fn: () => void; every: number }>()
  const timers: ClockTimers = {
    setTimeout: (fn, ms) => (pending.set(next, { at: now + ms, fn, every: 0 }), next++),
    setInterval: (fn, ms) => (pending.set(next, { at: now + ms, fn, every: ms }), next++),
    clear: (id) => void pending.delete(id as number),
    now: () => now
  }
  function advance(ms: number): void {
    const end = now + ms
    for (;;) {
      const due = [...pending].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      const [id, t] = due
      now = t.at
      if (t.every) t.at += t.every
      else pending.delete(id)
      t.fn()
    }
    now = end
  }
  return { timers, advance, live: () => pending.size }
}

function fakePage() {
  const listeners: (() => void)[] = []
  const page = {
    visibilityState: 'visible',
    addEventListener: (_type: 'visibilitychange', fn: () => void) => void listeners.push(fn)
  }
  return { page, show: (state: string) => ((page.visibilityState = state), listeners.forEach((fn) => fn())) }
}

/** 10:00:20 on some day: the first tick is due 40 s later, on the minute. */
const T0 = 1_800_000_000_000 - (1_800_000_000_000 % CLOCK_MS) + 20_000

function setup() {
  const t = fakeTimers(T0)
  const p = fakePage()
  const state = { wanted: true, busy: false, ticks: 0 }
  const clock = startClock({ page: p.page, wanted: () => state.wanted, busy: () => state.busy, tick: () => state.ticks++, timers: t.timers })
  return { ...t, ...p, state, clock }
}

test('the clock starts on sync, first ticks on the next minute boundary, then every minute', () => {
  const s = setup()
  assert.equal(s.live(), 0, 'nothing before sync')
  s.clock.sync()
  assert.equal(s.live(), 1)
  s.advance(39_999)
  assert.equal(s.state.ticks, 0, 'not before the minute')
  s.advance(1)
  assert.equal(s.state.ticks, 1, 'on the minute')
  s.advance(CLOCK_MS * 2)
  assert.equal(s.state.ticks, 3)
  assert.equal(s.live(), 1, 'one timer at most')
})

test('never two timers, however often it syncs', () => {
  const s = setup()
  for (let i = 0; i < 5; i++) s.clock.sync()
  assert.equal(s.live(), 1)
  s.advance(40_000)
  for (let i = 0; i < 5; i++) s.clock.sync()
  assert.equal(s.live(), 1, 'after the switch to the interval too')
  s.advance(CLOCK_MS)
  assert.equal(s.state.ticks, 2)
})

test('it stops when no longer wanted (the details or a page show) and when the page hides', () => {
  const s = setup()
  s.clock.sync()
  s.state.wanted = false
  s.clock.sync()
  assert.equal(s.live(), 0, 'not wanted: stopped')
  s.advance(CLOCK_MS * 3)
  assert.equal(s.state.ticks, 0)
  s.state.wanted = true
  s.clock.sync()
  s.show('hidden')
  assert.equal(s.live(), 0, 'hidden: stopped')
  s.clock.sync()
  assert.equal(s.live(), 0, 'a sync while hidden does not restart it')
})

test('back in view it redraws at once and restarts', () => {
  const s = setup()
  s.clock.sync()
  s.show('hidden')
  s.show('visible')
  assert.equal(s.state.ticks, 1, 'the countdowns are stale: redraw at once')
  assert.equal(s.live(), 1, 'running again')
  s.advance(40_000)
  assert.equal(s.state.ticks, 2)
})

test('a tick during a drag is skipped, so the drag marks stay; the next one runs', () => {
  const s = setup()
  s.clock.sync()
  s.state.busy = true
  s.advance(40_000)
  assert.equal(s.state.ticks, 0, 'skipped mid-drag')
  assert.equal(s.live(), 1, 'still running')
  s.state.busy = false
  s.advance(CLOCK_MS)
  assert.equal(s.state.ticks, 1)
})
