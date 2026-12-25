// Pure HTML builders for the Notes pane; notes.ts wires the events (`data-note-action`).
import { canonicalAgent } from '../agent-choice'
import { handTitle, SPLIT_MAX, SPLIT_MIN, type Note } from '../notes'
import { esc, renderMarkdown } from './markdown'
import { icon16, MARK } from './icons'
import { statsLine } from './notes-count'
import { markHtml, noMatchHtml, snippetOf, tokensOf } from './notes-search'
import type { NoteAction, NoteIdea } from '../note-agent'
import { agentName, ago, COPY, PENCIL_ICON, runningItems, SEND_ICON, shortDate, type RunningAgent } from './view'

const OPEN = icon16('<path d="M5.5 6V2.5H10L13.5 6v7.5h-8V12M10 2.5V6h3.5M2 9h7.5M7.5 7 9.5 9 7.5 11"/>')
const PIN = icon16('<path d="M6 2.5h4l-.5 4 2 2.5H4.5l2-2.5-.5-4Z"/><path d="M8 9v4.5"/>')
const EXACT_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const iconButton = (action: string, label: string, svg: string): string =>
  `<button class="notes-btn" type="button" data-note-action="${action}" title="${label}" aria-label="${label}">${svg}</button>`

/**
 * The pane at rest. Empty (loaded, with no notes, none being written and no deleted one waiting on Undo), it takes its
 * natural height, one line under the header, so it has no split to drag; collapsed or turned off, it has no divider either.
 * Until the notes load, and while Undo can bring the last one back, it keeps its split, so it does not jump.
 */
export function notesFold(at: { enabled: boolean; collapsed: boolean; count: number; editing: boolean; undoPending: boolean; loaded: boolean }): {
  collapsed: boolean
  empty: boolean
  dividerHidden: boolean
} {
  const empty = at.loaded && !at.count && !at.editing && !at.undoPending
  return { collapsed: at.collapsed, empty, dividerHidden: !at.enabled || at.collapsed || empty }
}

/** The divider's value for a screen reader: the notes' share of the panel's height, in percent. */
export const splitAria = (split: number): Record<string, string> => {
  const percent = (n: number): string => String(Math.round(n * 100))
  return { 'aria-valuemin': percent(SPLIT_MIN), 'aria-valuemax': percent(SPLIT_MAX), 'aria-valuenow': percent(split), 'aria-valuetext': `Scratchpad ${percent(split)}%` }
}

export const notesToggleTitle = (collapsed: boolean): string => (collapsed ? 'Show scratchpad' : 'Hide scratchpad')

/** Built once: notes.ts then updates the toggle and count in place, so the chevron turns instead of being replaced. */
export function notesHeadHtml(count: number, collapsed: boolean): string {
  return `<button class="notes-toggle" type="button" data-note-action="collapse" aria-expanded="${!collapsed}" title="${notesToggleTitle(collapsed)}">${MARK.chevronDown}<span class="notes-title">Scratchpad</span><span class="notes-count"${count ? '' : ' hidden'}>${count}</span></button><span class="notes-actions">${iconButton('open-file', 'Import .md file', OPEN)}${iconButton('new', 'New note', MARK.plus)}</span>`
}

/** "Created 1 Dec · Edited 2h ago" (Edited only once it was), with the exact times on hover. */
export function noteMetaHtml(note: Note, now: number): string {
  const created = shortDate(note.createdAt, now)
  const edited = note.updatedAt !== note.createdAt
  const text = `Created ${created}${edited ? ` · Edited ${ago(note.updatedAt, now)}` : ''}`
  const title = `Created ${EXACT_FORMAT.format(note.createdAt)}${edited ? `\nEdited ${EXACT_FORMAT.format(note.updatedAt)}` : ''}`
  return `<span class="note-meta" title="${esc(title)}">${esc(text)}</span>`
}

/**
 * The pin button's name: the same whether the note is pinned or not, so it always contains the button's visible word "Pin"
 * (WCAG 2.5.3) and the state is said once, by `aria-pressed` ("pressed"), not twice ("Unpin note", pressed).
 */
export const pinLabel = (note: Note): string => `Pin note: ${note.title}`

const pinButton = (note: Note, className: string, text?: string): string =>
  `<button class="${className}" type="button" data-note-action="pin" data-id="${esc(note.id)}" aria-pressed="${note.pinned === true}" title="${esc(pinLabel(note))}" aria-label="${esc(pinLabel(note))}">${PIN}${text ? `<span>${text}</span>` : ''}</button>`

/**
 * The notes as rows in the order given (the pane puts pinned ones first and filters by the search), `last` (the note just
 * left) highlighted. A row is its open button (title, a "Pinned" word when pinned, a snippet, the dates) and beside it the
 * pin button: two real buttons, never one inside the other. `query` is the search text: its matches show in <mark>.
 */
export function notesListHtml(notes: readonly Note[], last: string | null, now: number, query = '', loaded = true): string {
  const tokens = tokensOf(query)
  if (!notes.length) {
    if (!loaded) return '<p class="notes-empty" role="status">Loading…</p>'
    if (tokens.length) {
      const miss = noMatchHtml(query)
      return miss.includes('clear-search') ? miss : `${miss}<button class="text-btn" type="button" data-note-action="clear-search">Clear search</button>`
    }
    return `<p class="notes-empty">Quick markdown scratchpad beside your to-dos: paste some, drop a .md file, or <button type="button" data-note-action="new">start a note</button>.</p>`
  }
  const bar = (n: Note): string => {
    const snippet = snippetOf(n.body, query, n.title)
    const open = `<button class="note-row${n.id === last ? ' is-on' : ''}" type="button" data-note-action="open" data-id="${esc(n.id)}"${n.source ? ` title="${esc(n.source)}"` : ''}>`
    const head = `<span class="note-row-head"><span class="note-row-title">${markHtml(n.title, tokens)}</span>${n.pinned ? '<span class="note-pinned">Pinned</span>' : ''}</span>`
    const lines = `${snippet ? `<span class="note-snippet">${markHtml(snippet, tokens)}</span>` : ''}${noteMetaHtml(n, now)}`
    return `<div class="note-line${n.pinned ? ' is-pinned' : ''}">${open}${head}${lines}</button>${pinButton(n, 'notes-btn note-pin')}</div>`
  }
  return `<div class="notes-list notes-page">${notes.map(bar).join('')}</div>`
}

/** Notes with agent: what can be asked of this note, `busy` while one is, `waiting` while another note's request is out (one at a time), and the results waiting for Add or Dismiss. */
export type NoteAgentPanel = { busy: NoteAction | null; waiting?: boolean; ideas: readonly NoteIdea[] }

/** Sending an open note to an agent: whether its list is open, the running agents (null while loading), any load error, the ticked agents and where a new session would start. */
export type NoteSendPanel = {
  open: boolean
  busy: boolean
  running: readonly RunningAgent[] | null
  /** Why listing running agents failed; shown with Retry instead of "No agents running". */
  runningError?: string | null
  agents: readonly string[]
  workspace: { id: string; name: string } | null
}

/** The Send list: the running agents that are ticked, then a new session with each ticked agent. */
function sendListHtml(send: NoteSendPanel): string {
  const item = (data: string, mark: string, label: string, hint = ''): string =>
    `<li><button class="note-send-item" type="button" ${data}${hint ? ` title="${esc(hint)}"` : ''}>${mark}<span class="note-send-name">${esc(label)}</span>${hint ? `<span class="note-send-hint">${esc(hint)}</span>` : ''}</button></li>`
  const list = (head: string, items: string, empty: string, kind = ''): string =>
    `<p class="agent-suggest-head">${esc(head)}</p>${items ? `<ul class="note-send-list${kind}">${items}</ul>` : `<p class="note-send-empty">${empty}</p>`}`
  const running = send.runningError
    ? ''
    : runningItems((send.running ?? []).filter((a) => send.agents.includes(canonicalAgent(a.agent))))
        .map((i) => item(`data-note-action="send-running" data-terminal="${esc(i.value)}"`, i.mark ?? '', i.label, i.hint))
        .join('')
  const runningEmpty = send.runningError
    ? `${esc(send.runningError)} <button class="text-btn" type="button" data-note-action="send-retry">Retry</button>`
    : send.running === null
      ? 'Loading…'
      : 'No agents running'
  const fresh = send.workspace === null ? '' : send.agents.map((a) => item(`data-note-action="send-new" data-agent="${esc(a)}" data-workspace="${esc(send.workspace?.id ?? '')}"`, '', agentName(a))).join('')
  return `<div class="note-send" role="group" aria-label="Send this note">${list('Running agents', running, runningEmpty)}${list(send.workspace === null ? 'New session' : `New session in ${send.workspace.name}`, fresh, 'No workspace is open in Orca', ' is-new')}</div>`
}

/** What the agent buttons say while nothing is out, by their action. */
export const AGENT_LABELS: Readonly<Record<string, string>> = { 'agent-todos': 'Turn into to-dos', 'agent-summary': 'Summarise', 'send-menu': 'Send' }

/** The agent buttons and results under an open note's dates: Turn into to-dos and Summarise when an agent can be asked, and Send. */
export function noteAgentHtml(note: Note, agent: NoteAgentPanel | null | undefined, send?: NoteSendPanel | null): string {
  if (!agent && !send) return ''
  const empty = !note.body.trim()
  const ask = (action: NoteAction, why: string): string =>
    agent
      ? `<button class="text-btn" type="button" data-note-action="agent-${action}" title="${esc(why)}"${agent.busy || agent.waiting || empty ? ' aria-disabled="true"' : ''}>${agent.busy === action ? 'Asking…' : AGENT_LABELS[`agent-${action}`]}</button>`
      : ''
  const sendButton = send
    ? `<button class="text-btn note-send-toggle" type="button" data-note-action="send-menu" aria-expanded="${send.open}" title="Send this note to an agent"${send.busy || empty ? ' aria-disabled="true"' : ''}>${SEND_ICON}${send.busy ? 'Sending…' : AGENT_LABELS['send-menu']}</button>`
    : ''
  const row = (i: NoteIdea): string => {
    const data = `data-id="${esc(note.id)}" data-kind="${i.kind}" data-text="${esc(i.text)}"`
    const add = i.kind === 'todo' ? 'Add to-do' : 'Add to the note'
    return `<li class="suggest-row"><span class="suggest-text">${i.kind === 'summary' ? '<strong>Summary:</strong> ' : ''}${esc(i.text)}</span><button class="text-btn" type="button" data-note-action="idea-add" ${data} aria-label="${add}: ${esc(i.text)}">${add}</button><button class="text-btn" type="button" data-note-action="idea-dismiss" ${data} aria-label="Dismiss: ${esc(i.text)}">Dismiss</button></li>`
  }
  const list = agent?.ideas.length
    ? `<div class="agent-suggest" role="group" aria-label="Suggested by the agent"><p class="agent-suggest-head">Suggested by the agent</p><ul class="suggest-list">${agent.ideas.map(row).join('')}</ul></div>`
    : ''
  return `<div class="note-agent"><div class="agent-actions">${ask('todos', 'An agent suggests to-dos from this note; you add each one. It changes no file.')}${ask('summary', 'An agent writes a short summary; you add it or not. It changes no file.')}${sendButton}</div>${send?.open && !empty ? sendListHtml(send) : ''}${list}</div>`
}

/** An open note: back, Copy and Delete on top, its dates and source, then the markdown (a click edits). */
export function noteViewHtml(note: Note, now: number, agent?: NoteAgentPanel | null, send?: NoteSendPanel | null): string {
  const nav = `<div class="note-nav"><button class="back" type="button" data-note-action="back" title="Back to scratchpad (Esc)">${MARK.chevronLeft}Scratchpad</button><span class="note-tools">${pinButton(note, 'text-btn note-action note-pin', 'Pin')}<button class="text-btn note-action" type="button" data-note-action="copy" title="Copy the markdown">${COPY}<span>Copy</span></button>${note.body.trim() ? '<button class="text-btn note-action" type="button" data-note-action="edit" title="Edit the note">' + PENCIL_ICON + '<span>Edit</span></button>' : ''}<button class="text-btn note-action danger" type="button" data-note-action="delete" title="Delete the note">${MARK.trash}<span>Delete</span></button></span></div>`
  const source = note.source ? ` · <span class="note-source">${esc(note.source)}</span>` : ''
  const body = note.body.trim()
    ? `<div class="md note-md" data-note-action="edit" title="Click to edit">${renderMarkdown(note.body, 'note')}</div>`
    : `<button class="md-empty note-md" type="button" data-note-action="edit">Write in markdown…</button>`
  // A derived title is the text's own first line, so only one set by hand is shown.
  const title = handTitle(note) ? `<h2 class="note-title">${esc(note.title)}</h2>` : ''
  const stats = note.body.trim() ? `<p class="note-stats">${statsLine(note.body)}</p>` : ''
  return `<article class="note-view notes-page" data-id="${esc(note.id)}">${nav}${title}<p class="note-dates">${noteMetaHtml(note, now)}${source}</p>${noteAgentHtml(note, agent, send)}${body}${stats}</article>`
}

export const undoHtml = (): string =>
  `<span class="notes-undo-text">Note deleted</span><button type="button" data-note-action="undo">Undo</button><button type="button" class="undo-dismiss" data-note-action="undo-dismiss" aria-label="Dismiss" title="Dismiss">${MARK.close}</button>`
