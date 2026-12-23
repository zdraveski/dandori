// Where keyboard focus goes as views change (WCAG 2.4.3): into a view that opens, and back to the control that opened it when it closes.
import type { Entry } from './history'

/** What finds a focused control again after a redraw: its id, else its tag and data attributes. */
export type FocusMark = { tag: string; id?: string; action?: string; dataId?: string; value?: string; cls?: string }

/** Classes that tell apart two controls sharing a tag and data attributes (a row's parent chip, a Done-today row, a session chip and the row's title
 *  are all `button[data-action=open][data-id=x]`). Only these are kept in a mark: other classes change with state and would lose the control. */
export const FOCUS_CLASSES: readonly string[] = ['row-kin', 'dn-row', 'session-chip']

/** The one of FOCUS_CLASSES that `classList` holds, if any. */
export const focusClass = (classList: { contains(name: string): boolean }): string | undefined => FOCUS_CLASSES.find((name) => classList.contains(name))

const quote = (value: string): string => `"${value.replace(/["\\]/g, '\\$&')}"`

/** A selector for the control `mark` describes; null when nothing in it survives a redraw. */
export function focusSelector(mark: FocusMark): string | null {
  if (mark.id) return `[id=${quote(mark.id)}]`
  const parts = [
    mark.cls !== undefined && FOCUS_CLASSES.includes(mark.cls) ? `.${mark.cls}` : '',
    mark.action !== undefined ? `[data-action=${quote(mark.action)}]` : '',
    mark.dataId !== undefined ? `[data-id=${quote(mark.dataId)}]` : '',
    mark.value !== undefined ? `[data-value=${quote(mark.value)}]` : ''
  ].join('')
  return parts ? `${mark.tag}${parts}` : null
}

const NAMES: Record<Exclude<Entry['kind'], 'list'>, string> = {
  details: 'To-do details',
  settings: 'Settings',
  projects: 'Projects',
  guide: 'Guide',
  connect: 'Connect a folder',
  report: 'Standup report',
  calendar: 'Calendar'
}

/** The name a screen reader gives the details view or page shown. */
export const viewName = (kind: Exclude<Entry['kind'], 'list'>): string => NAMES[kind]

/** The details view, its scrim and what lies under it, as `showView` sets them. */
export type ViewParts = {
  view: Pick<HTMLElement, 'hidden' | 'setAttribute'>
  scrim: Pick<HTMLElement, 'hidden'> | null
  under: Pick<HTMLElement, 'inert'> | null
}

/**
 * Shows `shown` (a page, or a to-do's details) in the details view and names it, or hides the view for null; the scrim follows.
 * `modal`: the board's drawer is a modal dialog, so what lies under it takes no focus, clicks or screen reader reading while it is open.
 */
export function showView(parts: ViewParts, shown: Exclude<Entry['kind'], 'list'> | null, modal: boolean): void {
  parts.view.hidden = shown === null
  if (parts.scrim) parts.scrim.hidden = shown === null
  parts.view.setAttribute('aria-label', viewName(shown ?? 'details'))
  if (modal && parts.under) parts.under.inert = shown !== null
}

/** A control focus can go to. */
export type Focusable = { focus(options?: FocusOptions): void }

/** What `viewFocus` reads from the page. */
export type FocusPage<E extends Focusable> = {
  /** The focused control; null when focus is on the page itself. */
  active(): E | null
  /** What finds `el` again after a redraw. */
  mark(el: E): FocusMark | null
  /** The first match that is shown and can take focus. */
  shown(selector: string): E | null
  /** True when `el` is in a hidden view. */
  hidden(el: E): boolean
  /** Where a view that opens takes focus: the Guide section's heading, else the page title, else the view itself. */
  opened(section: string | null): E
}

/** The first to-do: a row's title in the list, a card's title button on the board. */
export const FIRST_TODO = '#list .row .title, #board .card .card-open, #board .card'

/**
 * Moves focus with the views (`from`, `to`: `list`, a page, or `details:<id>`). Each call notes where focus is in the view left, runs
 * `redraw` (which shows `to`, and gives the board back when the drawer closes), then puts focus back where it was when `to` was left,
 * else into the view that opened. The list and the pages keep where focus was; a to-do's details open on the details, except on a
 * Back step (`backStep`), which returns to the control left there (a sub-issue's link, going back to its parent).
 */
export function viewFocus<E extends Focusable>(page: FocusPage<E>): (from: string, to: string, section: string | null, redraw: () => void, back?: boolean) => void {
  const origins = new Map<string, FocusMark>()
  return (from, to, section, redraw, backStep = false) => {
    const active = page.active()
    const left = active ? page.mark(active) : null
    redraw()
    if (left) origins.set(from, left)
    const mark = backStep || !to.startsWith('details:') ? origins.get(to) : undefined
    origins.delete(to)
    const selector = mark ? focusSelector(mark) : null
    const back = selector ? page.shown(selector) : null
    if (back) return back.focus()
    if (to === 'list') {
      // The control it came from is gone (a deleted to-do): the first to-do, so focus is not lost.
      const now = page.active()
      if (!now || page.hidden(now)) page.shown(FIRST_TODO)?.focus({ preventScroll: true })
      return
    }
    page.opened(section).focus({ preventScroll: true })
  }
}

/** A focused control as found again after its region is redrawn: the controls that mark matches, and its place among them. */
export type Held = { selector: string; index: number }

/**
 * Notes where the focused control `el` (marked `mark`) is among the shown controls the mark finds (`shown`: all of them, in page order),
 * for `refocus`. Null when it has no mark or is not among them.
 */
export function holdFocus<E>(mark: FocusMark | null, el: E, shown: (selector: string) => readonly E[]): Held | null {
  const selector = mark ? focusSelector(mark) : null
  if (!selector) return null
  const index = shown(selector).indexOf(el)
  return index < 0 ? null : { selector, index }
}

/**
 * The control that takes focus back after a redraw replaced the held one: the one now at its place among those the mark finds (a removed
 * label's neighbour slides into its place; the last one when it was the last). Null when none is left.
 */
export function refocus<E>(held: Held, shown: (selector: string) => readonly E[]): E | null {
  const all = shown(held.selector)
  return all[Math.min(held.index, all.length - 1)] ?? null
}

/** Tried before the list's when the details view or a page is shown, as it covers the list and its boxes: the page's title, else the view. */
export const VIEW_FALLBACKS: readonly string[] = ['#details-view .page-title', '#details-view']

/**
 * Leaves the focused field of `view` before it is redrawn for another to-do or page, so its change and blur events save what was typed to
 * what it was typed for.
 */
export function leaveField(active: { tagName: string; blur(): void } | null, view: { contains(el: never): boolean }): void {
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && view.contains(active as never)) active.blur()
}

/** Whether `target` is the trigger or in the list of the open menu `name`; another menu's trigger is outside it. */
export function inMenu(target: { closest(selector: string): unknown }, name: string): boolean {
  return (target.closest('.menu') as { dataset: { menu?: string } } | null)?.dataset.menu === name
}

/** Where focus goes when a redraw removed the held control and none of its kind is left: the first to-do, else the search box, else the add box. */
export const FOCUS_FALLBACKS: readonly string[] = [FIRST_TODO, '#search', '#add']

/**
 * `refocus`, else the first shown control of `fallbacks` (the caller's own first), else of `FOCUS_FALLBACKS`: a cycled priority can take the
 * whole row out of a filtered list. Null when none of them is shown.
 */
export function refocusOr<E>(held: Held, shown: (selector: string) => readonly E[], fallbacks: readonly string[] = []): E | null {
  const same = refocus(held, shown)
  if (same) return same
  for (const selector of [...fallbacks, ...VIEW_FALLBACKS, ...FOCUS_FALLBACKS]) {
    const first = shown(selector)[0]
    if (first) return first
  }
  return null
}
