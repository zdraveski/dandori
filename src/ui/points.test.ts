import { assert, test } from 'orca/testing'
import { renderMarkdown } from './markdown'
import { points } from './points'

const RULES =
  "Rules: off by default; one resume per pause; only when the usage limit caused the pause (not the user's pause, queue.ts:232); never after a restart; never for Run steps. Reset time is scraped from Claude's English wording (limit.ts:8-10, local time zone, guesses tomorrow). Update guide.md:122/155 and SECURITY.md."
const LIVE = "Done. Real Orca: the switch shows under Agent reports, off. NOT seen live: queue header with 'Resumes at' (needs a real usage limit)."

const trimmed = (line: string): string[] => points(line).map((p) => p.trimEnd())

test('a dense line is cut after its sentences and semicolons, and no character is lost', () => {
  assert.deepEqual(trimmed(RULES), [
    'Rules: off by default;',
    'one resume per pause;',
    "only when the usage limit caused the pause (not the user's pause, queue.ts:232);",
    'never after a restart;',
    'never for Run steps.',
    "Reset time is scraped from Claude's English wording (limit.ts:8-10, local time zone, guesses tomorrow).",
    'Update guide.md:122/155 and SECURITY.md.'
  ])
  assert.deepEqual(trimmed(LIVE), [
    'Done.',
    'Real Orca: the switch shows under Agent reports, off.',
    "NOT seen live: queue header with 'Resumes at' (needs a real usage limit)."
  ])
  for (const line of [RULES, LIVE]) assert.equal(points(line).join(''), line)
})

test('a short line stays whole', () => {
  assert.deepEqual(points('Done. Ship it; then rest.'), ['Done. Ship it; then rest.'])
})

test('no cut at abbreviations, numbers, URLs, file places, or inside brackets, quotes or code', () => {
  for (const inside of [
    'we use short names, e.g. Alpha and Beta, i.e. Both, vs. Gamma and Mr. Delta in approx. 5 places',
    'version 2.5 is 1.75 times the size of 1.0 and reads https://a.dev/x.y?q=1;r=2 at app.ts:12.5 today',
    'the brackets (one. Two; three) and [four. Five; six] and {seven; eight} all stay in one piece here',
    'the quotes "one. Two; three" and \'four. Five; six\' and “seven. Eight” all stay in one piece here',
    'the code `a; b. C` and the bold **nine. Ten; eleven** stay whole, so their marks still pair up here'
  ]) {
    assert.deepEqual(points(`${inside} and nothing else is added to it at all, not one more thing.`).length, 1, inside)
  }
})

test('in the to-do notes a dense line shows as points with its labels marked, under its own line number', () => {
  const html = renderMarkdown(`${LIVE}\n${RULES}`, 'notes')
  assert.match(html, /<span class="md-line has-points" data-line="0"><span class="md-point">Done\. <\/span><span class="md-point"><strong class="md-label">Real Orca:<\/strong> the switch/)
  assert.match(html, /<span class="md-point"><strong class="md-label">NOT seen live:<\/strong> queue header/)
  assert.match(html, /<span class="md-line has-points" data-line="1"><span class="md-point"><strong class="md-label">Rules:<\/strong> off by default; <\/span>/)
})

test('a long Needs you line keeps its mark when cut', () => {
  const html = renderMarkdown('Needs you: choose the name of the release before Friday; the tag cannot be changed after. The rest is ready and waits.', 'notes')
  assert.match(html, /<span class="md-line is-needs has-points" data-line="0"><span class="md-point"><strong class="md-label">Needs you:<\/strong> choose/)
})

test('only the to-do notes are cut: not the description, not the Notes tab, and no list, table, quote, heading or code', () => {
  for (const field of ['description', 'note'] as const) assert.ok(!renderMarkdown(RULES, field).includes('md-point'), field)
  for (const md of [`- ${RULES}`, `1. ${RULES}`, `- [ ] ${RULES}`, `> ${RULES}`, `## ${RULES}`, `\`\`\`\n${RULES}\n\`\`\``, `| a | b |\n| --- | --- |\n| ${RULES} | x |`]) {
    assert.ok(!renderMarkdown(md, 'notes').includes('md-point'), md.slice(0, 12))
  }
})
