# Pulse Tree for Orca

> Fork of [woodfishhhh/better-project-tree](https://github.com/woodfishhhh/better-project-tree) (MIT). What this fork adds: every Orca host (this machine, SSH targets, paired servers) in one tree, per-worktree agent status (needs you / working / done / idle) with one-click status chips, a "needs you" bar, a host scope for one-click triage of a single machine, a right-click worktree menu (New Child Worktree…, Delete…), and a left-panel alternative (a button hides Orca's own sidebar).

Your Orca hosts, projects and worktrees as a VS Code-style explorer tree, with indent guides that make every level easy to follow, and each worktree's agent status at a glance.

| The tree | A host scope (build-01, Done) |
| --- | --- |
| <img src="docs/screenshot.png" width="300" alt="Pulse Tree panel with sample data: a filter box and toolbar, four status chips with counts, a bar saying two worktrees need you, the MacBook host expanded with a status column, two paired servers online and one SSH host offline"> | <img src="docs/screenshot-scope.png" width="300" alt="Pulse Tree panel with sample data in a host scope: a bar reading build-01, Done, 3 with Mark all seen and a close button, the other hosts collapsed, and build-01's three done worktrees as a flat list with their project, age and glyph"> |

Both screenshots use made-up sample data (see [Development](#development)).

## Features

- **Hosts.** This machine, SSH targets and paired Orca servers each get a row showing whether the host is online or offline and a count for each agent status; this machine comes first and the rest are sorted by name. An offline host stays browsable: its worktrees show the status they had when the host was last reachable (muted, and never counted as "needs you").
- **Folders.** Projects are grouped by the folder they live in, and a chain of single-child folders collapses into one row (`~/Desktop/esheep`), like VS Code's compact folders.
- **Indent guides.** One vertical line per level; the guide of the level that holds the selected row is darker.
- **Worktrees.** A project with a single worktree is one row you click to open, with its branch beside it. A project with several expands into child rows: the primary worktree first, child worktrees under their parent.
- **Current worktree.** When you switch worktrees in Orca, the tree expands to it and highlights it.
- **Agent status.** Every worktree has a status column with a different glyph shape per status, so colour is not the only cue: a filled dot is **needs you**, a spinning ring is **working**, a check mark is **done**, an empty circle is **idle**. A worktree takes the status of its most urgent agent session. As in Orca, only a session that is blocked or waiting for you counts as needs you; a failed or interrupted session does not. **Done** follows Orca's Agent Dashboard: a finished session stays done until you have viewed its pane in Orca (Orca's per-pane "seen" record), not merely until you have looked at the worktree. Viewing the session turns it idle.
- **Needs you.** Only this status is amber, and the whole row is highlighted. A bar at the top counts the worktrees that need you; **Jump** takes you to the next one. Offline hosts are not counted.
- **Status chips.** A row of four chips under the toolbar (needs you, working, done, idle) looks like the summary chips on a host row: a glyph and a count. The counts cover worktrees on online hosts and ignore the current filter; a zero is muted. **Click** a chip to show or hide that status. **Alt+click** (Option on macOS; Alt+Enter from the keyboard) shows only that status. While any status is hidden, an **All** chip appears at the end to show them all again; a hidden status is dimmed with a dashed outline. The row is hidden when agent status cannot be read. Status never expands or collapses the tree on its own.
- **Host scope.** On a host row, each status count is a button. **Click** one (say, the ✓ on `build-01`) to look at just that host's worktrees with that status; **click it again**, press **Esc** or the ✕ in the scope bar to go back. The scope replaces the global status chips while it is open (they are not combined, and the global selection is not changed or stored), and the other hosts stay as collapsed rows whose counts you can click to switch scope. **Alt+click** (Option on macOS; Alt+Enter from the keyboard) adds or removes a status in the scope, and leaves it when none is left. Clicking a global chip, or any host row, also leaves it. The scope bar reads `build-01 · ✓ Done · 3` (several statuses show as glyphs only) with **Mark all seen** and ✕. Inside, the host's worktrees are one flat list, most recent status change first: name, project (muted), age and status glyph, in the same 22px rows and status column as the tree; the text filter still applies. A worktree stays in the list until you leave the scope even when its status changes (it shows its new glyph, muted), so viewing a done one does not make it vanish under your pointer. **Mark all seen** runs `orca worktree set --read` for every listed worktree (on a paired server with `--environment`), as Orca's Mark Read does; a few at a time, no confirmation, and failures show as a notification. Once Orca has recorded them as viewed, done turns idle. **n** and **p** select the next or previous listed worktree and open it; **Jump** does the same while scoped. Offline hosts have no scope (their status is only last-known). Leaving puts back the tree, its scroll position and your selection; the stored collapse state is never touched.
- **Open paired-server worktrees in this window.** Clicking a worktree on a paired server shows it here, wired to the agent session already running there (preferring one that is working or waiting for you, else the most recent; with no agent, the terminal that wrote last), like clicking it in Orca's own sidebar. See [Caveats](#caveats).
- **Worktree menu.** Right-click a worktree row (or select it and press Shift+F10 or the menu key). The menu is drawn in Orca's own style: ↑↓ to choose, Enter to confirm, Esc to close and return focus to the row. Other rows (hosts, folders, projects with several worktrees) have no menu.
  - **New Child Worktree…** asks for a name (required, same rules as Orca), an agent (defaults to `claude`; the list is what Orca has installed on that host, and you can start none) and an optional prompt. It creates the worktree with `orca worktree create --parent-worktree …` and opens it in this window. Not offered for folder projects.
  - **Delete…** reads "Delete with Descendants…" when the worktree has children. It is greyed out for a primary worktree (or a folder project's root) with "Primary worktree — can't be deleted. Remove the project instead." and shows "Deleting…" while it runs. The confirmation copies Orca's own dialog: on this machine it first counts uncommitted changes with `git status` and warns you; if Git refuses (changes, a running agent session and so on) a **Force delete** button appears; with children you can delete them all, or tick "Detach and keep child workspaces" to delete only this worktree and make its children top-level. The branch is deleted only if it is merged, as in Orca.
  - Both work on paired servers (the commands take `--environment`). Pulse Tree cannot see changes on a server, so Force delete appears only after Git refuses. Failures show as a notification with the command line's own words.
- **Live updates.** Local and SSH hosts refresh from events (`agent.status.changed`, worktree created, removed or changed). After you view a session in Orca, a done worktree turns idle in about 1–3 seconds. Paired servers send no events, so the panel asks them again every 5 seconds while it is visible, and stops while hidden. An update replaces only what changed: scroll position, selection and collapse state stay put. A refresh button remains as a manual fallback.
- **Expand/collapse.** One toolbar button toggles between expand all and collapse all. Collapse state is saved.
- **Keyboard.** ↑↓ move, ← collapses or goes to the parent, → expands or enters the first child, Enter or Space opens, Home/End jump to the first or last row. In a host scope: n / p open the next / previous listed worktree, Esc leaves.
- **Text filter.** Type in the box at the top: matches are shown together with their parent folders.
- **Sidebar toggle.** The rightmost toolbar button shows or hides Orca's own left sidebar, so this tree can replace it.
- **Unread dots.** Used only when agent status is unavailable: a small dot marks unread worktrees (or the collapsed parent that holds one), and "done" falls back to "an agent finished and the worktree is unread".

The panel's own text is in English, or in Chinese when the system language is Chinese.

## Install

Needs Orca 1.4.248 or later.

```sh
orca plugin install ethannguyenswe/pulse-tree
```

Orca lists the permissions the plugin asks for and a fingerprint. Run the command again with `--approve <fingerprint>` to accept them. Then click the folder icon "Pulse Tree" in the right sidebar's activity bar.

## Permissions

| Permission | What it is used for |
| --- | --- |
| `trusted-worker` | The worker runs outside the sandbox so it can do the following. **Read Orca's UI state, read-only:** it runs the system `sqlite3 -readonly` on the active profile's `profile-state.db` in Orca's user-data folder, takes only `ui.acknowledgedAgentsByPaneKey` (which agent sessions you have viewed), and checks the file's and its `-wal`'s modification time every second to notice changes. It never writes and never locks; if it cannot read the file, "done" falls back to "finished and unread". **Run the local `orca` CLI:** `orca host list` (hosts), `orca repo list` and `orca worktree list` (projects and worktrees), `orca worktree ps` (agent status), each with `--environment <name>` for a paired server; `orca status --environment` to tell whether a server is online. **Open a paired-server worktree:** it finds the session with `orca worktree ps` and `orca terminal list` (both with `--environment <name>`), then calls the local `terminal.reveal` through Orca's own runtime client (Orca's executable started with `ELECTRON_RUN_AS_NODE`); if that fails it falls back to `orca worktree activate --environment <name>`. |
| `workspace:read` | List worktrees and receive worktree created, removed and switched events. |
| `agent:read` | Read agent status and receive `agent.status.changed` events. (The "viewed" record is not in the plugin API; see the `trusted-worker` row.) |
| `workspace:write` | Open a worktree when you click it; show or hide the left sidebar. The menu's New Child Worktree and Delete run `orca worktree create`, `orca worktree rm` and `orca worktree set --no-parent`, and a host scope's Mark all seen runs `orca worktree set --read` (each with `--environment <name>` on a paired server) and list the agents you can pick with `orca agent installed`. Before you confirm a delete of a worktree on this machine, it runs `git -C <path> status --porcelain` (read-only) to count uncommitted changes. |
| `storage:own` | Remember which nodes are collapsed and the status chip selection. |
| `notifications:show` | Show a notification when opening, creating or deleting a worktree fails, with the command line's own words. |

If the `orca` CLI cannot be found, the plugin falls back to the plugin API's `workspace.list`. The tree still shows, but without child worktrees, unread dots, agent status or other hosts, and the panel says so at the bottom.

## Caveats

- **macOS-only internals.** Two things reach beyond the public plugin API and are macOS-only: opening a paired-server worktree in this window (the `terminal.reveal` route needs the macOS app bundle, `.app/Contents`, and relies on an internal client module of Orca, not a documented API) and reading the "viewed" record from `profile-state.db` with the system `sqlite3`. Both fail safely. If `terminal.reveal` fails, the server opens the worktree in its own window and a notification says so. If the database cannot be read, "done" falls back to "an agent finished and the worktree is unread". Everything else works on any platform Orca supports.
- **No reconnect button.** Orca has no command to reconnect a host, so an offline host row has none.
- **Tested on Orca 1.4.284** (host API 1.10). Internal paths can change between Orca releases; the first thing to re-check after an update is opening a paired-server worktree.
- Create and delete on a paired server were not exercised end to end, since that would check out real repositories on someone else's machine; only commands with no side effects were run against one.

## Why it is on the right

Orca's plugin API cannot change the left sidebar; a plugin panel can only live in the right sidebar. So this plugin draws a new tree on the right and gives you a button that hides the original left sidebar.

## Patching Orca's own left sidebar (macOS, optional)

`native-sidebar/` holds a patch that changes Orca's own left sidebar to lay out levels the way the VS Code explorer does:

- Every child sits one step (18px, one icon wide) to the right of its parent, worktree cards included, so everything under one parent lines up on the left.
- Every expanded group and project gets a vertical line from under its icon down to its last row.
- The guides above the current worktree are darker, so you can see at a glance which project and group it belongs to.

| Before | After the patch |
| --- | --- |
| <img src="docs/native-sidebar-before.png" width="285" alt="Orca sidebar before: esheep's projects sit almost flush with it"> | <img src="docs/native-sidebar-after.png" width="285" alt="Orca sidebar after: every child one step right of its parent, guides under groups and projects, the active path darker"> |

```sh
./native-sidebar/patch-orca.sh apply     # patch, then quit Orca with Cmd+Q and reopen it
./native-sidebar/patch-orca.sh status    # show whether Orca is currently patched
./native-sidebar/patch-orca.sh restore   # put the original back
```

How it works:

1. It downloads the Orca source for the installed version (the `v<version>` tag), applies `sidebar-indent-guides.patch` and builds only the UI part (the renderer).
2. The first time, it backs up the original `app.asar` and renderer folder to `~/Library/Application Support/orca-sidebar-patch/backup/`.
3. It swaps the renderer folder inside `Orca.app`, then uses `asar-renderer.cjs` to rewrite the file index for that one folder in `app.asar`. No other file changes by a single byte.

Every Orca update overwrites the patch; run `apply` again. If a new version changes the sidebar code so the patch no longer applies, the script exits with an error and changes nothing.

Needs git, Node 24 and corepack (pnpm). The first run installs dependencies and takes about 3–5 minutes.

The same patch has also been submitted to Orca's own repository (stablyai/orca); once merged you will not need to apply it.

## Development

```sh
orca plugin dev watch .     # load this folder into Orca; reloads on save
orca plugin test .          # unit tests: tree building, filtering, keyboard navigation, menu rules, command arguments
npx -p typescript@5 tsc -p . --noEmit
orca plugin validate .
orca plugin shot local.pulse-tree --width 360 --out shot.png   # capture the panel as Orca draws it (with your own data)
```

The README screenshots are not from a real machine: `docs/dev/screenshots/` renders this repo's panel code in headless Chrome against made-up sample data (`MacBook`, `build-01`, `build-02`, `github-personal`), so no real host names or addresses appear. `docs/dev/screenshots/shoot.sh` rebuilds both PNGs (needs Google Chrome and `npx`); nothing of it is loaded by the plugin. `docs/dev/screenshots/store.sh` composes those two PNGs into `images/` (the cover and screenshots that `orca-plugin.json` gives the Orca plugin page).

Terms (Host, Worktree, Agent session, Agent status, Needs you, Done, …) are defined in [GLOSSARY.md](GLOSSARY.md). The design is in [docs/design/multi-host-spec.md](docs/design/multi-host-spec.md), with the data the design rests on in [docs/design/data-findings.md](docs/design/data-findings.md).

Code structure:

| File | What it holds |
| --- | --- |
| `src/worker.ts` | Worker entry: `tree.load`, `tree.open`, `worktree.createChild`, `worktree.delete`, `worktree.markRead`, `sidebar.toggle` and the other handlers |
| `src/source.ts` | Reading data: the `orca` CLI first (hosts, worktrees, agent status, polling and opening paired-server worktrees), falling back to `workspace.list` |
| `src/acks.ts` | Reads Orca's "viewed" record from `profile-state.db` (read-only) and watches it for changes |
| `src/actions.ts` | What the menu and the host scope run: create, delete, detach children, mark read, count uncommitted changes, list installed agents |
| `src/worktrees.ts` | Pure functions: menu rules, arguments for each command, name validation, which Git refusals can be forced, parsing CLI results and errors |
| `src/hosts.ts` | Pure functions: split worktrees by host, use last-known data for offline hosts |
| `src/parse.ts` | Validates the JSON the CLI and the host return, and maps agent states to a status |
| `src/tree.ts` | Pure functions: build the tree from projects and worktrees |
| `src/types.ts`, `src/protocol.ts` | Shared types, and the messages between worker and panel |
| `src/node-shims.d.ts` | Type declarations for the few Node modules the worker imports |
| `src/panel/main.ts` | Panel entry: state, events, input |
| `src/panel/rows.ts` | Pure functions: visible rows, filtering, status chip logic, host scope (state changes, flat list, kept rows), Jump order, guide highlight, keyboard navigation |
| `src/panel/view.ts`, `style.ts`, `icons.ts` | DOM rendering, styles, icons (including the status glyphs) |
| `src/panel/contextMenu.ts`, `dialogs.ts` | The worktree right-click menu, and the New Child Worktree and Delete dialogs (focus trap, keyboard) |
| `src/panel/i18n.ts` | The panel's text, in English and Chinese |
| `src/*.test.ts`, `src/panel/rows.test.ts` | Unit tests for acks, parse, tree, worktrees and rows |
| `docs/dev/screenshots/` | Sample data and the headless-Chrome script behind the README screenshots (dev only, not part of the plugin) |

## License

MIT
