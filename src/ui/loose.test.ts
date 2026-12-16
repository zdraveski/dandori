import { assert, test } from 'orca/testing'
import { agentTitle, type Session, type Todo } from '../model'
import { focusAfterMake, looseAgents, madeNote, parseLoose, type Listed, type LooseAgent } from './loose'
import { pinnedSectionsHtml } from './view'
import { controlsOf, READ_FRESH_MS } from './working'

const now = 1_000_000_000
const agent = (over: Partial<LooseAgent> = {}): LooseAgent => ({
  terminalId: 't1', sessionId: 's1', agent: 'claude', title: 'Fix login', state: 'working', workspaceId: 'w1', workspace: 'web', branch: 'feat', repo: 'web', since: 1, ...over
})
const listed = (...agents: LooseAgent[]): Listed => ({ asked: now, agents })
const todo = (over: Partial<Session>, status: Todo['status'] = 'doing'): Todo =>
  ({ id: 'a', ref: 'A-1', title: 'A', status, project: null, links: [], sessions: [{ terminalId: null, sessionId: null, workspaceId: 'w1', ...over }] }) as unknown as Todo

const ids = (agents: LooseAgent[]) => agents.map((a) => a.terminalId)

test('working and waiting agents on no to-do; done ones and linked ones are left out', () => {
  const all = listed(
    agent(),
    agent({ terminalId: 't2', sessionId: null, state: 'blocked' }),
    agent({ terminalId: 't3', sessionId: null, state: 'waiting', since: 9 }),
    agent({ terminalId: 't4', sessionId: null, state: 'done' })
  )
  assert.deepEqual(ids(looseAgents(all, [], 'all', [], now)), ['t3', 't2', 't1'], 'the ones that need you first, then the newest')
  assert.deepEqual(ids(looseAgents(all, [todo({ terminalId: 't2' })], 'all', [], now)), ['t3', 't1'])
  assert.deepEqual(ids(looseAgents(all, [todo({ sessionId: 's1' })], 'all', [], now)), ['t3', 't2'], 'a resumed session keeps its to-do')
})

test('an old reading shows nothing; two rows on one terminal show once', () => {
  assert.equal(looseAgents(listed(agent(), agent({ since: 0 })), [], 'all', [], now).length, 1)
  assert.equal(looseAgents(listed(agent()), [], 'all', [], now + READ_FRESH_MS).length, 1)
  assert.equal(looseAgents(listed(agent()), [], 'all', [], now + READ_FRESH_MS + 1).length, 0)
})

test('the focus picker: by project, repo, workspace and no project', () => {
  const projects = [{ name: 'Site', repo: 'web', folder: null }, { name: 'Web app', repo: 'web', folder: null }]
  const one = listed(agent())
  const shows = (scope: Parameters<typeof looseAgents>[2], with_ = projects) => looseAgents(one, [], scope, with_, now).length === 1
  assert.deepEqual(
    [shows('project:Site'), shows('project:web app'), shows('project:Other'), shows('repo:web'), shows('repo:api'), shows('workspace:w1'), shows('workspace:w2'), shows('none')],
    [true, true, false, true, false, true, false, false]
  )
  assert.ok(shows('project:web', []), 'an unlinked repo is its own project')
  assert.ok(looseAgents(listed(agent({ repo: null })), [], 'none', projects, now).length === 1)
})

test('parseLoose keeps only rows of the right shape', () => {
  assert.deepEqual(parseLoose({ agents: [agent(), { terminalId: 1 }, null, { ...agent(), state: 'idle' }] }), [agent()])
  assert.deepEqual(parseLoose({}), [])
})

test('the section: a row that opens the terminal and a button that makes the to-do, three rows and "+N more"', () => {
  const rows = [1, 2, 3, 4, 5].map((n) => agent({ terminalId: `t${n}`, title: n === 1 ? '<b>' : `n${n}` }))
  const html = pinnedSectionsHtml([], { tools: {}, stale: new Set(), loose: rows }, now, () => false)
  assert.ok(html.includes('data-key="loose"') && html.includes('Not on a to-do'))
  assert.ok(html.includes('data-action="agent-open" data-key="t1"') && html.includes('data-action="agent-todo" data-key="t1"'))
  assert.ok(html.includes('aria-label="Make a to-do from Claude in web · feat: &lt;b&gt;"'))
  assert.ok(!html.includes('<b>') && !html.includes('data-key="t4"') && html.includes('+2 more'))
  assert.equal(pinnedSectionsHtml([], { tools: {}, stale: new Set(), loose: [] }, now, () => false), '')
  const needs = pinnedSectionsHtml([], { tools: {}, stale: new Set(), loose: [agent({ state: 'blocked' })] }, now, () => true)
  assert.ok(needs.includes('Needs you') && needs.includes('is-shut'))
  assert.ok(controlsOf(needs).includes('data-action="agent-todo"'), 'the buttons count as controls, so a repaint morphs them')
})

test('a to-do title from an agent: its task, else its terminal title, without spinner marks, capped', () => {
  assert.equal(agentTitle('Ship it', '✳ x', 'claude', 'web'), 'Ship it')
  assert.equal(agentTitle(null, '✳  Fix\tthe\nlogin ', 'claude', 'web'), 'Fix the login')
  assert.equal(agentTitle(null, '(WIP) x', 'claude', 'web'), '(WIP) x')
  for (const bare of [null, '', '✳ Claude Code', 'claude']) assert.equal(agentTitle(null, bare, 'claude', 'web'), 'Agent work in web', String(bare))
  assert.equal([...agentTitle('𝐀'.repeat(300), null, null, 'web')].length, 200)
})

test('a done to-do hides its agent only while that session’s turn lasts', () => {
  const one = listed(agent())
  const shows = (state: Session['state'], status: Todo['status'] = 'done') => looseAgents(one, [todo({ terminalId: 't1', sessionId: 's1', state }, status)], 'all', [], now).length === 1
  assert.deepEqual([shows('working'), shows('blocked'), shows('waiting'), shows('done'), shows(null)], [false, false, false, true, true])
  assert.equal(shows('done', 'review'), false, 'an open to-do keeps its agent')
})

test('a to-do title from an agent carries no invisible formatting characters', () => {
  assert.equal(agentTitle(null, '\u202eFix\u200b the\u2066 login\ufeff', 'claude', 'web'), 'Fix the login')
  assert.equal(agentTitle('\u200b\u202e', 'x', 'claude', 'web'), 'x')
  assert.equal(agentTitle('Ship \u{1F469}\u200d\u{1F4BB}', null, 'claude', 'web'), 'Ship \u{1F469}\u200d\u{1F4BB}')
  assert.equal(agentTitle(null, 'Claude\u200b Code', 'claude', 'web'), 'Agent work in web')
})

test('the note after "Make to-do" says when the agent already had a to-do', () => {
  const made = { ref: 'A-1', title: 'Fix login' }
  assert.equal(madeNote(made, true), 'Made to-do A-1 from the agent: Fix login')
  assert.equal(madeNote(made, false), 'The agent is already on A-1: Fix login')
})

test('focus after "Make to-do": the new row, else the next row of the section, else a header, never nothing', () => {
  const el = (id: string, inert = false) => ({ id, dataset: { id }, closest: () => (inert ? {} : null) })
  const focus = (found: Record<string, ReturnType<typeof el>[]>, at: number) =>
    (focusAfterMake({ querySelectorAll: (selector: string) => found[selector] ?? [] } as unknown as ParentNode, 'new', at) as unknown as { id: string } | null)?.id ?? null
  const rows = [el('r0'), el('r1')]
  const all = { '.ag-row[data-id]': [el('old'), el('new')], '.sec[data-key="loose"] .ag-row': rows, '.sec[data-key="loose"] .sec-head': [el('loose-head')], '.sec-head': [el('first-head')] }
  assert.equal(focus(all, 1), 'new')
  const noNew = { ...all, '.ag-row[data-id]': [el('old')] }
  assert.deepEqual([focus(noNew, 0), focus(noNew, 1), focus(noNew, 5), focus(noNew, -1)], ['r0', 'r1', 'r1', 'r0'])
  assert.equal(focus({ ...all, '.ag-row[data-id]': [el('new', true)] }, 0), 'r0', 'a folded section takes no focus')
  assert.equal(focus({ ...noNew, '.sec[data-key="loose"] .ag-row': [] }, 0), 'loose-head')
  assert.equal(focus({ '.sec-head': [el('first-head')] }, 0), 'first-head')
  assert.equal(focus({}, 0), null)
})
