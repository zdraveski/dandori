import { asPaste, isTagColor, scopesOf, STORAGE_KEY, TAG_COLORS, type TagColor } from '../model'
import { cleanCheck } from '../check'
import { cleanCodeFolder } from '../codefolder'
import { briefFiles, convertBrief, setupBrief } from '../convert'
import { listMarkdown, readText, scanTree, writeAtomic } from '../filesync'
import { rankFolders } from '../folders'
import { LEGACY_TODO_DIR } from '../legacy'
import { CONFIG_FILE, CONFIG_FILES, decideOffers, DEFAULT_FOLDER_KEY, DISMISSED_KEY, parseConfig, parseDefaultFolder, parseDismissed, type RepoFolder } from '../offers'
import { checkProjectName, cleanFolder, folderOwner, parseProjects, projectInfos, PROJECTS_KEY, randomProjectColor, removeProject, renameTodos, repoOwner, tidyFolder, type Project, type ProjectInfo } from '../projects'
import { REFS_KEY, renamePrefix, retirePrefix, setPrefix } from '../refs'
import { writeChunked } from '../store'
import { TODO_DIR, type Checkout } from '../todofile'
import { parseViews, renameViewProject, VIEWS_KEY } from '../views'
import { folderCheck, message, RENAME_KEY, textOf } from './ctx'
import type { ProjectsService } from './ctx'
// To-do CRUD, bulk operations, pasted screenshots, activity, effort, and review evidence.
import { lstat, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { ACTIVITY_KEY, parseActivity } from '../activity'
import { amendPatch, asksBlocker, mergeWait } from '../amend'
import { EFFORT_KEY, effortSummary, parseEffort, parseEstimate, withEstimate } from '../effort'
import type { Evidence } from '../evidence'
import { createEvidenceRunner } from '../evidence-run'
import { insideRoot } from '../filesync'
import { splitListPath } from '../listfile'
import {
  addTodo,
  bulkTodos,
  checklistItems,
  childrenOf,
  cleanBy,
  cutText,
  FILTERS,
  IMAGE_DIR,
  IMAGE_PART_CHARS,
  IMAGE_PARTS,
  isStatus,
  matchesScope,
  mergeEdit,
  moveTodo,
  parentOf,
  parsePatch,
  parseQuickAdd,
  PROJECT_MAX,
  STATUSES,
  TEXT_FIELDS,
  updateTodo,
  visibleTodos,
  withDuplicate,
  type PriorityFilter,
  type Scope,
  type Todo
} from '../model'
import { cleanProjectName, findProject, isConnected, projectRepos } from '../projects'
import { findByRef } from '../refs'
import { readMap, writeMap } from '../store'
import { resolveFolders } from '../todofile'
import { errorCode, fields, hostTiming, idOf, IMAGE_KINDS, invalid, newId, PRIORITY_FILTERS, within } from './ctx'
import type { TodosService, WorkerCtx } from './ctx'

export function registerTodosService(ctx: WorkerCtx): TodosService {
  const {
    orca,
    serial,
    forCli,
    shared,
    load,
    loadProjects,
    loadRefs,
    readList,
    change,
    changeOne,
    changeOneUnlocked,
    byIdOrRef,
    namedIn,
    idIn,
    todoOf,
    parentFor,
    resolveBlocker
  } = ctx


  shared('todos.list', async (input) => {
    const repos = projectRepos(await loadProjects())
    const { filter, priority, query, project, repo } = fields(input)
    const scope: Scope =
      typeof project === 'string' && project ? `project:${project}` : typeof repo === 'string' && repo ? `repo:${repo}` : 'all'
    return visibleTodos(
      (await readList()).filter((t) => matchesScope(t, scope, repos)),
      FILTERS.find((f) => f === filter) ?? 'all',
      typeof query === 'string' ? query : '',
      typeof priority === 'string' && PRIORITY_FILTERS.includes(priority) ? (priority as PriorityFilter) : 'any',
      true
    )
  })


  shared('todos.add', (input) => {
    const { text, project, status, parent, due, repeat, literal, by } = fields(input)
    const dated = parsePatch({ ...(due === undefined ? {} : { due }), ...(repeat === undefined ? {} : { repeat }) })
    if (typeof dated === 'string') throw invalid(dated)
    if (typeof text !== 'string') throw invalid('text must be a string, such as "Fix login #auth !high +nova"')
    if (by !== undefined && by !== null && typeof by !== 'string') throw invalid('by must be a name (string): who added it')
    if (project !== undefined && project !== null && typeof project !== 'string') throw invalid('project must be a name or null')
    if (status !== undefined && !isStatus(status)) throw invalid(`status must be one of ${STATUSES.join(', ')}`)
    if (parent !== undefined && parent !== null && (typeof parent !== 'string' || !parent.trim())) {
      throw invalid('parent must be a to-do id or address, such as "WEB-12"')
    }
    const creator = cleanBy(by)
    return change(async (todos) => {
      const id = newId()
      const key = (typeof parent === 'string' ? parent.trim() : null) ?? (literal === true ? null : parseQuickAdd(text).parent)
      const parentTodo = key ? parentFor(todos, id, key, (await loadRefs()).moved) : null
      const todo = addTodo(todos, text, Date.now(), id, typeof project === 'string' ? cutText(cleanProjectName(project), PROJECT_MAX).trim() || null : null, status, parentTodo, literal === true)
      if (!todo) throw invalid('text needs a title besides #tags, !priority, +project, ^parent, due: and links')
      if (dated.due) todo.due = dated.due
      if (dated.repeat) todo.repeat = dated.repeat
      if (creator) todo.createdBy = creator
      return { todos: [...todos, todo], result: todo }
    })
  })

  // Duplicate, from a to-do's details or a row's menu: the copy lands right after the original (model.ts withDuplicate).
  shared('todos.duplicate', (input) => {
    const key = idOf(input)
    return change((todos) => {
      const copied = withDuplicate(todos, idIn(todos, key), newId(), Date.now())
      if (!copied) throw invalid(`no to-do with id ${key}`)
      return { todos: copied.todos, result: copied.todo }
    })
  })

  /**
   * The save of a held tick (`ticked` on it) ends the hold, saved or failed: not before, or the queue could start an agent
   * on a to-do still stored as not done.
   */
  const overTick = <T>(input: unknown, saved: Promise<T>): Promise<T> => {
    const { id, ticked } = fields(input)
    return ticked === true && typeof id === 'string' ? saved.finally(() => ctx.automation.runner.release([id], true)) : saved
  }

  // The CLI's `note`, `needs`, `wait` and `block`: applied to the to-do as it is now, so an edit since the CLI read it stays.
  shared('todos.amend', async (input) => {
    const key = idOf(input)
    // Only the CLI sends `check`, for an agent: the switches over agents' ticks hold here too.
    if (fields(input).check !== undefined) {
      if (!(await ctx.automation.reportsOn())) throw invalid('Agents check off items needs Agent reports: turn it on in Settings')
      if (!(await ctx.automation.ticksOn())) throw invalid('Agents check off items is off in Settings')
    }
    const saved = changeOne((todos) => {
      const id = idIn(todos, key)
      const current = todos.find((t) => t.id === id)!
      const asked = amendPatch(current, input)
      if (typeof asked === 'string') throw invalid(asked)
      const patch = parsePatch(asked)
      if (typeof patch === 'string') throw invalid(patch)
      if (asksBlocker(input)) resolveBlocker(todos, id, patch)
      const updated = updateTodo(todos, id, patch, Date.now(), { answer: true })
      if (!updated) throw invalid(`no to-do with id ${key}`)
      return { todos: updated.todos, result: updated.todo }
    })
    const { status, wait } = fields(input)
    const needs = status === 'review'
    if (!needs && !Object.values(wait ?? {}).some((v) => v !== null)) return saved
    // What the agent now needs or waits on takes back a `done` still held for the check, as its `stuck` line does.
    // Queued right behind the change, so no passing check can tick the to-do between the two.
    const dropped = serial(() => saved.then((todo) => ctx.automation.checks.drop(todo.id), () => undefined))
    return saved.then(async (todo) => {
      await dropped
      // Its agent has it: the queue is not to start a second one on it.
      if (needs) await ctx.automation.agentQueue.forget(new Set([todo.id]))
      return todo
    })
  })

  /** `seen` is given the list as it was before the change. */
  const updateOneWith = (runChange: typeof changeOne, input: unknown, seen?: (before: readonly Todo[]) => void) => {
    const key = idOf(input)
    const patch = parsePatch(input)
    if (typeof patch === 'string') throw invalid(patch)
    const fieldsIn = fields(input)
    const parent = fieldsIn.parent
    if ('parent' in fieldsIn && parent !== null && (typeof parent !== 'string' || !parent.trim())) {
      throw invalid('parent must be a to-do id or address, such as "WEB-12", or null')
    }
    return runChange(async (todos) => {
      seen?.(todos)
      const id = idIn(todos, key)
      const now = Date.now()
      const current = todos.find((t) => t.id === id)
      // The panel's "Waiting on" says what it was typed over (`waitBase`): only the parts it changed apply.
      const over = fieldsIn.waitBase
      const merged = current && 'wait' in patch && typeof over === 'object' && over !== null
      if (merged) patch.wait = mergeWait(patch.wait ?? null, over, current.wait)
      // A blocker the typing left as it is was checked when it was set.
      if (!merged || patch.wait?.by !== current.wait?.by) resolveBlocker(todos, id, patch)
      // The panel's editor says what its text was typed over (`descriptionBase`, `notesBase`): lines added since stay.
      for (const field of TEXT_FIELDS) {
        const base = fieldsIn[`${field}Base`]
        const typed = patch[field]
        if (current && typed !== undefined && typeof base === 'string') {
          patch[field] = mergeEdit(typed, base, current[field], (line) => orca.log(`No room in the ${field} of ${current.ref} for an added line: ${line}`))
        }
      }
      const updated = updateTodo(todos, id, patch, now, { answer: true })
      if (!updated) throw invalid(`no to-do with id ${key}`)
      if (!('parent' in fieldsIn)) return { todos: updated.todos, result: updated.todo }
      const parentId = typeof parent === 'string' ? parentFor(todos, id, parent.trim(), (await loadRefs()).moved).id : null
      if (parentId === updated.todo.parentId) return { todos: updated.todos, result: updated.todo }
      const todo: Todo = { ...updated.todo, parentId, updatedAt: now }
      return { todos: updated.todos.map((t) => (t.id === id ? todo : t)), result: todo }
    })
  }
  const updateOne = (input: unknown, seen?: (before: readonly Todo[]) => void) => updateOneWith(changeOne, input, seen)
  const updateOneUnlocked = (input: unknown, seen?: (before: readonly Todo[]) => void) => updateOneWith(changeOneUnlocked, input, seen)
  /** `before` with the one changed to-do in place. */
  const withOne = (before: readonly Todo[], one: Todo): Todo[] => before.map((t) => (t.id === one.id ? one : t))
  forCli.set('todos.update', async (input) => {
    let before: readonly Todo[] = []
    const done = await updateOne(input, (todos) => (before = todos))
    ctx.automation.unblocked(before, withOne(before, done), false)
    // A claim from a terminal Orca does not know links no session, but an agent has it: the queue is not to start a second one.
    if (fields(input).status === 'doing') await ctx.automation.agentQueue.forget(new Set([done.id]))
    return done
  })
  // A tick in the panel is yours.
  orca.panels.handle('todos.update', async (input, context) => {
    // A development load: the agent CLI's `orca plugin dev request` lands here, not in the request folder.
    if (context?.panel.id === 'orca-cli' || context?.panel.contributionId === 'orca-cli') return forCli.get('todos.update')!(input)
    let before: readonly Todo[] = []
    const done = await overTick(input, updateOne(input, (todos) => (before = todos)))
    ctx.automation.unblocked(before, withOne(before, done), true)
    return done
  })

  orca.panels.handle('todos.move', (input) => {
    const key = idOf(input)
    const { status, beforeId } = fields(input)
    if (status !== undefined && !isStatus(status)) throw invalid(`status must be one of ${STATUSES.join(', ')}`)
    if (beforeId !== undefined && beforeId !== null && typeof beforeId !== 'string') {
      throw invalid('beforeId must be a to-do id, or null for the end')
    }
    let before: readonly Todo[] = []
    const saved = changeOne((todos) => {
      before = todos
      const id = idIn(todos, key)
      const current = todos.find((t) => t.id === id)
      if (!current) throw invalid(`no to-do with id ${key}`)
      const moved = moveTodo(todos, id, status ?? current.status, beforeId ?? null, Date.now(), { answer: true })
      if (!moved) throw invalid(`no to-do with id ${key}`)
      return { todos: moved.todos, result: moved.todo }
    })
    return overTick(input, saved).then((done) => {
      ctx.automation.unblocked(before, withOne(before, done), true)
      return done
    })
  })

  orca.panels.handle('todos.remove', (input) => {
    const key = idOf(input)
    return change((todos) => {
      const id = idIn(todos, key)
      const kept = todos.filter((t) => t.id !== id).map((t) => (t.parentId === id ? { ...t, parentId: null } : t))
      return { todos: kept, result: { removed: 1 } }
    })
  })

  // One change to many to-dos, saved once: all the ids found change, and `missing` names the ones that were not.
  // `seen` maps an id to the `updatedAt` values its sender knows: a to-do stored with any other was changed since, so it is
  // left as it is and named in `skipped`. `at` is the time to stamp the changed ones with, so the sender knows it too.
  orca.panels.handle('todos.bulk', (input) => {
    const { ids, delete: remove, seen, at, ticked, ...set } = fields(input)
    if (!Array.isArray(ids) || !ids.length || !ids.every((id): id is string => typeof id === 'string' && !!id)) {
      throw invalid('ids must be a list of to-do ids or addresses')
    }
    const other = Object.keys(set).find((k) => !['status', 'priority', 'project', 'due'].includes(k))
    if (other) throw invalid(`todos.bulk cannot set ${other.slice(0, 40)}; it takes status, priority, project and due, or delete`)
    const patch = parsePatch(set)
    if (typeof patch === 'string') throw invalid(patch)
    if (remove !== undefined && remove !== true) throw invalid('delete must be true')
    if ((remove === true) === (Object.keys(set).length > 0)) throw invalid('todos.bulk takes either delete: true or at least one of status, priority, project and due')
    if (seen !== undefined && !(typeof seen === 'object' && seen !== null && !Array.isArray(seen) && Object.values(seen).every((v) => Array.isArray(v)))) {
      throw invalid('seen must map each id to a list of updatedAt values')
    }
    if (at !== undefined && !(typeof at === 'number' && Number.isFinite(at) && at > 0)) throw invalid('at must be a time in milliseconds')
    const known = (seen ?? {}) as Record<string, unknown[]>
    const now = at ?? Date.now()
    let before: readonly Todo[] = []
    let after: readonly Todo[] = []
    const saved = change((todos) => {
      before = todos
      const named = namedIn(todos, ids)
      const stale = named.filter((n) => n.todo && Object.hasOwn(known, n.key) && !known[n.key].includes(n.todo.updatedAt))
      const kept = new Set(stale.map((n) => n.todo!.id))
      const found = named.flatMap((n) => (n.todo && !kept.has(n.todo.id) ? [n.todo.id] : []))
      const done = bulkTodos(todos, found, remove === true ? { delete: true } : { patch }, now)
      after = done.todos
      const missing = named.flatMap((n) => (n.todo ? [] : [n.key]))
      return { todos: done.todos, result: { changed: done.found.length, missing, ...(stale.length ? { skipped: stale.map((n) => n.key) } : {}) } }
    }, now)
    // A held delete is over once it reached the list, whatever became of each to-do (see runs.deleting).
    if (remove === true) return saved.finally(() => ctx.automation.runner.release(ids))
    const done = saved.then((result) => {
      ctx.automation.unblocked(before, after, true)
      return result
    })
    // A held bulk Done ends its hold with the save, saved or failed (see `overTick`).
    return ticked === true ? done.finally(() => ctx.automation.runner.release(ids, true)) : done
  })

  // `none`: deletes every to-do without a project; sub-issues of a deleted one keep theirs as plain to-dos.
  orca.panels.handle('todos.removeAll', (input) => {
    const { scope } = fields(input)
    if (scope !== 'none') throw invalid(`scope must be 'none'`)
    return change((todos) => {
      const gone = new Set(todos.filter((t) => !t.project).map((t) => t.id))
      const kept = todos
        .filter((t) => !gone.has(t.id))
        .map((t) => (t.parentId && gone.has(t.parentId) ? { ...t, parentId: null } : t))
      return { todos: kept, result: { removed: gone.size } }
    })
  })

  // Without `ids`, clears every done to-do.
  orca.panels.handle('todos.clearDone', (input) => {
    const { ids } = fields(input)
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))) {
      throw invalid('ids must be a list of to-do ids')
    }
    const only = ids ? new Set<unknown>(ids) : null
    return change((todos) => {
      const survivors = todos.filter((t) => t.status !== 'done' || (only !== null && !only.has(t.id)))
      const gone = new Set(todos.filter((t) => !survivors.includes(t)).map((t) => t.id))
      const kept = survivors.map((t) => (t.parentId && gone.has(t.parentId) ? { ...t, parentId: null } : t))
      return { todos: kept, result: { removed: todos.length - kept.length } }
    })
  })

  /** The checkout a to-do's pasted images are saved in: its connected project's. */
  const imageRoot = async (todo: Todo): Promise<string | undefined> => {
    const project = todo.project ? findProject(await loadProjects(), todo.project) : undefined
    if (!project || !isConnected(project)) return undefined
    const folder = resolveFolders([project], await ctx.sync.checkouts(true).catch(() => [])).get(project.name.toLowerCase())
    return folder?.root.replace(/[\\/]+$/, '')
  }

  /** A pasted image is linked from the repo's root; an agent can start elsewhere (a new worktree), so its prompt gets the full path. */
  const fullImagePaths = async (text: string, todo: Todo): Promise<string> => {
    // `/.dandori/…` is from the repo's root, as GitHub reads it; a link typed without the slash means the same.
    const link = /\]\(\/?(?=\.dandori\/images\/)/g
    if (text.search(link) < 0) return text
    const root = await imageRoot(todo)
    return root ? text.replace(link, () => `](${root}/`) : text
  }

  /** Why `imageRoot` found none: no connected project, or its repo is not open. */
  const noImageRoot = async (todo: Todo): Promise<string> => {
    const project = todo.project ? findProject(await loadProjects(), todo.project) : undefined
    if (project && isConnected(project)) return `Open the repo of ${project.name} in Orca to reach its images`
    return todo.project ? `Connect ${todo.project} to a folder to paste images into its to-dos` : 'Give this to-do a project connected to a folder, then paste the image'
  }

  // A pasted image comes in parts: Orca refuses a panel message over 64 KB.
  const pasted = new Map<string, { chunks: string[]; type: string; parts: number }>()
  orca.panels.handle('todos.attach', async (input) => {
    const key = idOf(input)
    const { upload, part, parts, type, data } = fields(input)
    const kind = typeof type === 'string' && Object.hasOwn(IMAGE_KINDS, type) ? IMAGE_KINDS[type] : undefined
    if (!kind) throw invalid('only a PNG, JPEG, GIF or WebP image can be pasted')
    if (typeof upload !== 'string' || !upload || typeof data !== 'string' || typeof part !== 'number' || typeof parts !== 'number') {
      throw invalid('an image part needs upload, part, parts and data')
    }
    if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 0 || parts < 1 || part >= parts) {
      throw invalid('an image part needs valid part and parts')
    }
    if (parts > IMAGE_PARTS || data.length > IMAGE_PART_CHARS) throw invalid('that image is too big to paste')
    const todo = await todoOf(key)
    const root = await imageRoot(todo)
    if (!root) throw invalid(await noImageRoot(todo))
    const slot = `${todo.id}:${upload}`
    const existing = part === 0 ? undefined : pasted.get(slot)
    if (part > 0 && (!existing || existing.type !== type || existing.parts !== parts || existing.chunks.length !== part)) {
      throw invalid('the image did not arrive whole: paste it again')
    }
    const entry = existing ?? { chunks: [], type: type as string, parts }
    entry.chunks.push(data)
    // Set again at the end of the map, so the one dropped below is the one longest left alone.
    pasted.delete(slot)
    if (entry.chunks.length < parts) {
      pasted.set(slot, entry)
      // A paste given up half way is not kept for ever.
      if (pasted.size > 4) pasted.delete(pasted.keys().next().value!)
      return {}
    }
    const bytes = entry.chunks.join('')
    // `RIFF` also opens sound and video files: a WebP says so after its length.
    if (!bytes.startsWith(kind.magic) || (kind.ext === 'webp' && bytes.slice(11, 16) !== 'XRUJQ') || !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)) throw invalid(`the pasted data is not a ${kind.name} image`)
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
    const path = `${IMAGE_DIR}/${(todo.ref || 'todo').replace(/[^\w-]/g, '')}-${stamp}-${Math.random().toString(36).slice(2, 6)}.${kind.ext}`
    if (!(await insideRoot(root, `${root}/${IMAGE_DIR}`))) throw invalid(`${IMAGE_DIR} links outside the repo, so no image is saved in it`)
    await mkdir(`${root}/${IMAGE_DIR}`, { recursive: true })
    await writeFile(`${root}/${path}`, bytes, { flag: 'wx', encoding: 'base64' })
    return { path: `/${path}` }
  })



  // `ref` such as "WEB-12" (any case) or `id` (an id or address, as in the other to-do requests); `file` is its path when its
  // project is connected to a folder, a list item's list file with `list: true`.
  shared('todos.get', async (input) => {
    const { ref, id } = fields(input)
    if (typeof ref !== 'string' && typeof id !== 'string') throw invalid('pass ref (such as "WEB-12") or id')
    const todos = await readList()
    const { moved } = await loadRefs()
    const todo = typeof ref === 'string' ? findByRef(todos, ref, { moved }) : typeof id === 'string' ? byIdOrRef(todos, id, moved) : undefined
    if (!todo) throw invalid(typeof ref === 'string' ? `no to-do with ref ${ref}` : `no to-do with id ${id}`)
    const path = await ctx.sync.syncedPathOf(todo)
    const list = path === undefined ? null : splitListPath(path)
    const parent = parentOf(todos, todo)
    const family = {
      parent: parent ? { id: parent.id, ref: parent.ref, title: parent.title } : null,
      children: childrenOf(todos, todo.id).map((c) => ({ id: c.id, ref: c.ref, title: c.title, status: c.status })),
      checklist: checklistItems(todo.description)
    }
    return path ? { ...todo, ...family, file: list?.file ?? path, ...(list ? { list: true } : {}) } : { ...todo, ...family }
  })


  // A pasted image, read back for its thumbnail in parts as it came, or opened in a tab of the repo.
  const pastedImage = async (input: unknown): Promise<{ file: string; type: string; project: string | null }> => {
    const todo = await todoOf(idOf(input))
    const { name } = fields(input)
    const ext = typeof name === 'string' ? /^[\w-][\w.-]*\.(\w+)$/.exec(name)?.[1]?.toLowerCase() : undefined
    const type = Object.keys(IMAGE_KINDS).find((t) => IMAGE_KINDS[t]!.ext === (ext === 'jpeg' ? 'jpg' : ext))
    if (!type) throw invalid(`name must be an image in ${IMAGE_DIR}, such as WEB-1-shot.png`)
    const root = await imageRoot(todo)
    if (!root) throw invalid(await noImageRoot(todo))
    const file = `${root}/${IMAGE_DIR}/${name as string}`
    // A link in the repo is not followed: it could name any file on this computer.
    if (!(await lstat(file).catch(() => null))?.isFile()) throw invalid(`${name as string} is not in ${IMAGE_DIR}`)
    if (!(await insideRoot(root, file))) throw invalid(`${IMAGE_DIR} links outside the repo, so its images are not opened`)
    return { file, type, project: todo.project }
  }

  // Kept while its parts are fetched: the file is read once, not once a part.
  const imageReads = new Map<string, string>()
  orca.panels.handle('todos.image', async (input) => {
    const { file, type } = await pastedImage(input)
    const part = fields(input).part as number
    if (!Number.isInteger(part) || part < 0) throw invalid('part must be a count from 0')
    // Too big to send whole: the panel shows its name, and a click still opens it.
    if ((await stat(file)).size > (IMAGE_PART_CHARS * IMAGE_PARTS * 3) / 4) return { type, parts: 0, data: '' }
    const data = (part > 0 && imageReads.get(file)) || (await readFile(file, 'base64'))
    const parts = Math.ceil(data.length / IMAGE_PART_CHARS)
    imageReads.delete(file)
    if (part + 1 < parts) {
      imageReads.set(file, data)
      if (imageReads.size > 4) imageReads.delete(imageReads.keys().next().value!)
    }
    return { type, parts, data: data.slice(part * IMAGE_PART_CHARS, (part + 1) * IMAGE_PART_CHARS) }
  })

  // The log of one to-do, oldest first; nothing for an id it does not know.
  orca.panels.handle('todos.activity', async (input) => {
    const id = fields(input).id
    if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id')
    // Behind a save on its way: it writes the to-dos, which makes the panel ask, before the log and the time.
    return serial(async () => {
      const effort = parseEffort(await readMap(orca.storage, EFFORT_KEY))[id]
      return {
        entries: parseActivity(await readMap(orca.storage, ACTIVITY_KEY))[id] ?? [],
        ...(effort?.estimate ? { estimate: effort.estimate } : {}),
        ...(effort?.spent ? { spent: effort.spent } : {}),
        ...(effort?.tokens ? { tokens: effort.tokens } : {})
      }
    })
  })

  const evidenceRunner = createEvidenceRunner()
  const evidenceCache = new Map<string, { at: number; data: Evidence }>()
  const evidenceFlight = new Map<string, Promise<Evidence | null>>()
  const evidenceGen = new Map<string, number>()
  let evidenceSeq = 0
  const EVIDENCE_TTL_MS = 30_000
  const EVIDENCE_CACHE_MAX = 64
  ctx.onStop(() => {
    evidenceRunner.stopAll()
    evidenceCache.clear()
    evidenceFlight.clear()
    evidenceGen.clear()
  })

  // On-demand local git diff/untracked summary (and optional explicit GitHub PR lookup) for In review to-dos.
  orca.panels.handle('todos.evidence', async (input) => {
    const { id, refresh, includePr } = fields(input)
    if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id')
    if (ctx.stopped) return null
    const wantPr = includePr === true
    const force = refresh === true
    const todo = (await load()).find((t) => t.id === id)
    if (ctx.stopped || !todo) return null
    const latest = [...todo.sessions].filter((s) => s.workspaceId).sort((a, b) => b.at - a.at)[0]
    if (!latest?.workspaceId) return null
    const rows = await orca.host.call('workspace.list').then((r) => r.workspaces, () => [])
    if (ctx.stopped || !ctx.automation.onThisComputer(rows, latest.workspaceId)) return null
    const ws = rows.find((w) => w.id === latest.workspaceId)
    if (!ws?.path) return null
    const key = `${id}:${ws.id}:${wantPr ? 'pr' : 'git'}`
    const cached = !force ? evidenceCache.get(key) : undefined
    if (cached && Date.now() - cached.at < EVIDENCE_TTL_MS) {
      evidenceCache.delete(key)
      evidenceCache.set(key, cached)
      return cached.data
    }
    if (!force) {
      const existing = evidenceFlight.get(key)
      if (existing) return existing
    }
    const gen = ++evidenceSeq
    evidenceGen.set(key, gen)
    const run = evidenceRunner
      .collect(ws.path, { includePr: wantPr })
      .then((data) => {
        if (!ctx.stopped && data !== null && evidenceGen.get(key) === gen) {
          evidenceCache.delete(key)
          evidenceCache.set(key, { at: Date.now(), data })
          if (evidenceCache.size > EVIDENCE_CACHE_MAX) evidenceCache.delete(evidenceCache.keys().next().value!)
        }
        return data
      })
      .finally(() => {
        if (evidenceFlight.get(key) === run) {
          evidenceFlight.delete(key)
          evidenceGen.delete(key)
        }
      })
    evidenceFlight.set(key, run)
    return run
  })

  // Slim agent time and token counts for the Standup report (entries with neither are omitted).
  orca.panels.handle('effort.all', () => serial(async () => effortSummary(parseEffort(await readMap(orca.storage, EFFORT_KEY)))))

  // An estimate typed by hand ("2h", "1h30m", "90"); empty clears it. Refused text says what a time looks like.
  orca.panels.handle('todos.estimate', (input) =>
    serial(async () => {
      const { id, estimate } = fields(input)
      if (typeof id !== 'string' || !id) throw invalid('id must be a to-do id')
      if (typeof estimate !== 'string') throw invalid('estimate must be text such as 2h')
      if (!(await load()).some((t) => t.id === id)) throw invalid('That to-do is gone')
      const minutes = parseEstimate(estimate)
      if (minutes === undefined) throw invalid('Write a time such as 45m, 2h, 1h30m or 1d; at most 40 days')
      await writeMap(orca.storage, EFFORT_KEY, withEstimate(parseEffort(await readMap(orca.storage, EFFORT_KEY)), id, minutes))
      return { estimate: minutes }
    })
  )

  orca.panels.handle('notify.test', async () => {
    if (!orca.host.has('notifications.show')) return { supported: false, delivered: false }
    try {
      const result = await within(
        orca.host.call('notifications.show', { title: 'Dandori test notification', body: 'Desktop notifications are working.' }),
        Math.min(hostTiming.ms, 5000),
        'a test notification'
      )
      return { supported: true, delivered: Boolean(result?.delivered) }
    } catch (error) {
      const code = errorCode(error)
      if (
        code === 'capability_denied' ||
        code === 'consent_required' ||
        code === 'not_permitted' ||
        code === 'unknown_method' ||
        code === 'unavailable'
      )
        return { supported: false, delivered: false }
      throw error
    }
  })

  orca.panels.handle('todos.openImage', async (input) => {
    const { file, project } = await pastedImage(input)
    return ctx.sync.openInEditor(file, project, true)
  })


  return {
    overTick,
    updateOne,
    updateOneUnlocked,
    withOne,
    fullImagePaths
  }
}

export function registerProjectsService(ctx: WorkerCtx): ProjectsService {
  const { orca, serial, load, loadProjects, loadRefs, save } = ctx

  // Every project, even one without to-dos; a project's linked repo counts among the repos.
  orca.panels.handle('todos.projects', async () => scopesOf(await load(), await loadProjects()))

  /** The project `name` in `input` names, or a refusal. */
  const projectIn = (projects: readonly Project[], input: unknown): Project => {
    const { name } = fields(input)
    if (typeof name !== 'string' || !name.trim()) throw invalid('name must be a project name from projects.list')
    const project = findProject(projects, name)
    if (!project) throw invalid(`no project named ${name.trim()}; see projects.list`)
    return project
  }
  const colorIn = (input: unknown): TagColor | undefined => {
    const { color } = fields(input)
    if (color === undefined) return undefined
    if (!isTagColor(color)) throw invalid(`color must be one of ${TAG_COLORS.join(', ')}`)
    return color
  }
  /** Undefined when absent; null unlinks. */
  const repoIn = (input: unknown, projects: readonly Project[], project?: Project): string | null | undefined => {
    const { repo } = fields(input)
    if (repo === undefined || repo === null) return repo
    if (typeof repo !== 'string' || !repo.trim()) throw invalid('repo must be a repository (`project`) from workspaces.list, or null')
    const owner = repoOwner(projects, repo.trim(), project)
    if (owner) throw invalid(`${repo.trim()} is already linked to ${owner.name}`)
    return repo.trim()
  }

  /** Whether `path` is a folder this computer has, null when it does not answer in time; a warning only, nothing is refused on it. */
  const folderFound = (path: string): Promise<boolean | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), folderCheck.timeoutMs)))
    const checked = folderCheck.stat(path).then((s) => s.isDirectory(), () => false)
    return Promise.race([checked, late]).finally(() => clearTimeout(timer))
  }

  /** Each project with its open and total to-dos and, when connected, its folder's last status. */
  const infos = async (projects: readonly Project[], todos: readonly Todo[]): Promise<ProjectInfo[]> => {
    const status = await ctx.sync.loadStatus()
    return projectInfos(projects, todos).map((p) => ({ ...p, sync: isConnected(p) ? (Object.hasOwn(status, p.name.toLowerCase()) ? status[p.name.toLowerCase()] : null) : null }))
  }

  /** `p` with whether its code folder is found; left out when unknown. Called after serial() returns, so a slow folder holds up no save. */
  const withFound = async (p: ProjectInfo): Promise<ProjectInfo> => {
    const found = p.codeFolder ? await folderFound(p.codeFolder) : null
    return found === null ? p : { ...p, codeFolderFound: found }
  }
  const projectFound = async <T extends { project: ProjectInfo }>(r: T): Promise<T> => ({ ...r, project: await withFound(r.project) })

  /** `codeFolder` in `input`: undefined when absent, null to clear, else a full path; a part path is refused. */
  const codeFolderIn = (input: unknown): string | null | undefined => {
    const f = fields(input)
    if (!('codeFolder' in f)) return undefined
    const cleaned = cleanCodeFolder(f.codeFolder)
    if (cleaned !== null && typeof cleaned === 'object') throw invalid(cleaned.error)
    return cleaned
  }

  /** A project's check command in `input`: undefined when not sent, null to clear it. Panel requests only. */
  const checkIn = (input: unknown): string | null | undefined => {
    const f = fields(input)
    if (!('check' in f)) return undefined
    const cleaned = cleanCheck(f.check)
    if (cleaned !== null && typeof cleaned === 'object') throw invalid(cleaned.error)
    return cleaned
  }

  // By name, with open and total to-dos, folder and sync status.
  orca.panels.handle('projects.list', async () => Promise.all((await serial(async () => infos(await loadProjects(), await load()))).map(withFound)))

  orca.panels.handle('projects.add', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const checked = checkProjectName(projects, fields(input).name)
      if (typeof checked === 'string') throw invalid(checked)
      const project: Project = {
        name: checked.name,
        color: colorIn(input) ?? randomProjectColor(),
        repo: repoIn(input, projects) ?? null,
        folder: null,
        createdAt: Date.now()
      }
      await orca.storage.set(PROJECTS_KEY, [...projects, project])
      return { ...project, open: 0, total: 0, sync: null }
    })
  )

  /** The repo named like `name`, when one is open in Orca: a renamed project keeps the folder it was guessed. */
  const repoNamed = async (name: string): Promise<string | null> => {
    const list = await orca.host.call('workspace.list').catch(() => null)
    return list?.workspaces.find((w) => w.project?.toLowerCase() === name.toLowerCase())?.project ?? null
  }

  /** The repo a folder request means: `repo` in `input`, else the project's linked repo, else the repo named like it. */
  const repoFor = async (input: unknown, project: Project): Promise<string> => {
    const { repo } = fields(input)
    if (repo !== undefined && repo !== null && (typeof repo !== 'string' || !repo.trim())) {
      throw invalid('repo must be a repository (`project`) from workspaces.list')
    }
    const name = (typeof repo === 'string' ? repo.trim() : null) ?? project.repo ?? (await repoNamed(project.name))
    if (!name) throw invalid(`Link ${project.name} to a repository first`)
    return name
  }

  /** Where `project` lands as `folder` in `repo`: that repo's local checkout and the absolute folder, or a refusal. */
  const placeIn = (project: Project, repo: string, folder: string, list: readonly Checkout[]): { root: string; dir: string } => {
    const place = resolveFolders([{ ...project, repo, folder }], list).get(project.name.toLowerCase())
    if (!place) throw invalid(`${repo} is not open on this computer in Orca`)
    return place
  }

  const OUTSIDE = 'links outside the repository, so it is not read or written'

  /** Whether `folder`, following links, leaves its checkout: nothing in it is then read, written or deleted. */
  const outsideRepo = async (folder: { root: string; dir: string }): Promise<boolean> => !(await insideRoot(folder.root.replace(/[\\/]+$/, ''), folder.dir))

  /** The `.md` names in the folder `project` would connect, null when it does not exist yet; refuses a taken repo or folder, and one that links outside. */
  const checkTarget = async (projects: readonly Project[], project: Project, repo: string, folder: string, list: readonly Checkout[]): Promise<string[] | null> => {
    const owner = repoOwner(projects, repo, project)
    if (owner) throw invalid(`${repo} is already linked to ${owner.name}`)
    const other = folderOwner(projects, repo, folder, project)
    if (other) throw invalid(`${repo}/${folder} is already connected to ${other.name}`)
    const place = placeIn(project, repo, folder, list)
    const { dir } = place
    if (await outsideRepo(place)) throw invalid(`${folder} ${OUTSIDE}`)
    return ctx.sync.listFolder(dir).catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code === 'ENOTDIR') throw invalid(`${folder} is a file, not a folder`)
      throw error
    })
  }

  /** The `folder` in `input`, tidied; null when none is given. */
  const folderIn = (input: unknown): string | null => {
    const { folder } = fields(input)
    if (folder === undefined) return null
    // Tidy only: the Connect page sends the project's own folder or a scanned one as it is, and a typed one already made Windows-safe.
    const cleaned = tidyFolder(folder)
    if (typeof cleaned !== 'string') throw invalid(cleaned.error)
    return cleaned
  }

  /** The folder a connect without one means: the project's own folder in that repo, else the one the repo's config declares, else the old default folder when only it exists there, else .dandori/todos. */
  const defaultFolder = async (project: Project, repo: string, list: readonly Checkout[]): Promise<string> => {
    if (project.folder && project.repo?.toLowerCase() === repo.toLowerCase()) return project.folder
    const root = placeIn(project, repo, TODO_DIR, list).root.replace(/[\\/]+$/, '')
    // An unreadable config refuses the connect (it may name another folder); one that does not parse is read as none, and shown by the read.
    const config = await readConfig(root)
    const declared = config && parseConfig(config.text, config.file)
    if (declared && !('error' in declared) && declared.todos) return declared.todos
    const exists = (folder: string): Promise<boolean> =>
      listMarkdown(`${root}/${folder}`).then(
        (names) => names !== null,
        // A folder that cannot be read is still there: never pass it over for the old one.
        () => true
      )
    return !(await exists(TODO_DIR)) && (await exists(LEGACY_TODO_DIR)) ? LEGACY_TODO_DIR : TODO_DIR
  }

  /** The repo's config: the first of its names that exists, with its text; null when there is none. Only a missing file counts as none: an unreadable one throws. */
  const readConfig = async (root: string): Promise<{ file: string; text: string } | null> => {
    for (const file of CONFIG_FILES) {
      const text = await readText(`${root.replace(/[\\/]+$/, '')}/${file}`, root).catch(() => {
        throw Object.assign(invalid(`${file} cannot be read`), { file })
      })
      // Without a byte order mark, which Windows PowerShell writes and `JSON.parse` refuses.
      if (text !== null) return { file, text: text.replace(/^\uFEFF/, '') }
    }
    return null
  }

  /** Writes `prefix` into the repo's `.dandori/config.json` (or its old name, when only that exists), keeping other keys and their order; creates the file. */
  const writeConfigPrefix = async (root: string, prefix: string): Promise<void> => {
    const found = await readConfig(root)
    const file = found?.file ?? CONFIG_FILE
    const path = `${root.replace(/[\\/]+$/, '')}/${file}`
    const text = found?.text ?? null
    let value: unknown = {}
    if (text !== null) {
      try {
        value = JSON.parse(text)
      } catch {
        throw invalid(`${file} is not valid JSON`)
      }
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw invalid(`${file} must be an object, such as { "prefix": "TASK" }`)
    }
    const cleanRoot = root.replace(/[\\/]+$/, '')
    if (!(await insideRoot(cleanRoot, path))) throw invalid(`${file} ${OUTSIDE}`)
    await writeAtomic(path, `${JSON.stringify({ ...(value as Record<string, unknown>), prefix }, null, 2)}\n`, { root: cleanRoot })
  }

  // Sets the prefix new to-dos get; the old one stays the project's, so its to-dos keep their addresses. A connected
  // project writes the prefix into its repo's config.
  orca.panels.handle('projects.setPrefix', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      const { prefix } = fields(input)
      if (typeof prefix !== 'string') throw invalid('prefix must be 2 to 6 uppercase letters or digits, starting with a letter')
      const state = setPrefix(await loadRefs(), project.name, prefix, projects.map((p) => p.name), await load())
      if ('error' in state) throw invalid(state.error)
      const value = state.prefixes[project.name.toLowerCase()]
      if (isConnected(project)) {
        const { root } = placeIn(project, project.repo, project.folder, await ctx.sync.checkouts())
        await writeConfigPrefix(root, value)
      }
      await orca.storage.set(REFS_KEY, state)
      return { name: project.name, prefix: value, next: state.next[value] ?? 1 }
    })
  )

  // A rename moves its to-dos and keeps their refs and the prefix; `repo: null` unlinks (and disconnects); a new repo reconnects the same folder there.
  // `codeFolder`: where its code is on this computer, a full path; empty or null clears it; one not found is kept and `codeFolderFound` says so.
  orca.panels.handle('projects.update', (input) => {
    const { rename } = fields(input)
    if (rename !== undefined && typeof rename !== 'string') throw invalid('rename must be the new name')
    if ('folder' in fields(input)) throw invalid('use projects.connect to change the folder')
    const codeFolder = codeFolderIn(input)
    const check = checkIn(input)
    return serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      const color = colorIn(input)
      const repo = repoIn(input, projects, project)
      const checked = rename === undefined ? { name: project.name } : checkProjectName(projects, rename, project)
      if (typeof checked === 'string') throw invalid(checked.replace(/^name/, 'rename'))
      const renamed = checked.name !== project.name
      const moved = checked.name.toLowerCase() !== project.name.toLowerCase()
      const relink = isConnected(project) && repo !== undefined && repo?.toLowerCase() !== project.repo.toLowerCase()
      const list = relink && repo ? await ctx.sync.checkouts() : []
      if (relink && repo && project.folder) await checkTarget(projects, project, repo, project.folder, list)
      const guessed = moved && repo === undefined && !project.repo && !repoOwner(projects, project.name, project) ? await repoNamed(project.name) : null
      const updated: Project = {
        ...project,
        name: checked.name,
        color: color ?? project.color,
        repo: repo === undefined ? (project.repo ?? guessed) : repo,
        folder: repo === null ? null : project.folder
      }
      if (codeFolder) updated.codeFolder = codeFolder
      else if (codeFolder === null) delete updated.codeFolder
      if (check) updated.check = check
      else if (check === null) delete updated.check
      const next = projects.map((p) => (p === project ? updated : p))
      if (relink) {
        await ctx.sync.flush()
        await ctx.sync.forget(project.name.toLowerCase())
      }
      if (!renamed) await orca.storage.set(PROJECTS_KEY, next)
      else {
        // Read before the note below, so a read that fails leaves none.
        const refs = await loadRefs()
        // Before the first write of it: a worker killed part way leaves this for the next one to finish (`finishRename`).
        await orca.storage.set(RENAME_KEY, { from: project.name, project: updated })
        try {
          await renameTo(project.name, updated, next)
        } catch (error) {
          await undoRename(project.name, updated.name, refs).catch((failed: unknown) => orca.log(`Could not take back a failed rename: ${message(failed)}`))
          throw error
        }
      }
      if (relink && repo) await ctx.sync.readFolders(resolveFolders(next, list), checked.name.toLowerCase())
      return (await infos([updated], await load()))[0]
    }).then(withFound)
  })

  /** Everything that follows a project from the name `from` to its new record `updated`; `next` is the projects with it. Safe to run again. */
  const renameTo = async (from: string, updated: Project, next: Project[]): Promise<void> => {
    const moved = updated.name.toLowerCase() !== from.toLowerCase()
    if (moved) {
      await ctx.sync.renameRecords(from.toLowerCase(), updated.name.toLowerCase())
      await orca.storage.set(REFS_KEY, renamePrefix(await loadRefs(), from, updated.name))
    }
    await save(renameTodos(await load(), from, updated.name), next)
    // Saved views focused on it follow; already inside `serial`, so not through `changeViews`.
    const views = renameViewProject(parseViews(await orca.storage.get(VIEWS_KEY)), from, updated.name)
    if (views) await orca.storage.set(VIEWS_KEY, views)
    await orca.storage.set(RENAME_KEY, null)
  }
  /**
   * A rename that failed before the project took its new name is taken back, so no later start replays it over what was
   * changed since. One whose new name is stored stays noted, and the next start finishes it.
   */
  const undoRename = async (from: string, to: string, refs: Awaited<ReturnType<typeof loadRefs>>): Promise<void> => {
    if (!(await loadProjects()).some((p) => p.name === from)) return
    const moved = to.toLowerCase() !== from.toLowerCase()
    const current = await load()
    if (current.some((t) => (moved ? t.project?.toLowerCase() === to.toLowerCase() : t.project === to))) {
      await writeChunked(orca.storage, STORAGE_KEY, renameTodos(current, to, from))
    }
    if (moved) {
      await ctx.sync.renameRecords(to.toLowerCase(), from.toLowerCase())
      await orca.storage.set(REFS_KEY, refs)
    }
    await orca.storage.set(RENAME_KEY, null)
  }
  const finishRename = async (): Promise<void> => {
    const pending = (await orca.storage.get(RENAME_KEY)) as { from?: unknown; project?: unknown } | null | undefined
    const [updated] = pending?.project ? parseProjects([pending.project]) : []
    if (!updated || typeof pending?.from !== 'string') return
    const projects = await loadProjects()
    const old = projects.find((p) => p.name === pending.from)
    // Already stored under its new name: its record stays as it is now.
    if (!old && !findProject(projects, updated.name)) return
    const next = old
      ? projects.filter((p) => p === old || p.name.toLowerCase() !== updated.name.toLowerCase()).map((p) => (p === old ? updated : p))
      : projects
    await renameTo(pending.from, updated, next)
  }

  // Its to-dos move to No project, connected or not, and no file is deleted. Its prefix is not given again.
  orca.panels.handle('projects.remove', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      await ctx.sync.flush()
      await ctx.sync.forget(project.name.toLowerCase())
      const removed = removeProject(await load(), projects, project)
      await orca.storage.set(REFS_KEY, retirePrefix(await loadRefs(), project.name))
      await save(removed.todos, removed.projects)
      return { removed: 1, moved: removed.moved }
    })
  )

  // The repo's folders that look like to-dos, best first; `repo` alone is enough, `name` adds that project's folder as current.
  orca.panels.handle('projects.folders', async (input) => {
    const { name, repo: given } = fields(input)
    if (name === undefined && (typeof given !== 'string' || !given.trim())) {
      throw invalid('repo must be a repository (`project`) from workspaces.list, or name a project from projects.list')
    }
    const project = name === undefined ? null : projectIn(await loadProjects(), input)
    // With no project named, a stand-in: only the repo matters for the scan.
    const place: Project = project ?? { name: '', color: 'gray', repo: null, folder: null, createdAt: 0 }
    const repo = project ? await repoFor(input, project) : (given as string).trim()
    const { root } = placeIn(place, repo, place.folder ?? TODO_DIR, await ctx.sync.checkouts())
    const { dirs, truncated } = await scanTree(root)
    const current = project?.repo?.toLowerCase() === repo.toLowerCase() ? project.folder : null
    // Counted as Connect reads them: it takes every file that parses as a to-do.
    return { repo, root, suggestions: rankFolders(dirs, current, true), truncated }
  })

  // Syncs the project with `folder` (default: its own folder, else .dandori/todos, or the old one when only it exists) in its repo: reads it, then writes its to-dos there; the same folder again reads it.
  const connectInSerial = async (input: unknown, create?: { name: string; repo: string }) => {
    await finishRename()
    await ctx.sync.migrate()
    const beforeProjects = await loadProjects()
    let projects = beforeProjects
    const created = Boolean(create && !findProject(projects, create.name))
    let project: Project
    if (created) {
      const taken = repoOwner(projects, create!.repo)
      if (taken) throw invalid(`${create!.repo} is already linked to ${taken.name}`)
      project = { name: create!.name, color: randomProjectColor(), repo: create!.repo, folder: null, createdAt: Date.now() }
      projects = [...projects, project]
    } else {
      project = projectIn(projects, input)
    }
    const given = folderIn(input)
    const repo = await repoFor(input, project)
    const list = await ctx.sync.checkouts()
    const folder = given ?? (await defaultFolder(project, repo, list))
    const names = await checkTarget(projects, project, repo, folder, list)
    await ctx.sync.flush()
    const key = project.name.toLowerCase()
    const sameRepo = project.repo?.toLowerCase() === repo.toLowerCase()
    // A new folder starts without records; so does a folder that is gone, which connecting creates again.
    if (!sameRepo || project.folder !== folder || names === null) await ctx.sync.forget(key)
    const updated: Project = { ...project, repo: sameRepo ? project.repo : repo, folder }
    const next = projects.map((p) => (p === project ? updated : p))
    await orca.storage.set(PROJECTS_KEY, next)
    try {
      const { summary, written } = await ctx.sync.readFolders(resolveFolders(next, list), key)
      ctx.sync.startPoll()
      return { project: (await infos([updated], await load()))[0], read: summary, written }
    } catch (error) {
      if (created) await orca.storage.set(PROJECTS_KEY, beforeProjects).catch(() => undefined)
      throw error
    }
  }
  const connect = (input: unknown, create?: { name: string; repo: string }) =>
    serial(() => connectInSerial(input, create)).then(projectFound)
  orca.panels.handle('projects.connect', (input) => connect(input))

  // Stops syncing: the project, its to-dos and the folder's files all stay.
  orca.panels.handle('projects.disconnect', (input) =>
    serial(async () => {
      const projects = await loadProjects()
      const project = projectIn(projects, input)
      if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
      await ctx.sync.flush()
      await ctx.sync.forget(project.name.toLowerCase())
      const updated: Project = { ...project, folder: null }
      await orca.storage.set(PROJECTS_KEY, projects.map((p) => (p === project ? updated : p)))
      return (await infos([updated], await load()))[0]
    }).then(withFound)
  )

  // Repo-declared folders: open repos whose `.dandori/config.json`, or the default folder, names a folder that exists are offered for connecting.
  const loadDefaultFolder = async (): Promise<string | null> => parseDefaultFolder(await orca.storage.get(DEFAULT_FOLDER_KEY))
  const loadDismissed = async (): Promise<string[]> => parseDismissed(await orca.storage.get(DISMISSED_KEY))

  /** Each open local repo's declared or default folder, once per repo, read from the checkout its folder would sync with. */
  const repoFolders = async (): Promise<RepoFolder[]> => {
    const list = await ctx.sync.checkouts()
    const fallback = await loadDefaultFolder()
    const found: RepoFolder[] = []
    for (const repo of new Map(list.map((c) => [c.project.toLowerCase(), c.project])).values()) {
      const place = resolveFolders([{ name: repo, color: 'gray', repo, folder: TODO_DIR, createdAt: 0 }], list).get(repo.toLowerCase())
      if (!place) continue
      const root = place.root.replace(/[\\/]+$/, '')
      // An unreadable config (locked, say) skips the repo this time rather than offering it without its config.
      const config = await readConfig(root).catch(() => undefined)
      if (config === undefined) continue
      const declared = config === null ? { todos: null } : parseConfig(config.text, config.file)
      if ('error' in declared) continue
      const folder = declared.todos ?? fallback
      if (!folder) continue
      // One that links outside the repo is not offered: connecting it is refused.
      const exists = await insideRoot(root, `${root}/${folder}`)
        .then(async (inside) => inside && (await listMarkdown(`${root}/${folder}`)) !== null)
        .catch(() => false)
      found.push({ repo, folder, source: declared.todos ? 'config' : 'default', exists, ...('project' in declared && declared.project ? { project: declared.project } : {}) })
    }
    return found
  }
  const offers = async () => {
    const busy = new Set((await load()).flatMap((t) => (t.project ? [t.project.toLowerCase()] : [])))
    return decideOffers(await repoFolders(), await loadProjects(), await loadDismissed(), busy)
  }

  orca.panels.handle('folders.offers', async () => ({ offers: await offers() }))

  // Connects every offer, or those of `repos`, as projects.connect does: the folder is read, its files are not rewritten; a missing project is created.
  orca.panels.handle('folders.connectOffers', async (input) => {
    const { repos } = fields(input)
    if (repos !== undefined && (!Array.isArray(repos) || repos.some((r) => typeof r !== 'string' || !r.trim()))) {
      throw invalid('repos must be repo names from folders.offers')
    }
    const all = await offers()
    const names = repos === undefined ? null : new Set((repos as string[]).map((r) => r.trim().toLowerCase()))
    for (const sent of (repos ?? []) as string[]) {
      if (!all.some((o) => o.repo.toLowerCase() === sent.trim().toLowerCase())) throw invalid(`${sent.trim()} has no to-do folder to connect any more. It may have been moved or removed.`)
    }
    const connected: ProjectInfo[] = []
    for (const offer of all.filter((o) => !names || names.has(o.repo.toLowerCase()))) {
      connected.push((await connect({ name: offer.project, repo: offer.repo, folder: offer.folder }, { name: offer.project, repo: offer.repo })).project)
    }
    return { connected }
  })

  orca.panels.handle('folders.dismissOffer', (input) => {
    const repo = textOf(input, 'repo', 'a repo name from folders.offers')
    return serial(async () => {
      const dismissed = await loadDismissed()
      if (dismissed.some((r) => r.toLowerCase() === repo.toLowerCase())) return { dismissed }
      const next = [...dismissed, repo]
      await orca.storage.set(DISMISSED_KEY, next)
      return { dismissed: next }
    })
  })

  // An empty folder clears it.
  orca.panels.handle('folders.setDefault', (input) => {
    const { folder } = fields(input)
    if (folder !== null && typeof folder !== 'string') throw invalid('folder must be a folder inside the repo, such as agent/todos, or null')
    const cleaned = typeof folder === 'string' && folder.trim() ? cleanFolder(folder) : null
    if (cleaned !== null && typeof cleaned !== 'string') throw invalid(cleaned.error)
    return serial(async () => {
      await orca.storage.set(DEFAULT_FOLDER_KEY, cleaned)
      return { folder: cleaned }
    })
  })

  orca.panels.handle('folders.default', async () => ({ folder: await loadDefaultFolder() }))


  // Pastes a brief for converting the connected folder's files that do not parse into an agent already running in a terminal.
  orca.panels.handle('projects.convert', async (input) => {
    const project = projectIn(await loadProjects(), input)
    const terminalId = textOf(input, 'terminalId', 'a terminal id from agents.running')
    if (!isConnected(project)) throw invalid(`${project.name} is not connected to a folder`)
    const statuses = await ctx.sync.loadStatus()
    const key = project.name.toLowerCase()
    const files = briefFiles((Object.hasOwn(statuses, key) ? statuses[key].problems : undefined) ?? [])
    if (!files.length) throw invalid(`${project.folder} has no files that need converting`)
    const agent = await ctx.agents.agentIn(terminalId)
    const brief = convertBrief({ repo: project.repo, folder: project.folder, project: project.name, files })
    await ctx.agents.pasteInto(agent, asPaste(brief), 'the conversion brief')
    return { sent: true, files: files.length }
  })

  // Connects the folder like projects.connect, then pastes a brief for gathering the repo's existing to-do lists into an agent already running in a terminal.
  orca.panels.handle('projects.setup', async (input) => {
    const terminalId = textOf(input, 'terminalId', 'a terminal id from agents.running')
    const agent = await ctx.agents.agentIn(terminalId)
    const { project, read, written } = await connect(input)
    const brief = setupBrief({ repo: project.repo ?? '', folder: project.folder ?? TODO_DIR, project: project.name })
    await ctx.agents.pasteInto(agent, asPaste(brief), 'the setup brief')
    return { project, read, written, sent: true }
  })


  return {
    OUTSIDE,
    projectIn,
    colorIn,
    repoIn,
    folderFound,
    infos,
    withFound,
    projectFound,
    outsideRepo,
    readConfig,
    connect,
    finishRename,
    loadDefaultFolder
  }
}
