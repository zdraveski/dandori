import { assert, test } from 'orca/testing'
import { agentKey, builderOf, canonicalAgent, chosenReviewer, firstOtherAgent, isSeen, reviewerLine, seenAgents, shownAgents, startAgent, suggestReviewer, AGENTS, ALL_AGENTS } from './agent-choice'
import { REPLY_CHIPS, fillReply } from './reply-chips'
import { agentName, parseUi, reviewerItems, settingsHtml } from './ui/view'

test('agents seen: each once, case-insensitive, the most recent first, junk dropped', () => {
  assert.deepEqual(seenAgents([]), [])
  assert.deepEqual(
    seenAgents([
      { agent: 'claude', at: 1 },
      { agent: 'Codex', at: 5 },
      { agent: ' CLAUDE ', at: 9 },
      { agent: null, at: 99 },
      { agent: undefined, at: 99 },
      { agent: '  ', at: 99 },
      { agent: 'omp', at: Number.NaN }
    ]),
    ['claude', 'codex', 'omp']
  )
  assert.deepEqual(seenAgents([{ agent: 'a', at: 3 }, { agent: 'b', at: 3 }]), ['a', 'b'], 'equal times keep the given order')
})

test('the builder is the newest session that names an agent', () => {
  assert.equal(builderOf([]), null)
  assert.equal(builderOf([{ agent: null, at: 5 }]), null)
  assert.equal(builderOf([{ agent: 'claude', at: 1 }, { agent: null, at: 8 }, { agent: 'codex', at: 4 }]), 'codex')
})

test('a free-text agent name that is a built-in agent becomes its id; unknown names stay, trimmed', () => {
  for (const name of ['Codex', ' codex ', 'CODEX']) assert.equal(canonicalAgent(name), 'codex')
  for (const name of ['Claude Code', 'claude-code', '  claude   code ', 'Claude_Code', 'CLAUDE']) assert.equal(canonicalAgent(name), 'claude')
  assert.equal(canonicalAgent('  My Agent '), 'My Agent')
  assert.equal(canonicalAgent('claude code 2'), 'claude code 2')
  assert.equal(canonicalAgent('  '), '')
  assert.equal(canonicalAgent(null), '')
  assert.equal(agentKey('Claude Code'), 'claude code', 'the plain key is unchanged')
  assert.deepEqual(seenAgents([{ agent: 'Codex', at: 1 }, { agent: ' codex ', at: 2 }, { agent: 'Claude Code', at: 3 }, { agent: 'claude', at: 4 }, { agent: ' My Bot ', at: 0 }]), ['claude', 'codex', 'My Bot'])
  assert.equal(builderOf([{ agent: 'Claude Code', at: 1 }]), 'claude')
  assert.equal(builderOf([{ agent: ' Codex ', at: 1 }]), 'codex')
  assert.equal(builderOf([{ agent: ' My Bot ', at: 1 }]), 'My Bot')
  const choice = suggestReviewer({ builder: builderOf([{ agent: 'Claude Code', at: 1 }]), picked: null, seen: seenAgents([{ agent: 'Claude Code', at: 5 }, { agent: 'Codex', at: 4 }]) })
  assert.equal(choice.agent, 'codex', 'the agent handed to todos.review is the id, not Codex')
  assert.equal(choice.builder, 'claude')
  assert.equal(choice.differs, true)
  assert.equal(suggestReviewer({ builder: 'Claude Code', picked: null, seen: ['claude'] }).differs, false, 'Claude Code is the builder claude')
  const chosen = chosenReviewer('Claude Code', 'Codex')
  assert.equal(chosen.agent, 'codex')
  assert.equal(chosenReviewer('Claude Code', 'claude').differs, false)
  assert.equal(isSeen(['claude'], 'Claude Code'), true)
})

test('builderOf treats a time that is not a number as 0, like seenAgents', () => {
  assert.equal(builderOf([{ agent: 'claude', at: Number.NaN }, { agent: 'codex', at: 1 }]), 'codex')
  assert.equal(builderOf([{ agent: 'codex', at: 1 }, { agent: 'claude', at: Number.NaN }]), 'codex')
  assert.equal(builderOf([{ agent: 'claude', at: Number.NaN }]), 'claude')
})

test('isSeen and firstOtherAgent ignore case and empty names', () => {
  assert.equal(isSeen(['Claude'], 'claude'), true)
  assert.equal(isSeen(['Claude'], 'codex'), false)
  assert.equal(isSeen(['Claude'], null), false)
  assert.equal(isSeen(['Claude'], ''), false)
  assert.equal(firstOtherAgent(['claude', 'codex', 'omp'], 'CLAUDE'), 'codex')
  assert.equal(firstOtherAgent(['claude'], 'claude'), null)
  assert.equal(firstOtherAgent(['claude'], null), 'claude')
})

test('review suggestion: another agent seen, most recent first', () => {
  const c = suggestReviewer({ builder: 'claude', picked: null, seen: ['claude', 'codex', 'omp'] })
  assert.deepEqual(c, { agent: 'codex', builder: 'claude', differs: true, source: 'seen' })
  assert.equal(suggestReviewer({ builder: 'Claude', picked: 'omp', seen: ['CLAUDE', 'codex'] }).agent, 'codex', 'a seen agent wins over the picker')
})

test('review suggestion: falls back to the picker, then the builder', () => {
  assert.deepEqual(suggestReviewer({ builder: 'claude', picked: 'codex', seen: ['claude'] }), { agent: 'codex', builder: 'claude', differs: true, source: 'picker' })
  assert.deepEqual(suggestReviewer({ builder: 'claude', picked: 'CLAUDE', seen: ['claude'] }), { agent: 'claude', builder: 'claude', differs: false, source: 'builder' })
  assert.deepEqual(suggestReviewer({ builder: 'claude', picked: null, seen: [] }), { agent: 'claude', builder: 'claude', differs: false, source: 'builder' })
})

test('review suggestion: an agent never seen is not the default unless the user picked it', () => {
  for (const seen of [[], ['claude'], ['claude', 'codex']]) {
    const c = suggestReviewer({ builder: 'claude', picked: null, seen })
    assert.ok(c.agent === 'claude' || isSeen(seen, c.agent), `${c.agent} was seen`)
  }
})

test('review suggestion: no builder, empty and odd names', () => {
  assert.deepEqual(suggestReviewer({ builder: null, picked: null, seen: [] }), { agent: null, builder: null, differs: false, source: 'none' })
  assert.deepEqual(suggestReviewer({ builder: '', picked: 'codex', seen: ['omp'] }), { agent: 'codex', builder: null, differs: false, source: 'picker' })
  assert.equal(suggestReviewer({ builder: undefined, picked: undefined, seen: ['omp'] }).agent, 'omp')
  assert.equal(suggestReviewer({ builder: '  ', picked: '  ', seen: [] }).agent, null)
})

test('the suggestion never equals the builder when another agent is known (property)', () => {
  const names = ['claude', 'Claude', 'codex', 'omp', 'cursor', '', null]
  for (const builder of names) {
    for (const picked of names) {
      for (const a of names) {
        for (const b of names) {
          const seen = seenAgents([{ agent: a, at: 2 }, { agent: b, at: 1 }])
          const c = suggestReviewer({ builder, picked, seen })
          const known = [picked, ...seen].filter((x) => x && x.trim() && x.trim().toLowerCase() !== (builder ?? '').trim().toLowerCase())
          if (builder && builder.trim() && (firstOtherAgent(seen, builder) || (picked && picked.trim().toLowerCase() !== builder.trim().toLowerCase()))) {
            assert.equal(c.differs, true)
            assert.notEqual(c.agent?.toLowerCase(), builder.toLowerCase())
          }
          if (!known.length && builder && builder.trim()) assert.equal(c.agent, canonicalAgent(builder))
        }
      }
    }
  }
})

test('a choice by the user keeps the builder and says whether it differs', () => {
  assert.equal(chosenReviewer('claude', 'CLAUDE').differs, false)
  assert.equal(chosenReviewer('claude', 'codex').differs, true)
  assert.equal(chosenReviewer(null, 'codex').differs, false)
})

test('the reviewer line says why, in words and not by colour', () => {
  const name = (a: string): string => a
  assert.equal(reviewerLine(suggestReviewer({ builder: 'claude', picked: null, seen: ['codex'] }), false, name), 'Reviewer: codex (different from the builder, claude)')
  assert.equal(reviewerLine(suggestReviewer({ builder: 'claude', picked: null, seen: ['claude'] }), false, name), 'Reviewer: claude. Same agent as the builder: no other agent seen yet')
  assert.equal(reviewerLine(chosenReviewer('claude', 'claude'), true, name), 'Reviewer: claude (same agent as the builder, chosen by you)')
  assert.equal(reviewerLine(chosenReviewer(null, 'codex'), true, name), 'Reviewer: codex')
  assert.equal(reviewerLine(suggestReviewer({ builder: null, picked: null, seen: [] }), false, name), '')
})

test('reply chips: short fixed list, filling and never over the limit', () => {
  assert.deepEqual(REPLY_CHIPS, ['Continue', 'Run the tests', 'Explain what you changed', 'Stop and wait for me'])
  assert.equal(new Set(REPLY_CHIPS).size, REPLY_CHIPS.length)
  assert.equal(fillReply('', 'Continue'), 'Continue')
  assert.equal(fillReply('  \n', 'Continue'), 'Continue')
  assert.equal(fillReply('Fix the tests.  ', 'Continue'), 'Fix the tests.\nContinue')
  assert.equal(fillReply('abc', 'Continue', 5), 'abc', 'too long: the box stays as it was')
  for (const chip of REPLY_CHIPS) assert.ok(chip.length <= 4000 && chip.trim() === chip)
})

test('nothing new is stored: the saved panel settings gain no reviewer key', () => {
  const keys = Object.keys(parseUi({ agent: 'codex', agentPicked: true, reviewer: 'omp' })).sort()
  assert.ok(!keys.some((k) => /review/i.test(k)), keys.join())
})

test('the agents ticked in Settings: the menus’ order, never empty', () => {
  assert.deepEqual([...AGENTS], ['claude', 'codex', 'cursor', 'antigravity', 'gemini', 'grok', 'hermes', 'openclaw', 'pi'])
  assert.deepEqual(shownAgents([...AGENTS].reverse()), [...AGENTS], 'the default is in the menus’ order')
  assert.deepEqual(shownAgents(undefined), [...AGENTS])
  assert.deepEqual(shownAgents([]), [...AGENTS])
  assert.deepEqual(shownAgents(['nope']), [...AGENTS])
  assert.deepEqual(shownAgents(['gemini', 'claude', 'gemini']), ['claude', 'gemini'])
  assert.equal(new Set(ALL_AGENTS).size, ALL_AGENTS.length)
  assert.equal(agentName('gemini'), 'Gemini')
})

test('the picked agent counts while it is ticked; else Claude, else the first ticked', () => {
  assert.equal(startAgent('gemini', ['claude', 'gemini']), 'gemini')
  assert.equal(startAgent('codex', ['claude', 'gemini']), 'claude')
  assert.equal(startAgent(null, ['gemini']), 'gemini')
  assert.equal(parseUi({ agent: 'gemini', agentPicked: true, agents: ['claude', 'gemini'] }).agent, 'gemini')
  assert.equal(parseUi({ agent: 'aider', agentPicked: true }).agent, 'claude')
  assert.ok(!('agents' in parseUi({})))
})

test('the menus list the ticked agents, and the one in hand when it is not ticked', () => {
  assert.deepEqual(reviewerItems('codex', ['claude']).map((i) => i.value), ['claude', 'codex'])
  assert.deepEqual(reviewerItems('claude', ['claude', 'gemini']).map((i) => i.value), ['claude', 'gemini'])
})

test('Settings lists every agent once the row is open, and keeps the last tick', () => {
  const page = (over: object): string => settingsHtml({ notes: true, projects: 0, ...over }, '')
  assert.ok(!page({}).includes('data-action="toggle-agent"'))
  const open = page({ agentsOpen: true, agents: ['gemini'] })
  assert.equal(open.split('data-action="toggle-agent"').length - 1, ALL_AGENTS.length)
  assert.ok(open.includes('data-value="gemini" aria-pressed="true" aria-disabled="true"'))
})
