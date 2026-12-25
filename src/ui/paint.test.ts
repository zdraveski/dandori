// paint.ts against a minimal fake DOM: verifies leave/reopen race handling on .menu-list without removing live menus.
import { assert, test } from 'orca/testing'
import { repaint } from './paint'

type FakeAnim = {
  finished: Promise<FakeAnim>
  cancel: () => void
  resolve: () => void
  reject: () => void
  cancelled: boolean
}

class FakeNode {
  parentNode: FakeNode | null = null
  childNodes: FakeNode[] = []
  constructor(
    readonly nodeName: string,
    public nodeValue: string | null = null
  ) {}
  get isConnected(): boolean {
    let cur: FakeNode | null = this
    while (cur.parentNode) cur = cur.parentNode
    return cur instanceof FakeElement && cur.connectedRoot
  }
  remove(): void {
    if (!this.parentNode) return
    const at = this.parentNode.childNodes.indexOf(this)
    if (at >= 0) this.parentNode.childNodes.splice(at, 1)
    this.parentNode = null
  }
}

class FakeElement extends FakeNode {
  attrs = new Map<string, string>()
  anims: FakeAnim[] = []
  connectedRoot = false
  constructor(tag: string, attrs: Record<string, string> = {}) {
    super(tag.toUpperCase())
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
  }
  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement)
  }
  get attributes(): { name: string; value: string }[] {
    return [...this.attrs.entries()].map(([name, value]) => ({ name, value }))
  }
  get dataset(): Record<string, string | undefined> {
    const out: Record<string, string | undefined> = {}
    for (const [k, v] of this.attrs) if (k.startsWith('data-')) out[k.slice(5)] = v
    return out
  }
  get inert(): boolean {
    return this.attrs.has('inert')
  }
  set inert(v: boolean) {
    if (v) this.attrs.set('inert', '')
    else this.attrs.delete('inert')
  }
  get classList() {
    const list = () => (this.attrs.get('class') ?? '').split(/\s+/).filter(Boolean)
    return {
      contains: (c: string) => list().includes(c),
      add: (c: string) => {
        const cur = list()
        if (!cur.includes(c)) this.attrs.set('class', [...cur, c].join(' '))
      },
      remove: (c: string) => {
        const next = list().filter((x) => x !== c)
        if (next.length) this.attrs.set('class', next.join(' '))
        else this.attrs.delete('class')
      }
    }
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name)
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name)
  }
  append(...nodes: FakeNode[]): void {
    for (const node of nodes) {
      if (node instanceof FakeFragment) {
        for (const kid of [...node.childNodes]) this.append(kid)
        continue
      }
      node.remove()
      node.parentNode = this
      this.childNodes.push(node)
    }
  }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.remove()
    node.parentNode = this
    const at = before ? this.childNodes.indexOf(before) : -1
    if (at >= 0) this.childNodes.splice(at, 0, node)
    else this.childNodes.push(node)
    return node
  }
  replaceChild(next: FakeNode, old: FakeNode): FakeNode {
    const at = this.childNodes.indexOf(old)
    next.remove()
    next.parentNode = this
    if (at >= 0) {
      this.childNodes[at] = next
      old.parentNode = null
    }
    return old
  }
  cloneNode(): FakeElement {
    return new FakeElement(this.nodeName, Object.fromEntries(this.attrs))
  }
  matches(selector: string): boolean {
    if (selector === '.menu-list') return this.classList.contains('menu-list')
    if (selector === '.menu[data-menu]') return this.classList.contains('menu') && this.attrs.has('data-menu')
    if (selector === '.menu-button') return this.classList.contains('menu-button')
    if (selector === '[data-drag-id]') return this.attrs.has('data-drag-id')
    return false
  }
  querySelector(selector: string): FakeElement | null {
    if (selector.startsWith(':scope > ')) {
      const inner = selector.slice(':scope > '.length)
      return this.children.find((c) => c.matches(inner)) ?? null
    }
    return this.querySelectorAll(selector)[0] ?? null
  }
  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = []
    for (const c of this.children) {
      if (c.matches(selector)) found.push(c)
      found.push(...c.querySelectorAll(selector))
    }
    return found
  }
  animate(): FakeAnim {
    let resolve!: (a: FakeAnim) => void
    let reject!: (err: unknown) => void
    const anim: FakeAnim = {
      finished: new Promise<FakeAnim>((res, rej) => {
        resolve = res
        reject = rej
      }),
      cancelled: false,
      cancel() {
        if (this.cancelled) return
        this.cancelled = true
        reject(new Error('cancelled'))
      },
      resolve() {
        resolve(this)
      },
      reject() {
        reject(new Error('aborted'))
      }
    }
    this.anims.push(anim)
    return anim
  }
  getAnimations(): FakeAnim[] {
    return this.anims.filter((a) => !a.cancelled)
  }
}

class FakeFragment extends FakeElement {
  constructor() {
    super('#DOCUMENT-FRAGMENT')
  }
}

/** Parses simple test HTML with nested divs/buttons and double-quoted attributes. */
function parseHtml(html: string): FakeFragment {
  const frag = new FakeFragment()
  const stack: FakeElement[] = [frag]
  const token = /<\/([a-zA-Z0-9-]+)>|<([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g
  for (const m of html.matchAll(token)) {
    const [, close, open, rawAttrs, text] = m
    if (close) {
      if (stack.length > 1) stack.pop()
    } else if (open) {
      const attrs: Record<string, string> = {}
      for (const a of rawAttrs.matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) attrs[a[1]] = a[2]
      const el = new FakeElement(open, attrs)
      stack.at(-1)!.append(el)
      if (!rawAttrs.trimEnd().endsWith('/')) stack.push(el)
    } else if (text) {
      stack.at(-1)!.append(new FakeNode('#text', text))
    }
  }
  return frag
}

class FakeTemplate {
  content = new FakeFragment()
  set innerHTML(html: string) {
    this.content = parseHtml(html)
  }
}

class FakeInput extends FakeElement {
  value = ''
  checked = false
}

class FakeTextArea extends FakeElement {
  value = ''
}

function withDom(run: (host: FakeElement) => Promise<void> | void): Promise<void> {
  const g = globalThis as Record<string, unknown>
  const saved = {
    document: g.document,
    Element: g.Element,
    HTMLInputElement: g.HTMLInputElement,
    HTMLTextAreaElement: g.HTMLTextAreaElement,
    getComputedStyle: g.getComputedStyle
  }
  const root = new FakeElement('div')
  root.connectedRoot = true
  g.Element = FakeElement
  g.HTMLInputElement = FakeInput
  g.HTMLTextAreaElement = FakeTextArea
  g.getComputedStyle = () => ({ opacity: '0.5', transform: 'none', getPropertyValue: () => '' })
  g.document = {
    activeElement: null,
    documentElement: root,
    createElement: (tag: string) => (tag === 'template' ? new FakeTemplate() : new FakeElement(tag))
  }
  const host = new FakeElement('div')
  root.append(host)
  return Promise.resolve(run(host)).finally(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete g[k]
      else g[k] = v
    }
  })
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const openMarkup = '<div class="menu" data-menu="sort"><button class="menu-button" aria-expanded="true">Sort</button><div class="menu-list">Option</div></div>'
const closedMarkup = '<div class="menu" data-menu="sort"><button class="menu-button" aria-expanded="false">Sort</button></div>'

test('repaint: reopening a closing .menu-list after its leave animation resolves keeps the list connected', async () => {
  await withDom(async (host) => {
    repaint(host as unknown as HTMLElement, openMarkup)
    const list = host.querySelector('.menu-list')!
    assert.ok(list && list.isConnected)

    // Close the menu: leave() starts a leave animation on `list`.
    repaint(host as unknown as HTMLElement, closedMarkup)
    assert.ok(list.classList.contains('is-closing'))
    const leaveAnim = list.anims.at(-1)!

    // Leave animation finishes (queuing its .then microtask) BEFORE repaint reopens the menu.
    leaveAnim.resolve()
    repaint(host as unknown as HTMLElement, openMarkup)
    assert.ok(!list.classList.contains('is-closing'))
    assert.equal(list.inert, false)

    await flush()
    assert.equal(list.isConnected, true, 'reopened .menu-list must not be removed by stale leave microtask')
    assert.equal(host.querySelector('.menu-list'), list)
  })
})

test('repaint: close -> reopen -> close ignores stale first leave microtask and removes only on the second leave', async () => {
  await withDom(async (host) => {
    repaint(host as unknown as HTMLElement, openMarkup)
    const list = host.querySelector('.menu-list')!

    // First close
    repaint(host as unknown as HTMLElement, closedMarkup)
    const firstLeave = list.anims.at(-1)!
    // First leave resolves before reopen queues its microtask
    firstLeave.resolve()

    // Reopen then close again immediately before microtasks flush
    repaint(host as unknown as HTMLElement, openMarkup)
    repaint(host as unknown as HTMLElement, closedMarkup)
    const secondLeave = list.anims.at(-1)!
    assert.notEqual(secondLeave, firstLeave)
    assert.ok(list.classList.contains('is-closing'))

    await flush()
    assert.equal(list.isConnected, true, 'stale first leave must not remove list while second leave is running')

    secondLeave.resolve()
    await flush()
    assert.equal(list.isConnected, false, 'second leave removes list once it finishes')
  })
})
