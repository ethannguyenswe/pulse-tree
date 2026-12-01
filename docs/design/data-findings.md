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
| `needs` | any agent (or subagent) `blocked` / `waiting`; roll-up `permission`. Nothing else: Orca's Agent Dashboard buckets only `blocked`/`waiting` as `attention`, and its sidebar draws `failed` as a red dot and `interrupted` as a grey dot, not as attention |
| `working` | any agent (or subagent) `working`; roll-up `working` |
| `done` | an agent `done` and the worktree `unread` |
| `idle` | everything else, including `failed`, `interrupted`, `unconfirmed`, `monitoring`, `active`, `inactive`, no agents, and a finished agent that is already read. An agent the user stopped with Esc is `state:"done"`, `interrupted:true`, `mainAgent.outcome:"cancellation"` and the worktree's roll-up stays `active`: it is `done` while unread, else `idle` |

## Open, to verify live in a dev plugin

1. Live shape of `workspace.list {includeStatus}` (does it reject the newer states?).
2. Whether `agent.status.changed` fires for SSH hosts (paired servers: assume not, poll).
3. ~~Opening a paired-server worktree into this window~~: answered above (it opens in the server's window).

## How Orca itself buckets agent states (read from the app bundle, Orca 1.4.284)

- Main process (`runtime-worktree-agent-rows`): the roll-up is `permission` when any agent is `blocked` or
  `waiting`; then `failed`, `working`, `monitoring`, `unconfirmed`, `interrupted`, `done`, else the stored
  status (`active` / `inactive`). `interrupted`/`failed` here come from the agent's own outcome.
- Sidebar `StatusIndicator`: `permission` gets the attention icon; `failed` a red dot; `interrupted` a grey
  dot; `working`/`monitoring` a spinner; `done`/`active` green.
- Agent Dashboard: a row's `bucket` is `attention` only for dot state `blocked`/`waiting`; `working` and
  `monitoring` are `working`; `done` is `done` while unseen, else `idle`.
- So Orca asks the user for attention only on `blocked`/`waiting`/`permission`. Pulse Tree mirrors that.
