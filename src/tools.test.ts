import { assert, test } from 'orca/testing'
import { OPEN_MAX, TERMINALS_MAX, ToolTracker } from './tools'

test('a tool call opens on before and closes on after, by callId', () => {
  const tools = new ToolTracker()
  assert.equal(tools.before({ terminalId: 't', tool: 'Bash', callId: 'c1' }), true)
  assert.deepEqual(tools.now(), { t: 'Bash' })
  assert.equal(tools.after({ terminalId: 't', tool: 'Bash', callId: 'c1' }), true)
  assert.deepEqual(tools.now(), {}, 'between tools: no tool')
})

test('the newest call still open is the one shown', () => {
  const tools = new ToolTracker()
  tools.before({ terminalId: 't', tool: 'Task', callId: 'a' })
  tools.before({ terminalId: 't', tool: 'Read', callId: 'b' })
  tools.before({ terminalId: 'u', tool: 'Grep', callId: 'c' })
  assert.deepEqual(tools.now(), { t: 'Read', u: 'Grep' }, 'a Task shows the tool it runs inside')
  tools.after({ terminalId: 't', tool: 'Read', callId: 'b' })
  assert.deepEqual(tools.now(), { t: 'Task', u: 'Grep' }, 'the newer call closing shows the one before it')
  tools.after({ terminalId: 't', tool: 'Task', callId: 'a' })
  assert.deepEqual(tools.now(), { u: 'Grep' })
})

test('a refused call (no after) gives way to the next call', () => {
  const tools = new ToolTracker()
  tools.before({ terminalId: 't', tool: 'Bash', callId: 'refused' })
  tools.before({ terminalId: 't', tool: 'Edit', callId: 'next' })
  assert.deepEqual(tools.now(), { t: 'Edit' })
})

test('an after without a before, and a second after, change nothing', () => {
  const tools = new ToolTracker()
  assert.equal(tools.after({ terminalId: 't', tool: 'Bash', callId: 'ghost' }), false)
  tools.before({ terminalId: 't', tool: 'Bash', callId: 'c1' })
  assert.equal(tools.after({ terminalId: 't', tool: 'Bash', callId: 'c1' }), true)
  assert.equal(tools.after({ terminalId: 't', tool: 'Bash', callId: 'c1' }), false)
  assert.deepEqual(tools.now(), {})
})

test('calls without a callId close by tool name, oldest first; calls without a terminal are ignored', () => {
  const tools = new ToolTracker()
  tools.before({ terminalId: 't', tool: 'Bash' })
  tools.before({ terminalId: 't', tool: 'Read' })
  assert.equal(tools.after({ terminalId: 't', tool: 'Bash' }), true)
  assert.deepEqual(tools.now(), { t: 'Read' })
  assert.equal(tools.after({ terminalId: 't', tool: 'Bash' }), false)
  assert.equal(tools.before({ tool: 'Bash', callId: 'x' }), false)
  assert.equal(tools.after({ tool: 'Bash', callId: 'x' }), false)
})

test('clear drops a terminal; open calls per terminal are capped', () => {
  const tools = new ToolTracker()
  tools.before({ terminalId: 't', tool: 'Bash', callId: 'c1' })
  assert.equal(tools.clear('t'), true)
  assert.equal(tools.clear('t'), false)
  assert.deepEqual(tools.now(), {})
  for (let n = 0; n < OPEN_MAX + 5; n++) tools.before({ terminalId: 'u', tool: `T${n}`, callId: `c${n}` })
  assert.deepEqual(tools.now(), { u: `T${OPEN_MAX + 4}` })
  for (let n = OPEN_MAX + 4; n >= 5; n--) tools.after({ terminalId: 'u', tool: `T${n}`, callId: `c${n}` })
  assert.deepEqual(tools.now(), {}, 'the oldest calls gave way past the cap')
})

test('terminals kept are capped; the least recently touched goes first', () => {
  const tools = new ToolTracker()
  for (let n = 0; n < TERMINALS_MAX; n++) tools.before({ terminalId: `t${n}`, tool: 'Bash', callId: 'c' })
  tools.before({ terminalId: 't0', tool: 'Read', callId: 'd' })
  tools.before({ terminalId: 'new', tool: 'Grep', callId: 'e' })
  const shown = tools.now()
  assert.equal(Object.keys(shown).length, TERMINALS_MAX)
  assert.equal(shown.t1, undefined, 't1 was touched least recently')
  assert.equal(shown.t0, 'Read', 't0 was touched again, so it stays')
  assert.equal(shown.new, 'Grep')
})
