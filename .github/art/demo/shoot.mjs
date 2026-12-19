// Drives headless Chrome over the DevTools protocol: captures the demo panel and board, then lays out the README and catalog images.
// node shoot.mjs captures <bundle dir> <captures dir> [scene…]   — each scene (or those named) in both themes, from the esbuild bundles of panel.ts and board.ts
// node shoot.mjs images <captures dir> <images dir>     — board-*.webp and settings-*.webp
// node shoot.mjs render <page.html[#hash]> <width> <height> <scale> <png>   — one art page, such as hero.html#dark or cover.html
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const CHROME = process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const WEBP_QUALITY = 90
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const THEMES = ['dark', 'light']
const PANEL = [420, 800]
/** The hero's and the cover's panels, taller than the composites' cards. */
const TALL = [420, 872]
/** The hero's three panels: narrower, so their text is larger on the page. */
const HERO = [360, 1010]


/** A story scene: a narrow, tall panel at 3x, so a clip of it stays sharp when a picture draws it large. */
const STORY = { page: 'panel', size: [340, 1100], scale: 3, story: true, notesUi: { collapsed: true } }

/** Each state as the page opens it (`ui`, `notesUi`: stored view state) and the clicks that follow. */
const SCENES = {
  'r3-header': { page: 'panel', size: [420, 360], notesUi: { collapsed: true } },
  'r3-header-300': { page: 'panel', size: [300, 360], notesUi: { collapsed: true } },
  'r3-connect': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: openConnect },
  'r3-connect-300': { page: 'panel', ui: { scope: 'project:Web' }, size: [300, 800], notesUi: { collapsed: true }, steps: openConnect },
  'r3-connect-repo': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: (tab) => connectMenu(tab, 'connect-repo') },
  'r3-connect-folder': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: (tab) => connectMenu(tab, 'connect-folder') },
  'r3-connect-agent': { page: 'panel', ui: { scope: 'project:Web' }, notesUi: { collapsed: true }, steps: (tab) => connectMenu(tab, 'connect-agent') },
  'r3-connect-done': {
    page: 'panel',
    ui: { scope: 'project:Web' },
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openConnect(tab)
      await tab.click('[data-action="connect-go"]:not([disabled])', '[data-action="connect-done"]')
    }
  },
  'r3-projects': { page: 'panel', notesUi: { collapsed: true }, steps: openProjects },
  'r3-empty': { page: 'panel', notesUi: { collapsed: true }, ui: { scope: 'project:Mobile' }, ready: '.empty-connect' },
  'r3-file': { page: 'panel', notesUi: { collapsed: true }, steps: openFileRow },
  'r3-file-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openFileRow },
  'r3-guide-files': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-files')) },
  'cn-projects': { page: 'panel', notesUi: { collapsed: true }, steps: openProjects },
  'cn-projects-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openProjects },
  'cn-folder-scanning': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openFolder(tab, false) },
  'cn-folder-menu': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openFolder(tab, true) },
  'cn-other-folder': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openFolder(tab, true)
      await tab.click('.proj-more [data-action="menu-pick"][data-value="folder-other"]', '#p-folder')
    }
  },
  'cn-confirm': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openFolder(tab, true)
      await tab.click('.proj-more [data-action="menu-pick"][data-value="folder:docs/tasks"]', '.proj-row.is-confirm')
    }
  },
  'cn-convert': { page: 'panel', notesUi: { collapsed: true }, steps: openConvert },
  'cn-convert-send': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openConvert(tab)
      await tab.click('[data-action="menu"][data-value="convert-send"]', '.send-pick .menu-list .menu-item')
      await tab.fit('.send-pick .menu-list')
    }
  },
  'cn-settings': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openMore(tab, 'settings', '.settings') },
  'cn-header': { page: 'panel', size: [420, 360], notesUi: { collapsed: true } },
  'cn-header-300': { page: 'panel', size: [300, 360], notesUi: { collapsed: true } },
  'l-offers': { page: 'panel', offers: true, notesUi: { collapsed: true }, ready: '.offers' },
  'l-offers-300': { page: 'panel', offers: true, size: [300, 800], notesUi: { collapsed: true }, ready: '.offers' },
  'lv-problems': { page: 'panel', live: true, notesUi: { collapsed: true }, ready: '.problems', steps: (tab) => tab.click('[data-action="problems-show"]', '.problem-list') },
  'lv-problems-300': { page: 'panel', live: true, size: [300, 800], notesUi: { collapsed: true }, ready: '.problems', steps: (tab) => tab.click('[data-action="problems-show"]', '.problem-list') },
  'lv-conflict': { page: 'panel', live: true, notesUi: { collapsed: true }, steps: async (tab) => (await openTodo(tab, 'web-3'), await tab.waitFor(() => document.querySelector('.d-conflict'))) },
  'fw-menu': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => tab.click('[data-action="menu"][data-value="scope"]', '.scope .menu-list [data-value="follow"]') },
  'fw-following': { page: 'panel', ui: { follow: true }, notesUi: { collapsed: true }, ready: '.scope.is-following', steps: followingWeb },
  'fw-following-300': { page: 'panel', ui: { follow: true }, size: [300, 800], notesUi: { collapsed: true }, ready: '.scope.is-following', steps: followingWeb },
  'px-projects': { page: 'panel', notesUi: { collapsed: true }, steps: openProjects },
  'px-projects-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openProjects },
  'rm-confirm': { page: 'panel', notesUi: { collapsed: true }, steps: openDeleteConfirm },
  'l-settings': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openMore(tab, 'settings', '#s-folder')
      await tab.waitFor(() => document.querySelector('#s-folder').value === 'agent/todos')
      await tab.fit('#s-folder')
    }
  },
  'l-file': { page: 'panel', notesUi: { collapsed: true }, steps: openListItem },
  'l-file-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: openListItem },
  'l-convert': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openConvert(tab)
      await tab.fit('.convert-list')
    }
  },
  // Opening the menu scans again; the scene waits for its folders, so cn-folder-scanning keeps the scan's 1.5 s delay.
  'l-connect-folder': {
    page: 'panel',
    ui: { scope: 'project:Web' },
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await connectMenu(tab, 'connect-folder')
      await tab.waitFor(() => !document.querySelector('[data-menu="connect-folder"] .menu-list').textContent.includes('Scanning'))
      await tab.fit('[data-menu="connect-folder"] .menu-list')
    }
  },
  board: { page: 'board', size: [1280, 800] },
  // The README's first picture (app.html): the board beside the sidebar, where an open to-do asks for an answer.
  'app-board': { page: 'board', size: [1280, 760], story: true, answered: true },
  'app-side': { page: 'panel', size: [360, 760], story: true, answered: true, notesUi: { collapsed: true }, steps: async (tab) => (await hideUnread(tab), await openTodo(tab, 'api-1')) },
  list: { page: 'panel', size: HERO, notesUi: { collapsed: true }, steps: async (tab) => (await hideUnread(tab), await fold(tab, 'agents', 'loose', 'today')) },
  // The cover's panel: the whole Active list.
  cover: { page: 'panel', size: TALL, notesUi: { collapsed: true }, steps: async (tab) => (await hideUnread(tab), await fold(tab, 'loose', 'today')) },
  // Hand it to agents: the queue with two agents at work and two waiting, over Agents now; its list folded so the to-dos above stay in view.
  agents: {
    page: 'panel',
    size: HERO,
    agents: true,
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await hideUnread(tab)
      await openDrawer(tab)
      await fold(tab, 'today')
      await tab.call(() => document.querySelectorAll('*').forEach((el) => (el.scrollTop = 0)))
    }
  },
  settings: { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openMore(tab, 'settings', '.settings') },
  projects: {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openMore(tab, 'settings', '.settings')
      await tab.click('[data-action="open-projects"]', '#p-rows .proj-row')
      await tab.click('[data-action="menu"][data-value="proj:Web"]', '.proj-more .menu-list')
    }
  },
  focus: { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => tab.click('[data-action="menu"][data-value="scope"]', '.scope .menu-list') },
  // See what got done: this week's Standup report over the open Notes pane.
  report: {
    page: 'panel',
    size: HERO,
    notesUi: { split: 0.42 },
    steps: async (tab) => {
      await hideUnread(tab)
      await tab.click('.head-more .menu-button', '.head-more .menu-list')
      await tab.click('.head-more [data-value="report"]', '[data-action="report-span"]')
      await tab.click('[data-action="report-span"][data-value="week"]', '[data-action="report-span"][data-value="week"][aria-pressed="true"]')
    }
  },
  // The README's story pictures (story.html): each clip is the element or elements a picture shows, saved as <scene>-<clip>-<theme>.png.
  'story-add': {
    ...STORY,
    steps: async (tab) => {
      await tab.click('#add')
      await tab.evaluate(`window.had = [...document.querySelectorAll('#list .row')].map((el) => el.dataset.dragId)`)
      await tab.type('Fix flaky tests !high +web due:today')
      await tab.clip('typed', ['.composer'], 3)
      await tab.press('Enter', 13)
      const added = () => [...document.querySelectorAll('#list .row')].find((el) => el.textContent.includes('Fix flaky tests') && !window.had.includes(el.dataset.dragId))
      await tab.waitFor(added)
      await tab.evaluate(`(${added}).call().id = 'story-added'; document.activeElement.blur()`)
      await tab.clip('row', ['#story-added'], 0)
    }
  },
  'story-start': {
    ...STORY,
    steps: async (tab) => {
      await openTodo(tab, 'web-3')
      await tab.clip('title', ['#d-title'])
      // 6px, not 8: the next section's divider sits just under these buttons.
      await tab.clip('agent', ['#d-agent .agent-start', '#d-agent .agent-worktree-row', '#d-agent .agent-actions'], 6)
    }
  },
  'story-watch': { ...STORY, steps: async (tab) => (await openDrawer(tab), tab.clip('agents', ['section[data-key="agents"]'], 0)) },
  'story-review': {
    ...STORY,
    steps: async (tab) => {
      await openDrawer(tab)
      const today = '[data-action="section-fold"][data-key="today"]'
      if (await tab.evaluate(`document.querySelector('${today}').getAttribute('aria-expanded') === 'false'`)) await tab.click(today, `${today}[aria-expanded="true"]`)
      await tab.clip('review', ['#group-review', '#group-review + .group-items'])
      await tab.clip('today', ['section[data-key="today"]'])
    }
  },
  'story-reply': { ...STORY, answered: true, steps: async (tab) => (await openTodo(tab, 'api-1'), tab.clip('agent', ['#d-title', '#d-agent'])) },
  'story-queue': {
    ...STORY,
    agents: true,
    steps: async (tab) => {
    await openDrawer(tab)
    // The sticky summary bar would cover the queue's own heading.
    await tab.call(() => [...document.querySelectorAll('button')].find((b) => /queued/.test(b.textContent))?.remove())
    await tab.clip('queue', ['section[data-key="queue"]'], 0)
    }
  },
  'story-actions': {
    ...STORY,
    steps: async (tab) => {
      await openTodo(tab, 'api-1')
      await tab.click('[data-action="menu"][data-value="agent-actions"]', '[data-menu="agent-actions"] .menu-list')
      await tab.clip('menu', ['[data-menu="agent-actions"] .menu-list'], 0)
    }
  },
  'story-board': { page: 'board', size: [1180, 800], scale: 2, story: true, answered: true,steps: (tab) => tab.clip('columns', ['.column:has([data-drop-status="ready"])', '.column:has([data-drop-status="doing"])', '.column:has([data-drop-status="review"])']) },
  'story-report': {
    ...STORY,
    notesUi: { split: 0.42 },
    steps: async (tab) => {
      await tab.click('.head-more .menu-button', '.head-more .menu-list')
      await tab.click('.head-more [data-value="report"]', '[data-action="report-span"]')
      await tab.click('[data-action="report-span"][data-value="week"]', '[data-action="report-span"][data-value="week"][aria-pressed="true"]')
      await tab.clip('standup', ['.report .report-nav', '.report .report-list', '.report .tabs', '.report-copy', '[data-action="report-copy"]'])
      await tab.clip('notes', ['.notes'])
    }
  },
  'story-file': {
    ...STORY,
    // Wide enough to show the file's whole path.
    size: [400, 1100],
    steps: async (tab) => {
      await openTodo(tab, 'web-2')
      await tab.clip('todo', ['#d-title', '#d-description', '#d-progress'])
      await tab.clip('props', ['.props:not(.d-agent-sec) > :nth-child(-n+2)'])
      await tab.clip('path', ['#d-file-row'], 0)
      writeFileSync(join(tab.out, 'story-file.js'), `window.demoFile = ${JSON.stringify(await tab.evaluate('globalThis.demoFile'))}\n`)
    }
  },
  'header-300': { page: 'panel', size: [300, 360], notesUi: { collapsed: true } },
  'header-420': { page: 'panel', size: [420, 360], notesUi: { collapsed: true } },
  /** The fullest header: file storage adds Reload from files to More. */
  'header-300-files': {
    page: 'panel',
    size: [300, 360],
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openMore(tab, 'settings', '.settings')
      await tab.click('[data-action="set-storage"][data-value="files"]', '.segmented[data-value="files"]')
      await tab.click('[data-action="close"]', '.head-more .menu-button')
    }
  },
  guide: { page: 'panel', notesUi: { collapsed: true }, steps: openGuide },
  'guide-agents': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-keys')) },
  'guide-brief': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-agent-brief')) },
  'guide-brief-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true }, steps: async (tab) => (await openGuide(tab), tab.top('#g-agent-brief')) },
  'guide-copied': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openGuide(tab)
      await tab.top('#g-agent-brief')
      await tab.click('[data-action="copy-brief"]', '.guide-copy.is-copied')
    }
  },
  'guide-board': { page: 'board', size: [1280, 800], steps: openGuide },
  'sub-list': { page: 'panel', notesUi: { collapsed: true } },
  'sub-list-300': { page: 'panel', size: [300, 800], notesUi: { collapsed: true } },
  'sub-board': { page: 'board', size: [1280, 800], scale: 1 },
  'sub-parent-details': { page: 'panel', notesUi: { collapsed: true }, steps: async (tab) => (await openTodo(tab, 'web-2'), tab.top('#d-subs-wrap')) },
  'sub-parent-add': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openTodo(tab, 'web-2')
      await tab.top('#d-subs-wrap')
      await tab.click('#d-sub-add')
      await tab.type('Keyboard focus rings')
    }
  },
  /** A to-do in review whose agent has finished: the fullest Agent section, with the reply box. */
  'details-agent': { page: 'panel', size: [340, 900], answered: true, notesUi: { collapsed: true }, steps: async (tab) => (await openTodo(tab, 'api-1'), tab.top('.prop:has(#d-agent)')) },
  'sub-child-details': { page: 'panel', notesUi: { collapsed: true }, steps: (tab) => openTodo(tab, 'web-7') },
  'sub-make-sub': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openTodo(tab, 'web-3')
      await tab.click('#d-parent-find', '#d-parent-menu .menu-item')
      await tab.fit('#d-parent-menu .menu-list')
    }
  },
  'sub-checklist-promote': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openTodo(tab, 'web-2')
      await tab.fit('.md-task:last-of-type')
      await tab.hover('.md-task:last-of-type .promote')
    }
  },
  'sub-nested-settings': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openMore(tab, 'settings', '.settings')
      await tab.click('[data-action="set-subs"][data-value="parent"]', '[data-action="set-subs"][data-value="parent"][aria-checked="true"]')
    }
  },
  'sub-nested': {
    page: 'panel',
    notesUi: { collapsed: true },
    steps: async (tab) => {
      await openMore(tab, 'settings', '.settings')
      await tab.click('[data-action="set-subs"][data-value="parent"]', '[data-action="set-subs"][data-value="parent"][aria-checked="true"]')
      await tab.click('[data-action="close"]', '#list [data-action="open"]')
    }
  }
}

/** The header's More › Connect a folder; waits for the folder scan of the prefilled repo. */
async function openConnect(tab) {
  await tab.click('.head-more .menu-button', '.head-more .menu-list')
  await tab.click('.head-more [data-value="connect"]', '.connect-steps')
  await tab.waitFor(() => !document.querySelector('.connect-steps')?.textContent.includes('Scanning'))
}

async function connectMenu(tab, name) {
  await openConnect(tab)
  await tab.click(`[data-action="menu"][data-value="${name}"]`, `[data-menu="${name}"] .menu-list`)
  await tab.fit(`[data-menu="${name}"] .menu-list`)
}

/** Ship dark mode (Web, connected) with its File row shown. */
async function openFileRow(tab) {
  await openTodo(tab, 'web-2')
  await tab.waitFor(() => !document.querySelector('#d-file-row')?.hidden)
  await tab.fit('#d-file-row')
}

async function openProjects(tab) {
  await openMore(tab, 'settings', '.settings')
  await tab.click('[data-action="open-projects"]', '#p-rows .proj-row')
}

/** Web's ⋯ → Folder; `loaded` waits for the scan's suggestions. */
async function openFolder(tab, loaded) {
  await openProjects(tab)
  await tab.click('[data-action="menu"][data-value="proj:Web"]', '.proj-more .menu-list')
  await tab.click('.proj-more [data-action="menu-pick"][data-value="folder"]', '.proj-more .menu-list')
  if (loaded) await tab.waitFor(() => document.querySelector('.proj-more [data-value="folder-other"]') && document.querySelectorAll('.proj-more .menu-item').length > 3)
  await tab.fit('.proj-more .menu-list')
}

/** Web's ⋯ → Delete, the confirm a connected project shows. */
async function openDeleteConfirm(tab) {
  await openProjects(tab)
  await tab.click('[data-action="menu"][data-value="proj:Web"]', '.proj-more .menu-list')
  await tab.click('.proj-more [data-action="menu-pick"][data-value="delete"]', '.proj-row.is-confirm')
}

/** WEB-3, an item of Web's list file, with its File row shown. */
async function openListItem(tab) {
  await openTodo(tab, 'web-3')
  await tab.waitFor(() => document.querySelector('#d-file-row .file-move'))
  await tab.fit('#d-file-row')
}

async function openConvert(tab) {
  await openProjects(tab)
  await tab.click('[data-action="project-problems"][data-tag="Web"]', '.convert-files')
}

/** A to-do's details, opened from the list. */
async function openTodo(tab, id) {
  await tab.click(`#list [data-action="open"][data-id="${id}"] .title-text`, '#d-agent')
}

/** Following the demo's focused workspace, ws-web: its repo acme/web is Web's. */
async function followingWeb(tab) {
  await tab.waitFor(() => document.querySelector('.scope-name')?.textContent === 'Web')
}

/** Takes away the demo's line about the files it could not read. */
async function hideUnread(tab) {
  await tab.call(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Show')?.parentElement.remove())
}

/** A header More item. */
async function openMore(tab, value, then) {
  await tab.click('.head-more .menu-button', '.head-more .menu-list')
  await tab.click(`.head-more [data-value="${value}"]`, then)
}

/** Opens the summary bar under the list, which starts closed. */
async function openDrawer(tab) {
  await tab.waitFor(() => document.querySelector('[data-action="drawer"]'))
  if (await tab.evaluate(`document.querySelector('[data-action="drawer"]').getAttribute('aria-expanded') === 'false'`)) await tab.click('[data-action="drawer"]', '[data-action="drawer"][aria-expanded="true"]')
}

/** Folds the sections under the list, where the summary bar shows them. */
async function fold(tab, ...keys) {
  // Behind the closed summary bar there is nothing to fold.
  if (await tab.evaluate(`document.querySelector('[data-action="drawer"]')?.getAttribute('aria-expanded') === 'false'`)) return
  for (const key of keys) {
    await tab.waitFor((s) => document.querySelector(s), `[data-action="section-fold"][data-key="${key}"]`)
    // Some sections start folded: only an open one is clicked.
    if (await tab.evaluate(`document.querySelector('[data-action="section-fold"][data-key="${key}"]').getAttribute('aria-expanded') === 'true'`))
      await tab.click(`[data-action="section-fold"][data-key="${key}"]`, `[data-action="section-fold"][data-key="${key}"][aria-expanded="false"]`)
  }
}

/** The Guide, from the header's More menu. */
async function openGuide(tab) {
  await openMore(tab, 'guide', '.guide')
}

const COMPOSITES = {
  settings: [
    ['settings', 'Settings'],
    ['projects', 'Projects'],
    ['focus', 'Focus']
  ]
}

/** Repo files relative to the repo, others in full. */
const shown = (file) => (relative(root, file).startsWith('..') ? file : relative(root, file))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Headless Chrome with one tab, spoken to over its DevTools WebSocket. */
async function openChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'dandori-chrome-'))
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--disable-gpu', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const browserUrl = await new Promise((ok, fail) => {
    let log = ''
    chrome.stderr.on('data', (chunk) => {
      log += chunk
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(log)
      if (found) ok(found[1])
    })
    // On Windows the first chrome.exe may hand over to a detached browser and exit 0: the DevToolsActivePort poll below finds it.
    chrome.on('exit', (code) => (process.platform === 'win32' && code === 0 ? undefined : fail(new Error(`Chrome exited (${code}):\n${log}`))))
    // Chrome on Windows prints nothing to stderr: its DevToolsActivePort file in the profile says where it listens.
    const poll = setInterval(() => {
      try {
        const [port, path] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')
        if (port && path) {
          clearInterval(poll)
          ok(`ws://127.0.0.1:${port}${path}`)
        }
      } catch {}
    }, 200)
    setTimeout(() => (clearInterval(poll), fail(new Error(`Chrome gave no DevTools address:\n${log}`))), 30000).unref()
  })
  const { host } = new URL(browserUrl)
  const targets = await (await fetch(`http://${host}/json/list`)).json()
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok, fail) => {
    ws.addEventListener('open', ok)
    ws.addEventListener('error', fail)
  })

  let next = 0
  const pending = new Map()
  let pageError = null
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) {
      const p = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) p.fail(new Error(`${p.method}: ${m.error.message}`))
      else p.ok(m.result)
    } else if (m.method === 'Runtime.exceptionThrown') pageError ??= m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text
  })
  const send = (method, params = {}) =>
    new Promise((ok, fail) => {
      pending.set(++next, { ok, fail, method })
      ws.send(JSON.stringify({ id: next, method, params }))
    })
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(`${expression}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`)
    return result.value
  }
  // Runs `fn` in the page with `args` passed as JSON values, never spliced into code.
  const call = async (fn, ...args) => {
    const { result: global } = await send('Runtime.evaluate', { expression: 'globalThis' })
    const { result, exceptionDetails } = await send('Runtime.callFunctionOn', { functionDeclaration: String(fn), objectId: global.objectId, arguments: args.map((value) => ({ value })), returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(`${fn}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`)
    return result.value
  }
  const center = (selector) => call((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } }, selector)
  await send('Runtime.enable')
  // The demo's clock reads mid-afternoon whenever this runs, so "done today" and "working 34m" stay on one day.
  const shift = ((15 - new Date().getUTCHours() + 36) % 24) - 12
  await send('Emulation.setTimezoneOverride', { timezoneId: shift ? `Etc/GMT${shift > 0 ? '-' : '+'}${Math.abs(shift)}` : 'Etc/GMT' })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })

  const tab = {
    evaluate,
    call,
    async waitFor(fn, ...args) {
      for (const end = Date.now() + 5000; Date.now() < end; await sleep(50)) if (await call(fn, ...args)) return
      throw new Error(`Timed out waiting for ${fn} ${JSON.stringify(args)}`)
    },
    async open(url, [width, height], scale = 2) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
      await send('Page.navigate', { url: 'about:blank' })
      await send('Page.navigate', { url })
      await tab.waitFor((u) => location.href === u && document.readyState === 'complete', url)
      pageError = null
    },
    /** A real mouse click in the middle of `selector`; then waits for `ready`, if given. */
    async click(selector, ready) {
      await tab.waitFor((s) => document.querySelector(s), selector)
      // A click lands only on what is in view.
      await call((s) => document.querySelector(s).scrollIntoView({ block: 'nearest', inline: 'nearest' }), selector)
      const { x, y } = await center(selector)
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      if (ready) await tab.waitFor((s) => document.querySelector(s), ready)
      await sleep(300)
    },
    /** Moves the mouse onto the middle of `selector`. */
    async hover(selector) {
      const { x, y } = await center(selector)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
      await sleep(300)
    },
    /** Types into the focused field. */
    type: (text) => send('Input.insertText', { text }),
    async press(key, code) {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(type === 'keyDown' && key === 'Enter' && { text: '\r' }) })
      await sleep(300)
    },
    /** Saves the box around all of `selectors`, with a little room, as <tab.scene>-<name>-<tab.theme>.png. */
    async clip(name, selectors, pad = 8) {
      await sleep(400)
      if (pageError) throw new Error(`${name}: ${pageError}`)
      await call((s) => document.querySelector(s[0]).scrollIntoView({ block: 'start' }), selectors)
      const box = await call((list) => {
        const rects = list.flatMap((s) => [...document.querySelectorAll(s)]).map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height)
        if (!rects.length) return null
        const x = Math.min(...rects.map((r) => r.left)), y = Math.min(...rects.map((r) => r.top))
        return { x, y, width: Math.max(...rects.map((r) => r.right)) - x, height: Math.max(...rects.map((r) => r.bottom)) - y }
      }, selectors)
      if (!box?.width) throw new Error(`${name}: nothing matches ${selectors.join(', ')}`)
      const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + 2 * pad, height: box.height + 2 * pad, scale: 1 } })
      const file = join(tab.out, `${tab.scene}-${name}-${tab.theme}.png`)
      writeFileSync(file, Buffer.from(data, 'base64'))
      console.log(`  ${shown(file)}`)
    },
    /** Scrolls the nearest scrolling ancestor, else the page, so `selector` starts at its top. */
    top: (selector) =>
      call((s) => {
        const el = document.querySelector(s)
        let box = el.parentElement
        while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
        box ??= document.scrollingElement
        box.scrollTop += el.getBoundingClientRect().top - (box === document.scrollingElement ? 0 : box.getBoundingClientRect().top) - 12
      }, selector),
    /** Scrolls the nearest scrolling ancestor just enough to show all of `selector`. */
    fit: (selector) =>
      call((s) => {
        const el = document.querySelector(s)
        let box = el.parentElement
        while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
        if (box) box.scrollTop += Math.max(0, el.getBoundingClientRect().bottom + 16 - box.getBoundingClientRect().bottom)
      }, selector),
    async shot(file) {
      await sleep(400)
      if (pageError) throw new Error(`${file}: ${pageError}`)
      const error = await evaluate(`(() => { const e = document.querySelector('#error'); return e && !e.hidden ? e.textContent : null })()`)
      if (error) throw new Error(`${file}: the page shows an error: ${error}`)
      const { data } = await send('Page.captureScreenshot', file.endsWith('.webp') ? { format: 'webp', quality: WEBP_QUALITY } : { format: 'png' })
      writeFileSync(file, Buffer.from(data, 'base64'))
      console.log(`  ${shown(file)}`)
    },
    async close() {
      ws.close()
      if (process.platform === 'win32') {
        // The browser is detached from the spawned process: stop the processes that were started with this profile, by id.
        const ids = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${profile}*' }).ProcessId`], { encoding: 'utf8' }).stdout.split(/\s+/).filter(Boolean)
        for (const id of ids) spawnSync('taskkill', ['/PID', id, '/T', '/F'])
        await sleep(500)
      } else {
        const gone = new Promise((ok) => chrome.once('exit', ok))
        chrome.kill()
        await gone
      }
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
    }
  }
  return tab
}

/** The plugin's own page, pointing at its stylesheet and the demo bundle. */
function writePage(bundles, page) {
  const ui = pathToFileURL(join(root, 'src/ui')).href
  const html = readFileSync(join(root, `src/ui/${page}.html`), 'utf8')
    .replace('href="./app.css"', `href="${ui}/app.css"`)
    .replace(`<script type="module" src="./${page}.ts"></script>`, `<script src="./${page}.js"></script>`)
  if (!html.includes(`${page}.js`)) throw new Error(`src/ui/${page}.html: its script tag changed; update writePage`)
  writeFileSync(join(bundles, `${page}.html`), html)
  return pathToFileURL(join(bundles, `${page}.html`)).href
}

/** `only`: scene names to capture; all when empty. */
async function captures(bundles, out, only = []) {
  const pages = { panel: writePage(bundles, 'panel'), board: writePage(bundles, 'board') }
  const tab = await openChrome()
  try {
    for (const [name, scene] of Object.entries(SCENES)) {
      if (only.length && !only.includes(name)) continue
      for (const theme of THEMES) {
        const seed = encodeURIComponent(JSON.stringify({ theme, ui: scene.ui, notesUi: scene.notesUi, offers: scene.offers, live: scene.live, agents: scene.agents, story: scene.story, answered: scene.answered }))
        await tab.open(`${pages[scene.page]}#${seed}`, scene.size ?? PANEL, scene.scale)
        if (!scene.ready) await tab.waitFor(() => document.querySelector('[data-action="open"]'))
        else await tab.waitFor((s) => document.querySelector(s), scene.ready)
        Object.assign(tab, { out, scene: name, theme })
        await scene.steps?.(tab)
        // A scene that saves clips of itself needs no picture of the whole page.
        if (!name.startsWith('story-')) await tab.shot(join(out, `${name}-${theme}.png`))
      }
    }
  } finally {
    await tab.close()
  }
}

/** Redraws a PNG as WebP on a canvas, keeping transparency; a data URL keeps the canvas readable. */
async function toWebp(tab, png, out) {
  const url = await tab.call(async (src, quality) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    canvas.getContext('2d').drawImage(img, 0, 0)
    return canvas.toDataURL('image/webp', quality / 100)
  }, `data:image/png;base64,${readFileSync(png).toString('base64')}`, WEBP_QUALITY)
  writeFileSync(out, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  console.log(`  ${shown(out)}`)
}

async function webp(png, out) {
  const tab = await openChrome()
  try {
    await toWebp(tab, png, join(real(dirname(resolve(out))), basename(out)))
  } finally {
    await tab.close()
  }
}

async function images(caps, out) {
  const tab = await openChrome()
  try {
    for (const theme of THEMES) await toWebp(tab, join(caps, `board-${theme}.png`), join(out, `board-${theme}.webp`))
    for (const [name, cards] of Object.entries(COMPOSITES)) {
      for (const theme of THEMES) {
        await tab.open(pathToFileURL(join(here, 'composite.html')).href, [1280, 800])
        const list = cards.map(([scene, caption]) => ({ src: pathToFileURL(join(caps, `${scene}-${theme}.png`)).href, caption }))
        await tab.call((t, l) => layout(t, l), theme, list)
        await tab.shot(join(out, `${name}-${theme}.webp`))
      }
    }
  } finally {
    await tab.close()
  }
}

async function render(page, width, height, scale, out) {
  const [file, hash] = page.split('#')
  const tab = await openChrome()
  try {
    // Height "auto": as tall as the page lays itself out.
    const url = `${pathToFileURL(resolve(file)).href}${hash ? `#${hash}` : ''}`
    await tab.open(url, [Number(width), height === 'auto' ? 100 : Number(height)], Number(scale))
    if (height === 'auto') await tab.open(url, [Number(width), await tab.evaluate('Math.ceil(document.body.getBoundingClientRect().height)')], Number(scale))
    await tab.shot(join(real(dirname(resolve(out))), basename(out)))
  } finally {
    await tab.close()
  }
}

/** Real paths, so printed names are relative to the repo even under a symlinked /tmp. */
const real = (dir) => (mkdirSync(dir, { recursive: true }), realpathSync(dir))
const [command, ...args] = process.argv.slice(2)
if (command === 'captures') await captures(real(args[0]), real(args[1]), args.slice(2))
else if (command === 'images') await images(real(args[0]), real(args[1]))
else if (command === 'render') await render(...args)
else if (command === 'webp') await webp(...args)
else throw new Error('usage: node shoot.mjs captures <bundle dir> <captures dir> [scene…] | images <captures dir> <images dir> | render <page.html[#hash]> <w> <h> <scale> <png|webp> | webp <png> <webp>')
