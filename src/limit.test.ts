import { assert, test } from 'orca/testing'
import { parseStopped } from './limit'
import { applyAgentEvent, parseTodos } from './model'

const NOW = new Date(2026, 11, 15, 10, 0).getTime()
const at = (day: number, hour: number, minute = 0, month = 11): number => new Date(2026, month, day, hour, minute).getTime()

test('parseStopped reads a usage limit and its reset time', () => {
  assert.deepEqual(parseStopped(["You've hit your session limit · resets 3pm (Europe/Berlin)"], NOW), { limit: true, resetsAt: at(15, 15) })
  assert.deepEqual(parseStopped(['Claude usage limit reached. Your limit will reset at 9:30 am'], NOW), { limit: true, resetsAt: at(16, 9, 30) })
  assert.deepEqual(parseStopped(["You've hit your weekly limit ·", ' resets Dec 18, 12am'], NOW), { limit: true, resetsAt: at(18, 0) })
  assert.deepEqual(parseStopped(["You've hit your limit"], NOW), { limit: true })
  assert.deepEqual(parseStopped(['API Error: 500', 'the cache resets 3pm'], NOW), { limit: false })
  assert.deepEqual(parseStopped([], NOW), { limit: false })
})

test('parseStopped ignores a limit far up the terminal', () => {
  assert.deepEqual(parseStopped(["You've hit your limit", ...Array.from({ length: 20 }, (_, i) => `line ${i}`)], NOW), { limit: false })
})

test('parseStopped reads "limit reached", and a reset just gone by stays today', () => {
  assert.deepEqual(parseStopped(['5-hour limit reached ∙ resets 3pm'], NOW), { limit: true, resetsAt: at(15, 15) })
  assert.deepEqual(parseStopped(['Weekly limit reached ∙ resets Dec 18, 10am'], NOW), { limit: true, resetsAt: at(18, 10) })
  assert.deepEqual(parseStopped(["You've hit your limit · resets 10am"], NOW + 30_000), { limit: true, resetsAt: at(15, 10) })
})

test("a to-do ticked mid-turn still hears its agent's turn end, and nothing else after", () => {
  const list = parseTodos([{ id: 'a', title: 'Ticked', status: 'done', createdAt: 1, doneAt: 2, sessions: [{ workspaceId: 'w', terminalId: 't1', sessionId: 's1', state: 'working', at: 1 }] }])
  const over = applyAgentEvent(list, { terminalId: 't1', state: 'done' }, 5)!
  assert.equal(over[0].sessions[0].state, 'done')
  assert.equal(over[0].status, 'done')
  assert.equal(applyAgentEvent(over, { terminalId: 't1', state: 'done', sessionId: 's2' }, 6), null)
  assert.equal(applyAgentEvent(over, { terminalId: 't1', state: 'working' }, 7), null)
})

test('parseStopped reads Claude Code model, extra usage and spend limits as usage limits', () => {
  for (const line of ["You've reached your Fable limit for this week. Use another model.", "You've reached your Opus 4.1 limit for this week.", 'You’ve reached your Sonnet limit for this week.', "You've hit your channel's monthly spend limit"]) assert.deepEqual(parseStopped([line], NOW), { limit: true }, line)
  assert.deepEqual(parseStopped(["You're out of extra usage · resets 3pm"], NOW), { limit: true, resetsAt: at(15, 15) })
  for (const line of ['API Error: you have reached your connection limit', "Error: we've run out of extra memory", 'The function reached its recursion limit', "You've reached the limit of this test"]) assert.deepEqual(parseStopped([line], NOW), { limit: false }, line)
})

test('parseStopped strips ANSI escape codes and rejects impossible calendar dates', () => {
  assert.deepEqual(parseStopped(["\u001b[31mYou've hit your session limit\u001b[0m · resets \u001b[1m3pm\u001b[0m"], NOW), { limit: true, resetsAt: at(15, 15) })
  assert.deepEqual(parseStopped(["You've hit your weekly limit · resets Feb 31, 3pm"], NOW), { limit: true })
  assert.deepEqual(parseStopped(["You've hit your weekly limit · resets Jan 0, 3pm"], NOW), { limit: true })
})

test('parseStopped matches the latest limit banner in scrollback rather than an earlier stale one', () => {
  const evening = at(15, 18, 50)
  assert.deepEqual(
    parseStopped(["You've hit your session limit · resets 2pm", 'resumed work...', "You've hit your session limit · resets 10pm"], evening),
    { limit: true, resetsAt: at(15, 22) }
  )
  assert.deepEqual(
    parseStopped(["You've hit your session limit · resets 2pm", 'resumed work...', "You've hit your session limit"], evening),
    { limit: true }
  )
})
