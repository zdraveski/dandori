// The pointer drag on the divider between the to-dos and the notes. Every way a drag can end
// (release, the system cancelling the pointer, losing pointer capture, the window losing focus,
// Escape) goes through one `finish`, so the dragging style and the capture never stick.

export interface DragTarget {
  addEventListener(type: string, listener: (event: any) => void): void
  setPointerCapture(id: number): void
  hasPointerCapture(id: number): boolean
  releasePointerCapture(id: number): void
  classList: { add(name: string): void; remove(name: string): void }
}

export interface DragEnv {
  /** Where blur and Escape arrive: the window. Escape is heard in the capture phase, ahead of the page's handlers and a focused editor's. */
  win: { addEventListener(type: string, listener: (event: any) => void, options?: { capture?: boolean }): void }
}

export interface DragHandlers {
  /** Called when a drag begins, with where the pointer took hold. */
  start(clientY: number): void
  /** Called on every move while dragging. */
  move(clientY: number): void
  /** Called once when the drag ends. `cancelled` is true for Escape: put the divider back. */
  end(cancelled: boolean): void
}

export function attachDividerDrag(el: DragTarget, env: DragEnv, on: DragHandlers): void {
  let pointer: number | null = null

  const finish = (cancelled: boolean): void => {
    if (pointer === null) return
    const id = pointer
    pointer = null
    el.classList.remove('is-dragging')
    try {
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id)
    } catch {
      // Capture may have been lost concurrently; still finish cleanly.
    }
    on.end(cancelled)
  }

  el.addEventListener('pointerdown', (event: PointerEvent) => {
    if (event.button > 0 || event.isPrimary === false) return // only the primary button and primary pointer resize
    if (pointer !== null && el.hasPointerCapture(pointer)) return
    event.preventDefault()
    if (pointer !== null) finish(false)
    pointer = event.pointerId
    try {
      el.setPointerCapture(event.pointerId)
    } catch {
      pointer = null
      return
    }
    el.classList.add('is-dragging')
    on.start(event.clientY)
  })
  el.addEventListener('pointermove', (event: PointerEvent) => {
    if (pointer === event.pointerId) on.move(event.clientY)
  })
  const ends = (event: PointerEvent): void => {
    if (pointer === event.pointerId) finish(false)
  }
  el.addEventListener('pointerup', ends)
  el.addEventListener('pointercancel', ends)
  el.addEventListener('lostpointercapture', ends)
  env.win.addEventListener('blur', () => finish(false))
  // Capture phase: a focused note editor stops Escape before it bubbles, and the page's own Escape handlers
  // (close the details, close the search) must not also run. Only an Escape that cancels a drag is swallowed.
  env.win.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pointer === null) return
      event.preventDefault()
      event.stopPropagation()
      finish(true)
    },
    { capture: true }
  )
}
