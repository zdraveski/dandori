import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { ANNOUNCE_DELAY_MS, createAnnouncer, type Region, type Timers } from './announcer'

/** A fake clock: timers run only when `tick` moves it past their time. */
function clock(): Timers & { tick(ms: number): void } {
  let now = 0
  let next = 1
  const waiting = new Map<number, { at: number; run: () => void }>()
  return {
    set: (run, ms) => {
      waiting.set(next, { at: now + ms, run })
      return next++
    },
    clear: (handle) => void waiting.delete(handle as number),
    tick(ms) {
      now += ms
      for (const [id, t] of [...waiting]) if (t.at <= now) (waiting.delete(id), t.run())
    }
  }
}

/** A region that keeps every value it was given, so a write of the same text twice shows. */
function region(): Region & { writes: (string | null)[] } {
  const writes: (string | null)[] = []
  let text: string | null = ''
  return { writes, get textContent() { return text }, set textContent(v) { text = v; writes.push(v) } }
}

test('words are written after the delay, into an emptied region', () => {
  const r = region()
  const t = clock()
  createAnnouncer(r, t).say('Hello')
  assert.equal(r.textContent, '')
  t.tick(ANNOUNCE_DELAY_MS - 1)
  assert.equal(r.textContent, '')
  t.tick(1)
  assert.equal(r.textContent, 'Hello')
})

test('the same text twice is said twice: emptied between, written again', () => {
  const r = region()
  const t = clock()
  const a = createAnnouncer(r, t)
  a.say('1 selected.')
  t.tick(ANNOUNCE_DELAY_MS)
  a.say('1 selected.')
  assert.equal(r.textContent, '', 'emptied first')
  t.tick(ANNOUNCE_DELAY_MS)
  assert.deepEqual(r.writes, ['', '1 selected.', '', '1 selected.'])
})

test('a newer message replaces one still waiting', () => {
  const r = region()
  const t = clock()
  const a = createAnnouncer(r, t)
  a.say('first')
  t.tick(10)
  a.say('second')
  t.tick(ANNOUNCE_DELAY_MS)
  assert.equal(r.textContent, 'second')
  assert.ok(!r.writes.includes('first'))
})

test('unsay within the delay still leaves the region empty: the waiting words never land', () => {
  const r = region()
  const t = clock()
  const a = createAnnouncer(r, t)
  a.say('Deleted Milk. Undo is available.')
  t.tick(ANNOUNCE_DELAY_MS - 10)
  a.unsay('Undo is available.')
  t.tick(ANNOUNCE_DELAY_MS * 2)
  assert.equal(r.textContent, '')
  assert.ok(!r.writes.includes('Deleted Milk. Undo is available.'))
})

test('unsay after the words were written empties the region', () => {
  const r = region()
  const t = clock()
  const a = createAnnouncer(r, t)
  a.say('Deleted Milk. Undo is available.')
  t.tick(ANNOUNCE_DELAY_MS)
  assert.equal(r.textContent, 'Deleted Milk. Undo is available.')
  a.unsay('Undo is available.')
  assert.equal(r.textContent, '')
})

test('unsay leaves an unrelated message, written or waiting', () => {
  const r = region()
  const t = clock()
  const a = createAnnouncer(r, t)
  a.say('Moved A to position 1 of 2')
  a.unsay('Undo is available.')
  t.tick(ANNOUNCE_DELAY_MS)
  assert.equal(r.textContent, 'Moved A to position 1 of 2')
  a.unsay('Undo is available.')
  assert.equal(r.textContent, 'Moved A to position 1 of 2')
})

test('unsay only takes back the last words: a later message is kept', () => {
  const r = region()
  const t = clock()
  const a = createAnnouncer(r, t)
  a.say('Deleted A. Undo is available.')
  t.tick(ANNOUNCE_DELAY_MS)
  a.say('Selection ended.')
  a.unsay('Undo is available.')
  t.tick(ANNOUNCE_DELAY_MS)
  assert.equal(r.textContent, 'Selection ended.')
})

test('no region: nothing happens and nothing throws', () => {
  const a = createAnnouncer(null, clock())
  a.say('x')
  a.unsay('x')
})

test('multiple announcers sharing one region coordinate timers and unsay without wiping newer messages', () => {
  const r = region()
  const t1 = clock()
  const t2 = clock()
  const a = createAnnouncer(r, t1)
  const b = createAnnouncer(r, t2)

  a.say('Deleted X. Undo is available.')
  t1.tick(ANNOUNCE_DELAY_MS)
  b.say('Pinned note.')
  t2.tick(ANNOUNCE_DELAY_MS)
  a.unsay('Undo is available.')
  assert.equal(r.textContent, 'Pinned note.', 'stale unsay from a does not wipe b')

  // Overlapping say() across announcers cancels the previous timer even across separate timer instances.
  const r2 = region()
  const c1 = clock()
  const c2 = clock()
  const a2 = createAnnouncer(r2, c1)
  const b2 = createAnnouncer(r2, c2)
  a2.say('first')
  c1.tick(10)
  b2.say('second')
  c1.tick(ANNOUNCE_DELAY_MS)
  c2.tick(ANNOUNCE_DELAY_MS)
  assert.equal(r2.textContent, 'second')
  assert.ok(!r2.writes.includes('first'))

  // unsay clears said so repeating unsay is a no-op.
  b2.unsay('second')
  assert.equal(r2.textContent, '')
  const writesAfter = r2.writes.length
  b2.unsay('second')
  assert.equal(r2.writes.length, writesAfter)
})

test('panel.html and board.html omit live-region attributes on #todo-undo and keep them on #announce', async () => {
  for (const page of ['src/ui/panel.html', 'src/ui/board.html']) {
    const html = await readFile(page, 'utf8')
    const undoTag = /<div\b[^>]*id="todo-undo"[^>]*>/.exec(html)?.[0] ?? ''
    assert.ok(undoTag.length > 0, `${page} has #todo-undo`)
    assert.ok(!undoTag.includes('role="status"'), `${page} #todo-undo must not have role="status"`)
    assert.ok(!undoTag.includes('aria-live'), `${page} #todo-undo must not have aria-live`)
    assert.match(html, /<p id="announce" class="sr-only" role="status" aria-live="polite"><\/p>/, page)
  }
})
