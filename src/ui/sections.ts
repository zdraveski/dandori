// The panel's pinned sections under the list: which are folded, and folding them on their own so the list keeps its room.

/** The list's least height while a section could fold instead. */
export const LIST_MIN = 120

/** How long a fold may ease (the .sec-body transition is 220 ms) before the list is measured again without its transitionend. */
export const SETTLE_MS = 300

/** The section to fold so the list keeps LIST_MIN px: the lowest open one; -1 when the list has room or none is open. */
export function foldFor(listHeight: number, open: readonly boolean[]): number {
  return listHeight >= LIST_MIN ? -1 : open.lastIndexOf(true)
}

export type Sections = { isShut: (key: string) => boolean; toggle: (key: string) => void }

/** What startSections needs from the browser; tests pass their own. */
export type SectionsEnv = {
  observeResize: (els: readonly Element[], fn: () => void) => void
  /** Calls `fn` when `el`'s class or hidden changes. */
  observeAttrs: (el: Element, fn: () => void) => void
  frame: (fn: () => void) => void
  later: (fn: () => void, ms: number) => unknown
  cancel: (handle: unknown) => void
}

const browserEnv: SectionsEnv = {
  observeResize(els, fn) {
    const sizes = new ResizeObserver(() => fn())
    for (const el of els) sizes.observe(el)
  },
  observeAttrs: (el, fn) => new MutationObserver(() => fn()).observe(el, { attributes: true, attributeFilter: ['class', 'hidden'] }),
  frame: (fn) => void requestAnimationFrame(() => fn()),
  later: (fn, ms) => setTimeout(fn, ms),
  cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

/**
 * `top`: the to-dos' part of the panel, which overflows once the list is at its least height. `notes`: the Notes pane; opening it
 * (shown, neither collapsed nor empty) folds every section, and a section first showing while it is open starts folded; closing it
 * opens only the ones it folded. A header click folds or opens its own. `redraw` repaints after a change.
 */
export function startSections(
  container: HTMLElement,
  list: HTMLElement,
  top: HTMLElement,
  notes: HTMLElement | null,
  redraw: () => void,
  env: SectionsEnv = browserEnv
): Sections {
  const shut = new Set<string>()
  // Folded because Notes opened: closing Notes opens these, and only these.
  const byNotes = new Set<string>()
  const seen = new Set<string>()
  const keys = (): string[] => [...container.querySelectorAll<HTMLElement>('.sec')].map((s) => s.dataset.key ?? '')
  const notesOpen = (): boolean =>
    !!notes && !notes.hidden && !notes.classList.contains('is-collapsed') && !notes.classList.contains('is-empty')
  const notesFolding = (): boolean => !!notes && notes.classList.contains('is-folding')
  let notesWere = notesOpen()
  let notesWereFolding = notesFolding()

  // A redraw on the next frame, never inside an observer's callback; one pending at most.
  let framed = false
  const redrawSoon = (): void => {
    if (framed) return
    framed = true
    env.frame(() => {
      framed = false
      redraw()
    })
  }

  const foldByNotes = (key: string): void => {
    if (shut.has(key)) return
    shut.add(key)
    byNotes.add(key)
  }

  if (notes)
    env.observeAttrs(notes, () => {
      const foldingNow = notesFolding()
      const foldSettled = notesWereFolding && !foldingNow
      notesWereFolding = foldingNow
      const now = notesOpen()
      if (now === notesWere) {
        if (foldSettled) env.frame(fit)
        return
      }
      notesWere = now
      if (now) {
        opened = null
        for (const key of new Set([...seen, ...keys()])) foldByNotes(key)
      } else {
        for (const key of byNotes) shut.delete(key)
        byNotes.clear()
      }
      redrawSoon()
    })

  // After a fold, its section eases shut and the list grows meanwhile; measured then, the list still looks short and the next
  // section would fold too. So resizes wait until the fold ends (its transitionend, or SETTLE_MS without one), then measure once.
  let settling: unknown
  /** The section you just opened: it does not fold itself again. */
  let opened: string | null = null
  const settled = (): void => {
    if (settling === undefined) return
    env.cancel(settling)
    settling = undefined
    fit()
  }
  container.addEventListener('transitionend', (event) => {
    if ((event.target as Element | null)?.classList?.contains('sec-body')) settled()
  })

  // The list's height as the panel would show it: past its least height the top overflows, which counts against it.
  function fit(): void {
    // Behind the closed bar or while Scratchpad is folding, skip ResizeObserver layout reads.
    if (settling !== undefined || container.hidden || list.offsetParent === null || container.querySelector?.('.sum-body[hidden]') || notesFolding()) return
    // What the sections' height cap hides does not count: they scroll it, and take no more from the list.
    const room = list.clientHeight - Math.max(0, top.scrollHeight - top.clientHeight)
    const all = keys()
    const i = foldFor(room, all.map((k) => !shut.has(k) && k !== opened))
    if (i < 0) return
    shut.add(all[i])
    settling = env.later(settled, SETTLE_MS)
    redrawSoon()
  }
  env.observeResize([list, container, top], fit)

  return {
    isShut(key) {
      if (!seen.has(key)) {
        seen.add(key)
        if (notesWere) foldByNotes(key)
      }
      return shut.has(key)
    },
    toggle(key) {
      // A section the user folds or opens is theirs: closing Notes leaves it as they set it.
      byNotes.delete(key)
      opened = shut.delete(key) ? key : null
      if (!opened) shut.add(key)
      redraw()
    }
  }
}
