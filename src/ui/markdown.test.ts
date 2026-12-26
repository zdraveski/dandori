import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { checklist, fencedLines, toggleChecklistItem } from '../model'
import { continueList, inline, lineBox, lineEndOffset, renderMarkdown } from './markdown'

test('a pasted image shows as its name; any other image markdown stays as written', () => {
  assert.equal(
    inline('See ![screenshot](.dandori/images/WEB-2-1.png) now'),
    'See <span class="md-image" title=".dandori/images/WEB-2-1.png">Image · WEB-2-1.png</span> now'
  )
  assert.equal(inline('![x](.dandori/images/"><b>.png)').includes('<b>'), false)
  assert.equal(inline('![x](images/a.png)'), '![x](images/a.png)')
  assert.equal(inline('![x](/.dandori/images/a.png)'), '<span class="md-image" title="/.dandori/images/a.png">Image · a.png</span>')
})

test('checklist ticks carry the same index the model toggles, even past code blocks', () => {
  const md = '# Plan\n- [ ] one\n```\n- [ ] in code\n```\n- [x] two'
  const html = renderMarkdown(md, 'notes')
  const indexes = [...html.matchAll(/data-index="(\d+)"/g)].map((m) => Number(m[1]))
  assert.deepEqual(indexes, [0, 2])
  assert.equal(checklist(md).total, 2, 'the badge skips the fenced line')
  assert.match(toggleChecklistItem(md, 2), /- \[ \] two$/)
  assert.match(html, /<li class="md-task d0 is-done" data-line="5">.*aria-checked="true"/)
  assert.match(html, /<pre data-line="3"><code>- \[ \] in code<\/code><\/pre>/)
})

test('headings, lists, quotes, rules and paragraphs', () => {
  const html = renderMarkdown('## Title\ntext\nmore\n\n- a\n- b\n1. c\n> quote\n---', 'description')
  assert.match(html, /<p class="md-h md-h2" data-line="0">Title<\/p><p data-line="2"><span class="md-line" data-line="1">text<\/span><span class="md-line" data-line="2">more<\/span><\/p>/)
  assert.match(
    html,
    /<ul class="md-list"><li class="d0" data-line="4">a<\/li><li class="d0" data-line="5">b<\/li><\/ul><ol class="md-list"><li class="d0" data-line="6">c<\/li><\/ol>/
  )
  assert.match(html, /<blockquote data-line="7">quote<\/blockquote><hr data-line="8">/)
})

test('inline marks and links; only http(s) and mailto links, everything escaped', () => {
  assert.equal(inline('**b** *i* ~~s~~ `<x>`'), '<strong>b</strong> <em>i</em> <del>s</del> <code>&lt;x&gt;</code>')
  assert.match(inline('[docs](https://x.dev/a?b=1&c=2)'), /<a href="https:\/\/x.dev\/a\?b=1&amp;c=2" data-action="link"/)
  assert.ok(!inline('[x](javascript:alert(1))').includes('<a'))
  assert.ok(!renderMarkdown('<img src=x onerror=alert(1)>', 'notes').includes('<img'))
  assert.equal(inline('snake_case_name and 2*3*4'), 'snake_case_name and 2*3*4')
  assert.equal(
    inline('See https://github.com/acme/web/pull/7, and _x_'),
    'See <a href="https://github.com/acme/web/pull/7" data-action="link" data-href="https://github.com/acme/web/pull/7" title="https://github.com/acme/web/pull/7" rel="noopener noreferrer">acme/web#7</a>, and <em>x</em>'
  )
  assert.match(inline('https://x.dev/a_b_c'), /data-href="https:\/\/x.dev\/a_b_c"/, 'underscores in a URL are not emphasis')
})

test('a bare URL ends before the brackets, quotes and emphasis marks around it', () => {
  const link = (url: string): string => {
    const html = inline(url)
    assert.match(html, /^<a [^>]*>[^<]*<\/a>$/)
    return html
  }
  const a = link('https://example.com/a')
  assert.equal(inline('<https://example.com/a>'), `&lt;${a}&gt;`)
  assert.equal(inline('"https://example.com/a"'), `&quot;${a}&quot;`)
  assert.equal(inline("'https://example.com/a', 'https://example.com/a'"), `&#39;${a}&#39;, &#39;${a}&#39;`)
  assert.equal(inline("'https://example.com/a','https://example.com/a'"), `&#39;${a}&#39;,&#39;${a}&#39;`)
  assert.equal(inline('**https://example.com/a** then **bold**'), `<strong>${a}</strong> then <strong>bold</strong>`)
  assert.equal(inline('**see https://example.com/a**, *https://example.com/a*. _https://example.com/a_ ~~https://example.com/a~~'), `<strong>see ${a}</strong>, <em>${a}</em>. <em>${a}</em> <del>${a}</del>`)
  assert.equal(inline('**https://example.com/a.**'), `<strong>${a}.</strong>`)
  assert.match(link('https://x.dev/a?b=1&c=2'), /data-href="https:\/\/x\.dev\/a\?b=1&amp;c=2"/, 'an & stays in the address')
  assert.equal(inline('https://example.com/a&'), `${a.replaceAll('/a"', '/a&amp;"').replace('/a<', '/a&amp;<')}`, 'one at its end too, whole')
  assert.match(link("https://en.wikipedia.org/wiki/Schrodinger's_cat"), /data-href="https:\/\/en\.wikipedia\.org\/wiki\/Schrodinger&#39;s_cat"/, 'an apostrophe inside a word stays')
})

test('a nested numbered list counts for itself, and the outer one goes on after it', () => {
  /** The number the browser shows for each item: its `value`, else one more than the item before. */
  const numbers = (md: string): number[] => {
    const all = renderMarkdown(md, 'note')
    const html = all.slice(all.indexOf('<ol'))
    let n = Number(/<ol[^>]* start="(\d+)"/.exec(html)?.[1] ?? 1) - 1
    return [...html.matchAll(/<li class="d\d"(?: value="(\d+)")?/g)].map((m) => (n = m[1] ? Number(m[1]) : n + 1))
  }
  assert.deepEqual(numbers('1. First\n   1. sub one\n   2. sub two\n2. Second\n3. Third'), [1, 1, 2, 2, 3])
  assert.deepEqual(numbers('1. a\n   1. b\n      1. c\n   2. d\n2. e\n   1. f'), [1, 1, 1, 2, 2, 1], 'a deeper list starts again under the next item')
  assert.deepEqual(numbers('1. a\n1. b\n1. c'), [1, 2, 3], 'all written 1, it still counts up')
  assert.deepEqual(numbers('4. a\n   3. b\n5. c'), [4, 3, 5], 'each starts from its written number')
  assert.deepEqual(numbers('- a\n    1. x\n    1. y\n    1. z'), [1, 2, 3], 'four spaces, which skip a depth')
  assert.deepEqual(numbers('1. A\n    1. x\n    1. y\n2. B'), [1, 1, 2, 2], 'four spaces under a numbered item')
  assert.ok(!renderMarkdown('1. a\n2. b', 'note').includes('value='), 'a plain list needs none')
})

test('Enter continues a list, a checklist or a numbered list, and ends an empty item', () => {
  assert.equal(continueList('- [x] done item'), '- [ ] ')
  assert.equal(continueList('  * bullet'), '  * ')
  assert.equal(continueList('3. third'), '4. ')
  assert.equal(continueList('- [ ] '), '')
  assert.equal(continueList('plain text'), null)
})

test('a click on a rendered block puts the caret at the end of its source line', () => {
  const md = '# Plan\nfirst\nsecond\n\n- [ ] step'
  const html = renderMarkdown(md, 'notes')
  const lines = [...html.matchAll(/data-line="(\d+)"/g)].map((m) => Number(m[1]))
  assert.deepEqual(lines, [0, 2, 1, 2, 4], 'heading, paragraph (ends on line 2) and each of its lines, checklist item')
  assert.equal(md.slice(0, lineEndOffset(md, 2)), '# Plan\nfirst\nsecond')
  assert.equal(lineEndOffset(md, 99), md.length)
})

test('tables with alignment, escaped cells and pipes', () => {
  const html = renderMarkdown('| Name | Size |\n|:-----|-----:|\n| <a> | 1 \\| 2 |\nafter', 'note')
  assert.match(html, /<div class="md-table"><table><thead><tr data-line="0"><th>Name<\/th><th class="right">Size<\/th><\/tr><\/thead>/)
  assert.match(html, /<tr data-line="2"><td>&lt;a&gt;<\/td><td class="right">1 \| 2<\/td><\/tr><\/tbody><\/table><\/div><p data-line="3">after<\/p>/)
  assert.ok(!renderMarkdown('a | b\nplain', 'note').includes('<table'), 'a pipe alone is not a table')
})

test('notes: code blocks get a header with the language and a copy button; to-dos keep plain blocks', () => {
  const md = '```ts\nconst a = "<b>"\n```'
  assert.match(renderMarkdown(md, 'note'), /<div class="md-code"><span class="md-code-bar"><span class="md-lang">ts<\/span><button class="md-copy"[^]*<\/button><\/span><pre data-line="1"><code>const a = &quot;&lt;b&gt;&quot;<\/code><\/pre><\/div>/)
  assert.equal(renderMarkdown(md, 'description'), '<pre data-line="1"><code>const a = &quot;&lt;b&gt;&quot;</code></pre>')
})

test('a fence nested in a list item stays in the list and drops the item indentation, keeping deeper indents', () => {
  const md = '1. Run it:\n   ```sh\n   npm test\n     --watch\n  short\n\n   ```\n2. Next'
  assert.equal(
    renderMarkdown(md, 'description'),
    '<ol class="md-list"><li class="d0" data-line="0">Run it:</li><li class="md-nested"><pre data-line="5"><code>npm test\n  --watch\nshort\n</code></pre></li><li class="d0" data-line="7">Next</li></ol>'
  )
  assert.match(renderMarkdown('```\n  kept\n```', 'description'), /<code>  kept<\/code>/, 'a fence at the margin keeps its lines as written')
  assert.match(renderMarkdown('1. a\n\n2. b', 'note'), /<\/ol><ol class="md-list" start="2"><li class="d0" data-line="2">b/, 'a list split by a blank line keeps counting')
})

test('quotes join across lines; deep headings cap at h3; trailing hashes and ___ rules', () => {
  const html = renderMarkdown('> one\n> two\n\n#### Deep ##\n___', 'note')
  assert.equal(html, '<blockquote data-line="1">one<br>two</blockquote><p class="md-h md-h3" data-line="3">Deep</p><hr data-line="4">')
})

test("a click on a checklist line's words finds its box; a link, a button or another line does not", () => {
  const box = { dataset: { action: 'check-item' } }
  const fake = (inside: string[], line: unknown) => ({
    closest: (sel: string) => (sel === '.md-task' ? line : sel.split(',').some((s) => inside.includes(s.trim())) ? {} : null),
  })
  const line = { querySelector: (sel: string) => (sel === '[data-action="check-item"]' ? box : null) }
  assert.equal(lineBox(fake([], line) as unknown as Element), box)
  assert.equal(lineBox(fake(['a'], line) as unknown as Element), null)
  assert.equal(lineBox(fake(['button'], line) as unknown as Element), null)
  assert.equal(lineBox(fake([], null) as unknown as Element), null)
})

test('CRLF text renders its checklist, and the badge and the boxes agree', () => {
  const md = 'Do:\r\n- [ ] one\r\n- [ ] two\r\n'
  const html = renderMarkdown(md, 'description')
  assert.deepEqual([...html.matchAll(/data-index="(\d+)"/g)].map((m) => Number(m[1])), [0, 1])
  assert.equal(checklist(md).total, 2)
  assert.ok(!html.includes('\r'))
  assert.equal(toggleChecklistItem(md, 1), 'Do:\r\n- [ ] one\r\n- [x] two\r\n', 'only that line changes, endings kept')
  assert.match(renderMarkdown('## Head\r\n- a\r\n1. b\r\n> q', 'description'), /md-h2" data-line="0">Head<\/p><ul class="md-list"><li class="d0" data-line="1">a<\/li><\/ul><ol/)
})

test('checklist lines inside a code fence are not counted, so the badge can complete', () => {
  const md = 'Template:\n```md\n- [ ] one\n- [ ] two\n```\n- [ ] real'
  assert.deepEqual(checklist(md), { done: 0, total: 1 })
  const html = renderMarkdown(md, 'description')
  assert.equal([...html.matchAll(/data-action="check-item"/g)].length, 1)
  assert.deepEqual(checklist('```\n- [ ] a\n```\n- [x] b\n~\n```\n- [ ] c'), { done: 1, total: 1 }, 'an unclosed fence runs to the end')
})

test('H4-5: a fence opens only on a line with no backtick after its info string, and closes only on a bare fence', () => {
  const html = renderMarkdown('```x``` is how you start\n\n- [ ] later\nmore', 'description')
  assert.ok(!html.includes('<pre'), 'text after a closed span is not a fence')
  assert.ok(html.includes('md-task'), 'the checklist item stays visible')
  assert.ok(renderMarkdown('```js title=a\nx\n```', 'description').includes('<pre'), 'an info string after the language is allowed')
  const open = renderMarkdown('```\na\n```js\nb\n```\n- [ ] t', 'description')
  assert.ok(open.includes('<code>a\n```js\nb</code>'), 'a closing fence has no info string')
  assert.ok(open.includes('md-task'))
  assert.deepEqual(fencedLines(['```x``` hi', '- [ ] a']), [false, false])
  assert.deepEqual(fencedLines(['```', '```js', '```', 'x']), [true, true, true, false])
  assert.deepEqual(checklist('```x``` hi\n- [ ] a'), { done: 0, total: 1 })
})

test('H4-5 fix round: a fence closes only on a run at least as long as its opener, in the model and in the renderer', () => {
  const boxes = (md: string): number => [...renderMarkdown(md, 'description').matchAll(/data-action="check-item"/g)].length
  // A pasted brief that shows a fenced block inside a 4-backtick fence, then a real box.
  const nested = '````md\n```js\nx\n```\n````\n- [ ] after'
  assert.deepEqual(checklist(nested), { done: 0, total: 1 })
  assert.equal(boxes(nested), 1, 'the box after the nested fence is still a box')
  assert.deepEqual(fencedLines(nested.split('\n')), [true, true, true, true, true, false])
  const html = renderMarkdown(nested, 'description')
  assert.ok(html.includes('<code>```js\nx\n```</code>'), 'the inner fence is code text of the outer one')
  // Closed by 3: stays open to the end, so the later box is hidden in the model and the renderer alike.
  const shortClose = '````\n- [ ] a\n```\n- [ ] b'
  assert.deepEqual(checklist(shortClose), { done: 0, total: 0 })
  assert.equal(boxes(shortClose), 0)
  assert.deepEqual(fencedLines(shortClose.split('\n')), [true, true, true, true])
  // Closed by 4 and by 5.
  for (const close of ['````', '`````', '``````']) {
    const md = `\`\`\`\`\nx\n${close}\n- [ ] b`
    assert.deepEqual(checklist(md), { done: 0, total: 1 }, `closed by ${close.length}`)
    assert.equal(boxes(md), 1)
  }
  // A 3-backtick fence is still closed by a longer run; trailing spaces after the closer are allowed.
  assert.deepEqual(checklist('```\nx\n````  \n- [ ] b'), { done: 0, total: 1 })
  assert.equal(boxes('```\nx\n````  \n- [ ] b'), 1)
  // A closer with an info string closes nothing.
  assert.deepEqual(fencedLines(['````', '````js', '````', 'x']), [true, true, true, false])
})

test('H4-6: a bare URL keeps a ) that closes a ( inside it, and loses one that does not', () => {
  assert.ok(inline('see https://en.wikipedia.org/wiki/Foo_(bar)').includes('href="https://en.wikipedia.org/wiki/Foo_(bar)"'))
  assert.ok(inline('(see https://a.dev/x).').includes('href="https://a.dev/x"'))
  assert.ok(inline('https://en.wikipedia.org/wiki/Foo_(bar).').includes('href="https://en.wikipedia.org/wiki/Foo_(bar)"'))
})

test('H4-7: many [ without ] render in linear time', () => {
  const time = (n: number): number => {
    const start = Date.now()
    inline('['.repeat(n))
    return Date.now() - start
  }
  time(1000) // warm up
  const t40 = time(40000)
  const t80 = time(80000)
  // The old label pattern was quadratic: about 1.5 s at 40k and four times that at 80k; linear takes a few ms. A 1 s cap and a 3x ratio (with a 50 ms floor, so timer noise on a fast machine cannot trip it) tell the two apart on any runner.
  assert.ok(t80 < 1000, `80k [ took ${t80} ms`)
  assert.ok(t80 < 3 * Math.max(t40, 50), `80k took ${t80} ms, 40k took ${t40} ms: not linear`)
  assert.ok(inline('[a](https://a.dev/x)').includes('href="https://a.dev/x"'))
})

test('each line of a paragraph is its own block, with the source line it came from', () => {
  assert.equal(
    renderMarkdown('one\r\ntwo\n\nthree', 'notes'),
    '<p data-line="1"><span class="md-line" data-line="0">one</span><span class="md-line" data-line="1">two</span></p><p data-line="3">three</p>'
  )
})

test('the first words the list reads a line by are marked, in escaped text', () => {
  const html = renderMarkdown('Needs you: pick <a>\nBlocked by: AR-1\nWaits for: the key\nAnswered: yes', 'notes')
  assert.match(html, /<span class="md-line is-needs" data-line="0"><strong class="md-label">Needs you:<\/strong> pick &lt;a&gt;<\/span>/)
  assert.match(html, /<span class="md-line md-held" data-line="1"><strong class="md-label">Blocked by:<\/strong> AR-1<\/span>/)
  assert.match(html, /<span class="md-line md-held" data-line="2"><strong class="md-label">Waits for:<\/strong> the key<\/span>/)
  assert.match(html, /<span class="md-line is-answered" data-line="3"><strong class="md-label">Answered:<\/strong> yes<\/span>/)
  assert.equal(renderMarkdown('It Needs you: no', 'notes'), '<p data-line="0">It Needs you: no</p>')
})

test('H4-8: a NUL placeholder in the text is not read back', () => {
  assert.equal(inline('\u00000\u0000 hi'), '0 hi')
})

test("app: a click on a checklist line's words ticks it after the double-click time; a click on another line ticks the waiting one at once; only a double-click on the same line cancels it", async () => {
  const app = await readUiApp()
  const part = (from: string, to: string): string => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)))
  const end = part('function endWordTick(', 'function waitWordTick(')
  assert.ok(end.length > 100, 'found endWordTick')
  assert.match(end, /clearTimeout\(timer\)/, 'it stops the timer of the tick it ends')
  assert.match(end, /if \(tick && box\.isConnected\) box\.click\(\)/, 'a tick whose box a redraw removed is not sent')
  const wait = part('function waitWordTick(', "document.addEventListener('dblclick'")
  assert.ok(wait.length > 200, 'found waitWordTick')
  assert.match(wait, /setTimeout\(\(\) => endWordTick\(true\), WORD_TICK_MS\)/, 'the tick waits out the double-click time')
  assert.match(wait, /wordTick && !sameLine\(wordTick\.box, clicked\)\) \{\s*endWordTick\(true\)/, 'a tick still waiting for another line fires at once')
  assert.match(wait, /\} else endWordTick\(false\)/, 'the same line’s waiting tick is replaced, never doubled')
  assert.match(wait, /detailsView\.querySelector<HTMLElement>\(`\[data-action="check-item"\]\[data-field=/, 'the clicked box is found again after the fired tick redrew it')
  const dbl = part("document.addEventListener('dblclick'", "document.addEventListener('click'")
  assert.match(dbl, /wordTick && words && sameLine\(wordTick\.box, words\)\) endWordTick\(false\)/, 'a double-click cancels the tick of its own line only')
  const click = part("document.addEventListener('click'", "case 'toggle'")
  assert.match(click, /detailsFields\.cancelWordTickOnDblClick\(event\)/, 'a second click delegates to cancelWordTickOnDblClick')
  assert.match(app, /cancelWordTickOnDblClick:[\s\S]*?event\.detail >= 2 && wordTick && line && sameLine\(wordTick\.box, line\)\) endWordTick\(false\)/, 'a second click cancels the tick of its own line only')
  assert.match(click, /if \(event\.detail < 2\) waitWordTick\(box\)/, 'a first click waits')
  assert.ok(!/clearTimeout\(wordTick\)/.test(app), 'no click cancels a tick of another line')
})

test('an underscore after a vowel sign opens no emphasis; long runs of spaces stay quick', () => {
  assert.equal(inline('की_बात_ x'), 'की_बात_ x')
  assert.equal(inline('_की_ x'), '<em>की</em> x')
  const spaces = ' '.repeat(100_000)
  const started = Date.now()
  renderMarkdown(`a | b\n${spaces}x`, 'note')
  renderMarkdown(`## a${spaces}x`, 'note')
  assert.match(renderMarkdown('## a  ##  ', 'note'), />a<\/p>/)
  assert.match(renderMarkdown('a | b\n | :--- | ---: | \n1 | 2', 'note'), /<th>a<\/th><th class="right">b<\/th>/)
  assert.match(renderMarkdown('a | b\n--- ---\n', 'note'), /^<p/, 'two rules with no bar between are no table')
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`)
})

test('a code-fence line that does not open one stays quick', () => {
  const started = Date.now()
  assert.equal(checklist(`\`\`\`${'a'.repeat(100_000)}\``).total, 0)
  assert.equal(checklist(`\`\`\`${' '.repeat(100_000)}\``).total, 0)
  assert.deepEqual(fencedLines(['``` c++ title', '- [ ] in code', '```', 'out']), [true, true, true, false])
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`)
})

test('tilde fences, link hover titles/rel, and safe image names', () => {
  assert.deepEqual(fencedLines(['~~~', '- [ ] in tilde', '~~~', 'out']), [true, true, true, false])
  assert.equal(checklist('~~~\n- [ ] in code\n~~~\n- [ ] real').total, 1)
  assert.match(renderMarkdown('~~~\n- [ ] in code\n~~~', 'note'), /<pre data-line="1"><code>- \[ \] in code<\/code><\/pre>/)
  assert.match(inline('[docs](https://evil.example)'), /title="https:\/\/evil\.example" rel="noopener noreferrer"/)
  assert.ok(!inline('![x](/.dandori/images/..)').includes('md-image'))
})
