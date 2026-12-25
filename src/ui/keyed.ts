// A redrawn list or board keeps the rows that did not change, so only what changed is styled and laid out again.

/** What one patch replaced: the old nodes still stand (hand on what must survive), then are removed. */
export type Patched = { gone: ChildNode[]; fresh: ChildNode[] }

const ITEM = '[data-drag-id]'
/** A field's typed value and ticked box are no attributes, so equal markup does not mean an equal field. */
const FIELDS = 'input, textarea, select'

const isElement = (node: Node): node is Element => node.nodeType === 1

function keyOf(node: Node): string {
  if (!isElement(node)) return node.nodeName
  const own =
    node.getAttribute('data-drag-id') ??
    node.getAttribute('data-drop-status') ??
    node.getAttribute('data-group') ??
    node.getAttribute('data-menu') ??
    node.getAttribute('id') ??
    ''
  return `${node.nodeName} ${own} ${node.getAttribute('class')?.split(' ')[0] ?? ''}`
}

type Parent = Element & { moveBefore?: (node: Node, child: Node | null) => void }

/**
 * Brings `node`'s children in line with `next`'s: an equal one stays where it is, a box of rows is patched inside, the rest
 * comes from `next`. Replaced nodes are only listed in `out.gone`; `attributes` copies a kept box's new attributes over.
 */
export function patch(node: Element, next: Element, attributes: (node: Element, next: Element) => void, out: Patched = { gone: [], fresh: [] }): Patched {
  const have = new Map<string, ChildNode[]>()
  for (const child of node.childNodes) {
    const key = keyOf(child)
    const same = have.get(key)
    if (same) same.push(child)
    else have.set(key, [child])
  }
  const kept = new Set<Node>()
  const placed = [...next.childNodes].map((want): ChildNode => {
    const old = have.get(keyOf(want))?.shift()
    if (!old) return want
    if (old.isEqualNode(want) && !(isElement(old) && (old.matches(FIELDS) || old.querySelector(FIELDS)))) {
      kept.add(old)
      return old
    }
    if (isElement(old) && isElement(want) && !old.matches(ITEM) && old.querySelector(ITEM)) {
      attributes(old, want)
      patch(old, want, attributes, out)
      kept.add(old)
      return old
    }
    return want
  })
  const leaving = [...node.childNodes].filter((child) => !kept.has(child))
  const skip = new Set<Node>(leaving)
  let cursor = node.firstChild
  for (const put of placed) {
    while (cursor && skip.has(cursor)) cursor = cursor.nextSibling
    if (put === cursor) {
      cursor = cursor.nextSibling
      continue
    }
    // moveBefore keeps focus and running transitions on a kept row that changes place; insertBefore resets them.
    const parent = node as Parent
    if (kept.has(put) && parent.moveBefore) parent.moveBefore(put, cursor)
    else parent.insertBefore(put, cursor)
    if (!kept.has(put)) out.fresh.push(put)
  }
  out.gone.push(...leaving)
  return out
}
