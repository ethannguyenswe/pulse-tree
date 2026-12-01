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

Result: **no supported path.** Pulse Tree keeps `worktree activate --environment` plus the notification.

How Orca's own window does it: its renderer is itself a client of the paired server and holds that
server's worktrees in its own store under an `executionHostId` of `runtime:<environmentId>`. Clicking one
runs the renderer's `activateAndRevealWorktree(id, {executionHostId})`, which switches the window's active
workspace locally and tells the server `worktree.activate {navigation:"caller", notifyClients:false}` so the
server does not open its own window. That code lives in the renderer; a plugin cannot call it.

What a plugin can reach, and what each did (live, against 172.16.1.30, "Open knowledge command"):

| Candidate | Result |
| --- | --- |
| `workspace.list` (host API) | Only this runtime's 83 worktrees, every `hostId` is `local`. No `runtime:…` row, though the typings allow one. |
| `workspace.open {workspaceId}` with the server's `identity:wt2:local:<key>` and with `<repoId>::<path>` | `action_failed: no workspace has this id`. It calls the local runtime's `worktree.activate`, which does not know the server's worktrees. |
| `terminal.focus {terminalId}` with a handle from `orca terminal list --environment` | `action_failed: no live terminal has this id`. Handles belong to the server that issued them. |
| `commands.run` | A fixed list of sidebar toggles and history back/forward; nothing opens a worktree. |
| `orca worktree activate --environment X --worktree identity:…` | Works, but the CLI sends `navigation:"host"`: the server opens it in **its own** window (`hostWindow:"requested"`). |
| `orca terminal switch/focus --environment X` | Also hardcodes `navigation:"host"`. |
| `orca file open --focus --environment X` | `navigation:"all"`; the CLI's own comment says it "moves only the host window, preserving paired viewers". Without `--focus` it is `caller`, which leaves views unchanged. |
| `orca environment`, `orca host`, `orca open` | No window, attach, connect or focus subcommand (see Section B). |
| `orca://` deep links via `shell.openExternal` | The app registers `pair`, `plugins`, `bot`, `skills/share` and `bots/share` only; none opens a worktree. |
| Raw RPC to the server with `navigation:"clients"` | Not attempted: the CLI cannot send it, it would need the pairing credentials from Orca's environment store, and nothing shows this window would react to the event. |

If Orca later adds `runtime:` rows to `workspace.list` (the typings already name the host id), `workspace.open`
with that row's id is the thing to try first; re-check after each Orca update.
