# Phase 0 — data findings

Collected against Orca 1.4.284, host API 1.10, from real CLI output and
`/Applications/Orca.app/Contents/Resources/plugins/types/orca-host.d.ts`. Paths redacted.

## A. Agent status per worktree

### CLI

`orca worktree list --json` (~45 fields/row) has **no** agent state. `workspaceStatus` is the board
column. Useful new fields: `hostId`, `identity{key,executionHostId,instanceId}`, `lastActivityAt`,
`projectId`, `childWorktreeIds`. The page carries
`hostScope{hostIds, omittedHostIds, omittedHostSelectors}`.

`orca agent list --json` — one row per agent (~0.3 s):

```json
{"orcaSessionId":"76d3…","kind":"terminal","agent":"claude","state":"working",
 "worktreeId":"<repoId>::<path>","hostId":"local","title":"…","updatedAt":1796091688435}
```

`--state` accepts `working | blocked | waiting | done`; help says `blocked` and `waiting` both mean
the agent needs a person.

`orca worktree ps --agent-wait --json` — one row per worktree: `status`/`sidebarStatus`, `unread`,
`liveTerminalCount`, `lastOutputAt`, `environment{id,name}`, and `agents[]` with `state`,
`stateStartedAt`, `mainAgent`, `subagents[]`, `programStatus`, `interrupted`. Seen pairings:
`working`+[working], `active`+[done], `active`+[], `inactive`+[]. Orca's roll-up can also emit
`permission`, `failed`, `monitoring`, `unconfirmed`, `interrupted`. The roll-up shows finished agents
as `active`, so **Done must come from the agent rows plus Orca's per-pane acknowledgement** (section "Done = unseen"; `unread` is only the fallback).

### Plugin host API

- `workspace.list {includeStatus:true}` (since 1.7): adds
  `status{state:"working"|"permission"|"done"|"active"|"inactive", unread, terminalCount, lastActivityAt}`
  and `hostId`. Built from `worktree.ps`, cached 1 s. Needs `workspace:read` (already granted).
  Local runtime only — paired servers are very likely absent (verify live).
- `agents.list {workspaceId?}` → `state:"working"|"blocked"|"waiting"|"done"`, `stateStartedAt`.
  Needs `agent:read`.
- Event `agent.status.changed` → `{workspaceListId, paneKey, state, mainAgent{state,outcome}, receivedAt}`.
  Needs the `agent:read` capability **and** `contributes.events: [{ "on": "agent.status.changed" }]`
  in the manifest. A panel receives it with `orca.on(...)`.
- `workspace.created`, `workspace.removed`, `workspace.changed` already used by the panel.
- There is no worker → panel push: the panel listens to events and asks the worker again.

## B. Hosts

`orca host list --json` returns three kinds:

```json
{"kind":"local","id":"local","machineName":"…","platform":"darwin"}
{"kind":"ssh","id":"ssh-…","name":"github-personal","connected":false}
{"kind":"environment","id":"c6482a97-…","name":"172.16.1.30","selector":"--environment 172.16.1.30"}
```

- `orca environment list --json` adds `runtimeId`, `endpoints[{kind:"websocket",endpoint}]`, `lastUsedAt`.
- Connection state of a paired server: `orca status --environment <name> --json` →
  `runtime{state:"ready",reachable:true,connectionState:"connected",appVersion}`.
- **No latency field anywhere.** CLI round-trip ≈ 0.2 s local, 0.4–0.6 s remote.
- Local `worktree list` / `agent list` / `ps` cover `local` plus SSH targets. Paired servers are listed
  under `hostScope.omittedHostSelectors` and need `--environment <name>`; this works today
  (70 and 119 worktrees from the two servers tested).
- Rows fetched with `--environment` say `hostId:"local"` from that server's view: the plugin must tag
  them with the environment's host id. Their paths are the remote machine's paths.
- `workspace.open` activates on the local runtime only. `orca worktree activate --environment X
  --worktree identity:<key>` asks that server to open it. Verified live (Phase 3): it answers
  `activated:true, hostWindow:"requested"`; the worktree opens in the **server's own window**, not in this
  one (this window's focused workspace does not change).
- No command reconnects a host: `orca --help`, `orca host --help` and `orca environment --help` offer
  list/name/rm (host) and add/list/show/rm/status/update/rollback/recover/stop/forget/cancel-stop (environment) only.
  Pulse Tree therefore shows no Reconnect button.
- No "hosts changed" event; poll.

## Status mapping (decided)

A worktree's status is its most urgent agent: needs > working > done > idle.

| Status | Source |
| --- | --- |
| `needs` | any live agent (or subagent) `blocked` / `waiting`; roll-up `permission`. Nothing else: Orca's Agent Dashboard buckets only `blocked`/`waiting` as `attention`, and its sidebar draws `failed` as a red dot and `interrupted` as a grey dot, not as attention |
| `working` | any live agent (or subagent) `working`, a `monitoring` one included; roll-up `working` or `monitoring` |
| `done` | a top-level agent `done` whose pane the user has not viewed since it finished: `max(acks[paneKey], acks['web-terminal-'+paneKey]) < stateStartedAt` (Orca's `unseen`; see "Done = unseen"). Fallback when Orca's state cannot be read: an agent `done` and the worktree `unread` |
| `idle` | everything else, including `failed`, `interrupted`, `unconfirmed`, `monitoring`, `active`, `inactive`, no agents, an agent that is no longer live (below), and a finished agent whose pane was already viewed. An agent the user stopped with Esc is `state:"done"`, `interrupted:true`, `mainAgent.outcome:"cancellation"` and the worktree's roll-up stays `active`: it is `done` while unseen, else `idle` |

## Open, to verify live in a dev plugin

1. Live shape of `workspace.list {includeStatus}` (does it reject the newer states?).
2. Whether `agent.status.changed` fires for SSH hosts (paired servers: assume not, poll).
3. ~~Opening a paired-server worktree into this window~~: answered above and in the next section: no plugin-reachable path exists.

## How Orca itself buckets agent states (read from the app bundle, Orca 1.4.284)

- Main process (`runtime-worktree-agent-rows`): the roll-up is `permission` when any agent is `blocked` or
  `waiting`; then `failed`, `working`, `monitoring`, `unconfirmed`, `interrupted`, `done`, else the stored
  status (`active` / `inactive`). `interrupted`/`failed` here come from the agent's own outcome.
- Sidebar `StatusIndicator`: `permission` gets the attention icon; `failed` a red dot; `interrupted` a grey
  dot; `working`/`monitoring` a spinner; `done`/`active` green.
- Agent Dashboard: a row's `bucket` is `attention` only for dot state `blocked`/`waiting`; `working` and
  `monitoring` are `working`; `done` is `done` while unseen, else `idle`.
- **Liveness.** Only a live agent counts in the roll-up: not `done`, and either owned by a structured chat or
  heard from within 30 minutes (`D = 18e5` ms, measured from its last evidence, `updatedAt` in `ps`). A
  `working` agent (`workingMode:"monitoring"` too) quiet for longer leaves the worktree `active`; so does a
  stale `blocked`. Seen live: `p3-http` and `p3-gateway` on 172.16.1.30 (`working`/`monitoring`, main agent
  `done`, last heard 293 and 373 minutes ago) are `active` in Orca. A live monitoring agent is bucketed
  `working` by the dashboard (`monitoring` → `working`). Pulse Tree applies the same 30-minute test; a
  subagent takes its parent's clock; an agent with no `updatedAt` counts as live.
- So Orca asks the user for attention only on `blocked`/`waiting`/`permission`. Pulse Tree mirrors that.

## Opening a paired-server worktree in this window (searched 2026-12-01, Orca 1.4.284, host API 1.10)

Result: **there is a route, found in the second search.** The first search stopped at the plugin host API and the
CLI's documented commands and missed one call the CLI itself makes.

### What Orca's left sidebar does

Its renderer is a client of each paired server and keeps that server's worktrees in its own store, owned by the
execution host `runtime:<encodeURIComponent(environmentId)>` (`execution-host`: ``runtime:${encodeURIComponent(e)}``).
A click runs `activateAndRevealWorkspace(id, {executionHostId})` -> `activateAndRevealWorktree`, which sets the
window's active worktree locally (`setActiveWorktree(id, executionHostId, ...)`) and, for the server's runtime,
tells the server `worktree.activate {notifyClients:false, navigation:"caller"}` so the server does not move its
own window. Orca's "worker" rows (bots / orchestration) open the same way: `activateAndRevealWorkspace(id,
{executionHostId: hostId, revealInSidebar:false})`. A "worker" is an agent session (see GLOSSARY: Agent session).

### The route a plugin can use

The `orca` CLI, when a paired server does not confirm showing a terminal, calls the **local desktop runtime**:

```js
// cli/terminals/paired-terminal-desktop-reveal.js
desktop.call('terminal.reveal', { worktreeId, tabId, leafId, executionHostId: toRuntimeExecutionHostId(environment.id) })
```

`terminal.reveal` (main: `revealTerminalPane`) is accepted only from callers on this machine (`clientKind`
undefined). It makes this window show that worktree under the server's host and select the pane. The CLI exposes
it only as that fallback (`orca terminal switch --environment X` first asks the server's window, which confirms,
so the fallback never runs). Pulse Tree's worker calls it directly with Orca's own `RuntimeClient`:
`ELECTRON_RUN_AS_NODE=1 <App>/Contents/MacOS/Orca -e <script>`, the way `bin/orca` starts its CLI, with
`require('<App>/Contents/Resources/app.asar.unpacked/out/cli/runtime/client.js')`.

Arguments: `worktreeId` is the server's worktree id (`<repoId>::<path>`, what `worktree ps` calls `worktreeId`).
`tabId`/`leafId` are the two halves of an agent's `paneKey` in `orca worktree ps --environment X` (`<tabId>:<leafId>`;
a structured chat is `structured-agent-session-claude_…:<uuid>`), or `tabId`/`leafId` of a row of
`orca terminal list --environment X --worktree identity:<key>`. Pane choice: the agent that is working or waiting,
then the most recent one; with no agent, the terminal that wrote last; with neither, there is nothing to reveal and
the server's own window is asked instead (`worktree activate`), with a notification.

Live (172.16.1.30 "Open knowledge command", 100.96.105.58 "Rewrite beat drums cocos"; this window showed Pulse
Tree's own worktree first): `terminal.reveal` answered `navigated:true` and `workspace.readContext` then named the
server's worktree. Three of three repeats switched; one earlier attempt answered `navigated:false`, which falls
back to the server window. Revealing a structured chat tab and a terminal tab both answered `navigated:true`.

### Routes that do not work (tried live)

| Candidate | Result |
| --- | --- |
| `workspace.list` (host API) | Only this runtime's worktrees, every `hostId` is `local`; no `runtime:…` row. |
| `workspace.open {workspaceId}` with the server's `identity:wt2:local:<key>` or `<repoId>::<path>` | `action_failed: no workspace has this id` (local runtime `worktree.activate`). |
| `terminal.focus {terminalId}` with a server terminal handle (host API) | `action_failed: no live terminal has this id`. |
| `commands.run` | A fixed list of toggles and history back/forward. |
| `orca worktree activate` / `terminal switch` / `file open --focus` with `--environment` | The CLI sends `navigation:"host"` (or `"all"`/`"caller"`): only the server's window moves. |
| `orca://` links | `pair`, `plugins`, `bot`, `skills/share`, `bots/share` only. |

### Fragility

The route depends on Orca's internal client module path and on `terminal.reveal`, which are not documented API.
It needs a macOS app bundle (`.app/Contents`). When anything in it fails, Pulse Tree asks the server's window and
shows the notification. Re-check after each Orca update.

## Done = unseen (Orca 1.4.284, checked live 2026-12-01)

Orca's Agent Dashboard files a finished agent under `done` only while its pane is **unseen**:
`acknowledgedAgentsByPaneKey[paneKey] ?? 0 < the agent's stateStartedAt`. The renderer's `acknowledgeAgents` stores
`max(Date.now(), turnStart)` when the user views the pane, clicks the agent in the dashboard, or marks the worktree
read. It is a different thing from the worktree's `unread` mark: every `unread` in `ps` was `false` while the
dashboard showed 21 done worktrees.

- **Source.** Only in Orca's profile state: `<userData>/profiles/<active profile>/profile-state.db`, table
  `profile_state_documents`, row `domain = 'ui'`, JSON `payload.acknowledgedAgentsByPaneKey` (a map of pane key to
  ms; ~100 entries, ~10 KB). Neither `orca worktree ps` / `agent list` nor the plugin API (`workspace.list
  {includeStatus}`, `agents.list`) exposes it. A paired server's panes are keyed `web-terminal-<paneKey>`; the
  `paneKey` (`<tabId>:<leafId>`) is on each top-level agent of `ps`.
- **Profile.** `<userData>` is `$ORCA_USER_DATA_PATH` if set, else the platform default (macOS `~/Library/Application
  Support/orca`, Linux `$XDG_CONFIG_HOME` or `~/.config` + `/orca`, Windows `%APPDATA%\orca`). The active profile
  is `activeProfileId` in `orca-profile-index.json` (or `.bak`), default `local-default`.
- **How it is read.** The worker runs `sqlite3 -readonly <db> "select coalesce(json_extract(payload,
  '$.acknowledgedAgentsByPaneKey'),'{}') ..."` (`/usr/bin/sqlite3`, shipped with macOS). `-readonly` opens the WAL
  database without a write lock, so Orca's writer is never blocked, and it sees what is still in the log; `immutable`
  would skip the log and show a stale map, so it is not used. `node:sqlite` was not chosen: the worker's Node version
  is Orca's choice. A read takes ~7 ms and is shared for 1 s. Any failure (no `sqlite3`, no profile, no `ui` row)
  leaves the map unavailable and Done falls back to "finished agent + worktree unread".
- **Rule in Pulse Tree.** Done = a top-level (not subagent) `done` agent with a pane key and `stateStartedAt`
  (the raw top-level value, not `mainAgent`'s) that is unseen. Needs, working and the 30-minute liveness test are
  unchanged and come first.
- **Live updates.** Orca fires no event when a pane is acknowledged (`agent.status.changed`, `workspace.changed`
  are not sent), and `fs.watch` on the profile folder reports nothing because Orca rewrites the fixed-size WAL in
  place. The worker therefore polls the `mtime`/size of `profile-state.db` and `-wal` with `fs.watchFile` (1 s, a
  `stat`), waits 300 ms, reads the map, and posts `acks.changed` to the panel only if the map changed (the file also
  changes for unrelated saves). Seen live: a pane viewed at t, the ack in the database ~2 s later, the panel
  told ~1.5 s after that. The panel reloads and asks the paired servers again. Orca stops an idle worker after 5
  minutes, so the panel sends `acks.watch` every minute while visible (it also re-arms the watcher).
- **Viewing.** Orca counts a pane as viewed only with its window focused and the user in the pane. Opening a worktree
  with `orca worktree activate` or `terminal switch` from the CLI did not write an acknowledgement; `tree.open`
  on a paired server's worktree (Pulse Tree's own open, which reveals the session's pane) did, within 2 s. Opening a
  worktree whose agent pane is not the one on screen did not.
- **Scan (2026-12-01, 3 hosts: this machine, 172.16.1.30, 100.96.105.58).** Pulse Tree's worker answer against the
  rule computed independently from fresh `ps` dumps and the map: 21 done worktrees (1 + 19 + 1) on both sides, 0
  mismatches; after four panes were viewed, 17 and 17, 0 mismatches. Orca's sidebar badge for the Agent Dashboard
  counts agents, not worktrees, and was not used as the reference.

## Worktree menu: create and delete from the CLI (Orca 1.4.284, checked live 2026-12-01)

What `orca worktree create`, `rm`, `set` and `agent installed` do, for the New Child Worktree and Delete dialogs.

- **Dirtiness is not in the CLI.** `worktree list/show/ps` carry no changed-files count. Orca's dialog counts them in its renderer
  (`git status`); a plugin can only run `git -C <path> status --porcelain` itself, which works only where the path is on this
  disk (this machine). SSH and paired-server worktrees show "Changes could not be checked", as Orca does when it cannot check;
  Git's own refusal covers them (below).
- **`worktree rm --worktree <selector> [--force] [--delete-branch]`.** `--force` only waives Git's refusal ("does not force
  branch deletion"); `--delete-branch` attempts a *safe* delete: a branch Orca cannot prove merged is kept. Orca's dialog says
  "Deletes the worktree, local changes, and its branch if merged", which is `--delete-branch` on every delete. Without
  `--force`, a worktree with changes fails with exit 1 and `error.message` `Failed to delete worktree at <path>. ?? scratch.txt`
  (the `git status` line); with `--delete-branch` a branch with no extra commits was deleted, so it counts as merged.
  Selectors that work for `rm`: `identity:<key>` and `id:<repoId>::<path>`; with `--environment <id>` they are looked up on that
  server (`selector_not_found` for an unknown one, no side effect).
- **Which refusals "Force delete" can overrule** is decided by Orca's renderer from the error text (`removal` module): changes
  (`Worktree has uncommitted or untracked changes`, `contains modified or untracked files`, a `git status` line), running
  agent sessions (`Refusing to remove worktree with running agent sessions:`), PTYs that did not stop, submodules, an orphan
  directory, a missing registration. A locked worktree (`Worktree is locked by Git.`) cannot be forced. Pulse Tree ports that
  table to `forceReason` in `src/worktrees.ts`.
- **Children.** Orca's Delete dialog offers "Detach and keep child workspaces": each direct child becomes top-level
  (`orca worktree set --worktree <child> --no-parent`), then the parent is removed. Without it ("Delete all", the nested
  dialog) the descendants are removed deepest first, all forced ("including uncommitted changes").
- **`worktree create --repo id:<repoId> --name <n> --parent-worktree <selector> [--agent <id> [--prompt <text>]]`.** Without
  `--repo` the CLI infers the project from its own working directory, which a worker does not have, so the panel passes the
  parent's `repoId`. `--parent-worktree` is looked up in the new worktree's environment, so a paired server needs only
  `--environment <id>`, no `--parent-environment`. The answer is `result.worktree` (`id`, `identity.key`, `parentWorktreeId`);
  `--agent` also starts the agent in the new worktree's first terminal (its title became the prompt's gist). Orca turns the name
  into a folder and branch name (anything but letters, numbers and `._-` becomes `-`) and only refuses a name with nothing left
  (`Invalid worktree name`).
- **`agent installed [--worktree <selector>] [--environment <id>]`** lists the agents that host can start (`id`, `name`,
  `default`); the list differs per host (this machine: claude, claude-agent-teams, cursor, hermes; 172.16.1.30: claude,
  claude-agent-teams, cursor).
- **Errors.** With `--json` a failure is `{ok:false, error:{code, message, data:{nextSteps}}}` on stdout, exit 1; the message is
  often only the code (`selector_not_found`, `repo_not_found`), and `nextSteps[0]` says more. Without `--json` the code and
  "Next step:" lines go to stderr.
- **Plugin plumbing.** A panel `plugin.request` waits 30 s by default and 120 s at most (`timeoutMs`), so no single command may
  outlast that. A worker handler that throws reaches the panel wrapped (`… answered worktree.createChild with action_failed:
  <message>`), so create and delete answer with `{ok:false, message}` instead.
- **Opening the new worktree** uses the existing `tree.open`: `workspace.open` on this machine (checked: `workspace.readContext`
  named the new worktree right after), the `terminal.reveal` route for a paired server.
- **Not tested live: create and delete on a paired server.** Both servers hold other people's large game repos; a worktree there
  would mean a full checkout and setup hooks on their machine. Only read-only and no-side-effect calls were run against
  172.16.1.30 (`agent installed`, `rm`/`create` with a nonexistent selector or repo, which answered `selector_not_found` /
  `repo_not_found` through `--environment`).
