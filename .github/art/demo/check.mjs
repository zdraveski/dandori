// Checks the real panel and board in headless Chrome against the demo host: no Orca, no mouse of yours, no real data.
// node .github/art/demo/check.mjs [check…]   — every check, or those named (bug number or name). Needs Chrome and Node; npx fetches esbuild.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { here, openChrome, root, sleep, writePage } from './chrome.mjs'

const PANEL = [420, 800]
const BOARD = [1280, 800]
const VK = { Enter: 13, Escape: 27, ' ': 32 }

const ok = (cond, message) => {
  if (!cond) throw new Error(message)
}

/** What the checks do in the page, beyond the driver's clicks and typing. */
function helpers(tab) {
  const t = Object.create(tab)
  t.key = async (key) => {
    const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined
    const code = key === ' ' ? 'Space' : key
    await tab.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: VK[key], text })
    await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: VK[key] })
    await sleep(300)
  }
  t.focus = async (selector) => {
    await tab.waitFor((s) => document.querySelector(s), selector)
    await tab.call((s) => document.querySelector(s).focus(), selector)
  }
  /** The mouse's Back button, over `selector`. */
  t.back = async (selector) => {
    const at = await tab.call((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }, selector)
    for (const type of ['mousePressed', 'mouseReleased']) await tab.send('Input.dispatchMouseEvent', { type, ...at, button: 'back', clickCount: 1 })
    await sleep(400)
  }
  t.openTodo = (id) => tab.click(`#list [data-action="open"][data-id="${id}"] .title-text`, '#d-title')
  t.openNote = (id) => tab.click(`[data-note-action="open"][data-id="${id}"]`, '[data-note-action="back"]')
  t.editNote = async (id) => {
    await t.openNote(id)
    await tab.click('[data-note-action="edit"]', 'textarea:not(#d-title)')
  }
  /** Where focus is, as a short name; "body" when it was dropped. */
  t.focused = () => tab.call(() => {
    const e = document.activeElement
    if (!e || e === document.body) return 'body'
    return `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${e.className} ${e.dataset.action ?? e.dataset.noteAction ?? ''} ${e.dataset.id ?? e.dataset.index ?? ''}`
  })
  t.sent = (name) => tab.call((n) => demo.sent.filter((r) => r.name === n), name)
  t.stored = (key) => tab.call((k) => demo.storage[k], key)
  t.text = (selector) => tab.call((s) => document.querySelector(s)?.textContent ?? null, selector)
  return t
}

const EDITOR = '#note-body textarea, textarea.note-area, textarea:not(#d-title)'
const noteBody = async (t, id) => (await t.stored('notes')).find((n) => n.id === id)

const card = (id) => `#board .card[data-drag-id="${id}"]`
const center = (t, selector) => t.call((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }, selector)

/** Before the page's own scripts: `jump(ms)` moves its clock on, and the once-a-minute redraw comes at once. */
const FAST_CLOCK = `{
  const Real = Date, later = setTimeout, every = setInterval
  let shift = 0
  globalThis.jump = (ms) => (shift = ms)
  globalThis.Date = class extends Real {
    constructor(...a) { a.length ? super(...a) : super(Real.now() + shift) }
    static now() { return Real.now() + shift }
  }
  globalThis.setTimeout = (fn, ms, ...a) => later(fn, ms > 1000 ? 200 : ms, ...a)
  globalThis.setInterval = (fn, ms, ...a) => every(fn, ms === 60000 ? 200 : ms, ...a)
}`

/** By bug number in the 2026-12-20 hunt; a name for what guards behaviour no hunted bug broke. */
const CHECKS = {
  88: {
    title: 'a control that removes itself keeps focus in the to-do',
    run: async (t) => {
      // Detaching a sub-issue removes the button that was pressed.
      await t.openTodo('web-2')
      await t.click('.sub-row [data-action="open"][data-id="web-7"] .title-text', '[data-action="parent-detach"]')
      await t.focus('[data-action="parent-detach"]')
      await t.key('Enter')
      ok((await t.sent('todos.update')).some((r) => r.input.parent === null), 'the sub-issue was not detached')
      const now = await t.focused()
      ok(now !== 'body', 'focus fell to the page after the parent was removed')
    }
  },
  92: {
    title: 'the project focus follows a rename made in another view',
    ui: { scope: 'project:Web' },
    run: async (t) => {
      await t.call(() => {
        demo.storage.projects = demo.storage.projects.map((p) => (p.name === 'Web' ? { ...p, name: 'Site' } : p))
        demo.storage.todos = demo.storage.todos.map((x) => (x.project === 'Web' ? { ...x, project: 'Site' } : x))
        demo.changed('projects')
        demo.changed('todos')
      })
      await sleep(600)
      const scope = (await t.stored('ui')).scope
      ok(scope === 'project:Site', `the stored focus is ${scope}`)
      await t.focus('#add')
      await t.type('after the rename')
      await t.key('Enter')
      const [add] = await t.sent('todos.add')
      ok(add, 'nothing was added')
      ok(!/\bWeb\b/.test(JSON.stringify(add.input)), `the add names the old project: ${JSON.stringify(add.input)}`)
    }
  },
  94: {
    title: 'mouse Back while typing Code folder saves it on the to-do it was typed on',
    run: async (t) => {
      await t.openTodo('web-2')
      await t.click('.sub-row [data-action="open"][data-id="web-7"] .title-text')
      await t.waitFor(() => document.querySelector('#d-title').value === 'Details drawer')
      await t.focus('#d-code-folder')
      // The demo runs as this machine's system does: a full path for it.
      const folder = process.platform === 'win32' ? 'C:\\Code\\site' : '/Code/site'
      await t.type(folder)
      await t.back('#d-code-folder')
      const saved = (await t.sent('todos.update')).filter((r) => 'codeFolder' in r.input).map((r) => `${r.input.id}=${r.input.codeFolder}`)
      ok(saved.join() === `web-7=${folder}`, `code folder saved: ${saved.join() || 'nowhere'}`)
    }
  },
  107: {
    title: 'Start waits until the to-do knows its folder',
    seed: { hold: ['todos.folder'] },
    run: async (t) => {
      const disabled = () => t.call(() => document.querySelector('[data-action="session-start"]').disabled)
      await t.openTodo('web-3')
      await t.waitFor(() => document.querySelector('[data-action="session-start"]'))
      ok(await disabled(), 'Start is enabled before todos.folder answered')
      await t.call(() => demo.release('todos.folder'))
      await sleep(400)
      ok(!(await disabled()), 'Start stays disabled after the answer')
    }
  },
  108: {
    title: 'a pending Start does not swallow Start on another to-do',
    seed: { hold: ['todos.start'] },
    run: async (t) => {
      const start = '[data-action="session-start"]:not([disabled])'
      await t.openTodo('web-3')
      await t.click(start)
      await t.click('.d-nav .back', '#list [data-action="open"]')
      await t.openTodo('api-2')
      await t.click(start)
      const ids = (await t.sent('todos.start')).map((r) => r.input.id)
      ok(ids.join() === 'web-3,api-2', `todos.start was asked for: ${ids.join() || 'nothing'}`)
    }
  },
  109: {
    title: 'Copy address and Copy for agent say so',
    run: async (t) => {
      await t.call(() => void (navigator.clipboard.writeText = async () => {}))
      await t.openTodo('web-3')
      const says = (sentence) => t.waitFor((s) => document.querySelector('#announce').textContent === s, sentence)
      await t.click('[data-action="copy-ref"]')
      await says('Address copied.')
      await t.click('[data-action="menu"][data-value="agent-actions"]', '[data-value="copy-handoff"]')
      await t.click('[data-value="copy-handoff"]')
      await says('Copied for agent.')
    }
  },
  115: {
    title: 'a note over 64 KB saves, in messages Orca accepts',
    notesUi: {},
    run: async (t) => {
      await t.editNote('release')
      await t.focus(EDITOR)
      // Long lines, few of them: Chrome slows with the square of the newlines one insert holds.
      await t.type(`${'é line of a long note '.repeat(40)}\n`.repeat(100))
      await sleep(3000)
      const { body } = await noteBody(t, 'release')
      ok(body.length > 80_000, `stored body is ${body.length} characters`)
      const big = (await t.call(() => demo.sent.map((r) => r.bytes))).filter((b) => b > 65_536)
      ok(big.length === 0, `messages Orca refuses: ${big.join()}`)
    }
  },
  116: {
    title: 'ticking a note checklist box with Space keeps focus on it',
    notesUi: {},
    run: async (t) => {
      await t.openNote('release')
      await t.focus('[data-action="check-item"][data-index="2"]')
      await t.key(' ')
      await sleep(600)
      ok((await noteBody(t, 'release')).body.includes('[x] Tag the release'), 'Space did not tick the box')
      const now = await t.focused()
      ok(/check-item 2$/.test(now), `focus is on ${now}`)
    }
  },
  117: {
    title: 'opening a note and going back by keyboard keeps focus in the pane',
    notesUi: {},
    run: async (t) => {
      await t.focus('[data-note-action="open"][data-id="api-ideas"]')
      await t.key('Enter')
      const opened = await t.focused()
      ok(opened !== 'body', 'focus fell to the page on opening the note')
      await t.focus('[data-note-action="back"]')
      await t.key('Enter')
      const back = await t.focused()
      ok(/open api-ideas$/.test(back), `after Back, focus is on ${back}`)
    }
  },
  118: {
    title: 'an open editor does not overwrite what another view saved',
    notesUi: {},
    run: async (t) => {
      await t.editNote('release')
      await t.call(() => {
        demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'release' ? { ...n, body: 'saved by the other view', updatedAt: Date.now() } : n))
        demo.changed('notes')
      })
      await sleep(600)
      await t.focus(EDITOR)
      await t.type(' typed here')
      await sleep(3000)
      const { body } = await noteBody(t, 'release')
      ok(body.includes('saved by the other view'), `the other view's text is gone: ${JSON.stringify(body.slice(0, 80))}`)
    }
  },
  119: {
    title: 'changing only the title leaves a newer body alone',
    notesUi: {},
    run: async (t) => {
      await t.editNote('release')
      await t.call(() => void (demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'release' ? { ...n, body: 'newer body', updatedAt: Date.now() } : n))))
      await t.focus('.note-title-input')
      await t.type('New title ')
      await sleep(3000)
      const note = await noteBody(t, 'release')
      ok(note.title.includes('New title'), `title is ${note.title}`)
      ok(note.body === 'newer body', `body was overwritten: ${JSON.stringify(note.body.slice(0, 60))}`)
    }
  },
  121: {
    title: 'Escape that cancels an input method keeps the note editor open',
    notesUi: {},
    run: async (t) => {
      await t.editNote('release')
      const escape = (isComposing) => t.call((s, c) => document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: c })), EDITOR, isComposing)
      const open = () => t.call((s) => !!document.querySelector(s), EDITOR)
      await t.focus(EDITOR)
      await escape(true)
      await sleep(400)
      ok(await open(), 'the composing Escape closed the editor')
      await escape(false)
      await sleep(400)
      ok(!(await open()), 'a plain Escape no longer closes it (the check proves nothing)')
    }
  },
  122: {
    title: 'Needs you leaves out an agent whose terminal is gone',
    seed: { story: true, gone: ['term-codex'] },
    ui: { filter: 'needs' },
    run: async (t) => {
      await sleep(600)
      const shown = await t.call(() => [...document.querySelectorAll('#list [data-action="open"]')].map((e) => e.dataset.id))
      ok(!shown.includes('api-3'), `listed: ${shown.join()}`)
      const count = (await t.text('#tab-needs'))?.replace(/\D/g, '')
      ok(count === '1', `the tab counts ${count}, the list holds ${new Set(shown).size}`)
    }
  },
  123: {
    title: 'a label typed and left is added, and its cross still works on the same click',
    run: async (t) => {
      // The labels of the last change sent.
      const labels = async () => (await t.sent('todos.update')).filter((r) => 'tags' in r.input).at(-1)?.input.tags.join() ?? 'nothing sent'
      await t.openTodo('api-1')
      await t.focus('#d-tag-add')
      await t.type('test')
      await t.click('#d-title')
      await sleep(300)
      ok((await labels()) === 'security,test', `after leaving the field: ${await labels()}`)
      await t.focus('#d-tag-add')
      await t.type('docs')
      await t.click('#d-labels [data-action="tag-remove"][data-tag="security"]')
      await sleep(300)
      ok((await labels()) === 'test,docs', `after a click on a cross: ${await labels()}`)
    }
  },
  124: {
    title: 'a sub-issue or a link typed and left is added',
    run: async (t) => {
      await t.openTodo('web-2')
      await t.focus('#d-sub-add')
      await t.type('Ship it')
      await t.click('#d-title')
      const added = (await t.sent('todos.add')).map((r) => `${r.input.parent}=${r.input.text}`)
      ok(added.join() === 'web-2=Ship it', `sub-issues sent: ${added.join() || 'none'}`)
      await t.focus('#d-link-add')
      await t.type('acme/web#7')
      await t.click('#d-title')
      const links = (await t.sent('todos.update')).filter((r) => 'links' in r.input).at(-1)?.input.links.join()
      ok(/acme\/web/.test(links ?? ''), `links sent: ${links ?? 'none'}`)
    }
  },
  125: {
    title: 'text that is no link says so under the field and stays with its to-do',
    run: async (t) => {
      const shown = () => t.call(() => {
        const p = document.querySelector('#d-link-error')
        return p && !p.hidden ? p.textContent : ''
      })
      const value = () => t.call(() => document.querySelector('#d-link-add').value)
      await t.openTodo('web-2')
      await t.focus('#d-link-add')
      await t.type('dsdsds')
      await t.click('#d-title')
      ok(/Not a link: dsdsds/.test(await shown()), `under the field: "${await shown()}"`)
      await t.focus('#d-link-add')
      await t.type('x')
      ok((await shown()) === '', 'the message stayed after typing again')
      await t.click('#d-title')
      await t.click('.sub-row [data-action="open"][data-id="web-7"] .title-text')
      await t.waitFor(() => document.querySelector('#d-title').value === 'Details drawer')
      ok((await value()) === '' && (await shown()) === '', `on the next to-do: field "${await value()}", message "${await shown()}"`)
    }
  },
  126: {
    title: 'the due buttons say on hover which day they set',
    run: async (t) => {
      await t.openTodo('web-2')
      const tips = await t.call(() => [...document.querySelectorAll('#d-due-row .due-pick')].map((b) => b.title))
      ok(tips.length === 3 && tips.every((tip) => /^Due \w{3} \d{1,2} \w{3}/.test(tip)), `tooltips: ${JSON.stringify(tips)}`)
      ok(await t.call(() => document.querySelector('#d-due-clear').title !== ''), 'Clear has no tooltip')
    }
  },
  127: {
    title: 'Stop asks first, then closes the agent; a done to-do offers no Start',
    run: async (t) => {
      await t.openTodo('web-2')
      const has = (sel) => t.call((s) => !!document.querySelector(s), sel)
      await t.click('[data-action="stop-ask"]', '[data-action="stop-confirm"]')
      ok((await t.sent('todos.stopSession')).length === 0, 'stopped before it asked')
      ok(await t.call(() => document.activeElement?.dataset.action === 'stop-cancel'), 'focus is not on Cancel')
      await t.click('[data-action="stop-cancel"]')
      ok(!(await has('[data-action="stop-confirm"]')), 'Cancel left the warning up')
      await t.click('[data-action="stop-ask"]', '[data-action="stop-confirm"]')
      await t.click('[data-action="stop-confirm"]')
      ok((await t.sent('todos.stopSession')).length === 1, 'Stop was not asked for')
      await t.waitFor(() => !document.querySelector('[data-action="stop-ask"]'))
      await t.call(() => {
        demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'web-2' ? { ...x, status: 'done', doneAt: Date.now() } : x))
        demo.changed('todos')
      })
      await t.waitFor(() => !document.querySelector('[data-action="session-start"]'))
      ok(await t.call(() => document.querySelector('#d-prompt').hidden), 'the prompt of a done to-do still shows')
    }
  },
  128: {
    title: 'a folder that cannot be used stays in its field and says why under it',
    run: async (t) => {
      await t.openTodo('web-2')
      await t.focus('#d-code-folder')
      await t.type('ghjghj')
      await t.call(() => document.querySelector('#d-code-folder').blur())
      await t.waitFor(() => !document.querySelector('#d-code-folder-error').hidden)
      const kept = await t.call(() => [document.querySelector('#d-code-folder').value, document.querySelector('#d-code-folder-error').textContent])
      ok(kept[0] === 'ghjghj' && /full path/.test(kept[1]), `field and message: ${JSON.stringify(kept)}`)
      ok((await t.sent('todos.update')).every((r) => !('codeFolder' in r.input)), 'the bad folder was saved')
      await t.focus('#d-code-folder')
      await t.call(() => document.querySelector('#d-code-folder').select())
      await t.type('C:\\Code\\web')
      await t.call(() => document.querySelector('#d-code-folder').blur())
      await t.waitFor(() => document.querySelector('#d-code-folder-error').hidden)
    }
  },
  129: {
    title: 'a refused default folder or project folder says why under its field, on leaving it for a click elsewhere too',
    run: async (t) => {
      const open = async () => {
        await t.click('[data-menu="more"] .menu-button', '[data-action="menu-pick"][data-value="settings"]')
        await t.click('[data-action="menu-pick"][data-value="settings"]', '#s-folder')
      }
      await open()
      await t.focus('#s-folder')
      await t.call(() => document.querySelector('#s-folder').select())
      await t.type('../x')
      await t.call(() => document.querySelector('#s-folder').blur())
      await t.waitFor(() => !!document.querySelector('.settings .error'))
      const shown = await t.call(() => [document.querySelector('#s-folder').value, document.querySelector('.settings .error').textContent])
      ok(shown[0] === '../x', `the refused default folder is gone: ${JSON.stringify(shown)}`)
      await t.click('[data-action="open-projects"]', '.proj-path')
      const first = '.proj-path:not(.proj-check)'
      await t.focus(first)
      await t.type('ghjghj')
      // Leaving for the check field beside it: the reason shows and the typing moves on.
      await t.click('.proj-path.proj-check', '.proj-code-error')
      const kept = await t.call((sel) => [document.querySelector(sel).value, document.querySelector('.proj-code-error').textContent, document.activeElement.className], first)
      ok(kept[0] === 'ghjghj' && /full path/.test(kept[1]), `field and message: ${JSON.stringify(kept)}`)
      ok(/proj-check/.test(kept[2]), `focus after the click: ${JSON.stringify(kept[2])}`)
    }
  },
  130: {
    title: 'Open large and Board view stay on the title’s row in a narrow panel',
    run: async (t) => {
      const url = await t.call(() => location.href)
      for (const width of [334, 290, 240]) {
        await t.open(url, [width, 800], 1)
        await t.waitFor(() => !!document.querySelector('[data-action="expand"]'))
        const [shown, tops, right] = await t.call(() => {
          const boxes = [...document.querySelectorAll('.head-actions button')].map((b) => b.getBoundingClientRect())
          return [boxes.filter((r) => r.width >= 24).length, [...new Set(boxes.map((r) => Math.round(r.top)))], Math.max(...boxes.map((r) => r.right))]
        })
        ok(shown >= 4 && tops.length === 1 && right <= width, `${width}px: ${shown} buttons, rows ${tops}, right edge ${right}`)
      }
    }
  },
  131: {
    title: 'a Stop warning whose agent finished takes no Escape and does not come back',
    run: async (t) => {
      await t.openTodo('web-2')
      const agent = (state) => t.call((s) => {
        demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'web-2' ? { ...x, sessions: x.sessions.map((y) => ({ ...y, state: s })) } : x))
        demo.changed('todos')
      }, state)
      const warned = () => t.call(() => !!document.querySelector('[data-action="stop-confirm"]'))
      const finish = async () => {
        await t.click('[data-action="stop-ask"]', '[data-action="stop-confirm"]')
        await agent('done')
        await t.waitFor(() => !document.querySelector('[data-action="stop-confirm"]'))
      }
      await finish()
      await agent('working')
      await t.waitFor(() => !!document.querySelector('[data-action="stop-ask"]'))
      ok(!(await warned()), 'the warning came back by itself')
      await finish()
      await t.press('Escape', 27)
      ok(await t.call(() => document.querySelector('#details-view').hidden), 'a warning nobody sees took the Escape')
    }
  },
  89: {
    title: 'a due chip on the board moves on with the date',
    page: 'board',
    before: FAST_CLOCK,
    run: async (t) => {
      // No agent at work: nothing else would keep the minute clock going.
      await t.call(() => {
        demo.storage.todos = demo.storage.todos.map((x) => ({ ...x, sessions: [] }))
        demo.changed('todos')
      })
      await t.waitFor(() => !document.querySelector('#board .session-chip[data-working]'))
      const today = await t.text(`${card('web-3')} [data-due]`)
      await t.call(() => jump(86_400_000))
      await t.waitFor((s, was) => document.querySelector(s).textContent !== was, `${card('web-3')} [data-due]`, today)
    }
  },
  97: {
    title: 'a right-click on a board card opens its menu at the pointer',
    page: 'board',
    run: async (t) => {
      const at = await center(t, card('web-1'))
      for (const type of ['mousePressed', 'mouseReleased']) await t.send('Input.dispatchMouseEvent', { type, ...at, button: 'right', clickCount: 1 })
      await sleep(400)
      const menu = await t.call((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && r.width ? { x: r.x, y: r.y } : null }, `${card('web-1')} .menu-list`)
      ok(menu, 'no menu opened on the card')
      ok(Math.abs(menu.x - at.x) < 8 && Math.abs(menu.y - at.y) < 8, `menu at ${Math.round(menu.x)},${Math.round(menu.y)}, pointer at ${Math.round(at.x)},${Math.round(at.y)}`)
    }
  },
  'board-drag': {
    title: 'a card dragged to another column is saved with that status',
    page: 'board',
    run: async (t) => {
      // Headless Chrome starts no drag from the mouse: the page gets the drag events themselves.
      await t.call((from, to) => {
        const item = document.querySelector(from)
        const zone = document.querySelector(to)
        const r = zone.getBoundingClientRect()
        const init = { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: r.x + r.width / 2, clientY: r.bottom - 5 }
        item.dispatchEvent(new DragEvent('dragstart', init))
        zone.dispatchEvent(new DragEvent('dragover', init))
        zone.dispatchEvent(new DragEvent('drop', init))
        item.dispatchEvent(new DragEvent('dragend', init))
      }, card('web-3'), '#board [data-drop-status="review"]')
      await sleep(300)
      const moves = (await t.sent('todos.move')).map((r) => `${r.input.id}=${r.input.status}`)
      ok(moves.join() === 'web-3=review', `moves sent: ${moves.join() || 'none'}`)
    }
  },
  'board-drawer': {
    title: 'Escape closes the card drawer and gives focus back to the card',
    page: 'board',
    run: async (t) => {
      await t.click(`${card('web-3')} .card-title`, '#d-title')
      await t.key('Escape')
      ok(await t.call(() => document.querySelector('#details-view').hidden), 'the drawer stayed open')
      const now = await t.focused()
      ok(now.includes('web-3'), `focus is on ${now}`)
    }
  }
}

const only = process.argv.slice(2)
const unknown = only.filter((name) => !CHECKS[name])
if (unknown.length) throw new Error(`no check ${unknown.join()}; there are ${Object.keys(CHECKS).join()}`)

const bundles = mkdtempSync(join(tmpdir(), 'dandori-check-'))
let failed = 0
try {
  const built = spawnSync(`npx -y esbuild@0.25.10 "${join(here, 'panel.ts')}" "${join(here, 'board.ts')}" --bundle --format=iife "--outdir=${bundles}" --log-level=error`, { shell: true, stdio: 'inherit', cwd: root })
  if (built.status !== 0) throw new Error('esbuild failed')
  const pages = { panel: writePage(bundles, 'panel'), board: writePage(bundles, 'board') }
  const tab = await openChrome()
  try {
    await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    // Without it a check's `before` script never runs.
    await tab.send('Page.enable')
    const t = helpers(tab)
    for (const [name, check] of Object.entries(CHECKS)) {
      if (only.length && !only.includes(name)) continue
      const label = /^\d/.test(name) ? `#${name}` : name
      let script
      try {
        if (check.before) script = await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: check.before })
        const seed = { theme: 'light', ...check.seed, ui: { filter: 'all', ...check.ui }, notesUi: { collapsed: !check.notesUi, ...check.notesUi } }
        await tab.open(`${pages[check.page ?? 'panel']}#${encodeURIComponent(JSON.stringify(seed))}`, check.page === 'board' ? BOARD : PANEL, 1)
        await tab.waitFor(() => document.querySelector('[data-action="open"]'))
        await sleep(300)
        await check.run(t)
        console.log(`pass  ${label} ${check.title}`)
      } catch (error) {
        failed++
        console.log(`FAIL  ${label} ${check.title}\n      ${error.message.split('\n')[0].slice(0, 300)}`)
      } finally {
        if (script) await tab.send('Page.removeScriptToEvaluateOnNewDocument', script)
      }
    }
  } finally {
    await tab.close()
  }
} finally {
  rmSync(bundles, { recursive: true, force: true, maxRetries: 5 })
}
console.log(failed ? `${failed} failed` : 'All checks passed')
process.exitCode = failed ? 1 : 0
