<p align="center"><img src="images/icon.png" alt="" width="128" /></p>

<h1 align="center">Dandori</h1>

<p align="center"><strong>Mission Control for Agent To-Dos</strong></p>

<p align="center">To-do list and kanban board for <a href="https://orca.dev">Orca</a>, with projects, notes and tasks you can hand to your coding agents.</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-5b8def" alt="License: MIT" />
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/hero-dark.png" />
    <img src="images/hero-light.png" alt="Dandori in the Orca sidebar: the list with due dates and notes, the queue with two agents working and two waiting, and a project's menu in Settings" width="960" />
  </picture>
</p>

## Install

Needs Orca 1.4.274 or newer.

1. Install Dandori:

   ```sh
   orca plugin install zdraveski/dandori
   ```

2. Orca lists the access Dandori asks for and prints the same command with `--approve <fingerprint>`. Read the list, then run that command.

If Orca says plugins are off, run `orca plugin system on` first.

## First steps

1. Open Dandori in the sidebar.
2. Type a to-do in **Add a to-do**.
3. Open the to-do, pick the agent and workspace, and press **Start in New Session**, or **Send to running agent** if one is already running.

For agents that read and tick to-dos from a terminal, turn on **Agent CLI** in Dandori's Settings (off by default). Settings then shows the command they run. Settings also has the theme, notifications and agent reports, and whether sub-issues sit under their parent.

## Features

### Plan the work

- **List or board**: Backlog → Ready → In progress → In review → Done, in the sidebar or in a large tab one click away. Drag to move. [Large view →](docs/guide.md#large-view)
- **Projects, labels, priority**: add markdown descriptions, checklists and links to issues and PRs. Labels can take a colour, and **Clear colour** puts the default back. [Quick add →](docs/guide.md#quick-add)
- **Search, sort, filter**: press `/` to search, with `#label`, `!high` and `+project` to narrow it. **Sort** by due date, priority, newest or oldest; filter by priority or due date.
- **Due dates**: today and overdue stand out on rows and board cards; a desktop alert says when one is due. [Due dates →](docs/guide.md#due-dates)
- **Recurring to-dos**: daily, weekly, monthly, yearly or every few of those. Ticking one creates the next. [Recurring to-dos →](docs/guide.md#recurring-to-dos)
- **Sub-issues**: add `^WEB-12` to a new to-do to put it under `WEB-12` (one level deep), and hand each piece to its own agent.
- **Notes**: quick markdown notes and `.md` files. Notes show a short snippet, can be pinned to the top, and can be searched by title and text with the matches marked. A failed save keeps your text. [Notes pane →](docs/guide.md)
- **Status bar**: open to-dos, with how many need you, wait, are in progress or are overdue. Click it to show or hide the sidebar.

### Hand it to agents

- **Agent sessions**: start an agent on a to-do, or let one claim it. The to-do's status follows the agent, and one click takes you back to it.
- **Split with agent**: an agent reads the code and breaks a to-do into sub-issues, changing no files.
- **Review with agent**: an agent reviews the work on a to-do In review and adds its findings to the notes. It picks a different agent than the one that built it when it knows another, and you can change it.
- **Retry with another agent**: when an agent stopped on a usage limit or an error, start another one in the same workspace. If the old session can still be resumed, you are warned first.
- **Flesh out with agent**: an agent turns a to-do’s title into a description and a checklist, keeping what you wrote.
- **Run steps**: after one confirmation, agents work through a to-do's sub-issues one at a time, unattended, at most 8 in a run. It ends when a step is stuck, when you change the step or its parent, or when you press Stop.
- **New worktree**: start the agent in a fresh branch and worktree of the to-do's project, named after the to-do.
- **Queue**: line up to-dos, press **Start**, and agents take them in new worktrees, 2 at once. **Pause** stops new ones; it also pauses itself on a usage limit or a failed start, and says why. A waiting to-do can join by itself once its blocker is done.
- **Check command**: a command such as `npm test` per project that must pass before an agent’s report ticks a to-do.
- **Hold unfinished checklists** (off by default): an agent’s done on a to-do with an unchecked checklist item goes to In review with a note saying what is open.
- **Prompt and reply**: see and edit what **Start** tells the agent, save templates, and send your answer from the to-do’s details. Quick replies fill the box with a common answer and never send it.
- **Progress**: agents tick checklist items as they go, and a failed turn shows **Usage limit** with its reset time or **Stopped with an error**.
- **Agents now**: the panel lists the agents working on to-dos, with the tool each one runs. Click a row to open its terminal.
- **Notifications**: your desktop tells you when an agent on a to-do needs you or ticks one done, when a failed turn's usage limit resets, and when a run of steps ends.
- **Agent reports**: an agent you start on a to-do reports by itself when it is done or stuck, with a one-line summary. Dandori ticks the to-do or marks it as needing you.
- **Addresses**: every to-do gets one like `WEB-12`, so agents can find it.

More on all of these: [Agents and the CLI →](docs/guide.md#cli)

### Keep it in order

- **Select several**: set status, priority, project or due date on many to-dos at once, or delete them, with one Undo. [Select several →](docs/guide.md#select-several)
- **Manage projects**: rename, recolour, link a repo or delete. Addresses never change. [Projects →](docs/guide.md#projects)
- **Reload from files**: the refresh button in the header (or the command **Dandori: Reload to-dos from connected folders**) reads connected folders at once; changes are also picked up within seconds.
- **Back and forward**: swipe, Cmd+[ / Cmd+] (Ctrl on Windows and Linux), or use the mouse buttons.
- **Guide**: **More** (`⋯`) › **Guide** in the header is a short tour, with instructions to paste into your agent's AGENTS.md. [Full guide →](docs/guide.md)

### To-dos as files in your repo

- **Connect folder**: two-way sync between a project and a folder of `.md` to-dos in its repo. Files keep their names, and an agent converts the ones Dandori cannot read. Start from **More** (`⋯`) or **Settings › Projects › Connect folder**. [Connect folder →](docs/guide.md#connect-folder)
- **List files**: keep many small to-dos in one markdown checklist by adding `kanso: list` to its front matter. Sections are statuses, and `!high #tag` work as in **Add a to-do**. [List files →](docs/guide.md#list-files)
- **Repo-declared folders**: a repo can commit a `.kanso/config.json` that names its to-do folder. Dandori then offers to connect it in one click. [Repo-declared folders →](docs/guide.md#repo-declared-folders)

## Develop

To work on Dandori itself, load its folder as a development plugin: `orca plugin dev load <folder>`.

## License

[MIT](LICENSE).
