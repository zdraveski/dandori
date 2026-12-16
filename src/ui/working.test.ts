import { assert, test } from 'orca/testing'
import type { Session } from '../model'
import { controlsOf, needsRead, parseSince, READ_FRESH_MS, workingFor, WORKING_LONG_MS, workingLine, type WorkingReading } from './working'

const MIN = 60_000
const now = 100 * 24 * 60 * MIN
const session = (over: Partial<Session> = {}): Session => ({
  workspaceId: 'w', workspace: 'W', branch: null, agent: 'claude', terminalId: 't', sessionId: null, state: 'working', at: now - 60 * MIN, startedAt: now - 90 * MIN, ...over
})
const read = (since: number, asked = now): WorkingReading => ({ asked, since: { t: since } })

test('working time is now minus stateStartedAt, only while working', () => {
  assert.equal(workingFor(session(), read(now - 12 * MIN), now), 12 * MIN)
  for (const state of ['blocked', 'waiting', 'done', null] as const) assert.equal(workingFor(session({ state }), read(now - 12 * MIN), now), null)
})

test('no time without a usable start: missing, not a number, zero, future or over 7 days', () => {
  assert.equal(workingFor(session(), { asked: now, since: {} }, now), null)
  assert.equal(workingFor(session({ terminalId: null }), read(now - MIN), now), null)
  for (const since of [Number.NaN, 0, -1, now + 2 * MIN, now - 7 * 24 * 60 * MIN - 1]) assert.equal(workingFor(session(), read(since), now), null, String(since))
  assert.equal(workingFor(session(), read(now + 500), now), 0, 'a moment ahead is just started')
})

test('no time from a reading that is old, or older than the session’s last state change', () => {
  assert.equal(workingFor(session(), read(now - 40 * MIN, now - READ_FRESH_MS - 1), now), null)
  assert.equal(workingFor(session(), read(now - 40 * MIN, now - READ_FRESH_MS), now), 40 * MIN)
  assert.equal(workingFor(session({ at: now - MIN }), read(now - 40 * MIN, now - 2 * MIN), now), null, 'it flipped since')
})

test('a start older than the session’s last state change counts from the change', () => {
  // A background shell keeps Orca's `working` running while the agent itself is done and waits for you.
  assert.equal(workingFor(session({ at: now - 5 * MIN }), read(now - 50 * MIN), now), 5 * MIN)
})

test('the line says "too long" in words from the threshold on', () => {
  assert.equal(WORKING_LONG_MS, 30 * MIN)
  assert.deepEqual(workingLine(12 * MIN), { long: false, text: 'working 12m' })
  assert.deepEqual(workingLine(WORKING_LONG_MS - 1), { long: false, text: 'working 29m' })
  assert.deepEqual(workingLine(WORKING_LONG_MS), { long: true, text: 'Working too long: 30m' })
})

test('a new read is needed when a working session changed after the last one was asked', () => {
  assert.ok(needsRead([session({ at: now - MIN })], now - 2 * MIN, now))
  assert.ok(!needsRead([session({ at: now - 3 * MIN })], now - 2 * MIN, now))
  assert.ok(!needsRead([session({ at: now - MIN, state: 'waiting' })], now - 2 * MIN, now))
  assert.ok(!needsRead([session({ at: now + MIN })], now, now), 'a future change time must not loop')
})

test('the controls of a section: the same while only texts change', () => {
  const row = (id: string, time: string): string => `<button class="ag-row" data-action="session-open" data-id="${id}" data-key="k"><span>${time}</span></button>`
  assert.equal(controlsOf(row('a', '1m') + row('b', '2m')), controlsOf(row('a', '5m') + '<span class="x">new</span>' + row('b', '6m')))
  assert.notEqual(controlsOf(row('a', '1m') + row('b', '2m')), controlsOf(row('b', '1m') + row('a', '2m')))
  assert.notEqual(controlsOf('<button data-action="section-fold" aria-expanded="true">'), controlsOf('<button data-action="section-fold" aria-expanded="false">'))
})

test('the start times of a reply: numbers only, none from a malformed one', () => {
  assert.deepEqual(parseSince({ working: { a: 5, b: 'x', c: null } }), { a: 5 })
  for (const bad of [null, {}, { working: 'no' }, { working: null }]) assert.deepEqual(parseSince(bad), {})
})
