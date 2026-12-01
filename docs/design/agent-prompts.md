# Prompts for coding agents

Paste one prompt per session, in order. Each phase ends with a report or a commit, then a human
check before the next phase. Run them from a worktree of this repo.

---

## Phase 0 — data discovery

```
Read docs/design/multi-host-spec.md (all of it) and open docs/design/multi-host-prototype.html
to see the target UI.

Do Phase 0 only (spec §4). Find out where Orca exposes (A) agent status per worktree and
(B) the list of machines/hosts with their connection state and which worktrees live on each.
Look at the raw JSON of the orca CLI commands the plugin already uses, the CLI's help, and
the plugin host API types. Do not guess field names: show real output.

Write docs/design/data-findings.md with: the command or API for each, sample JSON, the fields
we would use, whether changes arrive as events or need polling, and the proposed status
mapping (needs / working / done / idle) with evidence. List anything that is missing.

Do not change src/. Commit only data-findings.md, then stop and report a short summary.
```

## Phase 1 — toolbar and icon colours

```
Read docs/design/multi-host-spec.md and open docs/design/multi-host-prototype.html.

Do Phase 1 only (spec §6.1 and the icon colour rows in §6.8):
- replace the refresh icon with the two-arrow circular one;
- merge the separate expand and collapse buttons into one toggle whose icon, label and tooltip
  follow the "is anything expanded" rule;
- change the folder, repo and worktree icon colours to the new light and dark values, defined once
  as CSS custom properties.
Keep the existing 16-grid icon style, 22px rows, colour menu, keyboard navigation and EN/ZH strings.
Add a unit test for the toggle's helper. Run the checks in spec §7, then make one commit.
```

## Phase 2 — agent status, filter, attention bar

```
Read docs/design/multi-host-spec.md, docs/design/data-findings.md, and open
docs/design/multi-host-prototype.html.

Do Phase 2 only (spec §5 status fields, §6.3–§6.7, §6.9, §6.10 and the fallback):
- parse agent status from the source chosen in data-findings.md, defensively like parse.ts;
- add the right-aligned status column with the four glyphs, the "needs you" row treatment, and
  the collapsed-container rollup;
- add the Filter popover (checkboxes, Only, Show all), the "Showing … Clear" bar, and store the
  filter in plugin storage;
- add the "needs you" attention bar with Jump;
- when there is no status source, fall back as the spec describes.
Put filtering, rollup and Jump order in pure functions in rows.ts and test them in rows.test.ts.
Respect prefers-reduced-motion. Run the checks in spec §7, then make one commit.
```

## Phase 3 — multiple hosts

```
Read docs/design/multi-host-spec.md, docs/design/data-findings.md, and open
docs/design/multi-host-prototype.html.

Do Phase 3 only (spec §5 HostInfo and tree shape, §6.2):
- load hosts and their worktrees from the source in data-findings.md;
- build one host node per machine, with today's folder/repo/worktree tree under each, and
  stable host-prefixed keys so stored collapse state and colours survive reloads;
- render the host row with the connection dot, detail and summary chips;
- handle offline hosts as specified, including Reconnect only if an API exists.
Extend tree.test.ts for per-host grouping, key stability and offline last-known status.
Run the checks in spec §7, then make one commit.
```
