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

## Features

- **List or board**: Backlog → Ready → In progress → In review → Done, in the sidebar or, one click away, a large tab; drag to move. [Large view →](docs/guide.md#large-view)
- **Projects, labels, priority**: markdown descriptions, checklists, links to issues and PRs, search with `/`. [Quick add →](docs/guide.md#quick-add)
- **Due dates**: a to-do can have a date; today and overdue stand out on rows and board cards. [Due dates →](docs/guide.md#due-dates)
- **Recurring to-dos**: daily, weekly, monthly, yearly or every few of those; ticking one creates the next. [Recurring to-dos →](docs/guide.md#recurring-to-dos)
- **Select several**: set status, priority, project or due date on many to-dos at once, or delete them, with one Undo. [Select several →](docs/guide.md#select-several)
- **Addresses**: every to-do gets one like `WEB-12`, so agents can find it. [CLI →](docs/guide.md#cli)
- **Sub-issues**: split a to-do one level deep with `^WEB-12` in quick add, and hand each piece to its own agent.
- **Manage projects**: rename, recolour, link a repo or delete; addresses never change. [Projects →](docs/guide.md#projects)
- **Agent sessions**: start an agent on a to-do or let one claim it; its status follows the agent, one click jumps back.
- **New worktree**: start the agent in a fresh branch and worktree of the to-do's project, named after the to-do. [New worktree →](docs/guide.md#cli)
- **Notifications**: a desktop notification when an agent on a to-do needs you, or ticks a to-do done. [Notifications →](docs/guide.md#cli)
- **Agent reports**: an agent you start on a to-do says by itself when it is done or stuck, with a one-line summary; Dandori ticks the to-do or marks it as needing you. [Agent reports →](docs/guide.md#cli)
- **Notes pane**: quick markdown notes and `.md` files under your to-dos.
- **Connect folder**: sync a project two ways with a folder of `.md` to-dos in its repo; files keep their names, and an agent converts the ones Dandori cannot read. Connect from **More** (`⋯`) in the header or Settings › Projects › Connect folder. [Connect folder →](docs/guide.md#connect-folder)
- **List files**: many small to-dos in one markdown checklist, opted in with `kanso: list`; sections are statuses and `!high #tag` work as in quick add. [List files →](docs/guide.md#list-files)
- **Repo-declared folders**: a committed `.kanso/config.json` names a repo's to-do folder, and Dandori offers to connect it in one click. [Repo-declared folders →](docs/guide.md#repo-declared-folders)
- **Back and forward**: swipe, Cmd+[ / Cmd+], or the mouse buttons.
- **Guide**: **More** (`⋯`) › **Guide** in the header explains it in short, with instructions to paste into your agent's AGENTS.md. [Guide →](docs/guide.md)

## Install

Needs Orca 1.4.274 or newer.

```sh
orca plugin install zdraveski/dandori
```

Orca lists the access Dandori asks for and prints the same command with `--approve <fingerprint>`; run that one. If Orca says plugins are off, run `orca plugin system on` first.

For your coding agents, turn on **Agent CLI** in Dandori's Settings (off by default). It shows the command they run.

To work on Dandori itself, load its folder as a development plugin: `orca plugin dev load <folder>`.

## Credit

Dandori is a fork of [Todo Kanso](https://github.com/0xskars/todo-kanso) by 0xskars (MIT).

## License

[MIT](LICENSE), with the original copyright of 0xskars.
