# Draft issue for stablyai/orca (not filed)

Two requests from a plugin that mirrors the Agent Dashboard. Filed as one issue, or split in two.

---

**Title:** Plugin/CLI: expose per-agent "unseen" state, and an official way to reveal a paired-server worktree in this window

**Orca version:** 1.4.284 (host API 1.10), macOS.

## 1. Expose whether an agent's result has been seen

The Agent Dashboard shows a finished agent under *Done* only while its pane is unseen
(`acknowledgedAgentsByPaneKey[paneKey] < agent.stateStartedAt`). That state is kept only in the renderer and in
`profile-state.db` (`ui.acknowledgedAgentsByPaneKey`; paired-server panes under `web-terminal-<paneKey>`). Nothing
public reports it:

- `orca worktree ps --json`: `unread` is `false` on every worktree while the dashboard shows 21 done ones.
  `agents[]` has `state`, `stateStartedAt`, `paneKey`, but no acknowledgement.
- `orca agent list`, plugin `agents.list` and `workspace.list {includeStatus}`: same.
- The plugin event `agent.status.changed` does not fire when a pane is viewed, so there is no way to learn that a
  Done agent became Idle.

A plugin that shows agent status (for example a tree of worktrees) can only copy the dashboard by opening Orca's
SQLite file read-only, which depends on the file layout and cannot see paired servers' own state.

**Request.** Add to each agent in `orca worktree ps --json` and plugin `workspace.list {includeStatus}` /
`agents.list`:

```json
{ "paneKey": "…", "state": "done", "stateStartedAt": 1796091599625,
  "unseen": true, "acknowledgedAt": 1796097498387 }
```

- `unseen`: exactly the dashboard's test (`state === "done"` and acknowledged before `stateStartedAt`), for top-level
  agents; `acknowledgedAt`: the stored value or `null`.
- A worktree-level `unseenAgentCount` (or an `unseen` roll-up) so a client need not walk the agents.
- A plugin event, e.g. `agent.acknowledged { paneKey, workspaceId, acknowledgedAt }` (and the reverse when a pane is
  marked unread), under the `agent:read` capability.
- For paired servers: say whose acknowledgement it is (the desktop client's), since the server has none of its own.

## 2. An official API to reveal a paired-server worktree in this window

The left sidebar opens a paired server's worktree in the current window attached to the server's live session
(`activateAndRevealWorkspace(id, { executionHostId: "runtime:<environmentId>" })`). No documented route does this for
a plugin:

- `workspace.open` accepts only this runtime's workspace ids (`no workspace has this id` for a server's).
- `orca worktree activate --environment X` and `orca terminal switch --environment X` move only the server's own
  window (`navigation: "host"`).
- `terminal.focus` refuses a server's terminal handle.

Pulse Tree currently calls the undocumented local runtime route `terminal.reveal { worktreeId, tabId, leafId,
executionHostId }` through Orca's bundled `RuntimeClient` (`ELECTRON_RUN_AS_NODE`, `app.asar.unpacked/out/cli/
runtime/client.js`), the same call the CLI makes as its fallback in `paired-terminal-desktop-reveal.js`. It works
today but breaks with any internal rename and needs a macOS app bundle.

**Request.** A host API call, available under `workspace:write`, for example:

```ts
"workspace.reveal": {
  params: { hostId: string, workspaceId: string, paneKey?: string },
  result: { navigated: boolean }
}
```

- `hostId` is a host from `orca host list` (an environment id included), `workspaceId` the id that host's own
  `workspace.list` gives, and `paneKey` an optional pane (an agent's `paneKey`) to select.
- Also let `workspace.list` take `hostId` (or `{ allHosts: true }`) so a plugin can list paired servers' workspaces
  through the same API instead of `orca worktree list --environment`.

## Why it matters

Both gaps force a plugin to copy private storage and internal routes. With (1) a plugin's *Done* can equal the
dashboard's by definition; with (2) opening a row from a plugin does what clicking the sidebar does, and viewing the
session acknowledges it through Orca's normal path.
