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
as `active`, so **Done must come from the agent rows plus `unread`**.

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
| `done` | an agent `done` and the worktree `unread` |
| `idle` | everything else, including `failed`, `interrupted`, `unconfirmed`, `monitoring`, `active`, `inactive`, no agents, an agent that is no longer live (below), and a finished agent that is already read. An agent the user stopped with Esc is `state:"done"`, `interrupted:true`, `mainAgent.outcome:"cancellation"` and the worktree's roll-up stays `active`: it is `done` while unread, else `idle` |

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
