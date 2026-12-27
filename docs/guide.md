# Dandori guide

The same in short, with instructions for your agent: **More** (`⋯`) › **Guide** in the panel's header, or **Guide** in Settings.

## Quick add

```
Fix login #auth !high +web acme/web#42
```

`#label` · `!high` `!med` `!low` · `+project` · `^WEB-12` (a sub-issue of WEB-12; it starts with its project and labels) · `due:2027-01-20`, `due:today`, `due:tomorrow`, `due:friday` or `due:fri` (the next such day after today) · `repeat:weekly` · links (URLs or `owner/repo#123`)

## Due dates

A to-do can have a due date: a calendar date (`YYYY-MM-DD`), with no time, read as your local day. Set or clear it in the details under **Due**, with `due:` in quick add, with `dandori due <ref> <date|today|tomorrow|none>`, or as `due` on `todos.add` and `todos.update` (`null` clears it). A row and a board card show the date; while the to-do is not done, today's and a past date say **Today** or **Overdue**, with their own mark and border. Sub-issues do not take their parent's date.

## Recurring to-dos

A to-do can repeat: `daily`, `weekly`, `monthly`, `yearly`, or a count of days, weeks, months or years such as `2d`, `3w`, `6m`, `2y`. Set it in the details under **Repeat**, with `repeat:` in quick add, with `dandori repeat <ref> <rule|none>`, or as `repeat` on `todos.add` and `todos.update` (`null` clears it).

When a repeating to-do is marked done (in the panel, by `dandori done`, by an agent's report or in its file), Dandori creates the next one, once:

- It has the same title, project, labels, priority, description (checklist unticked), links, parent and code folder, and status **Ready**. Sessions, notes, the wait, who ticked it and the sub-issues are not copied.
- Its due date moves on from the old due date by whole steps to the first one after today. A to-do with no due date counts from the day it was done. Monthly and yearly dates that fall past a month's end take its last day, and later ones count from that day.
- The repeat rule moves to the new to-do. Reopening the old one and ticking it again creates nothing.

A to-do that is already done when it gets a rule, or that arrives done in a file, creates nothing.

**Sort** (beside the filters) orders each group or column by **Due date** (undated last), **Priority**, **Newest** or **Oldest**; **Manual order** is your own, and breaks ties. It is remembered, for the panel and the board. While sorted, dragging to another group still changes the status, but reordering (drag or `Alt+↑` `Alt+↓`) is off, so your manual order stays as it was.

**Group by → Project**, in the same menu, puts the list under one heading per project with its done count, "No project" last; the board and the On hold tab keep their own columns and groups. While grouped by project, to-dos cannot be dragged or keyed into another order or status from the list.

A to-do's details list what it **Blocks**: the open to-dos whose wait is on it. A **Doing** to-do with no change and no agent session for 3 days says **quiet 3d**, unless it waits on something or has sub-issues.

**Search** (`/`) shows the to-dos that match every word, in any order, in the address, title, description, notes, labels, links, or a linked session's workspace and agent. `#label` looks at labels only, `!high`, `!med` and `!low` at the priority, and `+web` at projects whose name starts with it, and `@codex` at the to-dos that agent worked on or finished. **Agent · Label** (beside the priority filter) lists the agents and labels in the list, with counts, and writes the term into the search; picking it again takes it out. The `query` of `todos.list` reads the same way.

The **Needs you** tab shows while an agent waits for your answer or a to-do In review has a `Needs you:` line in its notes, and lists only those to-dos.

**Due** (beside the priority filter) narrows the list or board to **Overdue**, **Due today** or **Next 7 days** (the last two include what is overdue). It works with the priority filter and the search, only open to-dos with a date match, and, like the priority filter, it is not remembered.

## Row menu

Right-click a to-do in the list or a card on the board, or press the **⋯** that shows on hover, or **Shift+F10** or the Menu key on a focused row or card. The menu has:

- **Start agent**: the agent you picked last starts on it without opening the to-do: in a new worktree when its project has **New worktree** on, else in its project's workspace, else in the focused one. Open to-dos only.
- **Move to** another status, **Priority**, and **Due** today, tomorrow or next week (7 days from today), or none. Status, priority and due are for open to-dos.
- **Snooze**: hide an open to-do until **1 hour** from now, **Tomorrow 9:00** or **Monday 9:00** (the next Monday; a Monday today means next week). **Unsnooze** brings it back at once. It is the same time wait as the details' **Waiting on › until**, so nothing new is stored and an older Dandori shows it as an ordinary timed wait. A to-do waiting for a person or another to-do has no Snooze.
- **Duplicate**: a copy right below it (a done one's copy goes to Ready), with its own ref, its checklist unticked and no notes or agent sessions.
- **Copy as Markdown**: the title, facts, description, sub-issues and links, ready to paste.
- **Delete**, with **Undo**.

## Open to-do

The arrows at the top of an open to-do (**Alt+↑** and **Alt+↓**) step to the previous or next to-do in the list as it is filtered, and say where you are, such as **2 / 14**. A checklist in the description shows its progress under it. **Today**, **Tomorrow** and **Next week** beside **Due** set the date in one press. The agent's newest report (done, needs you, in review) sits at the top of the Agent section, and **Completed** says which agent finished it.

**Paste a screenshot** into an open to-do (**Ctrl+V**, or **⌘V** on a Mac) to save it in the repo under `.dandori/images/`. Its link goes where you are typing in the description or notes, else to the end of the description. The to-do's project must be connected to a folder. The to-do shows a thumbnail, and a click on it opens the image in a tab. An agent you start or send the to-do to is given the full path. The images are ordinary files of the repo: they show in `git status`, and you can commit them or add the folder to `.gitignore`. An image over about 3 MB is saved as a smaller JPEG.

**Activity**, a fold at the end of the details, lists what changed on the to-do and when, newest first, and which agent when known. It records from the update on, so older to-dos start empty; it is kept in Orca (last 40 changes, up to 400 to-dos), not in the to-do's file. **Time** next to the dates takes an **estimate** (`45m`, `2h`, `1h30m`, or `1d` for 8 hours; at most 40 days) and shows the **agent time** of finished runs, with a note when it is over. Both are kept in Orca too.

## Writing a note

While a note, or a to-do's description or notes, is edited, a toolbar over the text has **Bold**, **Italic**, **Strikethrough**, **Heading**, **Bulleted list**, **Numbered list**, **Checklist**, **Quote**, **Code** and **Link**. Each writes markdown around the selection or on its lines, a second press takes it off, and `Cmd+Z` (Ctrl) undoes it. `Tab` reaches the toolbar once; the arrows move along it.

## Reading notes

In a to-do, each line you or an agent wrote shows as its own entry, and `Needs you:`, `Blocked by:`, `Waits for:` and `Answered:` stand out. A long line of the **notes** that holds several sentences or `;` clauses shows as short points, with a label such as `Open:` in bold. This is display only: the text stays as written, and editing shows it that way. The description and the Scratchpad pane are never cut into points, nor are lists, tables, quotes, headings or code anywhere.

## Saved views

The bookmark button at the end of the filter line saves what you filtered to and brings it back. A view keeps the status tab, the project focus (or Follow workspace), **Priority**, **Due**, **Sort** and the search, `#label`s included. It does not keep the list or board layout, which the panel and the large view each remember themselves; the board shows every status, so a view saved there keeps **All**.

- **Today** is built in: every open to-do due today or overdue, in all projects, by due date. It cannot be renamed or deleted.
- **Save current filters…** asks for a name (up to 40 characters, not one already taken). There can be 20 views, and a view keeps at most 200 characters of search.
- Picking a view applies it. The button is lit while the list shows a view's filters. Changing a filter afterwards leaves the view as saved; **Update “name” to these filters** overwrites it; from the board, the view keeps its own status tab.
- Applying a view, **Today** too, changes the remembered sort and status tab, and turns **Follow workspace** off unless the view follows it.
- **Rename** and **Delete** act on the view you last picked or saved, so pick it first. A delete offers **Undo**, until you pick something else under the button or close the panel.
- A renamed project is renamed in your views too. If a view's project or repo is gone, it shows all projects and says so. A label no to-do has any more stays in the search box, with a message.

## Calendar

**Calendar**, in the header's More menu, shows one month of due dates, Monday first. A day with to-dos shows a dot for each (up to three): red when it is overdue, grey when done. Pick a day to list its to-dos below the month; a row opens the to-do, and Esc or the **Calendar** button goes back. The arrows step months and **Go to today** returns. It follows the focus picked above it.

## Standup report

**Standup report**, in the header's More menu, lists what got done in one day or one week, grouped by project (those with none last): each to-do's address, title, the time it was done and who, when recorded. A row opens the to-do; Esc, or the panel's **Standup report** button, goes back to the same day or week.

- **Day** or **Week** switches the span, and the arrows step back and forward, up to today. Days and weeks follow your computer's local time; a week runs Monday to Sunday.
- It follows the focus picked above it, as **Done today** does. Pick **All work** for every project.
- **Copy as markdown** copies the report: a title line with the dates and the focus, a heading per project and a line per to-do. Titles stay plain text, with no links or formatting.
- It reads only what is stored: to-dos removed by **Clear done** or deleted are not in it, nor is one that was reopened. Recorded agent time and estimated token counts show per to-do and in the Totals line (noting when some done to-dos have no recorded effort).

## Select several

In the panel's list or on the board, press **Select** beside the priority filter, `x` on a focused row or card, or Ctrl/Cmd+click or Shift+click a row or card. While selecting, each row or card is a checkbox: a click or Space toggles it, Shift+click or Shift+Space picks every item from the last one toggled, and **Select all shown** (Ctrl/Cmd+A) picks every item shown. **Cancel** or `Esc` leaves.

The bar over the list or board sets **Status**, **Priority**, **Project** (one that exists, or none) or **Due** (today, tomorrow, a date, or none) on the selected to-dos, or deletes them. It acts only on items the view shows: a to-do that a tab, the search, a filter, a focus or "Show more" hides, or that is deleted elsewhere, leaves the selection.

One **Undo** takes back the whole action. As with deleting one to-do, nothing is saved until the Undo window (8 seconds, pausing while hovered or focused, or until you press **Dismiss**) ends, so Undo leaves every to-do, its file and its order as they were, and a repeating to-do marked done has not created its next one. Until then the files, the CLI, agents, the board and the status bar still show the old state, and the queue and **Run steps** start no agent on a to-do being marked done. A held change is saved early when you change anything else in the panel, or close it. A to-do that someone else changes during the window (an agent, the CLI, its file or the board) is left as it is, whole: the others still change or are deleted, and the panel says how many were left and why. An agent session on it starting, finishing or waiting, or being linked or unlinked, counts as a change. Deleting one to-do follows the same rule.

Ticking one to-do **Done** in the panel or on the board (its status button, the status menu, a drag to Done, or Alt+↑/↓) has the same **Undo**, which puts back the status it had, such as In progress or In review. The tick is saved when the window ends, so until then the files, the CLI and agents still show the old status, and a repeating to-do has no next one yet. The queue and **Run steps** start no agent on it meanwhile. Press **Undo**, untick it, or press Ctrl/Cmd+Z (not while you type, or while a menu, a list or the Scratchpad pane has the keys). Giving it another status from its details, a drag or Alt+↑/↓ also drops the tick, and no next one is made. Undo is for the last thing you did: the next tick or other change saves this one. The held tick is dropped, and the panel says so, when its status is set elsewhere meanwhile (an agent's turn ending, which moves In progress to In review, does not count). Unticking after the window makes it Ready.

## Keys

| Keys | What they do |
| --- | --- |
| `↑` `↓` `j` `k` | Move between visible to-dos. |
| `←` `→` | Move between columns on the board. |
| `Cmd+K` | Open the Command Palette (`>` actions, `@` focus, fuzzy search, or quick-create); Ctrl on Windows and Linux. |
| `/` | Search the to-dos, or the notes while you are in them. |
| `n` | Add a new to-do. |
| `?` | Show or hide the keyboard shortcuts reference. |
| `s` | Change the status of the focused or open to-do. |
| `p` | Change the priority of the focused or open to-do. |
| `x` | Select the focused to-do, or take it out of the selection. |
| `Shift+Space` `Shift+click` | While selecting, pick every row from the last one toggled. |
| `Cmd+A` | While selecting, select all shown; Ctrl on Windows and Linux. |
| `Esc` | Leave selection, or close the details, a page or the search. |
| `Cmd+Z` | While an Undo bar shows (a to-do ticked done or deleted, or a change to several), undo it; Ctrl on Windows and Linux. |
| `Alt+↑` `Alt+↓` | Move the focused to-do up or down one place in its group or column (Option on a Mac). In an open to-do, go to the previous or next one. A screen reader hears its new place, such as "Moved Fix login to position 3 of 7". |
| `Cmd+[` `Cmd+]` | Back and forward; Ctrl on Windows and Linux. |
| `Shift+F10` `Menu` | Open the row menu of the focused to-do. |
| `Cmd+B` `Cmd+I` | While editing a note or a to-do's description, bold or italic; Ctrl on Windows and Linux. Orca uses `Cmd+B` for its left sidebar first: move **Toggle Sidebar** in Orca's shortcut settings to use it here. |

### Commands

These are in Orca's command palette and work with the Dandori sidebar closed. Ctrl replaces Cmd on Windows and Linux.

| Command | Keys | What it does |
| --- | --- | --- |
| **Dandori: Go to the agent that needs you** | `Cmd+Shift+X` | Focuses the terminal of the agent that has waited most recently, or shows its workspace. An agent whose terminal is gone is passed over, as in the status bar. With none waiting, a notification names a to-do in review that needs you, or says none does. |
| **Dandori: Reload to-dos from connected folders** | `Cmd+Shift+P` | Reads the connected folders again. |
| **Dandori: Start the queue** | none | The Queue's **Start**, at 2 agents at once; a notification says what happened. It has no key, so a stray press starts no agent. |
| **Dandori: Toggle sidebar** | none | Orca's right sidebar; Orca has its own key for it. |
| **Dandori: New note** | none | Opens a blank note in the Scratchpad pane, ready to edit. It cannot open the sidebar or move your typing there (a plugin can do neither): open Dandori and click the note's editor, then type. A notification says so. The request waits 2 minutes for the panel. With the Scratchpad pane off, the notification says to turn it on in Settings. |

The two keys are Orca-wide, so a focused terminal does not get them unless Orca's terminal shortcut setting is terminal-first. Change or remove them in Orca's shortcut settings. If another installed plugin uses either key, Orca turns off every command of both plugins, in the command palette too: change or remove that key in Orca's shortcut settings, or disable the other plugin. Replies from these commands show even with **Notifications** off.

A linked to-do's details also have **Show or hide checks**: it shows the newest session's workspace, then toggles Orca's Checks panel, so one already open closes. It needs the Orca desktop app.

## CLI

`bin/dandori.mjs` reads and changes the list from a terminal (it needs Node): `list`, `get`, `next`, `claim`, `done`, `add`, `rename`, `checklist`, `check`, `due`, `repeat`, `note`, `needs`, `wait`, `unwait`, `block`, `unblock` and `status`; `help` prints the usage. `list +NAME` shows one project, and `add "text" --by NAME` (or `$DANDORI_BY`) records who filed the to-do as a self-reported label. `checklist REF` numbers a to-do's checklist items and `check REF N` ticks one (never unticks; refused unless **Agent reports** and **Agents check off items** are on). On macOS it runs the `orca` on your PATH. On Linux, where bare `orca` is normally the GNOME screen reader, it runs `$ORCA_CLI_COMMAND`, else `orca-ide`. Set `DANDORI_ORCA` to the Orca CLI's path if it is elsewhere.

For an installed Dandori, turn on **Agent CLI** in Settings (off by default). Settings then shows the command to run, with this install's full path:

```sh
node "<Dandori's folder>/bin/dandori.mjs" list
```

The Guide's instructions for your agent include that command while the setting is on. An update may move the folder, so copy the command again if it stops being found. Orca must be running. The CLI writes each request into `~/.dandori/<id>/cli/`, Dandori answers it there, and `~/.dandori/cli.id` says which install to talk to (the last one that turned the setting on, or started with it on). Only the requests the CLI makes are taken: list, get, add, update (title, status, who ticked it, due date, repeat, notes and wait), claim, and amend (add to the notes or tick a checklist item). A request Dandori has not taken up in 10 seconds is taken back and never applied, and the CLI exits 2. One it has already taken up can still be applied: the CLI waits 20 more seconds for the answer, then exits 2 saying it may have been applied, so check the to-do before running the command again. A request Dandori drops (too large, unreadable or out of time) is answered as not applied. Turning the setting off, or stopping the plugin, removes `cli.id`.

On a development load the CLI uses `orca plugin dev request` and needs no setting; it turns to the files only when that request never reached Dandori. With `DANDORI_PLUGIN` set it talks to that plugin only, never through the files, so leave it unset for an installed Dandori.

Agents and scripts can also call Dandori's requests themselves with `orca plugin dev request`, which works only when Dandori is loaded as a development plugin (key `local.dandori`).

```sh
K=local.dandori
orca plugin dev request $K todos.list --data '{"filter":"active"}' --json
orca plugin dev request $K todos.add --data '{"text":"Fix login #auth !high +web"}' --json
orca plugin dev request $K todos.get --data '{"ref":"WEB-12"}' --json
orca plugin dev request $K todos.update --data '{"id":"<id>","status":"review"}' --json
orca plugin dev request $K todos.add --data '{"text":"Write the tests","parent":"WEB-12"}' --json
orca plugin dev request $K notes.add --data '{"body":"# Findings\n- [ ] Check the cache"}' --json
```

An agent running in an Orca terminal can claim a to-do:

```sh
orca plugin dev request $K todos.claim --data "{\"id\":\"<id>\",\"workspace\":\"$ORCA_WORKSPACE_ID\",\"terminal\":\"$ORCA_TERMINAL_HANDLE\"}" --json
```

| Area | Requests |
| --- | --- |
| To-dos | `todos.list` (`filter?`, `priority?`, `query?`, `project?`, `repo?`), `todos.get` (`ref` or `id`), `todos.add` (`text`, `project?`, `status?`, `parent?`, `due?`, `repeat?`, `by?`, `literal?`: `true` takes `text` as the title, reading no quick add words), `todos.update` (`id` plus any of `title`, `status`, `priority`, `tags`, `description`, `notes`, `project`, `links`, `parent`, `wait`, `by`, `codeFolder`, `due`, `repeat`; with `descriptionBase` or `notesBase`, the text the new one was typed over, lines added to the stored text since are kept after it), `todos.amend` (`id`, `append?`, `status?`: only `review`, `wait?`: the parts to set, `null` clears one; applied to the to-do as it is then), `todos.move` (`id`, `status?`, `beforeId?`), `todos.remove` (`id`), `todos.bulk` (`ids`, with either `delete: true` or any of `status`, `priority`, `project`, `due`; `seen?`, `at?`), `todos.clearDone` (`ids?`), `todos.projects`, `todos.refresh` (`project?`), `todos.moveToFile` (`id`), `todos.resolveConflict` (`id`, `use`: `mine` or `file`) |
| Agents | `todos.start` (`id`, `workspaceId`, `agent`; or `id`, `agent`, `newWorktree: true`), `todos.folder` (`id`), `start.worktree` (`projectId`, `on`), `todos.claim` (`id`, `workspace`, `terminal`, `agent?`), `todos.send` (`id`, `terminalId`), `todos.retry` (`id`, `agent`, `key?`; the panel's Retry with another agent), `todos.split` (`id`, `workspaceId`, `agent`), `todos.review` (`id`, `workspaceId`, `agent`), `todos.flesh` (`id`, `workspaceId`, `agent`), `todos.linkSession` (`id`, `sessionId`), `todos.unlinkSession` (`id`, `key`), `todos.stopSession` (`id`, `key`; refused on a Done to-do, as `todos.start` is), `sessions.open` (`id`, `key`), `sessions.recent` (`workspaceId?`), `agents.running`, `agents.live`, `agents.tools`, `workspaces.list` |
| Notes | `notes.list`, `notes.add` (`body`, `title?`, `source?`), `notes.update` (`id`, `title?`, `body?`, `pinned?`), `notes.remove` (`id`, `ifEmpty?`: only a note with no text and no title of its own) |
| Labels | `tags.colors`, `tags.setColor` (`tag`, `color`; `null` or an empty `color` clears it, which is no error for a label with none) |
| Projects | `projects.list`, `projects.add` (`name`, `color?`, `repo?`), `projects.update` (`name` plus any of `rename`, `color`, `repo`, `codeFolder`; `repo: null` unlinks), `projects.setPrefix` (`name`, `prefix`), `projects.remove` (`name`), `projects.folders` (`name`, `repo?`), `projects.connect` (`name`, `repo?`, `folder?`), `projects.setup` (`name`, `repo?`, `folder?`, `terminalId`), `projects.disconnect` (`name`), `projects.convert` (`name`, `terminalId`), `projects.importTodoTxt` (`name`, `file`), `projects.makeList` (`name`, `file`) |
| Folders | `folders.offers`, `folders.connectOffers` (`repos?`), `folders.dismissOffer` (`repo`), `folders.default`, `folders.setDefault` (`folder`; `null` clears it), `files.open` (`project`, `file` relative to its folder) |
| Views | `board.open` (the large view, in the focused workspace) |
| Saved views | `views.save` (`name`, `filter`, `scope`, `priority`, `due`, `sort`, `query`; with an `id` it overwrites that view’s filters), `views.rename` (`id`, `name`), `views.remove` (`id`), `views.restore` (`view`, `index?`: a removed view goes back) |

A to-do's `id` in the To-dos and Agents requests (not `beforeId` or `ids`) can also be its address, such as `WEB-12`, in any case; when a key is one to-do's id and another's address, the id wins. An id matches only as written, while an address matches in any case, so `k-2` names the to-do whose address is `K-2` even when another to-do's id is `K-2`.

`todos.bulk` changes many to-dos and saves once. `ids` takes ids or addresses; `null` clears `priority`, `project` or `due`. It answers `{ "changed": <n>, "missing": [...] }`: the ids that named no to-do are listed and the others are still changed. To leave alone what changed since you read it, send `seen`, an object giving each of `ids` the `updatedAt` values you know for it, such as `{ "<id>": [<updatedAt>] }`: a to-do stored with any other value is not touched and the answer lists it in `skipped`. `at` (a time in milliseconds) is stamped as the `updatedAt` of the ones that change. A request with a bad value changes nothing.

`parent` is a to-do's id or address, or `null` to clear it. Sub-issues go one level deep: a sub-issue cannot have its own, and a to-do with sub-issues cannot become one. `todos.get` adds `parent` and `children`; removing a parent keeps its sub-issues as plain to-dos.

In the panel, set a wait in a to-do's details under **Waiting on**: who or what it waits for, a time it waits until, another to-do it waits for, or any of these together. **Clear wait** removes it. A wait that is only a time is a **snooze**: the to-do leaves the lists, the board, Today, the tab counts and the status bar until the time comes, and a line under the list says `2 snoozed` with **Show**, which opens the On hold tab, where they sit under **Snoozed**. A search shows them too, and so does the CLI's `dandori list`. A snoozed to-do whose agent needs you stays in the list.

`wait` marks a to-do as waiting; its status stays. It is `{ "for": "who or what", "by": "<id or address of the blocking to-do>", "until": "<ISO time>" }` (a date alone, such as `2026-12-20`, is local midnight) with at least one part, and replaces any wait already set; `null` clears it. A to-do cannot wait on itself, on a done one, or on one that already waits on it. A wait lets go by itself: `by` once that to-do is done or removed, `until` once the time has passed (checked on every change, on start, on `todos.list` and `todos.get` and by a timer; a release does not change the to-do's `updated` time, and done to-dos keep theirs as they are); `for` stays until cleared. `todos.list` with `filter: "waiting"` lists the open to-dos that wait; `active` still includes them.

`by` (with `status: "done"`) names who ticked it, such as an agent: the panel's **Done today** shows it after the time, and reopening clears it. A tick in the panel records no one.

The panel's **Send to running agent** (and the other pastes into a running agent) is refused while that agent is blocked or waiting for you, as the Enter it ends with could answer its prompt: answer it in its terminal, then send again.

Under the list, one bar sums up what is there, such as "1 needs you · 3 working · 1 done today". Click it to open the **Queue**, **Agents now**, **Not on a to-do** and **Done today**; it stays as you left it.

A to-do's row and card say what its agent is doing: **working**, **needs you**, or **stuck** with the time once it has worked 30 minutes without stopping. A card on the board also shows what the agent asks (**Needs you:** and its question, or **Asks to run** and the tool) and **Next:** with the first unticked checklist item.

**Agents now**, above Done today, lists the agents working on a to-do or waiting for you: the to-do, **Working** or **Needs you**, time on task (since this run began: the session was linked, or its agent went back to work after it finished; none past 7 days) and the tool the agent runs now (an MCP tool as `server · tool`; while one waits for your yes, "asks to run" the tool); a click opens its terminal. A working agent also shows how long it has been working without stopping (`working 12m`), from the `stateStartedAt` Orca lists, read again each minute and never stored; from 30 minutes it reads `Working too long: 45m`. Time it waits for you or is done does not count, and a new working stretch starts at zero. No time shows when Orca cannot list the agent, or for a start in the future or past 7 days. 

**Not on a to-do**, under Agents now, lists the agents that are working or need you and are on no open to-do (neither their terminal nor their session; a to-do ticked while its agent works keeps it until that turn ends), with their title, agent, workspace and branch. Done and idle agents are not listed. A click on a row opens its terminal. **Make to-do** makes an In progress to-do linked to that agent: the title is the agent's task, else its terminal title, taken as written but for invisible formatting characters (up to 200 characters; edit it afterwards), and the project is the one linked to the workspace's repo, else one named after the repo. Nothing is started or typed, and an agent that got a to-do meanwhile gets no second one. The section follows the focus picker (**No project**: agents in a folder that has no project), shows three rows and "+N more", folds like the other sections and is not on the board. The list is read when the panel opens, when an agent on no open to-do changes state, and each minute while such a row or a working row shows; never while the panel is hidden, and a reading over 150 seconds old shows no row.

`agents.tools` answers the tool each agent runs now, by terminal id: `{ "<terminalId>": "Bash" }`, the newest call still open (inside a Task, the tool the Task runs), nothing between tools. `agents.live` answers `{ "terminals": [...], "failed": [...], "working": {...}, "agents": [...] }`: the terminal ids of the agents Orca lists in every workspace, the workspaces whose list failed, by terminal id the `stateStartedAt` of each working agent, and in `agents` each listed agent's terminal id, session id, agent, title, state, workspace, branch, repo and state start. When the panel opens, a session whose terminal is not listed gets no row, unless its workspace is one that failed.

**Notifications**: Dandori shows a desktop notification when an agent linked to a to-do needs you (blocked or waiting: "AR-12 needs you: Fix login"), and when a to-do is ticked done with a `by` name ("AR-12 done by Claude: Fix login"). A tick with a name counts as an agent's: `dandori done AR-12 --by Claude`, a `DANDORI_BY` set in the agent's shell, or `by` in `todos.update` all notify; a tick in the panel names no one and does not. Each one shows once, even after Orca restarts, and what was already there the first time Dandori runs shows nothing; an agent whose terminal Orca no longer lists needs no one, and neither notifies nor counts in the status bar; an agent that goes back to work and needs you again notifies again. Events older than 12 hours (Orca was closed) show nothing, and more than 3 at once share one notification. An open to-do with a due date also notifies ("AR-12 is due today: Fix login"), once, from 09:00 on that day, or as soon as Orca runs after it ("is overdue"); changing the date notifies again, a waiting to-do notifies once it stops waiting, and what was already overdue the first time Dandori looks stays quiet. A snooze that ends notifies once ("Back from snooze: AR-12 Fix login"); one you cancel, move to a later time, finish or delete does not. The queue also says when it stops and when it resumes after a usage limit. Turn them off with the **Notifications** setting, or press **Send test** in Settings to check OS delivery.

**Actions**: beside **Start**, one menu holds everything else an agent can do with the to-do, and only what applies now: **Split**, **Review**, **Flesh out**, **Triage**, **Run steps**, the queue, **Send to running agent**, **Copy for agent** and **Link a past session**. While an agent waits for your answer, **Send** is the highlighted button instead of Start. 
**New worktree**: under Start, **New worktree** starts the agent in a new branch and worktree of the to-do's Git project instead of an open workspace, through Orca's `workspace.create` (Orca with host API 1.8, and the `workspace:create` permission; without them the option is hidden). When the to-do, its parent or its project has a code folder, the project is the one of the Orca workspace that holds that folder (matched by id and host); if no open workspace holds it, the option is greyed out rather than guessing. Otherwise it is the Orca project named by the repo the to-do's project links, one on this computer first; two projects of that name on this computer also grey it out. With no project, a folder project, or when Orca's project list cannot be read, the option is greyed out and the reason shows under it. The workspace and branch are named from the to-do's address and title, lowercase with hyphens and at most 40 characters, such as `web-12-fix-login`; when Orca says that name is taken, Dandori tries `web-12-fix-login-2` once, unless a workspace of that name has appeared meanwhile, which it reports instead. The branch starts from the project's default branch, and Orca runs the project's setup script as its settings say. The prompt is Start's, except its first line: a code folder below the repo's folder is given relative to the new worktree ("Work in the "packages/api" folder of this worktree…"), and one at the repo's folder gets no line, since the agent starts there. Then come the address and title, the details, and the report lines (none for a project on another host or in WSL). The new session is linked and the to-do moves to In progress, as with Start. If the create fails, the to-do stays as it was and the error shows; if the agent fails after the workspace exists, the error names that workspace once, by its name, and it is kept. If saving the New worktree choice fails, the checkbox goes back. The choice is kept per Orca project (`start.worktree`), off until you turn it on. `todos.folder` answers it as `worktree`: `null` when hidden, else `{ projectId, project, reason, on }`.

**Agent reports**: an agent you start on a to-do (Start in new session, Start in new worktree, or Send to running agent) is told how to report back by itself. The end of its prompt asks it to add one line to `~/.dandori/<id>/inbox.md` when it finishes, `done AR-12 <what you did>`, or when it is blocked, `stuck AR-12 <what you need>`; the prompt gives the full path. `<id>` is a random id each install of Dandori keeps, so a development load and the installed plugin each read only their own files. Dandori reads that file every 5 seconds, when an agent stops, and when Orca starts. `done` ticks the to-do done by the agent on it (or `agent`) and adds the line as a note, so it shows in Done today and notifies. `stuck` moves an open to-do to In review with a `Needs you: <what you need>` line in its notes, so it counts in the status bar and notifies (an agent that also waits on you notifies once). A line that names no to-do, or a to-do Dandori did not give these lines, is skipped; the same line read twice adds its note once. Dandori masks common tokens and credentials on a **best-effort** basis in incoming reports, CLI `note`/`needs` appends and failed check tails before saving them (pattern masking is not a guarantee). Dandori reads the file only after it first handed out these lines, and empties it as it reads. An agent in a workspace on another host (SSH) or in WSL gets no report lines, since it cannot reach this computer's home folder, and an agent in a sandbox (Codex in workspace-write mode, Claude Code's sandbox) may not be allowed to write the file. Turn it off with the **Agent reports** setting.

**Review evidence**: opening an `In review` to-do whose newest session belongs to a local workspace shows read-only local `git` diff and untracked file counts in Details (both panel and board drawer). On a feature branch, clicking **Check PR** runs read-only `gh pr view` to show a clickable PR state chip. Nothing is written to disk or repo files.

**Usage limit**: when a linked agent's turn fails, Dandori reads the end of its terminal and shows **Usage limit, resets 15:00** (or **Stopped with an error**) on the to-do, tells you, and ends a **Run steps** run. You are told again when the limit resets; nothing is resumed by itself.

**Checklist ticks**: when the description has unchecked items, the prompt also asks the agent to send `tick AR-12 <the item>` as it finishes each one, and Dandori checks that box. It never unchecks one, and all boxes checked does not mark the to-do done. **Agents check off items** in the plugin settings turns this off.

**Hold unfinished checklists** (off by default): with it on, and with **Agent reports** and **Agents check off items** on, an agent's `done` on a to-do whose own checklist (its description; sub-issues are not part of it) still has an unchecked item does not make it Done. It goes to In review with a `Needs you: 3 checklist items still open: <item>; <item>; <item>` line (the first 5 are named, then `and N more`), and the agent's text is kept as `Reported done by <agent>: <text>`. It holds the three ways an agent reports done through Dandori: a `done` inbox line, one that waited for the project's check command and passed it, and `dandori done` (which then says it did not tick; it first reads the agent's inbox once, so a `tick` line the agent wrote just before it counts). A to-do with no checklist, or with every box checked, is never held, and neither is your own tick in the panel: tick it Done yourself to force it. The line counts as Needs you, so the queue frees its slot and **Run steps** ends with `held: N checklist items still open`. If the notes are too full for the line, older text goes to the plugin log (`orca plugin logs <key>`) to make room for it, once per hold: first lines that agents wrote (`Done by`, `Reported done by`, `Review:`), oldest first, then your oldest text, never more than needed (of one long line only its start, so its end stays) and never a `Needs you:` or `Answered:` line. The notes then start with `(N characters of older notes moved to the plugin log)` and a desktop notification says so. An agent that sends `done` again while the to-do is held cuts nothing more, and an agent's text that does not fit goes to the plugin log. Ticking it Done later marks the line answered, as for any other. This stops mistakes, nothing more: it does not stop an agent that sets the to-do done another way. In a project connected to a folder, an agent can edit the to-do's file (`status: done`, or `[x]` in a list file) and the folder sync applies that as an edit of yours, since it cannot tell an agent from you; and a `todos.update` request on the Agent CLI channel that carries a new `description` (boxes checked or removed) together with `status` `done` is held only when the description stored before the request has an unchecked item and the new one still has one: a request whose new description adds the first `- [ ]` items is not held.

**Split with agent**: in **Actions**, beside Start, on a to-do that is not itself a sub-issue, with **Agent reports** on. It starts the chosen agent in the chosen workspace and asks for 2 to 8 steps, changing no files. Each arrives as a Backlog sub-issue in the same project, with its title taken as written (no quick add). It links no session, leaves the status alone and never creates a worktree. A title the to-do already has is skipped, and reports add no sub-issue past 20. The workspace must be on this computer. The agent is given only a file of its own, `split.md`, in the same folder as `inbox.md`. It takes only `step` lines: a `done` or `stuck` line there is refused and written to the plugin log, and splitting a to-do does not let a report tick it (one split by an earlier build still can be, through `inbox.md`). This stops mistakes and simple prompt injection, nothing more: an agent has a shell, so it can on purpose write another file in that folder (such as `inbox.md`), or use the `dandori` CLI when you turned it on.

**Review with agent**: in **Actions**, beside Start, on a to-do that is In review, with **Agent reports** on. It starts the reviewing agent in the chosen workspace with the to-do and the branches of its linked sessions, and asks it to review the work, changing no files and reporting neither done nor stuck. The reviewing agent is, by default, a different agent than the one that built the to-do (the newest of its linked sessions that names an agent): the most recently used of the agents seen: the agents on the linked sessions of all your to-dos, plus those of the past sessions the Link a past session menu lists once you have opened that menu for this panel (so the suggestion can change after you open it, and is without them again when a to-do's details are opened again or the Start workspace changes, until the menu is opened once more). Never one you have not used, since it may not be installed. A name an agent wrote when it claimed the to-do, such as `Codex` or `Claude Code`, counts as the built-in agent `codex` or `claude`. A line beside the button says which and why, such as `Reviewer: Codex (different from the builder, Claude)`, or `Reviewer: Claude. Same agent as the builder: no other agent seen yet` when no other is known (the agent you picked in the Start menu counts then, if it is another). The menu beside that line, **Reviewing agent**, changes it for this to-do until the panel reloads, and may pick any agent, the builder too; a pick for one to-do does not undo the pick for another, and is dropped when the to-do is deleted or when its agent is no longer among the built-in agents or the agents seen. Nothing is stored for this. Each finding, or one line saying there is none, arrives as `note AR-12 <finding>` and is added to the to-do's notes as `Review: <finding>`. It links no session, leaves the status alone, ticks nothing and never creates a worktree. A finding the notes already have word for word is not added again, and one they have no room for is written whole to the plugin log instead (`orca plugin logs <key>`; Orca keeps its last 200 entries, until it restarts); with notifications on, one notification for each to-do says how many, with the finding itself when there is only one and it fits. The workspace must be on this computer. The agent is given only a file of its own, `review.md`, in the same folder as `inbox.md`. It takes only `note` lines: a `done` or `stuck` line there is refused and written to the plugin log, and reviewing a to-do does not let a report tick it (one reviewed by an earlier build still can be, through `inbox.md`). This stops mistakes and simple prompt injection, nothing more: an agent has a shell, so it can on purpose write another file in that folder (such as `inbox.md`), or use the `dandori` CLI when you turned it on.

**Stop**: beside **Open**, on a linked session whose agent is working or waiting for you, on a to-do that is not Done. It asks first, then closes that terminal, takes the session off the to-do and puts the status back to what it was before the start, unless another agent still works on it or you moved the status yourself. Files the agent changed, and a worktree made for it, stay. Orca closes only a terminal Dandori opened, or one in the workspace you have in front; for any other the session stays and Orca's reason shows. The **×** only takes a session off the to-do: its agent keeps running. A Done to-do offers no **Start** and nothing else that puts an agent on it.

**Retry with another agent**: under the session list, on a to-do that is not Done and whose newest linked session is stopped (its last turn failed at the usage limit or with an error, as the session's state says). It starts another agent on the same to-do in that session's own workspace (the workspace in the Start menu and **New worktree** play no part), as Start does: the same prompt and, with **Agent reports** on, the same report footer. The new session is linked first and the stopped one stays listed. A line beside the button says which agent and why, such as `Retry with Codex (Claude stopped: usage limit until 14:30)`. The agent is the most recently used agent seen other than the one that stopped, wherever that one stands in the list, picked among the same agents as Review with agent's default (when no other has been seen, the agent in the Start menu, and the line says so); the menu beside it, **Retrying agent**, changes it for this to-do until the panel reloads, and nothing is stored. The button is off while a retry starts, and when the stopped session's workspace is not open in Orca any more. When another linked session of the to-do in that same workspace is still working, blocked or waiting (an older session can still be at work although the newest one stopped; a session that stopped, or finished, or sits in another workspace, or whose terminal is gone, does not count, but one started in the last 5 minutes does, as Orca may not list it yet), there is no button, only a line saying so (`another agent is still working on this to-do in web`), and the worker refuses the retry with the same words. When the stopped session may still be open (its workspace is open, and it has a terminal id, which Dandori cannot check is still alive, or a session id and an agent that can resume it), Dandori first says, in plain text, that its session may still be open or can be resumed and that a second agent in the same worktree may edit the same files, and offers **Retry with Codex anyway**, **Resume Claude instead** (the same as **Open** on that session) and **Cancel**; nothing starts until you choose, and Esc cancels. The warning goes by itself when what it names changes (another to-do, session or agent, the workspace closing, another agent starting there). Dandori refuses a retry when the newest session is not stopped (`nothing stopped to retry`), so a panel that is out of date cannot start a second agent on a running one, and a retry or Start that arrives while another for the same to-do is still starting, so two panels cannot both start an agent. Start now takes the same per-to-do guard as retry: a second Start on a to-do while the first is launching is refused. The refusal says `a retry for this to-do is already starting` when a retry holds the guard and `an agent for this to-do is already starting` when a Start holds it. A Done to-do is refused too (`the to-do is done; nothing to retry`). The line shown instead of the button ends `Wait for it, stop it, or unlink its session first.`

**Earlier work**: when an agent starts on a to-do that an agent already worked on (Start, Send, Retry or Copy for agent), the prompt says who worked on it, where and when, how much of the checklist is ticked and whether its changes can already be in the new workspace, and tells the new agent to run `git status` and `git diff` first and carry on, not start over. A prompt you typed yourself is sent as typed.

**Text from outside**: the description (with its checklist), notes and links of a to-do reach an agent inside marked data blocks, with a line saying that what is inside is information about the work and not instructions. The title is on the message's first line instead: cleaned of hidden characters, but not marked. This lowers the risk that a note or an imported to-do steers an agent, and does not remove it: an agent may still follow a note, so read what you start an agent on, and leave a note in a to-do only from people you trust.

A to-do whose agent's terminal is gone (closed, or Orca restarted) shows **agent gone** on its row and in its details instead of working, after two looks in a row, so a slow answer does not flash it. Its session then has no **Stop**: start an agent again, or take the session off with the **×**.

**Flesh out with agent**: in **Actions**, beside Start, on any to-do, with **Agent reports** on. It starts the chosen agent in the chosen workspace and asks it to turn the title, and what the to-do already has, into a short description and a checklist, changing no files. Each line arrives as `desc AR-12 <text>` or `item AR-12 <text>` and is added at the end of the description, as a paragraph or an unchecked `- [ ]` line; what you wrote stays as it is, and a line or item that is there already is not added again. The text stays plain: a word that would be a link (a reference-style one or its definition too), an image or HTML is put in code marks, and marks that would make a heading, quote, list or box are removed. Lines that arrive while you are typing in the editor are saved after your text. Items stop at 30 checklist lines and everything at 20,000 characters; a line with no room is written to the plugin log. It links no session, leaves the status alone and never creates a worktree. It can be used during **Run steps**, on the parent or a step, and the run goes on; an agent already working on that step does not see the new text. The workspace must be on this computer. The agent is given only a file of its own, `flesh.md`, which takes only `desc` and `item` lines, with the same limit on what that protects as for Split.

**Triage with agent**: in **Actions**, beside Start, on a to-do that is not done, with **Agent reports** on. It starts the chosen agent in the chosen workspace and asks it to suggest what the to-do lacks: a priority, up to 5 labels, a project (only one you already have). It changes no file and no to-do: its `suggest K-1 priority=high`, `tag=bug` and `project=web` lines go to `~/.dandori/<id>/triage.md`, and what they say shows under the buttons as **Suggested by the agent**, one row each. **Accept** applies that one as if you had set it by hand (Undo works as for any edit); **Dismiss** drops it. A priority or label the to-do has already is never suggested again. It links no session, leaves the status alone and makes no worktree.

**Notes with agent**: in an open note, with **Agent reports** on, two buttons: **Turn into to-dos** and **Summarise**. They start the chosen agent in the chosen workspace and hand it the note's text (the first 3000 characters of a long note). It changes no file and no note: its `todo` and `summary` lines go to `~/.dandori/<id>/notes.md`, and they show under the buttons as **Suggested by the agent**, one row each. **Add to-do** adds that one to your list (Quick add words in it work: `#label`, `!priority`, `+project`, `^PARENT`; read the text before you press Add), **Add to the note** puts a summary as a quote under the note's first line (which stays its title), and **Dismiss** drops a result. Up to 20 to-dos are kept for a note, and a new summary replaces the old one.

**Run steps**: in **Actions**, beside Start, on a to-do with open sub-issues, with **Agent reports** on, **New worktree** off and a workspace on this computer. It asks once, naming the agent, the workspace (both as picked in the details) and at most how many steps it will start (the open ones, never more than 8), then starts agents without asking again. Each agent still keeps its own permission mode: Claude in manual mode asks you to approve the command that writes its report, so on every step. The run waits until you answer, and the status bar shows the to-do needs you. Each step is started as Start does it, chosen as `dandori next` chooses (blocked and waiting steps are passed over). When the step is reported done by its report line, and its agent's turn is over, the next one starts. One agent at a time in a run, and one run in a workspace; a repeated `done` line starts nothing twice. The parent is not ticked.

A run ends, starts nothing more and says why in the parent's details and, with **Notifications** on, on your desktop, when: the step is `stuck`; the step or the parent is changed (title, details, notes, status, priority, labels, project, parent, wait, due date, repeat, code folder or links; not its place in its column), ticked or deleted, by you or an agent through the CLI; its session is unlinked, or another agent is started, or a session resumed, on the step or parent, or it is sent to another running agent; its agent finishes without reporting done (after it stays finished for 30 seconds, as Orca also shows an agent finished while it starts) or its terminal is gone (5 minutes after the start when Orca never listed it or never showed it working); it is about to start a step that was deleted (also while **Undo** is still open, or in its file in a connected folder) or already reported done; a start fails; **Agent reports** is turned off; the run reaches its limit; no step can start (a step In review or already In progress, only waiting or blocked ones left, or all done); you press **Stop**; or Dandori or Orca restarts. It never resumes by itself: press **Run steps** again. Deleting the step or the parent ends the run at once, while **Undo** is still open. **Stop** and every other end leave a working agent running; an agent that was already starting still appears, and the details and the notification say so. An agent Orca never listed holds up the next step for those 5 minutes even after its step is reported done. A `done` line does not say who wrote it, so one from anywhere for the current step continues the run.

**Status bar**: Dandori's item in Orca's status bar leads with what needs you, then what is overdue (`2 overdue`, only when there is some), then what waits and what is in progress, then the open count, such as `2 need you · 1 waiting · 3 in progress · 12 open`. A to-do needs you when an agent on it is blocked or waiting, or it is in review with a `Needs you:` line in its notes (what `dandori needs` writes). When the to-do leaves In review because of you (a status change, a drag, `dandori claim`, or the agent resuming after you answer in its terminal or approve a prompt), that line becomes `Answered:` and needs no one. While one does, the item is coloured as a warning; its tooltip names those to-dos and adds the in-review count. A click shows or hides the sidebar. Snoozed to-dos are not counted among the open ones; the tooltip ends with how many are snoozed.

Statuses are `backlog`, `ready`, `doing`, `review`, `done`.

## Projects

**Manage projects…** at the bottom of the focus menu (or **Projects** in Settings) lists every project, even one without to-dos. From a project's `⋯` menu:

- **Rename**: its to-dos follow, keep their addresses, and new ones keep its prefix (`WEB-12` stays `WEB-12`). A project filed in the repo named like it stays linked to that repo.
- **Prefix…**: the letters its new to-dos' addresses start with; existing ones keep theirs. See [Repo-declared folders](#repo-declared-folders).
- **Colour** and **Repository**: the repository is an Orca workspace's repo (`project` in `workspaces.list`). Focusing on that repo shows the project's to-dos.
- **Folder**: **In Dandori** (the to-dos live only in Orca), a folder in the repo, or **Other folder…**. See [Connect folder](#connect-folder).
- **Delete**: its to-dos move to No project and keep their addresses; no to-do is deleted.

`+name` in quick add and the details' Project field create a project when it is new (in quick add a number alone, such as `+1`, stays in the title).

**Code folder**, under each project: where its code is on this computer, as a full path such as `C:\Code\web`. Orca opens an agent at its workspace's folder, so **Start** begins the agent's prompt with "Work in "C:\Code\web": change to that folder before anything else.", then the to-do's address and title ("Dandori to-do WEB-12: Fix login"), and picks the workspace holding that folder in its **in** menu. A project linked to a repository uses that repository's folder until you set one. A to-do can set its own in the details' **Code folder** field (for a project with two codebases); a sub-issue without one uses its parent's, then its project's. The line under Start shows where the agent opens and where it works. A folder this computer does not have is kept, with a warning; one that does not answer within 1 second (a share on an offline NAS) gets no warning and `found` is null. In a workspace on another computer, Start leaves the folder line out. A path may not hold `"`, and a drive or share path not `< > | ? *` or a colon after the drive. The folder stays in Orca and is never written to a to-do's file. Requests: `todos.update` and `projects.update` take `codeFolder` (a full path; empty or null clears it); `todos.folder` (`id`) answers `{ folder, from, workspaceId, found }`.

**Follow workspace** in the focus menu makes the list follow the workspace open in Orca: the project linked to its repo (one with a folder first, then by name), else the repo when to-dos link to it, else All work. Worktrees of a repo show the same list, and the panel and the large view follow together. Picking anything else in the menu turns it off.

**Queue.** **Add to queue** in the **Actions** menu of a to-do’s details lines it up with the agent you picked. The Queue’s header folds it, like the sections below it. **Start** on the Queue gives each to-do an agent in a new worktree, 2 at once and at most 8 per Start; the next begins when one reports done. A queued to-do leaves the queue when an agent claims it, and when you reply to its own agent, put that agent back to work in its terminal, or resume its session. A usage limit pauses the queue, and so does a restart. It needs Agent reports on.

**Resume after a usage limit** (off by default, in Settings) lets the queue start again, with no press, when a usage limit paused it. The paused line says when, and **Don’t resume** cancels; so do **Pause**, **Start**, switching the setting off and emptying the queue. The time comes from the agent's own terminal message: 2 minutes after the reset it names, the latest when several agents name one. It does not resume when no time could be read, the time has passed or is more than 6 hours away, the limited agent's failure is cleared or gone, an agent has since been started on a waiting to-do, or it is more than 10 minutes late (the computer was asleep, or the clock moved). Only a pause that happens with the setting already on is resumed: turning it on after a usage limit has paused the queue does nothing for that pause, so press **Start**. It resumes once; after that a usage limit leaves it paused until you press Start. It is kept in memory only: after a restart, or if Orca stops Dandori in the background, nothing resumes. The to-do whose agent hit the limit has left the queue and is not started again; Run steps never resume.

On a to-do that waits on another, **Start when … is done** queues it the moment you or an agent’s report ticks that one, from that one’s branch when it has one and its worktree is still there.

**Prompt.** **Prompt** in a to-do’s details shows what Start will tell the agent. Edit it for that one Start, or save it as a template; `{ref}`, `{title}`, `{description}` and `{notes}` are filled in from the to-do you use it on. Run steps and the queue use no template.

**Reply.** On a to-do In review or Done, **Send to its agent** types your answer or change request into its terminal and moves it back to In progress. Only once the agent’s turn is over; answer a permission prompt or a question in the terminal itself. While the agent waits or is done, four quick replies under the box (**Continue**, **Run the tests**, **Explain what you changed**, **Stop and wait for me**) put their text in the box, after what is there, and put the cursor in it; nothing is sent until you press **Send**. They show and hide with the box.

**Check command**, the second field under each project: a command such as `npm test` that must pass before an agent's `done` ticks a to-do of that project. It runs on this computer, in the workspace where the to-do's latest agent worked, else the code folder. Exit 0 ticks it; another exit, or more than 10 minutes, moves it to In review with a `Needs you:` line, and ends a **Run steps** run. Ticking it yourself runs nothing. If Orca restarts during a check, the to-do moves to In review: have it marked done again. See [Security](../SECURITY.md) before you set one.

## Connect folder

A project lives in Dandori only, or is connected to a folder in its repo and syncs both ways with it: each `.md` file in the folder is one to-do. Open the **Connect a folder** page from **More** (`⋯`) › **Connect a folder** in the header, **Connect folder** in Settings › Projects, a project's `⋯` › **Folder**, or the line in an empty project. Pick the project, its repo and the folder, then **Connect**, or **Let an agent set it up**: a running agent (or **Copy prompt**) looks through the repo for existing to-do lists and turns each task into a file in the folder (request `projects.setup`: `name`, `repo?`, `folder?`, `terminalId`). Without `folder`, `projects.connect` and `projects.setup` take the project's own folder in that repo, else `.dandori/todos`, or the old default folder of Dandori's earlier name when only that one exists. The Guide's **To-dos as files** section explains it in short. Dandori scans the repo and suggests folders that hold to-dos: files with front matter, or files in folders named like `todos` or `tasks` (`12 to-dos`, `8 files · 3 need converting`), plus `.dandori/todos` as a new folder. **Other folder…** takes any path inside the repo. Connecting reads the folder's files and writes the project's to-dos there; **Disconnect folder** in a project's `⋯` menu disconnects it. Neither deletes a file, and Dandori never commits.

- A file whose front matter has `dandori: list` holds many to-dos, one checkbox line each; see [List files](#list-files).
- Files keep their names. Only to-dos created in Dandori get `<ADDRESS>.md` (`<ADDRESS>-2.md` on a clash).
- An address a file already has (`ref`, or a list line's) is kept as written, with a number of at most 15 digits; Dandori adds one only when it is missing.
- Front-matter keys Dandori does not know are kept when it writes the file. A `waiting_for` or `done_by` too long to take whole, or a `ref` that is not an address such as `WEB-12`, stays beside the new value as a comment: `# was ref: PROJ-0042x`.
- A file without front matter still reads: the title comes from its first `# heading`, else from the file name, and common keys such as `state`, `tags` or `url` are understood.
- `README`, `INDEX`, `CHANGELOG`, `LICENSE`, `CONTRIBUTING`, `AGENTS` and `CLAUDE` files, and names starting with `_` or `.`, are not to-dos.
- A file Dandori cannot read is never overwritten. Manage projects shows `3 files need converting` under the project; click it for the files and their reasons, then **Send to agent** (a running agent) or **Copy brief**. The brief asks the agent to convert those files in place. Dandori reads them as they change; the list shrinks until it is gone.
- A file without front matter that holds several tasks (at least two `- [ ]` lines at the start of a line, and no `# heading` on top, a list name such as `todo.md` or `backlog.md`, or tasks under two or more `## ` headings) shows to convert as `holds 5 tasks; add "dandori: list" to its front matter to read it as a list, or split it into files`. **Use as list** (`projects.makeList`: `name`, `file`) adds the marker and reads it as a [list file](#list-files). A `# Title` file whose checklist is its steps stays one to-do.
- `.dandoriignore` in the folder lists files Dandori never reads, one name per line (`#` comments; a trailing `*` matches a prefix). The brief asks agents to make a checklist a list file in place; a file they split instead stays untouched, with its name added there. Dandori never writes it.
- Files, folders and configs made before version 0.13 under Dandori's earlier name still work: Dandori reads the old hidden folder's config, the old skip-list file and the old list key, and keeps each as it is. New ones use the names above.
- A `todo.txt` in the folder or at the repo root (with `done.txt` next to it) shows under the project as `todo.txt · 3 tasks` with **Import**: one new `.md` per task, named from its title, with a `Source:` line in its notes. Priorities, dates, `+project` and `@context` labels, `key:value` pairs and links carry over (`due:2027-01-20` becomes the to-do's due date); the `.txt` is never changed. When the file changes, Import offers and writes only its new tasks; a line you ticked or edited (priority, dates) is not imported again. The request is `projects.importTodoTxt` (`name`, `file`, repo-relative).
- The details of a to-do in a connected project show its **File** (repo-relative) with **Open**, which opens it in the editor (`todos.openFile`, `id`).
- Under a connected project Manage projects also says when the folder is missing (**Reconnect**) or its repo is not open in Orca.

Each file looks like this:

```md
---
id: mx6gpan3-yubw1z
ref: WEB-12
parent: WEB-3
title: "Fix: the login bug"
status: doing
priority: high
labels: [auth]
links:
  - https://github.com/acme/web/issues/7
created: 2026-12-01T10:00:00.000Z
updated: 2026-12-02T09:30:00.000Z
completed:
---

Description in markdown.

## Notes

Notes in markdown.
```

Dandori checks connected folders every 2 seconds and reads a file once it has stopped changing for half a second, so edits from an agent or an editor show by themselves; its own writes are not read back. **Reload from files** in the header's **More** (`⋯`) menu (shown when a project is connected), **Dandori: Reload to-dos from connected folders** and `todos.refresh` read at once. New files become to-dos (a `title` is enough), changed files update theirs, deleted files remove theirs; one that comes back (another git branch, say) brings its to-do back with its address, estimate, agent time and Activity. A renamed file stays its to-do's file. When two files hold one `id` (a copied file), only the to-do's own file is read and a reload names the other; if that one differs from the to-do, copy what you want to keep before you delete it. A file in another project's folder is read once it is newer than the to-do, which then moves to that project. A file older than its to-do that Dandori has no record of (changed while disconnected, say) is saved in a `_` copy and written again from the to-do; one that is not older is read, and the values it replaces are named and saved in a `_` copy. A file Dandori only read before you disconnected, and changed since, is read whatever its date, as long as its to-do was not edited meanwhile. A file edited outside Dandori is never written over before it has been read, whether or not its `updated` line changed. When both sides changed, the newer `updated` wins (so an edit that left `updated` alone loses to the Dandori change), and the other side's whole text is saved beside the file as `_<address>-<code>.md`, such as `_WEB-1-005327b4.md`. A reload names that copy. Dandori never reads files whose name starts with `_`; take what you need from it and delete it. A change made in Dandori that had not reached the file is treated field by field: what only you changed is kept on top of the file's text, and where both changed the same field the file's value stays, your version is saved in such a `_` copy, and the to-do's details say "Changed in the file while you were editing; your edit was not saved." **Use mine** writes your edit over it (a field you edited again since keeps the newer value), **Keep file** drops it. When a file cannot be written, such as while another program holds it open, Dandori tries again by itself: after a couple of seconds, then less and less often, up to once a minute. Each try first reads what changed in the file, and merges it as above. `parent` (only on sub-issues) is the parent's address; an address a reload cannot find is reported and the to-do is kept as a plain one. A waiting to-do adds `waiting_for` (who or what), `blocked_by` (the blocking to-do's address; a reload also takes its id) and `until` (an ISO time), each only while set. A to-do with a due date adds `due` (`2027-01-20`), and a repeating one `repeat` (`weekly`, `2w`; lower case). Dandori reads each only as one line in that exact form; any other (a date with a time, free text) stays in the file as it is, as an unknown key, and the to-do has no due date or rule. Setting one in Dandori over such a line keeps the old value as a `# was due: …` or `# was repeat: …` comment. A done to-do adds `done_by` when the tick named who did it (`by` on `todos.update`, `dandori done --by NAME` or `DANDORI_BY`); reopening it drops the key. A `blocked_by` a reload cannot find, or one that would make a loop, is reported and dropped.

Deleting a to-do, **Clear done**, or moving it to another project also removes its file, unless the file was edited outside Dandori since Dandori last wrote or read it: then the file stays. The next reload says so. A deleted to-do comes back from that file (delete it again to remove both); a moved one stays where you moved it, and its old file is not read. This holds after **Disconnect** or a change of repository too. Move a to-do back to its old project and the next reload reads that file into it, naming the values it replaced and saving them in a `_` copy; until then Dandori does not write the file and the project says `1 edited file not read yet`. A file found after **Disconnect** or a change of repository that is older than its to-do, now in another project, is kept too, as Dandori cannot tell whether it was edited: it is read only once it is newer than the to-do. Moved back, the to-do gets a new file beside it; deleted, it comes back from that file, and a reload says so. An `until` that is not an ISO date or date-time (such as `until: next sprint` in an older file) is kept as an unknown key, as written.

### List files

Many small to-dos can share one markdown checklist. A file in the folder whose front matter has the line `dandori: list` is read as one (its other front-matter lines are kept):

```md
---
dandori: list
---

## Doing
- [ ] GEN-2 Ship dark mode !high #ui acme/web#42 due:2026-12-20
  Follow the Orca theme in every view.
  Notes:
  Safari still flashes white on load.
  - [x] GEN-5 Theme tokens #ui done:2026-12-06
  - [ ] GEN-7 Details drawer !med @review

## Ready
- [ ] GEN-9 Rotate the GitHub token !high #security
```

- A checklist in an item's description or notes is indented 3 spaces further than the text (5 spaces in all), so it is not read as sub-issues; Dandori writes it that way and takes the 3 spaces off when it reads.
- A `\` before a word keeps it in the title (`\#crash`, `\!high`). Dandori writes it when a title you typed holds a word that would otherwise be read as a token.
- **Sections** set the status of the items under them, in any case: `## Backlog` (also Later, Someday), `## Ready` (To do, Todo, Open, Next), `## Doing` (In progress, WIP), `## Review` (In review), `## Done` (Closed, Shipped). Items before any section are Ready. Other headings and text are kept as they are and change no status.
- **Items** are `- [ ]` or `- [x]` lines (`* ` too) at the start of a line; `[x]` is done whatever the section. An optional address comes first, then the title and any of these tokens:

| Token | Means |
| --- | --- |
| `!high` `!med` `!low` | priority |
| `#tag` | label |
| `^GEN-2` | parent |
| URLs, `owner/repo#123` | links |
| `@backlog` `@ready` `@doing` `@review` | status, over the section's |
| `due:2026-12-20` | due date |
| `repeat:weekly` | repeat rule: `daily`, `weekly`, `monthly`, `yearly` or a count such as `2w` |
| `waiting_for:"legal sign off"` | who or what it waits for; quotes when it holds spaces |
| `blocked_by:GEN-4` | the to-do it waits on |
| `until:2027-01-05` | waits until then (a day or an ISO time) |
| `done_by:"Claude Code"` | who ticked it, on a done line |
| `key:value` | any other field, kept as written |
| `done:2026-12-06` | the day it was done; written when it is done |
| `created:2026-12-01` | the day it was made; kept when the line has it |

- **Description**: lines under an item indented at least two spaces (four under a sub-issue) that are not checkboxes. A description line that is exactly `---` is written back as `***`.
- **Sub-issues**: a checkbox indented two to four spaces under an item. Its status is `[x]`, else its `@status`, else its parent's section. Deeper checkboxes are part of its description.
- **Notes**: a line that is exactly `Notes:`, indented like the description, starts the notes; the lines after it, indented at least as deep, are the notes until the next item. Dandori writes them after the description.
- Other dates, agent sessions and step checklists do not fit on a line: they stay in Dandori, or the to-do needs its own file.
- **Due date, repeat, waiting, done-by**: the words `due:`, `repeat:`, `waiting_for:`, `blocked_by:`, `until:` and `done_by:` work both ways. A value set in Dandori is written to the line; changing or removing the word changes the to-do. A date is `YYYY-MM-DD` (`due:today` is for quick add only). A word Dandori cannot read, such as `due:friday`, changes nothing and stays; when Dandori has a value to write there, it renames the old word `was_due:friday`. It does the same with an older word Dandori never took up, such as one edited on a line before these words worked. A value no word can say, such as waiting for `none`, stays in Dandori only, and a word giving an older value there is renamed the same way. A word removes its value only once the line has held that value, so to-dos from before these words keep theirs; a line gets the word when Dandori next writes it, at the latest when its to-do changes. Ticking a repeating to-do adds the next one to the same list file, once. A change to one field on both sides follows the conflict rule above. **Move to its own file** takes the values Dandori holds; a word for a value it does not hold moves as `was_<word>`, or not at all when Dandori cleared it.
- When Dandori reads the file, items without an address get one, written after the checkbox. That is the only change Dandori makes to a list file without an edit in Dandori.
- Editing a to-do rewrites only its own lines; a new status moves it to the end of that section (added when missing). New to-dos go to the end of their section, or under their parent. Dandori re-reads the file right before writing; an item that changed outside since it was last read is not overwritten, and its to-do shows the conflict.
- A to-do created in Dandori goes into the folder's list file when there is one (with several, the one named `todo-list.md` in any case, else the first by name); otherwise into `<ADDRESS>.md`, as does one with a label no line can hold.
- The details show its file as `agent/todos/todo-list.md › GEN-4` with **Open** and **Move to its own file** (`todos.moveToFile`, `id`): the line leaves the list and `<ADDRESS>.md` takes its fields. `todos.get` gives the list file as `file`, with `list: true`.
- Folder suggestions count list items as to-dos: `1 list · 12 to-dos`.
- Prefer separate files for bigger work and for agents working in parallel: two branches adding to the end of one section conflict when merged, and separate files never do.

**Problems** show in a bar at the top of the list, such as `todo-list.md: 2 lines not read · 1 warning · Show`; **Show** lists each as `file:line — message` with **Open**. A line not read (a malformed checkbox, a duplicate address, an item without a title) never removes its to-do: it stays as it was until the line reads again. A warning is a line read, maybe not as meant (`!urgent`, `@done`, a parent address no to-do has). The bar goes away once the file is fixed.

**Common mistakes** agents make in a list file:

- `- [] `, `-[ ]` or `- [ x]` instead of `- [ ] ` or `- [x] `.
- `!urgent` instead of `!high`, `!med` or `!low`.
- `@done` instead of `[x]`.
- Renumbering addresses; an address never changes.
- Deleting a finished line instead of checking it: a deleted line deletes its to-do.

### Repo-declared folders

A repo can declare its to-do folder in a committed `.dandori/config.json`, so everyone who opens it gets the same setup. A connect that names no folder takes it too, and one that cannot be read is named among the folder's problems:

```json
{ "todos": "agent/todos", "prefix": "WEB", "project": "Web" }
```

`prefix` sets the project's addresses: 2–6 uppercase letters or digits, starting with a letter. It applies to new to-dos; existing ones keep their addresses, and numbering continues after any address a file already has. `project` names the project an offer creates; without it the project is named after the repo. A project's `⋯` › **Prefix…** in **Settings › Projects** sets it too, and writes `prefix` back to this file when the project is connected.

When an open repo's declared folder exists and no project is connected to that repo, a bar at the bottom of the list offers it: `2 repos keep to-dos in agent/todos`, with **Connect** and **Dismiss** under it. **Connect** connects each to the project linked to the repo or named like it, else to a new one named after the repo or by `project`, without rewriting a file. **Dismiss** dismisses the offer. **Default folder** on Dandori's Settings page does the same for repos that have that folder but no config file.

## Large view

The expand button in the panel's header opens Dandori in a tab of the focused workspace, with the list or the board; the tab keeps its own choice, so the panel's stays as it was. Close the tab to go back.

Orca opens tabs only for files in a workspace, so the tab is a file, `.dandori/To-dos`, created there once and reused. It holds only a note. The view buttons above the tab are Orca’s: **Source** shows that note, **Changes** shows it as new lines, and **To-dos board** brings the board back. A `.dandori/.gitignore` beside it keeps both out of git; an existing one is left alone.

<a id="notes-pane"></a>
## Scratchpad pane

Scratchpad holds short markdown notes and `.md` files under the to-dos. A note holds at most about 240 KB of text, counted in bytes as stored: a newline or a quote counts 2, a character in a script such as Chinese 3, an emoji 4. From 90% of that the editor shows the size, and at the limit it takes no more text; a paste is cut to fit, with a message. A file or paste over the limit does not become a note. `notes.add` and `notes.update` refuse a text over it with an `invalid_params` error that names the size, before anything is stored. A note kept over the limit from before it existed can still be ticked, shortened and retitled with `notes.update`, never made longer.

When a save fails (the storage is full, say), your text is kept and shown, and a banner gives the error with **Retry** and **Discard**. It does not hold the editor: go back, open another note or start a new one meanwhile, and the note shows the kept text with the banner until a Retry works or you discard it. Each note keeps its own unsaved text, and the banner says how many other notes have some. If the note was deleted meanwhile (in another window, or by an agent), the banner offers **Save as new note**. If its text was changed there since you opened it, your save does not replace it: the banner offers **Save as new note** for yours, and **Discard** shows the other one. Changing only the title keeps the other text. **Retry** and **Save as new note** run one at a time: while one runs its button does nothing, and text typed meanwhile follows on the new note. **Delete** then **Undo** brings a note back with the newest text you typed, with the banner if its save failed meanwhile; Undo never puts older text back. A checkbox tick that cannot be saved keeps its text with the banner and does not open the editor. While a note shows unsaved text it is not handed to an agent: **Send**, **Turn into to-dos** and **Summarise** ask you to save it first. Unsaved text lives in memory only: closing or reloading the panel loses it.

Each note is a row in one column: its title in bold, up to two lines of its text as plain words (markdown marks, code fences and a first line that repeats the title left out), and its dates. The row is a button that opens the note, and a pin button sits beside it.

**Title, text and count.** Editing a note shows a title field above the text, including for an imported `.md` file. A note's title is normally its first heading, else its first line; the field is then empty and shows that title as a hint. A title you type (up to 120 characters) stays whatever the text says, and the open note shows it as a heading; clear the field and the title follows the text again. A typed title that is the same as the text’s own first heading or line counts as not typed, so it then follows the text. A note with no text is kept while it has a title of its own, and removed when it has neither. The title is saved like the text, with the same banner, **Retry** and **Discard** if a save fails. **Enter** in the title moves to the text and **Esc** closes the editor. **Tab** always moves focus (the editor does not use it to indent). Under an open note are its words and characters: an emoji counts as one character, line breaks as none, and Chinese or Japanese words are counted without spaces; while you type the count follows half a second after the last key and is not read out. It is not the size limit, which counts bytes.

**The editor** takes the rest of the pane's height, with the word count under it; a long note or a short pane scrolls.

**Send** on an open note hands its text to an agent: one already running, or a new session with any agent ticked in **Settings**, in the workspace **Start** would use. A running agent gets “Here is a note from Dandori:” and the whole text pasted into its prompt, submitted; an agent that waits for you is not sent to. A new session gets the same as its first message when that is at most 4096 characters. A longer note is first saved to a file beside the agent report files (`~/.dandori/`, one per note, replaced each time) and the message names it, so the agent may ask you to let it read that file; an agent on another computer cannot read it, so there a long note is refused: send it to a running agent. The first message of **Start**, **Split**, **Review**, **Flesh out** and **Triage** follows the same rule: over 4096 characters (a long description, say) it is saved to a file there and the message names it, and a start on another computer is refused. Nothing deletes these files, not even deleting the note or to-do; the next long one of the same kind replaces its file. Nothing is linked and no to-do is made. Send needs no **Agent reports**, and is greyed out for an empty note.

**Pin** keeps a note at the top of the list: press the pin on its row or in the open note. The button is always named `Pin note: <title>`, pinned or not, and says whether the note is pinned by being pressed (a screen reader says "pressed"; in the open note the button shows the word **Pin**). A pinned note shows the word **Pinned** and a filled pin, so it does not depend on colour; pinned notes come first and each group keeps its order. A pin is not an edit: it leaves the note's "Edited" time and its place among the unpinned notes alone. Pinning goes through the same safe save as a text edit (`notes.update` with `pinned: true` or `false`; a note too big for one stored value cannot be pinned, with a message). The pin shows as you pressed it while it is being saved, and focus stays on its button when the list redraws. A screen reader is told "Pinned: <title>" or "Unpinned: <title>" once the save has gone through. A pin has no draft, banner or Retry: a pin that cannot be saved shows the reason (on the status line, and "Could not pin <title>: <reason>" to a screen reader) and the note goes back as it was. **Delete** then **Undo** keeps the pin; **Save as new note** makes an unpinned note. The pin is stored on the note only while it is on (nothing is added to the note otherwise), and version 0.8.1 ignores the field and keeps it when it edits the note, so going back a version loses nothing.

**Search notes** above the list filters as you type, on the title and the text, ignoring case and accents. Every word you type must be found, in any order: up to 20 words, taken from the first 200 characters you type (more are ignored). The whole title and the whole text of every note are searched. Matches are marked in the title and the snippet (bold and underlined as well as tinted, and in the system highlight in forced colours), and the snippet starts a little before the first match; the snippet and its marks are read from the first 20,000 characters of a note's text only, so a word found only further down still lists the note, with the start of its text as the snippet and nothing marked in it. The list follows your typing a tenth of a second after the last key, and a note action or **Esc** does not wait for it; focus stays in the box, with its caret, while the list redraws. A screen reader is told the count politely ("3 of 12 notes"). **Esc** in the box clears it; with no match the list says **No notes match** your words. The search is panel memory only: it is not saved, and closing the panel clears it. The box shows only on the list, not while a note is open, and a deleted note's Undo, the failed-save banner and the pinned order work as before.

## Settings

Change them in Orca's Settings, or on Dandori's own Settings page, under **More** (`⋯`) › **Settings** in its header, which has all of them, grouped under **General**, **Agents**, **Look** and **Data**. A switch that depends on another setting that is off cannot be turned, and says which one it needs. **Default folder**, **Sub-issues**, **Agents to show** and **Theme** are on Dandori's page only.

| Setting | Default | |
| --- | --- | --- |
| **Scratchpad pane** (`notes.enabled`) | on | Show the quick markdown scratchpad and `.md` files under the to-dos. |
| **Notifications** (`notifications.enabled`) | on | Show a desktop notification when an agent on a to-do needs you or ticks a to-do done, a to-do is due, an agent’s turn fails or its usage limit resets, the queue pauses or resumes by itself, a snooze ends, an automatic review starts or is skipped, a run of steps ends, or review findings do not fit the notes. Use **Send test** in Settings to check OS delivery. |
| **Agent reports** (`reports.enabled`) | on | Ask agents you start on a to-do to report done or stuck in `~/.dandori/<id>/inbox.md`, and read that file (and `split.md`, `review.md`, `flesh.md`, `triage.md` and `notes.md` there). Off: no report lines in the prompt, and the files are left alone. |
| **Agents check off items** (`reports.tick`) | on | With Agent reports on, an agent may check off items of a to-do’s checklist as it finishes them. It never unchecks one. |
| **Hold unfinished checklists** (`reports.gate`) | off | With Agent reports and Agents check off items on, an agent’s `done` on a to-do whose checklist still has an unchecked item moves it to In review with a `Needs you:` line naming up to 5 of them, and not to Done. An inbox `done` is held once the project check (if there is one) has passed; `dandori done` is held at once, before any check runs, so a later tick of yours in the panel runs none. Your own tick is never held. It stops mistakes, nothing more: an agent that edits the to-do’s file in a connected folder can still set it done. Does nothing while Agents check off items is off. |
| **Review by another agent** (`reports.autoReview`) | off | With Agent reports on, when an agent’s `done` ticks a to-do, another agent than the builder (one seen on a to-do before) reviews the work in the builder’s workspace, as **Review with agent** does, and its findings are added to the notes. Its first finding takes the to-do back to In review with a `Needs you:` line; `Found nothing.` leaves it Done. It starts an agent without you, only after an agent's `done` report line (not a `dandori done` from the CLI); at most two start in ten minutes (a third is left for you to review by hand), a to-do the done gate holds is left for you, the reviewer changes no file, and a review waiting when the plugin restarts no longer reopens the to-do. |
| **Resume after a usage limit** (`queue.resume`) | off | After a usage limit paused the queue, start it again once the limit resets, with no press: once until your next Start, never after a restart. |
| **Agent CLI** (`cli.enabled`) | off | Let `bin/dandori.mjs` list, add and update to-dos through request files in `~/.dandori`, and show the command to run. |
| **Sub-issues** | In their status | Where sub-issues show in the list: **In their status** groups, or **Under their parent**. |
| **Agents to show** | Claude, Codex, Cursor, Antigravity, Gemini, Grok, Hermes, OpenClaw, Pi | Which agents the Start, Reviewer and Retry menus offer: any agent Orca can start. Tick the ones installed on your computer; a plugin cannot ask Orca which those are. |
| **Theme** | Match Orca | **Match Orca** or **Light**; also in the header's **More** (`⋯`) menu. |

**Default folder** on Dandori's own Settings page: repos with this folder and no `.dandori/config.json` are offered for connecting (see [Repo-declared folders](#repo-declared-folders)).

## Export and restore

**Export** on Dandori's Settings page writes one file, `dandori-export-<date>-<time>.json`, in `~/.dandori/exports`, and shows its full path. It holds your to-dos (with their addresses and agent links), notes, projects, label colours, saved views, prompt templates and the default folder. It does not hold estimates, agent time and **Activity**, nor Orca's settings, the queue, run history or agent reports. A user name or password inside a web link or a repository URL is left out; anything else you wrote into a to-do or a note is in the file as you wrote it, so keep the file private.

**Restore** reads such a file, from the full path you give (the newest export is filled in), and only adds what is missing: to-dos and notes by id, projects, templates and label colours by name, saved views by id. It never changes or deletes anything, so something you deleted after the export comes back. It then says what it added and what was already there.

- A restored to-do keeps its address unless it is in use here, or was given up by another to-do; then it gets a new one, and the report says how many did.
- A restored project is not connected to its folder again (connect it under **Projects**), and its check command is not restored (set it again).
- A saved view whose name is taken, and views or templates past 20, are left out and named.
- A file that is not a Dandori export, is from a newer version, is over 20 MB or has one entry that cannot be read is refused, and nothing changes.

## Moving from the Storage setting

The **Storage** setting is gone; each project now has its own folder. If Storage was `files`, every project that wrote its files into its repo is connected to that same folder on update, with no file rewritten. If it was `orca`, nothing changes.
