// Connected-folder two-way markdown and list-file sync service.
import { readdir } from 'node:fs/promises'
import type { JsonValue } from 'orca'
import { isDone, parentOf, parentProblem, parsePatch, releaseWaits, STATUSES, updateTodo, type Todo } from '../model'
import { findProject, isConnected, PROJECTS_KEY, syncProjects, type Project } from '../projects'
import { findByRef, REFS_KEY, setPrefix, withRefs } from '../refs'
import { fitsItem, readMap, writeMap } from '../store'
import { ensureFile, fileStamp, inBatches, insideRoot, isMainCheckout, listMarkdown, readLoose, readText, removeFile, saveBeside, UNREADABLE, writeAtomic } from '../filesync'
import { isListFile, itemHash, listItemFile, listPath, parseList, patchList, sameLines, splitListPath, unclosed, type ListChange, type ListItem, type ListTodo } from '../listfile'
import { parseConfig } from '../offers'
import {
  applyMine,
  CONFLICTS_KEY,
  dayOf,
  dropSynced,
  FILES_KEY,
  fileHash,
  fileView,
  FOLDER_STATUS_KEY,
  followRenames,
  IGNORE_FILES,
  ignoreList,
  isGone,
  isHeld,
  isSkippedFile,
  lineWords,
  markList,
  mergeFiles,
  MIGRATED_KEY,
  migrateToFolders,
  ownFileWords,
  parseConflicts,
  parseFolderStatuses,
  parseSynced,
  parseTodoFile,
  pathIndex,
  pathOf,
  pickList,
  planWrites,
  renameSynced,
  resolveFolders,
  retire,
  serializeTodo,
  shouldWrite,
  textHash,
  todoPath,
  unchangedFile,
  viewAt,
  withoutSetKeys,
  writeRefusal,
  type Checkout,
  type Conflict,
  type FileTodo,
  type FileWrite,
  type FolderStatus,
  type FolderStatuses,
  type Folders,
  type RefreshSummary,
  type Synced,
  type SyncRecord
} from '../todofile'
import { kebabName } from '../todotxt'
import {
  EDIT_FIELDS,
  fields,
  filesDebounce,
  folderPoll,
  host,
  idOf,
  IMPORTED_KEY,
  invalid,
  keyedTasks,
  message,
  newId,
  PENDING_IMPORT,
  sameValue,
  STABLE_MS,
  textOf,
  UNKNOWN,
  writeRetry,
  type EditField,
  type FileTodoView
} from './ctx'
import type { SyncService, WorkerCtx } from './ctx'

export function registerSyncService(ctx: WorkerCtx): SyncService {
  const {
    orca,
    serial,
    load,
    loadProjects,
    loadRefs,
    save,
    change,
    armWaits,
    edited,
    editedAt,
    changedFields,
    noteEdits,
    todoOf,
    idIn
  } = ctx

  // Connected folders: each connected project's to-dos as .md files in a folder of its repo, synced both ways.
  const loadSynced = async (): Promise<Synced> => parseSynced(await readMap(orca.storage, FILES_KEY))
  const loadStatus = async (): Promise<FolderStatuses> => parseFolderStatuses(await orca.storage.get(FOLDER_STATUS_KEY))

  const loadImported = async (): Promise<Record<string, string>> => {
    const value = await readMap(orca.storage, IMPORTED_KEY)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'))
      : {}
  }

  /** The `.md` names in `dir` its `.dandoriignore` does not list, or null when it does not exist. */
  const listFolder = async (dir: string): Promise<string[] | null> => {
    const names = await listMarkdown(dir)
    if (names === null) return null
    const ignored = ignoreList((await Promise.all(IGNORE_FILES.map((file) => readLoose(`${dir}/${file}`)))).join('\n'))
    return names.filter((name) => !ignored(name))
  }

  /** todo.txt (any case) in the folder and at the repo root, with a done.txt beside it, as absolute paths. */
  const todoTxtFiles = async (folder: { root: string; dir: string }): Promise<string[]> => {
    const found: string[] = []
    for (const dir of new Set([folder.dir, folder.root.replace(/[\\/]+$/, '')])) {
      const names = await readdir(dir).catch(() => [])
      const todo = names.find((n) => n.toLowerCase() === 'todo.txt')
      if (!todo) continue
      found.push(`${dir}/${todo}`)
      const done = names.find((n) => n.toLowerCase() === 'done.txt')
      if (done) found.push(`${dir}/${done}`)
    }
    return found
  }

  /**
   * The folder's todo.txt files whose content changed since they were imported, repo-relative, with their task count.
   * `titles`: the lower-case titles of the project's to-dos. A file only the older whole-file hash records (no per-task key) is
   * migrated first, into `imported` and storage: unchanged since, every task counts as imported; changed since, the tasks whose
   * text is already a to-do's title do, and the rest are offered.
   */
  const importsOf = async (
    folder: { root: string; dir: string },
    imported: Record<string, string>,
    titles: ReadonlySet<string>
  ): Promise<{ file: string; tasks: number }[]> => {
    const root = folder.root.replace(/[\\/]+$/, '')
    const list: { file: string; tasks: number }[] = []
    const paths = await todoTxtFiles(folder)
    for (const path of paths) {
      // Never written, so bytes that are not UTF-8 are read as they come.
      const text = await readLoose(path)
      if (text === null) continue
      const tasks = keyedTasks(path, text)
      // A task whose import was cut off: imported when its file landed, else offered again.
      const cut = Object.entries(imported).filter(([key, value]) => key.startsWith(`${path}#`) && value.startsWith(PENDING_IMPORT))
      for (const [key, value] of cut) {
        if (await fileStamp(`${folder.dir}/${value.slice(PENDING_IMPORT.length)}`)) imported[key] = '1'
        else delete imported[key]
      }
      // `todo.sh archive` moves done lines from todo.txt to done.txt: those imported from there are not offered again.
      const from = /(^|\/)done\.txt$/i.test(path) ? paths.find((p) => p.toLowerCase() === `${path.slice(0, path.lastIndexOf('/'))}/todo.txt`.toLowerCase()) : undefined
      let moved = 0
      if (from) {
        const still = new Set(keyedTasks(from, (await readLoose(from)) ?? '').flatMap((k) => k.keys))
        /** Records under `file` of the task the `suffixes` name (`#hash#`), less those `keep` leaves out. */
        const count = (file: string, suffixes: string[], keep: (key: string) => boolean): number =>
          Object.keys(imported).filter((key) => suffixes.some((suffix) => key.startsWith(`${file}${suffix}`)) && keep(key)).length
        for (const { keys } of tasks) {
          if (keys.some((id) => id in imported)) continue
          // Today's and the one an import before 1.2.0 wrote.
          const suffixes = keys.map((id) => id.slice(path.length, id.lastIndexOf('#') + 1))
          if (count(from, suffixes, (k) => !still.has(k)) > count(path, suffixes, () => true)) {
            imported[keys[0]] = '1'
            moved++
          }
        }
      }
      if (cut.length || moved) await writeMap(orca.storage, IMPORTED_KEY, imported)
      if (path in imported && !Object.keys(imported).some((k) => k.startsWith(`${path}#`))) {
        const unchanged = imported[path] === textHash(text)
        const known = tasks.filter((k) => unchanged || titles.has(k.task.title.trim().toLowerCase()))
        if (known.length) {
          for (const k of known) imported[k.keys[0]] = '1'
          await writeMap(orca.storage, IMPORTED_KEY, imported)
        }
      }
      if (imported[path] === textHash(text)) continue
      const fresh = tasks.filter((k) => !k.keys.some((id) => id in imported)).length
      if (fresh) list.push({ file: path.slice(root.length + 1), tasks: fresh })
    }
    return list
  }

  /** The lower-case titles of the to-dos in `project`. */
  const titlesOf = (todos: readonly Todo[], project: string): Set<string> =>
    new Set(todos.filter((t) => t.project?.toLowerCase() === project.toLowerCase()).map((t) => t.title.trim().toLowerCase()))

  /** Whether `path` is a file directly in `dir`. */
  const inDir = (path: string, dir: string): boolean => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/')
  const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

  /** Whether a checkout is its repo's main one, as last read for the poll: it asks every few seconds, and the answer does not change. */
  const primaries = new Map<string, { primary: boolean; at: number }>()
  const PRIMARY_MS = 60_000
  const primaryOf = async (path: string, cached: boolean): Promise<boolean> => {
    const held = primaries.get(path)
    if (cached && held && Date.now() - held.at < PRIMARY_MS) return held.primary
    const primary = await isMainCheckout(path)
    if (primaries.size >= 200 && !primaries.has(path)) primaries.delete(primaries.keys().next().value!)
    primaries.set(path, { primary, at: Date.now() })
    return primary
  }

  /** Local checkouts of the repos open in Orca; a repo's main checkout is marked. */
  const checkouts = async (cached = false): Promise<Checkout[]> => {
    const { workspaces } = await host('list workspaces', orca.host.call('workspace.list'))
    const local = workspaces.filter((w) => w.project && (w.hostId === null || w.hostId === 'local'))
    return Promise.all(local.map(async (w) => ({ project: w.project!, path: w.path, branch: w.branch, primary: await primaryOf(w.path, cached) })))
  }

  let migrated = false
  /** Once: users of the old `storage.mode` files setting, or with files written, get each mapped project connected to its old folder, `LEGACY_TODO_DIR`. */
  const migrate = async (): Promise<void> => {
    if (migrated) return
    if ((await orca.storage.get(MIGRATED_KEY)) !== true) {
      const synced = await loadSynced()
      if ((await orca.settings.get('storage.mode')) === 'files' || Object.keys(synced).length > 0) {
        await orca.storage.set(PROJECTS_KEY, migrateToFolders(await loadProjects(), synced, await checkouts()))
        scheduleFiles()
      }
      await orca.storage.set(MIGRATED_KEY, true)
    }
    migrated = true
  }

  /** Drops a project's file records and folder status; its files stay. */
  const forget = async (key: string): Promise<void> => {
    await writeMap(orca.storage, FILES_KEY, dropSynced(await loadSynced(), key))
    const status = await loadStatus()
    if (!Object.hasOwn(status, key)) return
    delete status[key]
    await orca.storage.set(FOLDER_STATUS_KEY, status)
  }

  /** A renamed project keeps its file records and folder status. */
  const renameRecords = async (from: string, to: string): Promise<void> => {
    await writeMap(orca.storage, FILES_KEY, renameSynced(await loadSynced(), from, to))
    const status = await loadStatus()
    if (!Object.hasOwn(status, from)) return
    status[to] = status[from]
    delete status[from]
    await orca.storage.set(FOLDER_STATUS_KEY, status)
  }

  type Problems = FolderStatus['problems']
  /** A list file as read: its project, text and items. */
  type ListRead = { project: string; text: string; items: ListItem[] }

  /** Each file's stamp as Dandori last read or wrote it, by absolute path: another stamp is an outside change. */
  const known = new Map<string, string>()
  /** Connected folders the poller last found missing. */
  const away = new Set<string>()
  /** Outside changes the poller saw, by path: their stamp (`gone` when the file vanished) and when it first saw it. */
  const settling = new Map<string, { sig: string; at: number }>()
  /** To-dos whose next write goes over a change outside: the person chose their own edit. */
  const forced = new Set<string>()

  /** How a folder's status begins the problem of a file whose write failed. */
  const NOT_WRITTEN = 'could not be written'
  /** Files whose write failed, with the error's code: logged once while they stay so. */
  const blocked = new Map<string, string>()
  /** Lists an address could not be written into: only reading them again writes it. */
  const unaddressed = new Set<string>()
  /** A write failed since the last pass planned its retry. */
  let writeFailures = false
  /** When the poller tries the failed writes again, and the wait that was. */
  let retryAt: number | null = null
  let retryDelay = 0
  const writeFailed = (path: string, what: string, error: unknown): void => {
    // Not by the message: it names the temp file, another each time.
    const code = (error as { code?: string } | null)?.code ?? message(error)
    if (blocked.get(path) !== code) orca.log(`${what}: ${message(error)}`)
    blocked.set(path, code)
    writeFailures = true
  }
  const backOff = (): void => {
    retryDelay = Math.min(retryDelay ? retryDelay * 2 : writeRetry.ms, writeRetry.maxMs)
    retryAt = Date.now() + retryDelay
  }

  /** Writes `path` as Dandori; the poller skips this write unless the file held an outside change not read yet. */
  const writeOwn = async (path: string, text: string): Promise<void> => {
    const before = (await fileStamp(path))?.sig
    await writeAtomic(path, text)
    blocked.delete(path)
    if (before !== known.get(path)) return
    const after = await fileStamp(path)
    if (after) known.set(path, after.sig)
  }

  const loadConflicts = async (): Promise<Record<string, Conflict>> => parseConflicts(await orca.storage.get(CONFLICTS_KEY))

  /** The edit a changed file kept from being written, as a file holds it, with the fields it changed; `prev`: the conflict already kept for it. */
  const conflictOf = (w: FileWrite, prev: Conflict | undefined): Conflict => {
    const { id, ref, title, status, priority, tags, links, description, notes, createdAt, updatedAt, doneAt, parent, wait, doneBy, due, repeat } = w.todo
    const optional = { ...(wait ? { wait } : {}), ...(doneBy ? { doneBy } : {}), ...(due ? { due } : {}), ...(repeat ? { repeat } : {}) }
    const mine: FileTodo = { id, ref, title, status, priority, tags, links, description, notes, createdAt, updatedAt, doneAt, parent, ...optional, ...(w.record.extra ? { extra: w.record.extra } : {}) }
    // Not known (edited before a restart, or a conflict kept without them): every field.
    const mineFields = edited.get(id)
    const fields = !mineFields || (prev && !prev.fields) ? undefined : [...new Set([...(prev?.fields ?? []), ...mineFields.keys()])]
    return { file: w.path, mine, at: prev?.at ?? Date.now(), ...(fields ? { fields } : {}) }
  }

  /** A to-do as its list item holds it; `extra`: its `key:value` tokens. A `created:` token stays as the line has it. */
  const listTodo = (todo: Todo & { parent: string | null }, extra: string | undefined): ListTodo => ({
    ref: todo.ref,
    title: todo.title,
    status: todo.status,
    priority: todo.priority,
    tags: todo.tags,
    links: todo.links,
    extra: extra ?? '',
    description: todo.description,
    notes: todo.notes,
    done: todo.status === 'done' && todo.doneAt ? new Date(dayOf(todo.doneAt)).toISOString().slice(0, 10) : null,
    created: undefined,
    parent: todo.parent
  })

  /** A read's note about a file (a copy saved, a to-do brought back) as a warning of its folder. */
  const keptProblem = (k: { file: string; note: string }): Problems[number] => {
    const at = splitListPath(k.file)
    return { file: baseName(at?.file ?? k.file), error: at ? `${at.key}: ${k.note}` : k.note, level: 'warning' }
  }

  /** After `file` went from `before` to `after`: records of its items whose lines were current take the new ones; one changed outside keeps the old, so a write to it still waits for a read. */
  const relines = (records: Synced, file: string, before: string, after: string): void => {
    for (const [path, rec] of Object.entries(records)) {
      const at = splitListPath(path)
      if (at?.file !== file || !sameLines(rec.lines, itemHash(before, at.key))) continue
      const lines = itemHash(after, at.key)
      if (lines !== null) records[path] = { ...rec, lines }
    }
  }

  /**
   * `synced` with renamed files' records moved along, so a renamed file is not written again under its old name. A
   * folder is read only when a file to write or delete in it is gone or no longer holds its to-do's id.
   */
  const followed = async (synced: Synced, paths: readonly string[]): Promise<Synced> => {
    const dirs = new Set<string>()
    for (const path of paths) {
      const rec = synced[path]
      // A list item is no file of its own: nothing to follow.
      if (!rec || rec.left || splitListPath(path)) continue
      const text = await readText(path).catch(() => undefined)
      if (text !== undefined && !text?.includes(rec.id)) dirs.add(path.slice(0, path.lastIndexOf('/')))
    }
    const files: { path: string; text: string }[] = []
    for (const dir of dirs) {
      for (const name of (await listFolder(dir).catch(() => null)) ?? []) {
        const text = isSkippedFile(name) ? null : await readText(`${dir}/${name}`).catch(() => null)
        if (text !== null) files.push({ path: `${dir}/${name}`, text })
      }
    }
    return followRenames(synced, files)
  }

  /**
   * Patches one list file with its items' writes and removals in a single write. An item changed outside since it was
   * read is read first by `writeFiles`; one gone from the file is never recreated, and one that changed again since
   * that read is a conflict and waits for the next read (unless forced); so do all when the file is gone or no longer
   * a list. Records go into `next`, conflicts into `conflicts`, the text written into `wrote`; returns the items
   * written.
   */
  const writeList = async (
    file: string,
    writes: readonly FileWrite[],
    removes: readonly string[],
    synced: Synced,
    next: Synced,
    conflicts: Record<string, Conflict>,
    wrote: Map<string, string>
  ): Promise<number> => {
    const text = await readText(file)
    // A list that does not read as a whole is not written: an edit added to it would be a second line of its item.
    if (text === null || !isListFile(text) || unclosed(text)) return 0
    const changes: ListChange[] = []
    const done: { id: string; from: string; key: string; record: SyncRecord }[] = []
    for (const w of writes) {
      const { key } = splitListPath(w.path)!
      const todo = listTodo(w.todo, w.record.extra)
      const rec = synced[w.path]
      if (rec?.id === w.todo.id) {
        const lines = itemHash(text, key)
        if (lines === null) {
          // Gone from the list with an edit in Dandori not written yet: added again, as a deleted file is written
          // again. Not when its line is there and does not read.
          if (!edited.has(w.todo.id) || parseList(text).errors.some((e) => e.ref === key)) continue
          changes.push({ kind: 'add', todo })
        } else if (rec.lines !== undefined && !sameLines(rec.lines, lines) && !forced.has(w.todo.id)) {
          conflicts[w.todo.id] = conflictOf(w, conflicts[w.todo.id])
          continue
        } else changes.push({ kind: 'set', key, todo })
      } else changes.push({ kind: 'add', todo })
      done.push({ id: w.todo.id, from: w.path, key: todo.ref, record: w.record })
    }
    /** Items edited outside since Dandori last saw them: they stay, as a changed file does. */
    const stay = new Set<string>()
    for (const path of removes) {
      const { key } = splitListPath(path)!
      const lines = itemHash(text, key)
      if (lines === null) continue
      if (sameLines(synced[path]?.lines, lines)) changes.push({ kind: 'remove', key })
      else stay.add(path)
    }
    if (changes.length) {
      const patched = patchList(text, changes)
      await writeOwn(file, patched)
      wrote.set(file, patched)
      relines(next, file, text, patched)
      for (const d of done) {
        edited.delete(d.id)
        delete next[d.from]
        const lines = itemHash(patched, d.key)
        next[listPath(file, d.key)] = lines === null ? d.record : { ...d.record, lines }
      }
    }
    for (const path of removes) {
      if (stay.has(path)) next[path] = { ...next[path], left: true }
      else delete next[path]
    }
    return done.length
  }

  /** The problems of the list `file` (absolute) holding `text`, as a read reports them: its lines', then its items' (a parent not found is a warning). */
  const listProblems = (file: string, text: string, todos: readonly Todo[]): Problems => {
    const { items, errors } = parseList(text)
    const problems: Problems = errors.map((e) => ({ file, error: e.error, level: e.level, line: e.line, ...(e.ref ? { ref: e.ref } : {}) }))
    for (const item of items) {
      const at = { line: item.start + 1, ...(item.ref ? { ref: item.ref } : {}) }
      const parsed = parseTodoFile(listItemFile(item), baseName(listPath(file, item.key)))
      if (typeof parsed === 'string') {
        problems.push({ file, error: parsed, level: 'error', ...at })
        continue
      }
      if (!item.parent) continue
      const parent = todos.find((t) => t.ref === item.parent)
      const self = item.ref ? todos.find((t) => t.ref === item.ref) : undefined
      const problem = parent && self ? parentProblem(todos, self.id, parent.id) : null
      if (!parent) problems.push({ file, error: `parent ${item.parent} not found`, level: 'warning', ...at })
      else if (problem) problems.push({ file, error: `parent ${item.parent}: ${problem}`, level: 'error', ...at })
    }
    return problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
  }

  /** `problems` (files relative) with the list `file`'s replaced by those of `text`, which Dandori just wrote into it. */
  const withListProblems = (problems: Problems, file: string, text: string, todos: readonly Todo[]): Problems => [
    ...problems.filter((p) => p.file !== baseName(file)),
    ...listProblems(file, text, todos).map((p) => ({ ...p, file: baseName(file) }))
  ]

  /** The fields Dandori edited that the file changed too, to another value: the file wins for those and the conflict names them. */
  const clashFields = (mine: FileTodoView, file: FileTodoView, values: ReadonlyMap<EditField, unknown>): EditField[] =>
    [...values].flatMap(([f, base]) => {
      const [a, b] = [mine[f], file[f]]
      if (sameValue(a, b)) return []
      return base === UNKNOWN || !sameValue(b, base) ? [f] : []
    })

  /** `file` with Dandori's un-written edits over it, except the fields it changed too (a conflict); every field when the edit is not known. */
  const reapplyEdits = (todos: readonly Todo[], file: Todo, mine: FileTodoView, now: number): { todo: Todo; clash: EditField[] } => {
    const values: ReadonlyMap<EditField, unknown> = edited.get(mine.id) ?? new Map(EDIT_FIELDS.map((f): [EditField, unknown] => [f, UNKNOWN]))
    const clash = clashFields(mine, fileView(todos, file), values)
    const keep = [...values.keys()].filter((f) => !clash.includes(f))
    const applied = applyMine(file, mine, now, keep, todos)
    return { todo: keep.includes('parent') ? { ...applied, parentId: mine.parentId } : applied, clash }
  }

  /** Once the merged to-do is stored: the edits its file (`file`) does not hold yet stay noted, until a write lands them. A clash's are in its conflict. */
  const settle = (id: string, mine: FileTodoView, file: FileTodoView, clash: readonly EditField[]): void => {
    const values = edited.get(id)
    if (!values) return
    for (const f of values.keys()) if (clash.includes(f) || sameValue(mine[f], file[f])) values.delete(f)
    if (!values.size) edited.delete(id)
  }

  /** Whether a clean merge drops the older conflict `old`: only when this edit is of one of its fields (or it names none). A read run again after a failure is not. */
  const supersedes = (id: string, old: Conflict | undefined): boolean => !old?.fields || [...(edited.get(id)?.keys() ?? [])].some((f) => old.fields!.includes(f))

  /** Combines a new field clash with an older unresolved conflict on the same to-do so an auto-reload never wipes out the earlier conflicting edit. */
  const mergeConflict = (prev: Conflict | undefined, file: string, mine: FileTodo, clash: readonly EditField[], now: number): Conflict => {
    if (!prev) return { file, mine, at: now, fields: [...clash] }
    const prevFields: readonly (keyof FileTodo)[] = prev.fields ?? EDIT_FIELDS
    const nextMine: FileTodo = { ...mine }
    const kept: (keyof FileTodo)[] = []
    for (const f of prevFields) {
      if (clash.includes(f as EditField)) continue
      if ((editedAt.get(mine.id)?.get(f as EditField) ?? 0) > prev.mine.updatedAt) continue
      ;(nextMine as Record<string, unknown>)[f] = (prev.mine as Record<string, unknown>)[f]
      if (f === 'status') nextMine.doneAt = prev.mine.doneAt
      kept.push(f)
    }
    const fields = !prev.fields ? undefined : [...new Set([...kept, ...clash])]
    return { file, mine: nextMine, at: prev.at, ...(fields ? { fields } : {}) }
  }

  /**
   * Stores what a read made of the list `before`, each to-do the files changed given back the fields edited in Dandori
   * that its file did not change too: the file wins only where both changed the same field, with a conflict. All in one
   * save, so no failure leaves a stored to-do without its edit. `records`: the files read, by path.
   */
  const saveRead = async (before: readonly Todo[], read: Todo[], records: Synced): Promise<Todo[]> => {
    const was = new Map(before.map((t) => [t.id, t]))
    // New to-dos' records go first, so a worker killed before their files get the ids finds these again instead of
    // making a second of each. `ignored`: until then no write deletes a file whose to-do did not get stored.
    // A `gone:` record is of no file, and its to-do may be deleted: it waits for the write of the whole read.
    const fresh = Object.entries(records).filter(([path, rec]) => !isGone(path) && !was.has(rec.id))
    if (fresh.length) {
      await writeMap(orca.storage, FILES_KEY, { ...(await loadSynced()), ...Object.fromEntries(fresh.map(([path, rec]) => [path, { ...rec, ignored: true, unstored: true }])) })
    }
    // With addresses, as they will be stored: a parent is compared by its address.
    const named = withRefs(read, await loadRefs()).todos
    const changed = named.filter((t) => {
      const prev = was.get(t.id)
      return prev !== undefined && edited.has(t.id) && changedFields(prev, t).length > 0
    })
    if (!changed.length) return save(read, undefined, undefined, records)
    const now = Date.now()
    const stored = await loadConflicts()
    const conflicts = { ...stored }
    const reapplied = new Map<string, Todo>()
    const settled: (() => void)[] = []
    for (const t of changed) {
      const prev = was.get(t.id)
      if (!prev) continue
      const mine = fileView(named, prev)
      const inFile = fileView(named, t)
      const { todo, clash } = reapplyEdits(named, t, mine, now)
      reapplied.set(t.id, todo)
      settled.push(() => settle(t.id, mine, inFile, clash))
      const file = Object.keys(records).find((p) => !isGone(p) && records[p].id === t.id)
      if (!file) continue
      if (clash.length) conflicts[t.id] = mergeConflict(conflicts[t.id], file, mine, clash, now)
      else if (supersedes(t.id, conflicts[t.id])) delete conflicts[t.id]
    }
    // Stored first: nothing after this may lose an edit the file's version replaces.
    if (JSON.stringify(conflicts) !== JSON.stringify(stored)) await orca.storage.set(CONFLICTS_KEY, conflicts)
    const todos = await save(named.map((t) => reapplied.get(t.id) ?? t), undefined, undefined, records)
    for (const done of settled) done()
    return todos
  }

  /**
   * Writes changed files and deletes stale ones, then each connected folder's status. A file changed outside since
   * Dandori read it is read first, the file winning, then only the fields edited in Dandori that the file did not change
   * too are applied: one changed on both sides keeps the file's value and is a conflict. A file Dandori synced that is
   * missing is never recreated; the next read decides. A to-do without a file is written as before. A file that does
   * not parse is never overwritten. List items are patched into their list, one write per list; a to-do without a file
   * goes into its folder's list file when it has one. Conflicts of deleted to-dos are dropped. `read`: problems a read
   * just found, by lower-case project (else the last ones stay); `only`: one project; `notes`: takes the warnings
   * about copies saved in this pass, by project. Returns the files and items written.
   */
  const writeFiles = async (
    todos: readonly Todo[],
    stored: Synced,
    map: Folders,
    read: ReadonlyMap<string, Problems> = new Map(),
    only?: string,
    notes: Map<string, Problems> = new Map()
  ): Promise<number> => {
    const live = new Set<string>()
    const taken = new Set<string>()
    const gone = new Set<string>()
    /** Projects whose folder links outside its repo. */
    const linkedOut = new Set<string>()
    const listed = new Map<string, string[]>()
    for (const [key, folder] of map) {
      if (only !== undefined && key !== only) continue
      try {
        if (await ctx.projects.outsideRepo(folder)) {
          linkedOut.add(key)
          continue
        }
        // Every name, `.dandoriignore`d ones too: a new file must not take one's place.
        const names = await listMarkdown(folder.dir)
        // A folder that held synced files and is gone pauses writes; a new one is created on its first write.
        if (names === null && Object.entries(stored).some(([path, rec]) => !rec.left && rec.project === key && inDir(path, folder.dir))) gone.add(key)
        else live.add(key)
        for (const name of names ?? []) taken.add(`${folder.dir}/${name}`)
        listed.set(key, names ?? [])
      } catch (error) {
        orca.log(`Could not list ${folder.dir}: ${message(error)}`)
      }
    }
    // Read only when a to-do has no file yet: the list file it goes into.
    const lists = new Map<string, string>()
    /** Every file of those folders that is a list. */
    const listFiles = new Set<string>()
    const recordedPath = pathIndex(stored)
    for (const key of live) {
      const folder = map.get(key)!
      if (!todos.some((t) => t.ref && t.project?.toLowerCase() === key && !recordedPath(t.id, folder.dir))) continue
      const names = (listed.get(key) ?? []).filter((name) => !isSkippedFile(name))
      const texts = await inBatches(names, (name) => readText(`${folder.dir}/${name}`).catch(() => null))
      const found = names.filter((_, i) => texts[i] !== null && isListFile(texts[i]!))
      for (const name of found) listFiles.add(`${folder.dir}/${name}`)
      const pick = pickList(found)
      if (pick) lists.set(folder.dir, `${folder.dir}/${pick}`)
    }
    const folders = new Map([...map].filter(([key]) => live.has(key)))
    const first = planWrites(todos, folders, stored, taken, lists, listFiles)
    const synced = await followed(stored, [...first.write.map((w) => w.path), ...first.remove])
    const plan = synced === stored ? first : planWrites(todos, folders, synced, taken, lists, listFiles)
    /** The records as Dandori last read or wrote them, then as the reads below found them. */
    let base: Synced = { ...synced }
    let next: Synced = { ...synced }
    const refused = new Map<string, Problems>()
    const storedConflicts = await loadConflicts()
    const conflicts = { ...storedConflicts }
    let written = 0
    /** To-do files written: what a read found wrong with them is mended. */
    const mended = new Set<string>()
    /** Files not written and not read just now (left, or held by another to-do's text): Refresh reads them first. */
    const unread = new Map<string, string[]>()
    let current = [...todos]
    /** Writes whose file or item changed outside: read first, then only the fields edited in Dandori re-applied. */
    const prepared = new Map<string, FileWrite>()
    /** Paths to read again: their file's text, with the project it belongs to. */
    const reads: { path: string; project: string; text: string }[] = []
    const texts = new Map<string, string | null>()
    for (const w of plan.write) {
      if (forced.has(w.todo.id) || base[w.path]?.id !== w.todo.id) continue
      const at = splitListPath(w.path)
      try {
        const file = at?.file ?? w.path
        if (!texts.has(file)) texts.set(file, await readText(file))
        const text = texts.get(file) ?? null
        if (text === null) continue
        const rec = base[w.path]
        if (at) {
          const item = isListFile(text) ? parseList(text).items.find((i) => i.key === at.key) : undefined
          const lines = item ? itemHash(text, at.key) : null
          // A line gone or unchanged: the write patches it as it is. Without item hashes it is read.
          if (!item || lines === null || sameLines(rec.lines, lines)) continue
          const itemText = listItemFile(item)
          // Too big to store: not read, so it does not fail the save of all; `writeList` sees it changed and leaves it.
          const parsed = parseTodoFile(itemText, baseName(w.path))
          if (typeof parsed !== 'string' && !fitsItem(parsed as unknown as JsonValue)) continue
          reads.push({ path: w.path, project: rec.project, text: itemText })
        } else {
          // A file left behind waits for Refresh to read its edit; a freed one (its text saved) is written over.
          if (rec.left || rec.hash === '' || unchangedFile(w.path, text, rec)) continue
          const parsed = parseTodoFile(text, baseName(w.path))
          if (typeof parsed === 'string' || (parsed.id && parsed.id !== w.todo.id) || !fitsItem(parsed as unknown as JsonValue)) continue
          const hash = fileHash(parsed)
          if (hash === fileHash(w.todo) || hash === rec.hash) {
            // Only its formatting or the lines Dandori does not know changed: those are kept.
            const extra = withoutSetKeys(parsed.extra, w.todo)
            const { extra: _old, ...record } = w.record
            const out = serializeTodo({ ...w.todo, extra })
            prepared.set(w.path, {
              ...w,
              text: out,
              record: { ...record, raw: textHash(out.replace(/\r\n/g, '\n')), ...(extra ? { extra } : {}) }
            })
            continue
          }
          reads.push({ path: w.path, project: rec.project, text })
        }
      } catch (error) {
        orca.log(`Could not read ${w.path}: ${message(error)}`)
      }
    }
    if (reads.length) {
      const now = Date.now()
      // The file wins: it changed outside since Dandori read it, whatever its `updated` says.
      const merged = mergeFiles(current, reads, [], base, now, newId, new Set(), new Set(), new Set(), new Set(reads.map((r) => r.path)))
      base = merged.synced
      // A list item's lines are as its list has them now.
      for (const read of reads) {
        const at = splitListPath(read.path)
        const text = at ? texts.get(at.file) : undefined
        const lines = at && text ? itemHash(text, at.key) : null
        // A line that did not read keeps its old hash, so it is not taken for read and written over.
        if (at && lines !== null && typeof parseTodoFile(read.text, baseName(read.path)) !== 'string') base[read.path] = { ...base[read.path], lines }
      }
      next = { ...base }
      const readAt = new Map(reads.map((r) => [r.path, r]))
      /** Each read to-do as Dandori's edits leave it, with the fields the file changed too (a conflict). */
      const ready = new Map<string, { w: FileWrite; todo: Todo; clash: EditField[] }>()
      const settled: (() => void)[] = []
      for (const w of plan.write) {
        if (!readAt.has(w.path)) continue
        const rec = base[w.path]
        const local = merged.todos.find((t) => t.id === rec?.id)
        if (!rec || !local) continue
        const inFile = fileView(merged.todos, local)
        const { todo, clash } = reapplyEdits(merged.todos, local, w.todo, now)
        ready.set(local.id, { w, todo, clash })
        settled.push(() => settle(local.id, w.todo, inFile, clash))
        if (clash.length) conflicts[local.id] = mergeConflict(conflicts[local.id], w.path, w.todo, clash, now)
        else if (supersedes(local.id, conflicts[local.id])) delete conflicts[local.id]
      }
      // Stored first: nothing after this may lose an edit the file's version replaces.
      if (JSON.stringify(conflicts) !== JSON.stringify(storedConflicts)) await orca.storage.set(CONFLICTS_KEY, conflicts)
      // Where both changed the same field, Dandori's version is also saved beside the file, before anything is written.
      const clashed = new Set([...ready.values()].filter((r) => r.clash.length).map((r) => r.w.path))
      for (const copy of merged.copies) {
        if (!clashed.has(copy.from)) continue
        try {
          const saved = await saveBeside(copy.path, copy.text)
          const r = [...ready.values()].find((x) => x.w.path === copy.from)!
          const error = `${r.w.todo.ref} changed in Dandori and in this file; the file's ${r.clash.join(', ')} stays, and Dandori's version is saved in ${baseName(saved)}`
          const key = base[copy.from]?.project
          if (key) notes.set(key, [...(notes.get(key) ?? []), keptProblem({ file: copy.from, note: error })])
        } catch (error) {
          orca.log(`Could not save a copy beside ${copy.from}: ${message(error)}`)
        }
      }
      // Stored before the write, so the next pass sees the to-do and its file agree.
      current = await save(merged.todos.map((t) => ready.get(t.id)?.todo ?? t))
      // Only now: a failed save leaves every edit noted.
      for (const done of settled) done()
      for (const todo of current) {
        const r = ready.get(todo.id)
        if (!r) continue
        const view: FileTodoView = fileView(current, todo)
        const file = viewAt(r.w.path, view)
        // Written now, so no `kept`; a list item's `lines` are set by the patch.
        const { kept: _kept, lines: _lines, left: _left, moved: _moved, raw: _raw, extra: old, fields: held, ...rest } = base[r.w.path]
        const list = splitListPath(r.w.path) !== null
        const words = list ? lineWords(old, held, view) : undefined
        const extra = words ? words.extra : withoutSetKeys(old, view)
        const text = list ? '' : serializeTodo({ ...file, extra })
        const raw = texts.get(r.w.path)
        prepared.set(r.w.path, {
          path: r.w.path,
          todo: view,
          text,
          record: {
            ...rest,
            id: view.id,
            hash: fileHash(file),
            ...(extra ? { extra } : {}),
            ...(words?.fields ? { fields: words.fields } : {}),
            ...(list ? {} : { raw: textHash((text || raw || '').replace(/\r\n/g, '\n')) })
          }
        })
      }
    }
    /** List items to write and remove, by list file. */
    const items = new Map<string, { writes: FileWrite[]; removes: string[] }>()
    const itemsOf = (file: string): { writes: FileWrite[]; removes: string[] } => {
      const group = items.get(file) ?? { writes: [], removes: [] }
      items.set(file, group)
      return group
    }
    for (const planned of plan.write) {
      const done = prepared.get(planned.path)
      const w = done ?? planned
      const at = splitListPath(w.path)
      if (at) {
        itemsOf(at.file).writes.push(w)
        continue
      }
      try {
        if (!done) {
          const existing = await readText(w.path)
          const rec = base[w.path]
          // Moved back over the file it left with an edit in it: Refresh reads that edit first.
          if (rec?.left && existing !== null && !unchangedFile(w.path, existing, rec)) continue
          const refusal = writeRefusal(existing, w.todo, rec, w.path)
          if (refusal && !(refusal === 'changed' && forced.has(w.todo.id))) {
            const parsed = existing === null ? null : parseTodoFile(existing, baseName(w.path))
            if (typeof parsed === 'string') {
              refused.set(w.record.project, [...(refused.get(w.record.project) ?? []), { file: baseName(w.path), error: parsed, level: 'error' }])
            } else unread.set(w.record.project, [...(unread.get(w.record.project) ?? []), baseName(w.path)])
            continue
          }
        }
        await writeOwn(w.path, w.text)
        edited.delete(w.todo.id)
        editedAt.delete(w.todo.id)
        next[w.path] = w.record
        mended.add(w.path)
        written++
      } catch (error) {
        writeFailed(w.path, `Could not write ${w.path}`, error)
      }
    }
    for (const path of plan.remove) {
      const at = splitListPath(path)
      if (at) {
        itemsOf(at.file).removes.push(path)
        continue
      }
      try {
        const existing = await readText(path)
        // Edited outside since Dandori last saw it: the file stays, and its record says why.
        if (existing !== null && !unchangedFile(path, existing, synced[path])) {
          next[path] = { ...synced[path], left: true }
          continue
        }
        await removeFile(path)
        blocked.delete(path)
        known.delete(path)
        delete next[path]
      } catch (error) {
        writeFailed(path, `Could not delete ${path}`, error)
      }
    }
    /** List files written, with the text written: their problems are taken again from it. */
    const wrote = new Map<string, string>()
    for (const [file, group] of items) {
      try {
        written += await writeList(file, group.writes, group.removes, base, next, conflicts, wrote)
      } catch (error) {
        writeFailed(file, `Could not write ${file}`, error)
      }
    }
    // Only a clean pass over every folder says nothing is blocked any more.
    if (writeFailures) backOff()
    else if (only === undefined && !unaddressed.size) {
      retryAt = null
      retryDelay = 0
      blocked.clear()
    }
    writeFailures = false
    next = retire(next, base, plan.remove, current)
    await writeMap(orca.storage, FILES_KEY, next)
    for (const id of Object.keys(conflicts)) if (!current.some((t) => t.id === id)) delete conflicts[id]
    if (JSON.stringify(conflicts) !== JSON.stringify(storedConflicts)) await orca.storage.set(CONFLICTS_KEY, conflicts)
    for (const id of edited.keys()) if (!current.some((t) => t.id === id)) edited.delete(id)

    // A to-do back on the file it left with an edit in it: that file is not written until Refresh reads the edit.
    const projectOf = new Map(todos.map((t) => [t.id, t.project?.toLowerCase()]))
    for (const [path, rec] of Object.entries(next)) {
      const folder = map.get(rec.project)
      // A held file is not its to-do's file: Refresh reads it only once it is newer.
      if (splitListPath(path) || !rec.left || isHeld(rec) || !folder || !inDir(path, folder.dir) || projectOf.get(rec.id) !== rec.project) continue
      const existing = await readText(path).catch(() => null)
      if (existing !== null && !unchangedFile(path, existing, rec)) unread.set(rec.project, [...(unread.get(rec.project) ?? []), baseName(path)])
    }

    const before = await loadStatus()
    const imported = await loadImported()
    // No prototype: a project named `__proto__` is a key here, not the object's prototype.
    const status: FolderStatuses = Object.create(null)
    const at = Date.now()
    for (const p of await loadProjects()) {
      if (!isConnected(p)) continue
      const key = p.name.toLowerCase()
      const prev = Object.hasOwn(before, key) ? before[key] : undefined
      if (only !== undefined && key !== only) {
        if (prev) status[key] = prev
        continue
      }
      const folder = map.get(key)
      const outside = linkedOut.has(key)
      // Problems of failed writes and of the link are said again below, while they hold.
      let problems = (read.get(key) ?? prev?.problems ?? []).filter((q) => !q.error.startsWith(NOT_WRITTEN) && q.error !== ctx.projects.OUTSIDE)
      // A parent or blocker that cannot be is about the other to-dos: writing the file does not mend it. A warning tells of a saved copy.
      if (folder) problems = problems.filter((q) => q.level !== 'error' || /^(parent|blocked_by) /.test(q.error) || !mended.has(`${folder.dir}/${q.file}`))
      for (const r of refused.get(key) ?? []) if (!problems.some((q) => q.file === r.file)) problems.push(r)
      for (const [file, text] of wrote) if (folder && inDir(file, folder.dir)) problems = withListProblems(problems, file, text, current)
      problems.push(...(notes.get(key) ?? []))
      for (const [path, code] of blocked) {
        if (folder && inDir(path, folder.dir)) problems.push({ file: baseName(path), error: `${NOT_WRITTEN} (${code}); trying again`, level: 'error' })
      }
      if (outside) problems = [{ file: p.folder, error: ctx.projects.OUTSIDE, level: 'error' }]
      const imports = folder && !outside ? await importsOf(folder, imported, titlesOf(current, p.name)).catch(() => []) : []
      status[key] = {
        state: !folder ? 'no-repo' : gone.has(key) ? 'no-folder' : 'ok',
        files: folder ? Object.entries(next).filter(([path, rec]) => rec.project === key && inDir(path, folder.dir)).length : (prev?.files ?? 0),
        problems,
        ...(imports.length ? { imports } : {}),
        ...(unread.has(key) ? { unread: unread.get(key) } : {}),
        at
      }
    }
    await orca.storage.set(FOLDER_STATUS_KEY, status)
    return written
  }

  /**
   * Writes the address Dandori gave each list item read without one into its line (the only write to a list without an
   * edit) and keys its record by it. A list changed since it was read waits for the next read. True when any changed.
   */
  const addressLists = async (lists: Map<string, ListRead>, todos: readonly Todo[], synced: Synced): Promise<boolean> => {
    let changed = false
    for (const [file, list] of lists) {
      const changes = list.items.flatMap((item) => {
        const rec = item.ref ? undefined : synced[listPath(file, item.key)]
        const ref = rec && todos.find((t) => t.id === rec.id)?.ref
        return ref ? [{ kind: 'address' as const, key: item.key, ref }] : []
      })
      if (!changes.length) continue
      try {
        if ((await readText(file)) !== list.text) continue
        const text = patchList(list.text, changes)
        await writeOwn(file, text)
        for (const c of changes) {
          synced[listPath(file, c.ref)] = synced[listPath(file, c.key)]
          delete synced[listPath(file, c.key)]
        }
        lists.set(file, { ...list, text, items: parseList(text).items })
        changed = true
      } catch (error) {
        writeFailed(file, `Could not write the addresses into ${file}`, error)
        unaddressed.add(file)
      }
    }
    return changed
  }

  /**
   * Reads the connected folders in `map` (or `only` one) into the list, the files winning where they changed, then
   * writes back; `created`: files Dandori just wrote. A list file's items are read as files at `listPath`; those without an
   * address get theirs written in, then the lists are read again so sub-issues find their parents. A to-do whose address
   * is on a list line that does not read stays as it was; so do all of a list that does not read as a whole, or that is
   * no longer a list.
   */
  const readFolders = async (map: Folders, only?: string, created?: ReadonlySet<string>): Promise<{ summary: RefreshSummary; written: number }> => {
    const plain: { path: string; project: string; text: string }[] = []
    const lists = new Map<string, ListRead>()
    const before = await loadSynced()
    /** Files read as lists before: they hold item records. */
    const wereLists = new Set(Object.keys(before).flatMap((path) => splitListPath(path)?.file ?? []))
    /** List files whose missing items all stay. */
    const held = new Set<string>()
    /** Items whose address is on a line that does not read: they stay. */
    const protect = new Set<string>()
    /** Files `.dandoriignore` names: not read, and their to-dos stay. */
    const ignored = new Set<string>()
    const dirs: string[] = []
    const errors: RefreshSummary['errors'] = []
    /** Problems of files that are not read as lists, and of lists' lines; `file` absolute until the status takes them. */
    const problems: Problems = []
    /** The repo config's problems, already relative to the repo. */
    const configProblems = new Map<string, Problems>()
    let refs = await loadRefs()
    let refsChanged = false
    for (const [key, folder] of map) {
      if (only !== undefined && key !== only) continue
      const root = folder.root.replace(/[\\/]+$/, '')
      // An unreadable config is skipped this round, never read past to the old one.
      const found = await ctx.projects.readConfig(root).catch((error: { file: string }) => {
        configProblems.set(key, [{ file: error.file, error: 'cannot be read', level: 'error' }])
        return null
      })
      if (found !== null) {
        const config = parseConfig(found.text, found.file)
        if ('error' in config) configProblems.set(key, [{ file: found.file, error: config.error, level: 'error' }])
        else if (config.prefix) {
          const applied = setPrefix(refs, folder.name, config.prefix, (await loadProjects()).map((p) => p.name), await load())
          if ('error' in applied) configProblems.set(key, [{ file: found.file, error: applied.error, level: 'error' }])
          else if (applied !== refs) {
            refs = applied
            refsChanged = true
          }
        }
      }
      try {
        // Its status says so (`writeFiles`); not being in `dirs`, its to-dos stay.
        if (await ctx.projects.outsideRepo(folder)) continue
        const names = await listFolder(folder.dir)
        // A missing folder is skipped, never read as every file deleted.
        if (names === null) continue
        for (const name of (await listMarkdown(folder.dir)) ?? []) if (!names.includes(name)) ignored.add(`${folder.dir}/${name}`)
        const read = new Set<string>()
        const paths = names.filter((name) => !isSkippedFile(name)).map((name) => `${folder.dir}/${name}`)
        const loadedFiles = await inBatches(paths, async (path) => {
          let stamp: Awaited<ReturnType<typeof fileStamp>> | undefined
          try {
            // Stamped before reading: a change during the read shows as another stamp.
            stamp = await fileStamp(path)
            return { path, stamp, text: await readText(path) }
          } catch (error) {
            return { path, stamp, error }
          }
        })
        for (const file of loadedFiles) {
          const { path, stamp } = file
          if ('error' in file) {
            const error = file.error
            if ((error as { code?: string } | null)?.code === UNREADABLE) {
              // Nothing of it is written or deleted, and its to-dos stay, as an ignored file's do.
              read.add(path)
              if (stamp) known.set(path, stamp.sig)
              ignored.add(path)
              problems.push({ file: path, error: `cannot be read (${message(error)})`, level: 'error' })
            } else {
              // One file locked or denied: the others are read, and its to-dos stay.
              protect.add(path)
              held.add(path)
              problems.push({ file: path, error: `cannot be read (${message(error)})`, level: 'error' })
            }
            continue
          }
          const { text } = file
          if (text === null) continue
          read.add(path)
          if (stamp) known.set(path, stamp.sig)
          if (!isListFile(text) && wereLists.has(path)) {
            // Not read as one to-do: its items stay until it is a list again.
            held.add(path)
            problems.push({ file: path, error: 'no longer a list file', level: 'error', line: 1 })
            continue
          }
          if (!isListFile(text)) {
            plain.push({ path, project: folder.name, text })
            continue
          }
          const parsed = parseList(text)
          lists.set(path, { project: folder.name, text, items: parsed.items })
          for (const e of parsed.errors) {
            if (e.level === 'error') errors.push({ file: path, error: `line ${e.line}: ${e.error}` })
            if (e.level === 'error' && e.ref) protect.add(listPath(path, e.ref))
          }
          if (!parsed.items.length && parsed.errors.some((e) => e.level === 'error' && !e.ref)) held.add(path)
        }
        for (const path of known.keys()) if (inDir(path, folder.dir) && !read.has(path)) known.delete(path)
        dirs.push(folder.dir)
      } catch (error) {
        errors.push({ file: folder.dir, error: message(error) })
      }
    }
    if (refsChanged) await orca.storage.set(REFS_KEY, refs)
    /** Files and list items whose to-do is too big to store: not read, so one does not fail the save of all; their to-dos stay. */
    const tooBig = new Set<string>()
    const files = (): { path: string; project: string; text: string }[] =>
      [
        ...plain,
        ...[...lists].flatMap(([file, list]) => list.items.map((item) => ({ path: listPath(file, item.key), project: list.project, text: listItemFile(item) })))
      ].filter((f) => !tooBig.has(f.path))
    const now = Date.now()
    const loaded = await load()
    // A file changed outside while its to-do has an edit not yet written merges as before a write: the file first, then
    // the edited fields it did not change (below), so which of the read and the write comes first changes nothing.
    const pending = new Set(
      plain.flatMap((f) => {
        const rec = before[f.path]
        if (!rec || rec.left || !edited.has(rec.id) || unchangedFile(f.path, f.text, rec)) return []
        // Another to-do's text is not this one's edit: it is saved in a copy, as below.
        const parsed = parseTodoFile(f.text, baseName(f.path))
        return typeof parsed === 'string' || (parsed.id && parsed.id !== rec.id) ? [] : [f.path]
      })
    )
    let merged = mergeFiles(loaded, files(), dirs, before, now, newId, created, held, protect, pending, ignored)
    const big = new Set(merged.todos.filter((t) => !fitsItem(t as unknown as JsonValue)).map((t) => t.id))
    if (big.size) {
      const read = new Set(files().map((f) => f.path))
      for (const [path, rec] of Object.entries(merged.synced)) {
        if (!big.has(rec.id) || !read.has(path)) continue
        tooBig.add(path)
        protect.add(path)
        pending.delete(path)
      }
      merged = mergeFiles(loaded, files(), dirs, before, now, newId, created, held, protect, pending, ignored)
    }
    for (const path of pending) {
      const local = merged.todos.find((t) => t.id === before[path].id)
      const prev = loaded.find((t) => t.id === before[path].id)
      if (!local || !prev) continue
      const at = merged.copies.findIndex((c) => c.from === path)
      // No copy: nothing of Dandori's was replaced (a moved to-do's file is not read), and its note stays.
      if (at < 0) continue
      const { clash } = reapplyEdits(merged.todos, local, fileView(merged.todos, prev), now)
      const copy = baseName(merged.copies[at].path)
      const note = merged.summary.kept?.findIndex((k) => k.file === path && k.note.includes(copy)) ?? -1
      // Only a field changed on both sides loses Dandori's value: without one there is nothing to save or to say.
      if (!clash.length) {
        merged.copies.splice(at, 1)
        if (note >= 0) merged.summary.kept!.splice(note, 1)
      } else if (note >= 0) {
        merged.summary.kept![note].note = `${prev.ref} changed in Dandori and in this file; the file's ${clash.join(', ')} stays, and Dandori's version is saved in ${copy}`
      }
    }
    // Saved first: if a copy cannot be written, the refresh fails and no text is replaced.
    const saveCopies = async ({ copies, summary }: ReturnType<typeof mergeFiles>): Promise<NonNullable<RefreshSummary['kept']>> => {
      for (const copy of copies) {
        const saved = await saveBeside(copy.path, copy.text)
        if (saved === copy.path) continue
        for (const k of summary.kept ?? []) if (k.file === copy.from) k.note = k.note.replace(baseName(copy.path), baseName(saved))
      }
      return summary.kept ?? []
    }
    const kept = await saveCopies(merged)
    // The write below lands the edits this keeps.
    let todos = await saveRead(loaded, merged.todos, merged.synced)
    let synced = merged.synced
    let found = merged.summary.errors
    if (await addressLists(lists, todos, synced)) {
      const again = mergeFiles(todos, files(), dirs, synced, now, newId, created, held, protect, new Set(), ignored)
      for (const k of await saveCopies(again)) if (!kept.some((q) => q.file === k.file && q.note === k.note)) kept.push(k)
      todos = await saveRead(todos, again.todos, again.synced)
      synced = again.synced
      found = again.summary.errors
    }
    // Not read: the folders', list lines', and files that are no longer lists (the only problems so far).
    const notRead: RefreshSummary['errors'] = [...errors, ...problems.map((p) => ({ file: p.file, error: p.line === undefined ? p.error : `line ${p.line}: ${p.error}` }))]
    for (const [file, list] of lists) {
      for (const item of list.items) {
        const path = listPath(file, item.key)
        const lines = itemHash(list.text, item.key)
        // As before a write: a line that did not read keeps its old hash.
        if (synced[path] && !tooBig.has(path) && lines !== null && typeof parseTodoFile(listItemFile(item), baseName(path)) !== 'string') synced[path] = { ...synced[path], lines }
      }
      // From the text as it is now: with the addresses Dandori just wrote in.
      problems.push(...listProblems(file, list.text, todos))
    }
    // A list item's problem is its list's (above); a parent no to-do has is a warning there: the item reads without it.
    for (const e of found) {
      if (!lists.has(e.file)) problems.push({ file: e.file, error: e.error, level: 'error', ...(e.tasks ? { tasks: e.tasks } : {}) })
      if (!lists.has(e.file) || !/^\S+: parent \S+: no to-do has that address$/.test(e.error)) notRead.push(e)
    }
    for (const path of tooBig) {
      const file = splitListPath(path)?.file ?? path
      const error = 'too big to store (at most 256 KB a to-do), so it was not read; shorten it'
      notRead.push({ file, error })
      problems.push({ file, error, level: 'error' })
    }
    const byProject = new Map<string, Problems>()
    for (const [key, folder] of map) {
      if (!dirs.includes(folder.dir)) continue
      byProject.set(key, problems.filter((p) => inDir(p.file, folder.dir)).map((p) => ({ ...p, file: baseName(p.file) })))
    }
    for (const [key] of map) byProject.set(key, [...(byProject.get(key) ?? []), ...(configProblems.get(key) ?? [])])
    for (const [key, folder] of map) {
      if (!byProject.has(key)) continue
      // What a read saved or left beside a file is said here too: an automatic read has no message of its own.
      const said = [...byProject.get(key)!, ...kept.filter((k) => inDir(splitListPath(k.file)?.file ?? k.file, folder.dir)).map(keptProblem)]
      if (only === undefined || key === only) {
        // So is what the write just before this read saved: its status is replaced by this one.
        for (const p of flushed.get(key) ?? []) if (!said.some((q) => q.file === p.file && q.error === p.error)) said.push(p)
        flushed.delete(key)
      }
      byProject.set(key, said)
    }
    const written = await writeFiles(todos, synced, map, byProject, only)
    return { summary: { ...merged.summary, errors: notRead, ...(kept.length ? { kept } : {}) }, written }
  }

  /** By project, the warnings about saved copies of the writes `flush` made, until the read that follows says them again. */
  const flushed = new Map<string, Problems>()

  let pollError = ''
  /** Folders the poller found linking outside their repo. */
  const flagged = new Set<string>()
  /** Reads each connected folder with files changed outside once they have been still for STABLE_MS; the delay to the next look, null when nothing is connected. Runs inside `serial`. */
  const poll = async (): Promise<number | null> => {
    await ctx.projects.finishRename()
    const projects = await loadProjects()
    if (!projects.some(isConnected)) return null
    const map = resolveFolders(projects, await checkouts(true))
    const now = Date.now()
    let next = folderPoll.ms
    let failed = ''
    /** An outside change is still being written. */
    let waiting = false
    // Of an earlier change, with no read after it: the next read replaces them, as any warning.
    flushed.clear()
    for (const [key, folder] of map) {
      try {
        if (await ctx.projects.outsideRepo(folder)) {
          // Read once, which says so in its status.
          if (!flagged.has(folder.dir)) {
            flagged.add(folder.dir)
            await readFolders(map, key)
          }
          continue
        }
        flagged.delete(folder.dir)
        const names = await listFolder(folder.dir)
        if (names === null) {
          // Gone since the last look (deleted, or another branch): the status says so, instead of still 'synced'.
          if (!away.has(folder.dir)) {
            // Forgotten, so every file is looked at again when it is back.
            for (const path of [...known.keys()]) if (inDir(path, folder.dir)) known.delete(path)
            await writePass()
            away.add(folder.dir)
          }
          continue
        }
        // Back: what changed in Dandori while it was away is written now, after what changed in the files is read.
        const back = away.delete(folder.dir)
        const changes: { path: string; sig: string; mtime: number }[] = []
        const present = new Set<string>()
        const paths = names.filter((name) => !isSkippedFile(name)).map((name) => `${folder.dir}/${name}`)
        // One that cannot be looked at is still there.
        const stamps = await inBatches(paths, async (path) => ({ path, stamp: await fileStamp(path).catch(() => undefined) }))
        for (const { path, stamp } of stamps) {
          if (stamp === undefined) present.add(path)
          if (!stamp) continue
          present.add(path)
          if (known.get(path) !== stamp.sig) changes.push({ path, ...stamp })
          else settling.delete(path)
        }
        for (const path of known.keys()) if (inDir(path, folder.dir) && !present.has(path)) changes.push({ path, sig: 'gone', mtime: now })
        if (!changes.length) {
          if (back) await writePass()
          continue
        }
        // Still since its mtime, or since the poller first saw it as it is: a file being written is not read half done.
        let wait = 0
        for (const c of changes) {
          const seen = settling.get(c.path)
          const since = seen?.sig === c.sig ? seen.at : now
          settling.set(c.path, { sig: c.sig, at: since })
          wait = Math.max(wait, Math.min(since, c.mtime) + STABLE_MS - now)
        }
        if (wait > 0) {
          waiting = true
          next = Math.min(next, wait)
          continue
        }
        for (const c of changes) settling.delete(c.path)
        // Pending edits land first: one over an outside change becomes a conflict instead of being lost.
        await flush()
        await readFolders(map, key)
      } catch (error) {
        failed = `${folder.dir}: ${message(error)}`
      }
    }
    // A failed write is tried again by a fresh pass, which reads what changed outside first; never the rename alone.
    if (polling && !waiting && retryAt !== null && Date.now() >= retryAt) {
      retryAt = null
      try {
        if (unaddressed.size) {
          unaddressed.clear()
          await readFolders(map)
        } else await writePass()
      } catch (error) {
        backOff()
        failed = `trying a write again: ${message(error)}`
      }
    }
    if (failed && failed !== pollError) orca.log(`Could not read a connected folder: ${failed}`)
    pollError = failed
    return next
  }

  let pollTimer: number | undefined
  let polling = true
  /** Looks at the connected folders after `delay`, then again until none is connected. */
  function startPoll(delay = folderPoll.ms): void {
    if (!polling || pollTimer !== undefined) return
    pollTimer = setTimeout(() => {
      serial(poll).then(
        (next) => {
          pollTimer = undefined
          if (next !== null) startPoll(next)
        },
        (error: unknown) => {
          pollTimer = undefined
          const failed = message(error)
          if (failed !== pollError) orca.log(`Could not look at the connected folders: ${failed}`)
          pollError = failed
          startPoll()
        }
      )
    }, delay)
  }
  ctx.onStop(() => {
    polling = false
    clearTimeout(pollTimer)
    pollTimer = undefined
  })

  /** One write pass over every connected folder; runs inside `serial`. `said`: takes the warnings about the copies it saved, by project. */
  const writePass = async (said: Map<string, Problems> = new Map()): Promise<void> => {
    await ctx.projects.finishRename()
    await migrate()
    const projects = await loadProjects()
    if (!projects.some(isConnected)) return
    const map = resolveFolders(projects, await checkouts())
    // Another worktree's folder than the one last synced: its files are read first, or each to-do would get a second file.
    const synced = Object.entries(await loadSynced()).filter(([path]) => !isGone(path))
    for (const [key, folder] of map) {
      const elsewhere = synced.some(([path, rec]) => rec.project === key && !inDir(path, folder.dir))
      if (!elsewhere || synced.some(([path]) => inDir(path, folder.dir))) continue
      if ((await listMarkdown(folder.dir).catch(() => null))?.length) {
        const { summary } = await readFolders(map, key)
        if (summary.kept) said.set(key, [...(said.get(key) ?? []), ...summary.kept.map(keptProblem)])
      }
    }
    const notes = new Map<string, Problems>()
    await writeFiles(await load(), await loadSynced(), map, undefined, undefined, notes)
    for (const [key, list] of notes) said.set(key, [...(said.get(key) ?? []), ...list])
  }

  const syncFiles = (): Promise<void> =>
    serial(writePass).catch((error: unknown) => orca.log(`Could not write the to-do files: ${message(error)}`))

  let filesTimer: number | undefined
  let filesStopped = false
  function scheduleFiles(): void {
    if (filesStopped) return
    clearTimeout(filesTimer)
    filesTimer = setTimeout(() => {
      filesTimer = undefined
      if (!filesStopped) void syncFiles()
    }, filesDebounce.ms)
  }
  const stopAsync = async (): Promise<void> => {
    filesStopped = true
    const pending = filesTimer !== undefined
    clearTimeout(filesTimer)
    filesTimer = undefined
    if (pending) await syncFiles()
    else await ctx.getQueue()
  }
  /** Writes pending changes now, inside `serial`, so they land before a folder changes. */
  const flush = async (): Promise<void> => {
    if (filesTimer === undefined) return
    clearTimeout(filesTimer)
    filesTimer = undefined
    await writePass(flushed).catch((error: unknown) => orca.log(`Could not write the to-do files: ${message(error)}`))
  }

  /** Its synced path when its project is connected: the one it was synced as (a list item's `file#key`), else the `<REF>.md` it gets. */
  const syncedPathOf = async (todo: Todo): Promise<string | undefined> => {
    const project = todo.project && todo.ref ? findProject(await loadProjects(), todo.project) : undefined
    if (!project || !isConnected(project)) return undefined
    const folder = resolveFolders([project], await checkouts().catch(() => [])).get(project.name.toLowerCase())
    return folder ? (pathOf(await loadSynced(), todo.id, folder.dir) ?? todoPath(folder.dir, todo.ref)) : undefined
  }

  /** Its file: a list item's is its list file. */
  const fileOf = async (todo: Todo): Promise<string | undefined> => {
    const path = await syncedPathOf(todo)
    return path && (splitListPath(path)?.file ?? path)
  }

  /** Reads every connected folder, or only `project`'s, into the list. */
  const refreshFiles = (project?: string): Promise<{ summary: RefreshSummary; map: Folders }> =>
    serial(async () => {
      await ctx.projects.finishRename()
      await migrate()
      const projects = await loadProjects()
      if (!projects.some(isConnected)) throw invalid('No project is connected to a folder: connect one in Manage projects')
      const target = project === undefined ? undefined : findProject(projects, project)
      if (project !== undefined && !target) throw invalid(`no project named ${project}; see projects.list`)
      if (target && !isConnected(target)) throw invalid(`${target.name} is not connected to a folder`)
      const map = resolveFolders(projects, await checkouts())
      const { summary } = await readFolders(map, target?.name.toLowerCase())
      return { summary, map }
    })

  // `project` reads only that project's folder.
  orca.panels.handle('todos.refresh', async (input) => {
    const { project } = fields(input)
    const name = typeof project === 'string' ? project.trim() : undefined
    if (project !== undefined && !name) throw invalid('project must be a project name from projects.list')
    return (await refreshFiles(name)).summary
  })
  orca.commands.register('dandori.refresh', async () => {
    const { summary, map } = await refreshFiles()
    const { added, updated, removed, errors } = summary
    const groups = new Map<string, string[]>()
    for (const e of errors) {
      const folder = [...map.values()].find((f) => e.file === f.dir || inDir(e.file, f.dir))
      const name = folder?.name ?? 'other'
      groups.set(name, [...(groups.get(name) ?? []), `${folder ? baseName(e.file) : e.file} (${e.error})`])
    }
    const failed = errors.length ? `; ${errors.length} file(s) not read: ${[...groups].map(([name, list]) => `${name}: ${list.join(', ')}`).join('; ')}` : ''
    const stayed = (summary.kept ?? []).map((k) => `; ${baseName(k.file)}: ${k.note}`).join('')
    return `Dandori: ${added} added, ${updated} updated, ${removed} removed${failed}${stayed}`
  })

  // Writes one new .md per task of a listed todo.txt into the project's folder, never touching the .txt, then reads the folder.
  orca.panels.handle('projects.importTodoTxt', (input) =>
    serial(async () => {
      await ctx.projects.finishRename()
      await migrate()
      const projects = await loadProjects()
      const project = ctx.projects.projectIn(projects, input)
      if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
      const { file } = fields(input)
      if (typeof file !== 'string' || !file.trim()) throw invalid('file must be a todo.txt from the project status imports')
      const key = project.name.toLowerCase()
      const map = resolveFolders(projects, await checkouts())
      const folder = map.get(key)
      if (!folder) throw invalid(`${project.repo} is not open on this computer in Orca`)
      if (await ctx.projects.outsideRepo(folder)) throw invalid(`${project.folder} ${ctx.projects.OUTSIDE}`)
      const imported = await loadImported()
      if (!(await importsOf(folder, imported, titlesOf(await load(), project.name))).some((i) => i.file === file.trim())) throw invalid(`${file.trim()} is not a todo.txt to import; see projects.list`)
      await flush()
      const path = `${folder.root.replace(/[\\/]+$/, '')}/${file.trim()}`
      const text = (await readLoose(path)) ?? ''
      const allDone = /(^|\/)done\.txt$/i.test(path)
      const taken = new Set((await readdir(folder.dir).catch(() => [])).map((n) => n.toLowerCase()))
      const now = Date.now()
      const created = new Set<string>()
      const recorded = { ...imported }
      for (const { keys, task } of keyedTasks(path, text)) {
        if (keys.some((id) => id in recorded)) continue
        const base = kebabName(task.title)
        let name = `${base}.md`
        for (let n = 2; taken.has(name); n++) name = `${base}-${n}.md`
        taken.add(name)
        const done = allDone || task.status === 'done'
        const todo = {
          ...task,
          id: '',
          ref: '',
          status: done ? ('done' as const) : task.status,
          description: '',
          notes: `Source: ${file.trim()}`,
          createdAt: task.createdAt || now,
          updatedAt: now,
          doneAt: done ? (task.doneAt ?? now) : null
        }
        const taskKey = keys[0]
        // Noted before the file is written: a worker killed between the two does not import the task twice.
        recorded[taskKey] = `${PENDING_IMPORT}${name}`
        await writeMap(orca.storage, IMPORTED_KEY, recorded)
        await ensureFile(`${folder.dir}/${name}`, serializeTodo(todo))
        created.add(`${folder.dir}/${name}`)
        // Recorded as each file lands, so a failure later in the file leaves this task imported.
        recorded[taskKey] = '1'
      }
      await writeMap(orca.storage, IMPORTED_KEY, { ...recorded, [path]: textHash(text) })
      const { summary, written } = await readFolders(map, key, created)
      return { project: (await ctx.projects.infos([project], await load()))[0], read: summary, written }
    }).then(ctx.projects.projectFound)
  )

  // Takes a to-do out of its list file into `<REF>.md` with the same fields; refused for a to-do not in a list.
  orca.panels.handle('todos.moveToFile', (input) => {
    const id = idOf(input)
    return serial(async () => {
      await flush()
      const todos = await load()
      const todo = todos.find((t) => t.id === id)
      if (!todo) throw invalid(`no to-do with id ${id}`)
      const synced = await loadSynced()
      const path = Object.keys(synced).find((p) => synced[p].id === id && !isGone(p) && splitListPath(p) !== null)
      const at = path === undefined ? null : splitListPath(path)
      if (path === undefined || !at) throw invalid(`${todo.ref} is not in a list file`)
      const rec = synced[path]
      const owner = [...resolveFolders(await loadProjects(), await checkouts()).values()].find((folder) => inDir(at.file, folder.dir))
      if (owner && (await ctx.projects.outsideRepo(owner))) throw invalid(`${baseName(at.file)} ${ctx.projects.OUTSIDE}`)
      const text = await readText(at.file, owner?.root)
      const lines = text === null ? null : itemHash(text, at.key)
      if (text === null || lines === null || (rec.lines !== undefined && !sameLines(rec.lines, lines))) {
        throw invalid(`${todo.ref} changed in ${baseName(at.file)} since it was read; use More › Reload from files first`)
      }
      const dir = at.file.slice(0, at.file.lastIndexOf('/'))
      // Compared without case: Windows and macOS take `gen-2.md` and `GEN-2.md` for one file.
      const taken = new Set([...((await listMarkdown(dir)) ?? []).map((name) => `${dir}/${name}`), ...Object.keys(synced)].map((path) => path.toLowerCase()))
      const base = todoPath(dir, todo.ref).slice(0, -3)
      let file = `${base}.md`
      for (let n = 2; taken.has(file.toLowerCase()); n++) file = `${base}-${n}.md`
      const view = fileView(todos, todo)
      // A word of the line must not stand beside the field the file writes, nor bring back a value cleared in Dandori.
      const extra = ownFileWords(rec.extra, rec.fields, view)
      const written = serializeTodo({ ...view, extra })
      await writeOwn(file, written)
      const patched = patchList(text, [{ kind: 'remove', key: at.key }])
      await writeOwn(at.file, patched)
      const next = { ...synced }
      delete next[path]
      relines(next, at.file, text, patched)
      const { lines: _lines, kept: _kept, left: _left, extra: _extra, fields: _fields, ...record } = rec
      next[file] = { ...record, hash: fileHash(view), raw: textHash(written.replace(/\r\n/g, '\n')), ...(extra ? { extra } : {}) }
      await writeMap(orca.storage, FILES_KEY, next)
      const status = await loadStatus()
      if (Object.hasOwn(status, rec.project)) {
        status[rec.project] = { ...status[rec.project], problems: withListProblems(status[rec.project].problems, at.file, patched, todos) }
        await orca.storage.set(FOLDER_STATUS_KEY, status)
      }
      return { file }
    })
  })

  // Opts a file the project status reports as holding tasks in as a list file (`dandori: list` in its front matter), then reads the folder.
  orca.panels.handle('projects.makeList', (input) =>
    serial(async () => {
      await ctx.projects.finishRename()
      await migrate()
      const projects = await loadProjects()
      const project = ctx.projects.projectIn(projects, input)
      if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
      const { file } = fields(input)
      if (typeof file !== 'string' || !file.trim()) throw invalid('file must be a file the project status reports as holding tasks')
      const name = file.trim()
      const key = project.name.toLowerCase()
      const status = await loadStatus()
      const own = Object.hasOwn(status, key) ? status[key] : undefined
      if (!own?.problems.some((p) => p.file === name && p.tasks)) {
        throw invalid(`${name} is not a file holding tasks; see projects.list`)
      }
      const map = resolveFolders(projects, await checkouts())
      const folder = map.get(key)
      if (!folder) throw invalid(`${project.repo} is not open on this computer in Orca`)
      if (await ctx.projects.outsideRepo(folder)) throw invalid(`${project.folder} ${ctx.projects.OUTSIDE}`)
      await flush()
      const path = `${folder.dir}/${name}`
      const text = await readText(path)
      if (text === null) throw invalid(`${name} is gone from ${project.folder}; use More › Reload from files first`)
      if (!isListFile(text)) await writeOwn(path, markList(text))
      const { summary, written } = await readFolders(map, key)
      return { project: (await ctx.projects.infos([project], await load()))[0], read: summary, written }
    })
  )

  /** Opens `file` (absolute) in an editor tab of the local checkout that holds it; `project` names it in a refusal. */
  const openInEditor = async (file: string, project: string | null, show = false): Promise<{ opened: true }> => {
    const { workspaces: rows } = await host('list workspaces', orca.host.call('workspace.list'))
    const w = rows
      .map((r) => ({ id: r.id, root: r.path.replace(/[\\/]+$/, ''), local: r.hostId === null || r.hostId === 'local' }))
      .find((r) => r.local && file.startsWith(`${r.root}/`))
    if (!w) throw invalid(`the repo of ${project} is not open on this computer in Orca`)
    // The tab opens in that checkout whether or not it is on screen: `show` brings it there.
    if (show) await host('open the workspace', orca.host.call('workspace.open', { workspaceId: w.id }))
    await host('open the file', orca.host.call('editor.open', { workspaceId: w.id, path: file.slice(w.root.length + 1) }))
    return { opened: true }
  }

  // Opens a to-do's file in an editor tab of the checkout that holds it.
  orca.panels.handle('todos.openFile', async (input) => {
    const todo = await todoOf(idOf(input))
    const file = await fileOf(todo)
    if (!file) throw invalid('this to-do has no file: its project is not connected to a folder')
    return openInEditor(file, todo.project)
  })

  // Opens a file of a connected folder (`file` relative to it, as problems name it) in an editor tab.
  orca.panels.handle('files.open', async (input) => {
    const { project: name, file } = fields(input)
    if (typeof name !== 'string' || !name.trim()) throw invalid('project must be a project name from projects.list')
    if (typeof file !== 'string' || !file.trim() || /^[\\/]/.test(file.trim()) || file.split(/[\\/]/).includes('..')) {
      throw invalid('file must be a file in the project folder, such as todo-list.md')
    }
    const project = findProject(await loadProjects(), name)
    if (!project) throw invalid(`no project named ${name.trim()}; see projects.list`)
    if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
    const folder = resolveFolders([project], await checkouts()).get(project.name.toLowerCase())
    if (!folder) throw invalid(`${project.repo} is not open on this computer in Orca`)
    const path = `${folder.dir}/${file.trim()}`
    if (!(await insideRoot(folder.root.replace(/[\\/]+$/, ''), path))) throw invalid(`${file.trim()} ${ctx.projects.OUTSIDE}`)
    if ((await fileStamp(path)) === null) throw invalid(`${file.trim()} is not in ${project.folder}`)
    return openInEditor(path, project.name)
  })


  // A Dandori edit a changed file kept from being written: `mine` applies the fields it changed over the file's version and writes them, `file` keeps the file's version.
  orca.panels.handle('todos.resolveConflict', (input) => {
    const id = idOf(input)
    const { use } = fields(input)
    if (use !== 'mine' && use !== 'file') throw invalid('use must be "mine" or "file"')
    return serial(async () => {
      await ctx.projects.finishRename()
      const conflicts = await loadConflicts()
      const conflict = conflicts[id]
      if (!conflict) throw invalid(`to-do ${id} has no conflict`)
      const todo = (await load()).find((t) => t.id === id)
      if (!todo) throw invalid(`no to-do with id ${id}`)
      if (use === 'file') {
        delete conflicts[id]
        await orca.storage.set(CONFLICTS_KEY, conflicts)
        return todo
      }
      // A failure before Dandori's version is stored leaves the conflict to choose again.
      // The file's version first, when not read yet: the fields the edit did not change stay as the file has them.
      const map = resolveFolders(await loadProjects(), await checkouts())
      const file = splitListPath(conflict.file)?.file ?? conflict.file
      const owner = [...map].find(([, folder]) => inDir(file, folder.dir))
      if (owner) await readFolders(map, owner[0])
      const todos = await load()
      if (!todos.some((t) => t.id === id)) throw invalid(`${todo.ref} is gone from ${baseName(file)}`)
      // That read may have kept a newer conflict of the same to-do in its place: Use mine takes its edit too, but only
      // for fields the older one does not have, or edited in Dandori since: it holds the file's value for the others.
      const left = await loadConflicts()
      const fresh = Object.hasOwn(left, id) ? left[id] : undefined
      const now = Date.now()
      const had: readonly (keyof FileTodo)[] = conflict.fields ?? EDIT_FIELDS
      // Edited in Dandori since the older version was taken: that newer edit stays.
      const newer = (f: keyof FileTodo): boolean => (editedAt.get(id)?.get(f as EditField) ?? 0) > conflict.mine.updatedAt
      const mine = (t: Todo): Todo => {
        // Gone with no fields named: the read merged a newer edit, and which fields it was of cannot be told.
        const old = !fresh && !conflict.fields ? t : applyMine(t, conflict.mine, now, had.filter((f) => !newer(f)), todos)
        if (!fresh || JSON.stringify(fresh) === JSON.stringify(conflict)) return old
        return applyMine(old, fresh.mine, now, (fresh.fields ?? EDIT_FIELDS).filter((f) => !had.includes(f) || newer(f)), todos)
      }
      const next = todos.map((t) => (t.id === id ? mine(t) : t))
      // Removed before the save, which queues a write: were it removed after and that failed, the write would still put
      // Dandori's version in the file while the conflict went on offering to keep the file's.
      const { [id]: _resolved, ...others } = left
      if (fresh) await orca.storage.set(CONFLICTS_KEY, others)
      const saved = await save(next).catch(async (error: unknown) => {
        if (fresh) await orca.storage.set(CONFLICTS_KEY, left).catch((e: unknown) => orca.log(`Could not keep the conflict of ${todo.ref}: ${message(e)}`))
        throw error
      })
      // Noted as an edit until a write lands it: a write that fails, or a change outside first, cannot lose it.
      noteEdits(todos, next)
      forced.add(id)
      try {
        await flush()
      } finally {
        forced.delete(id)
      }
      return saved.find((t) => t.id === id)
    })
  })


  const boot = (): void => {
  // Gives existing to-dos their refs, oldest first, and every project they name a record (the colour it showed); then connects folders from the old setting.
  serial(async () => {
    const todos = await load()
    const synced = syncProjects(todos, await loadProjects())
    if (todos.some((t) => !t.ref) || synced.respelled || releaseWaits(todos, Date.now())) await save(todos)
    else {
      if (synced.added) await orca.storage.set(PROJECTS_KEY, synced.projects)
      armWaits(todos)
    }
  }).catch((error: unknown) => orca.log(`Could not give the to-dos their refs and projects: ${message(error)}`))
  serial(migrate).catch((error: unknown) => orca.log(`Could not connect the folders of file storage yet: ${message(error)}`))
  serial(async () => {
    if ((await loadProjects()).some(isConnected)) startPoll()
  }).catch((error: unknown) => orca.log(`Could not look at the connected folders: ${message(error)}`))

  }

  return {
    loadSynced,
    loadStatus,
    loadConflicts,
    listFolder,
    inDir,
    baseName,
    checkouts,
    migrate,
    forget,
    renameRecords,
    readFolders,
    startPoll,
    scheduleFiles,
    flush,
    syncedPathOf,
    fileOf,
    openInEditor,
    refreshFiles,
    boot,
    stopAsync
  }
}
