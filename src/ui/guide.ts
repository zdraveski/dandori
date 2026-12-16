// The Guide page: what Dandori does, in short sections, and instructions to hand an agent.
import { esc } from './html'
import { inline } from './markdown'
import { BOARD_ICON, COPY, copyButton, EXPAND_ICON, type Copied } from './view'

/** A list file, as the Guide and the agent instructions show it. */
export const LIST_EXAMPLE = [
  '---',
  'kanso: list',
  '---',
  '',
  '## Doing',
  '- [ ] GEN-2 Ship dark mode !high #ui acme/web#42 due:2026-12-20',
  '  Follow the Orca theme in every view.',
  '  Notes:',
  '  Safari still flashes white on load.',
  '  - [x] GEN-5 Theme tokens #ui done:2026-12-06',
  '  - [ ] GEN-7 Details drawer !med @review',
  '',
  '## Ready',
  '- [ ] GEN-9 Rotate the GitHub token !high #security'
]

/** The brief's CLI part, when **Agent CLI** is on: how an agent reads and changes the list from a terminal. */
const cliBrief = (command: string): string => `
With Orca running, this CLI reads and changes the list: \`${command} list\`. Other commands: \`get REF\`, \`next PARENT\`, \`claim REF\`, \`done REF --by <your name>\`, \`add "text"\`, \`note REF "text"\`, \`needs REF "text"\`; run it with no command for all of them.
`

/** Ready to paste into AGENTS.md, CLAUDE.md or a prompt; true for installed plugins (see model.ts handoffText, todofile.ts). */
export const agentBrief = (command: string | null = null): string => `## Dandori

The user keeps to-dos in Dandori, a to-do list in Orca.

- A to-do handed to you starts with \`Dandori to-do <ADDRESS>: <title>\`, then its description (what done looks like), \`Notes:\` and \`Links:\`.
- Name the address, such as WEB-12, when you report on a to-do.
- Write notes and reports as short, plain points, one per line: the user scans them.

In a project connected to a folder, each to-do is also a \`.md\` file in that folder of its repo; the hand-off names it on a \`File:\` line.

- Files keep their names; to-dos created in Dandori are named \`<ADDRESS>.md\`. \`README\`, \`INDEX\`, \`CHANGELOG\`, \`AGENTS\` and \`CLAUDE\` files, and names starting with \`_\` or \`.\`, are not to-dos.
- Front matter: \`id\`, \`ref\`, \`parent\`, \`title\`, \`status\`, \`priority\`, \`labels\`, \`links\`, \`created\`, \`updated\`, \`completed\`. Other keys are kept. The description follows; notes go under \`## Notes\`.
- You may change \`status\` (backlog, ready, doing, review, done) and the notes; then set \`updated\` to the current UTC time. Never change \`id\` or \`ref\`.
- An address a file already has is kept as written; Dandori adds one only when it is missing.
- When you finish, set \`status: review\`.
- A sub-issue is a file with \`parent: <ADDRESS>\`, its parent's address; a sub-issue cannot have its own.
- To add a to-do, create a new \`.md\` file in the folder; only \`title\` is needed:

\`\`\`md
---
title: What needs doing
---
\`\`\`

A folder may also hold list files: \`.md\` files whose front matter has \`kanso: list\`. Each checkbox line is a to-do:

\`\`\`md
${LIST_EXAMPLE.join('\n')}
\`\`\`

- The \`## Backlog\`, \`## Ready\`, \`## Doing\`, \`## Review\` or \`## Done\` section above a line is its status; \`[x]\` is done.
- A line is \`- [ ] <ADDRESS> <title>\`, then any of \`!high\` \`!med\` \`!low\`, \`#label\`, links and \`key:value\` fields.
- Lines indented two spaces under it are its description; an indented checkbox is a sub-issue.
- A line \`Notes:\` under the description starts its notes: the lines after it, indented the same.
- A done line carries \`done:YYYY-MM-DD\`, the day it was done; keep a \`created:\` date as written.
- \`due:YYYY-MM-DD\`, \`repeat:weekly\`, \`waiting_for:"..."\`, \`blocked_by:<ADDRESS>\`, \`until:\` and \`done_by:\` words set those fields; removing one clears it.
- To add a to-do, add one line at the end of its section, without an address; Dandori gives it one.
- To update a to-do, change only its own lines. Keep every address as written; never renumber or reuse one.
- When you finish one, move its lines under \`## Review\`; for a sub-issue, add \`@review\`.

Common mistakes in a list file:

- \`- [] \` or \`-[ ]\`: write \`- [ ] \`, with a space in the brackets and after the dash.
- \`!urgent\`: the priorities are \`!high\`, \`!med\` and \`!low\` only.
- \`@done\`: mark a line done with \`[x]\`.
- Renumbering addresses: an address never changes, even out of order.
- Deleting a finished line: check it with \`[x]\` instead; a deleted line deletes its to-do.

Dandori reads file changes within a few seconds. A line it cannot read is shown to the user, and its to-do stays as it was until the line reads again.

Optional, on development loads only: \`orca plugin dev request local.dandori todos.list --json\`
${command ? cliBrief(command) : ''}`
/** The brief with no CLI command to give. */
export const AGENT_BRIEF = agentBrief()

/** Quick add examples, as typed. */
export const QUICK_ADD_EXAMPLES = ['Fix login on Safari #auth !high +web', 'Review acme/web#42 !low']

type Key = { keys: string[]; text: string }
/** `items`: inline markdown; `{expand}` and `{board}` stand for the header's icons. */
type Section = { id: string; title: string; lead?: string; items: string[]; code?: string[]; keys?: Key[]; after?: string }

export const GUIDE_SECTIONS: readonly Section[] = [
  {
    id: 'basics',
    title: 'Basics',
    items: [
      'Five statuses: Backlog, Ready, In progress, In review, Done. Click the circle to mark a to-do done; drag to move it.',
      'List or board: {board} in the header switches. {expand} opens either in a large tab of its own.',
      'Click **All work** to focus on one project, repo or workspace.',
      '**Follow workspace** in that menu shows the repo open in Orca: its project, else its to-dos; any other pick turns it off.',
      '**Priority** shows one level at a time; the bar on top is your progress by status.',
      'Click a to-do for its details: description, checklists, labels, links and agents.',
      'Sub-issues split a to-do one level deep; `^WEB-12` in quick add files one under WEB-12.',
      'A project can keep its to-dos in its repo, one per file or many in a list file; see To-dos as files.',
      '**Standup report**, in the More menu, lists what was done by day or week (from Monday), by project, within the focus, and copies it as markdown. To-dos removed by **Clear done** or deleted are not in it.'
    ]
  },
  {
    id: 'quick-add',
    title: 'Quick add',
    lead: 'Type into Add a to-do and press Enter:',
    code: QUICK_ADD_EXAMPLES,
    items: [
      '`#label` adds a label.',
      '`!high` `!med` `!low` set the priority.',
      '`+project` files it under a project, new or not.',
      '`^WEB-12` makes it a sub-issue of WEB-12, with its project and labels.',
      'Links and `owner/repo#123` become link chips.',
      '`due:2027-01-20`, `due:today`, `due:tomorrow` or a weekday such as `due:friday` or `due:fri` (the next one after today) sets a due date; today and overdue stand out. Set or clear it in the details.',
      '**Sort** orders the list and board by due date, priority or age; reordering by hand works in **Manual order**.',
      'Search matches every word you type; `#label`, `!high` and `+project` narrow by that field, and an address such as `WEB-12` finds its to-do.',
      '**Due**, beside the priority filter, shows only what is overdue, due today or due in the next 7 days; the status bar counts the overdue.',
      '**Views**, the bookmark at the end of the filter line, saves the filters, sort and search under a name; **Today** is built in.',
      '`repeat:weekly` (or `daily`, `monthly`, `yearly`, `2w`…) repeats it: ticking it creates the next one.'
    ]
  },
  {
    id: 'keys',
    title: 'Keys and gestures',
    keys: [
      { keys: ['/'], text: 'Search the to-dos.' },
      { keys: ['n'], text: 'Add a new to-do.' },
      { keys: ['s'], text: 'Change the status of the focused or open to-do.' },
      { keys: ['p'], text: 'Change the priority of the focused or open to-do.' },
      { keys: ['x'], text: 'Select the focused to-do; so does Ctrl/Cmd+click, Shift+click or Select over the list. Then set status, priority, project or due, or delete, with one Undo.' },
      { keys: ['Shift+Space'], text: 'While selecting, pick every row from the last one toggled; Shift+click does the same.' },
      { keys: ['⌘A'], text: 'While selecting, select all shown; Ctrl on Windows and Linux.' },
      { keys: ['Esc'], text: 'Leave selection, or close the details, a page or the search.' },
      { keys: ['Alt+↑', 'Alt+↓'], text: 'Move the focused to-do up or down one place in its group or column; Option on a Mac.' },
      { keys: ['⌘Z'], text: 'While an Undo bar shows (a to-do ticked done or deleted, or a change to several), undo it; Ctrl on Windows and Linux.' },
      { keys: ['⌘[', '⌘]'], text: 'Back and forward; Ctrl on Windows and Linux.' },
      { keys: ['⌘⇧X'], text: 'Anywhere in Orca: go to the agent that needs you; Ctrl+Shift on Windows and Linux. Orca’s palette has it as **Dandori: Go to the agent that needs you**, beside **Start the queue**.' },
      { keys: ['⌘⇧P'], text: 'Anywhere in Orca: reload to-dos from connected folders; Ctrl+Shift on Windows and Linux.' }
    ],
    items: [],
    after: 'The mouse’s back and forward buttons and a two-finger swipe do the same, in the pane under the pointer: to-dos or Notes.'
  },
  {
    id: 'agents',
    title: 'Working with agents',
    lead: 'Every to-do has an address such as `WEB-12`; click it in the details to copy it. Under **Agent** in the details:',
    items: [
      '**Start in New Session** opens an agent in a workspace with the to-do as its prompt, first its address and title (“Dandori to-do WEB-12: Fix login”).',
      '**Split with agent** (on a to-do that is not a sub-issue, with **Agent reports** on) has an agent read the code, change no files, and add the steps as sub-issues. It links no session.',
      '**Review with agent** (on a to-do In review, with **Agent reports** on) has an agent review the work on the to-do’s branches, change no files, and add its findings to the notes.',
      '**Flesh out with agent** (with **Agent reports** on) has an agent turn the to-do’s title, and what it has, into a description and a checklist. It adds only, changes no files and leaves the status alone.',
      '**Run steps** (on a to-do with open sub-issues, with **Agent reports** on) asks once, then has agents work through the steps one at a time without asking again, at most 8 in a run. Claude in manual mode still asks you to approve each report, so the run waits for you on every step. It ends when a step is stuck, when you change the step or its parent, or when you press **Stop**, which leaves the working agent running.',
      'A project’s **check command** (Projects page), such as `npm test`, must pass before an agent’s done ticks a to-do; a failure moves it to In review.',
      '**Add to queue** lines a to-do up; **Start** on the Queue gives each an agent in a new worktree, 2 at once. A usage limit or a restart pauses it; with **Resume after a usage limit** on (Settings, off by default) it starts again by itself once the limit resets. Its header folds it.',
      'On a to-do that waits on another, **Start when … is done** queues it once that one is ticked.',
      '**Prompt** shows what Start will say: edit it for one Start, or save it as a template.',
      'On a to-do In review or Done, **Send to its agent** types your answer or change request into its terminal.',
      '**New worktree** (when Orca can create workspaces) starts it instead in a new branch and worktree of the to-do’s Git project, named from the to-do (`web-12-fix-login`), off its default branch. The choice is kept per project.',
      '**Link a past session** ties in one you already ran.',
      '**Send to running agent** types “Work on this to-do:” and pastes the to-do into a running agent’s prompt, so the agent starts on it. An agent in another workspace is shown first. An agent that waits for you is not sent to: answer it first.',
      '**Copy for agent** copies the same hand-off for anywhere else.',
      'Linked agents show their live state; click one to jump back or resume it.',
      '**Toggle Checks**, under the sessions, shows the newest session’s workspace and toggles Orca’s Checks panel: one already open closes.',
      '**Agents now**, under the list, shows how long each agent has been working without stopping (“working 12m”). From 30 minutes it reads “Working too long”. Time it waits for you does not count.',
      '**Not on a to-do** lists agents working or waiting for you that no open to-do has. **Make to-do** adds one linked to that agent; nothing is started or typed.',
      'Status follows the agent: working → In progress, done → In review.',
      'A desktop notification tells you when a linked agent needs you, or an agent ticks a to-do done (a tick with a name, such as `dandori done WEB-12 --by Claude`). A to-do with a due date notifies once on its day, from 09:00. Turn these off with **Notifications** in Settings.',
      'An agent you start is asked to report back by itself: one line when it is done, which ticks the to-do, or when it is stuck, which puts it in review as needing you. An agent in a sandbox (Codex in workspace-write mode, Claude Code’s sandbox) may not be allowed to write that line. Turn it off with **Agent reports** in Settings. Off by default, **Hold unfinished checklists** in Settings sends an agent’s done to review, with a Needs you line naming the open checklist items, instead of ticking it; it stops mistakes, nothing more.',
      'An agent can also list, add, claim and tick to-dos itself from a terminal: turn on **Agent CLI** in Settings, which shows the command.',
      'In a project connected to a folder, the hand-off names the to-do’s file. Files Dandori cannot read show under the project in Manage projects; **Send to agent** or **Copy brief** has an agent convert them.',
      'A todo.txt in the folder or at the repo root shows there too; **Import** writes one file per task and leaves the original. Once an agent splits a file with many tasks, the original stays: list its name in `.kansoignore` (the list of files Dandori skips) and Dandori stops reading it.',
      'Split a large to-do into sub-issues and hand each to its own agent; each hand-off names its parent.'
    ]
  },
  {
    id: 'files',
    title: 'To-dos as files',
    lead: 'A project can keep its to-dos in a folder of its repo: each `.md` file is one to-do, and Dandori keeps both in sync. A file looks like this:',
    code: ['---', 'title: Fix login on Safari', 'status: ready', 'priority: high', '---', 'Done when Safari logs in.'],
    items: [
      'The lines between the `---` marks are the front matter: short `key: value` settings. Only `title` is needed; the text below is the description.',
      'To connect, pick **More** (`⋯`) › **Connect a folder** in the header, or **Connect folder** in Settings › Projects. Pick the repo, a folder and the project.',
      'Dandori suggests folders that hold files with front matter, or are named like todos or tasks, plus a new folder for to-do files, `.kanso/todos`.',
      'A repo can name its folder in a committed `.kanso/config.json`: `{ "todos": "agent/todos" }`. Open repos with it, or with the **Default folder** from Settings, are offered for connecting at the top of the list.',
      'The same file can set `prefix` (2–6 uppercase letters or digits, starting with a letter) and `project`, the project an offer creates. The prefix applies to new to-dos, in Settings › Projects too; existing ones keep their addresses.',
      'A file with several tasks shows to convert. **Use as list** reads it as a list file; or an agent splits it, and listing the original in `.kansoignore` (the list of files Dandori skips) stops Dandori reading it.',
      'A todo.txt shows under the project too; **Import** writes one file per task and leaves the original.',
      '**Let an agent set it up** has an agent find your existing lists and move them into the folder. The details of each to-do show its file under **File**, with **Open**.'
    ]
  },
  {
    id: 'lists',
    title: 'List files',
    lead: 'Many small to-dos can share one file. Add `kanso: list` to its front matter and each checkbox line is a to-do:',
    code: LIST_EXAMPLE,
    items: [
      'Sections set the status: `## Backlog`, `## Ready`, `## Doing`, `## Review`, `## Done`. `[x]` is done; other headings and text stay as they are.',
      'On a line, after the address and title: `!high` `!med` `!low` priority · `#label` · links · `@review` status · `due:2026-12-20` `repeat:weekly` `waiting_for:` `blocked_by:` `until:` `done_by:`, both ways · other `key:value` words kept as written.',
      'Indented lines are the description; an indented checkbox is a sub-issue. A `Notes:` line under the description starts the notes, indented the same.',
      '`done:2026-12-06` is written when a to-do is done; `created:` is kept when a line has it.',
      'Editing a to-do rewrites only its lines; a new one goes to the end of its section. Agents and other dates stay in Dandori.',
      'Dandori reads a changed file within a few seconds; Refresh reads at once.',
      'Lines it cannot read show in a bar at the top of the list, with **Open**; their to-dos stay as they were until the line reads again. A warning is a line read, maybe not as meant.',
      'Common mistakes: `- [] ` for `- [ ] `; `!urgent` (only `!high` `!med` `!low`); `@done` for `[x]`; renumbering addresses; deleting a finished line instead of checking it, which deletes its to-do.',
      'When a to-do outgrows its line, **Move to its own file** under **File** in its details.',
      'Prefer separate files for work agents do in parallel: two branches adding to one section conflict when merged.'
    ]
  },
  {
    id: 'practice',
    title: 'Good practice',
    items: [
      'One to-do per agent task, with the outcome in its description: the hand-off is all the agent gets.',
      'Use the address when you talk to an agent about a to-do.',
      'Notes for scratch, to-dos for work.',
      'Connect a project to a folder (More › Connect a folder in the header, or Settings › Projects › Connect folder) when its to-dos belong in the repo; edits agents make there show within seconds.',
      'Look over In review before you mark it Done.'
    ]
  },
  {
    id: 'agent-brief',
    title: 'For your agent',
    lead: 'Paste this into AGENTS.md, CLAUDE.md or an agent’s prompt.',
    items: []
  }
]

const ICONS: Record<string, string> = { expand: EXPAND_ICON, board: BOARD_ICON }
const text = (md: string): string => inline(md).replace(/\{(\w+)\}/g, (all, name: string) => (ICONS[name] ? `<span class="guide-icon">${ICONS[name]}</span>` : all))

/** One block per line, so a wrapped bullet hangs under its text. */
const codeHtml = (lines: readonly string[]): string =>
  `<pre class="guide-code"><code>${lines.map((l) => `<span class="gl${l.startsWith('- ') ? ' is-item' : ''}">${esc(l) || ' '}</span>`).join('')}</code></pre>`

function sectionHtml(s: Section, copied: Copied, command: string | null): string {
  const lead = s.lead ? `<p class="guide-lead">${text(s.lead)}</p>` : ''
  const code = s.code ? codeHtml(s.code) : ''
  const keys = s.keys
    ? `<ul class="guide-keys">${s.keys.map((k) => `<li><span class="guide-kbd">${k.keys.map((key) => `<kbd>${text(key)}</kbd>`).join('')}</span><span>${text(k.text)}</span></li>`).join('')}</ul>`
    : ''
  const items = s.items.length ? `<ul class="guide-list">${s.items.map((i) => `<li>${text(i)}</li>`).join('')}</ul>` : ''
  const after = s.after ? `<p class="guide-lead">${text(s.after)}</p>` : ''
  const brief =
    s.id === 'agent-brief'
      ? `<div class="guide-brief"><div class="guide-brief-bar"><span>markdown</span>${copyButton('copy-brief', 'text-btn guide-copy', 'Copy the instructions', `${COPY}Copy`, copied)}</div>${codeHtml(agentBrief(command).trimEnd().split('\n'))}</div>`
      : ''
  return `<section class="guide-sec" id="g-${s.id}" aria-labelledby="g-${s.id}-h"><h2 class="guide-h" id="g-${s.id}-h" tabindex="-1">${s.title}</h2>${lead}${code}${keys}${items}${after}${brief}</section>`
}

/** `nav`: the page's way out (pageNavHtml); `copied`: the instructions' Copy feedback; `command`: the CLI's, while Agent CLI is on. */
export const guideHtml = (nav: string, copied: Copied, command: string | null = null): string =>
  `${nav}\n<h1 class="page-title" tabindex="-1">Guide</h1>\n<div class="guide">${GUIDE_SECTIONS.map((s) => sectionHtml(s, copied, command)).join('')}</div>`
