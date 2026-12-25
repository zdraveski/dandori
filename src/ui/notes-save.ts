// What a failed note save does, and what the size limit shows. No DOM here: the pane calls these and paints the result.
import { acceptEdit, NOTE_BYTES, noteBytes, textMark, titleOf, updateNote, type Note } from '../notes'
import { esc } from './html'

/**
 * A note's text that could not be saved: kept in memory (closing or reloading the panel loses it) until a save works or it is discarded.
 * `conflict`: the stored text was written elsewhere since, so this one can only become a new note.
 */
export type Draft = { id: string; text: string; error: string; gone: boolean; title?: string; conflict?: true }

/** A save refused: the draft to keep. `gone` when the note no longer exists (removed elsewhere), so only a new note can hold the text. */
export function failedSave(id: string, text: string, error: unknown): Draft {
  const message = error instanceof Error && error.message ? error.message : 'The note could not be saved.'
  return { id, text, error: message, gone: /no note with id/i.test(message), ...(/changed elsewhere/i.test(message) && { conflict: true as const }) }
}

/** The text of a note that was deleted while it was open (a reload dropped it): kept for Save as new note. */
export const goneDraft = (id: string, text: string): Draft => ({ id, text, error: 'This note was deleted elsewhere.', gone: true })

/** What the banner shows: one draft (the open note's, else the oldest), whether it is the open note's, and how many others wait. */
export type Banner = { draft: Draft; here: boolean; others: number }

/**
 * The drafts of failed saves, by note id, in memory only. Each save of a note is numbered: only the newest save of a note
 * may keep or clear its draft, so a late answer to an older one (a failure after a newer save worked, a Retry that
 * overtook typing) never puts older text back.
 */
export type Drafts = {
  has(id: string): boolean
  get(id: string): Draft | undefined
  /** A title asked for ('' = back to the derived one): every save carries it until one that has it works. */
  setTitle(id: string, title: string): void
  title(id: string): string | undefined
  /** A save of the note starts: its number. */
  begin(id: string): number
  /** The save numbered `attempt` worked: its note's draft is cleared. False when a newer save of the note started since (it decides). */
  saved(id: string, attempt: number): boolean
  /** The save numbered `attempt` failed: the draft kept, or null when a newer save of the note started since. */
  failed(id: string, attempt: number, text: string, error: unknown): Draft | null
  /** The note is gone: keeps the text for Save as new note, replacing any older answer still to come. */
  keepGone(id: string, text: string): Draft
  /** Removes only this note's draft (Discard, or the note deleted for good once its Undo passed); an answer still to come is ignored. */
  take(id: string): Draft | undefined
  /**
   * The note is deleted and waits for its Undo: its draft is kept out of the banner, and the answer to a save still to
   * come (the editor's text, sent as it closed) still decides it, so Undo shows the newest text.
   */
  hold(id: string): void
  /** Whether the note waits for its Undo. */
  isHeld(id: string): boolean
  /** Undo: the note's draft, as the answers left it, shows again. */
  release(id: string): void
  /** The stored notes were read: a draft whose text is already stored is dropped (nothing is left to send). */
  settle(stored: Note[]): void
  /** Whether a Retry or Save as new note of the note runs now: until it answers no other one starts. */
  busy(id: string): boolean
  /** A Retry or Save as new note of the note starts: false when one already runs. */
  lock(id: string): boolean
  unlock(id: string): void
  banner(openId: string | null): Banner | null
  /** The notes with each draft's text on its note, so a reload never shows the older stored body. */
  apply(notes: Note[]): Note[]
}

export function createDrafts(): Drafts {
  const kept = new Map<string, Draft>()
  const newest = new Map<string, number>()
  const held = new Set<string>()
  const running = new Set<string>()
  const titles = new Map<string, string>()
  const titled = (draft: Draft): Draft => {
    const title = titles.get(draft.id)
    return title === undefined ? draft : { ...draft, title }
  }
  const next = (id: string): number => {
    const n = (newest.get(id) ?? 0) + 1
    newest.set(id, n)
    return n
  }
  return {
    has: (id) => kept.has(id),
    get: (id) => kept.get(id),
    setTitle(id, title) {
      titles.set(id, title)
      const draft = kept.get(id)
      if (draft) kept.set(id, { ...draft, title })
    },
    title: (id) => titles.get(id),
    begin: next,
    saved(id, attempt) {
      if (newest.get(id) !== attempt) return false
      kept.delete(id)
      titles.delete(id)
      return true
    },
    failed(id, attempt, text, error) {
      if (newest.get(id) !== attempt) return null
      const draft = failedSave(id, text, error)
      // A note already gone stays gone: its Retry is a new note, whatever the new error says.
      // A conflict stays one too, so a later failure never turns its Retry into an overwrite.
      const stored: Draft = { ...titled(draft), gone: draft.gone || kept.get(id)?.gone === true, ...(kept.get(id)?.conflict && { conflict: true }) }
      kept.set(id, stored)
      return stored
    },
    keepGone(id, text) {
      next(id)
      const draft = titled(goneDraft(id, text))
      kept.set(id, draft)
      return draft
    },
    take(id) {
      next(id)
      held.delete(id)
      const draft = kept.get(id)
      kept.delete(id)
      titles.delete(id)
      return draft
    },
    hold(id) {
      held.add(id)
    },
    isHeld: (id) => held.has(id),
    release(id) {
      held.delete(id)
    },
    settle(stored) {
      for (const n of stored) {
        const draft = kept.get(n.id)
        if (!draft || draft.gone || draft.text !== n.body) continue
        if (draft.title !== undefined && updateNote(n, { title: draft.title }, n.updatedAt).title !== n.title) continue
        kept.delete(n.id)
        titles.delete(n.id)
      }
    },
    busy: (id) => running.has(id),
    lock(id) {
      if (running.has(id)) return false
      running.add(id)
      return true
    },
    unlock(id) {
      running.delete(id)
    },
    banner(openId) {
      const shown = [...kept.values()].filter((d) => !held.has(d.id))
      const draft = shown.find((d) => d.id === openId) ?? shown[0]
      return draft ? { draft, here: draft.id === openId, others: shown.length - 1 } : null
    },
    apply(notes) {
      if (!kept.size) return notes
      return notes.map((n) => {
        const draft = kept.get(n.id)
        return draft && !draft.gone ? updateNote(n, { body: draft.text, title: draft.title }, n.updatedAt) : n
      })
    }
  }
}

/**
 * The texts and titles sent and not yet answered, by note, in memory only: a read that lands meanwhile may have been made
 * before the write, so they are laid over it. An answered one is kept until a read that started after its answer (reads
 * are numbered, as for `heldPins`). A save that fails is a draft instead.
 */
export type SentTexts = {
  /** A save of the note went out; an undefined body or title was not in it, and what was sent of it before still counts. */
  sent(id: string, what: { body: string | undefined; title: string | undefined }): void
  /** Its newest save worked, when `reads` reads had started. */
  answered(id: string, reads: number): void
  /** Whether a save of the note has yet to be answered. */
  waits(id: string): boolean
  /** The save failed, or the note or its text was let go. */
  drop(id: string): void
  /** The notes that read number `read` found, with what it may have missed; notes gone from the store stay gone. */
  apply(notes: Note[], read: number): Note[]
}

type SentField = { value: string; answered?: number }

export function createSentTexts(): SentTexts {
  const texts = new Map<string, { body?: SentField; title?: SentField }>()
  return {
    sent(id, { body, title }) {
      const before = texts.get(id)
      const next: { body?: SentField; title?: SentField } = {
        ...(body !== undefined ? { body: { value: body } } : before?.body ? { body: before.body } : {}),
        ...(title !== undefined ? { title: { value: title } } : before?.title ? { title: before.title } : {})
      }
      if (next.body || next.title) texts.set(id, next)
    },
    answered(id, reads) {
      const text = texts.get(id)
      if (!text) return
      const body = text.body && text.body.answered === undefined ? { ...text.body, answered: reads } : text.body
      const title = text.title && text.title.answered === undefined ? { ...text.title, answered: reads } : text.title
      texts.set(id, { ...(body && { body }), ...(title && { title }) })
    },
    waits(id) {
      const text = texts.get(id)
      return Boolean(text && ((text.body && text.body.answered === undefined) || (text.title && text.title.answered === undefined)))
    },
    drop: (id) => void texts.delete(id),
    apply(notes, read) {
      for (const [id, text] of texts) {
        const body = text.body && !(text.body.answered !== undefined && read > text.body.answered) ? text.body : undefined
        const title = text.title && !(text.title.answered !== undefined && read > text.title.answered) ? text.title : undefined
        if (!body && !title) texts.delete(id)
        else if (body !== text.body || title !== text.title) texts.set(id, { ...(body && { body }), ...(title && { title }) })
      }
      if (!texts.size) return notes
      return notes.map((n) => {
        const text = texts.get(n.id)
        return text ? updateNote(n, { body: text.body?.value, title: text.title?.value }, n.updatedAt) : n
      })
    }
  }
}

export type SavePlan = 'skip' | 'send' | 'gone' | 'forget'

/**
 * What saving the editor's `text` does. `stored` is the note's text as the pane has it (undefined: the note is gone from
 * the list) and `draft` the text of its kept draft, if any. Text that is what is stored, or what already failed, is not
 * sent again (Retry sends that); a note that is gone keeps the text for Save as new note, unless there is none.
 * `titleChanged`: the title field differs from what was last sent, which is a save by itself.
 */
export function savePlan(stored: string | undefined, text: string, draft: string | undefined, titleChanged = false): SavePlan {
  if (!titleChanged && (draft !== undefined ? text === draft : text === stored)) return 'skip'
  if (stored !== undefined) return 'send'
  return titleChanged || text.trim() ? 'gone' : 'forget'
}

/** Retry: the request that saves the banner's draft again, with the text of the editor when it is open on that note, else the draft's. */
export function retryRequest(
  draft: Draft,
  live: { id: string; text: string } | null
): { method: 'notes.update' | 'notes.add'; input: Record<string, string | null>; text: string } {
  const text = live && live.id === draft.id ? live.text : draft.text
  const title: Record<string, string> = draft.title === undefined ? {} : { title: draft.title }
  return draft.gone || draft.conflict
    ? { method: 'notes.add', input: { body: text, source: null, ...title }, text }
    : { method: 'notes.update', input: { id: draft.id, body: text, ...title }, text }
}

export type RetryOutcome =
  /** A Retry or Save as new note of the note already runs: nothing was sent. */
  | { kind: 'busy' }
  /** It failed: the draft kept, or null when a newer save of the note decides. */
  | { kind: 'failed'; draft: Draft | null }
  /** The update worked, but a newer save of the note began meanwhile: it decides. */
  | { kind: 'stale' }
  | { kind: 'updated'; note: Note }
  /** The new note was made; `follow` is newer text (typed while it ran) to save on it, else null; `followTitle` likewise a newer title. */
  | { kind: 'added'; note: Note; follow: string | null; followTitle?: string }

/**
 * Retry or Save as new note from the banner, one at a time per note: a double click, or a click while one runs, sends
 * nothing more. `live` gives the text of the editor when it is open on the draft's note, else null. A new note, once
 * made, is honoured whatever was typed meanwhile: the draft that made it is cleared (it is not offered again) and the
 * newest text, if newer, follows on the new note.
 */
export async function retryDraft(
  drafts: Drafts,
  kept: Draft,
  live: () => string | null,
  request: (method: 'notes.update' | 'notes.add', input: Record<string, string | null>) => Promise<unknown>,
  liveTitle?: () => string | null
): Promise<RetryOutcome> {
  if (!drafts.lock(kept.id)) return { kind: 'busy' }
  try {
    const now = live()
    const sentTitle = drafts.title(kept.id) ?? kept.title
    const { method, input, text } = retryRequest({ ...kept, title: sentTitle }, now === null ? null : { id: kept.id, text: now })
    const attempt = drafts.begin(kept.id)
    let note: Note
    try {
      note = (await request(method, input)) as Note
    } catch (error) {
      return { kind: 'failed', draft: drafts.failed(kept.id, attempt, text, error) }
    }
    if (method === 'notes.add') {
      if (!drafts.has(kept.id)) return { kind: 'stale' }
      const newest = live() ?? drafts.get(kept.id)?.text ?? text
      const title = liveTitle?.() ?? drafts.title(kept.id)
      drafts.take(kept.id)
      const follow = newest !== text && newest.trim() ? newest : null
      return { kind: 'added', note, follow, ...(title !== undefined && title !== sentTitle && { followTitle: title }) }
    }
    return drafts.saved(kept.id, attempt) ? { kind: 'updated', note } : { kind: 'stale' }
  } finally {
    drafts.unlock(kept.id)
  }
}

/**
 * What the pane does with its editor when a save fails: reopen it on the kept text only if the save came from the editor
 * (a checkbox tick or a Retry does not open the markdown) and its note is shown without one, and take focus only if
 * focus is already in the pane.
 */
export function afterFailure(
  draft: Draft,
  shownId: string | null,
  editingId: string | null,
  focusInPane: boolean,
  fromEditor: boolean
): { reopen: boolean; focus: boolean } {
  const reopen = fromEditor && !draft.gone && editingId === null && shownId === draft.id
  return { reopen, focus: reopen && focusInPane }
}

/** The banner is rewritten while it holds focus: the button to focus in its new html (the one with the same action), else null for the pane. */
export const alertFocus = (action: string | null, next: string): string | null =>
  action !== null && next.includes(`data-note-action="${action}"`) ? action : null

/** A failed Retry whose banner reads as before (an alert region is not read again): what the status line says, else null. */
export const retryFailedStatus = (before: string, after: string): string | null => (before === after ? 'Retry failed.' : null)

/** The persistent banner (the pane's `role="alert"` region holds it): the error, what is kept, Retry and Discard. */
export function alertHtml({ draft, here, others }: Banner): string {
  const which = here ? '' : ` of “${draft.title?.trim() || titleOf(draft.text)}”`
  const asNew = draft.gone || draft.conflict === true
  const kept = `Your text${which} is kept${here ? ' here' : ''}.${asNew ? ' Save it as a new note?' : ''}`
  const more = others ? ` ${others === 1 ? '1 other note also has' : `${others} other notes also have`} unsaved text.` : ''
  const retry = asNew ? 'Save as new note' : 'Retry'
  return `<span class="notes-undo-text">${esc(`${draft.error} ${kept}${more}`)}</span><button type="button" data-note-action="retry">${retry}</button><button type="button" data-note-action="discard">Discard</button>`
}

/** The banner's new html, or null when it reads as it does now: an alert region is only rewritten when it changed, so a screen reader does not read it again. */
export const alertUpdate = (shown: string, next: string): string | null => (shown === next ? null : next)

export type Level = 'ok' | 'near' | 'full' | 'over'
export type Limit = { bytes: number; level: Level; message: string }

const kb = (bytes: number): string => `${Math.round(bytes / 1000)} KB`

/** The size line under the editor: silent until 90% of the limit, then the count, then that nothing more is taken; a note over the limit says it can only get shorter. */
export function limitOf(text: string, cut = false): Limit {
  const bytes = noteBytes(text)
  if (bytes > NOTE_BYTES) return { bytes, level: 'over', message: `This note is ${kb(bytes)}, over the ${kb(NOTE_BYTES)} limit. It can only get shorter.` }
  if (cut || bytes === NOTE_BYTES) return { bytes, level: 'full', message: `Note limit reached: ${kb(NOTE_BYTES)}. ${cut ? 'The text you added was cut to fit.' : 'No more text is taken.'}` }
  if (bytes >= NOTE_BYTES * 0.9) return { bytes, level: 'near', message: `${kb(bytes)} of ${kb(NOTE_BYTES)} used in this note.` }
  return { bytes, level: 'ok', message: '' }
}

/** What the size line's live region says now: the new message when the level changed (90%, 100%, over, back), else null: it stays as it is and a screen reader hears nothing per KB. */
export const announcement = (before: Level, now: Limit): string | null => (before === now.level ? null : now.message)

/** The change from `from` to `to` as one replacement: `from` with `[start, end)` replaced by `text` is `to`. */
export function patchBetween(from: string, to: string): { start: number; end: number; text: string } {
  const most = Math.min(from.length, to.length)
  let head = 0
  while (head < most && from[head] === to[head]) head++
  let tail = 0
  while (tail < most - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++
  return { start: head, end: from.length - tail, text: to.slice(head, to.length - tail) }
}

export type InputStep = {
  /** What to do to the editor's text to cut it to the limit; null when it stays. */
  patch: { start: number; end: number; text: string } | null
  caret: number | null
  /** The text to hold as the one before the next edit. */
  prev: string
  /** Whether to schedule a save. */
  save: boolean
  /** Whether the edit was cut to fit. */
  cut: boolean
}

/**
 * An edit of the editor's text from `prev` to `value`. While an IME composes nothing is judged and nothing is saved:
 * the text is not final, and `prev` stays the text before the composition. The limit is applied when it ends.
 * The cut is a replacement of just the part past the limit: a script change of a textarea's text may drop the
 * browser's undo history, so it is kept as small as it can be.
 */
export function inputStep(prev: string, value: string, composing: boolean): InputStep {
  if (composing) return { patch: null, caret: null, prev, save: false, cut: false }
  const accepted = acceptEdit(prev, value)
  if (!accepted.cut) return { patch: null, caret: null, prev: value, save: true, cut: false }
  return { patch: patchBetween(value, accepted.text), caret: accepted.caret, prev: accepted.text, save: true, cut: true }
}

/** Orca refuses a panel message over 65,536 bytes. A request up to this goes whole; a bigger one sends its body first, in parts of at most `PART_BYTES`. */
const MESSAGE_BYTES = 60_000
const PART_BYTES = 48_000
/** The most texts a save names as the ones its own was typed from. */
const MARKS_MAX = 50

const utf8 = new TextEncoder()
const sizeOf = (text: string): number => utf8.encode(text).length

/** `text` cut into parts of at most `PART_BYTES` each as a message holds them (a quote or a line break takes two), never between the halves of a surrogate pair. */
function partsOf(text: string): string[] {
  const parts: string[] = []
  for (let at = 0; at < text.length; ) {
    let end = Math.min(text.length, at + PART_BYTES)
    for (let size = noteBytes(text.slice(at, end)); size > PART_BYTES; size = noteBytes(text.slice(at, end))) end = at + Math.floor(((end - at) * PART_BYTES) / size)
    if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--
    parts.push(text.slice(at, end))
    at = end
  }
  return parts
}

export type NoteSender = {
  /** A text is about to be typed from `body`, the note's text as the pane shows it: an editor opens on it, or a box is ticked. */
  saw(id: string, body: string): void
  /** `notes.add` or `notes.update`, however big its body. */
  send(method: 'notes.add' | 'notes.update', input: Record<string, unknown>): Promise<unknown>
}

/**
 * The panel's writes of note text. An update names the texts this panel's own was typed from (what it showed and what it
 * sent since the last answer), so the worker can refuse to write over one saved elsewhere. Requests are sent at once, in
 * the order asked, parts included.
 */
export function createNoteSender(request: (method: string, input: Record<string, unknown>) => Promise<unknown>): NoteSender {
  const seen = new Map<string, string[]>()
  const saw = (id: string, body: string): void => {
    const marks = seen.get(id) ?? []
    const mark = textMark(body)
    if (marks.at(-1) !== mark) marks.push(mark)
    // The first is the one known to be stored: a long run of failed saves must not push it out.
    seen.set(id, marks.length > MARKS_MAX ? [marks[0], ...marks.slice(1 - MARKS_MAX)] : marks)
  }
  const whole = (method: string, input: Record<string, unknown>): Promise<unknown> => {
    const { body, ...rest } = input
    if (typeof body !== 'string' || sizeOf(JSON.stringify(input)) <= MESSAGE_BYTES) return request(method, input)
    const upload = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const parts = partsOf(body)
    const sent = parts.map((text, index) => request('notes.part', { upload, index, text }))
    return Promise.all([...sent, request(method, { ...rest, upload, parts: parts.length })]).then((answers) => answers.at(-1))
  }
  return {
    saw,
    send(method, input) {
      const { id, body } = input
      if (method !== 'notes.update' || typeof id !== 'string' || typeof body !== 'string') return whole(method, input)
      const bases = seen.get(id)
      const message = bases ? { ...input, bases: [...bases] } : input
      saw(id, body)
      return whole(method, message).then((answer) => {
        // Stored now: the texts before it are no longer this one's past.
        const stored = (answer as Note | null | undefined)?.body
        const marks = seen.get(id) ?? []
        if (typeof stored === 'string') seen.set(id, marks.slice(Math.max(0, marks.indexOf(textMark(stored)))))
        return answer
      })
    }
  }
}

/** A file or paste too big to become a note: the sentence, else null. */
export const tooBig = (text: string): string | null => {
  const bytes = noteBytes(text)
  return bytes > NOTE_BYTES ? `Too big for a note: it is over the ${kb(NOTE_BYTES)} limit.` : null
}
