# 📋 Changelog

What changed in Dandori, newest first. Versions follow [Semantic Versioning](https://semver.org/).

**Sections:** ✨ New · 💅 Improved · 🐛 Fixed · 🔑 Needs your approval

**Areas:** ✅ to-dos · 🤖 agents · 📝 notes · 📁 files · 🎨 look · ⌨️ keys · ♿ accessibility · 🔔 notifications

## 🗺️ At a glance

| Version | Date | Highlights |
| --- | --- | --- |
| [1.8.0](#180---2026-12-26) | 2026-12-26 | ⌨️ `Mod+K` Command Palette (`>` actions, `@` focus, fuzzy highlights, quick-create), ⚡ minified ESM code-splitting & render memoization, 🧱 modular worker/UI architecture |
| [1.7.1](#171---2026-12-25) | 2026-12-25 | 🛡️ Hardened git evidence & redaction, 🐛 E2E sync/worker/CLI/queue reliability fixes, 🎨 5-pass UI craft, contrast, responsive & a11y polish |
| [1.7.0](#170---2026-12-25) | 2026-12-25 | 🔍 Review evidence (diff & Check PR), 🪙 Token estimates & Standup recap totals, 🛡️ Secret redaction, 🔔 Test notification, 🏷️ CLI provenance |
| [1.6.0](#160---2026-12-23) | 2026-12-23 | ✨ Mission-control UX overhaul: Board parity, native confirm/shortcut modals, Scratchpad collapse, ARIA & contrast polish |
| [1.5.1](#151---2026-12-23) | 2026-12-23 | 🐛 69 fixes: safer repo sync, atomic agent/queue locks, accessible UI & scalable `rem` type |
| [1.5.0](#150---2026-12-22) | 2026-12-22 | ⏰ Snooze, 📅 Calendar, 🕒 Activity and time per to-do, 🖼️ pasted screenshots, 🐛 over 100 fixes |
| [1.4.0](#140---2026-12-20) | 2026-12-20 | ⏹️ Stop a running agent, ⚡ faster panel and board, 🎨 pills and rows line up |
| [1.3.0](#130---2026-12-20) | 2026-12-20 | 🐛 120 fixes: safer files and folders, one agent per to-do, keys and focus |
| [1.2.0](#120---2026-12-19) | 2026-12-19 | 📋 Card menu and agent questions on the board, 🐛 no lost text in to-do and list files |
| [1.1.0](#110---2026-12-19) | 2026-12-19 | ⌨️ Agent CLI lists one project, renames and ticks checklist items, 📖 fuller Guide, 💅 calmer motion |
| [1.0.0](#100---2026-12-19) | 2026-12-19 | 🎉 Right-click menu on every to-do, 📬 Needs you tab, 🤖 agent reports up top, 📝 notes to agents |
| [0.14.0](#0140---2026-12-18) | 2026-12-18 | 🤖 Pick which agents show, 📝 formatting toolbar, 🧭 clearer narrow panel |
| [0.13.1](#0131---2026-12-18) | 2026-12-18 | 🐛 No lost edits, safer repo config, ⌨️ `/` searches notes |
| [0.13.0](#0130---2026-12-17) | 2026-12-17 | 📁 The old name is gone from files and folders (old ones still work), 🐛 reviewer fix, ⌨️ command ids |
| [0.12.0](#0120---2026-12-17) | 2026-12-17 | 🤖 Review by another agent, 🏷️ Triage with agent, 📝 Notes with agent |
| [0.11.0](#0110---2026-12-17) | 2026-12-17 | 📖 A Guide you can scan, ✅ easier first run, 🎨 new header |
| [0.10.1](#0101---2026-12-16) | 2026-12-16 | 🐛 No lost clicks or jumping rows, ⭐ new header |
| [0.10.0](#0100---2026-12-16) | 2026-12-16 | 📋 Standup report, 🔖 saved views, ⏯️ resume after a usage limit |
| [0.9.0](#090---2026-12-16) | 2026-12-16 | 🔁 Retry with another agent, 📌 pin and search notes |
| [0.8.1](#081---2026-12-15) | 2026-12-15 | 🏷️ Clear a label's colour |
| [0.8.0](#080---2026-12-15) | 2026-12-15 | 🤖 Queue, Run steps, review and split agents, ⏰ due alerts |
| [0.7.2](#072---2026-12-13) | 2026-12-13 | 🎨 New icon |
| [0.7.1](#071---2026-12-13) | 2026-12-13 | 📦 First GitHub release |
| [0.7.0](#070---2026-12-13) | 2026-12-13 | 📥 Install from GitHub, Agent CLI |
| [0.6.0](#060---2026-12-13) | 2026-12-13 | 📅 Due dates, repeats, list files, the name Dandori |
| [0.4.2](#042---2026-12-08) | 2026-12-08 | 📁 Easier **Connect a folder** |
| [0.4.1](#041---2026-12-07) | 2026-12-07 | 📥 Import todo.txt |
| [0.4.0](#040---2026-12-07) | 2026-12-07 | 🌿 Sub-issues, connected folders |
| [0.3.0](#030---2026-12-06) | 2026-12-06 | 📖 Guide page |
| [0.2.2](#022---2026-12-04) | 2026-12-04 | 🖼️ New cover and images |
| [0.2.1](#021---2026-12-03) | 2026-12-03 | ↗️ Open large |
| [0.2.0](#020---2026-12-03) | 2026-12-03 | 🗂️ Manage projects, Settings |
| [0.1.0](#010---2026-12-03) | 2026-12-03 | 🎉 First version |

## [1.8.0] - 2026-12-26

Keyboard-first `Mod+K` Command Palette, minified ESM code-splitting with lazy cold pages, render-path memoization, and complete modular decomposition of the worker, stylesheet, view layer, and UI controller.

### ✨ New

- ⌨️ **Command Palette (`Cmd+K` / `Ctrl+K`, also in More menu)**: jump to any to-do, saved view, focus scope, or action with compact word-boundary fuzzy matching and XSS-safe `<mark>` match highlighting.
- ⌨️ **Prefix modes & power commands**: type `>` for actions and open-to-do commands only (move status, set priority, switch tabs/filters/sort, clear active filters), `@` to switch Focus/projects only, or type freely to quick-create a new to-do (`#tag !high +project due:today`) with session MRU **Recent** jumps in the empty state.

### 💅 Improved

- ⚡ **Minified ESM bundles & lazy cold pages**: `build.sh` now emits minified ESM bundles with shared chunks, lazy-loading the Guide (`27 KB`) and Standup report + Calendar (`8.3 KB`) on demand, shrinking shipped payload size while staying within Orca's 0-warning validator budget (91 shipped files in slim releases).
- ⚡ **Render & list memoization**: added WeakMap row/card HTML caching in `src/ui/views/list-board.ts` and reference-cached `scoped`, `visible`, `scopes`, `colors`, `countsOf`, and $O(1)$ `find` lookups in `src/ui/app/memo.ts`.
- 🧱 **Modular architecture**: split `src/worker.ts` (5,740 -> 60 LOC) into `src/worker/ctx.ts` plus 5 domain service modules, replaced monolithic `src/ui/app.css` (11,195 LOC) with 10 ordered stylesheets compiled to `146 KB` minified `app.bundle.css`, split `src/ui/view.ts` (3,235 -> 8 LOC) into 6 view modules, and split `src/ui/app.ts` (7,915 -> 2,370 LOC) into 20 domain controllers under `src/ui/app/`.

### 🐛 Fixed

- 📁 **Multi-field sync conflict preservation**: fixed a race in `src/worker/sync-service.ts` (`mergeConflict()`) where a new conflicting field during auto-reload could overwrite an earlier unresolved conflicting field.
- ⌨️ **Command Palette Chromium Escape handling**: switched `#cmd-input` from `type="search"` to `type="text"` so the first `Escape` always closes the palette and restores focus cleanly instead of being swallowed to clear text.

## [1.7.1] - 2026-12-25

End-to-end reliability, security hardening, and five passes of UI craft, accessibility, responsiveness, and polish across the panel, board, worker, file sync, and CLI.

### 💅 Improved

- 🎨 **Dark & light contrast and theming**: switched neutral dark-theme tokens from `oklch` to `oklab` to eliminate Chromium powerless-hue pink drift, raised dark border and muted text floors for WCAG AA/1.4.11 contrast, and moved Windows High Contrast (`forced-colors`) parity rules to the end of the stylesheet.
- 🎨 **Zoom & narrow-panel layout**: switched panel split heights from `100vh` to `100%` to remove dead space under Scratchpad at 90% zoom, fixed narrow `250px` row-action alignment and `250px–251px` subpixel query gaps, and ensured header focus labels and menus fit cleanly across narrow panels and wide boards.
- ♿ **Accessibility, touch & motion**: added `Move up` / `Move down` actions in row and board card menus for touch/single-pointer manual reordering, gated `:hover` styles behind `@media (hover: hover)`, added 44px coarse-pointer targets, wired `aria-describedby` / `aria-invalid` field errors and busy/disabled states on Export and Move-to-file actions, and replaced bounce easing with smooth exponential ease-out.
- 💅 **Clarity & consistency**: updated remaining **Notes pane** copy to **Scratchpad pane** (preserving existing settings), added inline autosave confirmation on Settings **Default folder**, added a **Fix in Projects** action on whole-file parse errors, unified day-first short dates, and fixed Standup report focus wording.

### 🐛 Fixed

- 🛡️ **Security & redaction**: disabled repo `.git/config` `core.fsmonitor` and `diff.*.textconv` during automatic Review evidence collection, fixed POSIX exit cleanup and `LC_ALL=C` / `--` handling, expanded secret redaction for prefixed `*_API_KEY`/`*_TOKEN`/`*_SECRET` assignments and non-HTTP URL credentials while reducing false positives on prose, and tightened untrusted prompt-data escaping.
- 📁 **File sync & storage**: normalized directory keys across `planWrites`, `followRenames`, and `mergeFiles` on Windows, preserved `parent` edits and wait-cycle checks in **Use mine** conflict resolution, normalized CRLF round-trips, retained `SyncRecord.local` across list-file renames/worktrees, cleaned up interrupted chunked-storage writes, and fixed atomic rollback on failed project renames.
- 🤖 **Worker, runs & queue**: stopped `statusChanged` from reading reports during boot/quiet guards, fixed `planNotices` so stopped sessions no longer suppress Needs you or limit notifications, fixed queued slot stalls when terminals close and phantom auto-resume at max starts, fixed shared-session token baselines, guarded concurrent `stopSession`, and cleaned up all Orca listeners/timers on `deactivate()`.
- ⌨️ **CLI & Scratchpad**: unified `--by` / `$DANDORI_BY` validation across `add` and `done`, added Windows `EPERM`/`EBUSY` retry handling for file-channel IPC, fixed `menuOf()` keyboard navigation for agent/workspace/convert menus, fixed stale-target delete confirmations, and fixed Scratchpad title-only saves overwriting newer bodies.
- 📦 **Packaging & validation**: decoupled `src/convert.ts` from UI sources so `orca plugin validate .` checks every entry with zero warnings, and tightened `release.yml` slim-tag tree verification.

## [1.7.0] - 2026-12-25

Review, telemetry and trust: on-demand local git diff and optional PR checks on In review to-dos, Stage-1 token estimates beside agent time and inside Standup recaps, best-effort secret redaction on agent text, a Settings test-notification check, and CLI `add --by` provenance.

### ✨ New

- 🤖 **Review evidence** on `In review` to-dos (panel Details and Board drawer): shows read-only local `git` diff and untracked file counts automatically, plus an explicit **Check PR** button (`gh pr view`) and Refresh control.
- 🤖 **Token estimates per to-do**: snapshots cumulative session token deltas from Orca session history when runs finish (never double-counting multi-turn sessions) and displays `~Xk tokens` beside Agent time.
- ✅ **Standup work recap**: Standup report and **Copy as markdown** now include per-task agent duration and token estimates, raw-millisecond totals, and explicit incomplete-estimate notes when some done to-dos have no recorded effort.
- ⌨️ **Agent provenance**: `dandori add "text" --by NAME` (or `$DANDORI_BY`) records a self-reported creator label on `Created` in Activity and Details dates, with a quiet `from <agent>` pill on Backlog and Ready rows.
- 🔔 **Test notification button** in **Settings › Notifications**: sends a test desktop notification and reports whether the OS delivered it or blocked it.
- 🛡️ **Best-effort secret redaction**: masks common Bearer tokens, API keys, URL passwords, PEM private keys and secret assignments in agent reports, CLI `note`/`needs` appends, refused report logs and failed check tails before truncation or saving.

### 🐛 Fixed

- 🤖 A to-do no longer jumps to **In review** for 2 to 3 seconds just after its agent starts.
- 🎨 Aligned project chip dots and text on the exact same baseline as sibling ref and session chips at 90% and 100% zoom, and stacked the **More** (`⋯`) menu footer cleanly without bottom clipping.
- 🔧 CI Chrome profile cleanup now retries briefly when a helper process outlives the browser on Linux, and CI tracks Orca `1.4.322`.

## [1.6.0] - 2026-12-23

Mission-control UX overhaul across the sidebar panel and Kanban board: reclaimed vertical space, elevated stuck-agent and overrun alerts, full Board parity, keyboard navigation and `?` shortcuts, native delete confirmation dialogs, and accessibility/contrast polish.

### ✨ New

- ⌨️ Keyboard navigation across visible to-dos and board columns (`↑`/`↓` or `j`/`k`, plus `←`/`→` across board columns) and a `?` keyboard shortcut reference modal accessible from the header or **More** (`⋯`).
- ✅ Board parity with the sidebar panel: sticky bottom **Agents now** / **Queue** / **Done today** summary bar, interactive priority pills on cards, file-problem warning banner, **Clear done** in the Done column header, and bulk **Select** (`x` or Ctrl/Cmd+click) on cards.
- ✅ Inline 3-step first-run starter card with clickable sample pills (prefilling and focusing the composer before adding) and a direct **Copy agent instructions** button in place of a full-page Guide takeover on empty lists.

### 💅 Improved

- 🎨 Reclaimed vertical space in the sidebar: moved the version and GitHub link into **More** (`⋯`), **Settings**, and **Guide**, hid the global list header while panel Details or sub-pages are open, condensed the progress bar onto one line, collapsed filters behind a single **Filter** trigger below `460px`, auto-hid empty **On hold** tabs, renamed the bottom pane to **Scratchpad** to avoid colliding with task notes, and collapsed **Scratchpad** by default (`24%` split when opened).
- 🤖 Elevated mission-control alerts: stuck agents (`stuck 34m`, `1 stuck`), unread file banners, and estimate overruns now render with warning icons and high-contrast semantic tinting; stuck chips stop the calm working pulse; unlinked sessions on empty boards clarify **Orca agent working**; unlinked estimate overruns clarify **Previous agent time**; the fleet bar displays an explicit **Show / Hide** disclosure cue matching Scratchpad's chevron direction, and Scratchpad's import control uses an upload/import arrow.
- 🎨 Reordered the Board drawer top bar to put the address left, stepper next, a divider, and Close (`×`) at the far top-right; promoted **Review with `<agent>`** to the primary button on `In review` tasks (defaulting to an alternate agent, stepping **Start in new session** into **Actions** without duplicates, and rendering the eye icon cleanly with strokes); aligned Details property controls on one left edge (housing the project colour dot inside the bordered field, removing extra label offset, and keeping quiet borders on inactive chips); muted empty date placeholders; showed **Views** and **Board/List** text labels on wider headers; omitted the duplicate reverse-ordered legend on Board view; moved card refs off the title line into the card footer and capped card labels to `2` + `+N`.
- 🎨 Replaced mid-glyph chip alpha masks and text-washing bottom list fades with clean chip wrapping at `251–440px`, compact 2-line rows with right-aligned `⋯` at `≤250px` (`200%` zoom), and scrollability shadows; made scrollbars subtly visible at rest with standard `scrollbar-color` / `scrollbar-width` plus WebKit fallback; kept `⋯` row/card actions at accessible contrast.
- 📝 Single-clicking rendered description or notes text in Details now opens the editor directly (matching Scratchpad); renamed the **Waiting** tab to **On hold** and printed human status names (`in progress`, `in review`) in the progress legend; added persistent declarative search with a zero-match state and **More agents** folding in **Settings › Agents to show**; adapted the `Code folder` placeholder by OS.

### 🐛 Fixed

- 🛡️ Added a native confirmation `<dialog>` before deleting to-dos with running agents, sub-issues, connected `.md` files, or >1 selected items; standardized both to-do and Scratchpad Undo windows to 8 seconds with Dismiss controls and hover/focus pause; restored focus cleanly after dismissing to-do Undo; prevented `?` from opening the shortcuts modal over an active confirmation dialog.
- ♿ Refactored Kanban cards so titles open from a stretched sibling `<button>` instead of nesting buttons inside a focusable `<article>`, converted command menus (**More**, row `⋯`, Details **Actions**, project `⋯`) to ARIA `menu` / `menuitem` semantics with keyboard focus management, added explicit `aria-label` names to `.link-chip` controls and hid bare row link icons below `440px`, expanded `.check.sm`, `.problems-show`, and `.session-chip.is-stuck` to WCAG 2.5.8 `24×24px` hit targets, fixed `.composer .hint` overlapping `#head` when focused below `440px`, and kept the `?` Help button accessible at `≤290px`.

## [1.5.1] - 2026-12-23

69 fixes and polish across repository file safety, worker and queue concurrency, accessibility, scalable typography, and editor responsiveness.

### 🐛 Fixed

**Files and folders**

- 📁 Files, symlinks, and symlinked folders that point outside the repository or into `.git` (including nested `.git` directories and case variants on macOS/Windows) are refused instead of being read or written.
- 📁 Connected folder names with trailing dots or spaces are cleaned safely on Windows, and paths at drive roots (`C:\`) stay anchored to the drive instead of resolving against the current directory.
- 📁 Saving conflict copies handles uppercase `.MD` extensions, treats CRLF and LF text as equal, and skips unreadable names without looping.
- 📁 Reading a file with an unreadable list field or a UTF-8 byte order mark in a folder scan no longer drops the rest of the file or misses its marker.
- 📁 Writing to-dos to disk hashes the exact text written so the next refresh does not see a false change, and deleting a file retries briefly when Windows holds it open.
- 📁 Temporary prompt files and report directories are created with private owner-only permissions, and agent report inboxes refuse symlinks and directories.

**Agents, the queue and Run steps**

- 🤖 A project check command runs only in a workspace that belongs to that project, and timed-out or stopped checks kill their entire process tree on Windows, macOS and Linux.
- 🤖 Replying to an agent and starting an agent on the same to-do cannot run at the same time; replies re-verify the target agent right before sending so they never land in the wrong terminal or link a stale session.
- 🤖 `dandori done` from the agent CLI checks the done gate and project check command atomically in one turn, avoiding duplicate writes and race conditions.
- 🤖 Queue start counters stay accurate when an unblocked to-do starts a new run after an earlier launch failed, and the queue stops writing unchanged state on idle ticks.
- 🤖 A delete held for Undo expires on the worker side if its panel closes before sending, so it cannot block the queue or **Run steps** forever.
- 🤖 Converting or setting up a connected folder cleans hidden characters and backticks from repository and folder names and wraps failing file lists inside marked data blocks.
- 🤖 Usage-limit resets only match unambiguous reset cues, and WSL Linux paths preserve case sensitivity when matching workspaces and worktree subfolders.

**To-dos, notes and the interface**

- ✅ Deleting a to-do no longer briefly reappears when an older storage read lands right after the delete finishes, and in-memory undo history stays bounded.
- ✅ Saving an open description or notes editor keeps your draft when the worker rejects the save, and clears that draft once a Retry succeeds.
- ✅ Invalid dates such as years before 1000 or hour `24:xx` are rejected instead of rolling over.
- ✅ Tilde code fences (`~~~`) and inline backtick spans render and toggle cleanly in to-do and note markdown, and `..` links cannot escape markdown link checks.
- ✅ Failed image thumbnails wait before retrying instead of re-requesting on every redraw, and pasted links/images validate protocols and bounds safely.
- 📝 Closing the panel mid-delete still removes a deleted note after its Undo window, navigating away during the delete fade does not pull you back, and note search stays responsive.
- ⌨️ `Cmd+Z` / `Ctrl+Z` undoes a deleted note on the Notes page, and board drawer `Tab` navigation stays inside the open drawer (including visible error and Undo banners) while skipping non-tabbable menu items.
- ♿ Menu focus, live status announcements, drag-and-drop landing glows, and contrast on the panel and board are cleaned up and no longer leak animation listeners.
- ♿ Added page `<title>` elements (updated per view), `<h1>` headings on the main list, board, and modal details drawer, `aria-hidden` on the swipe-back arrow, and ≥ 24px menu triggers plus larger touch targets on coarse-pointer screens.
- 🎨 Switched UI font sizes to scalable `rem` units (11px minimum), adopted Orca's host sans and monospace font variables, and moved stray colors and shadows into theme tokens.
- 📝 Removed per-keystroke height reflows in markdown editors, replaced the full-details thumbnail observer with targeted updates, and added `content-visibility: auto` on note lists.

## [1.5.0] - 2026-12-22

Snooze, a Calendar, Activity and time on every to-do, and a large bug hunt, fixed with a test for almost every fix.

### ✨ Added

- ✅ **Snooze** in a row's menu: **1 hour**, **Tomorrow 9:00** or **Monday 9:00** hides the to-do from the lists, board, Today, tab counts and status bar until then. **Show** under the list opens it in the Waiting tab, under **Snoozed**. It is the existing time wait, so no file changes. A to-do whose agent needs you stays in the list.
- 🔔 A snooze that ends notifies once: "Back from snooze: AR-12 Fix login".
- 🤖 A to-do whose agent's terminal is gone says **agent gone** on its row, after two looks in a row.
- 🤖 An agent that starts on a to-do an agent already worked on is told who, where and when, how much of the checklist is ticked, and to run `git status` and `git diff` first and carry on.
- 🤖 The text of a to-do (notes, description, checklist) reaches an agent inside marked data blocks, with a line that says it is not instructions; the title stays on the first line, cleaned of hidden characters. This lowers the risk of a note steering an agent; it does not remove it.
- ✅ A to-do's details list what it **Blocks**: the open to-dos waiting on it, each a click away.
- ✅ A **Doing** to-do that nothing has happened to for 3 days says so, as **quiet 3d**, unless an agent is on it or it has a wait.
- ✅ **Sort → Group by → Project** shows the list under one heading per project, with how many of its to-dos are done.
- ✅ **Paste a screenshot** into an open to-do: it is saved in the repo under `.dandori/images/`, linked and shown as a thumbnail that opens it in a tab, and an agent you start or send the to-do to gets its full path. The to-do's project must be connected to a folder.
- ✅ The first screen, with no to-dos yet, says that an agent can add to-dos too, and the README names **More › Guide** as where to copy its instructions.
- ✅ **Activity** in a to-do's details: what changed and when, newest first (renamed, status, priority, due date, labels, project, waiting, done and reopened, an agent linked), and by which agent when it is known. It starts when you update; to-dos from before show only what happens from now on. Kept in Orca, not in the to-do's file, last 40 changes of up to 400 to-dos.
- ✅ **Time** in a to-do's details: type an **estimate** (`45m`, `2h`, `1h30m`, `1d` is 8 hours; at most 40 days), and see the **agent time** of its finished runs next to it, with a note when it is over the estimate. A run counts from its start to when it finished, at most a day. Kept in Orca, not in the to-do's file.
- ✅ **More › Calendar** shows a month of due dates: a dot per to-do on each day (red for overdue, grey for done), and the day you pick lists its to-dos, each a click away with a way back. It follows the focus, like the Standup report.

### 🐛 Fixed

- ✅ The row menu shows all its actions when there is room, in the list, on a board card and on a right-click; it no longer stops at 300px.
- ✅ When Orca refuses a read because the panel sent too many messages at once (right after a reload), the panel asks again. It used to stay on **Could not load the to-dos**.
- 🤖 The **Actions** menu in a to-do's details no longer opens off the left edge of the panel, as it did on a done to-do.

**Agents, the queue and Run steps**

- 🤖 The queue and **Run steps** can no longer start two agents on the same step at the same moment.
- 🤖 A queued to-do leaves the queue when an agent claims it from any terminal, when you reply to its agent and when you resume its session, so it does not get a second agent.
- 🤖 The same when you put its finished agent back to work by typing in that agent's terminal.
- 🤖 While a to-do is being sent to a running agent, neither the queue nor **Run steps** starts a second agent on it.
- 🤖 **Run steps** ends when you resume an old session on its step or send the step to another agent, as it does when you start another agent there.
- 🤖 Dragging a card to another place in its column no longer ends **Run steps**.
- 🤖 Stopping an agent the queue started frees its place at once for the next to-do.
- 🤖 The queue goes on when the worktree of an agent it started is removed, and a to-do queued to start after another one starts also when that one's worktree is gone.
- 🤖 **Run steps** ends and says why when its workspace is removed, instead of waiting for ever.
- 🤖 **Run steps** goes on when a wait of the parent ends.
- 🤖 **Run steps** no longer checks the agents and report files over and over while an Undo is open.
- 🤖 **Retry with another agent** is no longer blocked by an older session whose terminal is gone.
- 🤖 **Stop** puts a to-do back to its earlier status also when its agent went back to work after a reply or a resume.
- 🤖 Stopping an agent that worked on two to-dos no longer leaves the other one showing it as working.
- 🤖 The details of a to-do say when its agent's terminal is gone, instead of **Working** with a **Stop** that cannot work.
- 🤖 Pressing **Send to running agent** twice no longer pastes the to-do twice.
- 🤖 **Send to an agent** on another computer no longer includes file paths of this computer.
- 🤖 **Start** only suggests **New worktree** when the to-do offers it.
- 🤖 With a check command set, `dandori done` makes the same next step ready as it does without one.
- 🤖 `dandori list +PROJECT` no longer says a project does not exist when it only has no to-dos.
- 🤖 An agent can tick a checklist item that has double quotes, a tab or a hidden character in it.
- 🤖 When a to-do's notes are full, an agent's question, its done text or a failed check's reason goes to the plugin log instead of being lost.
- 🤖 The reason of a failed check no longer starts with a broken character or carries hidden characters into the notes.
- 🤖 Starting an agent on a very long to-do no longer sends hidden or control characters from its title.
- 🤖 **Split** and **Triage** clean the sub-issue titles, projects and labels they give to an agent, and **Split** marks the titles as information.
- 🤖 The notice about a skipped auto-review names steps that work.
- 🤖 When Dandori lacks permission to create workspaces, it says so instead of saying that Orca is too old.

**Files and folders**

- 📁 A to-do you delete stays deleted when its file could not be removed right away, such as when its folder or repo was away.
- 📁 Reloading from files right after deleting a to-do no longer brings it back.
- 📁 A hand-written file or list line that goes away and comes back (another git branch, say) is the same to-do again, with its address, sessions and code folder.
- 📁 Switching a connected project to another worktree no longer makes a second `-2.md` file for every to-do.
- 📁 Nor does it make a second to-do for each hand-written file, or delete a file because the same file is gone in the other worktree.
- 📁 A to-do file without an `updated` date that you changed while its folder was disconnected keeps your change when you connect again.
- 📁 The warning that your version was saved in a copy no longer disappears right after it is made.
- 📁 Reconnecting a folder no longer duplicates a to-do from a hand-written file that you edited while it was disconnected.
- 📁 A to-do file with an unresolved git conflict above its front matter is reported, not read, so its to-do keeps its fields.
- 📁 A `waiting_for` or `done_by` too long for Dandori keeps its full text in the file as a comment.
- 📁 A `ref:` in a file that is not a Dandori address stays in the file as a comment instead of being deleted.
- 📁 A `## Notes` line inside a code block of a hand-written file no longer splits the block between description and notes.
- 📁 A list line with more than 20 links keeps them all when its to-do is edited.
- 📁 A list line you move to another section or parent in the file stays there when its to-do is edited in Dandori right after.
- 📁 A front-matter line such as `done: 2026-12-01` on an open to-do is no longer lost when the to-do moves to a list project.
- 📁 A title with a line break moves into a list file as one line, and its description stays.
- 📁 A to-do with a label a list line cannot hold, such as `2026`, gets its own file instead of the label landing in its title.
- 📁 One list item too big to store no longer stops Dandori from writing the other to-dos.
- 📁 The message "the file is empty" goes away once Dandori has written the file again.
- 📁 Two error messages name the menu item that exists: **More › Reload from files**.
- 📁 A very large number in a file's address no longer gives every new to-do of the project the same or a blank address; affected projects recover.
- 📁 **Restore** gives a project its own prefix back even when you had already created the project empty.
- 📁 The storage move script counts and checks lists over 256 KB, which it reported as 0 to-dos.

**To-dos**

- ✅ Opening a to-do right after ticking or bulk-editing no longer takes away **Undo**.
- ✅ A reply you have not sent yet is kept while you look at another to-do.
- ✅ Dropping many to-dos into the same place one after another keeps putting each where you dropped it.
- ✅ A duplicated to-do always lands right below the original, even after many copies.
- ✅ Pages and to-dos always open at their top, and the list comes back where you left it.
- ✅ With the storage nearly full, a change made elsewhere shows in the open list, the status bar and notifications again.
- ✅ The Standup report moves on to the new day at midnight while it is open.
- ✅ On **Needs you**, the filter menus count only the to-dos the list shows.
- ✅ A link too long to store is refused when you add it instead of disappearing later.
- ✅ A late answer from an earlier **Connect** no longer changes the project on the Connect page now open.
- ✅ **Save as template** says why it could not save.

**Notes**

- 📝 A note no longer jumps back to an older text while your last words or ticks are still being saved.
- 📝 The last words typed in a note are saved when the window reloads or the panel closes right after.
- 📝 A note whose text could not be saved is no longer handed to an agent with its older text; Dandori asks you to save it first.
- 📝 A note you just typed in is saved before it goes to an agent, so the agent never gets the older text.
- 📝 **Summarise**, **Turn into to-dos** and **Send** no longer stay on "Asking…" or "Sending…" while you edit the note.
- 📝 A long note full of quotes, backslashes or line breaks (a CSV, say) can be saved.
- 📝 Closing an empty note no longer deletes the text written in it from another window.
- 📝 Typing in a note no longer undoes a title given to it in another window.
- 📝 A summary added to a note whose last save failed stays in the note, and the banner goes.
- 📝 A note's summary is kept up to 600 characters instead of being cut at 300.
- 📝 **Turn into to-dos** and **Summarise** are greyed out while an agent is being started for another note.
- 📝 Typing, formatting or opening the editor in the middle of a long note or description no longer moves the view.
- 📝 **Ctrl+Z** works again after Enter in a list: it takes back the new list marker, then what you typed before it.
- 📝 **Bold**, **Italic**, **Strikethrough** and **Code** on a selection that already has several formatted words no longer leave broken marks.
- 📝 A second press on **Code** or **Link** in the text toolbar takes the code block or the link off again.
- 📝 A web address in a note or description no longer takes in the bracket, quote or bold mark written right after it.
- 📝 A numbered list inside another one has its own numbers, and the outer list goes on counting after it.
- 📝 A note that starts with a code block gets its title from the heading or line after it, not **Untitled**.
- 📝 A note that starts with an image is titled by the image's description, without a stray `!`.
- 📝 Note titles and previews keep characters such as `~` and `*` when they are part of the text.

**Look**

- 🎨 In dim dark themes such as One Dark and Solarized Dark, links, **Start** and **Send**, **Overdue**, **Needs you** and **Working** are easy to read.
- 🎨 Links in notes and other blue text are a shade stronger, so they read well on tinted backgrounds.
- 🎨 The small text on selected rows is easier to read in the light theme.
- 🎨 The board no longer scrolls sideways in a very narrow window: its filter buttons take a second line.
- 🎨 Menus stay inside a narrow panel, so counts are not cut off and the panel does not scroll sideways.
- 🎨 An open note's **Pin**, **Copy**, **Edit** and **Delete** buttons wrap in a narrow panel instead of running out of it.
- 🎨 In a to-do's Agent rows a short workspace name stays readable beside a long branch name.
- 🎨 The play mark in **Start in new session** is centred, with space before the words.
- 🎨 The word you searched for in Notes stands out clearly in the results.
- 🎨 Nested lists in notes are indented by level again.
- 🎨 A table in a description keeps its space from what follows.
- 🎨 In **Projects** the **Check** field ends in line with the **Code folder** field.

**Keys and screen readers**

- ⌨️ The `n` key works while a to-do is open in the panel: it goes back to the list and into the add box.
- ⌨️ Shift and the mouse wheel no longer close the open to-do.
- ⌨️ In the notes, focus stays in place after Esc in the editor, after **Dismiss** on a suggestion and when the notes reload.
- ⌨️ **Undo** pressed from the keyboard no longer loses your place when the to-do is not in the list you are looking at.
- ⌨️ **Undo** of a tick inside an open to-do puts keyboard focus back on its status.
- ⌨️ Shift+Tab out of a row's actions menu closes the menu.
- ⌨️ Escape in the search box moves keyboard focus to the search button.
- ⌨️ The **Board view** and **List view** button keeps keyboard focus when it switches.
- ⌨️ **Delete all** in **No project** keeps keyboard focus on its question, and **Cancel** gives it back.
- ⌨️ Leaving a project's delete question or colours gives keyboard focus back to its menu.
- ⌨️ Tab leaves an open menu that scrolls and closes it, instead of stopping on the list.
- ♿ Focus rings are whole again on the rows and buttons in **Agents now**, **Done today** and the queue, and on the files link in **Projects**; the summary bar under the list has one too.
- ♿ Screen readers hear the status, priority or due date you pick in a to-do's row menu.

**Guide and settings**

- 🔔 The **Notifications** setting lists every notification it turns off.
- 📁 `SECURITY.md` names the files long prompts are saved to, and says that **Stop** closes the agent's terminal.

## [1.4.0] - 2026-12-20

Stop a running agent, a faster panel and board, and rows that line up.

### ✨ Added

- 🔁 Under **Repeat** in a to-do’s details, a line says when the next copy would be due. Picking a rule changes nothing else until the to-do is done.
- ⏳ Under **Waiting on**, a line says the to-do is listed under **Waiting**, and what ends the wait.
- ⏹️ **Stop** beside a working agent in a to-do’s details. It asks first, closes that agent’s terminal, takes the session off the to-do and puts the status back to what it was before the start, unless another agent still works on it or you moved the status yourself. Files the agent changed stay.

### 🐛 Fixed

- 🏁 A done to-do no longer offers **Start** or anything else that puts an agent on it; **Copy for agent**, **Copy as Markdown** and **Link a past session** stay.
- 🔖 The **Views** icon on the filter line sits level with the other filters.
- 🟦 In a to-do, the project’s colour square no longer touches its name.
- 📋 Menus with nothing ticked, such as **Actions**, have no blank space before their icons.
- 🟦 On rows and cards, a project’s name and square sit level with the labels beside them.
- 📅 The calendar button sits beside the due date, with no empty space between them.
- ✍️ A to-do’s **Completed** line has a space again before who did it.
- ➖ The line through a done to-do stops at the end of its title.
- 📨 **Send** under a reply to an agent fills its row, with no blank space beside it.
- ⏳ The calendar button of **Waiting on → Until** sits beside its date.
- 🟦 The square beside a project's name in a to-do's details sits level with the name.
- 🧩 **New worktree** and the Status, Priority and Repeat choices fill their rows in a to-do's details, with no blank space beside them.
- 🏷️ The text in label, priority and status pills sits in the middle at any zoom.
- 🔡 Lowercase words in labels and filter pills sit in the middle of their boxes, as does **Pinned** on a note.
- 🎯 Checklist and sub-issue counts, link names and checklist boxes sit level with their icons and words, and a label’s cross stands as near its name as its dot.
- 🏷️ A label, sub-issue or link typed in a to-do’s details is added when you leave the field, not only on Enter.
- 💬 **Today**, **Tomorrow**, **Next week** and **Clear** under **Due** say on hover what they do, with the day the first three set.
- 📅 **Next week** sets the date 7 days from today. It set next Monday, which on a Sunday is tomorrow.
- ⚡ The large board opens about three times faster. It and the panel each load one file instead of dozens.
- ⚡ A change to one to-do redraws only that row or card, and dragging over a list no longer stutters.
- ⚡ Connected folders are read faster, and a long list file (one file, many to-dos) no longer slows down as it grows: editing one item in a list of 500 takes about 0.1 seconds instead of 5.
- 🌑 The large board and the panel no longer flash white while they open in a dark theme.
- 📄 Orca’s **Source** view of the large board says what the tab’s file is for, instead of a blank page.
- ↗️ **Open large** stays beside **Board view** in a narrow panel. It was hidden at 340px and under, so the large board seemed gone.
- 📁 A **Code folder** or **Default folder** that cannot be used stays in its field and says why under it. It vanished, with the reason in the bar at the top, out of sight.
- 🔗 Text in **Links** that is not a link says so under the field, not in the bar at the top, and no longer follows you to the next to-do.
- 🗂️ A project removed from the command line or the other view no longer stays in focus as an empty list, where a new to-do brought its name back.
- 🔲 Text buttons such as **Clear done**, **Summarise** and **Send** have a border, so they look like buttons.
- 🕒 **Created**, **Updated** and **Completed** in a to-do show the date and time, then how long ago.

## [1.3.0] - 2026-12-20

One large bug hunt, fixed with a test for each fix.

### 💅 Improved

- 📝 A note saved in one panel while another panel is editing it is no longer overwritten: you get **Save as new note**.
- 📁 A file that is too large or unreadable is listed in the folder’s problems, and the rest of the folder is still read.
- 📖 The Guide and README state what agents can change (title, notes, checklist ticks), which command names exist, and the limits of **Review by another agent** and of a done report.
- 📖 The Send of a long note says that it writes a file in `~/.dandori` and keeps it.

### 🐛 Fixed

**📁 Files, lists and connected folders**

- 📁 A list file that is not UTF-8 is left byte for byte when you connect its folder.
- 📁 Git conflict markers in a list file no longer delete sub-issue to-dos and their sessions.
- 📁 Editing an indented sub-issue no longer takes the next one with it, and reopening or moving a parent writes no `@done` into sub-issue titles.
- 📁 A `# comment` inside a code block stays in the description instead of becoming the title, and one after a link is not read as part of the address.
- 📁 Keys and lines Dandori does not know stay in the file, also after a to-do moves to a list file, another project or **No project** and back.
- 📁 Links written as objects keep their address, an unclosed `labels: [a, bug` keeps its last label, a waiting text of `~`, `none` or `null` stays, and `status: constructor` is refused.
- 📁 An item added or moved into an empty section no longer takes the text under the heading.
- 📁 A to-do gets its file when another file name differs only in case, a very long file name is written, and `.dandoriignore` matches accented names from a Mac.
- 📁 A status change on a list line that shares its address with another line stays on its own to-do.
- 📁 A symlinked file stays a link when you edit it, a to-do folder linked outside its repository is refused, and a file linked to an endless device is not read.
- 📁 Reconnecting a folder, or closing Orca during its first read, no longer makes every hand-written to-do twice.
- 📁 Renaming a connected project no longer deletes its to-do files if Orca stops half way.
- 📁 A move to another project stays when another computer changed the to-do, a pulled sub-issue no longer attaches to an unrelated to-do, and switching branches or `git stash -u` keeps code folders, agent sessions, parents and blockers.
- 📁 An edit made while the folder was away is written when it returns, and a removed or switched folder no longer shows as synced.
- 📁 **Connect** keeps `.dandori/todos` over a docs folder, its hint counts plain notes as to-dos, and another repository’s config no longer takes over your own project.
- ✅ At Orca’s storage limit you can still edit and delete to-dos.
- 📁 todo.txt import works past about 3,000 tasks, never imports a task twice (also after `todo.sh archive`, an upgrade or a stop half way), and keeps priority and words with `::`.
- ✅ Done and created dates are the day where you are, not the UTC day. A list line whose date changes with this is rewritten once.

**🤖 Agents and the queue**

- 🤖 One to-do no longer gets two agents from the queue, **Start**, **Run steps** or **Send to a running agent**.
- 🤖 A resumed agent keeps its place in the queue, and a storage error no longer disables the queue, leaves a to-do “starting” or reports the wrong result.
- 🤖 **Run steps** that cannot start says so instead of staying “already running”.
- 🤖 A check that passes but cannot be saved, or a failed write of the check list, no longer loses the done. **needs** and **wait** take back a done that waits on its check.
- 🤖 A late **needs** does not reopen a done to-do, empty text is refused, and a first note that starts with “Blocked by:” is not read as a command.
- 🤖 A repeating step is not handed out again for tomorrow.
- 🤖 **Start** waits for the to-do folder, and then runs in the right place.
- 🤖 Start-later no longer stays stuck after a restart, and a rename no longer brings back the old project name.
- 🤖 Every launch prompt fits Orca’s size limit, control characters from to-do files are removed, and a failed send no longer leaves the terminal in paste mode.
- 🤖 Agent reports keep emoji and Persian joiners, drop invisible characters, and drop the quotes around a quoted report. Long text is no longer cut through an emoji.
- ✅ A checklist item over 300 characters can be ticked.

**⌨️ Agent CLI**

- 🤖 `add --help` shows help instead of making a to-do, and `add` accepts an old address as `^parent`, as other commands do.
- 🤖 Titles from repository files cannot put control characters in your terminal.
- 🤖 On Linux the CLI no longer runs the screen reader in place of Orca.
- 🤖 Check output keeps accented characters.

**📝 Notes and descriptions**

- 📝 Notes over 64 KB save, and a description over 20,000 characters is no longer dropped.
- ✅ Changing only a title no longer writes an old description over a newer one.
- 📝 Suggested note to-dos and checklist lines keep their text as written, an all-digit tag can be accepted, and two lines turned into sub-issues one after another both leave the list.
- 🎨 Very long lines and runs of spaces no longer freeze the panel.

**🔎 Search, filters and lists**

- ✅ Search, labels and project addresses handle accents and scripts such as Hindi and Thai.
- 🤖 The **Agent · Label** counts match what you then see.
- ✅ **Clear done** keeps the done to-dos that your search or filters hide.
- ✅ A change or delete of thousands of selected to-dos goes through.
- ✅ A saved view of a repository that is gone says it is not found.
- 🔔 **Needs you** and the status bar leave out agents whose terminal is closed, due chips and countdowns move on the board and in details, and **Copy brief** matches **Send to agent**.

**⌨️ Keys, focus and screen readers**

- ✅ Text typed in **Project**, **Code folder** or a title is saved to the to-do it was typed for, also with mouse **Back**. A renamed project is not re-created from the other view, and **Restore** updates the **Default folder**.
- ⌨️ **Escape** reverts the Code folder field, closes only the label palette or the confirmation, and does not close the editor while you compose Japanese or Chinese.
- ♿ Focus stays where you are after closing an editor, a picker, a menu or a note, ticking a checkbox, opening a note or going back.
- ⌨️ Menus: **Space** chooses the highlighted option, **Tab** to another menu applies that menu, and a right-click on a board card opens it at the pointer.
- 🤖 **Start** on a second to-do is off while one is starting, **Copy address** and **Copy for agent** say what they did, and colour swatches say which is selected.

## [1.2.0] - 2026-12-19

### 💅 Improved

- 📋 Board cards have the row’s **⋯** menu (also right-click or **Shift+F10**), and show what the agent asks and the next unticked checklist item.
- 📝 Menus, the **Waiting** headings and a few buttons carry small icons.
- ⏳ A reply and **Turn into sub-issue** show that they are under way.
- 🖱️ A right-click menu opens at the pointer. A card’s menu floats over the board, and its question starts with **Needs you:**.
- ✨ The note’s Send list, the agent picks and **Restore** fade out as they fade in.

### 🐛 Fixed

- 📝 A checklist in the description or notes of a to-do kept in a list file stays a checklist, instead of coming back as sub-issues.
- 📝 A title edit of a to-do kept in a list file keeps words such as `#crash` or `!high` in the title, instead of turning them into a label or priority.
- 🐛 On a Mac, the step arrows' tooltips name ⌥ instead of Alt.
- 🐛 With a screen reader, the **Guide** keeps a name and its text, and two keys, apart.
- 📁 Files and lists: an emptied to-do file, git conflict markers, `.dandoriignore`, a parent that arrives late and a line Dandori cannot read no longer wipe, delete or overwrite your text.
- 📁 Apostrophes in labels, links that are no web address, `Notes:` lines and lines under a removed parent are kept.
- 📁 A label a list file cannot hold, such as `don't`, is written there as `don-t` instead of moving into the title.
- 📁 Moving a to-do to its own file, importing a backup and connecting several repositories no longer overwrite a file or mix two projects.
- ✅ Ticking a checklist box or **Turn into sub-issue** no longer loses lines; a due date left untouched is not written back over a newer one.
- 📅 A **Due** or **Waiting on** field left untouched now shows a value set elsewhere once you leave it, not the old one.
- 🤖 A reply is sent once, the queue does not start a to-do twice, and an agent that says it is done again leaves a to-do you moved back where it is.
- 📝 A note with text has an **Edit** button for the keyboard, an untouched editor keeps a newer change, and links with brackets open the right page.
- ⌨️ **Escape** and arrow keys work in text boxes and dropdowns, also while typing Japanese or Chinese.
- 🐛 The **Queue** section shows **Pause** instead of code, and progress says 100% only when everything is done.
- ✅ Mouse **Back** or **Forward** while you type a title no longer renames another to-do with that text.
- ✅ A new project no longer takes a prefix an existing to-do carries, which renumbered that to-do.
- ✅ A bulk status change right after ticking a repeating to-do no longer creates its next one twice, and **Duplicate** leaves `- [x](url)` links and code blocks as written.
- ✅ `!constructor` in quick add stays a word.
- ✅ The note about a to-do added outside the current view follows **Follow workspace**, and goes once the to-do is in view.
- ✅ A section you open in a short panel no longer folds itself again.
- 📝 The **Checklist** button keeps ticked items ticked, and **Enter** right after a list marker adds a line instead of deleting the marker.
- 📝 Underscores inside words in non-Latin scripts are kept.
- 📝 **Copy** in an open note no longer closes its editor.
- 🤖 A **Prompt** you type while **Start** is running is no longer replaced by the default.
- 🤖 A to-do removed while its agent is starting no longer comes back to the queue when the start fails.
- 🤖 An agent picked in the sidebar or the large tab is now picked in the other one too.
- 🤖 A terminal that is gone no longer reads as **Working**, and an agent just started is not shown as gone.
- 🤖 A **Check command** that cannot find its workspace now fails, instead of leaving the agent's done report waiting for ever.
- 🤖 **Turn into to-dos** and **Summarise** give the agent the note with your last edit, and **Add to the note** puts the summary after a leading code block or table.
- 🤖 Agent reports keep the quotes around quoted words, and triage keeps labels with letters outside English.
- 🤖 In the CLI, adding a sub-issue no longer reports Orca as down after saving it, and `status` no longer names a waiting step as the next one.
- 📁 The notice for a to-do changed in its file also names the due date, repeat, wait and who ticked it.
- 📁 A list file with unclosed front matter no longer gets a duplicate line.
- 📁 A list line with a word such as `date:friday` stays readable.
- 📁 Renaming a file that has no `id` keeps its to-do.
- 📁 A repo config or an export saved with a byte-order mark (BOM) is read.
- 📁 A drive root typed as a **Code folder** is kept.
- 📁 Importing `todo.txt` keeps Windows paths in titles and does not import a ticked `pri:A` task twice.
- 📁 **Copy prompt** checks the **Other folder** path as **Connect** does, and a slow **Connect** reply no longer lands on another page.

## [1.1.0] - 2026-12-19

### ✨ New

- 🤖 **Agent CLI**: `list +Project` shows one project, `rename` changes a title, `checklist` and `check` list and tick a to-do's checklist items.

### 💅 Improved

- 📝 The **Guide** covers the right-click menu, the **Needs you** tab, `@agent` search and stepping between to-dos, and names each platform's own keys.
- 🐛 With a screen reader, the **Guide** names its header icons and says when the instructions are copied.
- 🧭 Buttons and rows answer a press, and the delete **Undo** bar and board errors leave the way they came.
- 🧭 **All clear**, the folder offer, folding sections and a note's **Send** list now move instead of jumping; reduced motion turns movement into fades.
- 📝 Dragging the notes divider no longer makes it jump.
- 🧭 With your system's higher contrast setting on, text and borders are stronger.

## [1.0.0] - 2026-12-19

Dandori's first stable version. Your to-dos, notes and settings carry over as they are; an older version still reads them.

### ✨ New

- ✅ **Right-click a to-do** in the list, or press its **⋯** (**Shift+F10** or the Menu key from the keyboard), for one menu: **Start agent**, move it to another status, set its priority or due date, **Duplicate**, **Copy as Markdown** and **Delete**.
- 🤖 **Start agent** from that menu starts the agent you picked last, in the to-do's own workspace, without opening the to-do.
- 📬 A **Needs you** tab appears while an agent waits for your answer, and lists just those to-dos.
- 🤖 The agent's newest report (done, needs you, review) is at the top of a to-do's Agent section, and **Completed** says which agent finished it.
- 🔎 Search `@codex` for the to-dos an agent worked on or finished, and `#label` for a label. The new **Agent · Label** filter writes those for you; pick one again to take it out.
- ✅ **Duplicate** a to-do, from its details or the menu: a fresh copy right below it (a done one's copy goes to Ready), with its checklist unticked and no notes or agent sessions.
- 🧭 The arrows at the top of an open to-do (**Alt+↑** and **Alt+↓**) step to the previous or next to-do in the list, and say where you are, such as **2 / 14**.
- ✅ A checklist in the description shows a progress bar under it: **1 of 3 done, 2 left**.
- 📅 **Today**, **Tomorrow** and **Next week** set the due date in one press.
- 📝 The description and notes editors of a to-do have the formatting toolbar and **Ctrl+B** / **Ctrl+I**, as notes do.
- 📋 **Copy as Markdown** in a to-do's **Actions** menu copies its title, facts, description, sub-issues and links.
- 📝 **Send** on an open note gives it to a running agent, or starts a new session with it.
- 📝 **Dandori: New note** command opens a blank note. Open Dandori and click the editor to type. Give it a shortcut in Orca.
- ✅ **Settings** has the three switches that were only in Orca: **Agents check off items**, **Hold unfinished checklists** and **Review by another agent**.
- 📁 **Settings › Export** saves your to-dos, notes and projects to one file. **Restore** adds what you are missing from such a file and never changes or removes anything.

### 💅 Improved

- 📝 The note editor fills the pane.
- 🧭 **Settings** is grouped under General, Agents, Look and Data.
- 🤖 **Agents to show** now starts with Claude, Codex, Cursor, Antigravity, Gemini, Grok, Hermes, OpenClaw and Pi. If you never changed the list, omp and OpenCode leave the menus; tick them in Settings to get them back.
- 🐛 A press on empty space no longer closes the note editor, or deletes a new empty note.
- 🐛 A to-do finished by an agent no longer says **No agent on this yet** under the agent's report.

## [0.14.0] - 2026-12-18

### ✨ New

- 🤖 **Settings › Agents to show** lists every agent Orca can start; tick the ones you have and the Start, Reviewer and Retry menus offer them.
- 📝 A note being edited has a formatting toolbar: bold, italic, strikethrough, heading, lists, checklist, quote, code and link.
- ⌨️ **Ctrl+B** and **Ctrl+I** (⌘ on a Mac) make the selection bold or italic in a note. In Orca, Ctrl+B is its sidebar key first: move **Toggle Sidebar** in Orca's shortcut settings to use it in a note.

### 💅 Improved

- The **Agent CLI** setting now says it is not needed for Start or agent reports.
- 🧭 The Agent section of a to-do sits right under its title and description, with one main button (**Start**, or **Send** when an agent waits for your answer). Everything else an agent can do is in one **Actions** menu, and the ready-made replies show only when the agent waits or is done.
- ✅ In the panel, the Queue, Agents now, Not on a to-do and Done today are one line under the list, such as **1 needs you · 3 working · 1 done today**. Press it to open them; Dandori remembers.
- 🎨 In a narrow panel each to-do takes two lines: the title and priority, then its ref, due date, agent and project.
- 🤖 Rows and cards say what the agent is doing: **working**, **needs you** or **stuck 34m**.
- 🎨 The panel names the colours of the progress bar.
- 🧭 **Reload**, **Guide** and **Settings** are in the **…** menu.
- ✅ **Clear done** has **Undo**, like deleting one to-do.
- ✅ The hint under the add field shows **due:today**.
- 📁 The offer to connect a repo's to-do folder is a framed box with **Connect** and **Dismiss** on their own line.
- ✍️ **Show or hide checks** and **Start in new session** are written in plain sentence case.
- 🎨 The list fades out more softly where it is cut off.
- 🐛 In a narrow panel, the first click on a tab after typing in the add field is no longer lost.
- 🐛 **Search** (and `/`) from an open to-do or a page goes back to the list and shows the search box, instead of doing nothing you can see.
- 🐛 Opening the **Reviewer** menu of a to-do no longer slides the panel sideways and cuts its left edge.
- 🎨 The README and listing pictures are WebP: an install is about 7.3 MB smaller.
- 🎨 A quieter strip over the list: the tag line and version on the left, **Star us on GitHub** as a small link on the right. It shows over the list only, and stays one line in a narrow sidebar.
- ✅ A short or narrow panel keeps at least about three to-dos in view: the five tabs stay on one line, **Select** shares a line with the filter menus, and lesser parts give way first.
- ✅ **Repeat and waiting** is folded in a to-do until one of them is set, so the Agent section comes up sooner.
- 📁 Messages about a file that needs fixing are shown in full, not cut off.
- ✅ Counts of open to-dos say **open**, and deleting a project says how many of its to-dos are still open.
- 🎨 Status names appear beside the progress counts on a wide view; a sub-issue names its parent under its title; a board card shows its priority first.
- 🤖 Agents now no longer repeats the time, **Working too long** has a warning mark, and **Show or hide checks** looks like a button.
- 🎨 A project with no to-dos says **No to-dos yet** and hides the filters; text fields show where to type; a note's preview keeps its lines apart.
- ♿ Stronger contrast for checkboxes, field edges and small icons, bigger targets for small buttons and links, named menu lists, and less motion when you ask for it.

## [0.13.1] - 2026-12-18

### 💅 Improved

- ⌨️ **`/` searches the notes from the notes.** With the keys in the notes pane it opened the to-do search; it now opens the notes' own search.
- 📁 **Less work while a folder is connected.** Every two seconds Dandori read `.git` in every workspace you have open; it now asks once a minute.
- 🔔 **The Notifications setting names everything it tells you about.** It listed three events of seven.

### 🔑 Needs your approval

- Orca asks you to approve this version, because a setting's text changed.

### 🐛 Fixed

- ✅ **Editing "Waiting on" no longer undoes what an agent just set.** A `wait` or `block` sent from the CLI while the fields still showed the old wait was overwritten by the next edit. Only the parts you change are saved now.
- 📁 **Connecting without a folder takes the repo's declared one.** `projects.connect` and `projects.setup` sent without `folder` ignored `todos` in `.dandori/config.json`.
- 📁 **A repo config that cannot be read is named.** It was skipped without a word; the folder now lists it among its problems.
- 📁 **The storage copy script runs on macOS and Linux.** `scripts/move-storage.mjs` found Orca's data folder and program only on Windows. The macOS and Linux paths are not tried on those systems.

- ⌨️ **The CLI no longer loses what you typed in the panel.** `note`, `needs`, `wait`, `block`, `unwait` and `unblock` read the to-do and wrote its whole notes or wait back, so an edit made in the panel in between was lost. They now send only what they change, and the plugin adds it to the to-do as it is at that moment.
- 📁 **Connecting without a folder keeps the data together.** `projects.connect` and `projects.setup` sent without `folder` took `.dandori/todos` even when the project was already connected to another folder of that repo, or when the repo's to-dos were still in the old default folder, so its to-dos were split over two folders. Now they take the project's own folder, else the old folder when only it exists, else `.dandori/todos`. The panel always sends the folder, so it was not affected.
- 📁 **A repo config that cannot be read is not written over.** When `.dandori/config.json` was there but could not be read (locked by another program, say), setting a prefix read past it: it wrote the prefix into the old config, or over the new one with its other keys lost. Now the prefix is refused and both files stay as they are.
- ⌨️ **The CLI finds Orca on macOS and Linux.** `bin/dandori.mjs` looked for Orca's Windows install path everywhere, so on a Mac or Linux a development load answered only with `DANDORI_ORCA` set. It now runs the `orca` on your PATH outside Windows.
- ⌨️ **`dandori help`** (also `--help` and `-h`) prints the usage and exits 0, instead of an "unknown command" error.
- ⌨️ **`/` on a page in the panel does nothing.** On Settings, the Guide or another page it opened the search box hidden under the page, so the key did nothing you could see and the box was open when you left. It now waits, as it does while a to-do is open.
- 📖 **The Guide says where folder offers show and every reason the queue pauses.** It put the offers bar at the top of the list (it is at the bottom), and named only a usage limit and a restart as pauses, not a failed start or the 8-agent limit.
- 🤖 **The agent instructions name every file that is not a to-do.** They left out `LICENSE` and `CONTRIBUTING`, which Dandori never reads as to-dos either.

## [0.13.0] - 2026-12-17

### 💅 Improved

- 📁 **The old name is gone from what you see and write.** The default to-do folder is `.dandori/todos`, the repo config is `.dandori/config.json`, the list of files to skip is `.dandoriignore`, a list file starts with `dandori: list`, and the large view's empty file is `.dandori/To-dos`. The agent prompts and the Guide use these names.
- 📁 **Nothing you have breaks.** Folders you connected keep their folder, and Dandori still reads a repo config under the old hidden folder, the old skip-list file and the old list key. New files use the new names; a file that already has an old name keeps it.

### 🐛 Fixed

- 🤖 **Review by another agent no longer picks an agent that never started.** It chose the reviewer among agents seen on any to-do, so a launch of an agent not installed on this computer (a session with no id) could be picked, and the review never ran. Only an agent that ran counts now, in the automatic setting and in the suggested reviewer and retry agent.
- ⌨️ **Command and shortcut ids say dandori.** Orca's plugin page listed `kanso.needsYou` and `kanso.refresh` beside the shortcuts, left from the old name. They are `dandori.needsYou`, `dandori.refresh`, `dandori.toggleSidebar` and `dandori.startQueue` now. The keys are the same; a shortcut you rebound yourself in Orca goes back to its default once.

### 🔑 Needs your approval

- Renames the four command ids, so Orca asks you to approve the plugin again.

## [0.12.0] - 2026-12-17

### ✨ New

- 🤖 **Review by another agent.** A new setting, off by default: when an agent reports a to-do done, another agent than the one that built it reviews the work, as **Review with agent** does, and its findings are added to the notes. A finding takes the to-do back to In review with a Needs you line; nothing found leaves it Done. It changes no file and starts at most two reviews in ten minutes.
- 🤖 **Triage with agent.** A new button beside **Flesh out with agent**: an agent suggests a priority, labels and a project for the to-do. Each suggestion shows with **Accept** and **Dismiss**, and nothing changes until you accept it. It changes no file.
- 📝 **Notes with agent.** In an open note, **Turn into to-dos** and **Summarise** ask an agent for results, each with **Add** and **Dismiss**. Nothing is added or changed until you press Add, and no file is touched.

### 🔑 Needs your approval

- Adds the setting `reports.autoReview`, so Orca asks you to approve the plugin again.

### 🐛 Fixed

- 🤖 **A late Undo-window release no longer frees a newer hold.** When a to-do's hold on the queue had run out and the same to-do was ticked again, the old release could take the new hold with it, and the queue could start an agent on a to-do about to be marked done.
- ⌨️ **A modifier key no longer lets go of a press.** Holding Shift, Ctrl, Alt or Meta while pressing and holding a button keeps the press; any other key still lets go.
- ⚠️ **No more uncaught "Too many requests" errors.** A setting or a Notes view choice that Orca refused while updates came fast is now shown or dropped quietly, not left as an uncaught error in the logs.
- 📖 **The Guide keeps your open fold.** Opening a fold, then adding the first to-do, no longer opens a different fold.
- ✅ **An empty focus is not called a new board.** It says "Nothing in this focus yet" when other to-dos exist.
- 🧭 **The ? button goes back to where you were**, a to-do included, instead of always to the list.
- 🤖 **Start says why it is grey** when workspaces are open but none is picked, and points to **New worktree**.

## [0.11.0] - 2026-12-17

### ✨ New

- 🎨 **A Guide button in the header.** The **?** beside Settings opens the Guide in one click, and a second click takes you back.

### 💅 Improved

- ⭐ **Star us on GitHub is a button**, gold with a light tint, lined up with the version in the header.
- 🏷️ **The version opens its release notes.** Its numbers are bold, and it and **Agentic To-Dos**, now larger and bold, each have their own colour.
- ✅ **An easier first run.** The Guide begins with three steps and **Add your first to-do**. An empty list and an empty board say what to do next, a single to-do says it can be opened, and until your first agent run a to-do has a **Hand this to an agent** link and says what **Start** does.
- 🤖 **Start says why it is unavailable** when no workspace is open in Orca.
- 🎨 **Done to-dos keep their priority colour.** High, Medium and Low look the same in the Done list and column as on open to-dos and on the Priority button.
- ♿ **Priority pills read better in dark themes.** Their text is lighter, also in One Dark and Tokyo Night where High was hard to read.
- 🎨 **A Guide you can scan.** A topic list at the top jumps to what you need, and **Topics ↑** brings you back. **Copy instructions** for your agent is up front, keys and quick add are short tables, and the details wait in sections you open when you want them.

## [0.10.1] - 2026-12-16

### 💅 Improved

- 🎨 **Gold star link.** **Star us on GitHub** is gold and has a star.
- 🎨 **Clearer header.** The sidebar title reads **Dandori - Mission Control**. Under it: the star link on the left, **Agentic To-dos** and the version on the right.
- 🎨 **Calmer switching.** Changing the filter, the project or list and board shows the new view at once, with no animation. Coming back from a to-do no longer replays the list's entrance.
- 📁 **Offers bar at the bottom.** The offer to connect repo folders sits at the foot of the list, so your to-dos stay put when it appears.

### 🐛 Fixed

- ✅ **No lost clicks.** A click still counts when an agent changes the list while you hold the mouse button.
- ⌨️ **Focus stays put.** When the list changes, the keyboard stays on the control you were on.
- ✅ **No jumping rows.** A ticked to-do no longer reappears while it folds away, a new row keeps fading in smoothly when the list changes again, and closing the search quickly no longer makes the list jump.
- 🤖 **Queue waits for Undo.** Setting several to-dos to **Done** at once no longer lets the queue start an agent on one while **Undo** is still open.
- 🤖 **No stuck ticks.** If the sidebar closes before a tick is saved, the queue and **Run steps** can use that to-do again after 10 minutes.
- 🤖 **Steady sections.** Agent news that arrives while the pointer is over the bottom sections waits until you move away or rest the pointer for 3 seconds.
- 🤖 **Long agent names.** They are cut short on rows and board cards. In a narrow panel the session card shows more of the name and branch.
- 🎨 **Narrow panels.** Long names in **Done today**, the note buttons and waiting dates fit. With many agents running, the bottom sections scroll, without folding, and leave room for your to-dos.
- ♿ **Right-to-left titles.** Hebrew and Arabic titles read in the right order.

## [0.10.0] - 2026-12-16

> Plan your day, see what got done, and let the queue carry on after a usage limit.

### 🔑 Needs your approval

- Orca asks you to approve Dandori again, for the new commands and keys. There is no new access, and Dandori still makes no network requests.

### ✨ New

- 🤖 **Resume after a usage limit.** A paused queue starts again when the limit resets. Off by default (setting `queue.resume`); **Don't resume** cancels it. It never resumes Run steps, after a restart or after your own Pause.
- 🤖 **"Working too long" warning.** Agents now shows how long each agent has been working, and warns from 30 minutes.
- 🤖 **"Not on a to-do".** Lists agents that are on no open to-do. **Make to-do** creates one linked to that agent.
- ✅ **Standup report.** What you finished, by day or week, grouped by project, with **Copy as markdown**.
- ✅ **Saved views.** Save your tab, focus, filters, sort and search under a name, up to 20. A built-in **Today** view shows what is due or overdue.
- 📝 **Note titles.** Give a note its own title, or leave it to follow the first line.
- 📝 **Word and character count** under an open note.
- ⌨️ **Palette commands.** Go to the agent that needs you (`Cmd+Shift+X`), Start the queue, and Reload to-dos (`Cmd+Shift+P`). Use Ctrl on Windows and Linux.
- 🤖 **Toggle Checks** opens Orca's Checks panel for a to-do's newest session.
- 🎨 **Header strip** with the plugin's name, version and a **Star us on GitHub** link.

### 💅 Improved

- ✅ **Undo after Done.** An Undo bar (or `Cmd/Ctrl+Z`) brings back the old status. No agent starts on the to-do while the bar shows.
- 📝 **Notes are easier to read.** More space between entries, and `Needs you:`, `Blocked by:`, `Waits for:` and `Answered:` stand out. Long lines show as short points; your text is not changed.
- ✅ **Tidier to-do details.** Labels and values line up, sections have dividers, and quick replies are buttons.
- ✅ **Quieter list.** The empty priority dash shows only on hover or focus.
- 🎨 **Calmer, quicker motion.** Shorter, faster movement and no bouncing.
- 📝 Small touches: clearer empty Notes pane, **Pin** lines up with **Copy** and **Delete**, menus on the last row scroll into view.
- 🤖 The `dandori` CLI's `note` and `needs` put a blank line before new text.

## [0.9.0] - 2026-12-16

> Better control over agents, and notes you can find again.

### ✨ New

- 🤖 **Hold unfinished checklists.** An agent's `done` moves a to-do with open items to **In review**, not Done. Off by default (setting `reports.gate`). Your own tick is never held. It catches mistakes; it is not a security barrier.
- 🤖 **A second pair of eyes.** **Review with agent** picks a different agent than the builder, and tells you why. You can change it.
- 🤖 **Retry with another agent** when a session stopped (usage limit or error). If the old session may still be open, you are warned first.
- 📝 **Pin and search notes.** Rows show a title, a preview and dates. Search ignores case and accents and highlights matches.
- 🤖 **Quick replies:** Continue, Run the tests, Explain what you changed, Stop and wait for me. They fill the reply box and never send by themselves.

### 🐛 Fixed

- 📝 **Long notes save.** The limit is now about 240 KB, including Chinese text and emoji. The editor warns you near the limit.
- 📝 **A failed save never loses your text.** A banner offers **Retry**, **Discard** or **Save as new note**, and you can keep working. Unsaved text is lost if you close the panel.
- ♿ The failed-save banner is visible in Windows High Contrast.

## [0.8.1] - 2026-12-15

> Small fixes.

### ✨ New

- 🎨 **Clear a label's colour** in the colour picker, or with `tags.setColor` and `color: null`.
- ✅ An empty board says why it is empty.

### 🐛 Fixed

- 🤖 The queue runs at most 2 agents at once, even if asked for more.
- 🤖 A held `done` is kept when **Send** or **Reply** fails.
- 📁 A conflict's saved copy only takes edits that were really stored.

## [0.8.0] - 2026-12-15

> Agents now work through your list: queue them, chain steps, review their work.

### 🔑 Needs your approval

- New permission `terminal:read`, to show why an agent's turn failed.

### ✨ New

- 🤖 **Queue.** Add to-dos, press **Start**, and each gets an agent in its own worktree, 2 at once. A waiting to-do can start when its blocker is done.
- 🤖 **Run steps.** After one confirmation, an agent works through the sub-issues one by one, up to 8. **Stop** ends the run.
- 🤖 **Split, Review and Flesh out with agent.** Break a to-do into steps, review finished work, or turn a title into a description and checklist. These agents change no files. Their limits catch mistakes, not a determined agent.
- 🤖 **Send to its agent** to answer or ask for changes, and **Prompt** to edit what Start says and save templates.
- 🤖 **Check command** per project: an agent's `done` counts only after it passes.
- 🤖 Agents tick a to-do's checklist items as they finish them.
- 🤖 Failed turns show **Usage limit** (with the reset time) or **Stopped with an error**.
- 🔔 **Due alerts**, a **Due** filter and an overdue count in the status bar.
- ✅ **Sort** by due date, priority or age. Search by `#label`, `!priority` and `+project`. Due dates accept weekday names.

### 💅 Improved

- 🎨 Faster panel, commands and large lists. Board columns show 100 cards, then **Show more**.
- 🤖 The workspace picker shows each workspace's branch.

### 🐛 Fixed

- 📝 Lines an agent added while you were editing are kept, not overwritten.
- 📁 **Use mine** and **Connect a folder** keep what you typed.
- 🤖 More Claude Code limit messages count as a usage limit; terminals show their titles.
- ♿ Contrast, screen reader, High Contrast and labelling fixes in the panel and board.

## [0.7.2] - 2026-12-13

### 💅 Improved

- 🎨 A new icon (three staggered bars) and a cover image that shows Dandori.

## [0.7.1] - 2026-12-13

> The first GitHub release. Same plugin as 0.7.0.

### 🐛 Fixed

- Two tests that failed on Linux.

## [0.7.0] - 2026-12-13

### ✨ New

- 📥 **Install from GitHub:** `orca plugin install zdraveski/dandori`.
- 🤖 **Agent CLI** setting (off by default): the `dandori` command works with an installed Dandori.

## [0.6.0] - 2026-12-13

> A big release: dates, bulk edit, agent reports, list files, and the new name **Dandori**. Includes the 0.5.0 work.

### 🔑 Needs your approval

- New permissions `notifications:show` and `workspace:create`.

### ✨ New

**✅ To-dos**

- **Due dates** (`due:tomorrow`) and **repeats** (`weekly`, `2w`, …). Ticking a repeating to-do creates the next one.
- **Bulk edit:** select several to-dos, then change or delete them with one Undo.
- **Waiting on:** who or what a to-do waits for, until when, and which to-do blocks it.
- **Follow workspace:** the list follows the workspace open in Orca.

**🤖 Agents and 🔔 notifications**

- **Agent reports:** agents report `done` or `stuck`, and Dandori updates the to-do. Not available over SSH or in WSL, and a sandboxed agent may be blocked. On by default.
- **New worktree** when starting an agent. Off by default.
- **Notifications** when an agent needs you or finishes. On by default.

**📁 Files**

- **List files:** one `.md` file (`kanso: list`) holds many to-dos, one checkbox line each.
- **Auto-reload** of connected folders, a **Problems bar** for unreadable lines, and **conflicts** with **Use mine** or **Keep file**.
- **Repo-declared folders** with `.kanso/config.json`, a default folder, and project address prefixes such as `WEB-12`.
- **Move to its own file** and **Use as list**.

**⌨️ Keys**

- `n` adds, `s` sets status, `p` sets priority. **Alt+Up** and **Alt+Down** move a to-do.

### 💅 Improved

- 🎨 Renamed from todo-kanso to **Dandori**. File names and command ids are unchanged; `scripts/move-storage.mjs` moves your data.
- 🎨 The dark theme follows Orca's theme.
- 🎨 Long lists open faster (100 to-dos per group, then **Show more**).
- ✅ **Delete to-do** now has a 5-second **Undo**.
- ✅ A priority mark opens a menu, chips wrap on narrow rows, and the header has a **More** menu.
- 🤖 **Start in Current Session** is now **Send to running agent**. The status bar shows what needs you first.
- 📁 Deleting a connected project moves its to-dos to **No project** instead of deleting them.

### 🐛 Fixed

**📁 Files and sync**

- Your file edits are no longer overwritten. When both sides change, you choose, and the other version is saved in a `_` copy.
- Deleting, renaming, moving, copying and reconnecting keep the right file with the right to-do.
- Many more files read correctly: byte-order marks, quoted and multi-line values, comments, and Windows file names.
- Large lists (over 256 KB) save again.

**✅ To-dos and list**

- Undo, Delete all, drag and drop, sub-issues, quick add and `dandori next`/`done` behave as expected.
- Checklists count correctly with CRLF line endings and code blocks; links and note titles render correctly.
- Unusual names (such as `constructor`) and bad link escapes no longer break the panel.
- Faster search, and the notes divider no longer sticks to the mouse.

**♿ Accessibility**

- Readable contrast in light, dark and Orca themes.
- Full keyboard and screen reader use, with visible focus.
- Works at 200% zoom and in narrow panels, with Windows High Contrast, and with larger click targets.

## [0.4.2] - 2026-12-08

### 💅 Improved

- 📁 **Connect a folder** asks for the repo first, then the folder, then the project.
- 📁 A file's `status` accepts words such as `open`, `closed` and `in-progress`.

### 🐛 Fixed

- 📁 No more endless "Scanning…", and folder suggestions count only files that were read.

## [0.4.1] - 2026-12-07

### ✨ New

- 📁 **Connect a folder** page, with **Let an agent set it up**.
- 📁 **Import todo.txt**, leaving the original as it is.
- 📁 `.kansoignore` lists files Dandori skips.
- ✅ A to-do shows its **File**, with **Open**.
- 📖 Guide section **To-dos as files**, and a **Theme** setting.

### 💅 Improved

- 📁 Connecting a folder never rewrites its files.
- 📁 Smarter folder suggestions and conversion briefs.

### 🐛 Fixed

- 🤖 Long text can be sent to an agent.

## [0.4.0] - 2026-12-07

### ✨ New

- ✅ **Sub-issues**, one level deep (`^WEB-12` in quick add), with progress on the parent.
- 📁 **Connect folder:** sync a project with a folder in its repo, both ways.
- 📁 **Convert with agent** for files Dandori cannot read.

### 💅 Improved

- 📁 Folders are set per project (replaces the Storage setting).
- 📁 File names and unknown front-matter keys are kept.

### 🐛 Fixed

- 🔒 The panel escapes every value it shows (two code-scanning alerts).

## [0.3.0] - 2026-12-06

### ✨ New

- 📖 **Guide** page: basics, keys, agents and text to copy into AGENTS.md or CLAUDE.md.

## [0.2.2] - 2026-12-04

### 💅 Improved

- 🎨 New cover and README images.

## [0.2.1] - 2026-12-03

### ✨ New

- 🎨 An icon, and **Open large** to use Dandori in a tab.

### 💅 Improved

- 🎨 Long names, links and titles fit the sidebar.
- ✅ The focus menu shows more and hides finished-only repos.

## [0.2.0] - 2026-12-03

### ✨ New

- ✅ **Manage projects:** rename, colour, link to a repo or delete.
- 🎨 **Settings** page.

## [0.1.0] - 2026-12-03

> 🎉 The first version.

### ✨ New

- ✅ Five statuses, drag and drop, list and board, projects, labels, priority, search and quick add.
- 🤖 Start, link and resume agent sessions, with live state.
- 📝 Markdown notes with checklists.
- 📁 Optional storage as files in `<repo>/.kanso/todos`.
- ⌨️ Back and forward with swipes, keys and mouse buttons.
