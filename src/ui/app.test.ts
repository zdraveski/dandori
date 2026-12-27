// Unit and controller-wiring tests for src/ui/app.ts audit findings.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'
import { readUiApp } from './test-css'

const appSource = (): Promise<string> => readUiApp()

const between = (source: string, from: string, to: string): string => {
  const start = source.indexOf(from)
  assert.ok(start >= 0, `missing start marker: ${from}`)
  const end = source.indexOf(to, start + from.length)
  assert.ok(end >= 0, `missing end marker: ${to}`)
  return source.slice(start, end)
}

test('L7-ui-controller-1: menuOf handles agent, workspace, CONVERT_MENU, project, and unknown menus', async () => {
  const source = await appSource()
  const fn = between(source, 'function menuOf(', 'const clock = startClock(')
  assert.match(fn, /if \(name === 'agent'\) return \{ items: agentItems\(ui\.agents\), current: ui\.agent \}/)
  assert.match(
    fn,
    /if \(name === 'workspace'\) return \{ items: workspaceItems\(folderPending\(\) \? \[\] : \(loaders\.getWorkspaceList\(\)\?\.workspaces \?\? \[\]\)\), current: startWorkspace\(\) \?\? '' \}/
  )
  assert.match(fn, /if \(name === CONVERT_MENU\) return \{ items: runningItems\(loaders\.getRunning\(\) \?\? \[\]\), current: '' \}/)
  assert.match(fn, /if \(name === 'project'\) \{[\s\S]*?return \{ items, current: selected\(\)\?\.project \?\? '' \}\s*\}\s*return \{ items: \[\], current: '' \}/)
})

test('L7-ui-controller-2: filterDeleteTargets drops missing, modified, and ineligible targets', async () => {
  const mod = await import('./app')
  assert.equal(typeof mod.filterDeleteTargets, 'function', 'app.ts exports filterDeleteTargets')
  const snapshot = new Map([
    ['a', 100],
    ['b', 200],
    ['c', 300],
    ['d', 400]
  ])
  const current = [
    { id: 'a', updatedAt: 100 }, // unchanged and eligible
    { id: 'b', updatedAt: 250 }, // modified while modal was open
    { id: 'd', updatedAt: 400 }, // unchanged, but dropped by eligibleIds
    { id: 'e', updatedAt: 500 } // added while modal was open (not in snapshot)
  ]
  const res = mod.filterDeleteTargets(snapshot, current, new Set(['a', 'b', 'e']))
  assert.deepEqual(res, { kept: ['a'], missing: 1, changed: 2 })

  // Without eligibleIds (bulk delete via actOnPicked): 'd' is kept
  const bulk = mod.filterDeleteTargets(snapshot, current)
  assert.deepEqual(bulk, { kept: ['a', 'd'], missing: 1, changed: 1 })

  // All stale or missing -> kept is empty
  const none = mod.filterDeleteTargets(new Map([['x', 1], ['y', 2]]), [{ id: 'y', updatedAt: 9 }])
  assert.deepEqual(none, { kept: [], missing: 1, changed: 1 })
})

test('L7-ui-controller-2: deleteTodo, actOnPicked, and clear snapshot updatedAt before confirmDeleteModal', async () => {
  const source = await appSource()

  const del = between(source, 'function deleteTodo(', 'function tickDone(')
  assert.match(del, /const seenAt = todo\.updatedAt/)
  assert.match(del, /const current = findTodo\(todo\.id\)/)
  assert.match(del, /if \(!current\) return/)
  assert.match(del, /if \(current\.updatedAt !== seenAt\)/)
  assert.match(del, /showError\(KEPT\)/)

  const bulk = between(source, 'function actOnPicked(', 'function holdMany(')
  assert.match(bulk, /new Map\(targets\.map\(\(t\) => \[t\.id, t\.updatedAt\]\)\)/)
  assert.match(bulk, /filterDeleteTargets\(/)
  assert.match(bulk, /leftText\(change, missing, changed, 0\)/)

  const clear = between(source, "case 'clear':", "case 'clear-cancel':")
  assert.match(clear, /new Map\(doneList\.map\(\(t\) => \[t\.id, t\.updatedAt\]\)\)/)
  assert.match(clear, /new Set\(clearable\(scoped\(\), query, narrow\(\)\)\.map\(\(t\) => t\.id\)\)/)
  assert.match(clear, /filterDeleteTargets\(/)
  assert.match(clear, /leftText\(\{ delete: true \}, missing, changed, 0\)/)
})

test('L7-ui-controller-3: prune(history) runs at top of render() before measure/shots and showNext guards leaveField', async () => {
  const source = await appSource()
  const renderFn = between(source, 'function render(', 'const limits = new Map')
  const drawFn = between(source, 'function draw(', 'const pickRoot = ')
  const showNextFn = between(source, 'function showNext(', 'function ghost(')

  assert.match(renderFn, /if \(leavingView\) return/)
  const pruneIdx = renderFn.indexOf('prune(history,')
  const viewingIdx = renderFn.indexOf('viewingDrawn = viewing')
  const measureIdx = renderFn.indexOf('measure(app,')
  const shotsIdx = renderFn.indexOf('shots = {')
  assert.ok(pruneIdx > 0 && pruneIdx < viewingIdx && pruneIdx < measureIdx && pruneIdx < shotsIdx, 'prune(history) must run before viewingDrawn, measure, and shots')
  assert.ok(!drawFn.includes('prune(history'), 'draw() must not re-entrantly prune history and call navigate()')

  assert.match(showNextFn, /leavingView = true\s+try \{\s+leaveField\(/)
  assert.match(showNextFn, /\} finally \{\s+leavingView = false\s+\}/)
})

test('L7-ui-controller-4: cancelClear, clear, placeMenu, revealMenu, and menuKey use shownAll instead of unscoped document.querySelector', async () => {
  const source = await appSource()

  const cancelClearFn = between(source, 'function cancelClear(', 'const clickRouter = createClickRouter(')
  assert.match(cancelClearFn, /shownAll\('\[data-action="clear"\]'\)\[0\]\?\.focus\(\)/)
  assert.ok(!cancelClearFn.includes('document.querySelector('))

  const clearBranch = between(source, "case 'clear':", "case 'clear-cancel':")
  assert.match(clearBranch, /shownAll\('\[data-action="clear-cancel"\]'\)\[0\]\?\.focus\(\)/)
  assert.ok(!clearBranch.includes('document.querySelector'))

  const placeMenuFn = between(source, 'function placeMenu(', 'function revealMenu(')
  assert.match(placeMenuFn, /const opened = shownAll\('\.menu-list:not\(\.is-closing\)'\)\[0\] \?\? null/)
  assert.ok(!placeMenuFn.includes("document.querySelector<HTMLElement>('.menu-list:not(.is-closing)')"))

  const revealMenuFn = between(source, 'function revealMenu(', 'function pickMenu(')
  assert.match(revealMenuFn, /const list = getMenu\(\) \? shownAll\('\.menu-list:not\(\.is-closing\)'\)\[0\] \?\? null : null/)
  assert.ok(!revealMenuFn.includes('document.querySelector('))

  const menuKeyFn = between(source, 'function menuKey(', '// Pressing an item must not')
  assert.match(menuKeyFn, /const list = shownAll\('\.menu-list:not\(\.is-closing\)'\)\[0\] \?\? null/)
  assert.ok(!menuKeyFn.includes('document.querySelector'))
})

test('L7-ui-controller-5: showNext increments agentLoads and clears noteTimer on any view change; setup guards say with connectPage token', async () => {
  const source = await appSource()
  const showNextFn = between(source, 'function showNext(', 'function ghost(')
  const viewChangeBlock = between(showNextFn, 'if (to !== from) {\n      if (openFailed)', 'if (id) loadWorkspaces()')
  assert.match(viewChangeBlock, /loaders\.resetOnNavigate\(to\)/)
  const resetNavFn = between(source, 'function resetOnNavigate(', 'function clearEvidence(')
  assert.match(resetNavFn, /agentLoads\+\+/)
  assert.match(resetNavFn, /clearTimeout\(noteTimer\)/)

  const setupFn = between(source, 'function setup(', 'function connected(')
  assert.match(setupFn, /if \(connectPage\?\.token === token\) say\(`Sent to \$\{agent\}`, false\)/)
})

test('L7-ui-controller-6: undoDelete catches loadTodos failures and offers Retry', async () => {
  const source = await appSource()
  const undoFn = between(source, 'async function undoDelete(', 'function focusOr(')
  assert.match(undoFn, /const retryReload = \(\): void => \{[\s\S]*?loadTodos\(\)\.then\([\s\S]*?showError\(null\)[\s\S]*?showFailure\(err, 'Could not restore the view\.', retryReload\)/)
  assert.match(undoFn, /try \{\s+await loadTodos\(\)\s+\} catch \(error: unknown\) \{\s+showFailure\(error, 'Could not restore the view\.', retryReload\)\s+return\s+\}/)
})

test('L7-ui-controller-7: cli.info runs after await started and secondary startup loads catch rejections', async () => {
  const source = await appSource()
  const startFn = between(source, 'async function start(): Promise<void> {', 'start().catch(')
  const awaitStartedIdx = startFn.indexOf('await started')
  const cliInfoIdx = startFn.indexOf("orca.plugin.request('cli.info')")
  assert.ok(awaitStartedIdx > 0 && cliInfoIdx > awaitStartedIdx, 'cli.info must run after await started')
  assert.match(startFn, /void loadRuns\(\)\.catch\(\(\) => undefined\)/)
  assert.match(startFn, /void loadQueue\(\)\.catch\(\(\) => undefined\)/)
  assert.match(startFn, /void loadTemplates\(\)\.catch\(\(\) => undefined\)/)
  assert.match(startFn, /void loadViews\(\)\.catch\(\(\) => undefined\)/)
})

test('D1-a11y-3b: setFieldError toggles aria-invalid and syncs errorId in aria-describedby without dropping other ids', async () => {
  const mod = await import('./app')
  assert.equal(typeof mod.setFieldError, 'function')
  const makeField = (initial: Record<string, string> = {}) => {
    const attrs = new Map<string, string>(Object.entries(initial))
    return {
      getAttribute: (name: string) => attrs.get(name) ?? null,
      setAttribute: (name: string, value: string) => {
        attrs.set(name, value)
      },
      removeAttribute: (name: string) => {
        attrs.delete(name)
      }
    }
  }

  const plain = makeField()
  mod.setFieldError(plain, 'd-due-error', true)
  assert.equal(plain.getAttribute('aria-invalid'), 'true')
  assert.equal(plain.getAttribute('aria-describedby'), 'd-due-error')
  // Idempotent when called repeatedly while invalid
  mod.setFieldError(plain, 'd-due-error', true)
  assert.equal(plain.getAttribute('aria-describedby'), 'd-due-error')
  // Clearing removes both attributes when no other describedby id remains
  mod.setFieldError(plain, 'd-due-error', false)
  assert.equal(plain.getAttribute('aria-invalid'), null)
  assert.equal(plain.getAttribute('aria-describedby'), null)

  // Preserves pre-existing aria-describedby tokens
  const withHint = makeField({ 'aria-describedby': 'hint-1 hint-2' })
  mod.setFieldError(withHint, 'd-wait-error', true)
  assert.equal(withHint.getAttribute('aria-invalid'), 'true')
  assert.equal(withHint.getAttribute('aria-describedby'), 'hint-1 hint-2 d-wait-error')
  mod.setFieldError(withHint, 'd-wait-error', false)
  assert.equal(withHint.getAttribute('aria-invalid'), null)
  assert.equal(withHint.getAttribute('aria-describedby'), 'hint-1 hint-2')

  // Null field is a safe no-op
  mod.setFieldError(null, 'd-link-error', true)
})

test('D1-a11y-3b: Details inline validation wires aria-invalid and aria-describedby for all six fields', async () => {
  const source = await appSource()
  for (const errorId of ['d-code-folder-error', 'd-estimate-error', 'd-due-error', 'd-repeat-error', 'd-wait-error', 'd-link-error']) {
    assert.ok(source.includes(`'${errorId}'`), `expected setFieldError wiring for ${errorId}`)
  }
  const sayWaitFn = between(source, 'function sayWait(', 'function showStored(')
  assert.match(sayWaitFn, /for \(const selector of \['#d-wait-for', '#d-wait-until', '#d-wait-find'\]\)[\s\S]*?setFieldError\(/)
  const sayLinkFn = between(source, 'function sayLink(', 'function addLinks(')
  assert.match(sayLinkFn, /setFieldError\(detailsView\.querySelector<HTMLElement>\('#d-link-add'\), 'd-link-error'/)
})

test('D2-perf-01: draw() exits early in board mode and clears stale #list/#tabs DOM once', async () => {
  const source = await appSource()
  const drawFn = between(source, 'function draw(', 'const pickRoot = ')
  const boardEarly = between(drawFn, 'if (asBoard) {\n        foot.hidden = true', 'if (mode === \'panel\'')
  assert.match(boardEarly, /paint\(tabs, ''\)/)
  assert.match(boardEarly, /paint\(list, ''\)/)
  assert.match(boardEarly, /paint\(foot, ''\)/)
  assert.match(boardEarly, /markHeld\(\)\s+followDrag\(\)\s+placeMenu\(\)\s+return/)
})

test('D2-perf-02: dragover keeps preventDefault synchronous, coalesces work via rAF, and caches zone midpoints', async () => {
  const source = await appSource()
  const dragOverBlock = between(source, "document.addEventListener('dragover'", 'function flushDragOver(')
  assert.match(dragOverBlock, /event\.preventDefault\(\)/)
  assert.match(dragOverBlock, /requestAnimationFrame\(flushDragOver\)/)
  assert.ok(!dragOverBlock.includes('getBoundingClientRect'), 'dragover handler does not synchronously measure layout')

  const flushFn = between(source, 'function flushDragOver(', "document.addEventListener('dragleave'")
  const readIdx = flushFn.indexOf('zoneItems(zone)')
  const writeIdx = flushFn.indexOf('clearNest()')
  assert.ok(readIdx > 0 && writeIdx > readIdx, 'geometry reads happen before clearNest/clearDropMarks writes')
})

test('D1-a11y-5: openKeysDialog captures opener/openerMenu and restores focus on close; More menu passes HEAD_MENU', async () => {
  const source = await appSource()
  const openFn = between(source, 'function openKeysDialog(', 'function commitDeleteTodo(')
  assert.match(openFn, /fromMenu: string \| null = null/)
  assert.match(openFn, /addEventListener\(\s*'close'/)
  assert.match(openFn, /\{ once: true \}/)
  assert.match(openFn, /if \(opener\?\.isConnected\) opener\.focus\(\)\s+else if \(openerMenu\) focusTrigger\(openerMenu\)/)
  const pickFn = between(source, 'function pickMenu(', 'function menuKey(')
  assert.match(pickFn, /if \(name === HEAD_MENU && value === 'shortcuts'\) \{\s+render\(\)\s+return openKeysDialog\(HEAD_MENU\)/)
})

test('D2-perf-05: leave() uses compositor-only slideExit() instead of multi-property layout fold()', async () => {
  const source = await appSource()
  const leaveArea = between(source, 'function slideExit(', 'function saveUi(')
  assert.ok(!leaveArea.includes('getComputedStyle('), 'no interleaved getComputedStyle reads')
  assert.ok(!leaveArea.includes('paddingTop'), 'no layout property animation')
  assert.match(leaveArea, /opacity: 0, transform: 'translateX\(14px\)'/)
})

test('D2-perf-06: render() batches FLIP after-rect reads via preparePlay/prepareGrowBar before write commits', async () => {
  const source = await appSource()
  const renderFn = between(source, 'function render(', 'const limits = new Map')
  assert.match(renderFn, /preparePlay\(blocks, app, BLOCKS, blockKey\)/)
  assert.match(renderFn, /preparePlay\(shot, el, ITEMS, itemKey, options\)/)
  assert.match(renderFn, /prepareGrowBar\(bar, head\.querySelector<HTMLElement>\('\.bar'\)\)/)
  const lastPrepare = renderFn.lastIndexOf('prepareGrowBar(')
  const commitLoop = renderFn.indexOf('for (const commit of commits) commit()')
  assert.ok(lastPrepare > 0 && commitLoop > lastPrepare, 'all prepare* calls complete before commit loop')
})

test('D2-perf-07: renderDetails gates autosize(title) and keystroke inputs batch render(true) via rAF', async () => {
  const source = await appSource()
  const detailsFn = between(source, 'function renderDetails(', 'function markPromoting(')
  assert.match(detailsFn, /const sized = sizedTextareas\.get\(title\)/)
  assert.match(detailsFn, /if \(!sized \|\| sized\.value !== title\.value \|\| sized\.width !== widthNow\) autosize\(title\)/)

  const inputHandler = between(source, "detailsView.addEventListener('input'", "detailsView.addEventListener('focusout'")
  assert.match(inputHandler, /field\.id === 'd-project' \|\| Object\.hasOwn\(TODO_PICKERS, field\.id\)[\s\S]*?scheduleTypingRender\(\)/)
  assert.match(inputHandler, /field\.id === 's-agent-filter'[\s\S]*?scheduleTypingRender\(\)/)
  const schedFn = between(source, 'function scheduleTypingRender(', 'function render(')
  assert.match(schedFn, /requestAnimationFrame\([\s\S]*?render\(true\)/)
})

test('D2-perf-09a: placeMenu separates all geometry reads from inline style writes', async () => {
  const source = await appSource()
  const placeMenuFn = between(source, 'function placeMenu(', 'function revealMenu(')
  const readEnd = placeMenuFn.indexOf('// Write phase:')
  assert.ok(readEnd > 0, 'placeMenu has an explicit write phase boundary')
  const readPhase = placeMenuFn.slice(0, readEnd)
  const writePhase = placeMenuFn.slice(readEnd)
  assert.ok(!readPhase.includes('.style'), 'no inline style writes in read phase')
  for (const prop of ['getBoundingClientRect', 'offsetLeft', 'offsetTop', 'clientHeight', 'offsetWidth', 'offsetHeight']) {
    assert.ok(!writePhase.includes(prop), `no ${prop} read in write phase`)
  }
})

test('D4-responsive-06: dragleave and window blur clean up drag marks, nestTimer, and in-flight swipe', async () => {
  const source = await appSource()
  const blurBlock = between(source, "window.addEventListener('blur'", 'function paint(')
  assert.match(blurBlock, /press\.release\(\)/)
  assert.match(blurBlock, /cancelSwipe\(\)/)
  assert.match(blurBlock, /endDrag\(\)/)

  const cancelSwipeFn = between(source, 'function cancelSwipe(', 'function endSwipe(')
  assert.match(cancelSwipeFn, /clearTimeout\(swipeTimer\)\s+hideSwipeHint\(\)\s+swipe = startSwipe\(\)/)

  const dragLeaveBlock = between(source, "document.addEventListener('dragleave'", 'function endDrag(')
  assert.match(dragLeaveBlock, /event\.relatedTarget !== null/)
  assert.match(dragLeaveBlock, /clearTimeout\(nestTimer\)/)
  assert.match(dragLeaveBlock, /clearNest\(\)/)
  assert.match(dragLeaveBlock, /clearDropMarks\(\)/)
})

test('CTRL-1: renderDue computes Date.now() once and syncs aria-pressed on .due-pick buttons', async () => {
  const source = await appSource()
  const renderDueFn = between(source, 'function renderDue(', 'function saveDue(')
  assert.match(renderDueFn, /const now = Date\.now\(\)/)
  assert.match(renderDueFn, /pick\.title = dueTip\(value, now\)/)
  assert.match(renderDueFn, /pick\.setAttribute\('aria-pressed', String\(Boolean\(todo\.due && dueInput\(value, now\) === todo\.due\)\)\)/)
})

test('CTRL-2: saveDefaultFolder tracks defaultFolderSaved with timer, run guard, announcement, and clears on error, edit, or leaving Settings', async () => {
  const source = await appSource()
  const renderPageFn = between(source, 'function renderPage(', 'function renderDetails(')
  assert.match(renderPageFn, /folderSaved: defaultFolderSaved/)

  const saveFn = between(source, 'function clearDefaultFolderSaved(', 'function savePrefix(')
  assert.match(saveFn, /clearTimeout\(defaultFolderSavedTimer\)/)
  assert.match(saveFn, /defaultFolderSaved = false/)
  assert.match(saveFn, /defaultFolderSavedRun\+\+/)
  assert.match(saveFn, /const run = defaultFolderSavedRun/)
  assert.match(saveFn, /if \(run !== defaultFolderSavedRun\) return/)
  assert.match(saveFn, /defaultFolderSaved = true/)
  assert.match(saveFn, /announce\('Default folder saved\.'\)/)
  assert.match(saveFn, /defaultFolderSavedTimer = setTimeout\([\s\S]*?FOLDER_SAVED_MS\)/)

  const showNextFn = between(source, 'function showNext(', 'function ghost(')
  const leaveSettings = between(showNextFn, "if (to !== 'settings')", 'if (id) loadWorkspaces()')
  assert.match(leaveSettings, /clearDefaultFolderSaved\(\)/)

  const inputHandler = between(source, "detailsView.addEventListener('input'", "detailsView.addEventListener('focusout'")
  assert.match(inputHandler, /field\.id === 's-folder'[\s\S]*?clearDefaultFolderSaved\(\)/)
})

test('CTRL-3: commitDeleteTodo and tickDone name the affected to-do in #todo-undo', async () => {
  const source = await appSource()
  const commitFn = between(source, 'function commitDeleteTodo(', 'function deleteTodo(')
  assert.match(commitFn, /undoText\.textContent = `Deleted \$\{todo\.ref \|\| todo\.title\}`/)

  const tickFn = between(source, 'function tickDone(', 'function dropTick(')
  assert.match(tickFn, /undoText\.textContent = `Marked \$\{todo\.ref \|\| todo\.title\} done`/)
})

test('A1-narrow-panel-02: placeMenu clamps row menu maxHeight to short #list viewports without breaking revealMenu', async () => {
  const source = await appSource()
  const placeFn = between(source, 'function placeMenu(', 'function revealMenu(')
  assert.match(placeFn, /if \(scroller\) listMaxHeight = Math\.max\(120, scroller\.clientHeight - 12\)/)
  assert.ok(!placeFn.includes('Math.max(300,'), '300px floor removed so short panels stay scrollable')
})

test('A3-input-touch-scale-03b: row actions menu wires move:up and move:down to shared moveRowStep()', async () => {
  const source = await appSource()
  const menuFn = between(source, 'function menuOf(', 'const clock = startClock(')
  assert.match(menuFn, /if \(name\.startsWith\('row:'\)\) \{[\s\S]*?return \{ items: rowActionItems\(findTodo\(id\), undefined, rowMoveOf\(id\)\), current: '' \}/)

  const reposFn = between(source, 'function loadRepos(', 'function followRename(')
  assert.match(reposFn, /const load = getAgentLoads\(\)/)
  assert.match(reposFn, /if \(load !== getAgentLoads\(\)\) return/)
  assert.match(reposFn, /if \(page\(\) === 'projects' \|\| page\(\) === 'connect'\) showFailure\(/)

  const pickFn = between(source, 'function pickRowAction(', 'function snoozeRow(')
  assert.match(pickFn, /else if \(kind === 'move' && \(arg === 'up' \|\| arg === 'down'\)\) moveRowStep\(id, arg === 'up' \? -1 : 1\)/)
  assert.match(pickFn, /focusTrigger\(rowActionsMenu\(id\)\)/)

  const moveBlock = between(source, 'function reorderKey(', 'function radioKey(')
  assert.match(moveBlock, /if \(getUi\(\)\.sort !== 'manual'\) return undefined/)
  assert.match(moveBlock, /if \(!item \|\| \(item\.closest\('#list'\) && byProject\(\)\)\) return undefined/)
  assert.match(moveBlock, /keyMove\(zoneSlots\.slots, id, zoneSlots\.status, -1, findTodo\)\?\.move/)
  assert.match(moveBlock, /keyMove\(zoneSlots\.slots, id, zoneSlots\.status, 1, findTodo\)\?\.move/)
  assert.match(moveBlock, /function moveRowStep\(id: string, step: -1 \| 1/)
  assert.match(moveBlock, /moveTodo\(getTodos\(\), id, move\.status, move\.beforeId/)
  assert.match(moveBlock, /orca\.plugin\.request\('todos\.move'/)
  assert.match(moveBlock, /function reorderKey\(event: KeyboardEvent\): boolean \{[\s\S]*?moveRowStep\(id, event\.key === 'ArrowUp' \? -1 : 1, item\)/)
})

test('A3-input-touch-scale-06: touch sticky hover does not delay live agent updates or stick Scratchpad Undo banner', async () => {
  const app = await appSource()
  const liveBlock = between(app, 'const canHover =', 'function pointTo(')
  assert.match(liveBlock, /const canHover = \(\): boolean => typeof matchMedia !== 'function' \|\| matchMedia\('\(hover: hover\)'\)\.matches/)
  assert.match(liveBlock, /if \(canHover\(\)\) underSections\.run\(apply\)\s+else apply\(\)/)

  const notes = await readFile(fileURLToPath(new URL('./notes.ts', import.meta.url)), 'utf8')
  const undoBlock = between(notes, 'const pauseRemoval =', "// Pasting markdown into the pane")
  assert.match(undoBlock, /typeof matchMedia !== 'function' \|\| matchMedia\('\(hover: hover\)'\)\.matches/)
  assert.match(undoBlock, /\(hoverCapable && bar\.matches\(':hover'\)\) \|\| \(document\.activeElement && bar\.contains\(document\.activeElement\)\)/)
  assert.match(undoBlock, /bar\.addEventListener\('pointerenter', \(event\) => \{\s+if \(event\.pointerType === 'touch'\) return\s+pauseRemoval\(\)\s+\}\)/)
  assert.match(undoBlock, /bar\.addEventListener\('pointerleave', \(event\) => \{\s+if \(event\.pointerType === 'touch'\) return\s+resumeRemoval\(\)\s+\}\)/)
})

test('A3-input-touch-scale-08: mouse Back/Forward and wheel swipe ignore navigation while modal dialogs are open', async () => {
  const source = await appSource()
  const mouseUp = between(source, '// Mouse back and forward buttons.', '// Two-finger horizontal swipes:')
  assert.match(mouseUp, /if \(confirmDialog\?\.open \|\| keysDialog\?\.open \|\| paletteDialog\?\.open\) return/)

  const wheel = between(source, "'wheel',", '// Drag and drop.')
  assert.match(wheel, /if \(event\.ctrlKey \|\| event\.shiftKey \|\| isTyping\(document\.activeElement\) \|\| confirmDialog\?\.open \|\| keysDialog\?\.open \|\| paletteDialog\?\.open\) \{\s+if \(swipe\.phase === 'track'\) hideSwipeHint\(\)\s+swipe = \{ \.\.\.swipe, phase: 'ignore' \}\s+return\s+\}/)
})

test('CTRL-01: watchAgents is idempotent via agentsWatched and runStart offers Retry on start() failure', async () => {
  const source = await appSource()
  const watch = between(source, 'let agentsWatched = false', 'function watchTools(')
  assert.match(watch, /if \(agentsWatched\) \{\s*readLive\(\)\s*return\s*\}\s*agentsWatched = true/)

  const tail = source.slice(source.indexOf('const runStart ='))
  assert.match(tail, /prefsLost = false/)
  assert.match(tail, /return start\(\)\.catch\(\(error: unknown\) =>[\s\S]*?showFailure\(error, prefsLost \? 'Could not load the settings\.' : 'Could not load the to-dos\.', \(\) => \{\s*showError\(null\)\s*void runStart\(\)\s*\}\)/)
  assert.match(tail, /void runStart\(\)/)
})

test('CTRL-03: run()/retriable() accept action-specific fallbacks, refresh() offers Retry, and attachImage shows visual busy indicator', async () => {
  const source = await appSource()
  const runBlock = between(source, 'function retriable(', 'const own =')
  assert.match(runBlock, /fallback = 'The change could not be saved\.'/)
  assert.match(runBlock, /showFailure\(error, fallback\)/)

  const refreshFn = between(source, 'function refresh(): void {', 'return {\n    connectHtml,')
  assert.match(refreshFn, /if \(failed\) showFailure\(failed\.error, failed\.fallback, \(\) => refresh\(\)\)/)
  assert.match(refreshFn, /'Could not refresh the folders\.'/)

  for (const fallback of [
    'Could not start the agent.',
    'Could not retry with that agent.',
    'Could not start the run.',
    'Could not stop the run.',
    'Could not send the reply.',
    'Could not stop the agent.',
    'Could not start the queue.',
    'Could not pause the queue.',
    'Could not duplicate the to-do.',
    'Could not attach the image.'
  ]) {
    assert.ok(source.includes(`'${fallback}'`), `expected action-specific fallback: ${fallback}`)
  }

  const attachFn = between(source, 'async function attachImage(', 'const partTimes:')
  assert.match(attachFn, /attachingCounts\.set\(id, \(attachingCounts\.get\(id\) \?\? 0\) \+ 1\)\s*syncAttachStatus\(id\)/)
  assert.match(attachFn, /finally \{[\s\S]*?syncAttachStatus\(id\)/)
  assert.match(source, /el\.textContent = 'Uploading image…'/)
})

test('CTRL-04: loadRepos surfaces workspaces.list failure with Retry, connectGo/setup route through showFailure, and #c-folder Escape/pickConnect clear stale #error', async () => {
  const source = await appSource()
  const loadReposFn = between(source, 'function loadRepos(): void {', 'function followRename(')
  assert.match(loadReposFn, /reposError = null/)
  assert.match(loadReposFn, /reposError = error instanceof Error && error\.message \? error\.message : 'Could not list the open repositories\.'/)
  assert.match(loadReposFn, /showFailure\(error, 'Could not list the open repositories\.', loadRepos\)/)

  const connectHtmlFn = between(source, 'function connectHtml(', 'const freshConnect =')
  assert.match(connectHtmlFn, /repos,\s*reposError,/)

  const connectFailedFn = between(source, 'function connectFailed(', 'function copySetup(')
  assert.match(connectFailedFn, /showFailure\(error, fallback\)/)
  const connectGoFn = between(source, 'function connectGo(', 'async function connectProject(')
  assert.match(connectGoFn, /connectFailed\(token, error, 'Could not connect the folder\.'\)/)
  const setupFn = between(source, 'function setup(', 'function connected(')
  assert.match(setupFn, /connectFailed\(token, error, `Could not send to \$\{agent\}\.`\)/)

  const pickConnectFn = between(source, 'function pickConnect(', 'function commitConnectProject(')
  assert.match(pickConnectFn, /showError\(null\)\s*render\(\)\s*focusTrigger\(name\)/)

  const keyHandler = between(source, "field.id === 'c-new' || field.id === 'c-folder'", "field.id === 'p-rename'")
  assert.match(keyHandler, /projSettings\.escapeConnectField\(field\.id === 'c-folder' \? 'c-folder' : 'c-new'\)/)
  const escConnectFn = between(source, 'escapeConnectField:', 'onConnectFolderInput:')
  assert.match(escConnectFn, /if \(id === 'c-folder'\) showError\(null\)/)
})

test('CTRL-05: worker save rejections preserve typed title/links/labels/codeFolder/projectFolder/check and sayProjectFolder syncs aria-invalid', async () => {
  const source = await appSource()
  const saveTitleFn = between(source, 'function saveTitle(', 'function sayLink(')
  assert.match(saveTitleFn, /const key = `\$\{todo\.id\}:title`/)
  assert.match(saveTitleFn, /holdRefused\(refusedEdits, key, \{ typed, base \}\)/)
  assert.match(saveTitleFn, /holdRefused\(refusedEdits, key, null\)/)

  const renderDetailsFn = between(source, 'function renderDetails(', 'function markPromoting(')
  assert.match(renderDetailsFn, /detailsFields\.syncTitleField\(todo, title\)/)
  const syncTitleFn = between(source, 'function syncTitleField(', 'function saveEditor(')
  assert.match(syncTitleFn, /const refusedTitle = refusedEdits\.get\(`\$\{todo\.id\}:title`\)/)

  const addLinksFn = between(source, 'function addLinks(', 'function saveProject(')
  assert.match(addLinksFn, /if \(field\.isConnected && !field\.value\) field\.value = raw/)
  const addLabelsFn = between(source, 'function addLabels(', 'function addSubIssue(')
  assert.match(addLabelsFn, /if \(field\.isConnected && !field\.value\) field\.value = raw/)

  const saveCodeFn = between(source, 'function saveCodeFolder(', 'function saveProjectCheck(')
  assert.match(saveCodeFn, /badFolders\.set\(`todo:\$\{todo\.id\}`, \{ typed: raw, why \}\)/)

  const saveCheckFn = between(source, 'function saveProjectCheck(', 'function sayProjectFolder(')
  assert.match(saveCheckFn, /badChecks\.set\(p\.name, raw\)/)

  const sayProjFolderFn = between(source, 'function sayProjectFolder(', 'function saveProjectFolder(')
  assert.match(sayProjFolderFn, /const errId = `proj-path-error-\$\{menuId\(\(field\.dataset\.tag \?\? ''\)\.toLowerCase\(\)\)\}`/)
  assert.match(sayProjFolderFn, /setFieldError\(field, errId, false\)/)
  assert.match(sayProjFolderFn, /setFieldError\(field, errId, true\)/)

  const saveProjFolderFn = between(source, 'function saveProjectFolder(', 'function menuFor(')
  assert.match(saveProjFolderFn, /badFolders\.set\(`project:\$\{p\.name\}`, \{ typed: raw, why \}\)/)
})

test('CTRL-06: stale inline validation errors clear on due-pick/due-clear, set-repeat, repeat input, wait Escape, #s-restore input, Restore collapse, and leaving Settings', async () => {
  const source = await appSource()
  const dueCases = between(source, "case 'due-pick':", "case 'wait-unblock':")
  assert.match(dueCases, /case 'due-pick':[\s\S]*?clearDueError\(\)/)
  assert.match(dueCases, /case 'due-clear':[\s\S]*?clearDueError\(\)/)

  const repeatCase = between(source, "case 'set-repeat':", "case 'edit-field':")
  assert.match(repeatCase, /clearRepeatError\(true\)/)

  const inputBlock = between(source, "detailsView.addEventListener('input'", "detailsView.addEventListener('focusout'")
  assert.match(inputBlock, /field\.id === 'd-repeat-custom'\) clearRepeatError\(false\)/)
  assert.match(inputBlock, /field\.id === 's-restore'[\s\S]*?projSettings\.onRestoreInput\(field\)/)
  const restoreInputFn = between(source, 'onRestoreInput:', 'setCliCommand:')
  assert.match(restoreInputFn, /error: undefined[\s\S]*?setFieldError\(field, 's-restore-error', false\)/)

  const keyHandler = between(source, "detailsView.addEventListener('keydown'", "detailsView.addEventListener('paste'")
  const keyBlock = between(keyHandler, "field.id === 'd-wait-for'", "Object.hasOwn(TODO_PICKERS")
  assert.match(keyBlock, /field\.id === 'd-wait-for'[\s\S]*?sayWait\(null\)/)
  assert.match(keyBlock, /field\.id === 'd-wait-until'[\s\S]*?sayWait\(null\)/)

  const toggleRestoreFn = between(source, 'function toggleRestore(', 'function restoreData(')
  assert.match(toggleRestoreFn, /nextOpen \? \{\} : \{ error: undefined \}/)

  const showNextFn = between(source, 'function showNext(', 'function ghost(')
  const leaveSettings = between(showNextFn, "if (to !== 'settings')", 'if (id) loadWorkspaces()')
  assert.match(leaveSettings, /projSettings\.leaveSettings\(\)/)
  assert.match(source, /leaveSettings:[\s\S]*?exportError: undefined, error: undefined, exported: undefined, report: undefined/)
})

test('CTRL-07: evidence-pr/evidence-refresh surface failures with Retry; activity-retry/report-effort-retry and reopen reset stale failures', async () => {
  const source = await appSource()
  const evFn = between(source, 'function loadEvidence(', 'let reportEffort:')
  assert.match(evFn, /if \(opts\.refresh \|\| opts\.includePr\) \{[\s\S]*?showFailure\(error, opts\.includePr \? 'Could not check PR status\.' : 'Could not refresh review evidence\.'/)

  assert.match(source, /case 'activity-retry':[\s\S]*?loaders\.retryActivity\(\)/)
  assert.match(source, /function retryActivity\(\): void \{\s*activityLog = null\s*activityFor = ''\s*render\(\)/)
  assert.match(source, /case 'report-effort-retry':[\s\S]*?loaders\.retryReportEffort\(\)/)
  assert.match(source, /function retryReportEffort\(\): void \{\s*reportEffort = undefined\s*reportEffortFor = ''\s*render\(\)/)

  const showNextFn = between(source, 'function showNext(', 'function ghost(')
  assert.match(showNextFn, /loaders\.resetOnNavigate\(to\)/)
  const resetNavFn = between(source, 'function resetOnNavigate(', 'function clearEvidence(')
  assert.match(resetNavFn, /if \(activityLog\?\.failed\) activityLog = null/)
  assert.match(resetNavFn, /if \(reportEffort === 'failed'\) reportEffort = undefined/)
})

test('CTRL-08: app.ts loadRunning tracks runningError + send-retry instead of collapsing to empty array', async () => {
  const source = await appSource()
  const loadRunningFn = between(source, 'function loadRunning(', 'function send(')
  assert.match(loadRunningFn, /running = null\s*runningError = null/)
  assert.match(loadRunningFn, /running = null\s*runningError = error instanceof Error && error\.message \? error\.message : 'Could not list the running agents\.'/)
  assert.match(source, /case 'send-retry':\s*loadRunning\(\)\s*render\(\)\s*break/)
})

test('CTRL-09: clear-search calls openSearch(false) and saveTemplates rolls back via loadTemplates on failure', async () => {
  const source = await appSource()
  assert.match(source, /case 'clear-search':\s*openSearch\(false\)\s*break/)
  const saveTemplatesFn = between(source, 'function saveTemplates(', 'function renderPrompt(')
  assert.match(saveTemplatesFn, /run\(orca\.storage\.set\(TEMPLATES_KEY, next\), undefined, \(\) => void loadTemplates\(\)\.catch\(\(\) => undefined\)\)/)
})

test('CTRL-10: duplicate() prevents concurrent double-submit, syncs busy button, and skips openDetails if user navigated away', async () => {
  const source = await appSource()
  const dupFn = between(source, 'function duplicate(', 'function stepTo(')
  assert.match(dupFn, /if \(duplicatingIds\.has\(id\)\) return\s*duplicatingIds\.add\(id\)/)
  assert.match(dupFn, /const load = loaders\.getAgentLoads\(\)/)
  assert.match(dupFn, /if \(open && load === loaders\.getAgentLoads\(\) && selectedId === id && page\(\) === null\) openDetails\(copy\.id\)/)
  assert.match(dupFn, /\.finally\(\(\) => \{\s*duplicatingIds\.delete\(id\)\s*render\(\)\s*\}\)/)

  const renderDetailsFn = between(source, 'function renderDetails(', 'function markPromoting(')
  assert.match(renderDetailsFn, /detailsHtml\(todo, mode, fromReport, duplicatingIds\.has\(todo\.id\)\)/)
})

test('CTRL-13: nestTimer checks live node/canNest and dropped() verifies live target middle-half geometry before nesting', async () => {
  const source = await appSource()
  const flushFn = between(source, 'function flushDragOver(', "document.addEventListener('dragleave'")
  assert.match(flushFn, /if \(dragId === null \|\| nestHover !== body \|\| !canNest\(todos, dragId, body\)\) return\s*const live = itemOf\(body\)\s*if \(!live\) return/)
  assert.match(flushFn, /live\.classList\.add\('is-nest-target'\)/)

  const canNestDropFn = between(source, 'function canNestDrop(', 'function dropped(')
  assert.match(canNestDropFn, /target\?\.dataset\.dragId !== nestId/)
  assert.match(canNestDropFn, /Math\.abs\(event\.clientY - \(rect\.top \+ rect\.height \/ 2\)\) < rect\.height \/ 4 && canNest\(todos, dragId, nestId\)/)

  const dropFn = between(source, 'function dropped(', "document.addEventListener('drop'")
  assert.match(dropFn, /if \(canNestDrop\(event\)\) \{[\s\S]*?setParent\(child, parent\)\s*return\s*\}\s*clearNest\(\)/)
})

test('CTRL-14: retryingIds Set tracks per-to-do retries without clobbering concurrent retries', async () => {
  const source = await appSource()
  assert.match(source, /const retryingIds = new Set<string>\(\)/)
  assert.ok(!source.includes('let retryingId'))
  const retryNowFn = between(source, 'function retryNow(', 'function runPanelOf(')
  assert.match(retryNowFn, /if \(retryingIds\.has\(todo\.id\)\) return/)
  assert.match(retryNowFn, /retryingIds\.add\(todo\.id\)/)
  assert.match(retryNowFn, /retryingIds\.delete\(todo\.id\)/)
})

test('CTRL-15: stop-confirm, run-stop, queue-start, and queue-pause enforce in-flight guards and pass busy state to views', async () => {
  const source = await appSource()
  assert.match(source, /const stoppingKeys = new Set<string>\(\)/)
  assert.match(source, /const stoppingRuns = new Set<string>\(\)/)
  assert.match(source, /let queueBusy: 'start' \| 'pause' \| null = null/)

  const stopCase = between(source, "case 'stop-confirm':", "case 'worktree-toggle':")
  assert.match(stopCase, /const guard = `\$\{todo\.id\}:\$\{key\}`\s*if \(stoppingKeys\.has\(guard\)\) break\s*stoppingKeys\.add\(guard\)/)
  assert.match(stopCase, /stoppingKeys\.delete\(guard\)/)

  const queueCases = between(source, "case 'queue-start':", "case 'layout':")
  assert.match(queueCases, /case 'queue-start':[\s\S]*?if \(queueBusy\) break\s*queueBusy = 'start'[\s\S]*?queueBusy = null/)
  assert.match(queueCases, /case 'queue-pause':[\s\S]*?if \(queueBusy\) break\s*queueBusy = 'pause'[\s\S]*?queueBusy = null/)
  assert.match(queueCases, /case 'run-stop':[\s\S]*?stoppingRuns\.has\(todo\.id\)[\s\S]*?stoppingRuns\.add\(id\)[\s\S]*?stoppingRuns\.delete\(id\)/)

  const drawerCall = between(source, 'function drawSections(', 'const canHover =')
  assert.match(drawerCall, /drawerHtml\([\s\S]*?ui\.drawer === true, queueBusy\)/)
})

test('CTRL-16: make-list guards double-submit, sendConvert/importTodoTxt scope say() to Projects/Connect, and savePrefix only clears matching key', async () => {
  const source = await appSource()
  const makeListCase = between(source, "case 'make-list':", "case 'copy-convert':")
  assert.match(makeListCase, /const key = `\$\{name\}:\$\{file\}`\s*if \(makingList\.has\(key\)\) break\s*makingList\.add\(key\)/)
  assert.match(makeListCase, /makingList\.delete\(key\)/)

  const convertFn = between(source, 'function sendConvert(', 'function importTodoTxt(')
  assert.match(convertFn, /const load = getAgentLoads\(\)/)
  assert.match(convertFn, /if \(load === getAgentLoads\(\) && \(page\(\) === 'projects' \|\| page\(\) === 'connect'\)\) say\(/)

  const importFn = between(source, 'function importTodoTxt(', 'function copyConvert(')
  assert.match(importFn, /const load = getAgentLoads\(\)/)
  assert.match(importFn, /if \(load === getAgentLoads\(\) && \(page\(\) === 'projects' \|\| page\(\) === 'connect'\)\) say\(/)

  const savePrefixFn = between(source, 'function savePrefix(', 'function refusePrefix(')
  assert.match(savePrefixFn, /if \(prefixing === key\) prefixing = null/)
  assert.ok(!/\n\s*prefixing = null\n/.test(savePrefixFn), 'savePrefix never unconditionally clears another project prefix editor')
})

test('CTRL-18: endSwipe guards modals/typing, visibilitychange and showNext cancel swipe/drag, and re-entrant dragstart cleans prior drag', async () => {
  const source = await appSource()
  const endSwipeFn = between(source, 'function endSwipe(', "document.addEventListener(\n    'wheel'")
  assert.match(endSwipeFn, /if \(confirmDialog\?\.open \|\| keysDialog\?\.open \|\| paletteDialog\?\.open \|\| isTyping\(document\.activeElement\)\) return cancelSwipe\(\)/)

  const visBlock = between(source, "document.addEventListener('visibilitychange'", 'function paint(')
  assert.match(visBlock, /document\.visibilityState === 'hidden'[\s\S]*?cancelSwipe\(\)\s*endDrag\(\)/)

  const showNextFn = between(source, 'function showNext(', 'function ghost(')
  const viewChange = between(showNextFn, 'if (to !== from) {\n      if (openFailed)', 'if (id) loadWorkspaces()')
  assert.match(viewChange, /cancelSwipe\(\)\s*endDrag\(\)/)

  const dragStartBlock = between(source, "document.addEventListener('dragstart'", "document.addEventListener('dragover'")
  assert.match(dragStartBlock, /if \(dragId !== null\) endDrag\(\)/)
})

test('CTRL-19: keysDialog tracks primary pointerId and clears on cancel/close/blur; #todo-undo ignores touch hover and resets on pointercancel/blur', async () => {
  const source = await appSource()
  const keysBlock = between(source, '// Light-dismiss fallback', '// Panel only.')
  assert.match(keysBlock, /let pressedPointer: number \| null = null/)
  assert.match(keysBlock, /if \(e\.button !== 0 \|\| e\.isPrimary === false\) return/)
  assert.match(keysBlock, /e\.pointerId === pressedPointer/)
  assert.match(keysBlock, /addEventListener\('pointercancel'/)
  assert.match(keysBlock, /addEventListener\('close'/)
  assert.match(keysBlock, /window\.addEventListener\('blur'/)

  const undoBlock = between(source, 'const syncUndoPause =', "// The panel or tab is closing")
  assert.match(undoBlock, /pointerenter[\s\S]*?if \(event\.pointerType === 'touch'\) return/)
  assert.match(undoBlock, /pointerleave[\s\S]*?if \(event\.pointerType === 'touch'\) return/)
  assert.match(undoBlock, /undoBar\.addEventListener\('pointercancel', resetUndoHover\)/)
  assert.match(undoBlock, /window\.addEventListener\('blur', resetUndoHover\)/)
})

test('CTRL-20: dropped() guards deleted item and views.remove is single-flight and preserves newer appliedView', async () => {
  const source = await appSource()
  const dropFn = between(source, 'function dropped(', "document.addEventListener('drop'")
  assert.match(dropFn, /if \(!zone \|\| !id \|\| !status \|\| !findTodo\(id\)\) return/)

  const pickViewFn = between(source, 'function pickView(', 'function applyView(')
  assert.match(pickViewFn, /const request = sendViewRemove\(\(\) => orca\.plugin\.request\('views\.remove', \{ id: mine\.id \}\)\)/)
  assert.match(pickViewFn, /if \(appliedView === mine\.id\) appliedView = ''/)
})

test('polish pass 5 (CTRL-01): moveToFile guards re-entry, syncs disabled/Moving… state on file-move, announces success, and clears in finally', async () => {
  const source = await appSource()
  assert.match(source, /const movingFileIds = new Set<string>\(\)/)

  const renderDetailsFn = between(source, 'function renderDetails(', 'function markPromoting(')
  const fileSync = between(renderDetailsFn, "paint(element('#d-file', detailsView), file)", "element('#d-file-row', detailsView).hidden")
  assert.match(fileSync, /detailsView\.querySelector<HTMLButtonElement>\('#d-file \[data-action="file-move"\]'\)/)
  assert.match(fileSync, /const moving = loaders\.isMovingFile\(todo\.id\)/)
  assert.match(fileSync, /moveBtn\.disabled = moving/)
  assert.match(fileSync, /moveBtn\.setAttribute\('aria-disabled', 'true'\)/)
  assert.match(fileSync, /moveBtn\.removeAttribute\('aria-disabled'\)/)
  assert.match(fileSync, /moving \? 'Moving…' : 'Move to its own file'/)

  const moveFn = between(source, 'function moveToFile(', 'return {\n    folderPending,')
  assert.match(moveFn, /if \(movingFileIds\.has\(todo\.id\)\) return\s*movingFileIds\.add\(todo\.id\)\s*render\(\)/)
  assert.match(moveFn, /orca\.plugin\s*\.request\('todos\.moveToFile', \{ id: todo\.id \}\)/)
  assert.match(moveFn, /announce\('Moved to its own file\.'\)/)
  assert.match(moveFn, /\.finally\(\(\) => \{\s*todoFile = null\s*movingFileIds\.delete\(todo\.id\)\s*render\(\)\s*\}\)/)
})

test('polish pass 5 (CTRL-04): confirmDeleteModal sets id="confirm-body" on modal warning paragraph for aria-describedby', async () => {
  const source = await appSource()
  const modalFn = between(source, 'function confirmDeleteModal(', 'function riskyDeleteCopy(')
  assert.match(modalFn, /<p id="confirm-body" class="modal-body">\$\{esc\(body\)\}<\/p>/)
})

test('polish pass 5 (CTRL-05): convert empty error and copy-brief announcement end with trailing periods', async () => {
  const source = await appSource()
  const convertFn = between(source, 'function copyConvert(', 'function loadRepos(')
  assert.match(convertFn, /showError\(`\$\{p\.folder\} has no files that need converting\.`\)/)

  const briefCase = between(source, "case 'copy-brief':", "case 'copy-markdown':")
  assert.match(briefCase, /announce\(ok \? 'Instructions copied\.' : 'Could not copy the instructions\.'\)/)
})

test('polish pass 5 (CTRL-06): Details formatting toolbar localizes Bold/Italic tooltips and aria-labels to ⌘B/⌘I on macOS', async () => {
  const source = await appSource()
  const editorFn = between(source, "box.replaceChildren", 'autosize(area)')
  const openEditorArea = between(source, "const bar = formatBar(() => box.querySelector('textarea'))", 'autosize(area)')
  assert.match(openEditorArea, /if \(isMac\)/)
  assert.match(openEditorArea, /\['bold', 'Bold \(⌘B\)'\]/)
  assert.match(openEditorArea, /\['italic', 'Italic \(⌘I\)'\]/)
  assert.match(openEditorArea, /btn\.title = label/)
  assert.match(openEditorArea, /btn\.setAttribute\('aria-label', label\)/)
  assert.ok(editorFn.includes('(bar, area)'))
})
