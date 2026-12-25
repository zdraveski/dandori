import { assert, test } from 'orca/testing'
import { patch } from './keyed'

/** Only what the patch asks of an element: its tag, attributes and children. */
class Fake {
  nodeType = 1
  parent: Fake | null = null
  childNodes: Fake[] = []
  constructor(readonly nodeName: string, readonly attrs: Record<string, string> = {}, kids: Fake[] = []) {
    for (const kid of kids) this.insertBefore(kid, null)
  }
  get firstChild(): Fake | null {
    return this.childNodes[0] ?? null
  }
  get nextSibling(): Fake | null {
    return this.parent?.childNodes[this.parent.childNodes.indexOf(this) + 1] ?? null
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }
  matches(selector: string): boolean {
    return selector === '[data-drag-id]' ? 'data-drag-id' in this.attrs : selector.split(', ').includes(this.nodeName.toLowerCase())
  }
  querySelector(selector: string): Fake | null {
    for (const kid of this.childNodes) {
      const found = kid.matches(selector) ? kid : kid.querySelector(selector)
      if (found) return found
    }
    return null
  }
  isEqualNode(other: Fake): boolean {
    return this.shape() === other.shape()
  }
  shape(): string {
    return JSON.stringify([this.nodeName, this.attrs, this.childNodes.map((kid) => kid.shape())])
  }
  insertBefore(node: Fake, before: Fake | null): void {
    node.remove()
    node.parent = this
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node)
  }
  remove(): void {
    this.parent?.childNodes.splice(this.parent.childNodes.indexOf(this), 1)
    this.parent = null
  }
}

const row = (id: string, title = id, kids: Fake[] = []): Fake => new Fake('DIV', { 'data-drag-id': id, class: 'row', title }, kids)
const items = (status: string, ...rows: Fake[]): Fake => new Fake('DIV', { 'data-drop-status': status, class: 'items' }, rows)
const list = (...kids: Fake[]): Fake => new Fake('DIV', { id: 'list' }, kids)

function run(node: Fake, next: Fake) {
  const out = patch(node as unknown as Element, next as unknown as Element, () => {})
  for (const gone of out.gone) (gone as unknown as Fake).remove()
  return out as unknown as { gone: Fake[]; fresh: Fake[] }
}

test('patch: an unchanged row keeps its element; a changed, added or removed one is replaced', () => {
  const [a, b, c] = [row('a'), row('b'), row('c')]
  const box = items('ready', a, b, c)
  const root = list(box)
  const next = list(items('ready', row('new'), row('a'), row('b', 'edited')))
  const out = run(root, next)
  assert.equal(root.childNodes[0], box, 'the box of rows stays')
  assert.deepEqual(box.childNodes.map((r) => r.attrs['data-drag-id']), ['new', 'a', 'b'])
  assert.equal(box.childNodes[1], a)
  assert.notEqual(box.childNodes[2], b)
  assert.deepEqual(out.gone, [b, c])
  assert.equal(out.fresh.length, 2)
})

test('patch: rows that change order keep their elements; a row with a field is always drawn anew', () => {
  const [a, b] = [row('a'), row('b')]
  const field = row('f', 'f', [new Fake('INPUT')])
  const root = list(items('ready', a, b, field))
  run(root, list(items('ready', row('b'), row('a'), row('f', 'f', [new Fake('INPUT')]))))
  const [first, second, third] = (root.childNodes[0] as Fake).childNodes
  assert.equal(first, b)
  assert.equal(second, a)
  assert.notEqual(third, field)
})

test('patch: data-group keyed .group-items boxes keep identity and row elements when an earlier group disappears', () => {
  const groupBox = (group: string, ...rows: Fake[]): Fake => new Fake('DIV', { class: 'group-items', role: 'group', 'data-group': group }, rows)
  const heading = (id: string, text: string): Fake => new Fake('H2', { class: 'group', id, 'data-kind': text })
  const [a1, b1, b2] = [row('a1'), row('b1'), row('b2')]
  const alphaHead = heading('group-proj-proj%3Aalpha', 'proj:alpha')
  const alphaBox = groupBox('proj:alpha', a1)
  const betaHead = heading('group-proj-proj%3Abeta', 'proj:beta')
  const betaBox = groupBox('proj:beta', b1, b2)
  const root = list(alphaHead, alphaBox, betaHead, betaBox)

  const next = list(heading('group-proj-proj%3Abeta', 'proj:beta'), groupBox('proj:beta', row('b1'), row('b2')))
  const out = run(root, next)
  assert.deepEqual(out.fresh, [], 'no new nodes inserted')
  assert.deepEqual(out.gone, [alphaHead, alphaBox], 'only the removed group heading and container are gone')
  assert.equal(root.childNodes[0], betaHead)
  assert.equal(root.childNodes[1], betaBox)
  assert.equal(betaBox.childNodes[0], b1)
  assert.equal(betaBox.childNodes[1], b2)
})
