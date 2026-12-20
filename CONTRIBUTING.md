# Contributing

Thanks for helping. The best way in is an [issue](https://github.com/zdraveski/dandori/issues/new/choose): a bug with steps to reproduce, or an idea with the problem it solves.

Everyone taking part, in issues, pull requests and discussions, follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Prerequisites

- [Orca](https://orca.dev) 1.4.274 or newer, with its `orca` CLI.
- Node.js, for `npx` (bundling the pages, type checking and the panel checks; the plugin has no dependencies).
- Google Chrome, for the panel checks. `CHROME=<path>` names one that is not in the usual place.

## Setup

```sh
git clone https://github.com/zdraveski/dandori.git && cd dandori
orca plugin types .      # writes the Orca typings into .orca/
orca plugin dev load .   # then re-run with the --approve <fingerprint> it prints
```

Orca reloads the plugin when files change. The panel and the board run `src/ui/panel.bundle.js` and `board.bundle.js`, so after editing what they import, run `bash .github/scripts/build.sh` (or `build.sh watch` while you work) and commit the bundles with the change. A dev-loaded Dandori answers `orca plugin dev request local.dandori <request>`. `.github/art/make.sh` renders the README and catalog images (macOS).

## Checks

CI runs these on every push and pull request, against the Orca version pinned in `.github/orca.json`:

```sh
orca plugin types .
npx -y -p typescript@7.0.2 tsc -p . --noEmit   # types
orca plugin validate .                          # manifest and packaging
bash .github/scripts/build.sh                   # the page bundles; CI fails when the committed ones are out of date
orca plugin test .                              # unit tests (*.test.{ts,mjs}: src/, bin/, scripts/)
node .github/art/demo/check.mjs                 # the panel and board in headless Chrome
orca plugin release-entry .                     # the catalog entry builds
```

`orca plugin check .` also renders the panel and checks the board editor; it needs the Orca app, so run it locally.

## Code map

| File | What it does |
| --- | --- |
| `orca-plugin.json` | Manifest: panel, board editor, commands, settings, capabilities. |
| `src/worker.ts` | The worker: every request, agent events, file storage, status bar. |
| `src/model.ts` | Pure to-do rules: quick add, statuses, filters, focus, sessions, checklists. |
| `src/refs.ts` | Addresses such as `WEB-12`. |
| `src/projects.ts` | Project records: names, colours, linked repos, rename and delete. |
| `src/notes.ts` | Pure note rules: titles, limits, which files count as markdown. |
| `src/todofile.ts` | File storage, pure side: the `.md` format and what to write, read or delete. |
| `src/filesync.ts` | File storage, Node side: reads, atomic writes, deletes. |
| `src/node.d.ts` | Types for the few Node built-ins the worker uses. |
| `src/ui/panel.html`, `panel.ts` | The sidebar panel: to-dos on top, notes below. |
| `src/ui/board.html`, `board.ts` | The board tab, also the panel's large view: the board or the list. |
| `src/ui/app.ts` | Controller for the panel and the board: events, menus, navigation. |
| `src/ui/view.ts` | Pure HTML builders for the list, board and details. |
| `src/ui/notes.ts`, `notes-view.ts` | The Notes pane: controller and HTML builders. |
| `src/ui/notes-pane.ts`, `notes-search.ts` | The Notes pane's decisions as pure functions (focus kept across a repaint, when the search box shows, pending pins), and the search over notes with the row snippets and highlights. |
| `src/ui/history.ts`, `panes.ts`, `swipe.ts` | Back/forward history, per pane, and two-finger swipes. |
| `src/ui/guide.ts` | The Guide page's text, and the instructions for agents. |
| `src/ui/markdown.ts` | A small, safe markdown renderer. |
| `src/ui/links.ts` | Labels for link chips, from the URL alone. |
| `src/ui/html.ts` | HTML escaping. |
| `src/ui/app.css` | All styles. |

## Conventions

- The worker is the only writer of storage; the UI asks it through requests.
- Keep logic pure and in testable modules (`model`, `refs`, `projects`, `notes`, `todofile`, `view`, `guide`, `history`, `swipe`), with a `*.test.ts` beside each.
- No native `<select>` or `<datalist>`; use the existing menus.
- Comments are one line.
- Keep the UI minimal: a new control has to earn its place.
- Stored data must still load in the version before: a user can roll back. Don't add to-do fields or statuses an older version would drop; a new value an older one reads as its default (such as a new list tab) is fine.

## Pull requests

Pull requests are open to collaborators only. Anyone can read them and comment, and anyone can open an issue; a change that an issue agrees on can be invited as a pull request.

For collaborators:

1. Branch from `main` and keep the change to one topic.
2. Add or update tests for logic changes; CI has to pass.
3. Update `README.md`, `docs/guide.md` and `CHANGELOG.md` (under **Unreleased**) when behaviour changes.
4. Open the pull request and fill in the template. `@zdraveski` reviews every change; it is squash-merged.

## Forks

Dandori is MIT licensed: you may fork it, change it and publish your own version. A fork cannot change this repository. If you publish a fork as an Orca plugin, give it its own name and `id` so it is not mistaken for Dandori.

## Releases

A release is a `vX.Y.Z` tag whose version matches `orca-plugin.json` and has a section in `CHANGELOG.md`. Orca installs every file of the tagged commit, so the tag does not go on `main` itself but on a child commit that holds only what the plugin needs:

```sh
git tag vX.Y.Z "$(.github/scripts/slim-tag.sh main)"
git push origin vX.Y.Z
gh workflow run release.yml -f tag=vX.Y.Z
```

The Release workflow runs from `main`: it checks that the tag is the slim child of `main`, runs every check, and publishes the GitHub release with its notes and a provenance attestation. The Orca plugin directory picks up the tag within an hour. Only the maintainer can push release tags.

A weekly workflow checks the latest Orca release and opens a pull request that moves CI to it when every check passes, or an issue when one fails.
