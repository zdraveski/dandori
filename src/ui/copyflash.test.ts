import { assert, test } from 'orca/testing'
import { flashCopied } from './copyflash'

/** A button whose `querySelector` reads its current markup, like the DOM, and a clock that runs timers by hand. */
function fakes(markup: string): {
  classes: Set<string>
  button: Parameters<typeof flashCopied>[0]
  pending: Map<number, () => void>
  clock: { set(fn: () => void): number; clear(id: number): void }
} {
  const classes = new Set<string>()
  const button = {
    innerHTML: markup,
    classList: { add: (c: string) => classes.add(c), remove: (...c: string[]) => c.forEach((x) => classes.delete(x)) },
    querySelector: (sel: string) => {
      const found = new RegExp(sel === 'svg' ? '<svg>.*?</svg>' : '<span>.*?</span>').exec(button.innerHTML)
      return found ? { outerHTML: found[0] } : null
    }
  }
  const pending = new Map<number, () => void>()
  let next = 0
  const clock = {
    set: (fn: () => void): number => {
      pending.set(++next, fn)
      return next
    },
    clear: (id: number): void => void pending.delete(id)
  }
  return { classes, button, pending, clock }
}

test('H4-10 fix round: a failed copy inside a running flash shows the copy icon, not the check, and still restores the original', () => {
  const { classes, button, pending, clock } = fakes('<svg>copy</svg>')
  flashCopied(button, true, '<svg>check</svg>', clock)
  assert.equal(button.innerHTML, '<svg>check</svg>')
  flashCopied(button, false, '<svg>check</svg>', clock)
  assert.equal(button.innerHTML, '<svg>copy</svg>', 'the failed state has the copy icon')
  assert.ok(classes.has('is-failed') && !classes.has('is-copied'))
  for (const fn of [...pending.values()]) fn()
  assert.equal(button.innerHTML, '<svg>copy</svg>')
  assert.equal(classes.size, 0)
  // With a label: the same inside the flash, and the label says it failed.
  const labelled = fakes('<svg>copy</svg><span>Copy</span>')
  flashCopied(labelled.button, true, '<svg>check</svg>', labelled.clock)
  assert.equal(labelled.button.innerHTML, '<svg>check</svg><span>Copied</span>')
  flashCopied(labelled.button, false, '<svg>check</svg>', labelled.clock)
  assert.equal(labelled.button.innerHTML, '<svg>copy</svg><span>Copy failed</span>')
  for (const fn of [...labelled.pending.values()]) fn()
  assert.equal(labelled.button.innerHTML, '<svg>copy</svg><span>Copy</span>')
})

test('H4-10: two copies within the flash restore the original button, not the check', () => {
  const { classes, button, pending, clock } = fakes('<svg>copy</svg>')
  flashCopied(button, true, '<svg>check</svg>', clock)
  assert.equal(button.innerHTML, '<svg>check</svg>')
  flashCopied(button, true, '<svg>check</svg>', clock)
  for (const fn of [...pending.values()]) fn()
  assert.equal(button.innerHTML, '<svg>copy</svg>')
  assert.equal(classes.size, 0)
})
