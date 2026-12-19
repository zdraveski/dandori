<p align="center"><img src="images/icon.webp" alt="" width="128" /></p>

<h1 align="center">Dandori</h1>

<p align="center"><strong>Mission Control for Agent To-Dos</strong></p>

<p align="center">To-do list and kanban board for <a href="https://orca.dev">Orca</a>, with projects, notes and tasks you can hand to your coding agents.</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-5b8def" alt="License: MIT" />
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/app-dark.webp" />
    <img src="images/app-light.webp" alt="Dandori: the board with columns from Backlog to Done, beside the sidebar, where an open to-do shows the agent&#39;s question, a reply box and quick replies" width="960" />
  </picture>
</p>
<p align="center"><sub>The board and the sidebar, with demo data.</sub></p>

## Install

Needs Orca 1.4.274 or newer.

1. Install Dandori:

   ```sh
   orca plugin install zdraveski/dandori
   ```

2. Orca lists the access Dandori asks for and prints the same command with `--approve <fingerprint>`. Read the list, then run that command.

If Orca says plugins are off, run `orca plugin system on` first. [SECURITY.md](SECURITY.md) says what each permission is for.

## First steps

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/loop-dark.webp" />
    <img src="images/loop-light.webp" alt="How Dandori works, in four steps: type a to-do with its priority, project and due date; open it, pick an agent and a workspace, and start; watch the agents, one of which needs you; then check what is in review and what was done today, and by whom" width="960" />
  </picture>
</p>
<p align="center"><sub>Add a to-do, hand it to an agent, watch it work, review it.</sub></p>

1. Open Dandori in the sidebar. The first time, it shows the Guide: press **Add your first to-do**.
2. Type a to-do in **Add a to-do** and press Enter.
3. Open the to-do, pick the agent and workspace, and press **Start in new session**, or **Send to running agent** in **Actions** if one is already running. Start needs a workspace open in Orca, unless you tick **New worktree**. The menu offers Claude, Codex, Cursor, Antigravity, Gemini, Grok, Hermes, OpenClaw and Pi; tick any other agent Orca can start in **Settings** › **Agents to show**, once it is installed on your computer.

For agents that read and tick to-dos from a terminal, turn on **Agent CLI** in Dandori's Settings (off by default). Settings then shows the command they run. **Start** and agent reports do not need it.

## Plan the work

- **List or board**: Backlog, Ready, In progress, In review and Done, in the sidebar or in a large tab. Drag to move. [Large view →](docs/guide.md#large-view)
- **Details**: a description with a formatting toolbar, checklists with a progress bar, labels, priority, links to issues and PRs, and sub-issues one level deep (`^WEB-12` in a new to-do). Every to-do gets an address such as `WEB-12`. Step to the next or previous to-do with the arrows at the top, or **Alt+↑** and **Alt+↓**. [Quick add →](docs/guide.md#quick-add)
- **Right-click a to-do** (or press its **⋯**, **Shift+F10** or the Menu key) to start an agent on it, move it, set its priority or due date, duplicate it, copy it as Markdown or delete it. [Row menu →](docs/guide.md#row-menu)
- **Find things**: search with `/` (`@codex` finds what an agent worked on, `#bug` a label), filter by agent or label, sort, and save the filters as a view. **Today**, built in, shows what is due today or overdue. [Saved views →](docs/guide.md#saved-views)
- **Due and recurring dates**, with a desktop alert when a to-do is due. [Due dates →](docs/guide.md#due-dates)
- **Change several at once**, with one Undo. Ticking one to-do done can be undone too. [Select several →](docs/guide.md#select-several)
- **Standup report**: what was done by day or week, by project, ready to copy as markdown. [Standup report →](docs/guide.md#standup-report)
- **Notes**: markdown notes with titles, pins, search and a word count, a formatting toolbar while you write, and `.md` files beside them. [Notes pane →](docs/guide.md#notes-pane)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/plan-dark.webp" />
    <img src="images/plan-light.webp" alt="Planning in Dandori: the board's Ready, In progress and In review columns, with priorities, due dates and agents on the cards; the week's Standup report; and the Notes pane" width="960" />
  </picture>
</p>
<p align="center"><sub>The board, the Standup report and Notes.</sub></p>

## Hand it to agents

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/agents-dark.webp" />
    <img src="images/agents-light.webp" alt="Handing work to agents in Dandori: a to-do showing the agent&#39;s question with a reply box; the queue with two agents working and two to-dos waiting; and the Actions menu with split, review, flesh out, triage, send, copy and link" width="960" />
  </picture>
</p>
<p align="center"><sub>Answer an agent, queue the next to-dos, or run an action on one.</sub></p>

- **Pick your agents** in **Settings** › **Agents to show**: any agent Orca can start.
- **Start an agent** on a to-do, in an open workspace or a new branch and worktree. The to-do's status follows the agent, and the agent reports when it is done or stuck.
- **Queue**: line up to-dos, press **Start**, and agents take them in new worktrees, 2 at once. It pauses on a usage limit or a failed start; it can resume by itself once the limit resets (off by default).
- **Split, review, flesh out or triage**, from a to-do’s **Actions** menu: an agent breaks a to-do into sub-issues, reviews the work on it, writes its description and checklist, or suggests a priority, labels and a project, which you accept one by one. In a note, an agent suggests to-dos or a summary the same way. In each case it is told to change none of your files.
- **Run steps**: after one confirmation, agents work through a to-do's sub-issues one at a time, at most 8 in a run.
- **Retry with another agent** when one stopped on a usage limit or an error.
- **Needs you**: a tab that appears when an agent waits for your answer, and the agent's newest report at the top of the to-do, with who finished it.
- **Agents now**, in the line under the list, shows what each agent is doing and for how long, and lists agents that are on no to-do, so you can make one.
- **Checks before done**: a command per project, such as `npm test`, must pass before an agent's report ticks a to-do. **Hold unfinished checklists** (off by default) sends a report on a to-do with open checklist items to review instead. **Review by another agent** (off by default) has a different agent review each to-do an agent finishes; a finding sends it back to review.
- **Answer an agent** from the to-do, with quick replies, and edit what **Start** tells it.
- **Stay informed**: desktop notifications, counts in the status bar, and a shortcut to the agent that needs you (`Cmd+Shift+X`, Ctrl on Windows and Linux).

More: [Agents and the CLI →](docs/guide.md#cli)

## To-dos as files in your repo

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/files-dark.webp" />
    <img src="images/files-light.webp" alt="One to-do twice: as a markdown file with front matter in the repo's agent/todos folder, and open in Dandori with the same title, checklist, status, priority and file path" width="960" />
  </picture>
</p>
<p align="center"><sub>A connected folder keeps the file and the to-do in step.</sub></p>

- **Connect folder**: two-way sync between a project and a folder of `.md` to-dos in its repo. [Connect folder →](docs/guide.md#connect-folder)
- **List files**: many small to-dos in one markdown checklist. [List files →](docs/guide.md#list-files)
- **Repo-declared folders**: a repo can name its to-do folder in `.dandori/config.json`, and Dandori offers to connect it. [Repo-declared folders →](docs/guide.md#repo-declared-folders)

The [guide](docs/guide.md) covers everything; a short tour is in the panel: **More** (`⋯`) › **Guide** in the header.

## Develop

To work on Dandori itself, load its folder as a development plugin: `orca plugin dev load <folder>`. `.github/art/make.sh` renders the images (macOS).

## License

[MIT](LICENSE).
