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
    <img src="images/hero-light.png" alt="Dandori in the Orca sidebar: the list with notes, a to-do sent to a running agent, and projects with a markdown note" width="960" />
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

For agents that read and tick to-dos from a terminal, turn on **Agent CLI** in Dandori's Settings (off by default). Settings then shows the command they run.

## Features

### Plan the work

- **List or board**: Backlog → Ready → In progress → In review → Done, in the sidebar or in a large tab one click away. Drag to move. [Large view →](docs/guide.md#large-view)
- **Projects, labels, priority**: add markdown descriptions, checklists and links to issues and PRs. Press `/` to search. [Quick add →](docs/guide.md#quick-add)
- **Due dates**: today and overdue stand out on rows and board cards. [Due dates →](docs/guide.md#due-dates)
- **Recurring to-dos**: daily, weekly, monthly, yearly or every few of those. Ticking one creates the next. [Recurring to-dos →](docs/guide.md#recurring-to-dos)
- **Sub-issues**: add `^WEB-12` to a new to-do to put it under `WEB-12` (one level deep), and hand each piece to its own agent.
- **Notes**: quick markdown notes and `.md` files under your to-dos.

### Hand it to agents

- **Agent sessions**: start an agent on a to-do, or let one claim it. The to-do's status follows the agent, and one click takes you back to it.
- **New worktree**: start the agent in a fresh branch and worktree of the to-do's project, named after the to-do.
- **Notifications**: your desktop tells you when an agent on a to-do needs you, or ticks a to-do done.
- **Agent reports**: an agent you start on a to-do reports by itself when it is done or stuck, with a one-line summary. Dandori ticks the to-do or marks it as needing you.
- **Addresses**: every to-do gets one like `WEB-12`, so agents can find it.

More on all of these: [Agents and the CLI →](docs/guide.md#cli)

### Keep it in order

- **Select several**: set status, priority, project or due date on many to-dos at once, or delete them, with one Undo. [Select several →](docs/guide.md#select-several)
- **Manage projects**: rename, recolour, link a repo or delete. Addresses never change. [Projects →](docs/guide.md#projects)
- **Back and forward**: swipe, Cmd+[ / Cmd+], or use the mouse buttons.
- **Guide**: **More** (`⋯`) › **Guide** in the header is a short tour, with instructions to paste into your agent's AGENTS.md. [Full guide →](docs/guide.md)

### To-dos as files in your repo

- **Connect folder**: two-way sync between a project and a folder of `.md` to-dos in its repo. Files keep their names, and an agent converts the ones Dandori cannot read. Start from **More** (`⋯`) or **Settings › Projects › Connect folder**. [Connect folder →](docs/guide.md#connect-folder)
- **List files**: keep many small to-dos in one markdown checklist by adding `kanso: list` to its front matter. Sections are statuses, and `!high #tag` work as in **Add a to-do**. [List files →](docs/guide.md#list-files)
- **Repo-declared folders**: a repo can commit a `.kanso/config.json` that names its to-do folder. Dandori then offers to connect it in one click. [Repo-declared folders →](docs/guide.md#repo-declared-folders)

## Develop

To work on Dandori itself, load its folder as a development plugin: `orca plugin dev load <folder>`.

## Credit

Dandori is a fork of [Todo Kanso](https://github.com/0xskars/todo-kanso) by 0xskars (MIT).

## License

[MIT](LICENSE), with the original copyright of 0xskars.
