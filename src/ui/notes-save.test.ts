import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'
import { NOTE_BYTES, noteBytes, type Note } from '../notes'
import {
  afterFailure,
  alertFocus,
  alertHtml,
  alertUpdate,
  announcement,
  createDrafts,
  createSentTexts,
  failedSave,
  goneDraft,
  inputStep,
  limitOf,
  patchBetween,
  retryDraft,
  retryFailedStatus,
  retryRequest,
  savePlan,
  tooBig,
  type Level
} from './notes-save'

const note = (id: string, body: string): Note => ({ id, title: id, body, source: null, createdAt: 1, updatedAt: 1 })
const fail = (message = 'storage is full'): Error => new Error(message)

test('a failed save keeps the draft: a reload shows the draft, never the older stored body', () => {
  const drafts = createDrafts()
  const draft = drafts.failed('a', drafts.begin('a'), 'new text', fail('One notes item is 300000 bytes'))
  assert.deepEqual([draft?.text, draft?.error, draft?.gone], ['new text', 'One notes item is 300000 bytes', false])
  const stored = [note('a', 'old'), note('b', 'other')]
  assert.deepEqual(drafts.apply(stored).map((n) => n.body), ['new text', 'other'])
  assert.equal(createDrafts().apply(stored), stored, 'no draft: stored notes unchanged')
  assert.equal(failedSave('a', 'x', 'odd').error, 'The note could not be saved.')
})

test('drafts are per note: a failed save of B never replaces the kept draft of A, and Discard takes only its own', () => {
  const drafts = createDrafts()
  drafts.failed('a', drafts.begin('a'), 'text of A', fail('A: storage is full'))
  drafts.failed('b', drafts.begin('b'), 'text of B', fail('B: storage is full'))
  assert.equal(drafts.get('a')?.text, 'text of A')
  assert.equal(drafts.get('b')?.text, 'text of B')
  assert.deepEqual(drafts.apply([note('a', 'x'), note('b', 'y'), note('c', 'z')]).map((n) => n.body), ['text of A', 'text of B', 'z'])

  const open = drafts.banner('b')
  assert.deepEqual([open?.draft.id, open?.here, open?.others], ['b', true, 1], 'the open note\'s draft, and one other waits')
  const elsewhere = drafts.banner('c')
  assert.deepEqual([elsewhere?.draft.id, elsewhere?.here, elsewhere?.others], ['a', false, 1], 'no draft on the open note: the oldest, with the count of the rest')
  assert.deepEqual([drafts.banner(null)?.draft.id, drafts.banner(null)?.here], ['a', false], 'the list is open')

  assert.equal(drafts.take('b')?.text, 'text of B')
  assert.ok(drafts.has('a') && !drafts.has('b'), 'Discard removed only its own')
  assert.equal(drafts.banner('b')?.draft.id, 'a')
  assert.equal(drafts.banner('b')?.others, 0)
  drafts.take('a')
  assert.equal(drafts.banner('a'), null, 'no drafts, no banner')
  assert.equal(drafts.take('a'), undefined)
})

test('only the newest save of a note decides its draft: a late failure never puts older text back', () => {
  const drafts = createDrafts()
  const first = drafts.begin('a')
  const second = drafts.begin('a')
  assert.equal(drafts.failed('a', first, 'older', fail()), null, 'an older save failing after a newer one began is ignored')
  assert.ok(!drafts.has('a'))
  assert.ok(drafts.saved('a', second), 'the newer one worked')
  assert.equal(drafts.failed('a', first, 'older', fail()), null, 'and still ignored after it')
  assert.ok(!drafts.has('a'))

  const failing = drafts.begin('a')
  drafts.failed('a', failing, 'text', fail())
  const retry = drafts.begin('a')
  assert.ok(!drafts.saved('a', failing), 'an older save succeeding does not clear what a newer one may still keep')
  assert.ok(drafts.has('a'))
  assert.ok(drafts.saved('a', retry))
  assert.ok(!drafts.has('a'), 'a save that worked clears the draft')
})

test('a Discard, or a delete once its Undo has passed, ignores the answers still to come', () => {
  const drafts = createDrafts()
  const inFlight = drafts.begin('a')
  drafts.failed('a', drafts.begin('a'), 'kept', fail())
  const taken = drafts.take('a')
  assert.equal(taken?.text, 'kept')
  assert.equal(drafts.failed('a', inFlight, 'late', fail()), null)
  assert.ok(!drafts.has('a'), 'the late failure of a deleted or discarded note keeps nothing')

  const late = drafts.begin('b')
  drafts.hold('b')
  drafts.take('b')
  assert.equal(drafts.failed('b', late, 'late', fail()), null, 'the Undo passed: the note is removed and its answers ignored')
  assert.ok(!drafts.has('b'))
})

// Delete then Undo. The editor holds T2 when Delete is clicked: closing it sends T2 (numbered as the newest save of the
// note), then the note waits for its Undo. The answer to T2 still decides the note's draft meanwhile.
const deleteWhileEditing = (stored: string, kept: string | undefined, live: string) => {
  const drafts = createDrafts()
  if (kept !== undefined) drafts.failed('a', drafts.begin('a'), kept, fail())
  const plan = savePlan(stored, live, drafts.get('a')?.text)
  const attempt = plan === 'send' ? drafts.begin('a') : null
  drafts.hold('a')
  return { drafts, attempt }
}

test('Delete then Undo, A: a kept draft T1, T2 sent as the editor closes, T2 fails while the Undo waits: Undo shows T2 with the banner', () => {
  const { drafts, attempt } = deleteWhileEditing('T1', 'T1', 'T2')
  assert.ok(attempt !== null, 'closing the editor sends T2')
  assert.ok(drafts.isHeld('a'))
  assert.equal(drafts.banner(null), null, 'no banner for a note waiting for its Undo')
  assert.equal(drafts.banner('a'), null)
  assert.equal(drafts.failed('a', attempt!, 'T2', fail())?.text, 'T2', 'the failure lands in the waiting state, not dropped')
  assert.equal(drafts.banner(null), null)
  drafts.release('a')
  assert.equal(drafts.get('a')?.text, 'T2', 'Undo keeps the newest text, not T1')
  assert.equal(drafts.banner('a')?.draft.text, 'T2')
  assert.equal(drafts.apply([note('a', 'T0')])[0].body, 'T2', 'a reload shows T2 over the older stored body')
})

test('Delete then Undo, A-success: T2 is stored while the Undo waits: Undo shows T2 and never puts T1 back', () => {
  const { drafts, attempt } = deleteWhileEditing('T1', 'T1', 'T2')
  assert.ok(drafts.saved('a', attempt!))
  drafts.release('a')
  assert.ok(!drafts.has('a'), 'the older draft T1 is gone')
  assert.equal(drafts.banner('a'), null)
  assert.equal(drafts.apply([note('a', 'T2')])[0].body, 'T2', 'the stored T2 shows; nothing older is laid over it')
})

test('Delete then Undo, B: no draft, T2 sent as the editor closes and fails: Undo shows T2 with the banner, not the older stored body', () => {
  const { drafts, attempt } = deleteWhileEditing('T0', undefined, 'T2')
  drafts.failed('a', attempt!, 'T2', fail())
  drafts.release('a')
  assert.equal(drafts.banner('a')?.draft.text, 'T2')
  assert.equal(drafts.apply([note('a', 'T0')])[0].body, 'T2')
})

test('Delete then Undo, plain: nothing unsaved, nothing in flight: Undo shows the stored note and no banner', () => {
  const { drafts, attempt } = deleteWhileEditing('T0', undefined, 'T0')
  assert.equal(attempt, null, 'unchanged text is not sent')
  drafts.release('a')
  assert.ok(!drafts.has('a'))
  assert.equal(drafts.banner(null), null)
  assert.equal(drafts.apply([note('a', 'T0')])[0].body, 'T0')
})

test('a draft whose text is already stored is dropped on the next read, so Undo never offers older text to send', () => {
  const drafts = createDrafts()
  drafts.failed('a', drafts.begin('a'), 'T2', fail())
  drafts.failed('b', drafts.begin('b'), 'B2', fail())
  drafts.keepGone('c', 'C')
  drafts.settle([note('a', 'T2'), note('b', 'B1'), note('c', 'C')])
  assert.ok(!drafts.has('a'), 'storage already holds T2')
  assert.equal(drafts.get('b')?.text, 'B2', 'storage holds older text: the draft stays')
  assert.ok(drafts.has('c'), 'a gone draft waits for Save as new note')
})

/** A request that answers when told to, counting the calls. */
function deferredRequests() {
  const calls: { method: string; input: Record<string, string | null> }[] = []
  const answers: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = []
  const request = (method: string, input: Record<string, string | null>): Promise<unknown> => {
    calls.push({ method, input })
    return new Promise((resolve, reject) => answers.push({ resolve, reject }))
  }
  return { calls, answers, request }
}

test('Save as new note runs once per note: a double click sends exactly one notes.add', async () => {
  const drafts = createDrafts()
  const gone = drafts.keepGone('a', 'mine')
  const { calls, answers, request } = deferredRequests()
  const first = retryDraft(drafts, gone, () => null, request)
  assert.ok(drafts.busy('a'), 'the buttons show as unavailable while it runs')
  const second = await retryDraft(drafts, gone, () => null, request)
  assert.deepEqual(second, { kind: 'busy' })
  assert.equal(calls.length, 1)
  answers[0].resolve(note('new', 'mine'))
  const done = await first
  assert.equal(done.kind, 'added')
  assert.equal(calls.length, 1)
  assert.ok(!drafts.busy('a'))
  assert.ok(!drafts.has('a'), 'the draft that made its note is not offered again')
  assert.equal(drafts.banner(null), null)
})

test('typing during Save as new note does not make a second note: the add is honoured by id and the newer text follows on the new note', async () => {
  const drafts = createDrafts()
  const gone = drafts.keepGone('a', 'mine')
  const { calls, answers, request } = deferredRequests()
  let live: string | null = 'mine'
  const running = retryDraft(drafts, gone, () => live, request)
  // Typing: the editor's save of a gone note keeps the text for Save as new note, which bumps the save number.
  live = 'mine, more'
  assert.equal(savePlan(undefined, live, drafts.get('a')?.text), 'gone')
  drafts.keepGone('a', live)
  assert.deepEqual(await retryDraft(drafts, drafts.get('a')!, () => live, request), { kind: 'busy' })
  answers[0].resolve(note('new', 'mine'))
  const done = await running
  assert.deepEqual(done, { kind: 'added', note: note('new', 'mine'), follow: 'mine, more' })
  assert.equal(calls.length, 1)
  assert.ok(!drafts.has('a'), 'no draft left to offer Save as new note again')

  // The editor closed while the add ran: the newer text is in the draft, and still follows.
  const other = createDrafts()
  const kept = other.keepGone('b', 'one')
  const second = deferredRequests()
  const closed = retryDraft(other, kept, () => null, second.request)
  other.keepGone('b', 'one two')
  second.answers[0].resolve(note('nb', 'one'))
  assert.deepEqual(await closed, { kind: 'added', note: note('nb', 'one'), follow: 'one two' })
  assert.ok(!other.has('b'))
})

test('Retry: a failure keeps the draft and frees the button; an update overtaken by a newer save is left to it', async () => {
  const drafts = createDrafts()
  drafts.failed('a', drafts.begin('a'), 'T1', fail())
  const failing = deferredRequests()
  const run = retryDraft(drafts, drafts.get('a')!, () => 'T2', failing.request)
  assert.deepEqual(failing.calls, [{ method: 'notes.update', input: { id: 'a', body: 'T2' } }])
  failing.answers[0].reject(fail('still full'))
  const failed = await run
  assert.equal(failed.kind, 'failed')
  assert.equal(failed.kind === 'failed' ? failed.draft?.text : null, 'T2')
  assert.ok(!drafts.busy('a'))

  const overtaken = deferredRequests()
  const again = retryDraft(drafts, drafts.get('a')!, () => null, overtaken.request)
  drafts.begin('a')
  overtaken.answers[0].resolve(note('a', 'T2'))
  assert.deepEqual(await again, { kind: 'stale' })
  const ok = deferredRequests()
  drafts.failed('a', drafts.begin('a'), 'T3', fail())
  const works = retryDraft(drafts, drafts.get('a')!, () => null, ok.request)
  ok.answers[0].resolve(note('a', 'T3'))
  assert.deepEqual(await works, { kind: 'updated', note: note('a', 'T3') })
  assert.ok(!drafts.has('a'))
})

test('banner focus: a rewrite while it holds focus moves it to the same button, else back to the pane', () => {
  const retryBanner = alertHtml({ draft: failedSave('a', 'x', fail()), here: true, others: 0 })
  const goneBanner = alertHtml({ draft: goneDraft('a', 'x'), here: true, others: 0 })
  assert.equal(alertFocus('retry', goneBanner), 'retry', 'Retry became Save as new note: the same button')
  assert.equal(alertFocus('discard', retryBanner), 'discard')
  assert.equal(alertFocus('retry', ''), null, 'the banner went: back to the pane')
  assert.equal(alertFocus(null, retryBanner), null, 'focus was on its text')
  assert.equal(alertFocus('undo', retryBanner), null)
  assert.equal(retryFailedStatus(retryBanner, retryBanner), 'Retry failed.', 'a banner that reads the same says so through the status line')
  assert.equal(retryFailedStatus(retryBanner, goneBanner), null, 'a banner that changed is read out itself')
})

test('what a kept draft survives: another note shown, a new note, going back to the list', () => {
  const drafts = createDrafts()
  drafts.failed('a', drafts.begin('a'), 'unsaved', fail())
  const created = note('new', '')
  const list = drafts.apply([created, note('a', 'old')])
  assert.deepEqual(list.map((n) => n.body), ['', 'unsaved'], 'New adds a note; the draft stays on its own')
  for (const open of ['new', 'b', null]) assert.equal(drafts.banner(open)?.draft.text, 'unsaved', `the banner stays while ${open ?? 'the list'} is open`)
  assert.equal(drafts.banner('a')?.here, true)
})

test('a note that is gone keeps its text for Save as new note, and stays gone', () => {
  const drafts = createDrafts()
  const stale = drafts.begin('a')
  const gone = drafts.keepGone('a', 'mine')
  assert.deepEqual([gone.gone, gone.text, gone.error], [true, 'mine', 'This note was deleted elsewhere.'])
  assert.equal(drafts.failed('a', stale, 'older', fail('no note with id a')), null, 'an older save answering later does not replace it')
  assert.deepEqual(drafts.apply([note('b', 'x')]).map((n) => n.body), ['x'])
  assert.equal(drafts.apply([note('a', 'stored')])[0].body, 'stored', 'a gone draft is not laid over a note')
  const again = drafts.failed('a', drafts.begin('a'), 'mine, longer', fail('One notes item is too big'))
  assert.ok(again?.gone, 'its Save as new note failing for another reason leaves it gone')
  assert.equal(again?.error, 'One notes item is too big')
  assert.ok(failedSave('a', 'mine', fail('no note with id a')).gone, 'the worker saying the note is gone is the same')
  assert.deepEqual(retryRequest(gone, null), { method: 'notes.add', input: { body: 'mine', source: null }, text: 'mine' })
  assert.deepEqual(afterFailure(gone, 'a', null, true, true), { reopen: false, focus: false })
})

test('save plan: unchanged text is not sent, a gone note keeps the text, a kept draft is sent again only when the text changed', () => {
  assert.equal(savePlan('same', 'same', undefined), 'skip')
  assert.equal(savePlan('old', 'new', undefined), 'send')
  assert.equal(savePlan('new', 'new', 'new'), 'skip', 'the text that failed is not sent again: Retry sends it')
  assert.equal(savePlan('new', 'newer', 'new'), 'send')
  assert.equal(savePlan('stored', 'stored', 'draft'), 'send', 'back to the stored text while a draft is kept: send it so the draft clears')
  assert.equal(savePlan(undefined, 'text', undefined), 'gone')
  assert.equal(savePlan(undefined, 'text', 'text'), 'skip')
  assert.equal(savePlan(undefined, 'more text', 'text'), 'gone')
  assert.equal(savePlan(undefined, ' \n', undefined), 'forget')
})

test('Retry sends the live editor text when its note is open, else the draft; a failed Retry keeps the newer text', () => {
  const drafts = createDrafts()
  drafts.failed('a', drafts.begin('a'), 'T1', fail())
  const draft = drafts.get('a')!
  assert.deepEqual(retryRequest(draft, { id: 'a', text: 'T2' }), { method: 'notes.update', input: { id: 'a', body: 'T2' }, text: 'T2' })
  assert.deepEqual(retryRequest(draft, { id: 'b', text: 'other' }), { method: 'notes.update', input: { id: 'a', body: 'T1' }, text: 'T1' })
  assert.deepEqual(retryRequest(draft, null), { method: 'notes.update', input: { id: 'a', body: 'T1' }, text: 'T1' })

  const retry = drafts.begin('a')
  drafts.failed('a', retry, retryRequest(draft, { id: 'a', text: 'T2' }).text, fail('still full'))
  assert.equal(drafts.get('a')?.text, 'T2', 'the failed Retry keeps T2, not T1')
  assert.equal(drafts.get('a')?.error, 'still full')
})

test('a late failure reopens the editor on its note without focus, unless focus is already in the pane', () => {
  const draft = failedSave('a', 'x', fail())
  assert.deepEqual(afterFailure(draft, 'a', null, false, true), { reopen: true, focus: false })
  assert.deepEqual(afterFailure(draft, 'a', null, true, true), { reopen: true, focus: true })
  assert.deepEqual(afterFailure(draft, 'a', 'a', true, true), { reopen: false, focus: false }, 'already open')
  assert.deepEqual(afterFailure(draft, 'a', 'b', true, true), { reopen: false, focus: false }, 'another note is being edited')
  assert.deepEqual(afterFailure(draft, 'b', null, true, true), { reopen: false, focus: false }, 'another note is shown')
  assert.deepEqual(afterFailure(draft, null, null, true, true), { reopen: false, focus: false }, 'the list is shown')
})

test('a failed checkbox tick (or Retry) keeps the draft and shows the banner, but never opens the markdown editor', () => {
  const draft = failedSave('a', '- [x] done', fail())
  assert.deepEqual(afterFailure(draft, 'a', null, true, false), { reopen: false, focus: false })
  assert.deepEqual(afterFailure(draft, 'a', null, false, false), { reopen: false, focus: false })
})

test('the banner holds the escaped error, Retry and Discard, what is kept, and how many others wait', () => {
  const draft = failedSave('a', '# Plan <b>', fail('<b>too big</b>'))
  const html = alertHtml({ draft, here: true, others: 0 })
  assert.ok(!html.includes('<b>'))
  assert.match(html, /&lt;b&gt;too big/)
  assert.match(html, /Your text is kept here\./)
  assert.match(html, /<button type="button" data-note-action="retry">Retry<\/button>/)
  assert.match(html, /<button type="button" data-note-action="discard">Discard<\/button>/)
  assert.ok(!/other note/.test(html))

  const elsewhere = alertHtml({ draft, here: false, others: 2 })
  assert.match(elsewhere, /Your text of “Plan &lt;b&gt;” is kept\./)
  assert.match(elsewhere, /2 other notes also have unsaved text\./)
  assert.match(alertHtml({ draft, here: true, others: 1 }), /1 other note also has unsaved text\./)

  const gone = alertHtml({ draft: goneDraft('a', 'mine'), here: true, others: 0 })
  assert.match(gone, /Save it as a new note\?/)
  assert.match(gone, /data-note-action="retry">Save as new note<\/button>/)
})

test('the alert region is only rewritten when it changed, so repeated failures are not read out again', () => {
  const first = alertHtml({ draft: failedSave('a', 'one', fail()), here: true, others: 0 })
  const again = alertHtml({ draft: failedSave('a', 'one more word', fail()), here: true, others: 0 })
  assert.equal(alertUpdate('', first), first, 'the first failure is shown')
  assert.equal(alertUpdate(first, again), null, 'the same error and state on the next failing save: left alone')
  const other = alertHtml({ draft: failedSave('a', 'x', fail('another error')), here: true, others: 0 })
  assert.equal(alertUpdate(first, other), other, 'a different error is shown')
  const more = alertHtml({ draft: failedSave('a', 'x', fail()), here: true, others: 1 })
  assert.equal(alertUpdate(first, more), more, 'another note\'s draft changes it')
  assert.equal(alertUpdate(first, ''), '', 'cleared when the drafts are gone')
  assert.equal(alertUpdate('', ''), null)
})

test('the size line is silent until 90%, then counts, then says the limit is reached, then that a note is over it', () => {
  assert.equal(limitOf('short note').level, 'ok')
  assert.equal(limitOf('short note').message, '')
  const near = limitOf('a'.repeat(NOTE_BYTES * 0.95))
  assert.equal(near.level, 'near')
  assert.match(near.message, /228 KB of 240 KB/)
  assert.equal(limitOf('a'.repeat(NOTE_BYTES * 0.9)).level, 'near', '90% is the first step')
  assert.equal(limitOf('a'.repeat(NOTE_BYTES * 0.9 - 1)).level, 'ok')
  const full = limitOf('a'.repeat(NOTE_BYTES))
  assert.equal(full.level, 'full')
  assert.match(full.message, /240 KB/)
  assert.match(limitOf('a', true).message, /cut to fit/)
  assert.equal(limitOf('\u6f22'.repeat(NOTE_BYTES / 3)).level, 'full', 'multi-byte text hits it by bytes')
  const over = limitOf('a'.repeat(NOTE_BYTES + 5000))
  assert.equal(over.level, 'over', 'a note opened over the limit says so')
  assert.match(over.message, /245 KB, over the 240 KB limit\. It can only get shorter\./)
})

test('the live region announces when the size crosses 90% or 100%, not at every KB', () => {
  const heard: string[] = []
  let level: Level = 'ok'
  for (let kb = 100; kb <= 240; kb++) {
    const now = limitOf('a'.repeat(kb * 1000))
    const said = announcement(level, now)
    level = now.level
    if (said !== null) heard.push(`${kb}: ${said}`)
  }
  assert.equal(heard.length, 2, 'two announcements over 141 steps')
  assert.match(heard[0], /^216: 216 KB of 240 KB used/)
  assert.match(heard[1], /^240: Note limit reached/)
  assert.equal(announcement('full', limitOf('a'.repeat(NOTE_BYTES - 5000))), '235 KB of 240 KB used in this note.', 'back under the limit is told once')
  assert.equal(announcement('near', limitOf('a'.repeat(1000))), '', 'back to quiet clears the region, which says nothing')
  assert.equal(announcement('ok', limitOf('a'.repeat(1000))), null)
  assert.equal(announcement('ok', limitOf('a', true)), limitOf('a', true).message, 'a paste cut to fit is told')
})

test('a paste or file over the cap is refused with a sentence; one at the cap is not', () => {
  assert.equal(tooBig('a'.repeat(NOTE_BYTES)), null)
  assert.match(tooBig('\u6f22'.repeat(NOTE_BYTES / 3 + 1)) ?? '', /^Too big for a note: it is over the 240 KB limit\.$/)
  assert.equal(tooBig('# short'), null)
})

test('input: the limit is applied to typing and pastes, and to an IME composition only when it ends', () => {
  const full = 'a'.repeat(NOTE_BYTES - 2)
  const typed = inputStep(full, `${full}b`, false)
  assert.deepEqual([typed.cut, typed.patch, typed.prev, typed.save], [false, null, `${full}b`, true])

  const pasted = `${full}\u6f22字`
  const cut = inputStep(full, pasted, false)
  assert.ok(cut.cut && cut.save)
  assert.equal(cut.prev, full, 'the 3-byte characters do not fit in 2 bytes')
  assert.deepEqual(cut.patch, { start: full.length, end: pasted.length, text: '' })
  assert.equal(cut.caret, full.length)

  // Composing: the text is not final. Nothing is cut, saved or remembered, so the old text stays the one to compare with.
  const composing = inputStep(full, pasted, true)
  assert.deepEqual([composing.cut, composing.patch, composing.prev, composing.save], [false, null, full, false])
  // The composition ends: the same text is judged against the text from before it.
  const ended = inputStep(composing.prev, pasted, false)
  assert.deepEqual([ended.cut, ended.prev], [true, full])
  const compound = inputStep(full, `${full}ab\u6f22`, false)
  assert.equal(compound.prev, `${full}ab`, 'part of a composition that fits is kept')

  const over = 'a'.repeat(NOTE_BYTES + 50)
  assert.ok(inputStep(over, `${over}b`, false).cut, 'a note over the limit takes nothing more')
  assert.equal(inputStep(over, over.slice(0, -1), false).cut, false, 'and may shrink')
})

test('a cut is one small replacement of the text past the limit, so everything else is left as the editor has it', () => {
  const cases: Array<[string, string]> = [
    ['abcdef', 'abcXYZdef'],
    ['abcdef', 'abc'],
    ['abc', 'abcdef'],
    ['same', 'same'],
    ['aaaa', 'aaaaa'],
    ['\u{1F600}x', '\u{1F601}x']
  ]
  for (const [from, to] of cases) {
    const { start, end, text } = patchBetween(from, to)
    assert.equal(from.slice(0, start) + text + from.slice(end), to, `${from} -> ${to}`)
  }
  assert.deepEqual(patchBetween('abcdef', 'abcXYZdef'), { start: 3, end: 3, text: 'XYZ' })
  const pasted = `${'a'.repeat(NOTE_BYTES - 3)}${'\u6f22'.repeat(100)}`
  const step = inputStep('a'.repeat(NOTE_BYTES - 3), pasted, false)
  const { start, end, text } = step.patch!
  assert.equal(pasted.slice(0, start) + text + pasted.slice(end), step.prev)
  assert.equal(noteBytes(step.prev), NOTE_BYTES)
})

test('a11y wiring: the banner region is role=alert and is only rewritten on a change; the size line is a polite status', async () => {
  const html = await readFile('src/ui/panel.html', 'utf8')
  assert.match(html, /<div id="notes-alert" class="notes-alert" role="alert" hidden><\/div>/)
  const pane = await readFile('src/ui/notes.ts', 'utf8')
  assert.match(pane, /element\('notes-alert'\)/)
  assert.match(pane, /setAttribute\('role', 'status'\)/)
  assert.match(pane, /setAttribute\('aria-live', 'polite'\)/)
  assert.match(pane, /setAttribute\('aria-hidden', 'true'\)/, 'the visible size line is not read as well as the live one')
  assert.match(pane, /alertUpdate\(shownAlert, /)
  assert.match(pane, /announcement\(editing\.level, /)
  assert.ok(!/alert\.innerHTML = draft/.test(pane), 'the region is not rewritten by every failed save')
  assert.ok(!/void run\(orca\.plugin\.request\('notes\.update', \{ id, body: area/.test(pane), 'the editor save no longer toasts then reloads')
})

test('wiring: the pane calls the draft, save, retry, discard and input functions that are tested here', async () => {
  const pane = await readFile('src/ui/notes.ts', 'utf8')
  for (const call of [
    /createDrafts\(\)/,
    /savePlan\(/,
    /drafts\.begin\(/,
    /drafts\.saved\(/,
    /drafts\.failed\(/,
    /drafts\.keepGone\(/,
    /drafts\.take\(/,
    /drafts\.hold\(note\.id\)/,
    /drafts\.release\(/,
    /drafts\.settle\(/,
    /drafts\.busy\(/,
    /drafts\.banner\(/,
    /drafts\.apply\(/,
    /retryDraft\(/,
    /retryFailedStatus\(/,
    /alertFocus\(/,
    /afterFailure\(/,
    /send\(note\.id, toggleChecklistItem\([^)]*\)\), false\)/,
    /send\(id, text, true\)/,
    /inputStep\(/,
    /case 'discard':/,
    /addEventListener\('compositionend'/
  ]) {
    assert.match(pane, call)
  }
  assert.ok(!/mustStayOpen|reopensEditor/.test(pane), 'a kept draft no longer holds the editor open')
})

test('title: a failed save keeps the title with the text, and later saves and Retry carry it', async () => {
  const drafts = createDrafts()
  drafts.setTitle('a', 'Mine')
  const draft = drafts.failed('a', drafts.begin('a'), 'body', fail())!
  assert.equal(draft.title, 'Mine')
  assert.equal(drafts.title('a'), 'Mine', 'still unsaved: the next save includes it')
  assert.equal(drafts.apply([note('a', 'old')])[0].title, 'Mine', 'a reload shows the title asked')
  assert.deepEqual(retryRequest(draft, null).input, { id: 'a', body: 'body', title: 'Mine' })
  assert.deepEqual(retryRequest({ ...draft, gone: true }, null).input, { body: 'body', source: null, title: 'Mine' })
  assert.ok(drafts.saved('a', drafts.begin('a')))
  assert.equal(drafts.title('a'), undefined)
})

test('title: a late failure of an older title save does not lose it while a newer save runs', () => {
  const drafts = createDrafts()
  drafts.setTitle('a', 'Mine')
  const first = drafts.begin('a')
  const second = drafts.begin('a')
  assert.equal(drafts.failed('a', first, 'x', fail()), null)
  assert.equal(drafts.failed('a', second, 'xy', fail())!.title, 'Mine')
  drafts.take('a')
  assert.equal(drafts.title('a'), undefined, 'Discard drops the title too')
})

test('title: a draft is settled only when its text and its title are stored; a cleared title is the derived one', () => {
  const drafts = createDrafts()
  drafts.setTitle('a', '')
  drafts.failed('a', drafts.begin('a'), '# Head', fail())
  drafts.settle([{ ...note('a', '# Head'), title: 'Old' }])
  assert.ok(drafts.has('a'))
  drafts.settle([{ ...note('a', '# Head'), title: 'Head' }])
  assert.ok(!drafts.has('a'))
  assert.equal(drafts.title('a'), undefined)
})

test('title: a changed title alone is a save; a kept gone note keeps it', () => {
  assert.equal(savePlan('t', 't', undefined), 'skip')
  assert.equal(savePlan('t', 't', undefined, true), 'send')
  assert.equal(savePlan('t', 't', 't', true), 'send')
  assert.equal(savePlan(undefined, '', undefined, true), 'gone')
  const drafts = createDrafts()
  drafts.setTitle('a', 'Mine')
  assert.equal(drafts.keepGone('a', '').title, 'Mine')
  assert.match(alertHtml({ draft: drafts.get('a')!, here: false, others: 0 }), /Mine/)
})

test('title: typed while Save as new note runs, it follows on the new note', async () => {
  const drafts = createDrafts()
  drafts.keepGone('a', 'mine')
  const { request, answers } = deferredRequests()
  const running = retryDraft(drafts, drafts.get('a')!, () => 'mine', request)
  drafts.setTitle('a', 'Named')
  answers[0].resolve(note('new', 'mine'))
  assert.deepEqual(await running, { kind: 'added', note: note('new', 'mine'), follow: null, followTitle: 'Named' })

  // Live title edited while notes.add is in flight before drafts.setTitle has run (debounced input).
  const liveDrafts = createDrafts()
  liveDrafts.keepGone('b', 'mine')
  const liveReq = deferredRequests()
  let liveTitle: string | null = null
  const inFlight = retryDraft(liveDrafts, liveDrafts.get('b')!, () => 'mine', liveReq.request, () => liveTitle)
  liveTitle = 'Typed live'
  liveReq.answers[0].resolve(note('new-b', 'mine'))
  assert.deepEqual(await inFlight, { kind: 'added', note: note('new-b', 'mine'), follow: null, followTitle: 'Typed live' })

  // Untouched empty title (liveTitle returns null, sentTitle is undefined) emits no spurious followTitle.
  const untouched = createDrafts()
  untouched.keepGone('c', 'mine')
  const untouchedReq = deferredRequests()
  const runUntouched = retryDraft(untouched, untouched.get('c')!, () => 'mine', untouchedReq.request, () => null)
  untouchedReq.answers[0].resolve(note('new-c', 'mine'))
  const outcome = await runUntouched
  assert.deepEqual(outcome, { kind: 'added', note: note('new-c', 'mine'), follow: null })
  assert.ok(!('followTitle' in outcome))
})

test('wiring: retry passes liveTitle and syncs editing.sentText on updated outcome', async () => {
  const pane = await readFile('src/ui/notes.ts', 'utf8')
  assert.match(pane, /editing\?\.id === kept\.id && editing\.title\.value !== editing\.sentTitle \? editing\.title\.value : null/)
  const updated = pane.slice(pane.indexOf("case 'updated':"), pane.indexOf("case 'added':"))
  assert.match(updated, /if \(editing\?\.id === outcome\.note\.id\) editing\.sentText = outcome\.note\.body/)
})

test('a save refused for a text written elsewhere keeps both: the banner offers a new note, and keeps offering it', () => {
  const drafts = createDrafts()
  const first = drafts.failed('a', drafts.begin('a'), 'mine', fail('The note was changed elsewhere since you opened it.'))!
  assert.equal(retryRequest(first, { id: 'a', text: 'mine more' }).method, 'notes.add')
  assert.match(alertHtml({ draft: first, here: true, others: 0 }), /Save it as a new note\?.*>Save as new note</)
  const later = drafts.failed('a', drafts.begin('a'), 'mine more', fail())!
  assert.equal(retryRequest(later, null).method, 'notes.add', 'a later failure does not turn it back into an overwrite')
  assert.equal(drafts.apply([note('a', 'theirs')])[0].body, 'mine more', 'the kept text still shows on its note')
})

test('a read shows a text that was sent and is not answered yet, until a read that started after the answer', () => {
  const sent = createSentTexts()
  const stored = [note('a', 'older'), note('b', 'other')]
  assert.equal(sent.apply(stored, 1), stored, 'nothing sent: the stored notes')
  sent.sent('a', { body: 'newest', title: undefined })
  const shown = sent.apply(stored, 1)
  assert.deepEqual(shown.map((n) => n.body), ['newest', 'other'])
  assert.equal(shown[1], stored[1])
  assert.ok(sent.waits('a'))
  sent.answered('a', 2)
  assert.ok(!sent.waits('a'))
  assert.equal(sent.apply(stored, 2)[0].body, 'newest', 'this read may have started before the write')
  assert.equal(sent.apply(stored, 3), stored, 'this one saw it: what is stored shows, newer text from elsewhere too')
  assert.equal(sent.apply(stored, 1), stored, 'and it is over')
  sent.answered('a', 4)
  assert.equal(sent.apply(stored, 4), stored, 'an answer with nothing waiting is no text')
})

test('a title sent alone keeps the text sent before it; a note dropped or gone from the store is not brought back', () => {
  const sent = createSentTexts()
  sent.sent('a', { body: 'newest', title: undefined })
  sent.sent('a', { body: undefined, title: 'Named' })
  assert.deepEqual(sent.apply([note('a', 'older')], 1).map((n) => [n.body, n.title]), [['newest', 'Named']])
  sent.sent('b', { body: undefined, title: 'Named' })
  assert.equal(sent.apply([note('b', 'newer, from elsewhere')], 1)[0].body, 'newer, from elsewhere', 'the worker keeps that text')
  assert.deepEqual(sent.apply([], 1), [])
  sent.drop('a')
  const stored = [note('a', 'older')]
  assert.equal(sent.apply(stored, 1)[0], stored[0])
})

test('a title-only save does not resurrect an already-answered body over a newer remote body', () => {
  const sent = createSentTexts()
  sent.sent('a', { body: 'B1', title: undefined })
  sent.answered('a', 2)
  assert.equal(sent.apply([note('a', 'B1')], 2)[0].body, 'B1', 'retained for read <= answered')
  assert.ok(!sent.waits('a'))
  sent.sent('a', { body: undefined, title: 'T2' })
  assert.ok(sent.waits('a'))
  const stale = sent.apply([note('a', 'B0')], 2)[0]
  assert.deepEqual([stale.body, stale.title], ['B1', 'T2'], 'older in-flight read still sees B1 and T2')
  const fresh = sent.apply([note('a', 'B2')], 3)[0]
  assert.deepEqual([fresh.body, fresh.title], ['B2', 'T2'], 'read > body.answered expires body while keeping pending title')
})

test('CTRL-08: discard during in-flight Save as new note (notes.add) returns stale instead of added', async () => {
  const drafts = createDrafts()
  const gone = drafts.keepGone('a', 'unsaved')
  const { answers, request } = deferredRequests()
  const pending = retryDraft(drafts, gone, () => null, request)
  assert.ok(drafts.busy('a'))
  // Draft discarded/taken while notes.add is in flight.
  drafts.take('a')
  assert.ok(!drafts.has('a'))
  answers[0].resolve(note('new-a', 'unsaved'))
  assert.deepEqual(await pending, { kind: 'stale' })
  assert.ok(!drafts.busy('a'))
  assert.ok(!drafts.has('a'))
})
