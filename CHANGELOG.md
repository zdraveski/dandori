# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.10.0] - 2026-12-16

### Added

- **A header strip** at the top of the sidebar and the large view: the plugin’s name and version, and **Star us on GitHub**, which opens the repository after Orca’s own confirmation. No new access; Dandori still makes no network requests.
- **Resume after a usage limit** (setting `queue.resume`, off by default): a queue that a usage limit paused starts again by itself once the limit resets, with no press. The paused line says when, with **Don’t resume**, and a notification says it resumed. It resumes once until your next Start, never after a restart or your Pause, never Run steps, and not at all when the reset time is missing, past, more than 6 hours away or missed by more than 10 minutes.
- **Standup report**, in the header's More menu: what was done by day or by week (Monday to Sunday), grouped by project, within the focus, with **Copy as markdown**. To-dos removed by **Clear done** or deleted are not in it.
- **Saved views, with a built-in Today view.** A bookmark button on the filter line saves the status tab, project focus, priority, due, sort and search under a name, and applies, updates, renames or deletes (with Undo) your views. **Today** shows every open to-do due today or overdue. Up to 20 views, stored under their own key, so 0.9.0 and 0.8.1 ignore them.
- **Note titles in the editor.** A title field above the text: empty while the title is the note's first heading or line (shown as a hint), and a title you type stays; clear it to follow the text again. A title is saved with the same draft, banner, Retry and Discard as the text. A title typed the same as the text’s first line counts as not typed. Nothing new is stored, so 0.9.0 and 0.8.1 read these notes; they still remove a note with a title and no text if you open its editor there and leave it.
- **Word and character count** under an open note.
- **Working time and a "Working too long" warning** in Agents now: each working agent shows how long it has been working without stopping, and from 30 minutes the row says **Working too long**. Waiting for you does not count. Read from Orca, not stored; no notification.
- **"Not on a to-do"** under Agents now: agents that are working or need you but are on no open to-do, within the focus. A row opens its terminal; **Make to-do** adds an In progress to-do linked to that agent, without starting or typing anything.
- **Palette commands** **Dandori: Go to the agent that needs you** (`Cmd+Shift+X`, Ctrl on Windows and Linux) and **Dandori: Start the queue**, and `Cmd+Shift+P` for **Reload to-dos from connected folders**. They work with the sidebar closed. No new access, but Orca asks you to approve again for the new commands and keys.
- **Toggle Checks** under a to-do's sessions: shows the newest session's workspace and toggles Orca's Checks panel.

### Changed

- **Calmer, quicker motion.** Views, note pages, the board’s drawer, rows and the progress bar move sooner over shorter distances, rows and the parts of a to-do appear together and not one after another, and the glow on a moved or freed row is shorter. Cards no longer lift under the pointer, menus and the error banner no longer bounce, the sheen on the progress bar is gone, and cards, choice buttons, setting links, **Copy** on code and the make-a-sub-issue button dip when pressed.
- **A quieter list.** A to-do with no priority shows its dash only when you point at the row or focus it (always on a touch screen), and a thin line separates the sub-issue chip or parent from the to-do’s ref.
- **To-do details.** The quick replies are outlined buttons that fill their lines, and the labels, the agent menu, Start and the reply box now start where the text of the other values does.
- A menu opened on the last row scrolls fully into view.
- In an open note, **Pin** lines up with **Copy** and **Delete**.
- **Undo after ticking Done.** Ticking one to-do done in the panel or on the board shows an Undo bar that puts its old status back (In progress and In review were lost by unticking). The tick is saved after 5 seconds, so a repeating to-do makes its next one then, and the queue and Run steps start no agent on it meanwhile. Ctrl/Cmd+Z presses Undo while the bar shows, unless you are typing or a menu, a list or the Notes pane has the keys.
- The empty Notes pane says what notes are. A note with no text is now kept while it has a title of its own.
- **Notes are easier to scan.** Each written line is its own entry, with more room between entries, around headings and between list items, and `Needs you:`, `Blocked by:`, `Waits for:` and `Answered:` stand out (to-do notes, description and Notes pane). A long, dense line of a to-do's notes also shows as short points with its labels in bold; the stored text does not change.
- **A tidier to-do details view.** One label column with each label on the first line of its value, one left edge and one row height for the values, chips in even columns instead of one left over on a line, and a rule between state, schedule, project, links, agent and dates. Under 340px or so the labels sit over their values.
- The CLI's `note` and `needs` put a blank line before what they add, as agents' reports do, and the hand-off text and the agent brief ask for short, plain points.

## [0.9.0] - 2026-12-16

### Added

- **Hold unfinished checklists** (setting `reports.gate`, off by default). With it on, and with Agent reports and Agents check off items on, an agent's `done` on a to-do whose checklist still has an unchecked item moves it to In review with a `Needs you:` line naming the open items (the first 5, then a count), not to Done, so you look first. It holds a `done` inbox line, one settled by the project's check command, and `dandori done` (which first reads the agent's inbox, so a `tick` line written just before it counts). Your own tick is never held; to-dos with no checklist are never held. **Run steps** ends the run with `held: N checklist items still open`, and the queue frees the slot; when the notes are too full for the `Needs you:` line, older text goes to the plugin log to make room for it, once per hold: lines written by agents (`Done by`, `Reported done by`, `Review:`) first, then your oldest text, only as much as needed (of a single long line only its start), never a `Needs you:` or `Answered:` line. The notes then start with `(N characters of older notes moved to the plugin log)`, and one desktop notification says so. An agent's text that does not fit goes to the plugin log too. It stops mistakes, nothing more: in a project connected to a folder an agent can still set the to-do done by editing its file, and a `todos.update` request on the Agent CLI channel with a new description and `done` together is held only when the description stored before it has an unchecked item and the new one still has one, so a request whose new description adds the first `- [ ]` items is not held. Does nothing while Agents check off items is off.

- **Review with agent picks another agent than the builder by default.** The agent that built the to-do is the newest linked session that names one; the reviewer is the most recently used other agent seen: on the linked sessions of all to-dos, plus the past sessions the Link a past session menu lists once that menu has been opened for this panel (so the suggestion can change after opening it), never one never seen. A free-text name such as `Codex` or `Claude Code` counts as the built-in `codex` or `claude`. When none other is known the Start menu's agent is used if you picked it and it is another, else the builder. A line beside the button gives the reviewer and why (`Reviewer: Codex (different from the builder, Claude)`, or `Same agent as the builder: no other agent seen yet`), and a **Reviewing agent** menu changes it for the to-do, in memory only, one pick per to-do until the panel reloads (dropped when the to-do is deleted or its agent is no longer a choice); `todos.review` takes the agent it is given, as before. The choice is one tested helper (`src/agent-choice.ts`) that Retry with another agent also uses.
- **Retry with another agent** on a to-do whose newest session is stopped (usage limit or error) and that is not Done: starts the most recently used other agent seen (never the one that stopped, wherever it stands in the list), in the same workspace, on Start's prompt, and links it as a new session (the stopped one stays listed). A line says which agent and why, and a menu changes it for that to-do. When the stopped session may still be open (it has a terminal id, or a session id and an agent) and its workspace is open, a warning says a second agent in the same worktree may edit the same files, with **Retry with X anyway**, **Resume X instead** and **Cancel** (X is the agent's name); nothing starts before you choose, and Esc cancels. When another session of the to-do in the same workspace is still working, blocked or waiting, the button gives way to a line that says so, and the worker refuses the retry (`another agent is still working on this to-do in <workspace>`). The worker also refuses a retry when the newest session is not stopped, and a retry or Start that arrives while another one for the same to-do is still starting: Start now takes the same per-to-do guard, so a second Start on the to-do while the first is launching is refused too. The messages are `a retry for this to-do is already starting` (a retry holds it) and `an agent for this to-do is already starting` (a Start holds it). A Done to-do is refused (`the to-do is done; nothing to retry`). The line beside the button says `Wait for it, stop it, or unlink its session first.` Nothing new is stored.
- **Notes: snippet rows, pin and search.** Each note row shows its title, up to two lines of its text as plain words and its dates, with a pin button beside it. **Pin** (`notes.update` takes `pinned: true` or `false`) puts a note first, with the word Pinned and a filled pin; a pin does not change the note's Edited time. The pin button is always named `Pin note: <title>` and says whether it is on by being pressed (in the open note it shows the word **Pin**). Focus stays on the button while the list redraws, and a screen reader hears `Pinned: <title>` once the save has gone through, or the reason when it could not be saved: then the note goes back as it was (a pin has no draft, banner or Retry). The note stores `pinned` only while it is on, so version 0.8.1 reads and edits such notes and keeps the field: a test runs the 0.8.1 `parseNotes`, `updateNote` and `makeNote`, copied from the `v0.8.1` tag (`src/notes-v081-fixture.ts`, same code, one header line added), on notes this build wrote. **Search notes** above the list filters on the whole title and text, ignoring case and accents; every word (up to 20, taken from the first 200 characters typed) must match; matches are marked in the title and the snippet (bold and underlined, system highlight in forced colours), and the snippet is read from the first 20,000 characters of a note's text (a word found only further down still lists the note, with the start of its text as the snippet). The list follows your typing a tenth of a second after the last key, a screen reader hears "3 of 12 notes", Esc clears the box, and the search is not saved. No note colour yet.
- **Quick replies** under the reply box: **Continue**, **Run the tests**, **Explain what you changed**, **Stop and wait for me**. A chip fills the box and focuses it; it never sends.

### Fixed

- **A long note, especially one in a script such as Chinese or full of emoji, no longer fails to save.** The size limit of a note now counts bytes (what storage holds) and not characters, about 240 KB. The editor shows the count near the limit (a screen reader is told when it passes 90% and 100%, not at every KB) and stops taking more text: a paste is cut to fit, with a message, and an emoji is never cut in half. Text typed with an input method is cut to the limit when its composition ends. `notes.add` and `notes.update` refuse a text over it with an `invalid_params` error before anything is stored. A note you already have that is over the limit loads unchanged and can still be ticked, shortened and retitled (`notes.update` takes a text that is no longer than the stored one), never made longer.
- **A note whose save failed no longer loses your text, and never holds you.** The text stays in the editor, a banner that stays gives the error with **Retry** and **Discard**, and a reload never puts the older stored text back. Back, forward, Esc, **New** and **Delete** all work meanwhile: the note shows your kept text with the banner until a Retry works or you discard it. Each note keeps its own unsaved text, and the banner shows the open note's and says how many others wait. **Retry** sends what the editor holds now, and a failed one keeps that newer text. A late failure reopens the editor without taking the focus from where you are. If the note was deleted meanwhile (in another window, or by an agent), the banner offers **Save as new note**. **Retry** and **Save as new note** run one at a time per note: a double click makes one note, and text typed while it runs follows on the new note. **Delete** then **Undo** brings the note back with the newest text you typed (kept with the banner if its save failed meanwhile), never older text. The unsaved text is kept in memory only: closing or reloading the panel loses it. A screen reader reads the banner once, not at every failed try; a Retry that fails the same way says so on the status line, and focus stays on the banner's button when it changes. A checkbox tick that cannot be saved is kept the same way, with the banner, and does not open the markdown editor.
- Panel: the failed-save banner keeps a border and an outline in forced colours (Windows High Contrast).

## [0.8.1] - 2026-12-15

### Added

- A label's colour can be cleared: **Clear colour** in the colour picker, or `tags.setColor` with `color: null` (or an empty string). The label goes back to the colour its name gives it; clearing one with no colour is no error.
- An empty board says why, in one line: no to-dos yet, nothing matches the search, or nothing matches the filter.

### Fixed

- A queue **Start** request that asked for more than 2 agents at once now runs 2, as the README says.
- A held `done` (waiting on its check) is dropped only once the text sent to its agent was taken; when **Send** or **Reply** fails, it stays.
- A conflict's saved version takes a newer edit only after that edit was stored; an edit whose save failed no longer changes it.

## [0.8.0] - 2026-12-15

### Fixed

- The status bar tooltip says it shows or hides the right sidebar; Orca cannot select Dandori’s tab for a plugin.
- Panel: the queue folds, a paused reason and long send errors show whole, the Due menu stays on screen, Prompt and reply fields match the others, and contrast, screen reader, forced-colors and labelling fixes.
- Connect a folder keeps a path typed in **Other folder…** when you leave the field or press **Connect**; an empty or unusable one says why instead of connecting another folder.
- Claude Code’s model limit, extra usage and monthly spend limit messages count as a usage limit.
- **Send to running agent** shows each terminal’s title.
- To-do details warn when the code folder is not on this computer.
- **Use mine** after a restart keeps a field edited again since the conflict.
- A waiting card on the board says what it waits for; the focus menu lists a repo once and tells two of one name apart; the CLI command keeps its double spaces when copied; forced colors tell the progress segments apart; the Undo message leaves with Undo.
- Lines added to a description or note while you were typing in its editor (an agent’s report, say) are kept after your text instead of being overwritten when it saves.

### Added

- A desktop alert when a to-do is due, a **Due** filter and an overdue count in the status bar, **Sort** by due date, priority or age, search by `#label`, `!priority` and `+project`, and weekday names in due dates.
- A failed agent turn shows **Usage limit** with its reset time, or **Stopped with an error**. This needs a new permission, `terminal:read`, so Orca asks you to approve Dandori again.
- A **queue**: **Add to queue** on to-dos, then **Start** gives each an agent in a new worktree, 2 at once.
- **Start when … is done** on a waiting to-do: it joins the queue once its blocker is ticked.
- Agents check off a to-do’s checklist items as they finish them.
- **Prompt** in a to-do’s details: see and edit what Start says, and save templates.
- **Send to its agent**: answer an agent or ask for a change from the to-do’s details.
- A **check command** per project: an agent’s `done` ticks the to-do only after it passes.
- **Split with agent** in a to-do’s details: an agent breaks it into sub-issues and changes no files.
- **Review with agent** on a to-do In review: an agent reviews the work and adds its findings to the notes, changing no files.
- **Flesh out with agent** in a to-do’s details: an agent turns the title, and what is there, into a description and a checklist. It adds only, changes no files and leaves the status alone.
- **Run steps** on a to-do with open sub-issues: after one confirmation it starts an agent on the next step, and on the one after when that step is reported done, without asking again. At most 8 steps in a run, one agent at a time, one run in a workspace. It ends on `stuck`, on your change to the step or its parent, on **Stop** (which leaves the working agent running) and on a restart, among others, and says why.
- A split agent can report only steps and a review agent only findings, each in its own file; a `done` or `stuck` line there is refused and logged. This stops mistakes and simple prompt injection, nothing more: an agent has a shell, so it can write another file on purpose, or use the `dandori` CLI when you turned it on. A to-do split or reviewed by an earlier build can still be ticked through `inbox.md`.

### Changed

- Faster: the panel opens sooner, agent commands answer quicker, and large lists and bulk edits are snappier.
- The workspace picker shows every workspace’s branch, also in its closed button.
- A board column draws 100 cards, with **Show more** for the rest, so a large board opens and responds much faster.

## [0.7.2] - 2026-12-13

### Changed

- A new icon, three staggered bars, in the sidebar and the plugin listing.
- The listing cover shows Dandori, not the name and icon of the plugin it was forked from.

## [0.7.1] - 2026-12-13

The first GitHub release. The plugin is the same as 0.7.0, below.

### Fixed

- Two tests that failed on Linux, so the checks pass and a GitHub release can be published.

## [0.7.0] - 2026-12-13

### Added

- Install from GitHub with `orca plugin install zdraveski/dandori`.
- **Agent CLI** setting (off by default): `bin/dandori.mjs` now works with an installed Dandori, not only a development load, through request files under `~/.dandori`. Settings and the Guide show the command to run.

## [0.6.0] - 2026-12-13

### Added

- Deleting a to-do no longer removes one that changed during its Undo window (an agent, the CLI, a file or the board): it stays, and the panel says so.
- Bulk edit: select several to-dos in the panel's list (**Select**, `x`, or Ctrl/Cmd+click and Shift+click), then set their status, priority, project or due date, or delete them, with one Undo. A to-do someone else changes during the Undo window is left as it is, and the panel says so. The new `todos.bulk` request does the same in one save.
- Due dates: set one in a to-do's details, with `due:2027-01-20`, `due:today` or `due:tomorrow` in quick add, with `dandori due`, or as `due` in a request or a to-do file. Rows and board cards show it, and today and overdue stand out.
- Recurring to-dos: `daily`, `weekly`, `monthly`, `yearly` or a count such as `2w`, set in the details, with `repeat:` in quick add, with `dandori repeat`, or in a request or a to-do file. Marking one done creates the next one, once, with its due date moved on.
- List lines hold due dates, repeat rules, waiting and who ticked, both ways: `due:`, `repeat:`, `waiting_for:`, `blocked_by:`, `until:` and `done_by:`. A value set before this is kept, and appears on the line when Dandori next writes it, at the latest when its to-do changes. Ticking a repeating to-do adds the next one to the same list file, once. **Move to its own file** no longer carries a leftover word that could bring back a cleared due date.
- The features of 0.5.0, listed next.
- **List files**: a `.md` file whose front matter has `kanso: list` holds many to-dos, one checkbox line each. Sections set the status, `[x]` is done, quick-add tokens set priority, labels, links and parent, `key:value` keeps other fields, indented lines are the description and indented checkboxes are sub-issues. Editing a to-do rewrites only its own lines; new to-dos go to the end of their section, or to the folder's list file when it has one.
- **Move to its own file** under **File** in a list item's details writes it to `<ADDRESS>.md` with the same fields. Request: `todos.moveToFile`.
- **Use as list** on a file reported as holding several tasks adds the `kanso: list` marker and reads it as a list file. Request: `projects.makeList`.
- **Repo-declared folders**: a committed `.kanso/config.json` (`{ "todos": "agent/todos" }`) names a repo's to-do folder; open repos that have it and no connected project are offered in a bar at the top of the list, with **Connect** and dismiss. Requests: `folders.offers`, `folders.connectOffers`, `folders.dismissOffer`.
- **Address prefixes**: a project's prefix is 2–6 uppercase letters or digits, starting with a letter. **Settings › Projects** shows each project's prefix, and **Prefix…** in its menu changes it, with the next address as a preview; a new prefix applies to new to-dos only, and existing ones keep their addresses. Request: `projects.setPrefix`.
- `.kanso/config.json` takes `prefix` and `project`: the prefix applies when connecting and on every read, and `project` names the project an offer creates.
- Settings › **Default folder**: repos with this folder and no config file are offered too. Requests: `folders.default`, `folders.setDefault`.
- Guide: a **List files** section; the instructions for agents explain adding and updating a line in a list file, and list the common mistakes.
- **Auto-reload**: Dandori reads a connected folder's changed, new and deleted files within a few seconds, once a file stops changing. Refresh still reads at once.
- **Problems bar** at the top of the list: list-file lines Dandori cannot read, and warnings for lines read maybe not as meant, with the file, line and **Open**. A to-do whose line cannot be read stays as it was. Request: `files.open`.
- **Conflicts**: when a file changed outside while you edited its to-do, the details say so, with **Use mine** and **Keep file**. Request: `todos.resolveConflict`.
- **Delete all** for the No project scope clears every to-do without a project in one step, after a confirm. Request: `todos.removeAll` with `scope`: `none`.
- **Notes and dates in list files**: a `Notes:` line under an item's description starts its notes; `done:YYYY-MM-DD` is written when an item is done, and `created:` is kept.
- The list can follow the workspace open in Orca: **Follow workspace** in the scope menu.
- Keys: `n` adds a to-do, `s` changes the status and `p` the priority of the focused or open one.
- **Waiting on** in a to-do's details: set, change or clear who or what it waits for, until when, and which other to-do it waits for, without the command line.
- **Notifications**: a desktop notification when an agent linked to a to-do needs you ("AR-12 needs you: Fix login") and when an agent ticks a to-do done ("AR-12 done by Claude: Fix login"). Each shows once, even after a restart; events older than 12 hours show nothing, and more than 3 at once share one notification. The **Notifications** setting (on by default, also on Dandori's Settings page) turns them off. Dandori now asks Orca for `notifications:show`, a new permission to approve when this version loads.
- **Agent reports**: Start in New Session and Send to running agent end the agent's prompt with two lines it can run when it is finished or blocked, such as `echo 'done AR-12 <what you did>' >> "<home>/.dandori/<id>/inbox.md"`, where `<id>` is a random id each install keeps in its own storage, so a development load and the installed plugin never take each other's reports. Dandori reads that file every 5 seconds: `done` ticks the to-do done by that agent with the line as a note; `stuck` moves it to In review with a `Needs you:` line, which the status bar counts and a notification shows (once, with the agent that waits on you). Only a to-do Dandori gave these lines takes a report; a report read twice adds its note once, and a note that would pass the notes limit is left out while the to-do still moves. Lines from bash (UTF-8), Windows PowerShell 5 (UTF-16) and cmd.exe (quotes and all) are read. A workspace on another host (SSH) or in WSL gets no report lines, and an agent in a sandbox (Codex workspace-write, Claude Code's sandbox) may not be allowed to write the file. The **Agent reports** setting (on by default, also on Dandori's Settings page) turns it off. The footer, the safe read and the mixed-encoding decoding follow csavur/simple-todo (MIT).
- **New worktree**: beside Start, a checkbox to start the agent in a new branch and worktree of the to-do's Git project (Orca's `workspace.create`) instead of an open workspace. The name comes from the to-do's address and title (`ar-12-fix-login`, lowercase ASCII, at most 40 characters; `-2` once when Orca says it is taken and no workspace of that name has appeared), the branch starts from the project's default branch, and the prompt is Start's, report lines included (none on another host or in WSL), with a code folder below the repo's folder given relative to the new worktree. The project is the one of the open workspace holding the to-do's code folder, matched by id and host, else the one named by its project's repo; a code folder no workspace holds, or two projects of that name, grey the option out with the reason shown under it. The session is linked and the to-do moves to In progress; a failed create leaves the to-do alone, and an agent that fails after the workspace exists names that workspace once, by its name, and keeps it. Off by default, kept per project; hidden on an Orca without host API 1.8 and greyed out, with the reason, for a to-do with no Git project. Dandori now asks Orca for `workspace:create`, a new permission to approve when this version loads. Sending a to-do to a new workspace of its project follows orca-tasks by rickyking (MIT).
- **Notifications** also show when a to-do in review gets a `Needs you:` line in its notes.
- **Notifications** stay quiet on the first run (what is already there is recorded, not shown), skip an agent whose terminal is gone, and a hung notification or status bar call gives up after 10 seconds instead of holding up the next.
- A `Needs you:` line becomes `Answered:` when the to-do leaves In review because of you: a status change or a drag in the panel, `dandori claim`, or the agent resuming after it stopped or waited (an answer typed in its terminal, or a prompt approved). So the agent finishing later does not count or notify it again. A repeated `working` update from an agent already working moves nothing, and a line notifies once however often the to-do goes in and out of review. A new stuck report adds a fresh `Needs you:` line, even with the same text; only lines left over from a stopped read are skipped once answered. An agent whose terminal is gone stays recorded once told, so a failed agent list does not notify it again, while one dropped before it was ever shown still notifies once Orca lists it.
- **Move with the keyboard**: **Alt+Up** and **Alt+Down** (Option on a Mac) move the focused to-do one place in its group or column, as a drag does, and a screen reader hears its new place ("Moved Fix login to position 3 of 7"). Listed in the Guide.

### Changed

- Long lists open faster: each group in the list shows 100 to-dos, then a "Show more" button for the next 100.
- A file holding several tasks says how to read it as a list: `holds N tasks; add "kanso: list" to its front matter to read it as a list, or split it into files`.
- The conversion brief makes a checklist a list file in place and splits only other files; the setup brief writes small tasks into `todo-list.md` and bigger ones as their own files.
- Deleting a connected project still moves its to-dos to No project; unlike 0.5.0, none is deleted.
- An address may have up to six characters before the number wherever one is typed (`^WEBAPP-2` in quick add and `dandori --parent`).
- **Dark theme follows Orca's theme**: the page, text, muted text, borders and error red come from the colours Orca gives the panel, and cards, hovers and selected rows are built from them, so the panel matches a dark theme other than GitHub Dark (Dracula, a warm or blue theme, a custom one). With no Orca colours it looks as before; the light theme is unchanged.
- **Names for screen readers**: the status tabs are a tab list (the chosen tab is the one the Tab key lands on, Left, Right, Home and End move along them) that controls the list; each group in the list and each board column has a heading that says its count ("Ready, 2 to-dos"); a board card is named by its title and status ("Fix login, In progress"; "Fix login, Waiting, In progress" when it waits) and describes its project, priority, labels and progress. Nothing looks different.
- Renamed to **Dandori**: manifest id `dandori`, so the development key is `local.dandori` (was `local.todo-kanso`). The panel, commands, hand-off line (`Dandori to-do <ADDRESS>: <title>`) and agent brief say Dandori. File names stay: `.kanso/todos`, `.kansoignore` and the `kanso.*` command ids.
- The `dandori` CLI talks to `local.dandori`; set `DANDORI_PLUGIN` to point it at another key.
- `scripts/move-storage.mjs` copies the to-do storage from `local.todo-kanso` to `local.dandori`. It refuses while either key is loaded in Orca, saves the target's files to a dated `move-storage-backup` folder before `--force` overwrites them, and puts the target back when the verify fails.
- **Start in New Session** tells the agent the to-do's address: its prompt begins with `Dandori to-do <ADDRESS>: <title>`, as the hand-off does, after the code-folder line when there is one.
- The status bar item leads with what needs you: `2 need you · 1 waiting · 3 in progress · 12 open`, coloured as a warning while anything needs you (an agent blocked or waiting, or a to-do in review with a `Needs you:` line). Its tooltip names those to-dos and adds the in-review count, which moved from the item's text to the tooltip. An agent whose terminal Orca no longer lists does not count. Dandori updates the item only when it changed.

### Fixed

- Deleting a to-do right after editing it no longer keeps it as if someone else had changed it. A change by anyone else in between still keeps it.
- **Delete all** (No project) has **Undo**, like the other deletes: a to-do changed during the window is kept. Esc closes its question.
- A refused project prefix shows its whole message, keeps what you typed and, after Enter, the focus. A prefix taken by another project names it as you wrote it.
- The problems bar wraps its summary and messages instead of cutting them off.
- A file that could not be opened says so, not "The change could not be saved.", and the message goes away when you go on to a to-do.
- Connecting an offered folder that is gone says so in plain words.
- After **Keep file**, **Use mine** or dismissing the offered folders, keyboard focus stays in the to-do or moves to the new to-do field.
- Esc in a project's **Prefix…**, in **Default folder** and in a **Code folder** field cancels: what was typed is not saved.
- A file conflict notice shows all of your unsaved edit, on as many lines as it needs, before you choose.
- **Reload from files** counts only the files that need converting, not list lines that could not be read.
- A long project name on a row is cut with an ellipsis instead of running off the list.
- A to-do file that could not be written, such as while another program holds it open, is tried again by itself, after a couple of seconds and then up to once a minute; what changed in it meanwhile is read first.
- **Use mine** on a conflict no longer puts an older value over one you chose or edited since, and when it fails in storage **Keep file** still keeps the file's version.
- The panel and the board tab no longer undo each other's view settings; the theme and sub-task grouping now change in both at once.
- A `## Notes` line typed inside a to-do's notes stays in the notes through its file.
- A large list (past 256 KB, Orca's limit for one stored value) saves again: to-dos, notes and file records are stored in parts once they outgrow one value.
- A to-do file you edit is no longer overwritten when you forget to change its `updated` line: Dandori reads it before writing, and when both sides changed the same field it saves the losing side in a `_` copy and tells you. A file `.kansoignore` lists is no longer overwritten by a new to-do with its name.
- A to-do file holding another to-do's text (pasted over it) no longer stays unread for good: Refresh saves that text in a `_` copy and writes the file as its own to-do again.
- A copy of a to-do's file no longer replaces the to-do at Refresh: Dandori reads the to-do's own file and tells you about the copy, and says to keep what you need from it when it differs.
- A to-do file you rename stays its to-do's file: Dandori no longer writes a second one under the old name.
- A to-do you change while its project is disconnected now reaches its file when you connect again; the file's old text is saved in a `_` copy. When the file is not older and is read instead, the values it replaces are named and saved in a `_` copy.
- `+1` or another number in quick add stays in the title instead of creating a project.
- Muted text reads more clearly in dim dark themes such as One Dark and Solarized Dark.
- Edit, unlink, copy and turn-into-sub-issue icons show faintly without hovering.
- A screen reader hears a to-do's status on its circle, not only its title.
- The Guide says what `.kansoignore` and `.kanso/todos` hold.
- Accessibility: Needs you, waiting-on, Start, settings segments and switches are easier to read; switches, the selected tab, status, priority, segment and colour, and the progress bar show in Windows High Contrast; small controls are at least 24px to the pointer.
- A to-do added from a tab, filter, search or focus that does not show it (Done, Waiting, a priority) now says where it went, with **Show**.
- A row's priority mark opens a menu of the levels; it no longer changes the priority on each click.
- The header has fewer icons: the theme switch, **Connect a folder** and the **Guide** are in a **More** menu.
- A to-do's chips no longer disappear when the row is too narrow for them; they wrap to the next line.
- **Start in Current Session** is now **Send to running agent**, which says what it does.
- Status, priority and settings choices are one Tab stop each, and the arrow keys move between them; the notes divider tells a screen reader its position.
- A half-typed **Until** time is no longer wiped when the window loses focus, and a screen reader calls the blocker box by the word it shows ("After").
- A failed request says what happened in plain words, with the raw text under **Details** and **Retry** where sending it again does no harm.
- A file changed outside since Dandori last read it is read before Dandori writes it, so the file's edits stay and only the fields edited in Dandori are applied. A field changed on both sides keeps the file's value, with a conflict to choose and Dandori's version saved in a `_` copy beside the file. A file that is missing is still written again from its to-do.
- Connecting a folder again matches its files to existing to-dos by `id`, then by address, so no duplicate to-dos are made; a matched to-do moves into the project.
- An address read from a file is kept as written when no project uses its prefix: it is no longer renumbered, numbering continues after it, and an edit no longer rewrites its `ref`.
- **Delete to-do** shows an **Undo** bar for 5 seconds; the to-do is only deleted when the bar goes, or when you close the panel. Deleting from the keyboard puts the focus on Undo, and the bar stays while the focus is on it.
- Connected folders: deleting, clearing or moving a to-do no longer deletes its file when the file was edited outside Dandori since the last sync. Refresh says so: a deleted to-do comes back from the file, a moved one stays moved and the old file is not read, also after Disconnect or a change of repository. A to-do moved back reads that file and names the values it replaced, and the project says when an edited file has not been read yet. A file found older than its to-do after Disconnect or a change of repository is kept but never read over newer edits: a to-do moved back gets a new file, and a deleted one comes back from it only with a note that says so.
- In a list row, hovering a to-do's project, labels or checklist count shows its own tooltip and hover again (the title's click area had covered them); a click on one still opens the details. A screen reader now reads the row's project, labels and checklist count as the title button's description, and its name stays the title.
- A done to-do's address (`DAN-8`) is no longer faded: it was 2.4:1 against the page in the light theme and now reads at the same muted colour as the struck-through title (over 4.5:1).
- A done to-do's labels, priority chip and session chip are no longer faded either (about 2.2:1 against the page in the light theme): they use that muted colour too (5.25:1 in the light theme, 5.97:1 in the dark), so they still look quieter than an open to-do's but can be read. The priority chip is an outline instead of a tinted pill.
- Hovering an open to-do's status icon now also draws a soft circle behind it. Under Orca themes the icon's hover colour was almost the same as its resting colour, so nothing showed that it could be clicked; the circle is one step darker than the row's own hover, in both themes.
- The rows under the list (Agents now, Done today) and the "show more" button were 23.4 px high, a hair under the 24 px a click target should have; they are now 24 px high.
- The "Add a to-do" box in a very narrow panel (160 px wide, a 320 px window at 200% zoom) keeps the + beside its label instead of above it. The box also keeps its height when the list is long and the window is short (it was squeezed to 21 px).
- On the board, Space on a focused card now opens its details, as Enter does (it did nothing, and the board scrolled). Space on a button inside the card, such as the status tick, still does that button's own job.
- After the list redraws, keyboard focus on a row's parent or sub-issue chip stays on the chip instead of jumping to the row's title.
- Typing in the search box is quicker with a long list: keys typed in the same moment redraw once, and the rows no longer glide while you type (they still glide when you change tab or status). With 300 to-dos, a burst of 8 keys took about 185 ms and now takes about 74 ms, and the key press itself no longer waits for the redraw.
- The divider between the to-dos and the notes no longer sticks to the mouse when the system cancels the drag (a touch interrupted, alt-tab in the middle, the window losing the pointer): every way a drag can end puts it down and saves its place, and Escape puts it back where it started.
- **Zoomed in or a narrow panel** (WCAG 1.4.4, 1.4.10): at 200% zoom, or a panel about 320 px wide or less, a to-do title now takes its own line and wraps instead of shrinking to a few letters; its labels, ref and priority wrap under it, and a long label wraps inside its pill. Details put each field name above its value, the Settings choices and the add box hint wrap instead of being cut off, a board card title wraps in full, and the board tab stacks its columns when two no longer fit. Wide layouts look the same.
- **Contrast** (WCAG 1.4.3, 1.4.11): muted text (refs such as DAN-12, counts, "2 of 9 done", times, done titles, the `#tag` hint) now reads at 4.5:1 or more on the page, cards and hovered rows in both themes (light 2.71:1 to 5.25:1, dark 3.77:1 to 5.14:1 on cards); the In progress glyph holds 3:1, and the Working chip and the error banner read at 4.5:1.
- **Keyboard and screen readers** (WCAG 2.4.3, 2.4.7, 4.1.2): every button, row, card, field and menu item shows a clear focus ring (2px, 3:1 or more in both themes, and in the system highlight colour under Windows High Contrast). Opening a to-do's details or a page moves focus into it, and closing it puts focus back on the row, card or button you came from. The board's details drawer acts as a dialog while open: the board under it cannot be reached, and Esc closes it. Screen readers now hear the highlighted option as the arrow keys move through a menu, and the Priority menu's arrow keys walk its own levels instead of the project list.
- **Dragging a sub-issue** in the nested list keeps its own status: dropped inside its parent's group it no longer takes the parent's status, and it lands among the parent's sub-issues of its own status (or last among them), as Alt+Up and Alt+Down already did. Dropped in any other group, it stays where it is, so a nested sub-issue's status no longer changes by dragging (use its status icon or details). Board cards still change status when dragged to another column.
- **Contrast under Orca themes**: muted text (refs, hints, counts) now sits 2% under Orca's own muted colour instead of 6%, so it reads at 4.5:1 or more on every row in Tokyo Night (was 4.28:1 on the lightest one) and in the other dark themes we check. One Dark's own muted colour is only 4.03:1 on the page, so there the muted text reaches 3.24:1 on the lightest row and stays below that colour. GitHub Dark looks the same.
- **Keyboard** (WCAG 2.1.1, 4.1.2): in a list row, the session chip (agent and workspace) and the parent or sub-issue chip can now be reached with the Tab key and opened with Enter or Space, and a screen reader names them ("Open Claude session in motion, Working"; "Open Subtask, sub-issue of DAN-5"). The session chip is a real button beside the row's title button, not inside it, so the title button is named by the title alone (it used to read out the chip's text too) and Shift+Enter or Ctrl+Enter on the chip opens the session instead of the details. They look and sit the same as before, and a click anywhere else in the title area still opens the details. The session chip (list and board) and the parent or sub-issue chip take a click 24 px high (they are 20 px high on screen), so they are easier to hit and meet the 24 px target size (WCAG 2.5.8).
- **Reading to-do files**: a file that starts with a byte-order mark, or with a blank line before the opening `---`, is read instead of refused.
- **Reading to-do files**: a value on the line after its key, a folded `>` block, a literal `|` block, wrapped quoted text and a list are read as one value.
- **Reading to-do files**: `created:` is kept, and so is the done date, when a file is re-read.
- **Reading to-do files**: the line separator U+2028 inside a key or a list item no longer splits it.
- **Reading to-do files**: a to-do whose parent file is gone no longer keeps a dangling parent.
- **Clearing done to-dos** frees their sub-issues instead of leaving them under a parent that is gone.
- **A to-do added with a long or spaced project name** is cleaned like an update (spaces collapsed) and cut at 60 characters, where an update refuses a longer name.
- **Importing a changed todo.txt** writes only its new tasks; a ticked or re-dated line is not imported again.
- **An address a to-do gave up** when it moved to another project still finds it, in reports and in `todos.get`.
- **A link with a bad `%` escape** no longer breaks every redraw of the panel.
- **A label or project named `constructor` or `__proto__`** no longer crashes, and a project of that name keeps one address prefix instead of a new one on every save.
- **A checklist saved with CRLF line endings** shows its boxes again, and the count matches them.
- **A `- [ ]` inside a fenced block** is no longer counted as a checklist box.
- **A drag** ends after a drop that moves a to-do, instead of sticking to the mouse. A repaint in the middle of a drag (an agent writing to the list, say) no longer refuses the drop.
- **A double-click on a checklist line** edits it and no longer ticks it. A click on the words now ticks after a quarter of a second, so a slower double-click can still tick before it edits; the checkbox itself ticks at once.
- **An open editor** follows an agent's change to the to-do, and sends nothing unless you typed.
- **A top row dropped on a nested row** lands after that parent's sub-issues.
- **Focus stays on the control** after cycling status or priority, removing a tag or a link, or checking a checklist item.
- **`dandori done`** on a step that is already done changes nothing and makes no other step ready.
- **A code fence** follows Markdown's rule: it opens with three or more backticks and no backtick in the text after them, and a line closes it only when it is just backticks, at least as many as opened it. A fenced block that shows another fenced block inside it keeps the rest of the text visible, and the checklist count matches what is drawn. A line such as ` ```x``` ` is a plain line, not a fence. Old text with a four-backtick fence closed by three backticks now stays open to its end.
- **A link** in a description or note no longer takes a closing `)` that belongs to the text around it (`(see https://a.dev/x)`), but keeps one that closes a `(` inside the address (`.../Foo_(bar)`). A `[` in front of a link label no longer joins the label (`[a [b](url)` links only `b`), and a long run of `[` no longer slows the page down. A NUL character in a description is dropped before it is drawn.
- **A note's title** taken from its first line keeps underscores inside words (`snake_case`), and a title cut at 120 characters no longer ends on half an emoji. A note whose title came from the old rule still follows its text when you edit it.
- **The copy button** shows the copy icon again after a failed copy that follows a successful one.
- **To-do files**: a closing `---` followed by spaces closes the front matter; a `#` comment at the start of a line under a key no longer takes the lines below it (a list, a folded title) away from that key; and a `# comment` after a quoted value or a list is ignored. Comments and unknown lines at the start of a line are kept when the file is saved again. A value that only starts with a letter, such as `title: Bug in tab B #3`, is read whole.
- **File names for imported todo.txt tasks** avoid Windows device names (`con`, `nul`, `com1`) and the names Dandori skips (`readme`, `index`, `changelog`, and the like); the file gets `-task` on the end.
- **A folder typed on the Connect page** has `< > : " | ? *` changed to `-` and a Windows device name given `-folder`. A folder already saved is left as it was.
- **A refused quick-add or sub-issue add** puts the typed text back if the box is still empty. A refused colour change, and a refused project rename, put the panel back as it was.
- **Esc during IME composition** in the add box, search, the title and the editor no longer clears or closes them. A right or middle click on the divider no longer starts a drag.
- **`dandori next`** on a task with no steps says so and exits 1; `dandori status` skips waiting steps as `next` does; if `dandori done` ticks a step but cannot make the next one ready, it says so and exits 2.
- **Not fixed (needs a design choice):** the panel and the board tab can overwrite each other's saved view settings; a `## Notes` line typed inside a to-do's notes moves the notes split.
- A project whose name starts with a digit gets a usable address prefix (`P3-1` for `3d`), instead of to-dos that lose their address and never get a file.

## [0.4.2] - 2026-12-08

### Changed

- **Connect a folder** asks for the repo first, then the folder, then the project; the project defaults to the one linked to that repo, or a new one named after it. `projects.folders` takes `repo` alone.
- A file's `status` accepts the same words as `state` (open, closed, in-progress, …).

### Fixed

- Choosing a folder before a project no longer leaves the list on "Scanning…"; a scan ends with folders or an error and Retry.
- Folder suggestions count only the files they read, so a large folder shows its file count instead of conversions nobody checked; documents with only a title or date, and prose folders such as plans or brainstorms, are no longer offered.

## [0.4.1] - 2026-12-07

### Added

- **Import todo.txt**: a `todo.txt` (and `done.txt`) in a connected folder or at the repo root shows under its project in Manage projects; **Import** writes one to-do file per task and leaves the original. Request: `projects.importTodoTxt`.
- `.kansoignore` in a connected folder lists files Dandori does not read.
- **Connect a folder** page: pick a project, its repo and a folder. Open it from the folder button in the header, **Connect folder** in Settings › Projects, a project's ⋯ › Folder, or an empty project.
- **Let an agent set it up**: an agent finds existing to-do lists in the repo and writes one file per task. Request: `projects.setup`.
- Details of a to-do in a connected project show its **File** with **Open**. Request: `todos.openFile`.
- Guide: a **To-dos as files** section.
- Settings › **Theme**, for narrow panels where the header hides its theme button.

### Changed

- A file without front matter that holds several tasks is listed for conversion instead of read as one to-do.
- Folder suggestions count only files with front matter, or files in folders named like todos or tasks; a docs folder is no longer offered.
- Connecting a folder never rewrites the files already in it; a file changes only when you edit its to-do in Dandori.
- The conversion and setup briefs find checklist files, skip prose and design notes, keep titles to the task's first sentence, and leave every other file as it is.

### Fixed

- **Send to agent** and **Send to session** no longer fail on long text; it arrives as one paste.

## [0.4.0] - 2026-12-07

### Added

- **Sub-issues**: a to-do can sit under another, one level deep. Type `^WEB-12` in quick add to add one; it starts with its parent's project and labels.
- A parent shows its sub-issue progress (`2/3`) on rows and cards; a sub-issue shows `↳ WEB-12`. Details list a to-do's sub-issues with an inline "Add sub-issue", and a sub-issue's Parent row opens or detaches its parent.
- "Make sub-issue of…" in details, dragging a to-do onto another, or turning a checklist item into a sub-issue.
- Settings › Sub-issues: keep them in their status, or list them under their parent.
- Hand-offs name a sub-issue's parent, and list a parent's sub-issues with their status.
- Requests: `todos.add` and `todos.update` take `parent` (an id or address; `null` clears it); `todos.get` returns `parent` and `children`. Removing a parent keeps its sub-issues.
- File storage writes `parent: WEB-12` on sub-issues and reads it back on Refresh.
- **Connect folder**: a project's `⋯` › Folder in Manage projects connects it to a folder in its repo, syncing both ways. Dandori suggests folders that hold to-dos, with what each holds; **Other folder…** takes any path. Disconnecting deletes nothing.
- **Convert with agent**: files Dandori cannot read are listed under their project with the reason; **Send to agent** or **Copy brief** hands an agent the job of converting them. Refresh shows what is left.
- Lenient reading: a file without front matter reads its title from the first heading or its name, and common keys such as `state`, `tags` and `url` are understood.
- Requests: `projects.folders`, `projects.connect`, `projects.disconnect`, `projects.convert`; `todos.refresh` takes `project`.

### Changed

- Settings › Storage is replaced by a folder per project. Projects that used `files` are connected to `.kanso/todos` automatically, with no file rewritten.
- Files in a connected folder keep their names; only to-dos created in Dandori are named `<ADDRESS>.md`.
- Front-matter keys Dandori does not know survive its writes, and a file it cannot read is never overwritten.
- The header's Refresh shows only when a project is connected to a folder.

### Fixed

- The panel escapes every value it puts into HTML, statuses, priorities and colours included, closing two code-scanning alerts.

## [0.3.0] - 2026-12-06

### Added

- A **Guide** page behind the **?** in the header, or in Settings: the basics, quick add, keys and gestures, working with agents, good practice, and instructions to copy into AGENTS.md or CLAUDE.md. It opens once by itself on a fresh install.

## [0.2.2] - 2026-12-04

### Changed

- New cover and README images: the sidebar panels front and centre, in light and dark.

## [0.2.1] - 2026-12-03

### Added

- An icon: three stones, settled, on a black tile.
- **Open large**: the expand button in the panel's header opens Dandori in a tab, with the list or the board.
- Request `board.open`.

### Fixed

- Long rows no longer scroll the sidebar sideways: titles end in "…" on one line, the address and priority always show, and links, labels and other details give way on a narrow list.
- Long labels, links, project names and code in the details, notes and board cards wrap or end in "…" instead of widening the panel.

### Changed

- A repo on this computer shows as its folder name, with the full path on hover.
- The focus menu leaves out repos that only finished to-dos link to, unless a project links the repo or it is in focus.
- The focus menu shows more before it scrolls.

## [0.2.0] - 2026-12-03

### Added

- **Manage projects**, from the bottom of the focus menu or Settings: rename a project (its addresses stay), change its colour, link it to a repo, or delete it (its to-dos move to No project and keep their addresses).
- Projects can exist without to-dos; they show in the focus menu and the Project field's suggestions.
- A project's linked repo decides where its `.kanso/todos` files go, and focusing on that repo shows its to-dos.
- A **Settings** page behind the gear in the header: Notes pane, Storage and Projects, in step with Orca's Settings.
- Requests `projects.list`, `projects.add`, `projects.update` and `projects.remove`.

## [0.1.0] - 2026-12-03

### Added

- To-dos with five statuses (Backlog, Ready, In progress, In review, Done), drag to move or reorder.
- List and board in the right sidebar, and the board in its own tab; open count in the status bar.
- Projects, labels with colours, priority, markdown descriptions and notes with checklists, search.
- Quick add: `#label`, `!priority`, `+project` and links in one line.
- Links to repos, issues and PRs; focus on one project, repo or workspace; progress bar.
- Per-project addresses such as `WEB-12` on rows, cards and the details (a click copies it), read with `todos.get`.
- Agent sessions: start, claim, link, open or resume, with live state and automatic status.
- Send a to-do to an agent already running in an Orca terminal as one paste, or copy it for an agent.
- Notes pane: temporary markdown notes and `.md` files, with copy, delete and Undo.
- Back and forward with swipes, Cmd+[ / Cmd+] and the mouse's buttons.
- Created, updated and completed dates.
- Optional file storage in `<repo>/.kanso/todos/*.md`, with a Refresh button and **Reload to-dos from files**.
- Settings: **Notes pane** and **Storage**.
- Requests for agents and scripts through `orca plugin dev request`.
