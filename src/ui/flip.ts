// Layout motion for regions redrawn from HTML strings: what a redraw moved glides there from where it was (FLIP), what it added
// eases in, and what it took away fades where it stood. Timings come from the motion tokens in app.css, so CSS and script agree.
// Every animation here is a one-shot on transform or opacity without a lasting fill: a redraw that lands mid-way cancels it
// (or replaces the element), and the element simply shows where it is.

import { changedKeys, flipPlan, glideMs, parseMs, springOr, type Box } from './motion'

// Read lazily, so the module loads where there is no window (the tests).
const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

/** The user asked for less motion: callers fade at most. */
export const calm = (): boolean => reduced?.matches ?? false

export type Tokens = { d1: number; d2: number; d3: number; d4: number; out: string; in: string; inOut: string; spring: string }

const FALLBACK: Tokens = {
  d1: 110,
  d2: 180,
  d3: 260,
  d4: 380,
  out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  in: 'cubic-bezier(0.4, 0, 1, 1)',
  inOut: 'cubic-bezier(0.45, 0, 0.55, 1)',
  spring: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
}

let read: Tokens | null = null

/** The motion tokens on :root in app.css; kept once the stylesheet has set them, since they never change at run time. */
export function tokens(): Tokens {
  if (read) return read
  if (typeof document === 'undefined') return FALLBACK
  const style = getComputedStyle(document.documentElement)
  const v = (name: string): string => style.getPropertyValue(name).trim()
  const next: Tokens = {
    d1: parseMs(v('--dur-1'), FALLBACK.d1),
    d2: parseMs(v('--dur-2'), FALLBACK.d2),
    d3: parseMs(v('--dur-3'), FALLBACK.d3),
    d4: parseMs(v('--dur-4'), FALLBACK.d4),
    out: v('--ease-out') || FALLBACK.out,
    in: v('--ease-in') || FALLBACK.in,
    inOut: v('--ease-in-out') || FALLBACK.inOut,
    spring: FALLBACK.spring
  }
  next.spring = springOr(typeof CSS !== 'undefined' && CSS.supports('animation-timing-function', 'linear(0, 1)'), v('--ease-spring'), next.out)
  if (v('--dur-1')) read = next
  return next
}

/** Cancels the animations this module (`id`) runs on `el`, so a new one starts from where the element shows now. */
export function stop(el: Element, id = 'flip'): void {
  for (const a of el.getAnimations()) if (a.id === id) a.cancel()
}

function tagged(a: Animation, id: string): Animation {
  a.id = id
  return a
}

/** Names the elements worth following in a region; null skips one. */
export type KeyOf = (el: HTMLElement) => string | null

type Entry = { el: HTMLElement; box: Box; parent: string | null }

/** Where a region's followed elements stood, relative to the region (scroll included), so moving the region itself is not a move. */
export type Shot = { items: Map<string, Entry> }

const shown = (el: Element): boolean => el.getClientRects().length > 0

/** A copy is never followed, focused or clicked. */
const isGhost = (el: Element): boolean => el.closest('.flip-ghost') !== null

export function measure(root: HTMLElement | null, selector: string, keyOf: KeyOf): Shot | null {
  if (!root || !shown(root)) return null
  const rr = root.getBoundingClientRect()
  const items = new Map<string, Entry>()
  const keys = new Map<Element, string>()
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    if (isGhost(el) || !shown(el)) continue
    const key = keyOf(el)
    if (!key || items.has(key)) continue
    const r = el.getBoundingClientRect()
    items.set(key, {
      el,
      box: { x: r.left - rr.left + root.scrollLeft - root.clientLeft, y: r.top - rr.top + root.scrollTop - root.clientTop, w: r.width, h: r.height },
      parent: null
    })
    keys.set(el, key)
  }
  // A followed element inside another moves with it; its own glide is what is left over.
  for (const entry of items.values()) {
    for (let up = entry.el.parentElement; up && up !== root; up = up.parentElement) {
      const key = keys.get(up)
      if (key) {
        entry.parent = key
        break
      }
    }
  }
  return { items }
}

export type PlayOptions = {
  /** The element dropped at a point: it glides from there (client coordinates of its top left) rather than from its old place. */
  landing?: { key: string; left: number; top: number } | null
  /** Elements that arrive with a small settle: a done row reaching Done, a dropped card. */
  settle?: ReadonlySet<string>
  /** Elements another animation owns this time (the list or board coming in for the other): they neither glide nor enter. */
  skip?: ReadonlySet<string>
}

/** Data a copy keeps: its colours and status icon are styled by these. The rest (ids, actions, drag) would make it live. */
const KEPT_DATA = new Set(['data-color', 'data-status'])

/** Copies a gone element where it stood, inert, so it can fade out without holding space, focus or clicks. */
function ghostAt(root: HTMLElement, el: HTMLElement, box: Box): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement
  for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    node.removeAttribute('id')
    for (const name of node.getAttributeNames()) if (name.startsWith('data-') && !KEPT_DATA.has(name)) node.removeAttribute(name)
  }
  copy.classList.add('flip-ghost')
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  Object.assign(copy.style, {
    position: 'absolute',
    left: `${box.x}px`,
    top: `${box.y}px`,
    width: `${box.w}px`,
    height: `${box.h}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: '1'
  })
  root.append(copy)
  return copy
}

/** A redraw that adds or removes more than this at once reads better as one change than as a cascade. */
const MAX_ONE_BY_ONE = 12

/** Plays the change from `before` to how `root` shows now. */
export function play(before: Shot | null, root: HTMLElement | null, selector: string, keyOf: KeyOf, options: PlayOptions = {}): void {
  if (!before || !root || calm()) return
  const after = measure(root, selector, keyOf)
  if (!after) return
  const t = tokens()
  const rr = root.getBoundingClientRect()
  const from = new Map([...before.items].map(([k, e]) => [k, e.box]))
  const { landing } = options
  const dropped = landing ? after.items.get(landing.key) : undefined
  if (landing && dropped) {
    from.set(landing.key, { ...dropped.box, x: landing.left - rr.left + root.scrollLeft - root.clientLeft, y: landing.top - rr.top + root.scrollTop - root.clientTop })
  }
  const plan = flipPlan(
    from,
    new Map([...after.items].map(([k, e]) => [k, e.box]))
  )
  const skip = options.skip ?? new Set<string>()
  const moved = new Map(plan.moves.map((m) => [m.key, m]))
  const reach = innerHeight
  const onScreen = (y: number, h: number): boolean => {
    const top = rr.top - root.scrollTop + root.clientTop + y
    return top + h > -h && top < reach + h
  }
  for (const m of plan.moves) {
    const entry = after.items.get(m.key)
    if (!entry || skip.has(m.key)) continue
    const parent = entry.parent ? moved.get(entry.parent) : undefined
    const dx = m.dx - (parent?.dx ?? 0)
    const dy = m.dy - (parent?.dy ?? 0)
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
    // Far off screen at both ends: nobody sees the trip.
    if (!onScreen(entry.box.y, entry.box.h) && !onScreen(entry.box.y + dy, entry.box.h)) continue
    stop(entry.el)
    const settle = options.settle?.has(m.key) ?? false
    const at = `translate(${dx}px, ${dy}px)`
    const frames: Keyframe[] = settle
      ? [{ transform: `${at} scale(1.03)` }, { transform: 'translate(0, 0) scale(1.015)', offset: 0.7 }, { transform: 'none' }]
      : [{ transform: at }, { transform: 'none' }]
    const ms = glideMs(dx, dy) + (settle ? t.d2 : 0)
    tagged(entry.el.animate(frames, { duration: ms, easing: settle ? t.spring : t.out }), 'flip')
    if (settle) entry.el.classList.add('is-landing')
  }
  for (const key of options.settle ?? []) {
    const entry = after.items.get(key)
    if (entry && !moved.has(key)) entry.el.classList.add('is-landing')
  }
  if (plan.swap) {
    for (const a of root.getAnimations()) if (a.id === 'swap') a.cancel()
    tagged(root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: t.d3, easing: t.out }), 'swap')
    return
  }
  if (plan.enters.length <= MAX_ONE_BY_ONE) {
    plan.enters.forEach((key, i) => {
      const entry = after.items.get(key)
      if (!entry || entry.parent || skip.has(key)) return
      tagged(
        entry.el.animate([{ opacity: 0, transform: 'translateY(6px) scale(0.985)' }, { opacity: 1, transform: 'none' }], {
          duration: t.d3,
          delay: Math.min(i, 6) * 28,
          easing: t.out,
          fill: 'backwards'
        }),
        'flip'
      )
    })
  }
  // Gone: each fades where it stood while the rest closes up under it.
  if (after.items.size === 0) return
  const gone = [...before.items].filter(([key, e]) => !after.items.has(key) && !e.el.isConnected && !e.parent)
  if (gone.length > MAX_ONE_BY_ONE) return
  for (const [, e] of gone) {
    const copy = ghostAt(root, e.el, e.box)
    const out = copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.97)' }], { duration: t.d2, easing: t.in, fill: 'forwards' })
    out.finished.then(
      () => copy.remove(),
      () => copy.remove()
    )
  }
}

/** Fades out a copy of `el` where it stands, then removes it; call it just before `el` hides. A copy takes no space, focus or clicks. */
export function exitGhost(el: HTMLElement | null, frames: Keyframe[], ms?: number): void {
  if (!el || el.hidden || !el.offsetParent || calm()) return
  const t = tokens()
  const copy = el.cloneNode(true) as HTMLElement
  for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    node.removeAttribute('id')
    node.removeAttribute('role')
  }
  copy.classList.add('flip-ghost')
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  copy.style.animation = 'none'
  Object.assign(copy.style, {
    position: 'absolute',
    left: `${el.offsetLeft}px`,
    top: `${el.offsetTop}px`,
    width: `${el.offsetWidth}px`,
    height: `${el.offsetHeight}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: '4'
  })
  el.after(copy)
  const out = copy.animate(frames, { duration: ms ?? t.d2, easing: t.in, fill: 'forwards' })
  out.finished.then(
    () => copy.remove(),
    () => copy.remove()
  )
}

/** Each status's segment of the progress bar, relative to the bar. */
export function barShot(bar: HTMLElement | null): { boxes: Map<string, Box>; done: number } | null {
  const shot = measure(bar, '.seg', (el) => el.dataset.status ?? null)
  if (!bar || !shot) return null
  return { boxes: new Map([...shot.items].map(([k, e]) => [k, e.box])), done: Number(bar.getAttribute('aria-valuenow') ?? 0) }
}

/** The bar's segments grow and slide from their old share to the new one; a rise in done sweeps a sheen across it. */
export function growBar(before: ReturnType<typeof barShot>, bar: HTMLElement | null): void {
  if (!before || !bar || calm()) return
  const t = tokens()
  const now = measure(bar, '.seg', (el) => el.dataset.status ?? null)
  if (!now) return
  for (const [status, e] of now.items) {
    const was = before.boxes.get(status)
    const from = was ? `translateX(${was.x - e.box.x}px) scaleX(${e.box.w > 0 ? was.w / e.box.w : 1})` : 'scaleX(0)'
    if (was && Math.abs(was.x - e.box.x) < 0.5 && Math.abs(was.w - e.box.w) < 0.5) continue
    tagged(e.el.animate([{ transform: from }, { transform: 'none' }], { duration: t.d4 + t.d2, easing: t.out }), 'flip')
  }
  const done = Number(bar.getAttribute('aria-valuenow') ?? 0)
  if (done > before.done) {
    bar.classList.remove('is-rising')
    void bar.offsetWidth
    bar.classList.add('is-rising')
    bar.addEventListener('animationend', () => bar.classList.remove('is-rising'), { once: true })
  }
}

/** Each agent dot's state, by the row it sits on. */
export function dotStates(root: ParentNode): Map<string, string> {
  const states = new Map<string, string>()
  for (const dot of root.querySelectorAll<HTMLElement>('.agent-dot')) {
    if (isGhost(dot)) continue
    const row = dot.closest<HTMLElement>('[data-drag-id]')
    if (!row) continue
    const key = `${row.dataset.dragId}`
    if (!states.has(key)) states.set(key, dot.className)
  }
  return states
}

/** A dot whose agent changed state pops once, so the change is seen out of the corner of the eye. */
export function popChangedDots(before: Map<string, string>, root: ParentNode): void {
  if (calm()) return
  const t = tokens()
  const changed = new Set(changedKeys(before, dotStates(root)))
  if (changed.size === 0) return
  for (const dot of root.querySelectorAll<HTMLElement>('.agent-dot')) {
    const row = dot.closest<HTMLElement>('[data-drag-id]')
    if (!row || !changed.has(`${row.dataset.dragId}`)) continue
    tagged(dot.animate([{ transform: 'scale(2.2)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: t.d4, easing: t.spring }), 'flip')
    changed.delete(`${row.dataset.dragId}`)
  }
}

/** The selected tab's pill slides from the tab selected before (`from`, a client rect) to the new one. */
export function slidePill(from: DOMRect | null, to: HTMLElement | null): void {
  if (!from || !to || calm()) return
  const now = to.getBoundingClientRect()
  if (Math.abs(from.left - now.left) < 1 && Math.abs(from.width - now.width) < 1) return
  const t = tokens()
  to.animate([{ transform: `translateX(${from.left - now.left}px) scaleX(${now.width > 0 ? from.width / now.width : 1})` }, { transform: 'none' }], {
    duration: t.d3,
    easing: t.spring,
    pseudoElement: '::before'
  })
}
