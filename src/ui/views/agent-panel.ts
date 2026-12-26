// Details Agent section: sessions, Start/worktree/retry/run controls, review evidence, and triage suggestions.
import type { CodeFolder } from '../../codefolder'
import { evidenceSummary, prLabel, type Evidence } from '../../evidence'
import {
  agentNeedsYou,
  agentRunning,
  isDone,
  NEEDS_YOU_LINE,
  sessionKey,
  type AgentState,
  type Session,
  type Todo
} from '../../model'
import { AGENTS, canonicalAgent, type Agent } from '../../agent-choice'
import { REPLY_CHIPS } from '../../reply-chips'
import type { RunView } from '../../run-state'
import type { Suggestion } from '../../triage'
import { icon16, MARK } from '../icons'
import { esc } from '../markdown'
import {
  COPY,
  PRIORITY_NAME,
  X_ICON,
  agentDot,
  agentName,
  ago,
  copyButton,
  isGone,
  menuHtml,
  sessionStateName,
  whereOf,
  type Copied,
  type MenuItem
} from './primitives'
import { shortPath } from './details'

export type WorkspaceOption = { id: string; name: string; branch: string | null }
export type PastSession = { sessionId: string; agent: string; title: string; updatedAt: number; running: boolean }
/** An agent with a terminal, from `agents.running`. */
export type RunningAgent = { terminalId: string; agent: string | null; title: string | null; state: AgentState; workspace: string; branch: string | null }
/** What the last send said; `leaving` while it fades out. */
export type SendNote = { text: string; error: boolean; leaving: boolean }

/** What the Agent section shows besides the to-do; null lists are still loading. */
export type AgentPanel = {
  /** The terminals Orca no longer lists. */
  stale?: ReadonlySet<string>
  /** The `sessionKey` of the session whose Stop is asking to be confirmed. */
  stopAsked?: string | null
  /** The `sessionKey` of the session currently being stopped (`todos.stopSession` in flight). */
  stopping?: string | null
  workspaces: readonly WorkspaceOption[] | null
  workspaceId: string | null
  agent: Agent
  /** The agents ticked in Settings; absent: the first five. */
  agents?: readonly Agent[]
  starting: boolean
  recent: readonly PastSession[] | null
  menu: { name: string; active: number } | null
  running: readonly RunningAgent[] | null
  /** Why listing running agents failed; shown in the Send menu with Retry instead of "No agents running". */
  runningError?: string | null
  sending: boolean
  /** A session of this to-do waits for your answer: Send is the primary button then, not Start. */
  replying?: boolean
  note: SendNote | null
  copied: Copied
  /** No to-do has had an agent yet: the section says what Start and Copy for agent do. */
  intro?: boolean
  /** Prior agent time is recorded on this to-do even though no session is currently linked. */
  hasHistory?: boolean
  /** Where Start's agent will work; absent or null: no code folder. */
  folder?: (CodeFolder & { found?: boolean }) | null
  /** Start in a new worktree of `project`; absent or null hides it (no `workspace.create`); `reason`: why it is off. */
  worktree?: StartWorktree | null
  /** Split with agent; absent hides it (a sub-issue). Off while agent reports are (`reports`), `busy` while asking. */
  split?: { reports: boolean; busy: boolean }
  /** Review with agent, shown for a to-do In review only; off and `busy` as Split is. */
  review?: { reports: boolean; busy: boolean; reviewer?: { agent: string; line: string } }
  /** Flesh out with agent; off and `busy` as Split is. */
  flesh?: { reports: boolean; busy: boolean }
  /** Triage with agent; off and `busy` as Split is; `suggestions`: what it suggested, waiting for Accept or Dismiss. */
  triage?: { reports: boolean; busy: boolean; suggestions: readonly Suggestion[] }
  /** Retry with another agent; absent unless the newest session is stopped (`retryPlan`). */
  retry?: RetryPanel
  /** Run steps; absent hides it (a sub-issue, or a to-do with none). `open`: the sub-issues not done. */
  run?: RunPanel
  /** Add to queue; absent hides it. `queued`: it is in the queue already; off while agent reports are (`reports`). */
  queue?: { reports: boolean; queued: boolean }
  /** Start when its blocker is done; absent hides it. `ref`: the blocker's; `on`: it is set. */
  after?: { ref: string; on: boolean; reports: boolean }
}

/** Retry with another agent, beside the stopped session. */
export type RetryPanel = {
  /** The agent to start (an id or a seen name), and the line that says why. */
  agent: string
  line: string
  /** The session key the plan was made for; the worker checks it again. */
  key: string
  /** The agent that stopped (an id or a seen name; '' when unknown), named in the warning. */
  stoppedAgent: string
  /** A retry is being started. */
  busy: boolean
  /** The old session's workspace, by name, when it is not open in Orca any more: the button is off and says so. */
  gone: string | null
  /** The old session may still be open (terminal) or resumable: the warning shows before a launch. */
  canResume: boolean
  /** Another agent is still active in that workspace: no button, this is the reason (plain text, a line of its own). */
  blocked: string | null
  /** The warning is up. */
  confirming: boolean
}

export type RunPanel = {
  reports: boolean
  busy: boolean
  /** Stopping the active run is in flight (`runs.stop`). */
  stopping?: boolean
  open: number
  /** This to-do's latest run. */
  view: RunView | null
  /** The project's check command, named before a run. */
  check?: string
  /** What the confirm line asks for, while it is up. */
  confirming: { agent: string; workspaceId: string; limit: number } | null
}

/** The New worktree choice of Start: the Orca project it creates in, or why it cannot, and whether it is chosen. */
export type StartWorktree = { projectId: string | null; project: string | null; reason: string | null; on: boolean }

/** Whether New worktree can be ticked: the box is there, and nothing keeps it off. */
export const canWorktree = (w: StartWorktree | null | undefined): boolean => !!w && w.projectId !== null && w.reason === null
/** Whether Start makes a new worktree: chosen, and possible. */
export const startsWorktree = (w: StartWorktree | null | undefined): boolean => !!w && w.on && canWorktree(w)

/** A workspace in one line, for the hover text of what may be cut short on screen. */
const workspaceWhole = (w: WorkspaceOption): string => (w.branch ? `${w.name} · ${w.branch}` : w.name)

export const workspaceItems = (workspaces: readonly WorkspaceOption[]): MenuItem[] =>
  workspaces.map((w) => ({ value: w.id, label: w.name, title: workspaceWhole(w), ...(w.branch ? { hint: w.branch } : {}) }))

export const agentItems = (shown: readonly Agent[] = AGENTS): MenuItem[] => shown.map((a) => ({ value: a, label: agentName(a) }))
/** The agent menu for the reviewer: every agent of the picker, and `current` too when it is one seen in a past session. */
export const reviewerItems = (current: string | null, shown: readonly Agent[] = AGENTS): MenuItem[] =>
  current && !shown.some((a) => a === canonicalAgent(current)) ? [...agentItems(shown), { value: current.trim(), label: agentName(current) }] : agentItems(shown)

/** Past sessions not linked yet. */
export const recentItems = (todo: Todo, recent: readonly PastSession[], now: number): MenuItem[] =>
  recent
    .filter((r) => !todo.sessions.some((s) => s.sessionId === r.sessionId))
    .map((r) => ({
      value: r.sessionId,
      label: r.title.trim() || 'Untitled session',
      hint: `${agentName(r.agent)} · ${r.running ? 'running' : ago(r.updatedAt, now)}`
    }))

/** Each running agent by name, where it runs and its live state. */
export const runningItems = (running: readonly RunningAgent[]): MenuItem[] =>
  running.map((a) => {
    // The terminal's title first: it is what tells two agents in one workspace apart, and the end is what gets cut.
    const where = a.title && a.title !== agentName(a.agent) ? `${a.title} · ${whereOf(a)}` : whereOf(a)
    return { value: a.terminalId, label: agentName(a.agent), hint: where, title: where, mark: `<span class="agent-dot is-${esc(a.state)}"></span>` }
  })

export const PLAY_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.8v8.4L12 8z"/></svg>'
const LINK_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/></svg>'
export const SEND_ICON = icon16('<path d="M2.5 8h8.5M7.5 4.5 11 8l-3.5 3.5M13.5 3.5v9"/>')
const CHECK_BOX_OFF = icon16('<rect x="2.5" y="2.5" width="11" height="11" rx="2"/>')
export const CHECK_BOX_ON = icon16('<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M5 8.2 7 10.2 11 5.8"/>')

/** Run steps: its menu item is in agentActionItems; here are the lines under the actions (the confirm, the run). `id` is escaped. */
function runHtml(id: string, p: AgentPanel, fresh: boolean): string {
  const q = p.run
  if (!q) return ''
  const named = (workspaceId: string): string => p.workspaces?.find((w) => w.id === workspaceId)?.name ?? 'the workspace'
  const view = q.view
  if (view?.state === 'on') {
    const where = `with ${agentName(view.agent)} in ${view.workspace}`
    const at = `Running ${view.step?.ref ?? 'the steps'}, step ${view.started} of at most ${view.limit}, ${where}.`
    const stopping = Boolean(q.stopping)
    return `<div class="agent-run" role="status"><span class="confirm-text">${esc(at)}</span><button class="split-btn" type="button" data-action="run-stop" data-id="${id}"${stopping ? ' disabled aria-disabled="true"' : ''}>${stopping ? 'Stopping…' : 'Stop'}</button></div><p class="agent-split-why">Stop ends the run; it does not stop the agent that is working.</p>`
  }
  const ended = view?.why ? `<p class="agent-split-why" role="status">Run ended: ${esc(view.why)}</p>` : ''
  if (!q.open) return ended
  const off = !q.reports ? 'turn on Agent reports in Settings' : fresh ? 'untick New worktree' : ''
  if (q.confirming && !off) {
    const { agent, workspaceId, limit } = q.confirming
    const ask = `Start ${agentName(agent)} in ${named(workspaceId)} on at most ${limit} ${limit === 1 ? 'step' : 'steps'}, one after another, without asking again?${q.check ? ` Each step is ticked only after \`${q.check}\` passes on this computer.` : ''}`
    return `<div class="agent-run is-confirm"><span class="confirm-text">${esc(ask)}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="run-cancel">Cancel</button><button class="text-btn" type="button" data-action="run-confirm" data-id="${id}">Start</button></span></div>`
  }
  return ended
}

/**
 * Retry with another agent, under the session list: the line (which agent and why), its button and agent menu; with `confirming`,
 * the warning that the old session can still be resumed instead, with its three buttons. `id` is escaped.
 */
function retryHtml(id: string, r: RetryPanel | undefined, open: boolean, active: number, shown?: readonly Agent[]): string {
  if (!r) return ''
  const who = agentName(r.agent)
  if (r.blocked) return `<p class="agent-split-why" id="retry-why">${esc(`Retry with another agent is off: ${r.blocked}. Wait for it, stop it, or unlink its session first.`)}</p>`
  if (r.confirming) {
    const old = r.stoppedAgent ? agentName(r.stoppedAgent) : 'The agent'
    const ask = `${old}'s session here may still be open or can be resumed. A second agent in the same worktree may edit the same files.`
    const resume = r.stoppedAgent ? `Resume ${agentName(r.stoppedAgent)} instead` : 'Resume it instead'
    return `<div class="agent-run is-confirm" role="group" aria-labelledby="retry-warn"><span class="confirm-text" id="retry-warn">${esc(ask)}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="retry-cancel" data-id="${id}">Cancel</button><button class="text-btn" type="button" data-action="retry-resume" data-id="${id}" data-key="${esc(r.key)}">${esc(resume)}</button><button class="text-btn" type="button" data-action="retry-confirm" data-id="${id}" data-key="${esc(r.key)}">${esc(`Retry with ${who} anyway`)}</button></span></div>`
  }
  const button = `<button class="split-btn" type="button" data-action="session-retry" data-id="${id}" data-key="${esc(r.key)}"`
  if (r.gone !== null) {
    return `<div class="agent-retry">${button} aria-disabled="true" aria-describedby="retry-why">${esc(`Retry with ${who}`)}</button></div><p class="agent-split-why" id="retry-why">${esc(`${r.gone} is not open in Orca any more, so the agent cannot be retried there. Start one from Start instead.`)}</p>`
  }
  const menu = menuHtml('retry-agent', esc(who), reviewerItems(r.agent, shown), r.agent, open, active, 'agent-pick', `Retrying agent: ${who}`)
  return `<div class="agent-retry"><span class="agent-reviewer-line" id="retry-line">${esc(r.line)}</span>${button} aria-describedby="retry-line"${r.busy ? ' aria-disabled="true"' : ''}>${esc(r.busy ? 'Retrying…' : `Retry with ${who}`)}</button>${menu}</div>`
}

/** What Triage with agent suggested for a to-do, each with Accept and Dismiss; nothing is applied before you press Accept. */
export function suggestionsHtml(id: string, list: readonly Suggestion[]): string {
  if (!list.length) return ''
  const name = (s: Suggestion): string => (s.field === 'priority' ? `Priority <strong>${esc(PRIORITY_NAME[s.value])}</strong>` : s.field === 'tag' ? `Label <strong>#${esc(s.value)}</strong>` : `Project <strong>${esc(s.value)}</strong>`)
  const plain = (s: Suggestion): string => (s.field === 'priority' ? `priority ${PRIORITY_NAME[s.value]}` : s.field === 'tag' ? `label ${s.value}` : `project ${s.value}`)
  const row = (s: Suggestion): string => {
    const data = `data-id="${esc(id)}" data-field="${s.field}" data-value="${esc(s.value)}"`
    return `<li class="suggest-row"><span class="suggest-text">${name(s)}</span><button class="text-btn" type="button" data-action="suggest-accept" ${data} aria-label="Accept ${esc(plain(s))}">Accept</button><button class="text-btn" type="button" data-action="suggest-dismiss" ${data} aria-label="Dismiss ${esc(plain(s))}">Dismiss</button></li>`
  }
  return `<div class="agent-suggest" role="group" aria-label="Suggested by the agent"><p class="agent-suggest-head">Suggested by the agent</p><ul class="suggest-list">${list.map(row).join('')}</ul></div>`
}

/** What an agent's report wrote into the notes (reports.ts), by the line's first words; `Needs you:` counts only in review, where it is still open. */
export type AgentReport = { kind: 'done' | 'held' | 'needs' | 'review'; who: string | null; text: string }

/**
 * The newest report line in a to-do's notes, or null. Only for a to-do an agent has been on (a session, or done by one), so a
 * line typed by hand into a to-do no agent saw is not read as a report.
 */
export function latestReport(todo: Todo): AgentReport | null {
  if (todo.sessions.length === 0 && !todo.doneBy) return null
  const lines = todo.notes.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    const by = /^(Reported done|Done) by ([^:]{1,80}): (.*)$/.exec(line)
    if (by) return { kind: by[1] === 'Done' ? 'done' : 'held', who: by[2], text: by[3].trim() }
    if (line.startsWith(NEEDS_YOU_LINE)) {
      // Answered lines start `Answered:`, so a `Needs you:` left over out of review is old news: keep looking.
      if (todo.status === 'review') return { kind: 'needs', who: null, text: line.slice(NEEDS_YOU_LINE.length).trim() }
      continue
    }
    if (line.startsWith('Review: ')) return { kind: 'review', who: null, text: line.slice('Review: '.length).trim() }
  }
  return null
}

const REPORT_HEAD: Record<AgentReport['kind'], string> = { done: 'Done', held: 'Reported done', needs: 'Needs you', review: 'Review' }

/** Compact on-demand Review evidence bar (local git diff/untracked + optional PR chip). Empty when unavailable. */
export function evidenceHtml(todoId: string, evidence: Evidence | null, busy = false): string {
  if (!evidence) return ''
  const id = esc(todoId)
  const canCheckPr = Boolean(evidence.branch && evidence.branch !== evidence.base)
  const prPart = evidence.pr
    ? `<button class="link-chip evidence-pr" type="button" data-action="link" data-href="${esc(evidence.pr.url)}" aria-label="${esc(`Open ${prLabel(evidence.pr)}`)}">${esc(prLabel(evidence.pr))}</button>`
    : !evidence.prChecked && canCheckPr
      ? `<button class="text-btn evidence-pr-btn" type="button" data-action="evidence-pr" data-id="${id}"${busy ? ' aria-disabled="true"' : ''}>${busy ? 'Checking…' : 'Check PR'}</button>`
      : evidence.prChecked && canCheckPr
        ? '<span class="evidence-none">No PR</span>'
        : ''
  return `<div class="evidence-bar" role="region" aria-label="Review evidence"><span class="evidence-summary">${esc(evidenceSummary(evidence))}</span>${prPart}<button class="icon-btn evidence-refresh" type="button" data-action="evidence-refresh" data-id="${id}" aria-label="Refresh review evidence" title="Refresh review evidence"${busy ? ' aria-disabled="true"' : ''}>${MARK.reload}</button></div>`
}

/** The newest report at the top of the Agent section; empty without one. */
export function latestReportHtml(todo: Todo): string {
  const r = latestReport(todo)
  if (!r || !r.text) return ''
  const head = r.who ? `${REPORT_HEAD[r.kind]} by ${agentName(r.who)}` : REPORT_HEAD[r.kind]
  return `<div class="agent-report is-${r.kind}" role="note" aria-label="Newest agent report"><span class="agent-report-head">${esc(head)}</span><span class="agent-report-text">${esc(r.text)}</span></div>`
}

/** A turn under way, in a terminal to close (not one of `stale`, which are gone), on a to-do that is not done. */
export const canStop = (todo: Todo, s: Todo['sessions'][number], stale?: ReadonlySet<string>): boolean => !isDone(todo) && !!s.terminalId && agentRunning(s) && !isGone(s, stale)

/** What already ran: the newest report, the linked sessions and Retry. The reply box sits between this and `detailsStartHtml`. */
export function detailsSessionsHtml(todo: Todo, p: AgentPanel, now: number): string {
  const id = esc(todo.id)
  const sessions = todo.sessions.length
    ? `<ul class="sessions">${todo.sessions
        .map((s) => {
          const rawKey = sessionKey(s)
          const key = esc(rawKey)
          const agentRaw = agentName(s.agent)
          const agent = esc(agentRaw)
          const gone = isGone(s, p.stale)
          const isStopping = p.stopping === rawKey
          return `<li class="session">${agentDot(gone ? { ...s, state: null } : s)}<span class="session-text"><span class="session-head"><span class="session-agent">${agent}</span><span class="session-state"${gone ? ' title="Its terminal was closed, or Orca restarted."' : ''}>${gone ? 'Agent gone' : esc(sessionStateName(s, now))}</span></span><span class="session-sub"><span>${esc(s.workspace)}</span>${s.branch && s.branch !== s.workspace ? `<span> · ${esc(s.branch)}</span>` : ''}<span class="session-ago"> · ${ago(s.at, now)}</span></span></span><button class="text-btn session-open" type="button" data-action="session-open" data-id="${id}" data-key="${key}" aria-label="${esc(`Open ${agentRaw} in ${s.workspace}`)}">Open</button>${canStop(todo, s, p.stale) ? `<button class="text-btn session-open" type="button" data-action="stop-ask" data-id="${id}" data-key="${key}" aria-label="${esc(`Stop ${agentRaw} in ${s.workspace}`)}" title="Closes its terminal"${isStopping ? ' disabled aria-disabled="true"' : ''}>${isStopping ? 'Stopping…' : 'Stop'}</button>` : ''}<button class="label-x" type="button" data-action="session-unlink" data-id="${id}" data-key="${key}" aria-label="Unlink the ${agent} session" title="Unlink">${X_ICON}</button></li>`
        })
        .join('')}</ul><button class="text-btn session-checks" type="button" data-action="session-checks" data-id="${id}" data-key="${esc(sessionKey(todo.sessions[0]))}" title="Shows ${esc(whereOf(todo.sessions[0]))}, then toggles Orca’s Checks panel: an open one closes">Show or hide checks</button>`
    : todo.doneBy || isDone(todo)
      ? ''
      : `<p class="agent-empty">${p.hasHistory ? 'No active agent linked.' : 'No agent on this yet.'}${p.intro ? ' Start opens a new agent session with this to-do as its prompt; nothing runs until you press it. Copy for agent, under Actions, puts the to-do on your clipboard instead.' : ''}</p>`
  const asked = todo.sessions.find((s) => sessionKey(s) === p.stopAsked && canStop(todo, s, p.stale))
  const askedStopping = asked ? p.stopping === sessionKey(asked) : false
  const stopAsk = asked
    ? `<div class="agent-run is-confirm" role="group" aria-labelledby="stop-warn"><span class="confirm-text" id="stop-warn">${esc(`Stop ${agentName(asked.agent)}? Its terminal closes. Files it changed stay as they are.`)}</span><span class="confirm-actions"><button class="text-btn" type="button" data-action="stop-cancel" data-id="${id}"${askedStopping ? ' disabled aria-disabled="true"' : ''}>Cancel</button><button class="text-btn" type="button" data-action="stop-confirm" data-id="${id}" data-key="${esc(sessionKey(asked))}"${askedStopping ? ' disabled aria-disabled="true"' : ''}>${esc(askedStopping ? 'Stopping…' : `Stop ${agentName(asked.agent)}`)}</button></span></div>`
    : ''
  return `${latestReportHtml(todo)}${sessions}${stopAsk}${retryHtml(id, p.retry, p.menu?.name === 'retry-agent', p.menu?.name === 'retry-agent' ? p.menu.active : -1, p.agents)}`
}

/** Start (agent, workspace) and what else an agent can do; then Send to running agent, Copy for agent and Link a past session. */
export function detailsStartHtml(todo: Todo, p: AgentPanel, now: number): string {
  const id = esc(todo.id)
  const open = (name: string): boolean => p.menu?.name === name
  const active = (name: string): number => (p.menu?.name === name ? p.menu.active : -1)
  const workspace = p.workspaces?.find((w) => w.id === p.workspaceId)
  // Name and branch are cut short on their own, so a long name does not push the branch out of sight.
  const workspaceLabel = workspace
    ? `<span class="workspace-name">${esc(workspace.name)}</span>${workspace.branch ? ` <span class="workspace-branch">· ${esc(workspace.branch)}</span>` : ''}`
    : p.workspaces === null ? 'Loading…' : 'No workspace'
  const items = workspaceItems(p.workspaces ?? [])
  const fresh = startsWorktree(p.worktree)
  const wt = p.worktree
  const worktreeTitle = wt ? (wt.reason ?? `Start in a new branch and worktree of ${wt.project ?? 'the project'}, from its default branch`) : ''
  const worktreeBox = wt
    ? `<button class="text-btn agent-worktree" type="button" role="checkbox" aria-checked="${fresh}" data-action="worktree-toggle" data-id="${id}"${wt.reason ? ' aria-disabled="true" aria-describedby="wt-why"' : ''} title="${esc(worktreeTitle)}">${fresh ? CHECK_BOX_ON : CHECK_BOX_OFF}New worktree</button>${wt.reason ? `<span class="agent-worktree-why" id="wt-why">${esc(wt.reason)}</span>` : ''}`
    : ''
  const wsText = workspace ? workspaceWhole(workspace) : p.workspaces === null ? 'Loading…' : 'No workspace'
  const place = fresh
    ? `<span class="agent-in">in a new worktree of</span><span class="agent-worktree-project">${esc(wt?.project ?? '')}</span>`
    : `<span class="agent-in">in</span>${menuHtml('workspace', workspaceLabel, items, p.workspaceId ?? '', open('workspace'), active('workspace'), 'workspace-pick', `Workspace: ${wsText}`, p.workspaces === null ? 'Loading…' : 'No workspaces open in Orca', workspace ? workspaceWhole(workspace) : '')}`
  const rv = p.review?.reviewer
  // Not read off the menu: a review being started leaves it for a moment, and the line stays.
  const reviewing = todo.status === 'review' && !!p.review?.reports && !fresh && !!workspace
  const agentPicker =
    reviewing && rv
      ? menuHtml('reviewer', esc(agentName(rv.agent)), reviewerItems(rv.agent, p.agents), rv.agent, open('reviewer'), active('reviewer'), 'agent-pick', `Reviewing agent: ${agentName(rv.agent)}`)
      : menuHtml('agent', esc(agentName(p.agent)), agentItems(p.agents), p.agent, open('agent'), active('agent'), 'agent-pick', `Agent: ${agentName(p.agent)}`)
  const start = `<div class="agent-start">${agentPicker}${place}</div>${worktreeBox ? `<div class="agent-worktree-row">${worktreeBox}</div>` : ''}`
  // Listed, and there is none: without a reason Start is just grey.
  const nowhere = !fresh && p.workspaces !== null && p.workspaces.length === 0
  // Listed, some open, none picked: Start is grey for that, and says so.
  const unpicked = !fresh && !workspace && p.workspaces !== null && p.workspaces.length > 0
  const nowhereWhy = nowhere
    ? `<p class="agent-split-why" id="start-why">No workspace is open in Orca. Open one to start an agent here${canWorktree(wt) ? ', tick New worktree,' : ''} or use Copy for agent.</p>`
    : unpicked
      ? `<p class="agent-split-why" id="start-why">Pick a workspace above${canWorktree(wt) ? ', or tick New worktree,' : ''} to start an agent.</p>`
      : ''
  const primaryButton =
    reviewing && rv
      ? `<button class="${p.replying ? 'split-btn' : 'start-btn'} reviewer-go" type="button" data-action="session-review" data-id="${id}"${p.review?.busy ? ' disabled' : ''}>${MARK.review}${p.review?.busy ? 'Reviewing…' : `Review with ${esc(agentName(rv.agent))}`}</button>`
      : `<button class="${p.replying ? 'split-btn' : 'start-btn'}" type="button" data-action="session-start" data-id="${id}"${nowhere || unpicked ? ' aria-describedby="start-why"' : ''}${p.starting || (!workspace && !fresh) ? ' disabled' : ''}>${PLAY_ICON}${p.starting ? 'Starting…' : fresh ? 'Start in new worktree' : 'Start in new session'}</button>`
  // A new worktree takes these out of the menu: say how to get them back.
  const freshWhy = fresh && [p.split, p.flesh, p.triage].some((q) => q?.reports)
    ? '<p class="agent-split-why">Untick New worktree to split, review, flesh out, triage or run steps with an agent.</p>'
    : ''
  const rvLabel = rv
    ? rv.line.replace(new RegExp(`^Reviewer:\\s*${agentName(rv.agent).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\.?\\s*)?`, 'i'), '').trim()
    : ''
  const reviewer =
    reviewing && rv && rvLabel
      ? `<p class="agent-reviewer-line" id="reviewer-line">Reviewer <span class="muted">${esc(rvLabel)}</span></p>`
      : ''
  const suggested = suggestionsHtml(todo.id, p.triage?.suggestions ?? [])
  const runLines = runHtml(id, p, fresh)
  // One primary button; everything else an agent can do is in the menu beside it.
  const more = menuHtml('agent-actions', 'Actions', agentActionItems(todo, p), '', open('agent-actions'), active('agent-actions'), 'agent-more', 'Agent actions', '', '', '', 'menu')
  // The two pickers an action opens show only while open, under the button that led to them.
  const link = open('link-session')
    ? menuHtml('link-session', `${LINK_ICON}Link a past session`, recentItems(todo, p.recent ?? [], now), '', true, active('link-session'), 'link-pick', 'Link a past session', p.recent === null ? 'Loading…' : 'No past sessions here')
    : ''
  const sendLabel = p.sending ? 'Sending…' : 'Send to running agent'
  const send =
    open('send-session') || p.sending
      ? menuHtml(
          'send-session',
          `${SEND_ICON}${sendLabel}`,
          p.runningError ? [] : runningItems(p.running ?? []),
          '',
          open('send-session'),
          active('send-session'),
          'send-pick',
          sendLabel,
          p.runningError || (p.running === null ? 'Loading…' : 'No agents running'),
          '',
          p.runningError ? '<button class="text-btn" type="button" data-action="send-retry">Retry</button>' : ''
        )
      : ''
  // Only while it says how the copy went.
  const copy = p.copied ? copyButton('copy-handoff', 'text-btn copy-handoff', 'Copy for agent: copy this to-do', `${COPY}Copy for agent`, p.copied) : ''
  const handoff = send || copy || link ? `<div class="agent-handoff">${send}${copy}${link}</div>` : ''
  const note = p.note
    ? `<p class="send-note${p.note.error ? ' is-error' : ''}${p.note.leaving ? ' is-leaving' : ''}">${esc(p.note.text)}</p>`
    : ''
  const where = p.folder && !fresh
    ? `<p class="agent-folder" title="${esc(p.folder.path)}"><span class="agent-folder-label">${workspace ? `Opens in ${esc(workspace.name)} · works in` : 'Works in'}</span> <span class="agent-folder-path" dir="rtl"><bdi>${esc(shortPath(p.folder.path))}</bdi></span></p>`
    : ''
  const missing = p.folder?.found === false ? '<p class="proj-warn">This folder is not on this computer. Check the path.</p>' : ''
  const a = p.after
  const afterBox = a
    ? `<button class="text-btn agent-worktree" type="button" role="checkbox" aria-checked="${a.on}" data-action="queue-after" data-id="${id}"${a.on ? ' data-value="off"' : ''} title="${esc(!a.reports ? 'Turn on Agent reports in Settings' : `Ticked by you or an agent’s report, ${a.ref} queues this for an agent in a new worktree`)}"${a.on || a.reports ? '' : ' disabled'}>${a.on ? CHECK_BOX_ON : CHECK_BOX_OFF}Start when ${esc(a.ref)} is done</button>`
    : ''
  // A done to-do is finished: nothing here starts an agent on it.
  if (isDone(todo)) return `<div class="agent-actions">${more}</div>${handoff}${note}`
  return `${start}${afterBox ? `<div class="agent-worktree-row">${afterBox}</div>` : ''}<div class="agent-actions">${primaryButton}${more}</div>${nowhereWhy}${freshWhy}${reviewer}${suggested}${runLines}${where}${missing}${handoff}${note}`
}

/** The Agent actions menu: only what applies to this to-do now. A value is the action its pick presses. */
export function agentActionItems(todo: Todo, p: AgentPanel): MenuItem[] {
  const fresh = startsWorktree(p.worktree)
  const here = !fresh && !!p.workspaces?.some((w) => w.id === p.workspaceId)
  const ask = (value: string, label: string, mark: string, q: { reports: boolean; busy: boolean } | undefined): MenuItem[] => (q && q.reports && !q.busy && here ? [{ value, label, mark }] : [])
  const run = p.run
  // When Review is promoted to the primary CTA, step Start in new session into Actions and omit the duplicate Review item.
  const reviewPrimary = todo.status === 'review' && !!p.review?.reports && !!p.review?.reviewer && here
  const items: MenuItem[] = [
    ...(reviewPrimary && !p.starting ? [{ value: 'session-start', label: 'Start in new session', mark: PLAY_ICON }] : []),
    ...ask('session-split', 'Split with agent', MARK.split, p.split),
    ...ask('session-review', 'Review with agent', MARK.review, todo.status === 'review' && !reviewPrimary ? p.review : undefined),
    ...ask('session-flesh', 'Flesh out with agent', MARK.flesh, p.flesh),
    ...ask('session-triage', 'Triage with agent', MARK.triage, p.triage),
    ...ask('run-ask', 'Run steps', MARK.steps, run && run.open && run.view?.state !== 'on' && !run.confirming ? run : undefined),
    ...(p.queue?.queued ? [{ value: 'queue-remove', label: 'Remove from queue', mark: MARK.queueRemove }] : p.queue?.reports ? [{ value: 'queue-add', label: 'Add to queue', mark: MARK.queueAdd }] : []),
    { value: 'send-session', label: 'Send to running agent…', mark: SEND_ICON, divider: true },
    { value: 'copy-handoff', label: 'Copy for agent', mark: COPY },
    { value: 'copy-markdown', label: 'Copy as Markdown', mark: COPY },
    { value: 'link-session', label: 'Link a past session…', mark: LINK_ICON }
  ]
  // Done: only what copies it or records what was done.
  if (isDone(todo)) return items.filter((i) => ['copy-handoff', 'copy-markdown', 'link-session'].includes(i.value)).map((i) => ({ ...i, divider: false }))
  // With reports off, the actions that need them are absent: say where to turn them on.
  if ([p.split, p.flesh, p.triage, p.queue].some((q) => q && !q.reports)) items.push({ value: 'settings', label: 'Turn on Agent reports…', mark: MARK.power, divider: true })
  return items
}

export const detailsAgentHtml = (todo: Todo, p: AgentPanel, now: number): string => detailsSessionsHtml(todo, p, now) + detailsStartHtml(todo, p, now)

