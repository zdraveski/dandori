import { assert, test } from 'orca/testing'
import { menuHtml, menuId, menuListHtml, menuOptionId } from './view'

// Menus keep focus on their trigger (or field) while arrows move a highlight; aria-activedescendant tells a screen reader which option that is.

const items = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Gamma' }
]

const attr = (html: string, tag: RegExp, name: string): string | null => {
  const el = tag.exec(html)?.[0] ?? ''
  return new RegExp(`\\s${name}="([^"]*)"`).exec(el)?.[1] ?? null
}
const trigger = /<button class="menu-button"[^>]*>/

test('menus: each option has a stable id from the menu name and its place', () => {
  const html = menuListHtml('scope', items, 'a', 1)
  assert.deepEqual([...html.matchAll(/role="option"[^>]*?\sid="([^"]+)"|\sid="([^"]+)"[^>]*role="option"/g)].map((m) => m[1] ?? m[2]), [
    'menu-scope-0',
    'menu-scope-1',
    'menu-scope-2'
  ])
  assert.equal(attr(html, /<div class="menu-list"[^>]*>/, 'id'), 'menu-scope-list')
  assert.equal(menuListHtml('scope', items, 'a', 1), html, 'the same menu draws the same ids')
})

test('menus: an open menu points its trigger at the list and the highlighted option', () => {
  const html = menuHtml('scope', 'All', items, 'a', true, 2, 'scope', 'Focus')
  assert.equal(attr(html, trigger, 'role'), 'combobox')
  assert.equal(attr(html, trigger, 'aria-controls'), 'menu-scope-list')
  assert.equal(attr(html, trigger, 'aria-activedescendant'), 'menu-scope-2')
  assert.match(html, /id="menu-scope-2"[^>]*>|<button[^>]*id="menu-scope-2"/)
})

test('menus: the highlight moving moves aria-activedescendant with it', () => {
  assert.equal(attr(menuHtml('scope', 'All', items, 'a', true, 0), trigger, 'aria-activedescendant'), 'menu-scope-0')
  assert.equal(attr(menuHtml('scope', 'All', items, 'a', true, 1), trigger, 'aria-activedescendant'), 'menu-scope-1')
})

test('menus: no highlight or a closed menu points nowhere', () => {
  const none = menuHtml('scope', 'All', items, 'a', true, -1)
  assert.equal(attr(none, trigger, 'aria-controls'), 'menu-scope-list')
  assert.equal(attr(none, trigger, 'aria-activedescendant'), null)
  const closed = menuHtml('scope', 'All', items, 'a', false, 1)
  assert.equal(attr(closed, trigger, 'role'), 'combobox')
  assert.equal(attr(closed, trigger, 'aria-controls'), null)
  assert.equal(attr(closed, trigger, 'aria-activedescendant'), null)
})

test('menus: a list holds only options and presentation, and Tab does not stop on it', () => {
  const list = menuListHtml('row:a', [{ value: 'a', label: 'Alpha', group: 'First' }, { value: 'b', label: 'Beta', divider: true }], '', 0)
  assert.deepEqual([...new Set([...list.matchAll(/\srole="([^"]+)"/g)].map((m) => m[1]))].sort(), ['listbox', 'option', 'presentation'])
  assert.equal(attr(list, /<div class="menu-list"[^>]*>/, 'tabindex'), '-1')
  assert.equal(attr(menuListHtml('terms', [], '', -1, 'None'), /<div class="menu-list"[^>]*>/, 'tabindex'), '-1', 'an empty one too')
})

test('menus: names with spaces or colons make valid, distinct ids', () => {
  const a = menuId('proj:My web')
  const b = menuId('proj:My_web')
  assert.match(a, /^[A-Za-z][\w-]*$/)
  assert.match(b, /^[A-Za-z][\w-]*$/)
  assert.notEqual(a, b)
  assert.equal(menuOptionId('proj:My web', 3), `${a}-3`)
})
