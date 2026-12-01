// The panel's stylesheet. Colours come from Orca's theme variables, so it follows light and dark.
// Layout constants mirror VS Code's explorer: 22px rows, a 16px twistie, one guide per level.

export const ROW_HEIGHT = 22
export const BASE_PADDING = 6
const TWISTIE = 16
const ICON = 16
const ICON_GAP = 2
/** Each level shifts right by one icon slot, so a child's chevron sits under its parent's icon. */
export const INDENT = ICON + ICON_GAP

/** Where the guide for nesting level `level` is drawn: under the centre of that level's chevron. */
export function guideOffset(level: number): number {
  return BASE_PADDING + level * INDENT + TWISTIE / 2
}

export const CSS = `
:root {
  color-scheme: light dark;
  /* Structural icon hues: soft, and clear of the amber / blue / green reserved for status. */
  --ic-folder: #a5814f;
  --ic-repo: #3f8a92;
  --ic-worktree: #8573c2;
  /* Agent status. Amber is for "needs you" only. */
  --st-needs: #d97706;
  --st-needs-text: #a14a04;
  --st-needs-tint: rgba(217, 119, 6, 0.09);
  --st-needs-strong: rgba(217, 119, 6, 0.18);
  --st-working: #2563eb;
  --st-done: #15803d;
  --st-idle: #8c8c8c;
  /* Host connection dots. */
  --host-online: #16a34a;
  --host-offline: #9a9a9a;
}
/* Orca tells the panel its theme with a light/dark class on <html>; prefers-color-scheme only
   follows the operating system, which can differ from Orca's own theme. */
:root.dark {
  --ic-folder: #cfae7e;
  --ic-repo: #78bcc2;
  --ic-worktree: #ab9de6;
  --st-needs: #f59e0b;
  --st-needs-text: #fbbf24;
  --st-needs-tint: rgba(245, 158, 11, 0.12);
  --st-needs-strong: rgba(245, 158, 11, 0.22);
  --st-working: #60a5fa;
  --st-done: #4ade80;
  --st-idle: #8f8f8f;
  --host-online: #4ade80;
  --host-offline: #777777;
}
* { box-sizing: border-box; }
html, body { height: 100%; }
body {
  margin: 0;
  display: flex;
  flex-direction: column;
  font: 13px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  color: var(--orca-foreground);
  background: var(--orca-background);
  user-select: none;
  overflow: hidden;
}
.toolbar {
  display: flex;
  gap: 4px;
  align-items: center;
  padding: 8px 8px 6px;
}
.search {
  flex: 1;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--orca-input);
  border-radius: calc(var(--orca-radius, 6px) - 2px);
  background: transparent;
  color: inherit;
  font: inherit;
  outline: none;
}
.search:focus { border-color: var(--orca-ring); }
.tool {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--orca-muted-foreground);
  cursor: pointer;
}
.tool:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.tool:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: -2px; }
.tool { position: relative; }
.tool[hidden], .attention[hidden], .showing[hidden], .popover[hidden] { display: none; }
.tool svg { width: 16px; height: 16px; }
.tool .badge {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--orca-primary);
  box-shadow: 0 0 0 1.5px var(--orca-background);
}
.tool .badge[hidden] { display: none; }
.tool[aria-expanded='true'] { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.tool.is-spinning svg { animation: spin 700ms linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .tool.is-spinning svg { animation: none; opacity: 0.5; }
}
.tree {
  flex: 1;
  overflow: auto;
  padding: 2px 0 12px;
  outline: none;
}
.row {
  position: relative;
  display: flex;
  align-items: center;
  height: ${ROW_HEIGHT}px;
  padding-right: 8px;
  cursor: pointer;
  white-space: nowrap;
  background: color-mix(in srgb, var(--tint, transparent) 22%, transparent);
}
.row:hover { background: color-mix(in srgb, var(--orca-accent) 55%, transparent); }
.row.current { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.tree:focus-visible .row.selected,
.tree:focus .row.selected { outline: 1px solid var(--orca-ring); outline-offset: -1px; }
.guide {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: color-mix(in srgb, var(--orca-muted-foreground) 60%, transparent);
  pointer-events: none;
}
.guide.active { background: var(--orca-foreground); }
.twistie {
  flex: none;
  display: grid;
  place-items: center;
  width: ${TWISTIE}px;
  height: ${TWISTIE}px;
  color: var(--orca-muted-foreground);
}
.twistie svg { width: 14px; height: 14px; transition: transform 0.1s ease; }
.row[aria-expanded='true'] > .twistie svg { transform: rotate(90deg); }
.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: ${ICON}px;
  height: ${ICON}px;
  margin: 0 6px 0 ${ICON_GAP}px;
  color: var(--orca-muted-foreground);
}
.icon svg { width: 16px; height: 16px; }
.row.kind-folder .icon { color: var(--ic-folder); }
.row.kind-repo .icon, .row.kind-home .icon { color: var(--ic-repo); }
.row.kind-worktree .icon { color: var(--ic-worktree); }
.label { overflow: hidden; text-overflow: ellipsis; }
.row.kind-folder .label { font-weight: 600; }
.detail {
  flex: none;
  max-width: 45%;
  margin-left: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--orca-muted-foreground);
  font-size: 12px;
}
.row.current .detail { color: inherit; opacity: 0.75; }
/* "Needs you" is the only status that tints a row, and it overrides a user colour on that row alone. */
.row.needs { background: var(--st-needs-tint); }
.row.needs:hover, .row.needs.selected, .row.needs.current { background: var(--st-needs-strong); }
.row.needs.current { color: var(--orca-foreground); }
/* A host row: the tree row plus 6px, semibold, with a divider above every host but the first. */
.row.kind-host { height: ${ROW_HEIGHT + 6}px; font-weight: 600; }
.tree > .row.kind-host:not(:first-child) { border-top: 1px solid var(--orca-border); }
.row.kind-host .icon { position: relative; color: var(--orca-foreground); }
.row.kind-host .detail { font-weight: 400; }
.conn {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: 0 0 0 1.5px var(--orca-background);
}
.conn.on { background: var(--host-online); }
.conn.off { background: var(--host-offline); }
/* Under an offline host: muted, last-known status, nothing moving. */
.row.offline { color: var(--orca-muted-foreground); }
.row.offline .icon { color: var(--orca-muted-foreground); }
.row.offline .status .glyph { opacity: 0.55; }
.row.offline .chips { opacity: 0.6; }
.row.offline .status .g-needs::after, .row.offline .g-working svg { animation: none; }
.row.offline .needs-text { color: inherit; }
.row.kind-empty { color: var(--orca-muted-foreground); font-size: 12px; font-style: italic; cursor: default; }
.row.kind-empty:hover { background: transparent; }
.row.needs .label { font-weight: 600; }
.status {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  padding-left: 8px;
  font-size: 12px;
  color: var(--orca-muted-foreground);
}
.row.current .status { color: inherit; }
.status .age { font-variant-numeric: tabular-nums; }
.status .needs-text { color: var(--st-needs-text); font-weight: 700; }
.glyph {
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 12px;
  height: 12px;
}
.glyph svg { width: 12px; height: 12px; stroke: currentColor; }
.g-needs::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--st-needs);
}
.g-needs::after {
  content: '';
  position: absolute;
  inset: 2px;
  border-radius: 50%;
  background: var(--st-needs);
  opacity: 0;
}
.status .g-needs::after { animation: pulse 1.8s ease-out infinite; }
.g-working { color: var(--st-working); }
.g-working .track { opacity: 0.25; }
.g-working svg { animation: spin 1s linear infinite; }
.g-done { color: var(--st-done); }
.g-idle::before {
  content: '';
  width: 8px;
  height: 8px;
  border: 1.5px solid var(--st-idle);
  border-radius: 50%;
}
@keyframes pulse {
  from { transform: scale(0.6); opacity: 0.5; }
  to { transform: scale(1.6); opacity: 0; }
}
.chips { flex: none; display: flex; gap: 4px; margin-left: auto; padding-left: 8px; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--orca-muted-foreground);
}
.chip.needs { padding: 0 6px; background: var(--st-needs-strong); color: var(--st-needs-text); font-weight: 700; }
.row.current .chip:not(.needs) { color: inherit; }
@media (prefers-reduced-motion: reduce) {
  .status .g-needs::after, .g-working svg { animation: none; }
}
.attention {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 8px 4px;
  padding: 3px 4px 3px 8px;
  border-radius: 5px;
  background: var(--st-needs-tint);
  color: var(--st-needs-text);
  font-size: 12px;
  font-weight: 600;
}
.attention .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attention button, .showing button, .popover .only, .popover .show-all {
  height: 20px;
  padding: 0 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.attention button { background: var(--st-needs-strong); font-weight: 700; font-variant-numeric: tabular-nums; }
.attention button:hover, .showing button:hover, .popover .only:hover, .popover .show-all:hover {
  background: var(--orca-accent);
  color: var(--orca-accent-foreground);
}
.attention button:focus-visible, .showing button:focus-visible, .popover button:focus-visible,
.popover input:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.showing {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 8px 4px;
  padding: 0 0 0 2px;
  font-size: 12px;
  color: var(--orca-muted-foreground);
}
.showing .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.showing button { color: var(--orca-foreground); text-decoration: underline; }
.popover {
  position: fixed;
  z-index: 10;
  width: 236px;
  padding: 6px;
  border: 1px solid var(--orca-border);
  border-radius: var(--orca-radius, 6px);
  background: var(--orca-popover, var(--orca-background));
  color: var(--orca-popover-foreground, var(--orca-foreground));
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
}
.popover .title { padding: 2px 6px 6px; font-size: 12px; font-weight: 600; color: var(--orca-muted-foreground); }
.popover .option { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 4px 0 6px; border-radius: 4px; }
.popover .option:hover { background: var(--orca-accent); }
.popover .option label { flex: 1; display: flex; align-items: center; gap: 8px; height: 100%; cursor: pointer; min-width: 0; }
.popover .option input { margin: 0; accent-color: var(--orca-primary); }
.popover .count { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--orca-muted-foreground); font-size: 12px; }
.popover .only { color: var(--orca-muted-foreground); }
.popover .show-all { display: block; width: 100%; height: 24px; margin-top: 4px; border-top: 1px solid var(--orca-border); border-radius: 0 0 4px 4px; }
.dot {
  flex: none;
  width: 6px;
  height: 6px;
  margin-left: auto;
  border-radius: 50%;
  background: var(--orca-primary);
}
.message {
  padding: 16px 12px;
  color: var(--orca-muted-foreground);
  line-height: 1.6;
}
.message.error { color: var(--orca-destructive); }
.color-menu {
  position: fixed;
  z-index: 10;
  display: grid;
  grid-template-columns: repeat(4, 22px);
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--orca-border);
  border-radius: var(--orca-radius, 6px);
  background: var(--orca-popover, var(--orca-background));
  color: var(--orca-popover-foreground, var(--orca-foreground));
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
}
.swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--orca-foreground) 20%, transparent);
  border-radius: 50%;
  cursor: pointer;
}
.swatch.chosen, .swatch:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.custom {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: conic-gradient(#e5534b, #d8a24a, #57ab5a, #39a0a8, #5b9bd5, #9a7fd1, #d16fa8, #e5534b);
  cursor: pointer;
}
.custom::-webkit-color-swatch-wrapper { padding: 0; }
.custom::-webkit-color-swatch { border: 0; opacity: 0; }
.custom:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.clear {
  grid-column: span 3;
  height: 22px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--orca-muted-foreground);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.clear:hover, .clear:focus-visible { background: var(--orca-accent); color: var(--orca-accent-foreground); outline: none; }
.footer {
  padding: 4px 10px 6px;
  font-size: 11px;
  color: var(--orca-muted-foreground);
  border-top: 1px solid var(--orca-border);
}
.footer:empty { display: none; }
`
