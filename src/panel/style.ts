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
  /* Orca's menu borders and separators. */
  --menu-border: #00000012;
  --menu-separator: #00000012;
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
  --menu-border: #ffffff17;
  --menu-separator: #ffffff1a;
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
.attention[hidden], .chiprow[hidden], .chip[hidden] { display: none; }
.tool svg { width: 16px; height: 16px; }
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
/* "Needs you" is the only status that tints a row. */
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
.row.offline, .row.muted { color: var(--orca-muted-foreground); }
.row.offline .icon, .row.muted .icon { color: var(--orca-muted-foreground); }
.row.offline .status .glyph, .row.muted .status .glyph { opacity: 0.55; }
.row.offline .chips { opacity: 0.6; }
.row.offline .status .g-needs::after, .row.offline .g-working svg,
.row.muted .status .g-needs::after, .row.muted .g-working svg { animation: none; }
.row.offline .needs-text, .row.muted .needs-text { color: inherit; font-weight: 400; }
.row.muted .label { font-weight: 400; }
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
/* The chip row under the toolbar: the same chips as a host row's, as toggle buttons. A 1px border keeps the
   size of the host chips (16px high, same padding in all) and is where the hidden state draws its dashes. */
.chiprow { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 0 8px 6px; }
.chip-btn {
  border: 1px solid transparent;
  padding: 0 3px;
  background: transparent;
  font-family: inherit;
  line-height: 1;
  cursor: pointer;
}
.chip-btn.needs { padding: 0 5px; background: var(--st-needs-strong); }
.chip-btn:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.chip-btn.needs:hover { background: var(--st-needs-strong); filter: brightness(0.95); color: var(--st-needs-text); }
.chip-btn:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.chip-btn.zero { opacity: 0.55; }
.chip-btn.needs.zero { background: transparent; color: var(--orca-muted-foreground); font-weight: 400; }
.chip-btn.hidden-status { opacity: 0.5; border-style: dashed; border-color: var(--orca-muted-foreground); background: transparent; }
.chip-btn.needs.hidden-status { color: var(--orca-muted-foreground); }
.chip-btn.all { padding: 0 6px; color: var(--orca-foreground); border-style: solid; border-color: var(--orca-border); }
/* A status chip on a host row opens that host's scope; pressed while it is the open one. */
.host-chip[aria-pressed='true'] { border-color: var(--orca-muted-foreground); background: var(--orca-accent); color: var(--orca-accent-foreground); }
.host-chip.needs[aria-pressed='true'] { border-color: var(--st-needs-text); background: var(--st-needs-strong); color: var(--st-needs-text); }
.host-chip { font-weight: inherit; }
.host-chip.needs { font-weight: 700; }
@media (prefers-reduced-motion: reduce) {
  .status .g-needs::after, .g-working svg { animation: none; }
}
/* The scope bar: which host and statuses the tree is limited to, with Mark all seen and a close button. */
.scopebar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 8px 4px;
  padding: 3px 4px 3px 8px;
  border-radius: 5px;
  background: var(--orca-accent);
  color: var(--orca-accent-foreground);
  font-size: 12px;
}
.scopebar[hidden] { display: none; }
.scopebar .text { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; overflow: hidden; white-space: nowrap; }
.scopebar .host { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.scopebar .sep { color: var(--orca-muted-foreground); }
.scopebar .glyphs { display: inline-flex; align-items: center; gap: 4px; }
.scopebar .count { font-variant-numeric: tabular-nums; }
.scopebar .btn { height: 20px; padding: 0 8px; border-radius: 4px; font-size: 12px; }
.scopebar .close { display: grid; place-items: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--orca-muted-foreground); font-size: 13px; line-height: 1; cursor: pointer; }
.scopebar .close:hover { background: var(--orca-background); color: var(--orca-foreground); }
.scopebar .close:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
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
.attention button {
  height: 20px;
  padding: 0 8px;
  border: 0;
  border-radius: 4px;
  background: var(--st-needs-strong);
  color: inherit;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.attention button:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.attention button:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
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
/* The worktree menu, after Orca's own context menu: a 12px-rounded popover, 13px items, a red Delete. */
.ctx {
  position: fixed;
  z-index: 70;
  min-width: 11rem;
  max-width: calc(100vw - 8px);
  padding: 6px;
  border: 1px solid var(--menu-border);
  border-radius: 12px;
  background: var(--orca-popover, var(--orca-background));
  color: var(--orca-popover-foreground, var(--orca-foreground));
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.04), 0 8px 24px rgb(0 0 0 / 0.08);
  outline: none;
}
:root.dark .ctx { box-shadow: 0 12px 32px rgb(0 0 0 / 0.45); }
.ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 13px;
  line-height: 16px;
  cursor: default;
  outline: none;
  white-space: nowrap;
}
.ctx-item svg { flex: none; width: 15px; height: 15px; stroke-width: 1.5; color: var(--orca-muted-foreground); }
.ctx-item:focus { background: rgb(0 0 0 / 0.08); }
:root.dark .ctx-item:focus { background: rgb(255 255 255 / 0.14); }
.ctx-item.destructive { color: color-mix(in srgb, var(--orca-destructive) 78%, black); }
:root.dark .ctx-item.destructive { color: var(--orca-destructive); }
.ctx-item.destructive svg { color: currentColor; }
.ctx-item.destructive:focus { background: color-mix(in srgb, var(--orca-destructive) 10%, transparent); }
:root.dark .ctx-item.destructive:focus { background: color-mix(in srgb, var(--orca-destructive) 20%, transparent); }
.ctx-item[data-disabled] { opacity: 0.4; }
.ctx-sep { height: 1px; margin: 6px -6px; background: var(--menu-separator); }
/* The dialogs: Orca's modal look in the panel's width. */
.overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 24px 12px;
  overflow: auto;
  background: rgb(0 0 0 / 0.5);
}
.dialog {
  width: 100%;
  max-width: 440px;
  padding: 16px;
  border: 1px solid var(--orca-border);
  border-radius: 12px;
  background: var(--orca-popover, var(--orca-background));
  color: var(--orca-popover-foreground, var(--orca-foreground));
  box-shadow: 0 10px 24px rgb(0 0 0 / 0.18);
  user-select: text;
}
.dialog-title { margin: 0 0 6px; font-size: 15px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.dialog-desc { margin: 0 0 12px; font-size: 13px; color: var(--orca-muted-foreground); overflow-wrap: anywhere; }
.dialog-body { display: flex; flex-direction: column; gap: 10px; }
.dialog-card, .dialog-list {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--orca-border);
  border-radius: 8px;
  font-size: 12px;
}
.dialog-list { list-style: none; max-height: 140px; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
.dialog-list li { display: flex; flex-direction: column; min-width: 0; }
.dialog-name { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.dialog-path { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--orca-muted-foreground); overflow-wrap: anywhere; }
.dialog-changes { margin-top: 4px; color: var(--orca-muted-foreground); }
.dialog-changes.lost { color: var(--orca-destructive); font-weight: 600; }
.dialog-check { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; cursor: pointer; }
.dialog-check input { margin: 2px 0 0; accent-color: var(--orca-primary); }
.dialog-check-label { display: flex; flex-direction: column; gap: 2px; }
.dialog-hint { font-size: 12px; color: var(--orca-muted-foreground); }
.dialog-error { font-size: 12px; color: var(--orca-destructive); }
.dialog-error[hidden] { display: none; }
.dialog-error p { margin: 0 0 6px; }
.dialog-details summary { cursor: pointer; color: var(--orca-muted-foreground); }
.dialog-details pre { margin: 6px 0 0; max-height: 120px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 11px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--orca-foreground); }
.dialog-field { display: flex; flex-direction: column; gap: 4px; }
.dialog-field label { font-size: 12px; font-weight: 500; color: var(--orca-muted-foreground); }
.dialog-input {
  width: 100%;
  min-width: 0;
  padding: 6px 10px;
  border: 1px solid var(--orca-input);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  outline: none;
}
textarea.dialog-input { resize: vertical; min-height: 60px; }
select.dialog-input { background: var(--orca-popover, var(--orca-background)); }
.dialog-input:focus-visible { border-color: var(--orca-ring); box-shadow: 0 0 0 3px color-mix(in srgb, var(--orca-ring) 40%, transparent); }
.dialog-input[aria-invalid='true'] { border-color: var(--orca-destructive); }
.dialog-input:disabled { opacity: 0.5; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.btn {
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--orca-border);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.btn:hover:not(:disabled) { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.btn:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.btn:disabled { opacity: 0.5; cursor: default; }
.btn.primary { border-color: transparent; background: var(--orca-primary); color: var(--orca-primary-foreground); }
.btn.primary:hover:not(:disabled) { background: var(--orca-primary); color: var(--orca-primary-foreground); filter: brightness(1.1); }
.btn.danger { border-color: transparent; background: var(--orca-destructive); color: #fff; }
.btn.danger:hover:not(:disabled) { background: var(--orca-destructive); color: #fff; filter: brightness(1.08); }
.footer {
  padding: 4px 10px 6px;
  font-size: 11px;
  color: var(--orca-muted-foreground);
  border-top: 1px solid var(--orca-border);
}
.footer:empty { display: none; }
`
