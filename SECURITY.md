# Security

## Reporting a vulnerability

Report it privately through [GitHub's private vulnerability reporting](https://github.com/zdraveski/dandori/security/advisories/new), not in a public issue. If the flaw is also in Todo Kanso, the upstream plugin, report it to 0xskars through [GitHub's private vulnerability reporting](https://github.com/0xskars/todo-kanso/security/advisories/new). Include what you found, how to reproduce it and the Dandori and Orca versions.

Fixes go into the latest version.

## What Dandori can do

Dandori is a `trusted-worker` plugin: its worker runs as a Node.js process on the Orca host with your user account's access. It makes no network requests. Apart from agent reports and the agent CLI (below), it touches files only in file mode (**Storage** = `files`): it writes and deletes `.md` files under `<repo>/.kanso/todos` of local workspaces, reads them back on **Reload**, and checks `<repo>/.git` to find a repo's main checkout.

With the **Agent reports** setting on (the default), it also uses one file outside your repos: `~/.dandori/<id>/inbox.md` in your home folder, where `<id>` is a random id each install of Dandori keeps in its own storage, so a development load and the installed plugin never read each other's file. When it first starts an agent on a to-do it creates that folder, and from then on it reads `inbox.md` every 5 seconds: it renames the file to `inbox.md.taken`, reads at most its first 256 KiB, and deletes it. It acts only on lines `done <ADDRESS> <text>` or `stuck <ADDRESS> <text>` whose address (or id) names a to-do this install gave the report lines to (it keeps the ids of the last 500); every other line is skipped, and a line naming any other to-do is logged by its address only. Control characters and the invisible characters that hide or reorder text are dropped from the text. The most such a line can do is tick that to-do done or move it to In review, with its text (at most 300 characters) added to the notes. A workspace on another host (SSH) or in WSL gets no report lines. Any program running as you can write to that file. With the setting off, Dandori neither adds the report lines to prompts nor reads the file.

With the **Agent CLI** setting on (off by default), the worker writes `~/.dandori/cli.id`, which names the install the CLI talks to, and about seven times a second reads `~/.dandori/<id>/cli/`, where `bin/dandori.mjs` leaves requests and reads answers. Any program running as you can write there, so while the setting is on any such program can list every to-do with its notes, add to-dos, change a to-do's status, who ticked it, due date, repeat, notes and wait, and record an agent terminal as working on one. It cannot delete, start or resume an agent, type into a terminal, or change an existing to-do's title, description, priority, labels, project, links, parent or code folder. Request files are read only if they are regular files (no links) named as the CLI names them and at most 256 KiB, at most 20 per pass; a request whose 10 seconds have passed is dropped, and each is applied at most once. The folder and its files are made for your user only, where the system has file modes. With the setting off the worker reads and writes none of this; turning it off, or stopping the plugin, removes `cli.id` if it names this install. The `~/.dandori/<id>/cli/` folder stays, also after an uninstall.

It asks Orca for:

| Capability | Why |
| --- | --- |
| `storage:own` | Keep to-dos, notes, addresses, label colours and view state in Dandori's own storage. |
| `workspace:read` | List workspaces and the agents running in them, for Start, Send, Focus and file storage. |
| `workspace:write` | Open a linked session's workspace and focus its terminal. |
| `agent:read` | Hear agent status changes, to show live state and move to-dos. |
| `agent:launch` | Start an agent on a to-do and resume a linked session. |
| `history:read` | List past agent sessions so one can be linked (titles and metadata, never the conversation). |
| `settings:own` | Read Dandori's own settings. |
| `terminal:send` | Type a to-do into a running agent's terminal (Send to agent). |
| `notifications:show` | Show a desktop notification when an agent needs you or ticks a to-do done (the **Notifications** setting turns it off). |
| `workspace:create` | Start in a new worktree: only when you press Start with **New worktree** on, create one workspace (a new Git branch and worktree, named from the to-do, off the project's default branch) in the to-do's Git project, local or SSH, and start the agent you picked there. Orca runs that project's setup script as its settings say. Dandori never deletes a workspace, and one whose agent failed to start is kept. |

It also runs on two of Orca's hooks, `agent.tool.before` and `agent.tool.after`, to show the tool each agent runs now in **Agents now**. From each call it reads only the tool's name (with the terminal and call ids that pair a call with its end), never the tool's input or output. The names are kept in the worker's memory (at most 32 open calls in each of 64 terminals) and sent only to Dandori's own panel; they are never stored or sent anywhere else, and are gone when the worker stops. The `before` hook returns at once with no answer, so it never changes, delays or refuses a tool call.

`orca plugin inspect .` prints the same access as Orca describes it.
