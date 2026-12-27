// Headless Chrome over the DevTools protocol, and the plugin page it opens: shared by shoot.mjs and check.mjs.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// `CHROME` in the environment names another Chrome.
const CHROME =
  process.env.CHROME ||
  { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] ||
  '/usr/bin/google-chrome'
export const WEBP_QUALITY = 90
export const here = dirname(fileURLToPath(import.meta.url))
export const root = resolve(here, '../../..')
export const shown = (file) => (relative(root, file).startsWith('..') ? file : relative(root, file))
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function openChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'dandori-chrome-'))
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--disable-gpu', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  // A failed start must not leave Chrome running: its open pipe would keep node, and check.sh, waiting.
  try {
    return await drive(chrome, profile)
  } catch (error) {
    await stop(chrome, profile)
    throw error
  }
}

/** Ends Chrome and removes its profile. */
async function stop(chrome, profile) {
  if (process.platform === 'win32') {
    // The browser is detached from the spawned process: stop the processes that were started with this profile, by id, until none is left.
    for (let i = 0; i < 5; i++) {
      const res = spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($env:DANDORI_PROFILE, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 }).ProcessId`
        ],
        { encoding: 'utf8', env: { ...process.env, DANDORI_PROFILE: profile } }
      )
      const ids = (res.stdout ?? '').split(/\s+/).filter(Boolean)
      if (!ids.length) break
      for (const id of ids) spawnSync('taskkill', ['/PID', id, '/T', '/F'])
      await sleep(500)
    }
  } else if (chrome.exitCode === null && chrome.signalCode === null) {
    const gone = new Promise((ok) => chrome.once('exit', ok))
    chrome.kill()
    await gone
  }
  // Windows can still hold a file of a killed Chrome for a while: a temporary folder left behind after that is no failed check.
  // On Linux a helper process that outlives the browser for a moment can write the folder again: it has to stay away.
  for (const end = Date.now() + 10000; ; ) {
    let left = 'it was written again'
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch (error) {
      left = error.message
    }
    await sleep(250)
    if (!existsSync(profile)) return
    if (Date.now() > end) return console.warn(`${profile} was not removed: ${left}`)
  }
}

async function drive(chrome, profile) {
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
  let errors = []
  const formatConsoleArgs = (args = []) =>
    args
      .map((a) => (typeof a.value === 'string' ? a.value : a.description ?? (a.value !== undefined ? JSON.stringify(a.value) : a.type)))
      .join(' ')
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) {
      const p = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) p.fail(new Error(`${p.method}: ${m.error.message}`))
      else p.ok(m.result)
    } else if (m.method === 'Runtime.exceptionThrown') {
      const text = m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text
      pageError ??= text
      errors.push(text)
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      const text = `console.error: ${formatConsoleArgs(m.params.args)}`
      pageError ??= text
      errors.push(text)
    }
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
      await tab.waitFor(() => location.href === 'about:blank' && document.readyState === 'complete')
      pageError = null
      errors = []
      await send('Page.navigate', { url })
      await tab.waitFor((u) => location.href === u && document.readyState === 'complete', url)
    },
    takeErrors() {
      const copy = errors.slice()
      errors = []
      pageError = null
      return copy
    },
    assertClean(label = 'page', { allow = [] } = {}) {
      const list = tab.takeErrors()
      const unexpected = list.filter((e) => !allow.some((rule) => (typeof rule === 'function' ? rule(e) : rule instanceof RegExp ? rule.test(e) : e.includes(rule))))
      if (unexpected.length) throw new Error(`${label}: ${unexpected.join('\n')}`)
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
    /** One DevTools command, for what the methods above do not cover. */
    send,
    async close() {
      ws.close()
      await stop(chrome, profile)
    }
  }
  return tab
}

/** The plugin's own page, pointing at its stylesheet and the demo bundle. */
export function writePage(bundles, page) {
  const ui = pathToFileURL(join(root, 'src/ui')).href
  const html = readFileSync(join(root, `src/ui/${page}.html`), 'utf8')
    .replace('href="./app.bundle.css"', `href="${ui}/app.bundle.css"`)
    .replace(`<script type="module" src="./${page}.bundle.js"></script>`, `<script src="./${page}.js"></script>`)
  if (!html.includes(`${page}.js`)) throw new Error(`src/ui/${page}.html: its script tag changed; update writePage`)
  writeFileSync(join(bundles, `${page}.html`), html)
  return pathToFileURL(join(bundles, `${page}.html`)).href
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }

/** Serves the real plugin HTML, app.bundle.css, and split ESM bundles/chunks over local 127.0.0.1 HTTP for Chrome E2E. */
export async function serveBundles(bundles) {
  const uiDir = join(root, 'src/ui')
  const bundleRoot = resolve(bundles)
  const server = createServer((req, res) => {
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname
    if (pathname === '/favicon.ico') {
      res.writeHead(204)
      res.end()
      return
    }
    let file = null
    if (pathname === '/panel.html' || pathname === '/board.html' || pathname === '/app.bundle.css') {
      file = join(uiDir, pathname.slice(1))
    } else {
      const candidate = resolve(bundleRoot, `.${pathname}`)
      const rel = relative(bundleRoot, candidate)
      if (rel && !rel.startsWith('..') && !isAbsolute(rel) && existsSync(candidate) && statSync(candidate).isFile()) file = candidate
    }
    if (!file || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404)
      res.end('Not found')
      return
    }
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(readFileSync(file))
  })
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const addr = server.address()
  const base = `http://127.0.0.1:${addr.port}`
  return {
    pages: { panel: `${base}/panel.html`, board: `${base}/board.html` },
    close: () => new Promise((r) => server.close(() => r()))
  }
}

/** `only`: scene names to capture; all when empty. */
