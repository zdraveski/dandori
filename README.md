<p align="center"><img src="images/icon.webp" alt="" width="112" /></p>

<h1 align="center">Dandori</h1>

<p align="center"><strong>Mission Control for Agent To-Dos</strong><br />
A to-do list and kanban board for <a href="https://orca.dev">Orca</a>. Hand a to-do to Claude, Codex or another coding agent, answer its questions, review the result.</p>

<p align="center">
  <a href="https://github.com/zdraveski/dandori/releases/latest"><img src="https://img.shields.io/github/v/release/zdraveski/dandori?label=version&color=5b8def" alt="Latest version" /></a>
  <img src="https://img.shields.io/badge/Orca-1.4.274%2B-5b8def" alt="Needs Orca 1.4.274 or newer" />
  <a href="https://github.com/zdraveski/dandori/actions/workflows/ci.yml"><img src="https://github.com/zdraveski/dandori/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-5b8def" alt="License: MIT" /></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#first-steps">First steps</a> ·
  <a href="#plan-the-work">Plan</a> ·
  <a href="#hand-it-to-agents">Agents</a> ·
  <a href="#to-dos-as-files-in-your-repo">Files</a> ·
  <a href="docs/guide.md">Guide</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/app-dark.webp" />
    <img src="images/app-light.webp" alt="Dandori: the board with columns from Backlog to Done, beside the sidebar, where an open to-do shows the agent&#39;s question, a reply box and quick replies" width="960" />
  </picture>
</p>
<p align="center"><sub>The board and the sidebar, with demo data.</sub></p>

| ✅ Plan | 🤖 Hand off | 📝 Notes | 📁 Files |
| --- | --- | --- | --- |
| A list or a board, from Backlog to Done, with projects, due dates and saved views | Start an agent on a to-do, queue several, answer their questions, review | Markdown notes next to your to-dos | To-dos as `.md` files in your repo, kept in step |

## Install

You need [Orca](https://orca.dev) 1.4.274 or newer.

**1. Install.** Run this in a terminal (Orca's own works):

```sh
orca plugin install zdraveski/dandori
```

**2. Approve.** Orca stops, lists the access Dandori asks for, and prints the same command with `--approve <fingerprint>`. Read the list, then run that command. [SECURITY.md](SECURITY.md) says what each permission is for.

**3. Open.** Pick **Dandori** in Orca's right sidebar. **To-dos** in the status bar shows and hides the sidebar.

> [!TIP]
> If Orca says plugins are off, run `orca plugin system on` first.

To update or remove it, use the key that `orca plugin list` shows:

```sh
orca plugin update <plugin-key>
orca plugin uninstall <plugin-key>
```

> [!WARNING]
> Before you uninstall, export your to-dos: **More** (`⋯`) › **Settings** › **Export**. Estimates, agent time and Activity are not in the file.

## First steps

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/loop-dark.webp" />
    <img src="images/loop-light.webp" alt="How Dandori works, in four steps: type a to-do with its priority, project and due date; open it, pick an agent and a workspace, and start; watch the agents, one of which needs you; then check what is in review and what was done today, and by whom" width="960" />
  </picture>
</p>

1. **Add.** Dandori opens directly to the **Add a to-do** composer and an inline starter card with clickable sample pills. Type in **Add a to-do** (or click a sample pill) and press Enter. The Guide is available via **More (`⋯`) › Guide** or the starter card's **Guide** link. Quick add reads details as you type:

   ```
   Fix login #auth !high +web due:friday
   ```

2. **Start.** Open the to-do, pick the agent and workspace, and press **Start in new session**. You need a workspace open in Orca, unless you tick **New worktree**.
3. **Review.** The to-do follows the agent. It tells you when it is done or stuck.

<details>
<summary><strong>Which agents are in the menu?</strong></summary>

Claude, Codex, Cursor, Antigravity, Gemini, Grok, Hermes, OpenClaw and Pi. Tick any other agent Orca can start in **Settings** › **Agents to show**, once it is installed on your computer.

</details>

To let agents list, add, claim and tick to-dos from a terminal, turn on **Agent CLI** in Dandori's Settings (off by default). Settings then shows the command they run, and **More › Guide** ends with instructions to copy into your agent. **Start** and agent reports do not need it.

## Plan the work

| | What you get |
| --- | --- |
| **List or board** | Backlog, Ready, In progress, In review and Done, in the sidebar or a large tab. Drag to move. [Large view →](docs/guide.md#large-view) |
| **Details** | Description, checklists with a progress bar, labels, priority, links to issues and PRs, sub-issues one level deep. Every to-do gets an address such as `WEB-12`. [Quick add →](docs/guide.md#quick-add) |
| **Right-click menu** | Start an agent, move, set priority or due date, duplicate, copy as Markdown, delete. Also on **⋯**, **Shift+F10** and the Menu key. [Row menu →](docs/guide.md#row-menu) |
| **Search and views** | `/` searches (`@codex` finds what an agent worked on, `#bug` a label). Filter, sort and save views. **Today** shows what is due or overdue. [Saved views →](docs/guide.md#saved-views) |
| **Due dates** | One-off or recurring, with a desktop alert. [Due dates →](docs/guide.md#due-dates) |
| **Change several** | Select many to-dos and change them at once, with one Undo. [Select several →](docs/guide.md#select-several) |
| **Calendar** | A month of due dates with a dot per to-do; pick a day to list what is due. [Calendar →](docs/guide.md#calendar) |
| **Standup report** | What was done by day or week and by project, ready to copy as markdown. [Standup report →](docs/guide.md#standup-report) |
| **Scratchpad** | Markdown scratchpad notes with titles, pins, search and a formatting toolbar, saved beside your to-dos. [Scratchpad pane →](docs/guide.md#scratchpad-pane) |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/plan-dark.webp" />
    <img src="images/plan-light.webp" alt="Planning in Dandori: the board's Ready, In progress and In review columns, with priorities, due dates and agents on the cards; the week's Standup report; and the Scratchpad pane" width="960" />
  </picture>
</p>
<p align="center"><sub>The board, the Standup report and the Scratchpad pane.</sub></p>

## Hand it to agents

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/agents-dark.webp" />
    <img src="images/agents-light.webp" alt="Handing work to agents in Dandori: a to-do showing the agent&#39;s question with a reply box; the queue with two agents working and two to-dos waiting; and the Actions menu with split, review, flesh out, triage, send, copy and link" width="960" />
  </picture>
</p>
<p align="center"><sub>Answer an agent, queue the next to-dos, or run an action on one.</sub></p>

### Start

| Way | What happens |
| --- | --- |
| **Start in new session** | A new agent takes the to-do, in an open workspace or a new branch and worktree. |
| **Send to running agent** (**Actions**) | An agent already running takes it. |
| **Queue** (**Add to queue**, then **Start**) | Agents take the to-dos in new worktrees, 2 at once, at most 8 per Start. |
| **Run steps** | After one confirmation, agents work through a to-do's sub-issues one at a time, at most 8 in a run. |

The **Actions** menu can also ask an agent to **split** a to-do into sub-issues, **review** the work, **flesh out** its description, or **triage** it (priority, labels, project; you accept each). The agent is told to change none of your files.

### Stay on top

- **Needs you** appears when an agent waits for your answer. Answer a question or a permission prompt in the agent's terminal.
- Once an agent's turn is over, send it a reply or a change request from the to-do, with quick replies.
- **Agents now**, under the list, shows what each agent is doing and for how long.
- Desktop notifications and counts in the status bar.
- `Cmd+Shift+X` (Ctrl on Windows and Linux) jumps to the agent that needs you.
- If an agent stops on a usage limit or an error, **retry with another agent**.

### Checks and automation

All off until you set them up:

- **Check command**: a command per project, such as `npm test`, must pass before an agent's report ticks a to-do.
- **Hold unfinished checklists**: a report on a to-do with open checklist items goes to review instead of Done.
- **Review by another agent**: a different agent reviews a to-do an agent finishes with a `done` report (not `dandori done`), at most two in ten minutes. This starts an agent without you.
- **Resume after a usage limit**: the queue starts again by itself. This starts agents without you.

More: [Settings →](docs/guide.md#settings) · [Agents and the CLI →](docs/guide.md#cli)

## To-dos as files in your repo

Connect a project to a folder, and each to-do is a `.md` file that syncs both ways.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/files-dark.webp" />
    <img src="images/files-light.webp" alt="One to-do twice: as a markdown file with front matter in the repo's agent/todos folder, and open in Dandori with the same title, checklist, status, priority and file path" width="960" />
  </picture>
</p>
<p align="center"><sub>A connected folder keeps the file and the to-do in step.</sub></p>

```md
---
ref: WEB-12
title: "Fix: the login bug"
status: doing
priority: high
labels: [auth]
---

- [x] Reproduce it
- [ ] Fix the redirect
```

- **Connect folder**: two-way sync between a project and a folder of to-dos. [Connect folder →](docs/guide.md#connect-folder)
- **List files**: many small to-dos in one markdown checklist. [List files →](docs/guide.md#list-files)
- **Repo-declared folders**: a repo names its to-do folder in `.dandori/config.json`, and Dandori offers to connect it. [Repo-declared folders →](docs/guide.md#repo-declared-folders)

## Your data

- To-dos and notes stay in Orca's plugin storage on your computer. A connected project also keeps its to-dos as files in your repo.
- Agent reports, CLI files and exports are in `~/.dandori`.
- [Export and restore →](docs/guide.md#export-and-restore) · [What Dandori can access →](SECURITY.md)

## Troubleshooting

<details>
<summary><strong>Common problems</strong></summary>

| Problem | What to do |
| --- | --- |
| Install or update stops with `approval_required` | Read the access list, then run the `--approve` command Orca prints. |
| **Start** does not work | Open a workspace in Orca, or tick **New worktree**. |
| An agent is missing from the menu | Tick it in **Settings** › **Agents to show**. |
| An agent cannot read or tick to-dos from a terminal | Turn on **Agent CLI** in Dandori's Settings. |
| The queue is paused | A usage limit, a failed start or a restart pauses it. Press **Start**. |

</details>

## More

[Guide](docs/guide.md) (also in the panel: **More** `⋯` › **Guide**) · [Keys](docs/guide.md#keys) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE).
