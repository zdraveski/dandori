import { assert, test } from 'orca/testing'
import { startLiveTools, type Tools } from './livetools'

/** A gate whose `shows` says yes for terminal `t` only, with a drag flag and a paint counter. */
function gate() {
  const state = { dragging: false, paints: 0 }
  const live = startLiveTools({
    shows: (before: Tools, after: Tools) => before.t !== after.t,
    busy: () => state.dragging,
    paint: () => void state.paints++
  })
  return { live, state }
}

test('a post repaints Agents now only when a row it shows changes', () => {
  const { live, state } = gate()
  live.post({ t: 'Bash' })
  assert.equal(state.paints, 1)
  assert.deepEqual(live.now(), { t: 'Bash' })
  live.post({ t: 'Bash', other: 'Read' })
  assert.equal(state.paints, 1, 'another terminal: no repaint')
  assert.deepEqual(live.now(), { t: 'Bash', other: 'Read' }, 'still kept for the next full draw')
})

test('a post mid-drag waits for the drag to end, then repaints once', () => {
  const { live, state } = gate()
  state.dragging = true
  live.post({ t: 'Bash' })
  live.post({ t: 'Read' })
  assert.equal(state.paints, 0, 'never during a drag')
  assert.deepEqual(live.now(), { t: 'Read' })
  state.dragging = false
  live.idle()
  assert.equal(state.paints, 1)
  live.idle()
  assert.equal(state.paints, 1, 'nothing held back: no repaint')
})

test('a drag with no shown change repaints nothing when it ends', () => {
  const { live, state } = gate()
  state.dragging = true
  live.post({ other: 'Bash' })
  state.dragging = false
  live.idle()
  assert.equal(state.paints, 0)
})

test('the reply to the opening request is dropped once a post came first', () => {
  const first = gate()
  first.live.reply({ t: 'Bash' })
  assert.deepEqual(first.live.now(), { t: 'Bash' }, 'no post yet: the reply stands')
  assert.equal(first.state.paints, 1)

  const late = gate()
  late.live.post({ t: 'Read' })
  late.live.reply({ t: 'Bash' })
  assert.deepEqual(late.live.now(), { t: 'Read' }, 'an older reply never overwrites a post')
  assert.equal(late.state.paints, 1)
})
