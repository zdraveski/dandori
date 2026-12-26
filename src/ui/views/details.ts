// To-do details layout, metadata controls, markdown viewer, conflicts, activity, effort, and dates.
import type { Entry } from '../../activity'
import { minutesText, tokensText } from '../../effort'
import type { CodeFolder } from '../../codefolder'
import {
  childrenOf,
  isDone,
  parentOf,
  repoLabel,
  STATUS_NAME,
  STATUSES,
  TAG_COLORS,
  tagColor,
  type Priority,
  type Status,
  type TagColor,
  type TextField,
  type Todo,
  WAIT_FOR_MAX
} from '../../model'
import { dueInput, dueText } from '../../due'
import { nextDue, repeatText } from '../../repeat'
import { REPLY_CHIPS } from '../../reply-chips'
import { isConnected, type Project } from '../../projects'
import type { FileTodo, FolderStatus } from '../../todofile'
import { icon16, MARK } from '../icons'
import { describeLink, linkChip } from '../links'
import { esc, renderMarkdown } from '../markdown'
import {
  Colors,
  MONTHS,
  PRIORITY_COLOR,
  PRIORITY_NAME,
  STATUS_COLOR,
  X_ICON,
  agentName,
  ago,
  canNest,
  hasCaps,
  refHtml,
  statusIcon,
  type MenuItem
} from './primitives'
import { FOLDER_FROM, isNonWindowsBrowser, WARN_ICON } from './header-sections'
import { empty } from './list-board'
import { counted, PENCIL_ICON, PLUS_ICON, plural, type Offer } from './pages'
import { SEND_ICON } from './agent-panel'

/** An example absolute code folder path valid under cleanCodeFolder on the current platform. */
export const codeFolderExample = (win = !isNonWindowsBrowser()): string => (win ? 'C:\\Code\\web' : '/home/you/code/web')

/** The details' Code folder field, while empty: where the folder used anyway comes from, then the folder (a narrow field cuts the path, not the source), else a platform-appropriate example. */
export const codeFolderPlaceholder = (inherited: CodeFolder | null, win = !isNonWindowsBrowser()): string =>
  inherited && inherited.from !== 'todo' ? `${FOLDER_FROM[inherited.from]}: ${shortPath(inherited.path)}` : `Where its code is, such as ${codeFolderExample(win)}`

/** A long path as its start, … and its last two folders. */
export function shortPath(path: string): string {
  const sep = path.includes('\\') ? '\\' : '/'
  const parts = path.split(/[\\/]/)
  if (path.length <= 32 || parts.length <= 4) return path
  return [parts[0] || sep, '…', ...parts.slice(-2)].join(sep).replace(/^([\\/])\1/, '$1')
}

/** The panel's way out of a to-do: to the list, or back to the Standup report or Calendar it was opened from. */
export type DetailsFrom = 'Standup report' | 'Calendar' | null
export function detailsBackHtml(from: DetailsFrom): string {
  const [action, to, label] = from ? ['page-back', from, from] : ['close', 'the list', 'To-dos']
  return `<button class="back" type="button" data-action="${action}" title="Back to ${to} (Esc)">${MARK.chevronLeft}${label}</button>`
}

/** The due date's quick picks: a word `dueInput` reads, and its button's label. Next week is 7 days from today. */
export const DUE_PICKS = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['in-a-week', 'Next week']] as const

/** What a quick pick's tooltip says: the day it would set. */
export function dueTip(word: string, now: number): string {
  const day = dueInput(word, now) ?? word
  const [year, month, date] = day.split('-').map(Number)
  return `Due ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(year, month - 1, date).getDay()]} ${dueText(day, now)}`
}

/** app.ts fills in the editable parts. */
export function detailsHtml(todo: Todo, mode: 'panel' | 'board', from: DetailsFrom = null, duplicating = false): string {
  const nav =
    mode === 'panel'
      ? detailsBackHtml(from)
      : `<button class="icon-btn close" type="button" data-action="close" aria-label="Close" title="Close (Esc)">${MARK.close}</button>`
  // Board drawer puts #d-ref left, #d-step next, divider, and Close (×) at the far top-right to prevent stepper misclicks.
  const navBar =
    mode === 'board'
      ? `<div class="d-nav"><span id="d-ref" class="d-ref"></span><span id="d-saved" class="d-saved" aria-live="polite"></span><span id="d-step" class="d-step" role="group" aria-label="Step through the list"></span><span class="d-nav-sep" aria-hidden="true"></span>${nav}</div>`
      : `<div class="d-nav">${nav}<span id="d-saved" class="d-saved" aria-live="polite"></span><span id="d-ref" class="d-ref"></span><span id="d-step" class="d-step" role="group" aria-label="Step through the list"></span></div>`
  return `${navBar}
<h1 id="d-heading" class="sr-only">${esc(todo.title || 'To-do details')}</h1>
<textarea id="d-title" class="d-title" aria-label="Title" maxlength="300" rows="1" spellcheck="false">${esc(todo.title)}</textarea>
<div id="d-sync" class="d-sync"></div>
<div id="d-description" class="md-field" data-field="description"></div>
<div id="d-progress"></div>
<div class="props d-agent-sec">
  <div class="prop prop-top"><span class="prop-name">Agent</span><div class="prop-value agent-edit"><div id="d-evidence"></div><div id="d-sessions"></div><div class="d-reply" id="d-reply" hidden><textarea id="d-reply-text" rows="2" maxlength="4000" aria-label="Reply to the agent" placeholder="Answer it, or ask for a change"></textarea><button class="text-btn" type="button" data-action="reply-send" data-id="${esc(todo.id)}">${SEND_ICON}<span>Send to its agent</span></button><div class="d-reply-chips" role="group" aria-label="Quick replies">${REPLY_CHIPS.map((c) => `<button class="text-btn reply-chip" type="button" data-action="reply-chip" data-value="${esc(c)}">${esc(c)}</button>`).join('')}</div></div><div class="agent-next" id="d-agent"></div></div></div>
  <details class="d-prompt" id="d-prompt"><summary>Prompt</summary><select id="d-template" aria-label="Template"></select><textarea id="d-prompt-text" rows="6" maxlength="20000" aria-label="Prompt for Start" spellcheck="false"></textarea><p>Start adds the code folder line and, with Agent reports on, the report instructions.</p><div class="d-prompt-row"><button class="text-btn" type="button" data-action="prompt-reset">Reset</button><input id="d-template-name" maxlength="60" aria-label="Template name" placeholder="Template name"><button class="text-btn" type="button" data-action="template-save">Save as template</button><button class="text-btn" type="button" data-action="template-delete">Delete template</button></div></details>
</div>
<section id="d-subs-wrap" class="d-subs"><div id="d-subs"></div><label class="sub-add">${PLUS_ICON}<input id="d-sub-add" class="tag-add" placeholder="Add sub-issue" maxlength="300" autocomplete="off" aria-label="Add a sub-issue" /></label></section>
<div class="props">
  <div class="prop"><span class="prop-name">Status</span><span class="prop-value chips" id="d-status" role="radiogroup" aria-label="Status"></span></div>
  <div class="prop"><span class="prop-name">Priority</span><span class="prop-value chips" id="d-priority" role="radiogroup" aria-label="Priority"></span></div>
  <div class="prop prop-top" id="d-due-row"><span class="prop-name">Due</span><div class="prop-value due-edit">
    <input id="d-due" class="tag-add folder-input" type="date" aria-label="Due date" min="1000-01-01" max="9999-12-31" />
    <button id="d-due-clear" class="text-btn" type="button" data-action="due-clear" aria-label="Clear due date" title="Clear due date" hidden>Clear</button>
    <span class="due-picks" role="group" aria-label="Set the due date to">${DUE_PICKS.map(([word, label]) => `<button class="text-btn due-pick" type="button" data-action="due-pick" data-value="${word}">${label}</button>`).join('')}</span>
    <p id="d-due-error" class="error" role="alert" hidden></p>
  </div></div>
  <div class="prop prop-top" id="d-effort-row"><span class="prop-name">Time</span><div class="prop-value due-edit effort-edit">
    <input id="d-estimate" class="tag-add folder-input" autocomplete="off" aria-label="Estimate" placeholder="Estimate, e.g. 2h" maxlength="12" />
    <span id="d-spent" class="effort-spent"></span>
    <p id="d-estimate-error" class="error" role="alert" hidden></p>
  </div></div>
  <details class="d-more" id="d-more"><summary>Repeat and waiting</summary>
  <div class="prop prop-top" id="d-repeat-row"><span class="prop-name">Repeat</span><div class="prop-value due-edit">
    <span class="chips" id="d-repeat" role="radiogroup" aria-label="Repeat"></span>
    <input id="d-repeat-custom" class="tag-add" aria-label="Repeat every: a count and d, w, m or y" placeholder="Or every 2w, 3m…" maxlength="4" />
    <p id="d-repeat-note" class="repeat-note" aria-live="polite" hidden></p>
    <p id="d-repeat-error" class="error" role="alert" hidden></p>
  </div></div>
  <div class="prop prop-top" id="d-wait-row"><span class="prop-name">Waiting on</span><div class="prop-value wait-edit" role="group" aria-label="Waiting on">
    <input id="d-wait-for" class="tag-add folder-input" autocomplete="off" aria-label="Waiting for: who or what" placeholder="Who or what" maxlength="${WAIT_FOR_MAX}" />
    <label class="wait-field"><span class="wait-name" aria-hidden="true">Until</span><input id="d-wait-until" class="tag-add folder-input" type="datetime-local" aria-label="Waiting until" /></label>
    <div class="wait-field parent-edit"><span class="wait-name" aria-hidden="true">After</span><span id="d-wait-by" class="parent-value"></span><input id="d-wait-find" class="tag-add parent-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-label="After another to-do" placeholder="Another to-do…" maxlength="60" /><span id="d-wait-menu" class="project-menu"></span></div>
    <p id="d-wait-note" class="wait-note" aria-live="polite" hidden></p>
    <p id="d-wait-error" class="error" role="alert" hidden></p>
    <button id="d-wait-clear" class="text-btn wait-clear" type="button" data-action="wait-clear" hidden>Clear wait</button>
  </div></div>
  </details>
  <div class="prop prop-top" id="d-blocks-row" hidden><span class="prop-name">Blocks</span><div class="prop-value blocks-list" id="d-blocks"></div></div>
  <div class="prop"><span class="prop-name">Project</span><span class="prop-value project-edit"><span id="d-project-dot"></span><input id="d-project" class="tag-add project-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-label="Project" placeholder="Add to a project" maxlength="60" /><span id="d-project-menu" class="project-menu"></span></span></div>
  <div class="prop" id="d-parent-row"><span class="prop-name">Parent</span><span class="prop-value parent-edit"><span id="d-parent" class="parent-value"></span><input id="d-parent-find" class="tag-add parent-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-label="Make sub-issue of" placeholder="Make sub-issue of…" maxlength="60" /><span id="d-parent-menu" class="project-menu"></span></span></div>
  <div class="prop prop-top"><span class="prop-name">Labels</span><span class="prop-value labels-edit"><span id="d-labels" class="labels"></span><input id="d-tag-add" class="tag-add" aria-label="Add a label" placeholder="Add label" maxlength="40" /></span></div>
  <div id="d-palette"></div>
  <div class="prop prop-top"><span class="prop-name">Links</span><span class="prop-value links-edit"><span id="d-links" class="links"></span><input id="d-link-add" class="tag-add link-add" aria-label="Add a link" placeholder="Paste a link or owner/repo#123" /><p id="d-link-error" class="error" role="alert" hidden></p></span></div>
  <div class="prop"><span class="prop-name">Code folder</span><span class="prop-value folder-edit"><input id="d-code-folder" class="tag-add folder-input" autocomplete="off" spellcheck="false" aria-label="Code folder" placeholder="${esc(codeFolderPlaceholder(null))}" maxlength="400" /><p id="d-code-folder-error" class="error" role="alert" hidden></p></span></div>
  <div class="prop" id="d-file-row" hidden><span class="prop-name">File</span><span class="prop-value file-edit" id="d-file"></span></div>
  <div id="d-dates"></div>
</div>
<section class="d-notes"><h2 class="d-section">Notes</h2><div id="d-notes" class="md-field" data-field="notes"></div></section>
<details class="d-activity" id="d-activity"><summary>Activity</summary><ol class="activity-list" id="d-activity-list"></ol></details>
<div class="d-foot"><button class="text-btn" type="button" data-action="duplicate" data-id="${esc(todo.id)}"${duplicating ? ' disabled aria-disabled="true"' : ''}>${MARK.duplicate}${duplicating ? 'Duplicating…' : 'Duplicate'}</button><button class="text-btn danger" type="button" data-action="delete" data-id="${esc(todo.id)}">${MARK.trash}Delete to-do</button></div>`
}

/** The Activity fold's lines, newest first: what changed, who when known, and when. Null while the log is being read; `failed`: it could not be. */
export function activityHtml(entries: readonly Entry[] | null, now: number, failed = false): string {
  if (failed) return '<li class="activity-empty" role="status">Could not read the activity. <button class="text-btn" type="button" data-action="activity-retry">Retry</button></li>'
  if (!entries) return '<li class="activity-empty">Loading…</li>'
  if (!entries.length) return '<li class="activity-empty">Nothing recorded yet: changes from now on show here.</li>'
  return [...entries]
    .reverse()
    .map((e) => {
      const when = new Date(e.at)
      return `<li><span class="activity-what">${esc(e.what)}${e.by ? ` <span class="activity-by">by ${esc(e.by)}</span>` : ''}</span><time class="activity-at" datetime="${when.toISOString()}" title="${esc(when.toLocaleString())}">${ago(e.at, now)}</time></li>`
    })
    .join('')
}

/** The agent time and estimated tokens of finished runs next to the estimate: `Agent time 1h 20m · ~48k tokens`, and when past the estimate, `over the 1h estimate`. Empty with neither. */
export function spentText(spentMs: number, estimateMinutes: number | null, tokens = 0): string {
  const parts: string[] = []
  if (spentMs > 0) {
    const minutes = Math.round(spentMs / 60_000)
    const time = minutes < 1 ? 'under 1m' : minutesText(minutes)
    parts.push(`Agent time ${time}${estimateMinutes && minutes > estimateMinutes ? `, over the ${minutesText(estimateMinutes)} estimate` : ''}`)
  }
  const tok = tokensText(tokens)
  if (tok) parts.push(tok)
  return parts.join(' · ')
}

/** Rich HTML version of `spentText` with warning styling on overruns and provenance when no session is currently linked. */
export function spentHtml(spentMs: number, estimateMinutes: number | null, hasSession = true, tokens = 0): string {
  const tok = tokensText(tokens)
  if (!(spentMs > 0)) return tok ? `<span class="effort-tokens">${esc(tok)}</span>` : ''
  const minutes = Math.round(spentMs / 60_000)
  const time = minutes < 1 ? 'under 1m' : minutesText(minutes)
  const prefix = hasSession ? 'Agent time' : 'Previous agent time'
  const over = Boolean(estimateMinutes && minutes > estimateMinutes)
  const text = `${prefix} ${time}${over ? `, over the ${minutesText(estimateMinutes!)} estimate` : ''}`
  const timePart = over ? `<span class="effort-over">${WARN_ICON}${esc(text)}</span>` : esc(text)
  return tok ? `${timePart}<span class="effort-tokens"> · ${esc(tok)}</span>` : timePart
}

export function detailsStatusHtml(todo: Todo): string {
  return STATUSES.map((s) => {
    const on = todo.status === s
    return `<button class="chip${on ? '' : ' is-off'}" type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-color="${STATUS_COLOR[s]}" data-action="set-status" data-value="${s}">${STATUS_NAME[s]}</button>`
  }).join('')
}

export function detailsPriorityHtml(todo: Todo): string {
  return (['high', 'med', 'low', 'none'] as const)
    .map((p) => {
      const on = (todo.priority ?? 'none') === p
      const color = p === 'none' ? 'gray' : PRIORITY_COLOR[p]
      return `<button class="chip${on ? '' : ' is-off'}" type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-color="${color}" data-action="set-priority" data-value="${p}">${p === 'none' ? 'None' : PRIORITY_NAME[p]}</button>`
    })
    .join('')
}

export function detailsRepeatHtml(todo: Todo): string {
  const rules = ['none', 'daily', 'weekly', 'monthly', 'yearly']
  // A counted rule, such as 2w, gets a chip of its own while it is set.
  if (todo.repeat && !rules.includes(todo.repeat)) rules.push(todo.repeat)
  return rules
    .map((rule) => {
      const on = (todo.repeat ?? 'none') === rule
      return `<button class="chip${on ? '' : ' is-off'}" type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-color="${rule === 'none' ? 'gray' : 'blue'}" data-action="set-repeat" data-value="${esc(rule)}">${rule === 'none' ? 'None' : esc(repeatText(rule))}</button>`
    })
    .join('')
}

/** Under Repeat: picking a rule changes nothing else until the to-do is done, so this says what happens then. */
export function repeatNote(todo: Pick<Todo, 'repeat' | 'due'>, now: number): string {
  return todo.repeat ? `If done today, a new copy is due ${dueText(nextDue(todo.due, todo.repeat, now), now)}.` : ''
}

/** Under Waiting on: where the to-do is listed now and what ends the wait. A typed name stays until cleared; the rest lets go by itself. */
export function waitNote(todo: Pick<Todo, 'wait'>): string {
  const wait = todo.wait
  if (!wait) return ''
  const end = wait.for ? 'you clear it' : wait.by && wait.until ? 'that to-do is done and the time has passed' : wait.by ? 'that to-do is done' : 'that time'
  return `Listed under On hold until ${end}.`
}

/** `promote`: each checklist item gets a button that turns it into a sub-issue. */
export function markdownViewHtml(field: TextField, markdown: string, promote = false): string {
  const prompt = field === 'description' ? 'Add a description…' : 'Add notes…'
  if (!markdown.trim()) {
    return `<button class="md-empty" type="button" data-action="edit-field" data-field="${field}">${prompt}</button>`
  }
  const html = renderMarkdown(markdown, field)
  const body = promote
    ? html.replace(
        /(<li class="md-task[^>]*>[\s\S]*?data-index="(\d+)"[\s\S]*?)<\/li>/g,
        (_, item: string, index: string) => {
          const plain = (/<\/button><span>([\s\S]*)<\/span>$/.exec(item)?.[1] ?? '').replace(/<[^>]+>/g, '').trim()
          const label = plain ? `Turn into sub-issue: ${plain}` : 'Turn into sub-issue'
          return `${item}<button class="promote" type="button" data-action="promote-item" data-field="${field}" data-index="${index}" aria-label="${label}" title="Turn into sub-issue">${SUB_ICON}</button></li>`
        }
      )
    : html
  // Clicking non-link, non-checklist text opens the editor directly (matching Notes); double-click and the pencil button work too.
  const name = field === 'description' ? 'description' : 'notes'
  return (
    `<div class="md" data-click-edit="edit-field" data-dblclick="edit-field" data-field="${field}" title="Click to edit">${body}</div>` +
    `<button class="md-edit" type="button" data-action="edit-field" data-field="${field}" aria-label="Edit ${name}" title="Edit">${PENCIL_ICON}</button>`
  )
}

const SUB_ICON = MARK.subIssue

/** The Sub-issues section of a parent's details: a count, each child with its status icon, and a quiet note once all are done; empty without sub-issues. */
export function subIssuesHtml(todo: Todo, children: readonly Todo[]): string {
  if (children.length === 0) return ''
  const done = children.filter(isDone).length
  const n = `<span class="n">${done}/${children.length}</span>`
  const allDone = done === children.length && !isDone(todo) ? '<span class="subs-done">All sub-issues done</span>' : ''
  const rows = children
    .map(
      (c) =>
        `<div class="sub-row${isDone(c) ? ' is-done' : ''}">${statusIcon(c)}<button class="sub-title" type="button" data-action="open" data-id="${esc(c.id)}" title="Open ${esc(c.title)}"><span class="title-text">${esc(c.title)}</span></button>${refHtml(c, 'row-ref')}</div>`
    )
    .join('')
  return `<h2 class="d-section subs-head">Sub-issues${n}${allDone}</h2><div class="sub-list">${rows}</div>`
}

/** The Parent property: the parent's address and title, which open it, and × to detach. */
export const parentLinkHtml = (parent: Todo, x = { action: 'parent-detach', verb: 'Detach from', title: 'Detach' }): string =>
  `<button class="parent-link" type="button" data-action="open" data-id="${esc(parent.id)}" title="Open ${esc(parent.title)}">${parent.ref ? `<span class="parent-ref">${esc(parent.ref)}</span>` : ''}<span class="parent-title">${esc(parent.title)}</span></button><button class="label-x" type="button" data-action="${x.action}" aria-label="${x.verb} ${esc(parent.ref || parent.title)}" title="${x.title}">${X_ICON}</button>`

/** Open to-dos `todo` can become a sub-issue of, narrowed by `typed` (title or address). */
export function parentItems(todos: readonly Todo[], todo: Todo, typed: string): MenuItem[] {
  const q = typed.trim().toLowerCase()
  return todos
    .filter((t) => !isDone(t) && canNest(todos, todo.id, t.id) && (!q || t.title.toLowerCase().includes(q) || t.ref.toLowerCase().includes(q)))
    .slice(0, 50)
    .map((t) => ({ value: t.id, label: t.title, ...(t.ref ? { hint: t.ref } : {}) }))
}

export function detailsLinksHtml(todo: Todo): string {
  return todo.links
    .map(
      (href) =>
        `<span class="link-item">${linkChip(href, 'full')}<button class="label-x" type="button" data-action="link-remove" data-href="${esc(href)}" aria-label="${esc(`Remove link ${describeLink(href).label}`)}">${X_ICON}</button></span>`
    )
    .join('')
}

export function detailsLabelsHtml(todo: Todo, colors: Colors, paletteFor: string | null): string {
  return todo.tags
    .map((tag) => {
      const t = esc(tag)
      return `<span class="label${hasCaps(tag) ? ' has-caps' : ''}${paletteFor === tag ? ' is-picking' : ''}" data-color="${esc(tagColor(tag, colors))}"><button class="label-name" type="button" data-action="tag-palette" data-tag="${t}" aria-expanded="${paletteFor === tag}" aria-label="${t}, change colour" title="Change colour">${t}</button><button class="label-x" type="button" data-action="tag-remove" data-tag="${t}" aria-label="Remove label ${t}">${X_ICON}</button></span>`
    })
    .join('')
}

/** Swatches for a label, or for a project with `action` = `project-color`. */
export function paletteHtml(tag: string, current: TagColor, action = 'tag-color'): string {
  const swatches = TAG_COLORS.map(
    (c) =>
      `<button class="swatch${c === current ? ' is-on' : ''}" type="button" data-color="${c}" data-action="${action}" data-tag="${esc(tag)}" data-value="${c}" aria-label="${c}" title="${c}" aria-pressed="${c === current}"></button>`
  ).join('')
  // Only a label's colour can be cleared; a project always has one.
  const clear = action === 'tag-color' ? `<button class="text-btn palette-clear" type="button" data-action="${action}" data-tag="${esc(tag)}" data-value="">Clear colour</button>` : ''
  return `<div class="palette" role="group" aria-label="Colour for ${esc(tag)}">${swatches}${clear}</div>`
}

export const BACK_ICON = MARK.chevronLeft
export const CLOSE_ICON = MARK.close
export const NEXT_ICON = MARK.chevronRight
export const DOTS_ICON = '<svg class="dots" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="0.9"/><circle cx="8" cy="8" r="0.9"/><circle cx="12.5" cy="8" r="0.9"/></svg>'

/** One quiet line over the list: `2 repos keep to-dos in agent/todos · Connect · ×`; nothing without offers. */
export function offersBarHtml(offers: readonly Offer[], busy = false): string {
  if (offers.length === 0) return ''
  const folders = new Set(offers.map((o) => o.folder))
  const where = folders.size === 1 ? `to-dos in ${offers[0].folder}` : 'to-do folders'
  const text = offers.length === 1 ? `${repoLabel(offers[0].repo)} keeps ${where}` : `${offers.length} repos keep ${where}`
  const title = offers.map((o) => `${repoLabel(o.repo)}/${o.folder} → ${o.project}`).join('\n')
  return `<div class="offers" role="status"><span class="offers-text" title="${esc(title)}">${esc(text)}</span><span class="offers-actions"><button class="link-btn offers-connect" type="button" data-action="offers-connect"${busy ? ' disabled' : ''}>${busy ? 'Connecting…' : 'Connect'}</button><button class="offers-dismiss" type="button" data-action="offers-dismiss" title="Don't offer ${offers.length === 1 ? 'it' : 'these'} again"${busy ? ' disabled' : ''}>Dismiss</button></span></div>`
}

/** A connected folder's problem, with the project it belongs to. */
export type ProblemEntry = FolderStatus['problems'][number] & { project: string }

export const problemWhere = (p: { file: string; line?: number }): string => (p.line ? `${p.file}:${p.line}` : p.file)
export const isWarning = (p: { level?: 'error' | 'warning' }): boolean => p.level === 'warning'
const CODE_SPAN = /`([^`\n]+)`/
/** A problem message, escaped, each `…` span as inline code; an unpaired backtick stays as text. */
export const messageHtml = (text: string): string =>
  text
    .split(CODE_SPAN)
    .map((part, i) => (i % 2 ? `<code class="msg-code">${esc(part)}</code>` : esc(part)))
    .join('')
/** The same message for a tooltip: plain text, without the backticks. */
export const messageText = (text: string): string => text.split(CODE_SPAN).join('')

/** What problems say in a few words: `2 lines not read · 1 file not read · 1 warning`; an error without a line counts its file. */
export function problemCounts(problems: readonly { file: string; level?: 'error' | 'warning'; line?: number }[]): string[] {
  const errors = problems.filter((p) => !isWarning(p))
  const lines = errors.filter((p) => p.line).length
  const files = new Set(errors.filter((p) => !p.line).map((p) => p.file)).size
  const warnings = problems.length - errors.length
  return [lines ? `${plural(lines, 'line')} not read` : '', files ? `${plural(files, 'file')} not read` : '', warnings ? plural(warnings, 'warning') : ''].filter(Boolean)
}

/** One quiet line under the offers bar: `todo-list.md: 2 lines not read · 1 warning · Show`; Show lists `file:line — message` with Open. Nothing without problems. */
export function problemsBarHtml(problems: readonly ProblemEntry[], open = false): string {
  if (problems.length === 0) return ''
  const files = new Set(problems.map((p) => `${p.project.toLowerCase()}\n${p.file}`))
  const text = `${files.size === 1 ? `${problems[0].file}: ` : ''}${problemCounts(problems).join(' · ')}`
  const rows = problems.map((p) => `${problemWhere(p)} — ${messageText(p.error)}`)
  const toggle = `<button class="link-btn problems-show" type="button" data-action="problems-show" aria-expanded="${open}">${open ? 'Hide' : 'Show'}</button>`
  const reload = open ? `<span class="offers-sep" aria-hidden="true">·</span><button class="link-btn problems-reload" type="button" data-action="refresh">Reload</button>` : ''
  const projects = open && problems.some((p) => !p.line && !isWarning(p)) ? `<span class="offers-sep" aria-hidden="true">·</span><button class="link-btn problems-projects" type="button" data-action="open-projects">Fix in Projects</button>` : ''
  const head = `<div class="problems-head">${WARN_ICON}<span class="problems-text" title="${esc(rows.join('\n'))}">${esc(text)}</span><span class="offers-sep" aria-hidden="true">·</span>${toggle}${reload}${projects}</div>`
  if (!open) return `<div class="problems" role="status">${head}</div>`
  const list = problems
    .map((p) => {
      const where = problemWhere(p)
      return `<li class="problem-row${isWarning(p) ? ' is-warning' : ''}"><span class="problem-where" title="${esc(`${p.project}: ${where}`)}">${esc(where)}</span><span class="problem-msg" title="${esc(messageText(p.error))}">— ${messageHtml(p.error)}</span><button class="link-btn problem-open" type="button" data-action="problem-open" data-tag="${esc(p.project)}" data-value="${esc(p.file)}">Open</button></li>`
    })
    .join('')
  return `<div class="problems is-open" role="status">${head}<ul class="problem-list">${list}</ul></div>`
}

/** A small line per problem naming the to-do's address: `Line 12 in todo-list.md: parent WEB-99 not found`. */
export function detailsProblemHtml(todo: Todo, problems: readonly FolderStatus['problems'][number][]): string {
  if (!todo.ref) return ''
  const ref = todo.ref.toUpperCase()
  return problems
    .filter((p) => p.ref?.toUpperCase() === ref)
    .map((p) => {
      const where = `${p.line ? `Line ${p.line} in ${p.file}` : `In ${p.file}`}: `
      return `<p class="d-problem${isWarning(p) ? ' is-warning' : ''}" title="${esc(where + messageText(p.error))}">${esc(where)}${messageHtml(p.error)}</p>`
    })
    .join('')
}

/** How the unsaved edit names each field, as the details rows do; text fields only say they changed. */
const EDIT_PART: Partial<Record<keyof FileTodo, (m: FileTodo) => string>> = {
  title: (m) => `title “${m.title}”`,
  status: (m) => `status ${STATUS_NAME[m.status]}`,
  priority: (m) => `priority ${PRIORITY_NAME[m.priority ?? 'none']}`,
  tags: (m) => (m.tags.length ? `labels ${m.tags.join(', ')}` : 'no labels'),
  links: () => 'links changed',
  parent: (m) => (m.parent ? `parent ${m.parent}` : 'no parent'),
  description: () => 'description changed',
  notes: () => 'notes changed',
  due: (m) => (m.due ? `due ${m.due}` : 'no due date'),
  repeat: (m) => (m.repeat ? `repeat ${m.repeat}` : 'no repeat'),
  wait: (m) => (m.wait ? 'waiting changed' : 'no longer waiting'),
  doneBy: (m) => (m.doneBy ? `done by ${m.doneBy}` : 'done by nobody')
}

/** The edit the write pass skipped because the file changed, and what it was (`fields`, from `mine`): Use mine writes it, Keep file drops it. */
export function conflictNoticeHtml(id: string, conflict: { file: string; mine: FileTodo; fields?: readonly (keyof FileTodo)[] } | null): string {
  if (!conflict) return ''
  const i = esc(id)
  const parts = [...new Set(conflict.fields ?? [])].flatMap((f) => {
    const part = EDIT_PART[f]
    return part ? [`<span class="conflict-part${f === 'title' ? ' is-title' : ''}">${esc(part(conflict.mine))}</span>`] : []
  })
  const edit = parts.length ? `<span class="conflict-edit"><span class="conflict-lead">Your edit:</span>${parts.join('<span class="offers-sep" aria-hidden="true">·</span>')}</span>` : ''
  return `<div class="d-conflict" role="alert"><span class="conflict-body"><span class="conflict-text" title="${esc(conflict.file)}">Changed in the file while you were editing; your edit was not saved.</span>${edit}</span><span class="conflict-actions"><button class="link-btn" type="button" data-action="conflict-mine" data-id="${i}">Use mine</button><button class="link-btn" type="button" data-action="conflict-file" data-id="${i}">Keep file</button></span></div>`
}


/** A connected to-do's file, repo-relative, with Open; a list item names its list and address (`agent/todos/todo-list.md › GEN-4`), with Open and Move to its own file on a line under it; nothing for a to-do kept only in Dandori. */
export function detailsFileHtml(todo: Todo, project: Project | undefined, file: string | null, list = false): string {
  if (!project?.folder || !isConnected(project) || !file) return ''
  const path = `${project.folder}/${file.slice(file.lastIndexOf('/') + 1)}`
  const id = esc(todo.id)
  if (!list) return `<span class="file-path" title="${esc(path)}"><bdi>${esc(path)}</bdi></span><button class="text-btn file-open" type="button" data-action="file-open" data-id="${id}">Open</button>`
  const shown = todo.ref ? `${path} › ${todo.ref}` : path
  return `<span class="file-path" title="${esc(shown)}"><bdi>${esc(shown)}</bdi></span><span class="file-actions"><button class="text-btn file-open" type="button" data-action="file-open" data-id="${id}">Open</button><button class="text-btn file-move" type="button" data-action="file-move" data-id="${id}">Move to its own file</button></span>`
}


/** Local time as `3 Dec 2026, 00:12`. */
export function exactTime(at: number): string {
  const d = new Date(at)
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${time}`
}

/** `ago`, but from a month on it counts months and years: the date stands beside it already. */
export function since(at: number, now: number): string {
  const days = Math.floor((now - at) / 86_400_000)
  if (days < 30) return ago(at, now)
  return days < 365 ? `${Math.floor(days / 30)}mo ago` : `${Math.floor(days / 365)}y ago`
}

/** `by`: who did it, after the time; absent says no one (a tick in Dandori records no one). */
const dateProp = (name: string, at: number, now: number, by?: string, byTitle?: string): string =>
  `<div class="prop"><span class="prop-name">${name}</span><span class="prop-value muted"><time datetime="${new Date(at).toISOString()}">${exactTime(at)} · ${since(at, now)}</time>${by ? ` <span class="done-by"${byTitle ? ` title="${esc(byTitle)}"` : ''}>by ${esc(agentName(by))}</span>` : ''}</span></div>`

/** Updated shows only when it is a minute or more from both created and completed; Created/Completed name who when recorded. */
export function detailsDatesHtml(todo: Todo, now: number): string {
  const apart = (at: number | null): boolean => at === null || Math.abs(todo.updatedAt - at) >= 60_000
  return [
    dateProp('Created', todo.createdAt, now, todo.createdBy, todo.createdBy ? 'Added via CLI (--by label, self-reported)' : undefined),
    apart(todo.createdAt) && apart(todo.doneAt) ? dateProp('Updated', todo.updatedAt, now) : '',
    todo.doneAt === null ? '' : dateProp('Completed', todo.doneAt, now, todo.doneBy)
  ].join('')
}

