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
  in: 'cubic-bezier(0.23, 1, 0.32, 1)',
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

/** A fade-in under way on `el`: its time so far. */
function risingAt(el: Element): number | undefined {
  const a = el.getAnimations().find((one) => one.id === 'enter' && one.playState === 'running')
  return typeof a?.currentTime === 'number' ? a.currentTime : undefined
}

/** A new element fades and lifts in; `from` ms into it when a redraw replaced one part way through. */
function rise(el: HTMLElement, from = 0): void {
  const t = tokens()
  const a = tagged(el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: t.d2, easing: t.out, fill: 'backwards' }), 'enter')
  if (from) a.currentTime = from
}

/** Names the elements worth following in a region; null skips one. */
export type KeyOf = (el: HTMLElement) => string | null

/** `rising`: how far into its fade-in (ms) an element that entered at the last draw was. */
type Entry = { el: HTMLElement; box: Box; parent: string | null; rising?: number }

/** Where a region's followed elements stood, relative to the region (scroll included), so moving the region itself is not a move. */
export type Shot = { items: Map<string, Entry> }

const shown = (el: Element): boolean => el.getClientRects().length > 0

/** A copy is never followed, focused or clicked. */
const isGhost = (el: Element): boolean => el.closest('.flip-ghost') !== null

export function measure(root: HTMLElement | null, selector: string, keyOf: KeyOf): Shot | null {
  if (!root || !shown(root)) return null
  const rr = root.getBoundingClientRect()
  const baseLeft = rr.left - root.scrollLeft + root.clientLeft
  const baseTop = rr.top - root.scrollTop + root.clientTop
  const items = new Map<string, Entry>()
  const keys = new Map<Element, string>()
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    if (isGhost(el) || !shown(el)) continue
    const key = keyOf(el)
    if (!key || items.has(key)) continue
    const r = el.getBoundingClientRect()
    items.set(key, {
      el,
      box: { x: r.left - baseLeft, y: r.top - baseTop, w: r.width, h: r.height },
      parent: null,
      rising: risingAt(el)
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
/** Marks a dropped row/card with `is-landing` and clears it once the glow finishes so it does not break keyed reuse. */
function markLanding(el: HTMLElement): void {
  el.classList.add('is-landing')
  const clear = (e: Event): void => {
    if (e.target !== el || (e as AnimationEvent).animationName !== 'land-glow') return
    el.classList.remove('is-landing')
    el.removeEventListener?.('animationend', clear)
    el.removeEventListener?.('animationcancel', clear)
  }
  el.addEventListener?.('animationend', clear)
  el.addEventListener?.('animationcancel', clear)
}

/** Write-phase runner returned by `preparePlay` / `prepareGrowBar` so callers can batch all layout reads before any DOM writes. */
export type Prepared = () => void

/** Measures after-rects and computes the FLIP plan without writing classes, ghosts, or animations; invoke the returned runner in the write phase. */
export function preparePlay(before: Shot | null, root: HTMLElement | null, selector: string, keyOf: KeyOf, options: PlayOptions = {}): Prepared | null {
  if (!before || !root || calm()) return null
  // A glide still under way would be measured as part of the new place: stop it first, so the new one starts from where `before` saw it.
  for (const el of root.querySelectorAll<HTMLElement>(selector)) stop(el)
  const after = measure(root, selector, keyOf)
  if (!after) return null
  const t = tokens()
  const rr = root.getBoundingClientRect()
  const baseLeft = rr.left - root.scrollLeft + root.clientLeft
  const baseTop = rr.top - root.scrollTop + root.clientTop
  const reach = innerHeight
  const from = new Map([...before.items].map(([k, e]) => [k, e.box]))
  const { landing } = options
  const dropped = landing ? after.items.get(landing.key) : undefined
  if (landing && dropped) {
    from.set(landing.key, { ...dropped.box, x: landing.left - baseLeft, y: landing.top - baseTop })
  }
  const plan = flipPlan(
    from,
    new Map([...after.items].map(([k, e]) => [k, e.box]))
  )
  const moved = new Map(plan.moves.map((m) => [m.key, m]))
  const onScreen = (y: number, h: number): boolean => {
    const top = baseTop + y
    return top + h > -h && top < reach + h
  }
  return () => {
    // Before the glides, so a row that also moved glides: the later animation has the transform, the fade keeps the opacity.
    for (const [key, entry] of after.items) {
      const was = before.items.get(key)
      if (was?.rising !== undefined && was.el !== entry.el) rise(entry.el, was.rising)
    }
    for (const m of plan.moves) {
      const entry = after.items.get(m.key)
      if (!entry) continue
      const parent = entry.parent ? moved.get(entry.parent) : undefined
      const dx = m.dx - (parent?.dx ?? 0)
      const dy = m.dy - (parent?.dy ?? 0)
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
      // Far off screen at both ends: nobody sees the trip.
      if (!onScreen(entry.box.y, entry.box.h) && !onScreen(entry.box.y + dy, entry.box.h)) continue
      const settle = options.settle?.has(m.key) ?? false
      const at = `translate(${dx}px, ${dy}px)`
      const frames: Keyframe[] = settle
        ? [{ transform: `${at} scale(1.03)` }, { transform: 'none' }]
        : [{ transform: at }, { transform: 'none' }]
      const ms = glideMs(dx, dy) + (settle ? t.d2 : 0)
      tagged(entry.el.animate(frames, { duration: ms, easing: settle ? t.spring : t.out }), 'flip')
      if (settle) markLanding(entry.el)
    }
    for (const key of options.settle ?? []) {
      const entry = after.items.get(key)
      if (entry && !moved.has(key)) markLanding(entry.el)
    }
    if (plan.swap) {
      for (const a of root.getAnimations()) if (a.id === 'swap') a.cancel()
      tagged(root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: t.d3, easing: t.out }), 'swap')
      return
    }
    if (plan.enters.length <= MAX_ONE_BY_ONE) {
      plan.enters.forEach((key) => {
        const entry = after.items.get(key)
        if (!entry || entry.parent) return
        rise(entry.el)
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
}

export function play(before: Shot | null, root: HTMLElement | null, selector: string, keyOf: KeyOf, options: PlayOptions = {}): void {
  preparePlay(before, root, selector, keyOf, options)?.()
}

/**
 * Brings `el` in once, after the click or change that drew it; with reduced motion it only fades. Run from script, as the list
 * and a note are redrawn with new elements, where a CSS animation would play again each time. `at` carries one on.
 */
export function arrive(el: Element | null | undefined, from = 'translateY(6px)', ms?: number, at = 0): Animation | undefined {
  if (!el) return
  const t = tokens()
  const a = el.animate([{ opacity: 0, transform: calm() ? 'none' : from }, { opacity: 1, transform: 'none' }], { duration: ms ?? t.d2, easing: t.out })
  if (at) a.currentTime = at
  return a
}

/** Sends off an element a redraw has already taken out: from where it stood (`box`), back the way `arrive` brought it. */
export function depart(el: HTMLElement, box: DOMRect): void {
  if (!box.height) return
  const t = tokens()
  el.inert = true
  el.setAttribute('aria-hidden', 'true')
  Object.assign(el.style, { position: 'fixed', boxSizing: 'border-box', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', pointerEvents: 'none' })
  document.body.append(el)
  const out = el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: calm() ? 'none' : 'translateY(6px)' }], { duration: t.d2, easing: t.in, fill: 'forwards' })
  out.finished.then(
    () => el.remove(),
    () => el.remove()
  )
}

/** Fades out a copy of `el` where it stands, then removes it; call it just before `el` hides. A copy takes no space, focus or clicks. */
export function exitGhost(el: HTMLElement | null, frames: Keyframe[], ms?: number): void {
  if (!el || el.hidden || !el.getClientRects().length || calm()) return
  // A fixed element (the board's error) has no offset parent: its copy keeps the stylesheet's layer.
  const fixed = !el.offsetParent
  const rect = el.getBoundingClientRect()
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
    position: 'fixed',
    boxSizing: 'border-box',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: fixed ? '' : '4'
  })
  el.after(copy)
  const out = copy.animate(frames, { duration: ms ?? t.d2, easing: t.in, fill: 'forwards' })
  out.finished.then(
    () => copy.remove(),
    () => copy.remove()
  )
}

/** Each status's segment of the progress bar, relative to the bar. */
export function barShot(bar: HTMLElement | null): { boxes: Map<string, Box> } | null {
  const shot = measure(bar, '.seg', (el) => el.dataset.status ?? null)
  if (!bar || !shot) return null
  return { boxes: new Map([...shot.items].map(([k, e]) => [k, e.box])) }
}

function applyGrowBar(before: NonNullable<ReturnType<typeof barShot>>, now: Shot, t: Tokens): void {
  for (const [status, e] of now.items) {
    const was = before.boxes.get(status)
    const from = was ? `translateX(${was.x - e.box.x}px) scaleX(${e.box.w > 0 ? was.w / e.box.w : 1})` : 'scaleX(0)'
    if (was && Math.abs(was.x - e.box.x) < 0.5 && Math.abs(was.w - e.box.w) < 0.5) continue
    tagged(e.el.animate([{ transform: from }, { transform: 'none' }], { duration: t.d3, easing: t.out }), 'flip')
  }
}

/** Measures the bar's new segments without starting animations; invoke the returned runner in the write phase. */
export function prepareGrowBar(before: ReturnType<typeof barShot>, bar: HTMLElement | null): Prepared | null {
  if (!before || !bar || calm()) return null
  const t = tokens()
  const now = measure(bar, '.seg', (el) => el.dataset.status ?? null)
  if (!now) return null
  return () => applyGrowBar(before, now, t)
}

/** The bar's segments grow and slide from their old share to the new one. */
export function growBar(before: ReturnType<typeof barShot>, bar: HTMLElement | null): void {
  prepareGrowBar(before, bar)?.()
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
