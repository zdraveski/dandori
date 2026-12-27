// Checks the real panel and board in headless Chrome against the demo host: no Orca, no mouse of yours, no real data.
// node .github/art/demo/check.mjs [check…]   — every check, or those named (bug number or name). Needs Chrome and Node; npx fetches esbuild.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { here, openChrome, root, serveBundles, sleep } from './chrome.mjs'

const PANEL = [420, 800]
const BOARD = [1280, 800]
const VK = { Enter: 13, Escape: 27, ' ': 32, Tab: 9, ArrowUp: 38, ArrowDown: 40 }

const ok = (cond, message) => {
  if (!cond) throw new Error(message)
}

/** What the checks do in the page, beyond the driver's clicks and typing. */
function helpers(tab) {
  const t = Object.create(tab)
  t.waitFor = async (fn, ...args) => {
    const opts = typeof fn === 'object' && fn !== null ? fn : null
    const check = opts ? args.shift() : fn
    const ms = opts?.timeout ?? 5000
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await tab.call(check, ...args)) return
    throw new Error(`Timed out waiting for ${check} ${JSON.stringify(args)}`)
  }
  t.key = async (key) => {
    if (!(key in VK)) throw new Error(`t.key: unknown key ${JSON.stringify(key)}`)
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

/** Focuses `selector` as the keyboard does. Gives the sides on which its ring is cut off, by a box that hides or scrolls its overflow or by the window. */
const ringCut = (t, selector) =>
  t.call((s) => {
    const el = document.querySelector(s)
    el.scrollIntoView({ block: 'center' })
    if (document.activeElement === el) el.blur()
    el.focus({ focusVisible: true })
    const css = getComputedStyle(el)
    if (!el.matches(':focus-visible') || css.outlineStyle === 'none') return 'every side: there is no ring'
    const grow = parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset)
    const r = el.getBoundingClientRect()
    const boxes = [{ top: 0, left: 0, right: innerWidth, bottom: innerHeight }]
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') boxes.push(p.getBoundingClientRect())
    const cut = {
      top: boxes.some((b) => r.top - grow < b.top - 0.1),
      right: boxes.some((b) => r.right + grow > b.right + 0.1),
      bottom: boxes.some((b) => r.bottom + grow > b.bottom + 0.1),
      left: boxes.some((b) => r.left - grow < b.left - 0.1)
    }
    return Object.keys(cut).filter((side) => cut[side]).join()
  }, selector)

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
  'chrome-cleanup': {
    title: 'the Chrome of these checks leaves no profile behind, after a normal end or a failed start',
    run: async () => {
      // A temporary folder of its own: other runs make profiles too.
      const temp = mkdtempSync(join(tmpdir(), 'dandori-check-temp-'))
      const names = ['TEMP', 'TMP', 'TMPDIR']
      const before = names.map((name) => process.env[name])
      const { fetch } = globalThis
      try {
        for (const name of names) process.env[name] = temp
        const other = await openChrome()
        await other.close()
        ok(!readdirSync(temp).some((f) => f.startsWith('dandori-chrome-')), 'a profile stayed after a normal end')
        globalThis.fetch = () => Promise.reject(new Error('no answer'))
        const error = await openChrome().then(() => null, (e) => e.message)
        ok(error === 'no answer', `the start gave ${error}`)
        // Windows keeps the files of a running Chrome: none left, none running.
        ok(!readdirSync(temp).some((f) => f.startsWith('dandori-chrome-')), 'a profile stayed after a failed start')
      } finally {
        globalThis.fetch = fetch
        names.forEach((name, i) => (before[i] === undefined ? delete process.env[name] : (process.env[name] = before[i])))
        rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
      }
    }
  },
  'chrome-errors': {
    title: 'boot exceptions, runtime exceptions, unhandled rejections and console.error are caught by assertClean, and unknown keys fail t.key',
    run: async (t) => {
      const url = await t.call(() => location.href)
      const unknown = await t.key('NoSuchKey').then(() => null, (e) => e.message)
      ok(/unknown key/.test(unknown ?? ''), `unknown key gave ${JSON.stringify(unknown)}`)
      // Boot-time exception must survive tab.open() and fail assertClean().
      const boot = await t.send('Page.addScriptToEvaluateOnNewDocument', { source: `throw new Error('boot-boom')` })
      try {
        await t.open(url, PANEL, 1)
      } finally {
        await t.send('Page.removeScriptToEvaluateOnNewDocument', boot)
      }
      let bootErr = null
      try {
        t.assertClean('boot')
      } catch (e) {
        bootErr = e.message
      }
      ok(/boot-boom/.test(bootErr ?? ''), `boot error was not caught: ${JSON.stringify(bootErr)}`)
      // Clean navigation clears prior errors, then runtime errors and console.error are caught.
      await t.open(url, PANEL, 1)
      await t.waitFor(() => document.querySelector('[data-action="open"]'))
      t.assertClean('clean-reload')
      await t.call(() => {
        setTimeout(() => { throw new Error('async-boom') }, 0)
        Promise.reject(new Error('reject-boom'))
        console.error('console-boom')
      })
      await sleep(100)
      let runErr = null
      try {
        t.assertClean('runtime')
      } catch (e) {
        runErr = e.message
      }
      ok(/async-boom/.test(runErr ?? '') && /reject-boom/.test(runErr ?? '') && /console-boom/.test(runErr ?? ''), `runtime errors missed: ${JSON.stringify(runErr)}`)
    }
  },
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
  'keys-undo': {
    title: 'Undo pressed by keyboard leaves focus on something shown, also when the to-do has no row in view',
    ui: { filter: 'done' },
    run: async (t) => {
      await t.focus('[data-action="clear"]')
      await t.key('Enter')
      await t.focus('[data-action="clear-confirm"]')
      await t.key('Enter')
      ok(await t.call(() => document.activeElement.textContent.trim() === 'Undo'), `after Delete, focus is on ${await t.focused()}`)
      await t.key('Enter')
      ok(/title.* open /.test(await t.focused()), `after undoing Clear done, focus is on ${await t.focused()}`)
      // Un-ticked, it is not in the Done tab.
      await t.click('#tab-active')
      await t.click('#list .row[data-drag-id="web-3"] .status-icon')
      await t.click('#tab-done')
      await t.focus('[data-undo-delete]')
      await t.key('Enter')
      ok(await t.call(() => document.querySelector('#todo-undo').hidden), 'Undo was not pressed')
      ok(/title.* open /.test(await t.focused()), `after undoing a tick from the Done tab, focus is on ${await t.focused()}`)
    }
  },
  'keys-undo-details': {
    title: 'Undo pressed by keyboard with a to-do open puts focus on the status it took back',
    run: async (t) => {
      const undo = async () => {
        await t.focus('[data-undo-delete]')
        await t.key('Enter')
        await sleep(200)
        ok(await t.call(() => document.querySelector('#todo-undo').hidden), 'Undo was not pressed')
      }
      await t.openTodo('web-3')
      await t.focus('#d-status [data-value="done"]')
      await t.key('Enter')
      await undo()
      ok(await t.call(() => document.activeElement.matches('#d-status [aria-checked="true"]:not([data-value="done"])')), `after undoing Done, focus is on ${await t.focused()}`)
      await t.press('Escape', 27)
      await t.openTodo('web-2')
      await t.focus('.sub-row:not(.is-done) .status-icon')
      const sub = await t.focused()
      await t.key('Enter')
      await undo()
      ok((await t.focused()) === sub, `after undoing a sub-issue's tick, focus is on ${await t.focused()}`)
    }
  },
  'keys-delete-none': {
    title: 'Delete all in No project asks with focus on Cancel, and Cancel gives it back',
    run: async (t) => {
      await t.call(() => {
        demo.storage.todos = demo.storage.todos.map((x) => (x.id.startsWith('doc-') ? { ...x, project: null } : x))
        demo.changed('todos')
      })
      await sleep(300)
      await t.click('.menu[data-menu="scope"] > .menu-button', '#menu-scope-list [data-value="none"]')
      await t.click('#menu-scope-list [data-value="none"]')
      await t.focus('[data-action="delete-none"]')
      await t.key('Enter')
      ok(/ delete-none-cancel /.test(await t.focused()), `the question left focus on ${await t.focused()}`)
      await t.key('Enter')
      ok(/ delete-none /.test(await t.focused()), `Cancel left focus on ${await t.focused()}`)
    }
  },
  'keys-layout': {
    title: 'the Board view and List view button keeps focus when it switches',
    run: async (t) => {
      for (const next of ['list', 'board']) {
        await t.focus('[data-action="layout"]')
        await t.key('Enter')
        ok(await t.call((v) => document.activeElement?.matches(`[data-action="layout"][data-value="${v}"]`), next), `focus is on ${await t.focused()}`)
      }
    }
  },
  'keys-project-cancel': {
    title: "leaving a project's delete question or colours gives focus back to its menu",
    run: async (t) => {
      const menu = '.menu[data-menu="proj:Mobile"] > .menu-button'
      await t.click('[data-menu="more"] .menu-button', '[data-action="menu-pick"][data-value="settings"]')
      await t.click('[data-action="menu-pick"][data-value="settings"]', '[data-action="open-projects"]')
      await t.click('[data-action="open-projects"]', menu)
      for (const [pick, key] of [['delete', 'Enter'], ['delete', 'Escape'], ['color', 'Escape']]) {
        await t.click(menu, `[data-action="menu-pick"][data-value="${pick}"]`)
        await t.click(`[data-action="menu-pick"][data-value="${pick}"]`)
        await t.key(key)
        ok(await t.call((s) => document.activeElement?.matches(s), menu), `${pick}, ${key}: focus is on ${await t.focused()}`)
      }
    }
  },
  'keys-search-escape': {
    title: 'Escape in the search box gives focus to the search button',
    run: async (t) => {
      for (const typed of ['', 'dark']) {
        await t.click('[data-action="search"]')
        if (typed) await t.type(typed)
        await t.key('Escape')
        ok(await t.call(() => document.querySelector('#search').getClientRects().length === 0), 'the search stayed open')
        ok(/ search /.test(await t.focused()), `focus is on ${await t.focused()}`)
      }
    }
  },
  'keys-new': {
    title: 'n on an open to-do goes back to the list and into the add box',
    run: async (t) => {
      await t.openTodo('web-3')
      await t.focus('.d-nav .back')
      await t.press('n', 78)
      ok(/#add\b/.test(await t.focused()), `focus is on ${await t.focused()}`)
      ok(await t.call(() => document.querySelector('#add').getClientRects().length > 0 && document.querySelector('#add').value === ''), 'the add box is hidden or holds the n')
    }
  },
  'keys-new-drawer': {
    title: "n under the board's open drawer is left alone",
    page: 'board',
    run: async (t) => {
      await t.click(`${card('web-3')} .card-title`, '#d-title')
      await t.focus('#details-view [data-action="close"]')
      const used = await t.call(() => !document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true })))
      ok(!used, 'the key was swallowed though nothing came of it')
      ok(await t.call(() => !document.querySelector('#details-view').hidden && document.querySelector('#details-view').contains(document.activeElement)), 'the drawer closed or lost focus')
    }
  },
  'keys-shift-wheel': {
    title: 'Shift and a mouse wheel do not close the open to-do; a sideways swipe does',
    run: async (t) => {
      await t.openTodo('web-2')
      const at = await center(t, '#d-title')
      const wheel = async (modifiers) => {
        for (let i = 0; i < 2; i++) {
          await t.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: -100, deltaY: 0, modifiers })
          await sleep(60)
        }
        await sleep(800)
      }
      const open = () => t.call(() => !document.querySelector('#details-view').hidden)
      await wheel(8)
      ok(await open(), 'two notches with Shift closed the to-do')
      await wheel(0)
      ok(!(await open()), 'a swipe no longer closes it (the check proves nothing)')
    }
  },
  'keys-menu-tab': {
    title: 'Tab leaves an open menu that scrolls, and closes it',
    size: [420, 400],
    run: async (t) => {
      await t.focus('.menu[data-menu="scope"] > .menu-button')
      await t.key('Enter')
      ok(await t.call(() => { const l = document.querySelector('#menu-scope-list'); return l.scrollHeight > l.clientHeight }), 'the menu does not scroll (the check proves nothing)')
      await t.press('Tab', 9)
      ok(!(await t.focused()).includes('menu-scope-list'), 'Tab put focus on the list itself')
      ok(await t.call(() => !document.querySelector('.menu-list:not(.is-closing)')), 'the menu stayed open')
    }
  },
  'keys-row-menu-tab': {
    title: "Shift+Tab from a row's open actions menu to another control of the row closes it",
    run: async (t) => {
      const button = '#list .menu[data-menu="row:web-3"] > .menu-button'
      await t.focus(button)
      await t.key('Enter')
      const open = () => t.call(() => !!document.querySelector('#list .menu-list:not(.is-closing)'))
      ok(await open(), 'the menu did not open')
      for (const type of ['rawKeyDown', 'keyUp']) await t.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 })
      await sleep(300)
      ok(await t.call(() => !!document.activeElement.closest('#list .row[data-drag-id="web-3"]') && !document.activeElement.closest('[data-menu="row:web-3"]')), `focus is on ${await t.focused()} (the check proves nothing)`)
      ok(!(await open()), 'the menu stayed open')
    }
  },
  'keys-row-menu-said': {
    title: 'a status, priority or due date picked in a row menu is announced',
    ui: { filter: 'active' },
    run: async (t) => {
      const pick = async (menu, value, sentence) => {
        await t.click(`#list .menu[data-menu="${menu}"] > .menu-button`, `[data-action="menu-pick"][data-value="${value}"]`)
        await t.click(`[data-action="menu-pick"][data-value="${value}"]`)
        const said = await t.text('#announce')
        ok(said === sentence, `${value} says ${JSON.stringify(said)}`)
      }
      await pick('row:web-3', 'prio:high', 'Priority High.')
      await pick('row:web-3', 'due:tomorrow', 'Due tomorrow.')
      await pick('row:web-3', 'due:none', 'Due date removed.')
      await pick('row:web-3', 'prio:none', 'Priority removed.')
      await pick('prio:api-1', 'low', 'Priority Low.')
      await pick('row:web-3', 'status:backlog', 'Moved Fix flaky tests to Backlog.')
      await pick('row:api-1', 'status:done', 'Marked Rate-limit public endpoints done. Undo is available.')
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
  'details-connect-late': {
    title: 'a late answer to an earlier Connect leaves the project of the Connect page now open alone',
    run: async (t) => {
      await t.call(() => {
        demo.replies['projects.folders'] = () => ({ repo: 'acme/docs', root: '/Users/demo/code', suggestions: [], truncated: false })
        demo.replies['projects.add'] = ({ name, repo, color }) => void (demo.storage.projects = [...demo.storage.projects, { name, repo, color, folder: null, createdAt: Date.now() }])
      })
      const pickRepo = async (repo) => {
        await t.click('[data-menu="more"] .menu-button', '[data-action="menu-pick"][data-value="connect"]')
        await t.click('[data-action="menu-pick"][data-value="connect"]', '[data-menu="connect-repo"] .menu-button')
        await t.waitFor(() => !document.querySelector('[data-menu="connect-repo"] .menu-button').disabled)
        await t.click('[data-menu="connect-repo"] .menu-button', `[data-action="menu-pick"][data-value="${repo}"]`)
        await t.click(`[data-action="menu-pick"][data-value="${repo}"]`)
      }
      await pickRepo('acme/docs')
      await t.waitFor(() => document.querySelector('[data-action="connect-go"]')?.disabled === false)
      await t.call(() => demo.hold('projects.add'))
      await t.click('[data-action="connect-go"]')
      ok((await t.sent('projects.add')).length === 1, 'no new project was sent (the check proves nothing)')
      await t.click('#details-view [data-action="close"], #details-view .back')
      await pickRepo('acme/api')
      const project = () => t.text('[data-menu="connect-project"] .menu-button')
      ok((await project()).includes('API'), `the new page starts on ${await project()}`)
      await t.call(() => demo.release('projects.add'))
      await sleep(500)
      ok((await project()).includes('API'), `the late answer changed the project to ${await project()}`)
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
  'details-row-start': {
    title: 'Start on a row says to tick New worktree only when the to-do has that box',
    run: async (t) => {
      const start = async (worktree) => {
        await t.call((w) => {
          demo.replies['workspaces.list'] = () => ({ workspaces: [], focused: null })
          demo.replies['todos.folder'] = () => ({ worktree: w })
        }, worktree)
        await t.click('[data-action="menu"][data-value="row:web-3"]', '.menu-list [data-value="start"]')
        await t.click('.menu-list [data-value="start"]')
        await t.waitFor(() => !document.querySelector('#error').hidden)
        await sleep(300)
        return t.text('#error')
      }
      const none = await start(null)
      ok(/No workspace is open/.test(none) && !/New worktree/.test(none), `without the box: ${none}`)
      const off = await start({ projectId: 'p1', project: 'web', reason: null, on: false })
      ok(/tick New worktree/.test(off), `with the box: ${off}`)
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
  'details-send-twice': {
    title: 'a hand-off still being sent is not sent again, and another to-do keeps its own Sending…',
    run: async (t) => {
      const sending = () => t.call(() => (document.querySelector('.agent-handoff')?.textContent ?? '').includes('Sending…'))
      const handOff = async () => {
        await t.click('.agent-more [data-action="menu"]', '[data-action="menu-pick"][data-value="send-session"]')
        await t.click('[data-action="menu-pick"][data-value="send-session"]', '[data-action="menu-pick"][data-value="term-codex"]')
        await t.click('[data-action="menu-pick"][data-value="term-codex"]')
      }
      await t.call(() => demo.hold('todos.send'))
      await t.openTodo('web-2')
      await handOff()
      ok(await sending(), 'the button does not say Sending… (the check proves nothing)')
      await handOff()
      ok((await t.sent('todos.send')).length === 1, `the hand-off was sent ${(await t.sent('todos.send')).length} times`)
      // Another to-do sends while the first is under way: the first one's answer leaves its label alone.
      await t.click('.sub-row [data-action="open"][data-id="web-7"] .title-text')
      await t.waitFor(() => document.querySelector('#d-title').value === 'Details drawer')
      await t.call(() => {
        globalThis.first = demo.release
        const sends = []
        demo.replies['todos.send'] = () => new Promise((done) => sends.push(done))
        globalThis.answer = () => sends.shift()()
        demo.release('todos.send')
      })
      await handOff()
      ok((await t.sent('todos.send')).length === 2 && (await sending()), 'the second to-do did not send')
      await t.call(() => answer())
      await sleep(300)
      ok(await sending(), "the first to-do's answer cleared Sending… on the second")
      await t.call(() => answer())
      await t.waitFor(() => !(document.querySelector('.agent-handoff')?.textContent ?? '').includes('Sending…'))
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
  'css-focus-rings': {
    title: 'the summary bar, the rows and buttons in the sections under it, and a link in Projects show a whole focus ring',
    size: [320, 800],
    seed: { agents: true },
    run: async (t) => {
      const whole = async (selector) => {
        await t.waitFor((s) => !!document.querySelector(s), selector)
        const cut = await ringCut(t, selector)
        ok(cut === '', `${selector}: the ring is cut off at ${cut}`)
      }
      await whole('.sum-bar')
      await t.click('.sum-bar', '.sec-head')
      for (const key of await t.call(() => [...document.querySelectorAll('.sec.is-shut')].map((s) => s.dataset.key))) await t.click(`.sec[data-key="${key}"] .sec-head`, `.sec[data-key="${key}"]:not(.is-shut)`)
      for (const selector of ['.sec-in .ag-row', '.sec-in .lo-make', '.sec-in .dn-row', '.sec-in [data-action="queue-remove"]']) await whole(selector)
      await t.click('.head-more .menu-button', '.head-more [data-value="settings"]')
      await t.click('.head-more [data-value="settings"]', '[data-action="open-projects"]')
      await t.click('[data-action="open-projects"]', '.proj-status .link-btn')
      await whole('.proj-status .link-btn')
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
  'css-note-tools': {
    title: "an open note's buttons wrap in a 260px panel, so the note does not scroll sideways",
    notesUi: {},
    size: [260, 800],
    run: async (t) => {
      await t.openNote('release')
      const [wide, room, right] = await t.call(() => {
        const body = document.querySelector('#notes-body')
        return [body.scrollWidth, body.clientWidth, Math.max(...[...document.querySelectorAll('.note-tools button')].map((b) => b.getBoundingClientRect().right))]
      })
      ok(wide <= room && right <= room, `the note is ${wide}px wide in ${room}px, its last button ends at ${right}px`)
    }
  },
  'css-nested-lists': {
    title: 'nested lists step in a note, and a table in a description keeps the gap under it',
    notesUi: {},
    run: async (t) => {
      await t.call(() => {
        demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'release' ? { ...n, body: '- a\n  - b\n    - c' } : n))
        demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'web-1' ? { ...x, description: '| a | b |\n| --- | --- |\n| 1 | 2 |\n\n```\ncode\n```' } : x))
        demo.changed('notes')
        demo.changed('todos')
      })
      await sleep(400)
      await t.openNote('release')
      const left = await t.call(() => [...document.querySelectorAll('.note-md .md-list li')].map((li) => li.getBoundingClientRect().left))
      ok(left.length === 3 && left[1] - left[0] === 16 && left[2] - left[1] === 16, `the three levels start at ${left.join()}`)
      await t.openTodo('web-1')
      const gap = await t.call(() => {
        const table = document.querySelector('#d-description .md-table')
        return Math.round(table.nextElementSibling.getBoundingClientRect().top - table.getBoundingClientRect().bottom)
      })
      ok(gap === 10, `the block under the table is ${gap}px away`)
    }
  },
  'notes-esc-focus': {
    title: 'Escape, a suggestion, an agent button and a reload keep the keyboard focus in the notes',
    notesUi: {},
    run: async (t) => {
      const on = async (what, when) => {
        const now = await t.focused()
        ok(now.includes(what), `${when}, focus is on ${now}`)
      }
      const reload = async () => {
        await t.call(() => demo.changed('notes'))
        await sleep(500)
      }
      await t.editNote('release')
      for (const from of [EDITOR, '.note-title-input', '.format-bar [data-format]']) {
        if (!(await t.call((s) => !!document.querySelector(s), from))) await t.click('button[data-note-action="edit"]', EDITOR)
        await t.focus(from)
        await t.key('Escape')
        await on(' edit ', `after Escape in ${from}`)
      }
      for (const name of ['back', 'copy', 'copy-code', 'edit', 'delete', 'agent-summary']) {
        await t.focus(`button[data-note-action="${name}"]`)
        await reload()
        await on(` ${name} `, 'after a reload')
      }
      await t.focus('button[data-note-action="agent-todos"]')
      await t.key('Enter')
      await on(' agent-todos ', 'after Turn into to-dos')
      await t.call(() => {
        demo.storage['notes.ideas'] = { release: ['One', 'Two', 'Three'].map((text) => ({ kind: 'todo', text })) }
        demo.changed('notes.ideas')
      })
      await t.focus('[data-note-action="idea-dismiss"][data-text="Two"]')
      await t.key('Enter')
      const text = () => t.call(() => document.activeElement.dataset.text)
      await on(' idea-dismiss ', 'after Dismiss')
      ok((await text()) === 'Three', `after dismissing the second, focus is on ${await text()}`)
      await t.key('Enter')
      ok((await text()) === 'One', `after dismissing the last, focus is on ${await text()}`)
      await t.key('Enter')
      await on(' back ', 'with no suggestion left')
    }
  },
  'notes-sent-shown': {
    title: 'text sent and not yet answered stays shown over an older read, and a later one shows what is stored',
    notesUi: {},
    run: async (t) => {
      const shown = () => t.text('.note-md')
      await t.editNote('api-ideas')
      await t.focus(EDITOR)
      await t.type(' first')
      await sleep(900)
      await t.call(() => demo.hold('notes.update'))
      await t.type(' second')
      await t.key('Escape')
      await t.call(() => demo.changed('notes'))
      await sleep(500)
      ok((await shown()).includes('first second'), `the read shows ${JSON.stringify(await shown())}`)
      await t.click('button[data-note-action="edit"]', EDITOR)
      await t.focus(EDITOR)
      await t.type(' third')
      await t.call(() => demo.release('notes.update'))
      await sleep(1200)
      const { body } = await noteBody(t, 'api-ideas')
      ok(body.endsWith('first second third'), `stored: ${JSON.stringify(body.slice(-40))}`)
      await t.key('Escape')
      await sleep(400)
      await t.call(() => {
        demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'api-ideas' ? { ...n, body: 'from the other view' } : n))
        demo.changed('notes')
      })
      await sleep(500)
      ok((await shown()).includes('from the other view'), `a later read still shows ${JSON.stringify(await shown())}`)
    }
  },
  'notes-ticks': {
    title: 'a second checklist tick keeps the first one, still being saved',
    notesUi: {},
    run: async (t) => {
      await t.openNote('release')
      await t.call(() => demo.hold('notes.update'))
      await t.click('[data-action="check-item"][data-index="2"]')
      await t.call(() => demo.changed('notes'))
      await sleep(500)
      await t.click('[data-action="check-item"][data-index="0"]')
      await t.call(() => demo.release('notes.update'))
      await sleep(700)
      const { body } = await noteBody(t, 'release')
      ok(body.includes('- [ ] Bump the version') && body.includes('- [x] Tag the release'), `stored: ${JSON.stringify(body.slice(0, 110))}`)
    }
  },
  'notes-title-elsewhere': {
    title: 'typing in a note leaves a title renamed in another view, and a deleted note keeps its title',
    notesUi: {},
    run: async (t) => {
      const change = (fields) => t.call((f) => {
        demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'api-ideas' ? { ...n, ...f } : n))
        demo.changed('notes')
      }, fields)
      await change({ title: 'Mine A' })
      await sleep(400)
      await t.editNote('api-ideas')
      await change({ title: 'Renamed B' })
      await sleep(400)
      await t.focus(EDITOR)
      await t.type(' typed')
      await t.key('Escape')
      await sleep(600)
      const note = await noteBody(t, 'api-ideas')
      ok(note.body.endsWith(' typed') && note.title === 'Renamed B', `stored: ${note.title} / ${JSON.stringify(note.body.slice(-20))}`)
      await t.click('button[data-note-action="edit"]', EDITOR)
      await t.call(() => {
        demo.storage.notes = demo.storage.notes.filter((n) => n.id !== 'api-ideas')
        demo.replies['notes.add'] = ({ title, body }) => {
          const now = Date.now()
          const created = { id: 'restored', title: title ?? '', body: body ?? '', source: null, createdAt: now, updatedAt: now }
          demo.storage.notes = [created, ...demo.storage.notes]
          setTimeout(() => demo.changed('notes'))
          return created
        }
      })
      await t.focus(EDITOR)
      await t.type(' more')
      await t.key('Escape')
      await sleep(500)
      await t.click('[data-note-action="retry"]')
      const [added] = await t.sent('notes.add')
      ok(added?.input.title === 'Renamed B' && added.input.body.endsWith(' more'), `saved as new: ${JSON.stringify(added?.input)}`)
    }
  },
  'notes-scroll': {
    title: 'formatting, typing and opening in the middle of a long note keep the scroll position',
    notesUi: {},
    run: async (t) => {
      await t.call(() => {
        const body = Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n\n')
        demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'api-ideas' ? { ...n, body } : n))
        demo.changed('notes')
      })
      await sleep(500)
      await t.openNote('api-ideas')
      const top = () => t.call(() => document.querySelector('.notes-body').scrollTop)
      const middle = () => t.call(() => { const pane = document.querySelector('.notes-body'); pane.scrollTop = pane.scrollHeight / 2; return pane.scrollTop })
      const steady = async (before, what) => {
        await sleep(300)
        const now = await top()
        ok(before > 1000 && Math.abs(now - before) < 4, `${what}: scrolled from ${before} to ${now}`)
      }
      const start = await middle()
      await t.call(() => {
        const { top: from, height } = document.querySelector('.notes-body').getBoundingClientRect()
        const line = [...document.querySelectorAll('.note-md [data-line]')].find((e) => e.getBoundingClientRect().top > from + height / 2)
        line.click()
      })
      await steady(start, 'opening the editor')
      const select = (length) => t.call((s, n) => {
        const area = document.querySelector(s)
        const pane = document.querySelector('.notes-body').getBoundingClientRect()
        const { top: from, height } = area.getBoundingClientRect()
        const lines = area.value.split('\n')
        const at = Math.round(((pane.top + pane.height / 2 - from) / height) * lines.length)
        const start = lines.slice(0, at - (at % 2)).join('\n').length + 1
        area.focus({ preventScroll: true })
        area.setSelectionRange(start, start + n)
      }, EDITOR, length)
      let before = await middle()
      await select(4)
      await t.call(() => document.querySelector('.format-bar [data-format]').click())
      await steady(before, 'a format button')
      before = await middle()
      await select(0)
      await t.type('x')
      await steady(before, 'typing')
      // At the end of the text the pane follows the caret down.
      await t.call((s) => { const area = document.querySelector(s); area.setSelectionRange(area.value.length, area.value.length); const pane = document.querySelector('.notes-body'); pane.scrollTop = pane.scrollHeight }, EDITOR)
      for (let i = 0; i < 6; i++) await t.key('Enter')
      await t.type('end')
      await sleep(300)
      const below = await t.call((s) => document.querySelector(s).getBoundingClientRect().bottom - document.querySelector('.notes-body').getBoundingClientRect().bottom, EDITOR)
      ok(below < 12, `the last line ends ${below}px under the pane`)
    }
  },
  'notes-details-scroll': {
    title: 'typing and formatting in the middle of a long description keep the scroll position',
    run: async (t) => {
      await t.call(() => {
        const description = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n\n')
        demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'web-2' ? { ...x, description } : x))
        demo.changed('todos')
      })
      await sleep(500)
      await t.openTodo('web-2')
      await t.call(() => document.querySelector('[data-action="edit-field"][data-field="description"]').click())
      await t.waitFor(() => document.querySelector('#d-description textarea'))
      await sleep(500)
      const middle = () => t.call(() => {
        const area = document.querySelector('#d-description textarea')
        let pane = area.parentElement
        while (pane && !(pane.scrollHeight > pane.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(pane).overflowY))) pane = pane.parentElement
        globalThis.scroller = pane ?? document.scrollingElement
        scroller.scrollTop = scroller.scrollHeight / 2
        const { top, height } = area.getBoundingClientRect()
        const lines = area.value.split('\n')
        const at = Math.round(((innerHeight / 2 - top) / height) * lines.length)
        const start = lines.slice(0, at - (at % 2)).join('\n').length + 1
        area.focus({ preventScroll: true })
        area.setSelectionRange(start, start + 4)
        return scroller.scrollTop
      })
      for (const [what, act] of [
        ['a format button', () => t.call(() => document.querySelector('#d-description .format-bar [data-format]').click())],
        ['typing', () => t.type('x')]
      ]) {
        const before = await middle()
        await act()
        await sleep(500)
        const now = await t.call(() => scroller.scrollTop)
        ok(before > 1000 && Math.abs(now - before) < 4, `${what}: scrolled from ${before} to ${now}`)
      }
      // At the end of the text the page follows the caret down.
      await t.call(() => { const area = document.querySelector('#d-description textarea'); area.setSelectionRange(area.value.length, area.value.length); area.scrollIntoView({ block: 'end' }) })
      for (let i = 0; i < 6; i++) await t.key('Enter')
      await t.type('end')
      await sleep(500)
      const below = await t.call(() => document.querySelector('#d-description textarea').getBoundingClientRect().bottom - Math.min(innerHeight, scroller.getBoundingClientRect().top + scroller.clientHeight))
      ok(below < 12, `the last line ends ${below}px under the page`)
    }
  },
  'notes-empty-remove': {
    title: 'closing an editor left empty removes only a note that is empty in the store',
    notesUi: {},
    run: async (t) => {
      const write = (body, tell) => t.call((b, say) => {
        demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'meeting' ? { ...n, title: '', body: b } : n))
        if (say) demo.changed('notes')
      }, body, tell)
      for (const read of [false, true]) {
        await write('', true)
        await sleep(400)
        await t.editNote('meeting')
        await write('typed in the other window', read)
        if (read) await sleep(400)
        await t.focus(EDITOR)
        await t.key('Escape')
        await sleep(600)
        ok((await noteBody(t, 'meeting'))?.body === 'typed in the other window', `the other window's text is gone (${read ? 'read before' : 'not read yet'})`)
        ok(await t.call(() => document.querySelector('.notes-body').textContent.includes('typed in the other window')), 'its text does not show')
        if (read) await t.click('[data-note-action="back"]', '[data-note-action="open"]')
      }
      await write('', true)
      await sleep(400)
      await t.editNote('meeting')
      await t.focus(EDITOR)
      await t.key('Escape')
      await sleep(500)
      ok(!(await noteBody(t, 'meeting')), 'an empty note was not removed')
    }
  },
  'notes-agent-busy': {
    title: 'the agent buttons say so while another note is being handed over',
    notesUi: {},
    seed: { hold: ['notes.agent'] },
    run: async (t) => {
      const off = () => t.call(() => ['agent-todos', 'agent-summary'].filter((name) => document.querySelector(`button[data-note-action="${name}"]`).getAttribute('aria-disabled') === 'true').length)
      await t.openNote('release')
      await t.click('button[data-note-action="agent-summary"]')
      await t.click('[data-note-action="back"]', '[data-note-action="open"]')
      await t.openNote('api-ideas')
      ok((await off()) === 2, `${await off()} of the 2 buttons are off on the other note`)
      await t.click('button[data-note-action="edit"]', EDITOR)
      await t.call(() => demo.release('notes.agent'))
      await sleep(400)
      ok((await off()) === 0, 'the buttons stay off after the answer, with the editor open')
    }
  },
  'notes-agent-label': {
    title: 'the agent and Send buttons read as usual again once answered, also with the editor open',
    notesUi: {},
    seed: { hold: ['notes.agent', 'notes.send'] },
    run: async (t) => {
      const button = async (name) => t.call((n) => { const b = document.querySelector(`button[data-note-action="${n}"]`); return `${b.textContent.trim()}${b.getAttribute('aria-disabled') === 'true' ? ', off' : ''}` }, name)
      await t.openNote('release')
      await t.click('button[data-note-action="agent-summary"]')
      await t.click('button[data-note-action="edit"]', EDITOR)
      ok((await button('agent-summary')) === 'Asking…, off', `while asked: ${await button('agent-summary')} (the check proves nothing)`)
      await t.call(() => demo.release('notes.agent'))
      await sleep(400)
      ok((await button('agent-summary')) === 'Summarise', `after the answer: ${await button('agent-summary')}`)
      await t.click('button[data-note-action="send-menu"]', '[data-note-action="send-new"]')
      await t.click('[data-note-action="send-new"]')
      await t.click('button[data-note-action="edit"]', EDITOR)
      ok((await button('send-menu')) === 'Sending…, off', `while sent: ${await button('send-menu')} (the check proves nothing)`)
      await t.call(() => demo.release('notes.send'))
      await sleep(400)
      ok((await button('send-menu')) === 'Send', `after it went: ${await button('send-menu')}`)
    }
  },
  'notes-agent-after-save': {
    title: 'a note still being saved goes to an agent once it is stored, and not at all when the save fails',
    notesUi: {},
    run: async (t) => {
      const handed = async () => (await t.sent('notes.agent')).length + (await t.sent('notes.send')).length
      const typed = async (id, text) => {
        await t.editNote(id)
        await t.focus(EDITOR)
        await t.call(() => demo.hold('notes.update'))
        await t.type(text)
      }
      await typed('api-ideas', ' typed first')
      await t.click('button[data-note-action="agent-summary"]')
      ok((await handed()) === 0, 'Summarise handed over the older text')
      await t.call(() => demo.release('notes.update'))
      await sleep(500)
      ok((await handed()) === 1, `${await handed()} hand-overs after the save`)
      await t.click('[data-note-action="back"]', '[data-note-action="open"]')
      await typed('release', ' typed here')
      await t.click('button[data-note-action="send-menu"]', '[data-note-action="send-new"]')
      await t.click('[data-note-action="send-new"]')
      ok((await handed()) === 1, 'Send handed over the older text')
      // The save is refused: another view wrote the note.
      await t.call(() => {
        demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'release' ? { ...n, body: 'saved by the other view' } : n))
        demo.release('notes.update')
      })
      await sleep(600)
      ok((await handed()) === 1, 'Send handed over the older text after the save failed')
      ok(await t.call(() => document.body.textContent.includes('Save the note first')), 'nothing says why')
    }
  },
  'notes-unsaved-agent': {
    title: 'a note whose text is not saved is not handed to an agent',
    notesUi: {},
    run: async (t) => {
      await t.editNote('release')
      await t.call(() => void (demo.storage.notes = demo.storage.notes.map((n) => (n.id === 'release' ? { ...n, body: 'saved by the other view' } : n))))
      await t.focus(EDITOR)
      await t.type(' typed here')
      await t.key('Escape')
      await t.waitFor(() => document.querySelector('[data-note-action="retry"]'))
      await t.click('button[data-note-action="agent-summary"]')
      ok((await t.sent('notes.agent')).length === 0, 'Summarise handed over the stored text')
      ok(await t.call(() => document.body.textContent.includes('Save the note first')), 'nothing says why')
      for (const row of ['send-running', 'send-new']) {
        if (!(await t.call((r) => !!document.querySelector(`[data-note-action="${r}"]`), row))) await t.click('[data-note-action="send-menu"]', `[data-note-action="${row}"]`)
        await t.click(`[data-note-action="${row}"]`)
        ok((await t.sent('notes.send')).length === 0, `${row} sent the stored text`)
      }
    }
  },
  'notes-summary-draft': {
    title: 'a summary added to a note whose save failed is saved with its text',
    notesUi: {},
    run: async (t) => {
      await t.call(() => {
        demo.storage['notes.ideas'] = { 'api-ideas': [{ kind: 'summary', text: 'Two API ideas.' }] }
        demo.changed('notes.ideas')
        const real = orca.plugin.request
        globalThis.full = true
        orca.plugin.request = (name, input) => (full && name === 'notes.update' ? Promise.reject(new Error('Storage is full')) : real(name, input))
      })
      await t.editNote('api-ideas')
      await t.focus(EDITOR)
      await t.type(' typed')
      await t.key('Escape')
      await t.waitFor(() => document.querySelector('[data-note-action="retry"]'))
      const add = '[data-note-action="idea-add"]'
      await t.click(add)
      await sleep(400)
      ok(await t.call((s) => !!document.querySelector(s), add), 'the suggestion went though nothing was saved')
      await t.call(() => void (globalThis.full = false))
      await t.click(add)
      await sleep(600)
      const { body } = await noteBody(t, 'api-ideas')
      ok(body.endsWith(' typed') && body.split('Two API ideas.').length === 2, `stored: ${JSON.stringify(body)}`)
      ok(!(await t.call(() => !!document.querySelector('[data-note-action="retry"]'))), 'the banner stays')
      ok(!(await t.call((s) => !!document.querySelector(s), add)), 'the suggestion stays')
      ok((await t.text('.note-md')).includes('Two API ideas.'), 'the note shows without its summary')
    }
  },
  'notes-list-undo': {
    title: 'Ctrl+Z takes back the list marker Enter wrote, then the typing before it, in a note and in a to-do',
    notesUi: {},
    run: async (t) => {
      const undo = async () => {
        await t.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2, commands: ['undo'] })
        await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 })
        await sleep(200)
      }
      const inField = async (field) => {
        const value = () => t.call((s) => document.querySelector(s).value, field)
        await t.call((s) => { const area = document.querySelector(s); area.focus(); area.setSelectionRange(area.value.length, area.value.length) }, field)
        const before = await value()
        await t.type(' word')
        await t.key('Enter')
        const marked = await value()
        ok(/ word\n- (\[ \] )?$/.test(marked), `Enter gave ${JSON.stringify(marked.slice(-20))}`)
        await t.key('Enter')
        ok((await value()) === `${before} word\n`, `a second Enter gave ${JSON.stringify((await value()).slice(-20))}`)
        await undo()
        ok((await value()) === marked, `undo of the second gave ${JSON.stringify((await value()).slice(-20))}`)
        await undo()
        ok((await value()) === `${before} word`, `undo of the first gave ${JSON.stringify((await value()).slice(-20))}`)
        await undo()
        ok((await value()) === before, `undo of the typing gave ${JSON.stringify((await value()).slice(-20))}`)
      }
      await t.editNote('api-ideas')
      await inField(EDITOR)
      await t.key('Escape')
      await t.openTodo('web-2')
      await t.click('[data-action="edit-field"][data-field="description"]', '#d-description textarea')
      await inField('#d-description textarea')
    }
  },
  'notes-pagehide': {
    title: 'the last words typed in a note are sent when the page goes',
    notesUi: {},
    run: async (t) => {
      await t.editNote('api-ideas')
      await t.focus(EDITOR)
      await t.call((s) => {
        document.querySelector(s).setRangeText(' last word', 0, 0, 'end')
        document.querySelector(s).dispatchEvent(new Event('input', { bubbles: true }))
        dispatchEvent(new Event('pagehide'))
      }, EDITOR)
      const sent = await t.sent('notes.update')
      ok(sent.some((r) => r.input.body?.includes('last word')), 'the text was not sent')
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
  'details-filter-counts': {
    title: 'the Priority and Due menus count what the list shows: no snoozed to-do, except in Waiting and in a search',
    run: async (t) => {
      await t.call(() => {
        const until = new Date(Date.now() + 86_400_000).toISOString()
        demo.storage.todos = demo.storage.todos.map((x) => (['web-1', 'web-2', 'api-2'].includes(x.id) ? { ...x, wait: { until } } : x))
        demo.changed('todos')
      })
      await t.waitFor(() => !document.querySelector('#list [data-drag-id="web-1"]'))
      const openFilters = async () => {
        if (await t.call(() => !!document.querySelector('.filter-toggle') && !document.querySelector('.filter-tray.is-open'))) await t.click('[data-action="filters-toggle"]')
      }
      const hint = async (menu, value) => {
        await openFilters()
        await t.click(`[data-menu="${menu}"] .menu-button`, `[data-menu="${menu}"] [data-action="menu-pick"][data-value="${value}"]`)
        const said = await t.call((m, v) => document.querySelector(`[data-menu="${m}"] [data-action="menu-pick"][data-value="${v}"]`).textContent.match(/\d+$/)?.[0], menu, value)
        await t.key('Escape')
        return said
      }
      const said = [await hint('priority', 'high'), await hint('due-filter', 'overdue')]
      ok(said.join() === '0,0', `High and Overdue count ${said.join()} with all of them snoozed`)
      await t.click('#tab-waiting')
      ok((await hint('priority', 'high')) === '2', `the Waiting tab counts ${await hint('priority', 'high')} High`)
    }
  },
  'details-gone-counts': {
    title: 'the filter menus on Needs you leave out an agent whose terminal is gone',
    seed: { story: true, gone: ['term-codex'] },
    ui: { filter: 'needs' },
    run: async (t) => {
      await sleep(600)
      if (await t.call(() => !!document.querySelector('.filter-toggle') && !document.querySelector('.filter-tray.is-open'))) await t.click('[data-action="filters-toggle"]')
      await t.click('[data-menu="priority"] .menu-button', '[data-menu="priority"] [data-value="med"]')
      const med = await t.text('[data-menu="priority"] [data-action="menu-pick"][data-value="med"]')
      ok(/\D1$/.test(med), `the Priority menu says ${med}`)
      await t.key('Escape')
      await t.click('[data-menu="terms"] .menu-button', '[data-menu="terms"] .menu-list')
      const terms = await t.text('[data-menu="terms"] .menu-list')
      ok(!terms.includes('Codex') && !terms.includes('#backend'), `the Agent and Label menu says ${terms}`)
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
  'details-reply-draft': {
    title: 'an unsent reply waits for its to-do while another one is open, and is gone once it is sent',
    run: async (t) => {
      await t.call(() => {
        demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'web-2' ? { ...x, sessions: x.sessions.map((s) => ({ ...s, state: 'blocked' })) } : x))
        demo.changed('todos')
      })
      const box = () => t.call(() => document.querySelector('#d-reply-text').value)
      const away = async () => {
        await t.click('.sub-row [data-action="open"][data-id="web-7"] .title-text')
        await t.waitFor(() => document.querySelector('#d-title').value === 'Details drawer')
      }
      const back = async () => {
        await t.back('#d-title')
        await t.waitFor(() => document.querySelector('#d-title').value === 'Ship dark mode')
      }
      await t.openTodo('web-2')
      await t.focus('#d-reply-text')
      await t.type('a long careful answer')
      await away()
      ok((await box()) === '', `the other to-do shows ${JSON.stringify(await box())}`)
      await back()
      ok((await box()) === 'a long careful answer', `the reply came back as ${JSON.stringify(await box())}`)
      // A ready-made answer is a draft too.
      await t.call(() => { const b = document.querySelector('#d-reply-text'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })) })
      await t.click('#d-reply .reply-chip')
      const chip = await box()
      await away()
      await back()
      ok(chip && (await box()) === chip, `the ready-made answer came back as ${JSON.stringify(await box())}`)
      // Sent while another to-do is open: nothing is left to send twice.
      await t.call(() => demo.hold('todos.reply'))
      await t.click('#d-reply [data-action="reply-send"]')
      await away()
      await t.call(() => demo.release('todos.reply'))
      await sleep(300)
      await back()
      ok((await t.sent('todos.reply')).length === 1 && (await box()) === '', `after sending, the box holds ${JSON.stringify(await box())}`)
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
  'details-template-full': {
    title: 'Save as template says why it cannot: no name, no prompt, or 20 templates already',
    run: async (t) => {
      const said = () => t.call(() => (document.querySelector('#error').hidden ? '' : document.querySelector('#error').textContent))
      const save = () => t.click('[data-action="template-save"]')
      await t.call(() => {
        demo.storage.templates = Array.from({ length: 20 }, (_, i) => ({ name: `T${i}`, text: 'x' }))
        demo.changed('templates')
      })
      await t.openTodo('web-3')
      await t.click('#d-prompt summary', '#d-template-name')
      await t.waitFor(() => document.querySelector('#d-prompt-text').value !== '')
      await save()
      ok(/[Nn]ame/.test(await said()), `with no name it says ${JSON.stringify(await said())}`)
      ok((await t.focused()).includes('d-template-name'), 'focus is not on the name')
      await t.type('One more')
      await save()
      ok(/20 templates/.test(await said()), `at the limit it says ${JSON.stringify(await said())}`)
      await t.call(() => void (document.querySelector('#d-template-name').value = 'T3'))
      await save()
      const kept = await t.stored('templates')
      ok(kept.length === 20 && kept.find((x) => x.name === 'T3').text !== 'x', 'saving over a template no longer works at the limit')
      ok((await said()) === '', `after saving it still says ${JSON.stringify(await said())}`)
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
          const boxes = [...document.querySelectorAll('.head-actions button')].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0)
          return [boxes.filter((r) => r.width >= 24).length, [...new Set(boxes.map((r) => Math.round(r.top)))], Math.max(...boxes.map((r) => r.right))]
        })
        ok(shown >= 4 && tops.length === 1 && right <= width, `${width}px: ${shown} buttons, rows ${tops}, right edge ${right}`)
        t.assertClean(`#130@${width}`)
      }
    }
  },
  'css-menu-narrow': {
    title: 'the focus picker, the pickers of Connect a folder and the project menus stay inside a 260px panel, with a long project name in them',
    size: [260, 800],
    run: async (t) => {
      await t.call(() => {
        const name = 'A project with quite a long name in it'
        demo.storage.projects = demo.storage.projects.map((p) => (p.name === 'Docs' ? { ...p, name } : p))
        demo.storage.todos = demo.storage.todos.map((x) => (x.project === 'Docs' ? { ...x, project: name } : x))
        demo.changed('projects')
        demo.changed('todos')
      })
      await sleep(400)
      const fits = async (menu) => {
        await t.click(`${menu} .menu-button`, `${menu} .menu-list`)
        const [left, right] = await t.call((s) => {
          const r = document.querySelector(s).getBoundingClientRect()
          return [r.left, r.right]
        }, `${menu} .menu-list`)
        ok(left >= 0 && right <= 260, `${menu}: the menu spans ${left} to ${right} of 260px`)
        await t.click(`${menu} .menu-button`)
      }
      await fits('.scope')
      await t.click('.head-more .menu-button', '.head-more [data-value="connect"]')
      await t.click('.head-more [data-value="connect"]', '.connect-steps')
      await fits('[data-menu="connect-project"]')
      await t.click('[data-action="close"]', '.head-more .menu-button')
      await t.click('.head-more .menu-button', '.head-more [data-value="settings"]')
      await t.click('.head-more [data-value="settings"]', '[data-action="open-projects"]')
      await t.click('[data-action="open-projects"]', '.proj-more')
      await fits('.proj-more')
    }
  },
  'css-session-names': {
    title: 'a long branch is cut before a short workspace name in the details',
    size: [320, 800],
    run: async (t) => {
      await t.call(() => {
        demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'web-2' ? { ...x, sessions: x.sessions.map((s) => ({ ...s, branch: 'feature/some-long-name-of-a-branch' })) } : x))
        demo.changed('todos')
      })
      await t.openTodo('web-2')
      const [name, branch] = await t.call(() => [...document.querySelectorAll('.session-sub > span')].map((e) => e.scrollWidth - e.clientWidth))
      ok(name <= 0 && branch > 0, `cut off: ${name}px of the workspace, ${branch}px of the branch`)
    }
  },
  'css-start-secondary': {
    title: 'the play mark of a secondary Start button is centred on its words, with a gap',
    seed: { story: true },
    run: async (t) => {
      await t.openTodo('api-3')
      await t.waitFor(() => !!document.querySelector('.split-btn[data-action="session-start"] svg'))
      const at = await t.call(() => {
        const button = document.querySelector('.split-btn[data-action="session-start"]')
        const text = document.createRange()
        text.selectNodeContents(button)
        text.setStartAfter(button.querySelector('svg'))
        const [icon, words] = [button.querySelector('svg').getBoundingClientRect(), text.getBoundingClientRect()]
        return { gap: words.left - icon.right, off: icon.top + icon.height / 2 - (words.top + words.height / 2) }
      })
      ok(at.gap >= 4 && Math.abs(at.off) <= 1, `the gap is ${at.gap}px, the mark sits ${at.off}px off the middle`)
    }
  },
  'details-scroll-top': {
    title: 'a page or to-do opens at its top wherever the one before was scrolled, and the list comes back where it was',
    size: [420, 380],
    run: async (t) => {
      const scrolled = (to) => t.call((y) => {
        const els = [document.scrollingElement, document.querySelector('#top')]
        if (y !== null) for (const e of els) e.scrollTop = y
        return Math.max(...els.map((e) => e.scrollTop))
      }, to)
      const titleTop = (sel) => t.call((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), sel)
      const page = async (value, sel) => {
        while (await t.call(() => !document.querySelector('#details-view').hidden)) {
          await t.press('Escape', 27)
          await sleep(200)
        }
        await t.click('[data-menu="more"] .menu-button', `[data-action="menu-pick"][data-value="${value}"]`)
        await t.click(`[data-action="menu-pick"][data-value="${value}"]`, sel)
        await sleep(300)
      }
      const listAt = await scrolled(150)
      ok(listAt > 0, 'the list does not scroll (the check proves nothing)')
      await t.call(() => document.querySelector('#list [data-action="open"][data-id="web-2"]').click())
      await t.waitFor(() => document.querySelector('#d-title'))
      await sleep(300)
      ok((await scrolled(null)) === 0, `a to-do opened from a scrolled list at ${await scrolled(null)}`)
      ok((await scrolled(9999)) > 0, 'the details do not scroll (the check proves nothing)')
      await t.call(() => document.querySelector('.sub-row [data-action="open"][data-id="web-7"]').click())
      await sleep(500)
      ok((await scrolled(null)) === 0 && (await titleTop('#d-title')) > 0, `a sub-issue opened at ${await scrolled(null)}`)
      await scrolled(9999)
      await t.press('Escape', 27)
      await sleep(400)
      ok(Math.abs((await scrolled(null)) - listAt) <= 1, `the list came back at ${await scrolled(null)}, not ${listAt}`)
      await page('settings', '#s-folder')
      ok((await scrolled(9999)) > 0, 'Settings does not scroll (the check proves nothing)')
      await t.call(() => document.querySelector('[data-action="open-projects"]').click())
      await sleep(500)
      ok((await scrolled(null)) === 0 && (await titleTop('.page-title')) > 0, `Projects opened at ${await scrolled(null)}`)
      await scrolled(9999)
      await page('settings', '#s-folder')
      ok((await scrolled(null)) === 0, `Settings opened at ${await scrolled(null)}`)
      await scrolled(9999)
      await page('calendar', '.cal-grid')
      ok((await scrolled(null)) === 0, `Calendar opened at ${await scrolled(null)}`)
    }
  },
  'details-scroll-drawer': {
    title: "the board's drawer opens a page or another to-do at its top",
    page: 'board',
    size: [900, 420],
    run: async (t) => {
      const drawer = (to) => t.call((y) => {
        const e = document.querySelector('#details-view')
        if (y !== null) e.scrollTop = y
        return e.scrollTop
      }, to)
      await t.click(`${card('web-2')} .card-title`, '#d-title')
      ok((await drawer(9999)) > 0, 'the drawer does not scroll (the check proves nothing)')
      await t.call(() => document.querySelector('.sub-row [data-action="open"][data-id="web-7"]').click())
      await sleep(500)
      ok((await drawer(null)) === 0, `a sub-issue opened at ${await drawer(null)}`)
      for (const value of ['settings', 'calendar']) {
        await drawer(9999)
        await t.press('Escape', 27)
        await sleep(500)
        await t.click('[data-menu="more"] .menu-button', `[data-action="menu-pick"][data-value="${value}"]`)
        await t.click(`[data-action="menu-pick"][data-value="${value}"]`)
        await sleep(500)
        ok((await drawer(null)) === 0, `${value} opened at ${await drawer(null)}`)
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
  132: {
    title: 'the chip of an agent whose terminal is gone says agent gone, and Agents now has no row for it',
    seed: { story: true, gone: ['term-claude'] },
    run: async (t) => {
      await t.waitFor(() => !!document.querySelector('.session-chip .is-gone'))
      const word = await t.call(() => document.querySelector('[data-id="web-2"] .session-chip .session-where')?.textContent ?? document.querySelector('.session-chip .is-gone')?.textContent)
      ok(word === '· agent gone', `chip says ${JSON.stringify(word)}`)
      const rows = await t.call(() => [...document.querySelectorAll('#sections [data-action="open"], #sections .ag-row')].filter((e) => (e.dataset.id ?? e.closest('[data-id]')?.dataset.id) === 'web-2').length)
      ok(rows === 0, `Agents now still has ${rows} row(s) for web-2`)
    }
  },
  'runs-retry-gone': {
    title: 'an older session whose terminal is gone does not turn Retry off; one still open does',
    seed: { story: true, gone: ['term-claude'] },
    run: async (t) => {
      const older = (terminalId) => t.call((id) => {
        demo.storage.todos = demo.storage.todos.map((x) => {
          if (x.id !== 'web-2') return x
          const working = { ...x.sessions[0], terminalId: id, state: 'working', at: 1, startedAt: 1 }
          return { ...x, sessions: [working, { ...working, agent: 'codex', terminalId: 'term-new', state: 'done', at: Date.now(), stopped: { limit: true } }] }
        })
        demo.changed('todos')
      }, terminalId)
      await t.openTodo('web-2')
      await older('term-open')
      await t.waitFor(() => /another agent is still working/.test(document.querySelector('#retry-why')?.textContent ?? ''))
      await older('term-claude')
      await t.waitFor(() => !!document.querySelector('[data-action="session-retry"]:not([aria-disabled])'))
    }
  },
  'details-gone-session': {
    title: "the details of a to-do whose agent's terminal is gone say so and offer no Stop",
    seed: { gone: ['term-codex'] },
    run: async (t) => {
      await t.waitFor(() => !!document.querySelector('#list [data-drag-id="api-3"] .session-chip .is-gone'))
      await t.openTodo('api-3')
      const [state, dot, stop, open] = await t.call(() => {
        const box = document.querySelector('#d-sessions')
        return [box.querySelector('.session-state').textContent, box.querySelector('.agent-dot').className, !!box.querySelector('[data-action="stop-ask"]'), !!box.querySelector('[data-action="session-open"]')]
      })
      ok(state === 'Agent gone' && !dot.includes('is-working'), `the session says ${state}, its dot is ${dot}`)
      ok(!stop && open, `Stop ${stop ? 'is' : 'is not'} offered, Open ${open ? 'is' : 'is not'}`)
    }
  },
  133: {
    title: 'Snooze › 1 hour takes the row out of Active, the footer counts it, and Show opens it under Snoozed in Waiting',
    run: async (t) => {
      const row = (id) => `#list [data-drag-id="${id}"]`
      await t.waitFor((s) => !!document.querySelector(s), row('web-3'))
      await t.click('[data-action="menu"][data-value="row:web-3"]', '[data-value="snooze:hour"]')
      await t.click('[data-value="snooze:hour"]')
      await t.waitFor((s) => !document.querySelector(s), row('web-3'))
      const foot = await t.text('#foot')
      ok(foot?.includes('1 snoozed'), `the footer says ${JSON.stringify(foot)}`)
      await t.click('[data-action="show-snoozed"]')
      await t.waitFor((s) => !!document.querySelector(s), row('web-3'))
      const group = await t.call(() => [...document.querySelectorAll('#list .wait-group')].map((e) => e.textContent.replace(/\d+$/, '').trim()))
      ok(group.join() === 'Snoozed', `groups: ${JSON.stringify(group)}`)
      const line = await t.text(`${row('web-3')} .row-wait`)
      ok(line?.startsWith('Snoozed until'), `the row says ${JSON.stringify(line)}`)
    }
  },
  'details-show-snoozed': {
    title: "the footer's Show lists the snoozed to-do it counted, whatever Priority or Due filter was on",
    run: async (t) => {
      await t.call(() => {
        demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'doc-1' ? { ...x, wait: { until: new Date(Date.now() + 86_400_000).toISOString() } } : x))
        demo.changed('todos')
      })
      if (await t.call(() => !!document.querySelector('.filter-toggle') && !document.querySelector('.filter-tray.is-open'))) await t.click('[data-action="filters-toggle"]')
      await t.click('[data-menu="priority"] .menu-button', '[data-menu="priority"] [data-value="high"]')
      await t.click('[data-menu="priority"] [data-value="high"]')
      await t.click('[data-action="show-snoozed"]')
      await sleep(500)
      ok(await t.call(() => !!document.querySelector('#list [data-drag-id="doc-1"]')), `the list says ${await t.text('#list')}`)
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
  'css-board-filters': {
    title: 'the filter buttons of a narrow board wrap, so the page does not scroll sideways',
    page: 'board',
    size: [320, 800],
    run: async (t) => {
      const [wide, right] = await t.call(() => [document.documentElement.scrollWidth, Math.max(...[...document.querySelectorAll('.board-bar .menu-button')].map((b) => b.getBoundingClientRect().right))])
      ok(wide <= 320 && right <= 320, `the page is ${wide}px wide and the last filter ends at ${right}px, of 320px`)
    }
  },
  'details-midnight': {
    title: 'the Calendar and the Standup report move on to the new day while they are open',
    before: FAST_CLOCK,
    run: async (t) => {
      const page = async (value, sel) => {
        while (await t.call(() => !document.querySelector('#details-view').hidden)) {
          await t.press('Escape', 27)
          await sleep(200)
        }
        await t.click('[data-menu="more"] .menu-button', `[data-action="menu-pick"][data-value="${value}"]`)
        await t.click(`[data-action="menu-pick"][data-value="${value}"]`, sel)
      }
      await page('calendar', '.cal-day.is-today')
      const today = () => t.call(() => document.querySelector('.cal-day.is-today')?.dataset.value)
      const first = await today()
      await t.call(() => jump(86_400_000))
      await t.waitFor((was) => document.querySelector('.cal-day.is-today')?.dataset.value !== was, first)
      await page('report', '.report-period')
      const said = await t.text('.report-period')
      await t.call(() => jump(2 * 86_400_000))
      await t.waitFor((was) => document.querySelector('.report-period').textContent !== was, said)
    }
  },
  97: {
    title: 'a right-click on a board card opens its menu at the pointer',
    page: 'board',
    // Tall enough for the whole menu under the card; with less room it moves up to fit.
    size: [1280, 1100],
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
  },
  'details-held-tick': {
    title: 'a held tick stays held, and its Undo works, whichever way a to-do is opened, stepped through or redrawn',
    run: async (t) => {
      const bar = () => t.call(() => !document.querySelector('#todo-undo').hidden)
      const written = async () => (await t.call(() => demo.sent.map((r) => r.name))).filter((n) => ['todos.update', 'todos.move', 'todos.bulk'].includes(n))
      const held = async (when) => ok((await bar()) && !(await written()).length, `${when}: bar ${(await bar()) ? 'up' : 'gone'}, sent ${(await written()).join() || 'nothing'}`)
      const undo = async (when) => {
        await t.click('[data-undo-delete]')
        await sleep(200)
        ok(!(await bar()) && !(await written()).length, `Undo ${when} did not take it back`)
      }
      // Done set in the details themselves.
      await t.openTodo('web-3')
      await sleep(400)
      await t.click('#d-status [data-value="done"]')
      await sleep(700)
      await held('Done set in the details')
      await undo('in the details')
      ok(await t.call(() => document.querySelector('#d-status [data-value="ready"]').getAttribute('aria-checked') === 'true'), 'the to-do is not Ready again')
      await t.press('Escape', 27)
      await sleep(300)
      // Ticked in the list, then every way on through the details.
      await t.click('#list .status-icon[data-id="web-3"]')
      await t.call(() => document.querySelector('#list [data-action="open"][data-id="web-2"]').click())
      await sleep(300)
      await held('another to-do opened')
      await t.call(() => document.querySelector('.d-step-btn[data-value="next"]').click())
      await sleep(300)
      await held('stepped to the next')
      await t.call(() => {
        demo.storage.todos = demo.storage.todos.map((x) => ({ ...x, updatedAt: x.updatedAt + 1 }))
        demo.changed('todos')
      })
      await sleep(400)
      await held('redrawn after a change elsewhere')
      await t.back('#d-title')
      await held('back to the list')
      await undo('after all that')
      // Left alone, the tick is sent and the bar leaves by itself.
      await t.openTodo('web-3')
      await t.click('#d-status [data-value="done"]')
      await t.waitFor({ timeout: 12000 }, () => document.querySelector('#todo-undo').hidden && demo.sent.some((r) => r.name === 'todos.update'))
      ok(!(await bar()), 'the bar stayed after its time')
      ok((await written()).join() === 'todos.update', `then sent: ${(await written()).join() || 'nothing'}`)
    }
  },
  'details-held-bulk': {
    title: 'a held bulk edit waits for its Undo while a to-do is opened, stepped through and closed',
    run: async (t) => {
      const bar = () => t.call(() => !document.querySelector('#todo-undo').hidden)
      const held = async (when) => ok((await bar()) && !(await t.sent('todos.bulk')).length, `${when}: bar ${(await bar()) ? 'up' : 'gone'}, ${(await t.sent('todos.bulk')).length} sent`)
      const priority = (id) => t.call((x) => !!document.querySelector(`#list [data-drag-id="${x}"] [data-color="red"]`), id)
      const edit = async () => {
        await t.click('#pick-start', '[data-action="pick"][data-id="doc-1"]')
        await t.click('[data-action="pick"][data-id="doc-1"]')
        await t.click('[data-action="pick"][data-id="api-2"]')
        await t.click('[data-menu="pick:priority"] .menu-button', '[data-menu="pick:priority"] [data-action="menu-pick"][data-value="high"]')
        await t.click('[data-menu="pick:priority"] [data-action="menu-pick"][data-value="high"]')
      }
      await edit()
      await t.waitFor(() => !!document.querySelector('#list [data-action="open"][data-id="doc-1"]'))
      await held('edited')
      ok(await priority('doc-1'), 'the edit does not show (the check proves nothing)')
      await t.openTodo('doc-1')
      await sleep(400)
      await held('opened')
      await t.call(() => document.querySelector('.d-step-btn[data-value="prev"]').click())
      await sleep(400)
      await held('stepped')
      await t.press('Escape', 27)
      await sleep(400)
      await held('back to the list')
      await t.click('[data-undo-delete]')
      await sleep(300)
      ok(!(await bar()) && !(await t.sent('todos.bulk')).length && !(await priority('doc-1')), 'Undo did not take it back')
    }
  },
  'details-held-drawer': {
    title: "a tick held from the board's drawer waits for its Undo",
    page: 'board',
    run: async (t) => {
      const state = () => t.call(() => [!document.querySelector('#todo-undo').hidden, demo.sent.filter((r) => r.name === 'todos.update').length].join())
      await t.click(`${card('web-3')} .card-title`, '#d-title')
      await sleep(300)
      await t.click('#d-status [data-value="done"]')
      await sleep(700)
      ok((await state()) === 'true,0', `bar and updates: ${await state()}`)
      await t.click('[data-undo-delete]')
      await sleep(300)
      ok((await state()) === 'false,0', `after Undo, bar and updates: ${await state()}`)
    }
  },
  activity: {
    title: 'the details show the Activity log newest first, the estimate and the agent time; a refused estimate says why and stays',
    run: async (t) => {
      await t.click('[data-action="open"][data-id="web-2"]', '#d-title')
      await t.waitFor(() => document.querySelectorAll('#d-activity-list li:not(.activity-empty)').length === 2)
      const lines = await t.call(() => [...document.querySelectorAll('#d-activity-list li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim()))
      ok(lines[0].startsWith('Done by Claude') && lines[1].startsWith('Created'), `lines: ${JSON.stringify(lines)}`)
      ok((await t.call(() => document.querySelector('#d-estimate').value)) === '1h', 'the estimate is not in its field')
      ok((await t.call(() => document.querySelector('#d-spent').textContent)) === 'Agent time 1h 20m, over the 1h estimate', 'the agent time is not under it')
      const type = (text) =>
        t.call((v) => {
          const f = document.querySelector('#d-estimate')
          f.value = v
          f.dispatchEvent(new Event('change', { bubbles: true }))
        }, text)
      await type('soon')
      await t.waitFor(() => !document.querySelector('#d-estimate-error').hidden)
      ok((await t.call(() => document.querySelector('#d-estimate').value)) === 'soon', 'a refused estimate left the field')
      ok((await t.call(() => document.querySelector('#d-estimate-error').textContent)).includes('such as 45m'), 'the reason is not given')
      const at = await t.call(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect()
        const mid = (r) => r.top + r.height / 2
        const field = box('#d-estimate')
        return { off: Math.round(mid(box('#d-effort-row .prop-name')) - mid(field)), gap: Math.round(box('#d-estimate-error').top - field.bottom) }
      })
      ok(Math.abs(at.off) <= 1 && at.gap >= 0, `with the reason shown, Time sits ${at.off}px off its field and the reason ${at.gap}px under it`)
      await type('2h')
      await t.waitFor(() => document.querySelector('#d-estimate-error').hidden)
      ok((await t.call(() => document.querySelector('#d-estimate').value)) === '2h', 'the accepted estimate is not shown')
      ok((await t.call(() => document.querySelector('#d-spent').textContent)) === 'Agent time 1h 20m', 'over the estimate is still said')
    }
  },
  'text-activity-wake': {
    title: 'the open Activity log is asked for again when a wait ends or the project is renamed, which leave the edit time alone',
    run: async (t) => {
      await t.click('[data-action="open"][data-id="web-2"]', '#d-title')
      await t.waitFor(() => demo.sent.filter((r) => r.name === 'todos.activity').length === 1)
      const write = (patch) =>
        t.call((p) => {
          demo.storage.todos = demo.storage.todos.map((x) => (x.id === 'web-2' ? { ...x, ...p } : x))
          demo.changed('todos')
        }, patch)
      for (const patch of [{ wait: { for: 'Dana' } }, { wait: null }, { project: 'Site' }]) {
        const before = (await t.sent('todos.activity')).length
        await write(patch)
        await sleep(600)
        ok((await t.sent('todos.activity')).length === before + 1, `after ${JSON.stringify(patch)} the log was asked for ${(await t.sent('todos.activity')).length - before} times`)
      }
    }
  },
  'details-activity-reopen': {
    title: 'the estimate is read again each time a to-do opens, and when the other view changes it',
    run: async (t) => {
      const estimate = () => t.call(() => document.querySelector('#d-estimate').value)
      const setTo = (minutes) => t.call((m) => void (demo.replies['todos.activity'] = () => ({ entries: [], estimate: m })), minutes)
      await t.openTodo('web-2')
      await t.waitFor(() => document.querySelector('#d-estimate').value === '1h')
      await t.press('Escape', 27)
      await setTo(120)
      await t.openTodo('web-2')
      await sleep(500)
      ok((await estimate()) === '2h', `opened again it shows ${await estimate()}`)
      await setTo(180)
      await t.call(() => demo.changed('effort'))
      await sleep(500)
      ok((await estimate()) === '3h', `while open it shows ${await estimate()}`)
    }
  },
  'details-activity-refused': {
    title: 'a refused read of the activity is asked again; one that fails says so, not that nothing was recorded',
    run: async (t) => {
      const refuse = (code, times) => t.call((c, n) => {
        const real = demo.replies['todos.activity']
        let left = n
        demo.replies['todos.activity'] = (input) => {
          if (left-- > 0) throw Object.assign(new Error('refused'), { code: c })
          return real(input)
        }
      }, code, times)
      await refuse('rate_limited', 1)
      await t.openTodo('web-2')
      await t.waitFor(() => document.querySelector('#d-estimate').value === '1h')
      ok((await t.call(() => document.querySelector('#d-estimate').value)) === '1h', `after one refusal the log says ${await t.text('#d-activity-list')}`)
      await t.press('Escape', 27)
      await refuse('internal', 1)
      await t.openTodo('web-3')
      await t.waitFor(() => /Could not read/.test(document.querySelector('#d-activity-list')?.textContent ?? ''))
      const said = [await t.text('#d-activity-list'), await t.text('#d-spent')]
      ok(/Could not read/.test(said[0]) && /could not be read/.test(said[1]), `a failed read says ${JSON.stringify(said)}`)
      ok((await t.sent('todos.activity')).length === 3, `asked ${(await t.sent('todos.activity')).length} times: a failed read is asked in a loop`)
      await t.press('Escape', 27)
      await t.openTodo('web-3')
      await t.waitFor(() => document.querySelector('#d-estimate').value === '1h')
      ok(/^(Previous )?Agent time/i.test(await t.text('#d-spent')), `read again, it says ${await t.text('#d-spent')}`)
    }
  },
  'keys-estimate-escape': {
    title: 'Escape in the Estimate field puts the stored estimate back, saves nothing and clears a refusal',
    run: async (t) => {
      const field = () => t.call(() => document.querySelector('#d-estimate').value)
      const retype = async (text) => {
        await t.focus('#d-estimate')
        await t.call(() => document.querySelector('#d-estimate').select())
        await t.type(text)
      }
      await t.openTodo('web-2')
      await t.waitFor(() => document.querySelector('#d-estimate').value === '1h')
      await retype('9h')
      await t.key('Escape')
      ok((await field()) === '1h', `the field holds ${await field()}`)
      await t.click('#d-title')
      ok((await t.sent('todos.estimate')).length === 0, 'the abandoned estimate was saved')
      await retype('soon')
      await t.click('#d-title')
      await t.waitFor(() => !document.querySelector('#d-estimate-error').hidden)
      await t.focus('#d-estimate')
      await t.key('Escape')
      ok((await field()) === '1h' && (await t.call(() => document.querySelector('#d-estimate-error').hidden)), 'the refused estimate or its reason stayed')
      ok((await t.sent('todos.estimate')).length === 1, 'dismissing the refusal saved something')
    }
  },
  calendar: {
    title: 'the Calendar page marks due days, lists the picked day, steps months and opens a to-do with a way back',
    run: async (t) => {
      await t.click('[data-menu="more"] .menu-button', '[data-action="menu-pick"][data-value="calendar"]')
      await t.click('[data-action="menu-pick"][data-value="calendar"]', '.cal-grid')
      const count = await t.call(() => document.querySelectorAll('.cal-day').length)
      ok(count === 42, `days drawn: ${count}`)
      ok(await t.call(() => document.querySelector('.cal-day.is-today')?.getAttribute('aria-pressed') === 'true'), 'today is not the picked day on opening')
      await t.waitFor(() => document.querySelectorAll('.report-list .dn-row').length > 0)
      const rows = await t.call(() => document.querySelectorAll('.report-list .dn-row').length)
      ok(rows > 0, 'today lists nothing though WEB-3 is due today')
      ok(await t.call(() => document.querySelector('.cal-day.is-today .cal-dot') !== null), 'today shows no dot')
      const month = await t.call(() => document.querySelector('.report-period').textContent)
      await t.click('[data-action="calendar-step"][data-value="1"]', '.cal-grid')
      ok((await t.call(() => document.querySelector('.report-period').textContent)) !== month, 'next month did not change the title')
      ok(await t.call(() => document.querySelector('.cal-day[aria-pressed="true"]') === null), 'a day stayed picked in another month')
      await t.click('[data-action="calendar-today"]', '.cal-day.is-today')
      await t.click('.report-list .dn-row', '#d-title')
      ok(await t.call(() => document.querySelector('.d-nav .back')?.textContent.includes('Calendar')), 'the way back does not say Calendar')
      await t.key('Escape')
      await t.waitFor(() => document.querySelector('.cal-grid'))
    }
  },
  'keys-calendar': {
    title: 'the Calendar says which month it shows, and a day of the next month keeps focus when picked',
    run: async (t) => {
      await t.click('[data-menu="more"] .menu-button', '[data-action="menu-pick"][data-value="calendar"]')
      await t.click('[data-action="menu-pick"][data-value="calendar"]', '.cal-grid')
      const shown = () => t.text('.report-period')
      const said = () => t.text('#announce')
      await t.focus('[data-action="calendar-step"][data-value="1"]')
      await t.key('Enter')
      ok((await said()) === `${await shown()}.`, `Next month says ${JSON.stringify(await said())}`)
      await t.focus('[data-action="calendar-today"]')
      await t.key('Enter')
      const today = await t.call(() => document.querySelector('.cal-day.is-today').getAttribute('aria-label').split(',')[0])
      ok((await said()) === `${await shown()}, ${today}.`, `Go to today says ${JSON.stringify(await said())}`)
      const last = await t.call(() => {
        const day = [...document.querySelectorAll('.cal-day')].at(-1)
        day.focus()
        return day.dataset.value
      })
      await t.key('Enter')
      const at = await t.call(() => [document.activeElement.dataset.value, document.activeElement.getAttribute('aria-pressed')])
      ok(at.join() === `${last},true`, `picked ${last}, focus is on ${at.join()}`)
      ok((await said()) === `${await shown()}.`, `the new month says ${JSON.stringify(await said())}`)
      await t.key('Enter')
      ok(await t.call(() => !document.querySelector('.cal-day[aria-pressed="true"]')), 'the second Enter did not unpick the day')
    }
  },
  'paste-image': {
    title: 'a pasted image is sent in parts under the message cap and linked in the description',
    run: async (t) => {
      await t.click('[data-action="open"][data-id="web-2"]', '#d-title')
      // Text that comes with a picture pastes as text.
      await t.call(() => {
        const data = new DataTransfer()
        data.setData('text/plain', 'a table')
        data.items.add(new File(['x'], 'shot.png', { type: 'image/png' }))
        document.querySelector('#d-title').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      })
      ok(await t.call(() => !demo.sent.some((s) => s.name === 'todos.attach')), 'a paste with text in it was taken as an image')
      // Noise, so the PNG stays big enough to need more than one part.
      await t.call(async () => {
        const canvas = new OffscreenCanvas(200, 200)
        let seed = 1
        const pixels = new ImageData(new Uint8ClampedArray(200 * 200 * 4).map(() => (seed = Math.imul(seed, 48271) >>> 0) >>> 24), 200, 200)
        canvas.getContext('2d').putImageData(pixels, 0, 0)
        const data = new DataTransfer()
        data.items.add(new File([await canvas.convertToBlob()], 'shot.png', { type: 'image/png' }))
        document.querySelector('#d-title').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      })
      await t.waitFor(() => demo.sent.some((s) => s.name === 'todos.update' && s.input.description?.includes('![screenshot](/.dandori/images/')))
      const sent = await t.call(() => demo.sent.filter((s) => s.name === 'todos.attach').map((s) => [s.input.part, s.input.parts, s.bytes]))
      ok(sent.length > 1 && sent.length === sent[0][1], `parts: ${JSON.stringify(sent)}`)
      ok(sent.every(([, , bytes]) => bytes <= 65_536), `a part is over the cap: ${JSON.stringify(sent)}`)

      // The name becomes a thumbnail, and a click on it opens the file, not the editor.
      await t.waitFor(() => document.querySelector('#d-description .md-image img')?.naturalWidth > 0)
      ok(await t.call(() => !demo.sent.some((s) => s.name === 'todos.image')), 'the image just sent was fetched back')
      await t.click('#d-description .md-image button')
      await t.waitFor(() => demo.sent.some((s) => s.name === 'todos.openImage' && s.input.name === 'WEB-2-20261220-pasted.png'))
      ok(await t.call(() => !document.querySelector('#d-description textarea')), 'a click on the image opened the editor')

      // Too big to send, pasted into the open editor: a JPEG is sent, and its link lands in the text being typed.
      await t.click('#d-description .md-edit', '#d-description textarea')
      await t.call(async () => {
        const canvas = new OffscreenCanvas(1400, 1400)
        let seed = 1
        const pixels = new ImageData(new Uint8ClampedArray(1400 * 1400 * 4).map(() => (seed = Math.imul(seed, 48271) >>> 0) >>> 24), 1400, 1400)
        canvas.getContext('2d').putImageData(pixels, 0, 0)
        const data = new DataTransfer()
        data.items.add(new File([await canvas.convertToBlob()], 'big.png', { type: 'image/png' }))
        demo.sent.length = 0
        const area = document.querySelector('#d-description textarea')
        area.value = 'before '
        area.setSelectionRange(7, 7)
        area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      })
      await t.waitFor(() => document.querySelector('#d-description textarea')?.value.startsWith('before ![screenshot](/.dandori/images/'))
      const big = await t.call(() => demo.sent.filter((s) => s.name === 'todos.attach').map((s) => [s.input.type, s.input.parts]))
      ok(big.length === big[0][1] && big[0][0] === 'image/jpeg', `a big image went as ${JSON.stringify(big.slice(0, 2))}`)

      // A link the panel did not send is fetched, and a large image is kept as a small copy.
      await t.call(() => {
        const area = document.querySelector('#d-description textarea')
        area.value = '![x](.dandori/images/other.png)'
        area.dispatchEvent(new Event('input', { bubbles: true }))
        area.blur()
      })
      await t.waitFor(() => document.querySelector('#d-description .md-image img')?.naturalWidth > 0)
      const kept = await t.call(() => [document.querySelector('#d-description .md-image img').naturalHeight, demo.sent.some((s) => s.name === 'todos.image' && s.input.name === 'other.png')])
      ok(kept[0] === 360 && kept[1], `the thumbnail is ${kept[0]} high, fetched ${kept[1]}`)
    }
  },
  134: {
    title: 'the row menu shows every action without scrolling when the frame has room, from its button and from a right-click',
    size: [420, 1100],
    run: async (t) => {
      const row = '#list [data-drag-id="web-3"]'
      await t.waitFor((s) => !!document.querySelector(s), row)
      const size = () => t.call(() => {
        const list = document.querySelector('.menu-list:not(.is-closing)')
        return { shown: list.clientHeight, full: list.scrollHeight }
      })
      await t.click('[data-action="menu"][data-value="row:web-3"]', '[data-value="snooze:hour"]')
      const button = await size()
      ok(button.full <= button.shown, `from the button it shows ${button.shown} of ${button.full}px`)
      await t.click('[data-action="menu"][data-value="row:web-3"]')
      await t.waitFor(() => !document.querySelector('.menu-list:not(.is-closing)'))
      await t.call((s) => {
        const r = document.querySelector(s).getBoundingClientRect()
        document.querySelector(s).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 5 }))
      }, row)
      await t.waitFor(() => !!document.querySelector('.menu-list:not(.is-closing) [data-value="snooze:hour"]'))
      const pointer = await size()
      ok(pointer.full <= pointer.shown, `from a right-click it shows ${pointer.shown} of ${pointer.full}px`)
    }
  },
  135: {
    title: "a board card's menu shows every action without scrolling when the frame has room",
    page: 'board',
    size: [1280, 900],
    run: async (t) => {
      await t.click('.board [data-action="menu"][data-value="row:web-3"]', '.board [data-value="snooze:hour"]')
      const list = await t.call(() => {
        const list = document.querySelector('.board .menu-list:not(.is-closing)')
        return { shown: list.clientHeight, full: list.scrollHeight }
      })
      ok(list.full <= list.shown, `it shows ${list.shown} of ${list.full}px`)
    }
  }
}

CHECKS[136] = {
  title: 'reads refused for too many panel requests are asked again, so the to-dos still load and no error is left',
  seed: { limited: 12 },
  run: async (t) => {
    await t.waitFor(() => !!document.querySelector('#list [data-drag-id]'))
    await sleep(500)
    const error = await t.call(() => (document.querySelector('#error').hidden ? '' : document.querySelector('#error').textContent))
    ok(error === '', `the panel still says ${JSON.stringify(error)}`)
  }
}

CHECKS[137] = {
  title: "a done to-do's Actions menu, its button at the left edge, opens inside the panel",
  run: async (t) => {
    await t.click('[data-action="open"][data-id="web-2"]', '#d-title')
    await t.click('#d-subs [data-action="open"][data-id="web-5"]')
    await t.waitFor(() => !document.querySelector('.agent-actions .start-btn, .agent-actions .split-btn'))
    await t.click('.agent-more [data-action="menu"]', '.agent-more .menu-list')
    await sleep(400)
    const box = await t.call(() => {
      const r = document.querySelector('.agent-more .menu-list:not(.is-closing)').getBoundingClientRect()
      return { left: Math.round(r.left), right: Math.round(r.right), width: innerWidth }
    })
    ok(box.left >= 0 && box.right <= box.width, `the menu spans ${box.left} to ${box.right} of ${box.width}px`)
  }
}

CHECKS['ux-modals-and-undo'] = {
  title: 'confirm dialog traps Escape, dismissed to-do Undo still answers Ctrl+Z, and More footer links are not hijacked by menuKey',
  run: async (t) => {
    // 1. Escape in #confirm-dialog closes only the modal, leaving Details open.
    await t.click('[data-action="open"][data-id="web-2"]', '#d-title')
    await t.click('.d-foot [data-action="delete"]', '#confirm-dialog[open]')
    await t.key('Escape')
    await t.waitFor(() => !document.querySelector('#confirm-dialog').open)
    const detailsOpen = await t.call(() => !document.querySelector('#details-view').hidden)
    ok(detailsOpen, 'Escape in confirm-dialog closed Details underneath')
    await t.click('[data-action="close"]', '#list')

    // 2. Dismissing the Undo bar still lets Ctrl/Cmd+Z undo the held delete.
    await t.click('.row[data-drag-id="doc-1"] .row-more', '.menu-list')
    await t.click('.menu-list [data-value="delete"]')
    await t.waitFor(() => !document.querySelector('#todo-undo').hidden)
    await t.click('#todo-undo [data-action="undo-dismiss"]')
    await t.waitFor(() => document.querySelector('#todo-undo').hidden)
    await t.call(() => {
      const mac = /Mac|iPhone|iPad/.test(navigator.platform || '')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }))
    })
    await t.waitFor(() => !!document.querySelector('.row[data-drag-id="doc-1"]'))

    // 3. ArrowDown in More focuses the menuitem, and Enter on a footer link does not trigger items[0] (Standup report).
    await t.click('.head-more .menu-button', '.head-more .menu-list')
    await t.key('ArrowDown')
    const focusedItem = await t.call(() => document.activeElement?.matches('.head-more .menu-item.is-active') ?? false)
    ok(focusedItem, 'ArrowDown in More did not focus the active menuitem')
    await t.call(() => document.querySelector('.head-more .menu-foot a')?.focus())
    await t.key('Enter')
    await sleep(150)
    const openedPage = await t.call(() => !document.querySelector('#details-view').hidden)
    ok(!openedPage, 'Enter on More footer link triggered a menu item page')
  }
}

CHECKS['ux-board-priority-and-modal'] = {
  title: 'clearing a non-first board card priority keeps focus on that card, and risky row-menu Delete closes the menu and allows Tab inside confirm-dialog',
  page: 'board',
  run: async (t) => {
    // 1. Clearing priority on a non-first board card keeps focus on that card's .card-open.
    const cardId = await t.call(() => {
      const cards = [...document.querySelectorAll('#board .card[data-drag-id]')]
      return cards.slice(1).find((c) => c.querySelector('.card-meta .prio [data-action="menu"]'))?.dataset.dragId ?? null
    })
    ok(cardId, 'expected a non-first board card with priority')
    await t.click(`.card[data-drag-id="${cardId}"] .card-meta .prio [data-action="menu"]`, `.card[data-drag-id="${cardId}"] .card-meta .prio .menu-list`)
    await t.click(`.card[data-drag-id="${cardId}"] .card-meta .prio [data-value="none"]`)
    await sleep(150)
    const focusedCard = await t.call(() => document.activeElement?.closest('.card')?.dataset.dragId ?? null)
    ok(focusedCard === cardId, `focus jumped to ${focusedCard} instead of ${cardId}`)

    // 2. Risky delete from card menu closes the menu behind #confirm-dialog and restores focus on Cancel.
    await t.click('.card[data-drag-id="web-2"] .row-more', '.card[data-drag-id="web-2"] .row-actions .menu-list')
    await t.click('.card[data-drag-id="web-2"] .row-actions [data-value="delete"]', '#confirm-dialog[open]')
    await sleep(150)
    const stuckMenu = await t.call(() => !!document.querySelector('.card[data-drag-id="web-2"] .row-actions .menu-list:not(.is-closing)'))
    ok(!stuckMenu, 'row actions menu remained open behind confirm-dialog')
    await t.key('Escape')
    await t.waitFor(() => !document.querySelector('#confirm-dialog').open)
    const restored = await t.call(() => document.activeElement?.closest('.card')?.dataset.dragId === 'web-2' && document.activeElement?.classList.contains('row-more'))
    ok(restored, 'focus did not return to web-2 row-more on Cancel')

    // 3. With the board drawer open, Tab moves inside #confirm-dialog instead of being trapped by the drawer.
    await t.click('.card[data-drag-id="web-2"] .card-open', '#d-title')
    await t.click('.d-foot [data-action="delete"]', '#confirm-dialog[open]')
    await t.key('Tab')
    const inConfirm = await t.call(() => document.activeElement?.closest('#confirm-dialog')?.id === 'confirm-dialog' && document.activeElement?.getAttribute('value') === 'delete')
    ok(inConfirm, 'Tab inside confirm-dialog over open board drawer did not reach Delete button')
    await t.key('Escape')
    await t.waitFor(() => !document.querySelector('#confirm-dialog').open)
    const drawerStillOpen = await t.call(() => !document.querySelector('#details-view').hidden)
    ok(drawerStillOpen, 'Escape in confirm-dialog closed the board drawer underneath')
  }
}

CHECKS['v170-review-telemetry-trust'] = {
  title: '1.7.0: Settings Send test, Standup effort totals, Review evidence (git + Check PR), tokens and CLI provenance all work without flushing Undo',
  run: async (t) => {
    // 1. Seed tokens, Review evidence, Standup effort (web-4 is done today), and a CLI-filed ready to-do (doc-1).
    await t.call(() => {
      const now = Date.now()
      demo.replies['notify.test'] = () => ({ supported: true, delivered: false })
      demo.replies['effort.all'] = () => ({ 'web-4': { spent: 45 * 60_000, tokens: 32_000 } })
      demo.replies['todos.activity'] = ({ id }) =>
        id === 'api-1'
          ? { entries: [{ at: now - 3600_000, what: 'Created', by: 'claude' }], estimate: 60, spent: 80 * 60_000, tokens: 48_000 }
          : { entries: [{ at: now - 3600_000, what: 'Created' }], estimate: 60, spent: 80 * 60_000 }
      demo.replies['todos.evidence'] = ({ includePr }) => ({
        files: 3,
        added: 42,
        removed: 10,
        untracked: 1,
        dirty: true,
        branch: 'feat/rate-limit',
        base: 'main',
        pr: includePr ? { number: 42, url: 'https://github.com/acme/api/pull/42', state: 'OPEN', isDraft: false } : null,
        prChecked: Boolean(includePr),
        checkedAt: now
      })
      demo.storage.todos = demo.storage.todos.map((x) =>
        x.id === 'api-1'
          ? { ...x, sessions: [{ workspaceId: 'ws1', workspace: 'api', branch: 'feat/rate-limit', agent: 'claude', terminalId: 't-ev', sessionId: 's-ev', state: 'done', at: now, startedAt: now - 60_000 }] }
          : x.id === 'doc-1'
            ? { ...x, createdBy: 'claude' }
            : x
      )
      demo.changed('todos')
    })
    await sleep(300)
    const badge = await t.call(() => document.querySelector('[data-drag-id="doc-1"] .from-agent')?.textContent ?? '')
    ok(badge === 'from Claude', `expected provenance pill, got ${JSON.stringify(badge)}`)

    // 2. Open In review to-do: shows Review evidence diff + Check PR + tokens outside overrun span.
    await t.openTodo('api-1')
    await t.waitFor(() => document.querySelector('#d-evidence .evidence-summary')?.textContent?.includes('3 files changed'))
    const spent = await t.text('#d-spent')
    ok(spent.includes('~48k tokens'), `expected tokens in #d-spent, got ${spent}`)
    await t.click('#d-evidence [data-action="evidence-pr"]', '#d-evidence .evidence-pr')
    const pr = await t.text('#d-evidence .evidence-pr')
    ok(pr === 'PR #42 · Open', `expected PR chip, got ${JSON.stringify(pr)}`)
    await t.click('[data-action="close"]', '.head-more .menu-button')

    // 3. Hold an Undo tick, open Settings, press Send test -> Undo must stay alive and blocked warning shows.
    await t.click('[data-drag-id="doc-1"] .status-icon', '#todo-undo:not([hidden])')
    await t.click('.head-more .menu-button', '.head-more [data-value="settings"]')
    await t.click('.head-more [data-value="settings"]', '[data-action="test-notify"]')
    await t.click('[data-action="test-notify"]')
    await t.waitFor(() => document.querySelector('.setting-status')?.textContent?.includes('Not delivered'))
    const undoAlive = await t.call(() => !document.querySelector('#todo-undo').hidden)
    ok(undoAlive, 'notify.test flushed active Undo toast')
    await t.click('[data-action="close"]', '.head-more .menu-button')

    // 4. Open Standup report -> shows Totals and keeps Undo alive.
    await t.click('.head-more .menu-button', '.head-more [data-value="report"]')
    await t.click('.head-more [data-value="report"]', '.report-totals')
    const totals = await t.text('.report-totals')
    ok(totals.includes('45m agent') && totals.includes('~32k tokens'), `unexpected report totals: ${totals}`)
    const undoStillAlive = await t.call(() => !document.querySelector('#todo-undo').hidden)
    ok(undoStillAlive, 'effort.all flushed active Undo toast')
  }
}

CHECKS['v170-board-evidence-undo'] = {
  title: '1.7.0: Board drawer renders Review evidence (git + Check PR) and preserves active Undo',
  page: 'board',
  run: async (t) => {
    await t.call(() => {
      const now = Date.now()
      demo.replies['todos.evidence'] = ({ includePr }) => ({
        files: 2,
        added: 14,
        removed: 3,
        untracked: 0,
        dirty: false,
        branch: 'feat/board-ev',
        base: 'main',
        pr: includePr ? { number: 99, url: 'https://github.com/acme/api/pull/99', state: 'OPEN', isDraft: true } : null,
        prChecked: Boolean(includePr),
        checkedAt: now
      })
      demo.storage.todos = demo.storage.todos.map((x) =>
        x.id === 'api-1'
          ? { ...x, sessions: [{ workspaceId: 'ws1', workspace: 'api', branch: 'feat/board-ev', agent: 'claude', terminalId: 't-bev', sessionId: 's-bev', state: 'done', at: now, startedAt: now - 60_000 }] }
          : x
      )
      demo.changed('todos')
    })
    await sleep(300)
    // Hold an Undo tick from web-3's drawer, close it, then open api-1 -> evidence loads without flushing Undo.
    await t.click('.card[data-drag-id="web-3"] .card-open', '#d-title')
    await t.click('#d-status [data-value="done"]', '#todo-undo:not([hidden])')
    await t.click('.d-nav [data-action="close"]')
    await sleep(200)
    await t.click('.card[data-drag-id="api-1"] .card-open', '#d-title')
    await t.waitFor(() => document.querySelector('#d-evidence .evidence-summary')?.textContent?.includes('2 files changed'))
    const undoAlive = await t.call(() => !document.querySelector('#todo-undo').hidden)
    ok(undoAlive, 'todos.evidence flushed active Undo toast in board drawer')
    await t.click('#d-evidence [data-action="evidence-pr"]', '#d-evidence .evidence-pr')
    const pr = await t.text('#d-evidence .evidence-pr')
    ok(pr === 'PR #99 · Draft', `expected PR draft chip in board drawer, got ${JSON.stringify(pr)}`)
  }
}

CHECKS['css-connect-convert-menus'] = {
  title: 'connect-agent and convert-send menus stay inside a narrow 260px panel without right-edge clipping',
  size: [260, 800],
  run: async (t) => {
    await t.call(() => {
      demo.replies['projects.folders'] = () => ({ repo: 'acme/api', root: '/Users/demo/code/api', suggestions: [{ path: 'agent/todos', files: 2, todos: 4, own: 4, convert: 0 }], truncated: false })
      demo.replies['agents.running'] = () => [
        { terminalId: 'term-long', agent: 'claude', title: 'Refactor the entire authentication and session layer', state: 'working', workspace: 'acme-frontend-workspace', branch: 'feat/very-long-branch-name-for-clipping-check' }
      ]
    })
    const fits = async (menu) => {
      await t.waitFor((s) => !!document.querySelector(s) && !document.querySelector(s).disabled, `${menu} .menu-button`)
      await t.click(`${menu} .menu-button`, `${menu} .menu-list`)
      const box = await t.call((s) => {
        const r = document.querySelector(s).getBoundingClientRect()
        return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) }
      }, `${menu} .menu-list`)
      ok(box.width > 0 && box.left >= 0 && box.right <= 260, `${menu}: menu spans ${box.left}..${box.right} (w=${box.width}) in 260px panel`)
      await t.key('Escape')
    }
    // 1. Connect a folder -> Let an agent set it up (connect-agent).
    await t.click('.head-more .menu-button', '.head-more [data-value="connect"]')
    await t.click('.head-more [data-value="connect"]', '[data-menu="connect-repo"] .menu-button')
    await t.waitFor(() => !document.querySelector('[data-menu="connect-repo"] .menu-button').disabled)
    await t.click('[data-menu="connect-repo"] .menu-button', '[data-action="menu-pick"][data-value="acme/api"]')
    await t.click('[data-action="menu-pick"][data-value="acme/api"]')
    await fits('[data-menu="connect-agent"]')
    await t.click('[data-action="close"]', '.head-more .menu-button')

    // 2. Settings -> Projects -> Web problems -> Send to agent (convert-send).
    await t.click('.head-more .menu-button', '.head-more [data-value="settings"]')
    await t.click('.head-more [data-value="settings"]', '[data-action="open-projects"]')
    await t.click('[data-action="open-projects"]', '[data-action="project-problems"][data-tag="Web"]')
    await t.click('[data-action="project-problems"][data-tag="Web"]', '[data-menu="convert-send"] .menu-button')
    await fits('[data-menu="convert-send"]')
  }
}

CHECKS['css-board-card-menu-z'] = {
  title: 'an open board card actions menu stacks and hit-tests above card priority chips, and vice versa',
  page: 'board',
  size: [1280, 900],
  run: async (t) => {
    const sel = card('web-3')
    await t.click(`${sel} .row-more`, `${sel} .row-actions .menu-list`)
    const rowState = await t.call((c) => {
      const cardEl = document.querySelector(c)
      const actions = cardEl.querySelector('.card-head > .row-actions')
      const prio = cardEl.querySelector('.card-meta .prio')
      const list = actions.querySelector('.menu-list')
      const lr = list.getBoundingClientRect()
      const chips = [...cardEl.querySelectorAll('.card-meta .prio, .card-meta .chip')]
      const hits = chips
        .map((chip) => {
          const cr = chip.getBoundingClientRect()
          const x1 = Math.max(lr.left, cr.left), x2 = Math.min(lr.right, cr.right)
          const y1 = Math.max(lr.top, cr.top), y2 = Math.min(lr.bottom, cr.bottom)
          if (x2 - x1 < 2 || y2 - y1 < 2) return null
          const top = document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2)
          return { chip: chip.className, coveredByMenu: !!top?.closest('.row-actions .menu-list'), hit: top?.className ?? null }
        })
        .filter(Boolean)
      return {
        actionsZ: Number(getComputedStyle(actions).zIndex),
        prioZ: Number(getComputedStyle(prio).zIndex),
        hits
      }
    }, sel)
    ok(rowState.actionsZ > rowState.prioZ, `row-actions.is-open z-index (${rowState.actionsZ}) must exceed .prio (${rowState.prioZ})`)
    ok(rowState.hits.length > 0, 'menu did not overlap any card-meta chip (the check proves nothing)')
    ok(rowState.hits.every((h) => h.coveredByMenu), `chip bled above open card menu: ${JSON.stringify(rowState.hits)}`)
    await t.key('Escape')

    // Opening the priority menu raises .prio above .row-actions.
    await t.click(`${sel} .card-meta .prio [data-action="menu"]`, `${sel} .card-meta .prio .menu-list`)
    const prioState = await t.call((c) => {
      const cardEl = document.querySelector(c)
      return {
        actionsZ: Number(getComputedStyle(cardEl.querySelector('.card-head > .row-actions')).zIndex),
        prioZ: Number(getComputedStyle(cardEl.querySelector('.card-meta .prio')).zIndex)
      }
    }, sel)
    ok(prioState.prioZ > prioState.actionsZ, `prio.is-open z-index (${prioState.prioZ}) must exceed row-actions (${prioState.actionsZ})`)
  }
}

CHECKS['css-scratchpad-focus-ring'] = {
  title: 'Scratchpad list rows and open-note toolbar buttons keep their focus rings unclipped inside #notes-body',
  notesUi: {},
  run: async (t) => {
    const whole = async (selector) => {
      await t.waitFor((s) => !!document.querySelector(s), selector)
      const cut = await ringCut(t, selector)
      ok(cut === '', `${selector}: focus ring clipped at ${cut}`)
    }
    await whole('.notes-list .note-row')
    await whole('.notes-list .note-pin')
    await t.openNote('release')
    for (const selector of [
      '.note-nav [data-note-action="back"]',
      '.note-tools [data-note-action="pin"]',
      '.note-tools [data-note-action="copy"]',
      '.note-tools [data-note-action="edit"]',
      '.note-tools [data-note-action="delete"]'
    ]) {
      await whole(selector)
    }
    await t.click('[data-note-action="edit"]', EDITOR)
    await whole('.note-nav [data-note-action="back"]')
    await whole('.format-bar [data-format]')
  }
}

CHECKS['cmd-palette'] = {
  title: 'Command Palette v2 supports Mod+K, fuzzy match + highlights, contextual open-todo actions, MRU recents, quick-create, and lazy pages',
  run: async (t) => {
    const modK = async () => {
      const modifiers = process.platform === 'darwin' ? 4 : 2
      await t.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers })
      await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers })
      await sleep(250)
    }

    // 1. Focus a row, press Mod+K, verify dialog + combobox + focus + CSS cascade (padding/gap 0), then Esc restores focus.
    await t.focus('#list button.title[data-action="open"][data-id="web-2"]')
    await modK()
    ok(await t.call(() => document.querySelector('#palette-dialog')?.open === true), 'Mod+K did not open palette dialog')
    const palCss = await t.call(() => {
      const s = getComputedStyle(document.querySelector('#palette-dialog'))
      return { padding: s.padding, gap: s.rowGap }
    })
    ok(palCss.padding === '0px' && palCss.gap === '0px', `expected palette padding/gap 0px, got ${JSON.stringify(palCss)}`)
    ok(await t.call(() => document.activeElement?.id === 'cmd-input'), `palette focus landed on ${await t.focused()}`)
    ok(await t.call(() => document.querySelector('#cmd-input')?.getAttribute('aria-activedescendant') === 'cmd-opt-0'), 'first option not active')
    await t.key('Escape')
    ok(await t.call(() => document.querySelector('#palette-dialog')?.open === false), 'Esc did not close palette dialog')
    ok(/title.* open web-2/.test(await t.focused()), `Esc did not restore focus to opener; focused ${await t.focused()}`)

    // 2. Fuzzy subsequence match ('flk' -> 'Fix flaky tests') with <mark class="cmd-hi"> highlights -> opens WEB-3 details.
    await modK()
    await t.type('flk')
    await sleep(150)
    const fuzzyHit = await t.call(() => ({
      ref: document.querySelector('#cmd-opt-0 .cmd-ref')?.textContent?.trim() ?? null,
      marks: document.querySelectorAll('#cmd-opt-0 mark.cmd-hi').length
    }))
    ok(fuzzyHit.ref === 'WEB-3' && fuzzyHit.marks > 0, `expected fuzzy match WEB-3 with highlights, got ${JSON.stringify(fuzzyHit)}`)
    await t.key('Enter')
    await t.waitFor(() => document.querySelector('#d-title')?.value?.includes('Fix flaky tests'))

    // 3. Contextual Current to-do actions while WEB-3 is open + `>` action prefix changes status live.
    await modK()
    const ctxHead = await t.call(() => ({
      firstGroup: document.querySelector('#cmd-list .cmd-group')?.textContent?.trim() ?? null,
      firstLabel: document.querySelector('#cmd-opt-0 .cmd-label')?.textContent?.trim() ?? null
    }))
    ok(ctxHead.firstGroup === 'Current to-do' && /WEB-3/.test(ctxHead.firstLabel ?? ''), `expected contextual open-todo actions, got ${JSON.stringify(ctxHead)}`)
    await t.type('>move review')
    await sleep(150)
    const moveLabel = await t.call(() => document.querySelector('#cmd-opt-0 .cmd-label')?.textContent?.trim() ?? null)
    ok(/Move WEB-3 to In review/i.test(moveLabel ?? ''), `expected Move WEB-3 to In review, got ${JSON.stringify(moveLabel)}`)
    await t.key('Enter')
    await t.waitFor(() => document.querySelector('#d-status [data-value="review"][aria-checked="true"]') !== null)
    await t.key('Escape')
    await t.waitFor(() => document.querySelector('#details-view')?.hidden === true)

    // 4. MRU Recent section remembers WEB-3 in empty state, `@` focus mode scopes to Web, and Quick-create adds a to-do.
    await modK()
    const recentState = await t.call(() => ({
      groups: [...document.querySelectorAll('#cmd-list .cmd-group')].map((el) => el.textContent?.trim()),
      firstRef: document.querySelector('#cmd-opt-0 .cmd-ref')?.textContent?.trim() ?? null
    }))
    ok(recentState.groups.includes('Recent') && recentState.firstRef === 'WEB-3', `expected MRU Recent with WEB-3, got ${JSON.stringify(recentState)}`)
    await t.type('@Web')
    await sleep(150)
    const focusState = await t.call(() => ({
      groups: [...document.querySelectorAll('#cmd-list .cmd-group')].map((el) => el.textContent?.trim()),
      first: document.querySelector('#cmd-opt-0 .cmd-label')?.textContent?.trim() ?? null
    }))
    ok(focusState.groups.length === 1 && focusState.groups[0] === 'Focus' && focusState.first === 'Web', `expected @Web Focus-only results, got ${JSON.stringify(focusState)}`)
    await t.key('Escape')

    await modK()
    await t.type('Audit cache #perf !high')
    await sleep(150)
    const qcLabel = await t.call(() => document.querySelector('#cmd-opt-0 .cmd-label')?.textContent?.trim() ?? null)
    ok(/Create to-do:.*Audit cache/i.test(qcLabel ?? ''), `expected quick-create option, got ${JSON.stringify(qcLabel)}`)
    await t.key('Enter')
    await t.waitFor(() => /Audit cache/.test(document.querySelector('#list')?.textContent ?? ''))

    // 5. Open via More menu -> Command palette, navigate with ArrowDown/Up, jump to lazy Standup report, Calendar & Guide.
    await t.click('.head-more .menu-button', '.head-more [data-value="palette"]')
    await t.click('.head-more [data-value="palette"]', '#palette-dialog[open] #cmd-input')
    await t.key('ArrowDown')
    ok(await t.call(() => document.querySelector('#cmd-input')?.getAttribute('aria-activedescendant') === 'cmd-opt-1'), 'ArrowDown did not advance active option')
    await t.key('ArrowUp')
    ok(await t.call(() => document.querySelector('#cmd-input')?.getAttribute('aria-activedescendant') === 'cmd-opt-0'), 'ArrowUp did not return to option 0')
    await t.type('Standup report')
    await sleep(150)
    await t.key('Enter')
    await t.waitFor(() => /Standup/i.test(document.querySelector('#details-view')?.textContent ?? ''))

    await modK()
    await t.type('Calendar')
    await sleep(150)
    await t.key('Enter')
    await t.waitFor(() => document.querySelector('.cal-grid') !== null)

    await modK()
    await t.type('Open Guide')
    await sleep(150)
    await t.key('Enter')
    await t.waitFor(() => /Guide/i.test(document.querySelector('.page-title')?.textContent ?? ''))
    const chunks = await t.call(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((n) => n.includes('/chunks/'))
    )
    ok(chunks.some((n) => /\/chunks\/guide-/.test(n)) && chunks.some((n) => /\/chunks\/cold-pages-/.test(n)), `expected lazy ESM chunks fetched over HTTP, got ${JSON.stringify(chunks)}`)

    await modK()
    await t.type('Board view')
    await sleep(150)
    await t.key('Enter')
    await t.waitFor(() => document.querySelector('#board')?.hidden === false && document.querySelector('#details-view')?.hidden === true)
  }
}

const only = process.argv.slice(2)
const unknown = only.filter((name) => !CHECKS[name])
if (unknown.length) throw new Error(`no check ${unknown.join()}; there are ${Object.keys(CHECKS).join()}`)

const bundles = mkdtempSync(join(tmpdir(), 'dandori-check-'))
let failed = 0
let server = null
try {
  const built = spawnSync(
    `npx -y esbuild@0.25.10 "${join(here, 'panel.ts')}" "${join(here, 'board.ts')}" --bundle --minify --splitting --format=esm "--outdir=${bundles}" "--entry-names=[name].bundle" "--chunk-names=chunks/[name]-[hash]" --log-level=error`,
    { shell: true, stdio: 'inherit', cwd: root }
  )
  if (built.status !== 0) throw new Error('esbuild failed')
  server = await serveBundles(bundles)
  const pages = server.pages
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
        await tab.open(`${pages[check.page ?? 'panel']}#${encodeURIComponent(JSON.stringify(seed))}`, check.size ?? (check.page === 'board' ? BOARD : PANEL), 1)
        await tab.waitFor(() => document.querySelector('[data-action="open"]'))
        await sleep(300)
        await check.run(t)
        tab.assertClean(label, { allow: check.allowErrors ?? [] })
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
  if (server) await server.close()
  rmSync(bundles, { recursive: true, force: true, maxRetries: 5 })
}
console.log(failed ? `${failed} failed` : 'All checks passed')
process.exitCode = failed ? 1 : 0
