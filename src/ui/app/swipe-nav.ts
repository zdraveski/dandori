// Mouse Back/Forward buttons and two-finger horizontal trackpad swipe navigation.
import { navPane, type Pane } from '../panes'
import { startSwipe, swipeArmed, swipeDirection, swipeProgress, swipeWheel, type Direction } from '../swipe'
import { isTyping, scrollsAlong, SWIPE_IDLE_MS } from './parsers'

export type NavTarget = { canGo: (direction: Direction) => boolean; go: (direction: Direction) => void }

export type SwipeNavDeps = {
  confirmDialog: HTMLDialogElement | null
  keysDialog: HTMLDialogElement | null
  paletteDialog: HTMLDialogElement | null
  todosNav: NavTarget
  notesPane: () => HTMLElement | undefined
  paneOf: (el: EventTarget | null) => Pane | null
  getLastPane: () => Pane
  navFor: (pane: Pane) => NavTarget
}

export type SwipeNavController = {
  cancelSwipe: () => void
}

export function createSwipeNavController(deps: SwipeNavDeps): SwipeNavController {
  const { confirmDialog, keysDialog, paletteDialog, todosNav, notesPane, paneOf, getLastPane, navFor } = deps

  // Mouse back and forward buttons.
  document.addEventListener('mouseup', (event) => {
    if (event.button !== 3 && event.button !== 4) return
    if (confirmDialog?.open || keysDialog?.open || paletteDialog?.open) return
    event.preventDefault()
    const pane = navPane('button', { pointer: paneOf(event.target), focus: paneOf(document.activeElement), last: getLastPane() })
    navFor(pane).go(event.button === 3 ? 'back' : 'forward')
  })

  // Two-finger horizontal swipes: the hint follows the fingers, and the gesture is decided once they lift (see swipe.ts).
  const swipeHint = document.createElement('div')
  swipeHint.className = 'swipe'
  swipeHint.setAttribute('aria-hidden', 'true')
  swipeHint.innerHTML = '<span class="swipe-dot"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"/></svg></span>'
  document.body.append(swipeHint)
  let swipe = startSwipe()
  /** The pane a swipe drives, fixed when it starts. */
  let swipeNav: NavTarget = todosNav
  let swipeTimer: ReturnType<typeof setTimeout> | undefined
  let snapTimer: ReturnType<typeof setTimeout> | undefined

  function hideSwipeHint(): void {
    clearTimeout(snapTimer)
    swipeHint.classList.remove('is-tracking', 'is-armed', 'is-snap')
    swipeHint.style.setProperty('--p', '0')
  }

  /** Cancels an in-flight trackpad swipe (e.g. when the window loses focus). */
  function cancelSwipe(): void {
    clearTimeout(swipeTimer)
    hideSwipeHint()
    swipe = startSwipe()
  }

  /** The fingers lifted: an armed swipe goes, anything else eases out. */
  function endSwipe(): void {
    if (confirmDialog?.open || keysDialog?.open || paletteDialog?.open || isTyping(document.activeElement)) return cancelSwipe()
    const direction = swipeArmed(swipe)
    if (!direction || !swipeNav.canGo(direction)) return hideSwipeHint()
    swipeHint.classList.remove('is-tracking', 'is-armed')
    swipeHint.classList.add('is-snap')
    snapTimer = setTimeout(hideSwipeHint, 180)
    swipeNav.go(direction)
  }

  document.addEventListener(
    'wheel',
    (event) => {
      clearTimeout(swipeTimer)
      // Fingers at rest send nothing, so a pause this long ends the gesture; a lift with momentum ends it sooner.
      swipeTimer = setTimeout(() => {
        if (swipe.phase === 'track') endSwipe()
        swipe = startSwipe()
      }, SWIPE_IDLE_MS)
      if (swipe.phase === 'ignore' || swipe.phase === 'lifted') return
      // Shift turns a mouse wheel sideways, which is no swipe; open modal dialogs block navigation behind them.
      if (event.ctrlKey || event.shiftKey || isTyping(document.activeElement) || confirmDialog?.open || keysDialog?.open || paletteDialog?.open) {
        if (swipe.phase === 'track') hideSwipeHint()
        swipe = { ...swipe, phase: 'ignore' }
        return
      }
      // A new gesture drives the pane under the pointer; its hint sits at that pane's middle.
      if (swipe.phase === 'open' && swipe.x === 0 && swipe.y === 0) {
        const pane = navPane('swipe', { pointer: paneOf(event.target), focus: paneOf(document.activeElement), last: getLastPane() })
        swipeNav = navFor(pane)
        const box = (pane === 'notes' ? notesPane() : document.getElementById('top'))?.getBoundingClientRect()
        swipeHint.style.top = box ? `${box.top + box.height / 2}px` : ''
      }
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? innerWidth : 1
      swipe = swipeWheel(swipe, event.deltaX * unit, event.deltaY * unit, (sign) => scrollsAlong(event.target, sign))
      if (swipe.phase === 'lifted') return endSwipe()
      if (swipe.phase !== 'track') return
      const direction = swipeDirection(swipe)
      const able = swipeNav.canGo(direction)
      clearTimeout(snapTimer)
      swipeHint.classList.remove('is-snap')
      swipeHint.dataset.side = direction
      swipeHint.classList.add('is-tracking')
      swipeHint.classList.toggle('is-off', !able)
      swipeHint.classList.toggle('is-armed', able && swipeArmed(swipe) !== null)
      swipeHint.style.setProperty('--p', String(swipeProgress(swipe)))
    },
    { passive: true }
  )

  return { cancelSwipe }
}
