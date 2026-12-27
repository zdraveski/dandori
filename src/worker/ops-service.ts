import { asPaste } from '../model'
import { NOTE_IDEAS_KEY, noteFooter, notePrompt, parseNoteIdeas, withoutNoteIdea, withoutNoteIdeasFor, type NoteIdea } from '../note-agent'
import { fitsNote, handTitle, makeNote, NEW_NOTE_KEY, newNoteWaits, NOTE_BYTES, noteBytes, readNotes, setPinned, textMark, updateNote, type Note } from '../notes'
import { dataBlock, NOTE_DATA_NOTE } from '../untrusted'
import { host, NOTE_LEAD, textOf } from './ctx'
import type { NotesService } from './ctx'
// Tag colors, saved views, export/restore backup, CLI file channel, status bar, and desktop notifications.
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { JsonValue } from 'orca'
import { buildExport, EXPORT_MAX_BYTES, mergeExport, parseExport, type Backup } from '../backup'
import { cliDirOf, makeCliDir, removePointer, serveRequests, sweep, waiting, writePointer } from '../cli'
import { CLI_SETTING } from '../cli-setting'
import { localDay } from '../due'
import {
  isTagColor,
  parseTagColors,
  statusBarText,
  STORAGE_KEY,
  TAG_COLORS,
  TAG_COLORS_KEY,
  takeResets,
  withoutGoneAgents,
  type LiveTerminals,
  type Todo
} from '../model'
import { NOTES_KEY } from '../notes'
import {
  DUE_TOLD_KEY,
  NOTIFICATIONS_SETTING,
  NOTIFIED_KEY,
  parseNotified,
  planDue,
  planNotices,
  planWake,
  resetNotice,
  sameNotified,
  SNOOZE_TOLD_KEY,
  type Notice
} from '../notify'
import { DEFAULT_FOLDER_KEY } from '../offers'
import { QUEUE_RESUME_SETTING } from '../queue-state'
import { REFS_KEY } from '../refs'
import { parseInstance, REPORTS_INSTANCE_KEY, REPORTS_SETTING } from '../reports'
import { fitsItem, readChunked, writeChunked } from '../store'
import { parseTemplates, TEMPLATES_KEY, TEMPLATES_MAX } from '../templates'
import { parseFilters, parseViews, TODAY_VIEW, VIEW_NAME_MAX, VIEW_QUERY_MAX, VIEWS_KEY, VIEWS_MAX, type SavedView } from '../views'
import { cliTiming, dueTiming, errorCode, fields, GUIDE_SEEN_KEY, hostTiming, invalid, lastSentWins, message, reportInbox, STATUS_ITEM, within } from './ctx'
import type { OpsService, WorkerCtx } from './ctx'

export function registerOpsService(ctx: WorkerCtx): OpsService {
  const { orca, quiet, serial, track, forCli, load, loadProjects, loadRefs, save } = ctx

  orca.panels.handle('tags.colors', async () => parseTagColors(await orca.storage.get(TAG_COLORS_KEY)))

  orca.panels.handle('tags.setColor', (input) => {
    const { tag, color } = fields(input)
    const name = typeof tag === 'string' ? tag.replace(/^#+/, '').trim().toLowerCase() : ''
    if (!name) throw invalid('tag must be a tag name, such as "auth"')
    // `null` or an empty string clears the picked colour: the tag goes back to its colour from its name.
    const clear = color === null || color === ''
    if (!clear && !isTagColor(color)) throw invalid(`color must be one of ${TAG_COLORS.join(', ')}, or null to clear it`)
    return serial(async () => {
      const { [name]: had, ...rest } = parseTagColors(await orca.storage.get(TAG_COLORS_KEY))
      if (clear) {
        // A tag with no picked colour has nothing to clear: no write.
        if (had) await orca.storage.set(TAG_COLORS_KEY, rest)
        return { tag: name, color: null }
      }
      await orca.storage.set(TAG_COLORS_KEY, { ...rest, [name]: color })
      return { tag: name, color }
    })
  })


  // Saved views (views.ts): only here are they written, one change at a time.
  const changeViews = <T>(change: (views: SavedView[]) => { views: SavedView[]; result: T }): Promise<T> =>
    serial(async () => {
      const { views, result } = change(parseViews(await orca.storage.get(VIEWS_KEY)))
      await orca.storage.set(VIEWS_KEY, views)
      return result
    })
  const viewName = (value: unknown, views: readonly SavedView[], own: string): string => {
    const name = typeof value === 'string' ? value.trim() : ''
    if (!name) throw invalid('Give the view a name.')
    if (name.length > VIEW_NAME_MAX) throw invalid(`A view name holds at most ${VIEW_NAME_MAX} characters.`)
    const lower = name.toLowerCase()
    if ([TODAY_VIEW, ...views].some((v) => v.id !== own && v.name.toLowerCase() === lower)) throw invalid(`There is already a view named ${name}.`)
    return name
  }
  const savedView = (views: readonly SavedView[], id: unknown): SavedView => {
    const view = views.find((v) => v.id === id)
    if (!view) throw invalid('There is no saved view with that id; it may have been deleted.')
    return view
  }
  const roomForView = (views: readonly SavedView[]): void => {
    if (views.length >= VIEWS_MAX) throw invalid(`You have ${VIEWS_MAX} views, the most there can be. Delete one first.`)
  }

  orca.panels.handle('views.save', (input) => {
    const { id, name, query } = fields(input)
    if (typeof query === 'string' && query.length > VIEW_QUERY_MAX) throw invalid(`A view keeps a search of at most ${VIEW_QUERY_MAX} characters.`)
    const filters = parseFilters(input)
    return changeViews((views) => {
      if (id !== undefined) {
        const view = { ...savedView(views, id), ...filters }
        return { views: views.map((v) => (v.id === view.id ? view : v)), result: view }
      }
      roomForView(views)
      const view = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: viewName(name, views, ''), ...filters }
      return { views: [...views, view], result: view }
    })
  })

  orca.panels.handle('views.rename', (input) => {
    const { id, name } = fields(input)
    return changeViews((views) => {
      const old = savedView(views, id)
      const view = { ...old, name: viewName(name, views, old.id) }
      return { views: views.map((v) => (v === old ? view : v)), result: view }
    })
  })

  orca.panels.handle('views.remove', (input) => {
    const { id } = fields(input)
    return changeViews((views) => {
      const view = savedView(views, id)
      return { views: views.filter((v) => v !== view), result: { view, index: views.indexOf(view) } }
    })
  })

  // A delete's Undo: the view goes back where it was.
  orca.panels.handle('views.restore', (input) => {
    const { view, index } = fields(input)
    const [back] = parseViews([view])
    if (!back) throw invalid('view must be the view that was deleted')
    return changeViews((views) => {
      roomForView(views)
      if (views.some((v) => v.id === back.id)) throw invalid('That view is already there.')
      viewName(back.name, views, back.id)
      const at = typeof index === 'number' && index >= 0 ? index : views.length
      return { views: [...views.slice(0, at), back, ...views.slice(at)], result: back }
    })
  })

  // Export and restore (backup.ts): one file in ~/.dandori/exports, written and read here, so no request carries the data.
  const exportsDir = (): string => `${reportInbox.home ?? homedir()}/.dandori/exports`
  const inExports = (name: string): string => {
    const path = `${exportsDir()}/${name}`
    return path.includes('\\') ? path.replace(/\//g, '\\') : path
  }
  const everything = async (): Promise<Backup> => ({
    todos: await load(),
    notes: await ctx.notes.loadNotes(),
    projects: await loadProjects(),
    refs: await loadRefs(),
    tagColors: parseTagColors(await orca.storage.get(TAG_COLORS_KEY)),
    views: parseViews(await orca.storage.get(VIEWS_KEY)),
    templates: parseTemplates(await orca.storage.get(TEMPLATES_KEY)),
    defaultFolder: await ctx.projects.loadDefaultFolder()
  })

  orca.panels.handle('data.export', () =>
    serial(async () => {
      const data = await everything()
      const now = Date.now()
      const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace('T', '-').replace(/\.(\d+)Z$/, '-$1')
      await mkdir(exportsDir(), { recursive: true, mode: 0o700 })
      const path = inExports(`dandori-export-${stamp}-${Math.random().toString(36).slice(2, 6)}.json`)
      // Never over an earlier export.
      await writeFile(path, buildExport(data, now), { flag: 'wx', mode: 0o600 })
      return { path, counts: { todos: data.todos.length, notes: data.notes.length, projects: data.projects.length } }
    })
  )

  /** The newest export here, to offer in the Restore field. */
  orca.panels.handle('data.exports', async () => {
    const names = await readdir(exportsDir()).catch((): string[] => [])
    const latest = names.filter((n) => /^dandori-export-.*\.json$/.test(n)).sort().pop()
    return { latest: latest ? inExports(latest) : null }
  })

  /** The export in the file at `path`; why it is refused is thrown. */
  const readExport = async (value: unknown): Promise<Backup> => {
    const path = typeof value === 'string' ? value.trim() : ''
    if (!/^([A-Za-z]:[\\/]|\/|\\\\).*\.json$/i.test(path)) throw invalid('Give the full path of a Dandori export, a .json file.')
    const info = await stat(path).catch(() => null)
    if (!info?.isFile()) throw invalid('There is no file at that path.')
    // UTF-8 takes at most 3 bytes for a character the limit counts once.
    if (info.size > EXPORT_MAX_BYTES * 3) throw invalid('The file is too big to be a Dandori export.')
    const read = parseExport(await readFile(path, 'utf8'))
    if ('error' in read) throw invalid(read.error)
    return read
  }

  orca.panels.handle('data.restore', async (input) => {
    const incoming = await readExport(fields(input).path)
    // A to-do deleted while queued must not start again because it came back.
    const have = new Set((await serial(load)).map((t) => t.id))
    await ctx.automation.agentQueue.forget(new Set(incoming.todos.map((t) => t.id).filter((id) => !have.has(id))))
    return serial(async () => {
      const current = await everything()
      const { data, report } = mergeExport(current, incoming)
      // Each is one stored value: checked before the first write, so a refusal changes nothing.
      for (const value of [data.projects, data.refs, data.tagColors, data.views, data.templates]) {
        if (!fitsItem(value as unknown as JsonValue)) throw invalid('Together with what is here this is more than Orca can store, so nothing was restored.')
      }
      const { added } = report
      const done: string[] = []
      try {
        if (added.todos || added.projects) {
          await orca.storage.set(REFS_KEY, data.refs)
          const saved = await save(data.todos, data.projects)
          const before = new Set(current.todos.map((t) => t.id))
          const was = new Map(incoming.todos.map((t) => [t.id, t.ref]))
          const renumbered = saved.filter((t) => !before.has(t.id) && was.get(t.id) && was.get(t.id) !== t.ref).length
          if (renumbered) report.notes.push(`${renumbered} to-do${renumbered === 1 ? '' : 's'} got a new address: the old one was in use here.`)
        }
        if (added.todos || added.projects) done.push('to-dos and projects')
        if (added.notes) await writeChunked(orca.storage, NOTES_KEY, data.notes)
        if (added.colors) await orca.storage.set(TAG_COLORS_KEY, data.tagColors)
        if (added.views) await orca.storage.set(VIEWS_KEY, data.views)
        if (added.notes) done.push('notes')
        // The panel saves templates itself: read again, so one saved since the read above stays.
        if (added.templates) {
          const mine = parseTemplates(await orca.storage.get(TEMPLATES_KEY))
          const names = new Set(mine.map((t) => t.name))
          const fresh = data.templates.slice(current.templates.length).filter((t) => !names.has(t.name))
          await orca.storage.set(TEMPLATES_KEY, [...mine, ...fresh].slice(0, TEMPLATES_MAX))
        }
        if (data.defaultFolder && data.defaultFolder !== current.defaultFolder) await orca.storage.set(DEFAULT_FOLDER_KEY, data.defaultFolder)
      } catch (error) {
        throw invalid(`Restore stopped part way: ${message(error)}. Added so far: ${done.join(', ') || 'nothing'}. Restore again to add the rest.`)
      }
      return report
    })
  })

  // Asked once by the panel: a fresh install (no to-dos, no notes) gets the Guide; an upgrade only gets the flag.
  orca.panels.handle('guide.firstRun', () =>
    serial(async () => {
      if ((await orca.storage.get(GUIDE_SEEN_KEY)) === true) return { show: false }
      const show = (await load()).length === 0 && (await ctx.notes.loadNotes()).length === 0
      await orca.storage.set(GUIDE_SEEN_KEY, true)
      return { show }
    })
  )


  // The agent CLI (cli.ts): while its setting is on, the request folder is read every cliTiming.ms and each request
  // is answered by the panel's own handler. Off (the default): no timer, no file.
  const home = (): string => reportInbox.home ?? homedir()
  const cliOn = async (): Promise<boolean> => (await orca.settings.get(CLI_SETTING)) === true
  let cliTimer: ReturnType<typeof setTimeout> | undefined
  let cliDir: string | null = null
  let cliFailing = ''
  let cliStopped = false
  /** Until then the folder is read every `cliTiming.fastMs`. */
  let cliFastUntil = 0
  // Start, stop and each pass run one after another.
  let cliWork: Promise<void> = Promise.resolve()
  const cliDo = (step: () => Promise<void>): Promise<void> =>
    (cliWork = cliWork.then(step).then(
      () => {
        cliFailing = ''
      },
      (error: unknown) => {
        const said = message(error)
        if (said !== cliFailing) orca.log(`The agent CLI channel failed: ${said}`)
        cliFailing = said
      }
    ))
  const cliPass = async (): Promise<void> => {
    if (!cliDir) return
    const found = await waiting(cliDir)
    if (!found) return makeCliDir(cliDir)
    // Asked again only when there is something to do, so a missed change never leaves an off channel answering.
    if (found.requests.length && (await cliOn())) {
      await serveRequests(cliDir, found.requests, async (name, data) => forCli.get(name)!(data))
      cliFastUntil = Date.now() + cliTiming.fastForMs
    }
    if (found.leftovers.length) await sweep(cliDir, found.leftovers, Date.now())
  }
  const armCli = (): void => {
    if (cliStopped || !cliDir || cliTimer !== undefined) return
    cliTimer = setTimeout(() => {
      void cliDo(cliPass).then(() => {
        cliTimer = undefined
        armCli()
      })
    }, Date.now() < cliFastUntil ? cliTiming.fastMs : cliTiming.ms)
  }
  const disarmCli = (): void => {
    clearTimeout(cliTimer)
    cliTimer = undefined
    cliDir = null
    cliFastUntil = 0
  }
  /** The install id the pointer was written with in this run, so stopping takes it back and a run that wrote none reads no file. */
  let pointed: string | null = null
  let cliRetry: ReturnType<typeof setTimeout> | undefined
  const applyCliSetting = async (): Promise<void> => {
    clearTimeout(cliRetry)
    if (cliStopped) return
    if (await cliOn()) {
      try {
        const id = await serial(ctx.automation.instanceId)
        const dir = cliDirOf(home(), id)
        await makeCliDir(dir)
        await writePointer(home(), id)
        pointed = id
        cliDir = dir
        return armCli()
      } catch (error) {
        // Held or in the way for now: tried again, not dead until the setting is toggled.
        if (!cliStopped) cliRetry = setTimeout(() => void cliDo(applyCliSetting), cliTiming.retryMs)
        throw error
      }
    }
    disarmCli()
    const id = parseInstance(await orca.storage.get(REPORTS_INSTANCE_KEY))
    if (id) await removePointer(home(), id)
    pointed = null
  }
  const stopAsync = async (): Promise<void> => {
    cliStopped = true
    clearTimeout(cliRetry)
    disarmCli()
    await cliWork
    // A stopped or disabled plugin answers nothing: the CLI is not left pointing at it.
    if (pointed) await removePointer(home(), pointed).catch((error: unknown) => orca.log(`Could not remove the agent CLI pointer: ${message(error)}`))
  }

  // The command for Settings and the Guide: this plugin's own folder holds the CLI.
  orca.panels.handle('cli.info', () => ({ command: `node "${fileURLToPath(new URL('../../bin/dandori.mjs', import.meta.url)).replace(/\\/g, '/')}"` }))

  track(
    orca.settings.onDidChange(({ key }) => {
      if (ctx.stopped) return
      if (key === CLI_SETTING) void cliDo(applyCliSetting)
      if (key === REPORTS_SETTING) void ctx.automation.readReports().then((keep) => keep && ctx.automation.armReports())
      if (key === QUEUE_RESUME_SETTING)
        void orca.settings
          .get(QUEUE_RESUME_SETTING)
          .then((on) => (on === true ? undefined : ctx.automation.agentQueue.dropResume()))
          .catch((error: unknown) => orca.log(`Could not cancel the queue's resume (${message(error)})`))
    })
  )


  // Most writes leave the counts as they were: the item is sent only when it changed (a failed send is retried next time).
  // One at a time, so an older read never lands after a newer one.
  let lastStatus = ''
  let statusing = Promise.resolve()
  /** The agent terminals Orca lists now, asked at most once a second for the status bar and notifications together; null when unknown (nothing is dropped). */
  let live: { at: number; terminals: Promise<LiveTerminals | null> } | null = null
  const liveTerminals = (): Promise<LiveTerminals | null> => {
    if (ctx.stopped) return Promise.resolve(null)
    if (live && Date.now() - live.at < 1000) return live.terminals
    const terminals = within(ctx.agents.listAgents(), hostTiming.ms, 'listing the agents').then(
      ({ agents, failed }) => ({ terminals: agents.map((a) => a.terminalId), failed }),
      () => null
    )
    live = { at: Date.now(), terminals }
    return terminals
  }
  /** The stored list, and as the status bar and notifications show it (`shown`): an agent whose terminal is gone needs no one. */
  const forNotices = async (): Promise<{ todos: Todo[]; shown: Todo[] }> => {
    const [todos, terminals] = await Promise.all([load(), liveTerminals()])
    return { todos, shown: terminals ? withoutGoneAgents(todos, terminals) : todos }
  }
  // A send that timed out can still land after a newer one: then the newest item is sent again.
  const updateBar = lastSentWins(
    (item: { id: string; text: string; tooltip: string; tone: 'neutral' | 'warning'; visible: boolean }) => orca.host.call('statusBar.update', item),
    () => {
      if (ctx.stopped) return
      lastStatus = ''
      refreshStatus()
    }
  )
  const sendStatus = async (): Promise<void> => {
    if (ctx.stopped) return
    const item = { id: STATUS_ITEM, ...statusBarText((await forNotices()).shown), visible: true }
    if (ctx.stopped) return
    const key = JSON.stringify(item)
    if (key === lastStatus) return
    lastStatus = key
    await within(updateBar(item), hostTiming.ms, 'the status bar update').catch((error: unknown) => {
      lastStatus = ''
      throw error
    })
  }
  const refreshStatus = (): void => {
    if (ctx.stopped) return
    statusing = statusing
      .then(sendStatus)
      .catch((error: unknown) => orca.log(`Could not update the status bar item: ${error instanceof Error ? error.message : 'failed'}`))
  }
  // One check at a time, so an event cannot notify twice; the log names only the error code, never a to-do.
  const notify = async (): Promise<void> => {
    if (ctx.stopped) return
    const before = parseNotified(await orca.storage.get(NOTIFIED_KEY))
    if (ctx.stopped) return
    const { todos, shown } = await forNotices()
    if (ctx.stopped) return
    const { notices, record } = planNotices(todos, before, Date.now(), shown)
    if (before === null || !sameNotified(before, record)) await orca.storage.set(NOTIFIED_KEY, record)
    if (ctx.stopped) return
    await show(notices)
  }
  const show = async (notices: readonly Notice[]): Promise<void> => {
    if (ctx.stopped || !notices.length || (await orca.settings.get(NOTIFICATIONS_SETTING)) === false || !orca.host.has('notifications.show')) return
    for (const notice of notices) {
      if (ctx.stopped) return
      await within(orca.host.call('notifications.show', notice), hostTiming.ms, 'a notification').catch((error: unknown) =>
        orca.log(`Could not show a notification (${errorCode(error)})`)
      )
    }
  }
  /** Told once, when a usage limit's reset time has come. Nothing is resumed. */
  const notifyResets = async (): Promise<void> => {
    if (ctx.stopped) return
    const reset = await serial(async () => {
      if (ctx.stopped) return []
      const before = await load()
      const taken = takeResets(before, Date.now())
      if (!taken) return []
      await ctx.automation.runner.verify(before)
      ctx.automation.runner.remark(await save(taken.todos))
      return taken.reset
    })
    if (ctx.stopped) return
    await show(reset.map((t) => resetNotice(t.ref || t.id, t.title)))
  }
  const notifyDue = async (): Promise<void> => {
    if (ctx.stopped) return
    await notifyResets()
    if (ctx.stopped) return
    const stored = await readChunked(orca.storage, DUE_TOLD_KEY)
    const before = Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : null
    const todos = await load()
    if (ctx.stopped) return
    const { notices, record } = planDue(todos, before, Date.now(), dueTiming.hour)
    if (before === null || before.join('\n') !== record.join('\n')) await writeChunked(orca.storage, DUE_TOLD_KEY, record)
    if (ctx.stopped) return
    // A snooze that ended: told once. Written only when it changed, so the storage change it makes is not a loop.
    const storedSnooze = await readChunked(orca.storage, SNOOZE_TOLD_KEY)
    const seen = Array.isArray(storedSnooze) ? storedSnooze.filter((key): key is string => typeof key === 'string') : null
    const woke = planWake(todos, seen, Date.now())
    if (seen === null || seen.join('\n') !== woke.record.join('\n')) await writeChunked(orca.storage, SNOOZE_TOLD_KEY, woke.record)
    if (ctx.stopped) return
    await show([...notices, ...woke.notices])
  }
  let notifying = Promise.resolve()
  const checkNotices = (): void => {
    if (ctx.stopped) return
    notifying = notifying.then(notify).catch((error: unknown) => orca.log(`Could not check notifications (${errorCode(error)})`))
    checkDue()
  }
  const checkDue = (): void => {
    if (ctx.stopped) return
    notifying = notifying.then(notifyDue).catch((error: unknown) => orca.log(`Could not check the due dates (${errorCode(error)})`))
  }
  // A day can turn with no change to the list: the clock is looked at too.
  let dueTimer: number | undefined
  let dueStopped = false
  let day = localDay(Date.now())
  const armDue = (): void => {
    if (dueStopped || ctx.stopped) return
    dueTimer = setTimeout(() => {
      if (dueStopped || ctx.stopped) return
      checkDue()
      // The overdue count changes with the day.
      if (localDay(Date.now()) !== day) {
        day = localDay(Date.now())
        refreshStatus()
      }
      armDue()
    }, dueTiming.ms)
  }
  ctx.onStop(() => {
    dueStopped = true
    clearTimeout(dueTimer)
    dueTimer = undefined
  })


  track(
    orca.storage.onDidChange(({ key }) => {
      if (ctx.stopped || key !== STORAGE_KEY) return
      quiet.clear()
      refreshStatus()
      checkNotices()
      // A person's change to a run's step or parent ends it.
      if (ctx.automation.runner.running()) void serial(async () => ctx.automation.runner.verify(await load())).catch((error: unknown) => orca.log(`Could not check the runs: ${message(error)}`))
    })
  )



  const boot = (): void => {
    void cliDo(async () => {
      if (await cliOn()) await applyCliSetting()
    })
    void ctx.automation.readReports().then((keep) => keep && ctx.automation.armReports())
    armDue()
    refreshStatus()
    checkNotices()
  }

  return {
    changeViews,
    home,
    forNotices,
    show,
    refreshStatus,
    checkNotices,
    boot,
    stopAsync
  }
}

export function registerNotesService(ctx: WorkerCtx): NotesService {
  const { orca, serial } = ctx


  const loadNotes = (): Promise<Note[]> => readNotes(orca.storage)
  const changeNotes = <T>(fn: (notes: Note[]) => { notes: Note[]; result: T }): Promise<T> =>
    serial(async () => {
      const { notes, result } = fn(await loadNotes())
      await writeChunked(orca.storage, NOTES_KEY, notes)
      return result
    })
  const noteId = (input: unknown): string => {
    const id = fields(input).id
    if (typeof id !== 'string' || !id) throw invalid('id must be a note id from notes.list')
    return id
  }
  /** A note's `title` or `body` as sent. Over the cap it is refused, unless `capped` is false: an update checks that against the stored note. */
  const noteText = (input: unknown, name: 'title' | 'body', required: boolean, capped = true): string | undefined => {
    const value = fields(input)[name]
    if (value === undefined && !required) return undefined
    if (typeof value !== 'string') throw invalid(`${name} must be a string${name === 'body' ? ' of markdown' : ''}`)
    const bytes = noteBytes(value)
    if (capped && bytes > NOTE_BYTES) throw invalid(`The ${name} is ${bytes} bytes; a note holds at most ${NOTE_BYTES} bytes (about ${Math.round(NOTE_BYTES / 1000)} KB). Shorten it and try again.`)
    return value
  }

  // A body too big for one panel message comes first in parts (`notes.part`), then `upload` and `parts` stand for `body`.
  // Held in memory only, a few at a time: the panel sends the parts and their request together.
  const uploads = new Map<string, string[]>()
  orca.panels.handle('notes.part', (input) => {
    const { upload, index, text } = fields(input)
    if (typeof upload !== 'string' || !upload || typeof text !== 'string') throw invalid('upload and text must be strings')
    const parts = index === 0 ? [] : uploads.get(upload)
    // No note that fits one stored value is longer than this.
    if (!parts || parts.length !== index || parts.reduce((sum, p) => sum + p.length, text.length) > 300_000) {
      uploads.delete(upload)
      throw invalid('The note did not arrive whole. Try again.')
    }
    parts.push(text)
    uploads.set(upload, parts)
    if (uploads.size > 8) uploads.delete(uploads.keys().next().value!)
    return { received: parts.length }
  })
  /** `input` with its `body` put together from the parts, when it was sent that way. */
  const whole = (input: unknown): unknown => {
    const { upload, parts, ...rest } = fields(input)
    if (upload === undefined) return input
    const got = uploads.get(String(upload))
    uploads.delete(String(upload))
    if (!got || got.length !== parts) throw invalid('The note did not arrive whole. Try again.')
    return { ...rest, body: got.join('') }
  }

  // Newest first.
  orca.panels.handle('notes.list', () => loadNotes())

  orca.panels.handle('notes.add', (sent) => {
    const input = whole(sent)
    const body = noteText(input, 'body', true) ?? ''
    const title = noteText(input, 'title', false)
    const { source } = fields(input)
    if (source !== undefined && source !== null && typeof source !== 'string') throw invalid('source must be a file name or null')
    return changeNotes((notes) => {
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const note = makeNote({ title, body, source: typeof source === 'string' ? source : null }, id, Date.now())
      return { notes: [note, ...notes], result: note }
    })
  })

  orca.panels.handle('notes.update', (sent) => {
    const input = whole(sent)
    const id = noteId(input)
    const title = noteText(input, 'title', false)
    // Over the cap is judged below against the stored note: one stored over the cap before the limit existed may still shrink.
    const body = noteText(input, 'body', false, false)
    const { pinned, bases, unchanged } = fields(input)
    if (pinned !== undefined && typeof pinned !== 'boolean') throw invalid('pinned must be true or false')
    return changeNotes((notes) => {
      const current = notes.find((n) => n.id === id)
      if (!current) throw invalid(`no note with id ${id}`)
      // A pin alone is not an edit: the note keeps its `updatedAt`. It is stored only while true, and always fits one value again once cleared.
      if (pinned !== undefined && title === undefined && body === undefined) {
        const note = setPinned(current, pinned)
        if (pinned && !fitsItem(note)) throw invalid('The note would be too big for one stored value to be pinned. Shorten it and try again.')
        return { notes: notes.map((n) => (n.id === id ? note : n)), result: note }
      }
      // `bases` marks the texts the sender's own was typed from (textMark). Another stored text was written elsewhere since:
      // it is never replaced. A body the sender did not change (`unchanged`: a title alone) is left out instead.
      let typed = body
      if (body !== undefined && body !== current.body && Array.isArray(bases) && !bases.includes(textMark(current.body))) {
        if (unchanged !== true) throw invalid('The note was changed elsewhere since you opened it, so your text did not replace it.')
        typed = undefined
      }
      if (typed !== undefined && !fitsNote(typed) && noteBytes(typed) > noteBytes(current.body)) {
        throw invalid(
          `The body is ${noteBytes(typed)} bytes; a note holds at most ${NOTE_BYTES} bytes (about ${Math.round(NOTE_BYTES / 1000)} KB), and this one is already over it, so it can only get shorter (it is ${noteBytes(current.body)} bytes now). Shorten it and try again.`
        )
      }
      const edited = updateNote(current, { title, body: typed }, Date.now())
      const note = pinned === undefined ? edited : setPinned(edited, pinned)
      if (!fitsItem(note)) throw invalid('The note would be too big for one stored value. Shorten it and try again.')
      return { notes: notes.map((n) => (n.id === id ? note : n)), result: note }
    })
  })

  orca.panels.handle('notes.remove', (input) => {
    const id = noteId(input)
    // `ifEmpty`: an editor left empty was closed. A note that got a text or a title of its own elsewhere meanwhile is kept.
    const { ifEmpty } = fields(input)
    return serial(async () => {
      const notes = await loadNotes()
      const note = notes.find((n) => n.id === id)
      if (!note) throw invalid(`no note with id ${id}`)
      if (ifEmpty === true && (note.body.trim() || handTitle(note))) return { removed: 0 }
      await writeChunked(orca.storage, NOTES_KEY, notes.filter((n) => n.id !== id))
      const ideas = parseNoteIdeas(await orca.storage.get(NOTE_IDEAS_KEY))
      const pruned = withoutNoteIdeasFor(ideas, id)
      if (pruned !== ideas) await orca.storage.set(NOTE_IDEAS_KEY, pruned)
      return { removed: 1 }
    })
  })


  // Asks an agent to turn a note into to-dos, or to summarise it: it appends `todo` or `summary` lines to the notes inbox. They are
  // kept as results (note-agent.ts) and used only when you press Add. No note, no to-do and no file is changed by the agent.
  orca.panels.handle('notes.agent', async (input) => {
    const id = noteId(input)
    const { action } = fields(input)
    if (action !== 'todos' && action !== 'summary') throw invalid('action must be "todos" or "summary"')
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    // After the writes in flight: the click that asked closed the editor, which saves what was just typed.
    const note = (await serial(loadNotes)).find((n) => n.id === id)
    if (!note) throw invalid(`no note with id ${id}`)
    if (!note.body.trim()) throw invalid('the note is empty: there is nothing for an agent to read')
    if (!(await ctx.automation.reportsOn())) throw invalid('Notes with agent needs Agent reports: turn it on in Settings')
    const rows = await orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    const workspace = rows.find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    if (!ctx.automation.onThisComputer(rows, workspaceId)) throw invalid(`An agent in ${workspace.project ?? workspace.name} cannot report back: pick a workspace on this computer`)
    const inbox = await ctx.automation.handOut(note, 'notes')
    if (!inbox) throw invalid('Could not make the agent report folder, so the results would be lost')
    const prompt = await ctx.agents.fitPrompt(notePrompt(action, note, noteFooter(action, note.id, inbox)), true, `note-${action}-${note.id}`, 'A Dandori note to work on.', 'request')
    await host(`start ${agent} in ${workspace.project ?? workspace.name}`, orca.host.call('agent.launch', { workspaceId, agent, prompt }))
    return { id: note.id }
  })

  // Add (after the panel used the result) or Dismiss: the result goes.
  orca.panels.handle('notes.idea.dismiss', (input) => {
    const id = noteId(input)
    const { kind, text } = fields(input)
    if ((kind !== 'todo' && kind !== 'summary') || typeof text !== 'string') throw invalid('kind must be todo or summary, and text a string')
    return serial(async () => {
      await orca.storage.set(NOTE_IDEAS_KEY, withoutNoteIdea(parseNoteIdeas(await orca.storage.get(NOTE_IDEAS_KEY)), id, { kind, text } as NoteIdea))
      return null
    })
  })


  // A note's text for an agent: pasted whole into one that runs (`terminalId`), else the prompt of a new session
  // (`agent`, `workspaceId`). A launch prompt takes PROMPT_CHARS characters: a longer note is written to a file the
  // prompt names, which only an agent on this computer can read. Nothing is linked and no file of the user's changes.
  orca.panels.handle('notes.send', async (input) => {
    const id = noteId(input)
    // Behind any save the panel asked for first, so the last keystrokes go too.
    const note = (await serial(loadNotes)).find((n) => n.id === id)
    if (!note) throw invalid(`no note with id ${id}`)
    if (!note.body.trim()) throw invalid('the note is empty: there is nothing to send')
    const title = handTitle(note)
    const text = `${NOTE_DATA_NOTE}\n\n${dataBlock('note', `${title ? `# ${title}\n\n` : ''}${note.body.trimEnd()}`)}`
    if (fields(input).terminalId !== undefined) {
      const agent = await ctx.agents.agentIn(textOf(input, 'terminalId', 'a terminal id from agents.running'))
      await ctx.agents.pasteInto(agent, NOTE_LEAD + asPaste(text), 'the note')
      return { id }
    }
    const agent = textOf(input, 'agent', 'an agent name, such as "claude" or "codex"')
    const workspaceId = textOf(input, 'workspaceId', 'a workspace id from workspaces.list')
    const rows = await orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    const workspace = rows.find((w) => w.id === workspaceId)
    if (!workspace) throw invalid(`no workspace with id ${workspaceId}; pick one from workspaces.list`)
    const prompt = await ctx.agents.fitPrompt(`${NOTE_LEAD.trimEnd()}\n\n${text}`, ctx.automation.onThisComputer(rows, workspaceId), `note-${id}`, NOTE_LEAD.trimEnd(), 'note', text)
    await host(`start ${agent} in ${workspace.project ?? workspace.name}`, orca.host.call('agent.launch', { workspaceId, agent, prompt }))
    return { id }
  })

  // The New note command's request, answered true once and only while it is fresh.
  orca.panels.handle('notes.new.take', () =>
    serial(async () => {
      const stored = await orca.storage.get(NEW_NOTE_KEY)
      if (stored === undefined || stored === null) return false
      await orca.storage.set(NEW_NOTE_KEY, null)
      return newNoteWaits(stored, Date.now())
    })
  )


  return {
    loadNotes,
    noteId
  }
}
