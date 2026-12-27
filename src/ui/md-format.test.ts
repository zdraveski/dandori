import { readUiApp } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { enterInList, formatEdit, formatKey, removeItemWithText, type Format } from './md-format'
import { renderMarkdown } from './markdown'

test('removeItemWithText: the line is found by its text when lines above it have gone', () => {
  assert.equal(removeItemWithText('- [ ] alpha\n- [ ] beta', 1, 'beta'), '- [ ] alpha')
  assert.equal(removeItemWithText('- [ ] beta', 1, 'beta'), '', 'alpha’s line is gone already')
  assert.equal(removeItemWithText('- [ ] gamma\n- [ ] beta', 0, 'beta'), '- [ ] gamma')
  assert.equal(removeItemWithText('- [ ] gamma', 0, 'beta'), null)
})

test('app: a line made a sub-issue is removed by its text', async () => {
  const app = await readUiApp()
  const promote = app.slice(app.indexOf("case 'promote-item':"), app.indexOf("case 'agents-fold':"))
  assert.match(promote, /removeItemWithText\(now\[field\], index, text\)/)
})

/** `|` marks the selection (one for a caret), before and after. */
function run(marked: string, format: Format): string {
  const start = marked.indexOf('|')
  const second = marked.indexOf('|', start + 1)
  const end = second < 0 ? start : second - 1
  const text = marked.replaceAll('|', '')
  const e = formatEdit(text, start, end, format)
  const out = text.slice(0, e.from) + e.insert + text.slice(e.to)
  const sel = e.start === e.end ? '|' : `|${out.slice(e.start, e.end)}|`
  return out.slice(0, e.start) + sel + out.slice(e.end)
}

test('inline marks wrap the words, leave spaces out, and come off again', () => {
  assert.equal(run('a |word |b', 'bold'), 'a **|word|** b')
  assert.equal(run('a **|word|** b', 'bold'), 'a |word| b')
  assert.equal(run('a |**word**| b', 'bold'), 'a |word| b')
  assert.equal(run('|word|', 'italic'), '_|word|_')
  assert.equal(run('|word|', 'strike'), '~~|word|~~')
  assert.equal(run('|word|', 'code'), '`|word|`')
})

test('a caret gets a pair to type in, and a second press takes it back', () => {
  assert.equal(run('a |', 'bold'), 'a **|**')
  assert.equal(run('a **|**', 'bold'), 'a |')
})

test('each line of a longer selection gets its own marks, inside its list mark', () => {
  assert.equal(run('|- one\n- two|', 'bold'), '|- **one**\n- **two**|')
  assert.equal(run('|- **one**\n- **two**|', 'bold'), '|- one\n- two|')
  assert.equal(run('|a\nb|', 'code'), '```\n|a\nb|\n```')
})

test('line formats swap one another, number in order, and come off', () => {
  assert.equal(run('|one\n\ntwo|', 'bullet'), '|- one\n\n- two|')
  assert.equal(run('|- one\n- two|', 'number'), '|1. one\n2. two|')
  assert.equal(run('|1. one\n2. two|', 'check'), '|- [ ] one\n- [ ] two|')
  assert.equal(run('|- [ ] one\n- [ ] two|', 'check'), '|one\ntwo|')
  assert.equal(run('|- [ ] one|', 'bullet'), '|- one|')
  assert.equal(run('  wo|rd', 'heading'), '  ## wo|rd')
  assert.equal(run('## wo|rd', 'heading'), 'wo|rd')
  assert.equal(run('|', 'quote'), '> |')
  assert.equal(run('|one\n|two', 'bullet'), '|- one|\ntwo', 'a line only reached is left alone')
})

test('a link puts the caret where something is still missing', () => {
  assert.equal(run('|docs|', 'link'), '[docs](https://|)')
  assert.equal(run('|https://example.com|', 'link'), '[|](https://example.com)')
  assert.equal(run('|', 'link'), '[|](https://)')
})

test('a selection of several marked words gets one format, and a second press takes that off', () => {
  assert.equal(run('|**a** and **b**|', 'bold'), '**|a and b|**')
  assert.equal(run('**|a** and **b|**', 'bold'), '**|a and b|**', 'also with the outer marks left out of the selection')
  assert.equal(run('**|a and b|**', 'bold'), '|a and b|')
  assert.equal(run('|~~a~~ x ~~b~~|', 'strike'), '~~|a x b|~~')
  assert.equal(run('|_a_ x _b_|', 'italic'), '_|a x b|_')
  assert.equal(run('|`a` x `b`|', 'code'), '`|a x b|`')
  assert.equal(run('|x **a** y|', 'bold'), '**|x a y|**')
  assert.equal(run('|**a** and **b**\n- c|', 'bold'), '|**a and b**\n- **c**|', 'on each line of a longer selection')
})

test('one format is still taken off when its text only looks as if it held the mark', () => {
  assert.equal(run('|_snake_case_|', 'italic'), '|snake_case|')
  assert.equal(run('|__init__|', 'italic'), '|_init_|')
  assert.equal(run('|**use `**kw` here**|', 'bold'), '|use `**kw` here|', 'code is not a mark')
  assert.equal(run('|`**a` and `**b`|', 'bold'), '**|`**a` and `**b`|**', 'and code is never changed')
  assert.equal(run('|2 ** 3|', 'bold'), '**|2 ** 3|**', 'a lone mark is text')
})

test('a second press on Code takes the fence off, and on Link the link', () => {
  assert.equal(run('```\n|a\nb|\n```', 'code'), '|a\nb|')
  assert.equal(run('~~~\n|a\nb|\n~~~', 'code'), '|a\nb|', 'tilde fences unwrap cleanly')
  assert.equal(run('```x```\n|a\nb|', 'code'), '```x```\n```\n|a\nb|\n```', 'inline backtick run does not open a fence')
  assert.equal(run('x\n|```js\na\nb\n```|\ny', 'code'), 'x\n|a\nb|\ny', 'also with the fence itself selected')
  assert.equal(run('```\nx\n```\n|a\nb|\n```\ny\n```', 'code'), '```\nx\n```\n```\n|a\nb|\n```\n```\ny\n```', 'the fences of the blocks beside it are not its own')
  assert.equal(run('see [docs](https://|) now', 'link'), 'see |docs| now')
  assert.equal(run('[|docs|](https://x.dev/a_(b))', 'link'), '|docs|')
  assert.equal(run('|[docs](https://x.dev)|', 'link'), '|docs|')
  assert.equal(run('[|](https://example.com)', 'link'), '|https://example.com|', 'with no words, the address stays')
  assert.equal(run('[|](https://)', 'link'), '|')
  assert.equal(run('[a](https://x.dev)|b|', 'link'), '[a](https://x.dev)[b](https://|)', 'a link beside the selection is left alone')
  assert.equal(run('row[|0|](x)', 'link'), 'row[[0](https://|)](x)', 'nor is it a link when the address does not open')
})

test('what the buttons write renders as they say', () => {
  const made = (format: Format): string => renderMarkdown(run('|word|', format).replaceAll('|', ''), 'note')
  assert.match(made('bold'), /<strong>word<\/strong>/)
  assert.match(made('italic'), /<em>word<\/em>/)
  assert.match(made('strike'), /<del>word<\/del>/)
  assert.match(made('heading'), /md-h2/)
  assert.match(made('check'), /data-action="check-item"/)
  assert.match(made('quote'), /<blockquote/)
})

test('Ctrl or Cmd with B or I, on any layout', () => {
  const key = (over: Partial<KeyboardEvent>): Format | null =>
    formatKey({ key: 'b', code: 'KeyB', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...over })
  assert.equal(key({}), 'bold')
  assert.equal(key({ ctrlKey: false, metaKey: true, key: 'i', code: 'KeyI' }), 'italic')
  assert.equal(key({ key: 'б' }), 'bold')
  assert.equal(key({ altKey: true }), null, 'AltGr types a letter')
  assert.equal(key({ ctrlKey: false }), null)
  assert.equal(key({ shiftKey: true }), null)
})

test('enterInList clears selected item text when ending an empty list marker, and continues partial selections', () => {
  const g = globalThis as unknown as { document?: unknown }
  const prevDoc = g.document
  g.document = { execCommand: () => false }
  const makeArea = (value: string, selectionStart: number, selectionEnd: number) => {
    const area = {
      value,
      selectionStart,
      selectionEnd,
      inputs: 0,
      setSelectionRange(start: number, end: number) {
        this.selectionStart = start
        this.selectionEnd = end
      },
      setRangeText(replacement: string, start: number, end: number) {
        this.value = this.value.slice(0, start) + replacement + this.value.slice(end)
        this.selectionStart = this.selectionEnd = start + replacement.length
      },
      dispatchEvent() {
        this.inputs++
        return true
      }
    }
    return area
  }
  try {
    const full = makeArea('- [ ] hello', 6, 11)
    assert.equal(enterInList(full as unknown as HTMLTextAreaElement), true)
    assert.equal(full.value, '')
    assert.deepEqual([full.selectionStart, full.selectionEnd], [0, 0])

    const empty = makeArea('- [ ] ', 6, 6)
    assert.equal(enterInList(empty as unknown as HTMLTextAreaElement), true)
    assert.equal(empty.value, '')

    const partial = makeArea('- [ ] hello', 6, 8)
    assert.equal(enterInList(partial as unknown as HTMLTextAreaElement), true)
    assert.equal(partial.value, '- [ ] \n- [ ] llo')

    const plain = makeArea('hello', 5, 5)
    assert.equal(enterInList(plain as unknown as HTMLTextAreaElement), false)
    assert.equal(plain.value, 'hello')
  } finally {
    if (prevDoc === undefined) delete g.document
    else g.document = prevDoc
  }
})
