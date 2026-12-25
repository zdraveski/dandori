// Region repaints that keep menus alive, so an open list never blinks or replays its entrance.

import { tokens } from './flip'
import { patch } from './keyed'

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const leaving = new WeakMap<HTMLElement, Animation>()

type Frame = { opacity: string | number; transform?: string }

const hidden = (): Frame => (reduced?.matches ? { opacity: 0 } : { opacity: 0, transform: 'translateY(-6px) scale(0.96)' })

/** Eases `list` from where it is now (or `from`) to `to`, replacing any motion under way. */
function ease(list: HTMLElement, to: Frame, duration: number, easing: string, from?: Frame): Animation {
  const style = getComputedStyle(list)
  const start = from ?? { opacity: style.opacity, transform: style.transform }
  for (const running of list.getAnimations()) running.cancel()
  return list.animate([start, to], { duration: reduced?.matches ? 80 : duration, easing, fill: 'both' })
}

function enter(list: HTMLElement, from?: Frame): void {
  leaving.delete(list)
  const to = reduced?.matches ? { opacity: 1 } : { opacity: 1, transform: 'none' }
  // Grows out of its button on ease-out, with no bounce; closes faster.
  ease(list, to, tokens().d2, tokens().out, from).finished.then((a) => a.cancel(), () => {})
}

/** Fades out untouchable, then goes. */
function leave(list: HTMLElement): void {
  list.classList.add('is-closing')
  list.inert = true
  const out = ease(list, hidden(), tokens().d1, tokens().in)
  leaving.set(list, out)
  out.finished.then(
    () => {
      if (leaving.get(list) === out && list.classList.contains('is-closing')) {
        leaving.delete(list)
        list.remove()
      }
    },
    () => {
      if (leaving.get(list) === out) leaving.delete(list)
    }
  )
}

function syncAttributes(node: Element, next: Element): void {
  for (const { name } of [...node.attributes]) {
    // A fold the user opened stays open: only they close it.
    if (name === 'open' && node.hasAttribute('data-keep-open')) continue
    if (!next.hasAttribute(name)) node.removeAttribute(name)
  }
  for (const { name, value } of next.attributes) if (node.getAttribute(name) !== value) node.setAttribute(name, value)
}

/** Brings `node` in line with `next` in place, so its elements keep their state and transitions. */
function morph(node: Element, next: Element): void {
  syncAttributes(node, next)
  if (document.activeElement !== node) {
    if (node instanceof HTMLInputElement && next instanceof HTMLInputElement) {
      if (node.value !== next.value) node.value = next.value
      if (node.checked !== next.checked) node.checked = next.checked
    } else if (node instanceof HTMLTextAreaElement && next instanceof HTMLTextAreaElement && node.value !== next.value) {
      node.value = next.value
    }
  }
  const have = [...node.childNodes]
  const want = [...next.childNodes]
  want.forEach((child, i) => {
    const cur = have[i]
    if (!cur) node.append(child)
    else if (cur.nodeName !== child.nodeName) node.replaceChild(child, cur)
    else if (cur instanceof Element) morph(cur, child as Element)
    else if (cur.nodeValue !== child.nodeValue) cur.nodeValue = child.nodeValue
  })
  for (const extra of have.slice(want.length)) extra.remove()
}

/** Sets `el` to `html` by changing its nodes in place, so their CSS transitions run; for regions without menus. */
export function morphTo(el: HTMLElement, html: string): void {
  const next = el.cloneNode(false) as HTMLElement
  next.innerHTML = html
  morph(el, next)
}

/** `lists`: the host's own lists, open or closing; `next`: the list it should show, if any. */
function syncList(host: Element, lists: HTMLElement[], next: HTMLElement | null): void {
  const open = lists.find((l) => !l.classList.contains('is-closing'))
  // Reopened while closing: turns back from where it is.
  const back = open ? undefined : lists.find((l) => l.classList.contains('is-closing'))
  const list = open ?? back
  if (!next) {
    if (open) leave(open)
  } else if (list) {
    morph(list, next)
    next.remove()
    if (back) enter(back)
  } else if (next.parentNode !== host) host.append(next)
}

function move(node: Element, before: Element): void {
  const parent = before.parentNode as (ParentNode & Node & { moveBefore?: (node: Node, child: Node | null) => void }) | null
  if (!parent) return
  // moveBefore keeps focus and running transitions; insertBefore resets them.
  if (parent.moveBefore) parent.moveBefore(node, before)
  else parent.insertBefore(node, before)
}

const ownLists = (host: Element): HTMLElement[] => [...host.children].filter((c): c is HTMLElement => c.matches('.menu-list'))

const MENUS = '.menu[data-menu]'

const menusIn = (nodes: readonly Node[]): HTMLElement[] =>
  nodes.flatMap((n) => (n instanceof Element ? [...(n.matches(MENUS) ? [n as HTMLElement] : []), ...n.querySelectorAll<HTMLElement>(MENUS)] : []))

/** Each old menu with a counterpart in the new markup takes its place, keeping its elements; returns those that moved. */
function carry(menus: readonly HTMLElement[], nextMenus: readonly HTMLElement[]): Set<Node> {
  const next = new Map(nextMenus.map((m) => [m.dataset.menu, m]))
  const carried = new Set<Node>()
  for (const menu of menus) {
    const to = next.get(menu.dataset.menu)
    if (!to) continue
    move(menu, to)
    syncAttributes(menu, to)
    const button = menu.querySelector(':scope > .menu-button')
    const nextButton = to.querySelector(':scope > .menu-button')
    if (button && nextButton) morph(button, nextButton)
    syncList(menu, ownLists(menu), to.querySelector<HTMLElement>(':scope > .menu-list'))
    to.remove()
    carried.add(menu)
  }
  return carried
}

/** Sets `el` to `html`; menus present before and after keep their elements, and lists ease in and out. */
export function repaint(el: HTMLElement, html: string): void {
  // Lists with no trigger of their own (project suggestions) belong to the region.
  const bare = ownLists(el)
  const parsed = document.createElement('template')
  parsed.innerHTML = html
  const lists = [...parsed.content.querySelectorAll<HTMLElement>('.menu-list')]
  const nextBare = [...parsed.content.children].find((c): c is HTMLElement => c.matches('.menu-list')) ?? null
  // A list or board already drawn keeps its unchanged rows; anything else is drawn anew.
  if (!bare.length && !nextBare && el.querySelector('[data-drag-id]') && parsed.content.querySelector('[data-drag-id]')) {
    const next = el.cloneNode(false) as HTMLElement
    next.append(parsed.content)
    const { gone, fresh } = patch(el, next, syncAttributes)
    carry(menusIn(gone), menusIn(fresh))
    for (const node of gone) node.remove()
  } else {
    const menus = menusIn([...el.childNodes])
    const old = [...el.childNodes]
    const nextMenus = [...parsed.content.querySelectorAll<HTMLElement>(MENUS)]
    el.append(parsed.content)
    const kept = new Set<Node>([...bare, ...carry(menus, nextMenus)])
    for (const node of old) if (!kept.has(node)) node.remove()
    syncList(el, bare, nextBare)
  }
  // Lists still standing in the new markup are fresh opens.
  for (const list of lists) if (list.isConnected) enter(list, hidden())
}
