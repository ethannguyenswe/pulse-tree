# Pulse Tree — multi-host & agent status: design spec

Status: approved design, not yet implemented. Phase 0 done: see [`data-findings.md`](data-findings.md).
Decisions from the 2026-12-01 review are in §9 and override anything above them. Terms: [`GLOSSARY.md`](../../GLOSSARY.md).
Visual reference: [`multi-host-prototype.html`](multi-host-prototype.html) — open it in a browser; every control works.
Prompts for coding agents, one per phase: [`agent-prompts.md`](agent-prompts.md).

## 1. Goal

Developers use Orca to run many agents across several machines. Pulse Tree today shows one host
and a plain unread dot. This change lets one panel answer, at a glance:

1. **Which worktrees need me right now**, on any host — the loudest signal in the panel.
2. What is working, done, or idle — visible, but quiet.
3. Which hosts are online, with each host collapsible to a single summary row.

## 2. What the prototype is (and is not)

The prototype is a standalone HTML mock. Treat it as the source of truth for **layout, states,
colours, icons and interaction**, not for code structure.

| In the prototype | Spec or mock? |
| --- | --- |
| The right-hand panel (toolbar, filter popover, attention bar, tree, footer) | **Spec** — implement this |
| Editor area on the left, Orca status bar, light/dark toggle, toast | Mock context only; do not build |
| Host names, latency, worktree statuses, ages | Sample data |
| Refresh flipping two statuses | Demo of live updates; real data comes from Orca |
| Row height 24px, lucide-style 24-grid icons | Keep the plugin's existing 22px rows and 16-grid icon style (see §6.8) |

## 3. Non-goals — keep as is

- `native-sidebar/` patch: untouched.
- Right-click background colour menu (`colorMenu.ts`) and inherited tints: keep working.
- Current-workspace highlight (`.row.current`), indent guides and active-guide darkening.
- Keyboard model in `rows.ts` (↑ ↓ ← → Enter Space Home End).
- EN/ZH strings via `i18n.ts`; every new string needs both.
- Colours still come from Orca theme variables where one exists (`--orca-*`).

## 4. Phase 0 — data discovery (blocks phases 2 and 3)

The UI needs two facts the plugin does not read today. Before writing feature code, find out
where Orca exposes them and write the answer to `docs/design/data-findings.md`.

**A. Agent status per worktree.** Orca's own left sidebar already shows an *Agent Dashboard* with
per-state counts (amber / green / grey), so the data exists somewhere. Check, in order:
- raw output of `orca worktree list --json` (fields beyond those `parse.ts` reads today);
- `orca --help` and sub-command help for anything about agents, terminals or sessions;
- the plugin host API (`orca.host.call(...)`, events the worker can subscribe to) and its types
  in `node_modules`/the `orca` module declarations.

**B. Hosts / machines.** Orca's status bar shows "3 machines ok". Find how machines are listed,
how a worktree is tied to a machine, how connection state is reported, and whether `tree.open`
can open a worktree on a remote machine.

Record for each: command or API, sample JSON (redact paths if needed), field names, how often it
changes, and whether there is an event or only polling. Then propose the mapping below and
**stop and report** before implementing.

Proposed status mapping (hypothesis — confirm or correct in Phase 0):

| Status | Meaning | Likely source |
| --- | --- | --- |
| `needs` | Agent is blocked on the user (permission prompt, question, error) | agent waiting state |
| `working` | Agent is running | agent busy state |
| `done` | Agent finished and the user has not looked yet | finished + `isUnread` |
| `idle` | No agent, or finished and already seen | everything else |

If no status source exists, ship phases 1 and 3 and keep the unread dot (see §5 fallback).

## 5. Data model (target)

Extend `src/types.ts`; keep every parser defensive like `parse.ts` does today.

```ts
export type WorktreeStatus = 'needs' | 'working' | 'done' | 'idle'

export interface HostInfo {
  readonly id: string
  readonly name: string            // "Local Mac", "build-01"
  readonly kind: 'local' | 'ssh' | 'environment' // laptop icon for local, server icon otherwise
  readonly online: boolean
  readonly detail: string | null    // "local", "ssh", "server · 172.16.1.30"; offline rows show "offline · 12m"
  readonly lastSeenAt: number | null
}

// WorktreeInfo gains:
//   hostId: string
//   status: WorktreeStatus
//   statusSince: number | null   // drives the "3m / 1h / 2d" age label

// TreeNodeKind gains 'host'. TreeNode gains:
//   hostId: string | null
//   status: WorktreeStatus | null   // leaves only
//   statusSince: number | null
//   online: boolean | null          // host nodes only
```

- `ProjectTree.nodes` becomes one `host` node per machine, each holding today's folder → repo →
  worktree tree (built by the existing `buildTree` per host).
- Always render the host level, even with one host: its summary row is useful on its own.
- Host keys must be stable (`host:<id>`) and prefixed onto child keys, so stored collapse state
  and background colours survive reloads and do not collide across hosts.
- **Fallback:** when status data is unavailable, every leaf gets `status: null`, the status column
  and filter button are hidden, the unread dot stays, and the footer explains why (like today's
  `hostSource` note).

## 6. UI spec

### 6.1 Toolbar

Order: search field, **Filter**, **Refresh**, **Expand/Collapse all**, **Sidebar**.

| Button | Icon | Behaviour |
| --- | --- | --- |
| Filter | three lines getting shorter | Opens the status popover (§6.5). Shows a small accent dot when not all statuses are shown; `aria-expanded` reflects the popover. |
| Refresh | two arrows forming a circle (clockwise, arrowheads at top-right and bottom-left) | Reloads. The icon spins while loading; `aria-busy` is set. |
| Expand/Collapse all | one button. Collapse = chevrons pointing in (`⌄` over `⌃`); Expand = chevrons pointing out (`⌃` over `⌄`) | If any container (host, folder, repo) is expanded, the button shows **Collapse all**, and pressing it collapses everything, hosts included, which leaves the host summary list. Otherwise it shows **Expand all**. Label, tooltip and icon change together. Replaces today's separate + and − buttons. |
| Sidebar | unchanged | unchanged |

The prototype's icon paths are on a 24 grid (`ICONS` in the prototype script). Either redraw them
on the plugin's 16 grid with stroke 1.2, or let `icon()` take a per-icon `viewBox`. Keep one
consistent stroke style.

### 6.2 Host row

- Height: tree row + 6px (28px with 22px rows); weight 600; 1px divider above every host row except the first.
- Chevron, host icon (laptop for `local`, server for `remote`) with an 8px connection dot at its
  bottom-right (green = online, grey = offline, ringed with the row background), name, muted detail.
- Right side: summary chips, one per status, glyph + count, **zero counts hidden**. The `needs`
  chip is a pill with amber tint background and bold amber text; the others are muted.
- Offline host: name muted, chips at 60% opacity, detail `offline · <time since last seen>`, plus a
  **Reconnect** button (only if Phase 0 finds an API for it; otherwise omit). Children stay
  browsable, are muted, and show *last known* status; their glyphs are at 55% opacity and do not
  animate. Opening one shows a notification instead of navigating.

### 6.3 Worktree row (and single-worktree repo row)

- A fixed **status column at the right edge**, so the glyphs line up whatever the indent depth.
- `needs`: the text **"needs you"** in bold amber, then the glyph. The row gets the amber tint
  background and a 600-weight label. This is the only status that tints a row.
- `working` / `done` / `idle`: the age (`3m`, `1h`, `2d`, from `statusSince`) in muted text, then the glyph.
- Selected or current `needs` row: stronger amber tint. A `needs` tint overrides a user background
  colour on that row only; the user colour still applies to its siblings and children.
- When status data exists, the status glyph replaces the unread dot.

### 6.4 Collapsed folder / repo rollup

When a folder or repo is collapsed, its right side shows only the `needs` chip and the `working`
chip (glyph + count) for its descendants. Expanded containers show nothing, so the tree stays quiet.

### 6.5 Status filter popover

- Anchored under the Filter button. Title "Show worktrees".
- Four rows, one per status: checkbox, glyph, label, total count across all hosts, and an **Only**
  button. Footer button: **Show all**.
- Escape or a click outside closes it and returns focus to the Filter button.
- When a status is hidden, a one-line bar under the toolbar reads "Showing Needs you, Working",
  with a **Clear** button.
- Persist the selection in plugin storage (new key, e.g. `statusFilter`), next to `collapsed`.

Filter semantics (pure function in `rows.ts`, unit-tested):
- A leaf is visible if its status is selected **and** it matches the text filter (its own label or
  branch, or any ancestor's label).
- A container is visible if any descendant is visible.
- While a status or text filter is active, folders and repos are shown expanded **without changing
  the stored collapse state**. Hosts still honour their own collapse state.
- An expanded host with no visible children shows one muted line: "No worktrees match".

### 6.6 "Needs you" attention bar

- A slim bar between the toolbar and the tree, amber tint, shown only when at least one
  worktree on an online host has `needs`.
- Text: "3 worktrees need you · 2 hosts". Button: **Jump**, which becomes `1/3`, `2/3`… after the first press.
- Jump goes to the next `needs` worktree in tree order and wraps around. It expands that worktree's
  host and ancestors, adds `needs` back to the filter if it was hidden, clears the text filter if
  the filter hides the target, then selects and scrolls to the row.

### 6.7 Status glyphs

Each status has its own shape, so status never depends on colour alone.

| Status | Glyph (12px box) | Motion |
| --- | --- | --- |
| needs | 8px filled amber dot | Pulse ring (scale 0.6 → 1.6, fade out, 1.8s loop), on worktree rows only; chips stay still |
| working | ring track at 25% opacity plus a quarter arc in blue | Rotates, 1s linear |
| done | check mark in green | none |
| idle | 8px hollow grey ring, 1.5px stroke | none |

All motion is off under `prefers-reduced-motion: reduce`.

### 6.8 Colours, sizes, theme

Keep `ROW_HEIGHT = 22`, `INDENT` and the guide maths. Font sizes stay as they are (13px rows, 12px detail).

| Token | Light | Dark | Notes |
| --- | --- | --- | --- |
| needs (glyph) | `#d97706` | `#f59e0b` | |
| needs text | `#a14a04` | `#fbbf24` | ≥ 4.5:1 on panel background |
| needs row tint | `rgba(217,119,6,.09)` | `rgba(245,158,11,.12)` | |
| needs strong tint (selected row, pill) | `rgba(217,119,6,.18)` | `rgba(245,158,11,.22)` | |
| working | `#2563eb` | `#60a5fa` | |
| done | `#15803d` | `#4ade80` | |
| idle | `#8c8c8c` | `#8f8f8f` | |
| host online dot | `#16a34a` | `#4ade80` | |
| host offline dot | `#9a9a9a` | `#777777` | |
| **folder icon** | `#a5814f` | `#cfae7e` | was `#d8a24a`; soft sand, kept away from the amber of `needs` |
| **repo icon** (incl. home / single-worktree repo) | `#3f8a92` | `#78bcc2` | was `#5b9bd5`; soft teal, so it does not clash with `working` blue |
| **worktree icon** | `#8573c2` | `#ab9de6` | was `#9a7fd1`; lavender, close to the original |

Structural icons may only use these three hues; status colours are reserved for status.
The stylesheet already declares `color-scheme: light dark`. Check whether the panel follows Orca's
theme through `prefers-color-scheme` or only through the `--orca-*` variables, and pick the dark
values accordingly. Put every value above in CSS custom properties defined once.

### 6.9 Accessibility

- Every worktree row's `aria-label` includes its status ("needs you", "working"…) and its host.
- Host rows' `aria-label`: name, online/offline, and the non-zero counts.
- Filter popover controls are real checkboxes with labels. Focus is returned on close.
- Visible focus on all new buttons. Toolbar buttons keep `title` plus `aria-label`.

### 6.10 New strings (add to both EN and ZH in `i18n.ts`)

| Key | EN | ZH |
| --- | --- | --- |
| statusFilter | Show worktrees by status | 按状态显示工作区 |
| statusNeeds | Needs you | 需要你处理 |
| statusWorking | Working | 运行中 |
| statusDone | Done | 已完成 |
| statusIdle | Idle | 空闲 |
| needsYouShort | needs you | 待处理 |
| only | Only | 仅此项 |
| showAll | Show all | 显示全部 |
| showing | Showing {list} | 正在显示：{list} |
| clear | Clear | 清除 |
| attention | {n} worktrees need you · {h} hosts | {n} 个工作区需要你处理 · {h} 台主机 |
| jump | Jump | 跳转 |
| offline | offline · {ago} | 离线 · {ago} |
| reconnect | Reconnect | 重新连接 |
| hostOffline | {host} is offline. Reconnect to open {name}. | {host} 已离线，重新连接后才能打开 {name}。 |
| noWorktreesMatch | No worktrees match | 没有匹配的工作区 |
| noStatusSource | Agent status is unavailable, so the status filter is hidden. | 读取不到 agent 状态，已隐藏状态筛选。 |

Singular and plural wording for `attention` is needed in EN.

## 7. Delivery phases

Each phase ends green on the project checks (from README → 开发):

```sh
orca plugin test .
npx -p typescript@5 tsc -p . --noEmit
orca plugin validate .
```

One commit per phase; do not mix phases.

| Phase | Scope | Needs Phase 0? | Tests to add |
| --- | --- | --- | --- |
| 0 | Data discovery → `data-findings.md`, then stop | — | — |
| 1 | Toolbar: new refresh icon, merged Expand/Collapse toggle, new icon colours (light and dark) | No | `rows.test.ts`: the "is anything expanded" helper behind the toggle |
| 2 | Status: model and parsing, status column and glyphs, needs row tint, collapsed rollup, filter popover and filter bar, attention bar and Jump, stored filter, fallback | Yes (A) | `rows.test.ts`: filter visibility, auto-expand without touching stored state, rollup counts, Jump order and wrap-around |
| 3 | Hosts: `HostInfo`, a tree per host, host row and summary, offline state, Reconnect if supported, prefixed keys | Yes (B) | `tree.test.ts`: per-host grouping, stable keys, offline host keeps last-known status |

## 8. Open questions for the owner

1. Is "done" = finished **and unread**, or any finished agent? (This decides when `done` turns into `idle`.)
2. Should the local machine always come first, with the rest sorted by name? Or by number of `needs`?
3. Should the attention bar count offline hosts' last-known `needs`? (Spec: no.)
4. Is a desktop notification wanted when a worktree enters `needs`? (Not in scope; `notifications:show` is already granted.)

## 9. Decisions (2026-12-01 review)

These settle §8 and override earlier sections where they differ.

1. **Scope.** This spec and the prototype are the design. Status-based visibility is **only** the
   Status filter (§6.5) plus the Expand/Collapse-all toggle (§6.1). Nothing expands or collapses on
   its own because of status; there is no "focus" mode and no "attention-worthy" set. Amber is for
   `needs` only.
2. **Done** = an agent finished and the worktree is unread, as Orca does it; reading turns it `idle`.
3. **Status mapping** is the table in `data-findings.md`: only `blocked`/`waiting`/`permission` count as
   `needs`; `failed`, `interrupted` and `unconfirmed` are `idle` (or `done` while unread), as in Orca (amended
   after the owner's live test: an Esc-cancelled agent showed Needs you while Orca showed `active`).
4. **Host order:** local first, then by name; stable, never reordered by status. The host level always
   renders, even with one host. An SSH host that is not connected and has no worktrees still shows,
   as a collapsed offline host.
5. **Host detail** has no latency (Orca has none): `local`, `ssh`, `server · <name>`; offline rows
   `offline · <ago>`.
6. **Attention bar** ignores offline hosts. No desktop notifications in this round.
7. **Live updates, no manual refresh needed.**
   - Data comes from the CLI for every host (`agent list`, `worktree ps`, `worktree list`, with
     `--environment <name>` for paired servers), and the panel also listens to
     `agent.status.changed`, `workspace.created/removed/changed` so local and SSH changes show at once.
     Add the `agent:read` capability and `contributes.events` to the manifest.
   - Paired servers have no events: while the panel is visible it asks again every 5 s; it stops
     while hidden.
   - An update replaces only what changed: scroll position, selection, focus and collapse state stay;
     the tree must not flash or rebuild visibly.
   - The Refresh button stays as a manual fallback.
8. **Opening a remote worktree:** try `orca worktree activate --environment <name> --worktree
   identity:<key>`; if that cannot open it here, show a notification naming the host. Reconnect only
   if a command for it exists.
   Outcome (2026-12-01): the worker reveals the server's agent session in this window through the local
   `terminal.reveal` call; only if that fails does the server's window open and the notification say so. See
   the last section of `data-findings.md`.
9. **Phases:** 1 toolbar + icon colours; 2 status for the local host (events, filter, attention bar,
   Jump); 3 hosts (SSH and paired servers, remote status polling, offline state); 4 version `0.3.0`
   and README (EN + ZH, permissions table gains `agent:read`). One commit each, sequential.
10. **Verification:** besides §7's checks, load the plugin with `orca plugin dev watch .` in the
    running Orca (approving its permissions) and check the panel against the prototype.

## 10. Decisions (2026-12-01, second review)

These override §3 and §9 where they differ.

1. **Done matches Orca's Agent Dashboard.** A done Agent session stays Done until the user has viewed
   that session's pane (Orca's per-pane acknowledgement), not until the worktree is read. Orca does not
   expose the acknowledgement through the CLI or plugin API, so the worker reads it **read-only** from
   Orca's `profile-state.db` (`ui.acknowledgedAgentsByPaneKey`; paired-server panes under
   `web-terminal-<paneKey>`). If that read fails, fall back to the previous rule (done + unread).
   Opening a worktree from Pulse Tree reveals the session's pane, so Orca acknowledges it as usual.
   Draft an upstream request for Orca to expose this in `orca worktree ps` (do not file it).
   Outcome (2026-12-01): implemented as `src/acks.ts`; the rule, sources, live trigger and scan are in the last
   sections of `data-findings.md`. The upstream request is `orca-upstream-request.md`.
2. **Background colours are removed entirely**: the colour menu, stored colours, inherited tints and
   their storage key. Old stored colours are deleted once.
3. **Right-click menu** on a worktree row only, drawn by Pulse Tree in Orca's style (Orca's own popup
   cannot be opened by a plugin): **New Child Worktree…** and **Delete…**. Other rows have no menu.
   Shift+F10 / the context-menu key open it too.
   - Delete on the primary worktree is disabled with "Primary worktree — can't be deleted. Remove the
     project instead."
   - Delete confirmation copies Orca's dialog: warns about uncommitted changes, offers Force delete when
     Git refuses, and for a worktree with children asks to delete them too or detach and keep them.
     Branches are deleted only when merged, as Orca does.
   - New Child Worktree asks for a name, an agent (default `claude`) and an optional prompt, creates it
     with `orca worktree create --parent-worktree …`, then opens it in this window.
   - Both work on paired servers via `--environment`.
   Outcome (2026-12-01): implemented as `src/worktrees.ts`, `src/actions.ts`, `src/panel/contextMenu.ts` and `dialogs.ts`; the
   CLI facts (no dirtiness in the CLI, `--delete-branch` semantics, error shapes, which refusals can be forced) are in the last
   section of `data-findings.md`. Menu labels: "New Child Worktree…", "Delete…" (Orca's bare "Delete" gets the ellipsis here
   because it opens a dialog), "Delete with Descendants…", "Deleting…".

## 11. Status chips replace the filter popover (2026-12-01)

Overrides §6.5's popover, Filter button and "Showing … Clear" bar.

- One row of four **status chips** directly under the toolbar, drawn exactly like the host row's
  summary chips: glyph + count, **no text label** (the label goes in `title` and `aria-label`).
  The `needs` chip keeps the amber pill. All four always show, in the order needs, working, done,
  idle; a zero count is muted, so the chips never shift.
- **Click** toggles that status. **Option/Alt+click** shows only that status. When any status is
  hidden, an **All** chip appears at the end and restores every status. A hidden status's chip is
  dimmed with a dashed outline; chips are toggle buttons with `aria-pressed`.
- Counts are worktrees on **online** hosts (offline last-known status is not counted), whatever the
  current filter.
- Selection persists under `statusFilter`; filtering never changes the stored collapse state.
- The "needs you" attention bar with Jump stays separate and unchanged.

## 12. Host scope: one-click triage of one host (2026-12-01)

- **Click a status chip on a host row** to enter a **host scope**: the tree shows only that host's
  worktrees with that status. The scope replaces the global status filter while it lasts (it does not
  AND with it) and is never stored; leaving it restores the global filter exactly.
- Click the same chip again, press Escape, or the scope bar's ✕ to leave. Alt/Option+click adds or
  removes a status inside the scope. Clicking a global chip leaves the scope and applies the global
  filter. Clicking another host's chip switches scope.
- A **scope bar** under the global chips: `<host> · <glyph> <status> · <count>  [Mark all seen]  ✕`.
  The pressed chip on the host row shows as pressed (`aria-pressed`).
- Other hosts stay visible as collapsed summary rows (their chips remain clickable); stored collapse
  state never changes.
- Inside a scope the host's worktrees are a **flat list**, most recent status change first: name,
  muted project name, age, glyph. Leaving the scope returns to the tree. The text filter still applies.
- Rows that change status while the scope is open (e.g. a Done one is viewed and turns Idle) **stay
  listed** with their new glyph, muted, until the scope is left.
- **Mark all seen** runs `orca worktree set --read` (with `--environment` for paired servers) for every
  listed worktree, as Orca's Mark Read does; no confirmation.
- While scoped, **n / p** move to the next / previous listed worktree and open it; Jump does the same.
- Paired-server host detail shows just `server` when the host name is already its address.
- README screenshot uses sample data (no real machine names, addresses or internal hosts) with one
  host expanded; history is not rewritten.

Outcome (2026-12-01): implemented in `src/panel/rows.ts` (state changes `reduceScope`, `visibleRows` with a scope, `scopeKeys`,
`growListed`, `stepListed`), `main.ts`, `view.ts`, `src/worktrees.ts` (`markReadArgs`, `mapLimit`) and `src/actions.ts` (`markRead`,
4 at a time). Where the text above left a choice:

- A plain click on a pressed chip of the open scope leaves it; on another chip of the same host it narrows the scope to that status.
- A global chip click leaves the scope and then acts as it always does (toggle, or Alt+click "only"); the stored filter is only
  changed by that click.
- Clicking any host row while scoped leaves the scope (it does not toggle the host's collapse state). Offline hosts' counts are
  plain marks, not buttons, since their status is last-known; a scope whose host goes offline stays, with Mark all seen off.
- The scope bar counts the worktrees that match the scope now; kept rows (status changed since the scope opened) are not counted.
  Changing the scope's statuses with Alt+click starts the kept set afresh from what matches; plain data updates only add to it.
- The first Escape in the text box clears the text; with none left it leaves the scope. A menu or dialog that is open takes Escape first.
- A paired server's detail is `server`: `orca host list` names it by its address and has no other, so the row already shows it.
- The screenshots come from `docs/dev/screenshots/` (real panel code, headless Chrome, made-up data), not from a sample mode in the plugin.
