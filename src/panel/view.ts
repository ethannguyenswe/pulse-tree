// Draws rows into the tree element. Every label goes in through textContent, never as markup.
//
// A redraw reuses the element of every row whose content did not change, so a status update leaves
// scroll, focus, other rows and their animations alone instead of rebuilding the list.
import { STATUSES, type TreeNode, type WorktreeStatus } from '../types'
import { chipLabel, statusName, type Strings } from './i18n'
import { icon, kindIcon, statusGlyph } from './icons'
import { formatAge, rollup, statusCounts, type HostScope, type Row } from './rows'
import { BASE_PADDING, INDENT, guideOffset } from './style'

export interface RowMarks {
  readonly selectedKey: string | null
  readonly currentWorkspaceId: string | null
  readonly activeGuideKey: string | null
  /** False when agent status is unavailable: rows then show the unread dot and no status column. */
  readonly hasStatus: boolean
  readonly now: number
  /** Host id → the name its row shows, for the host named in a worktree row's aria-label. */
  readonly hostNames: ReadonlyMap<string, string>
  /** The open host scope: that host's chips show as pressed for its statuses. */
  readonly scope: HostScope | null
  /** Scroll the selected row into view (the selection moved), rather than leave the scroll where it is. */
  readonly reveal: boolean
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  el.className = className
  return el
}

function guides(row: Row, activeKey: string | null): HTMLElement[] {
  return row.ancestors.map((ancestor, level) => {
    const guide = element('i', ancestor === activeKey ? 'guide active' : 'guide')
    guide.style.left = `${guideOffset(level)}px`
    return guide
  })
}

function buildChip(el: HTMLElement, status: WorktreeStatus, count: number, t: Strings): HTMLElement {
  const number = element('span', 'n')
  number.textContent = String(count)
  el.append(statusGlyph(status), number)
  setChipCount(el, status, count, t)
  return el
}

/** A status chip, glyph and count: a plain mark on a host or folder row. */
function chip(status: WorktreeStatus, count: number, t: Strings): HTMLElement {
  const el = buildChip(element('span', `chip ${status}`), status, count, t)
  el.setAttribute('role', 'img')
  return el
}

/** The same chip as a toggle button, for the chip row under the toolbar. */
export function chipButton(status: WorktreeStatus, count: number, t: Strings): HTMLButtonElement {
  const el = element('button', `chip chip-btn ${status}`)
  el.type = 'button'
  buildChip(el, status, count, t)
  return el
}

/** Updates a chip's count in place, in its text, its tooltip and its accessible name. */
export function setChipCount(el: HTMLElement, status: WorktreeStatus, count: number, t: Strings): void {
  const label = chipLabel(t, status, count)
  el.title = label
  el.setAttribute('aria-label', label)
  const number = el.querySelector('.n')
  if (number && number.textContent !== String(count)) number.textContent = String(count)
}

/** The right edge of a worktree row: "needs you" or the age, then the glyph. */
function statusColumn(status: WorktreeStatus, t: Strings): HTMLElement {
  const column = element('span', 'status')
  if (status === 'needs') {
    const text = element('span', 'needs-text')
    text.textContent = t.needsYouShort
    column.appendChild(text)
  } else {
    column.appendChild(element('span', 'age'))
  }
  column.appendChild(statusGlyph(status))
  return column
}

function ariaLabel(row: Row, marks: RowMarks, t: Strings): string | null {
  const { node } = row
  if (node.status === null) return null
  const host = (node.hostId !== null ? marks.hostNames.get(node.hostId) : undefined) ?? t.hostLocal
  return [node.label, node.detail, statusName(t, node.status), host].filter(Boolean).join(', ')
}

/** `offline · 12m`, or just `offline` when the host was never seen. */
function offlineText(node: TreeNode, now: number, t: Strings): string {
  const ago = formatAge(node.lastSeenAt, now)
  return ago ? t.offline(ago) : t.hostOfflineWord
}

/** A host's icon, laptop or server, with its connection dot at the bottom-right. */
function hostIcon(node: TreeNode): HTMLElement {
  const wrap = element('span', 'icon')
  wrap.append(kindIcon('host', false, node.hostKind), element('i', node.online === false ? 'conn off' : 'conn on'))
  return wrap
}

/**
 * A status chip on an online host's row: a toggle button that opens (or closes) that host's scope. `data-host` and
 * `data-status` tell the panel's click handler which one was pressed.
 */
function hostChipButton(node: TreeNode, status: WorktreeStatus, count: number, pressed: boolean, t: Strings): HTMLButtonElement {
  const button = element('button', `chip chip-btn host-chip ${status}`)
  button.type = 'button'
  buildChip(button, status, count, t)
  button.dataset.host = node.hostId ?? ''
  button.dataset.status = status
  button.setAttribute('aria-pressed', String(pressed))
  const label = chipLabel(t, status, count)
  button.title = `${label}. ${t.scopeEnter(node.label)}`
  button.setAttribute('aria-label', `${node.label}, ${label}`)
  return button
}

/**
 * The summary of a host: one chip per status that has worktrees; zero counts are hidden. On an online host the chips
 * are buttons (they open its scope); on an offline one they are plain marks, since its status is only last-known.
 */
function summaryChips(node: TreeNode, marks: RowMarks, t: Strings): HTMLElement | null {
  const counts = statusCounts(node.children)
  const chips = element('span', 'chips')
  const pressable = node.online !== false && node.hostId !== null
  for (const status of STATUSES) {
    if (counts[status] === 0) continue
    const pressed = marks.scope?.hostId === node.hostId && marks.scope.statuses.has(status)
    chips.appendChild(pressable ? hostChipButton(node, status, counts[status], pressed, t) : chip(status, counts[status], t))
  }
  return chips.childElementCount > 0 ? chips : null
}

function hostAriaLabel(node: TreeNode, hasStatus: boolean, t: Strings): string {
  const counts = statusCounts(node.children)
  const parts = hasStatus ? STATUSES.filter((status) => counts[status] > 0).map((status) => chipLabel(t, status, counts[status])) : []
  return [node.label, node.online === false ? t.hostOfflineWord : t.hostOnline, ...parts].join(', ')
}

function rowElement(row: Row, marks: RowMarks, t: Strings): HTMLElement {
  const { node } = row
  const status = marks.hasStatus ? node.status : null
  const current = node.workspaceId !== null && node.workspaceId === marks.currentWorkspaceId
  const classes = [
    'row',
    `kind-${node.kind}`,
    current ? 'current' : '',
    node.key === marks.selectedKey ? 'selected' : '',
    status === 'needs' && !row.offline && !row.muted ? 'needs' : '',
    row.offline ? 'offline' : '',
    row.muted ? 'muted' : ''
  ]
  const el = element('div', classes.filter(Boolean).join(' '))
  el.dataset.key = node.key
  el.id = `row-${encodeURIComponent(node.key)}`
  el.setAttribute('role', 'treeitem')
  el.setAttribute('aria-level', String(row.depth + 1))
  el.setAttribute('aria-selected', String(node.key === marks.selectedKey))
  if (row.expandable) el.setAttribute('aria-expanded', String(row.expanded))
  el.style.paddingLeft = `${BASE_PADDING + row.depth * INDENT}px`
  el.title = node.path
  if (node.kind === 'empty') {
    el.setAttribute('aria-disabled', 'true')
    el.removeAttribute('aria-selected')
    const note = element('span', 'label')
    note.textContent = t.noWorktreesMatch
    el.append(...guides(row, marks.activeGuideKey), note)
    return el
  }
  const label = node.kind === 'host' ? hostAriaLabel(node, marks.hasStatus, t) : status ? ariaLabel(row, marks, t) : null
  if (label) el.setAttribute('aria-label', label)
  const twistie = element('span', 'twistie')
  if (row.expandable) twistie.appendChild(icon('chevron'))
  const kind = node.kind === 'host' ? hostIcon(node) : element('span', 'icon')
  if (node.kind !== 'host') kind.appendChild(kindIcon(node.kind, row.expanded))
  const text = element('span', 'label')
  text.textContent = node.label
  el.append(...guides(row, marks.activeGuideKey), twistie, kind, text)

  if (node.kind === 'host') {
    const detail = element('span', 'detail')
    detail.textContent = node.online === false ? offlineText(node, marks.now, t) : node.detail
    el.appendChild(detail)
    const chips = marks.hasStatus ? summaryChips(node, marks, t) : null
    if (chips) el.appendChild(chips)
    return el
  }
  if (node.detail) {
    const detail = element('span', 'detail')
    detail.textContent = node.detail
    el.appendChild(detail)
  }
  if (status) {
    el.appendChild(statusColumn(status, t))
  } else if (marks.hasStatus && node.workspaceId === null && row.expandable && !row.expanded) {
    // A collapsed folder or project: only the worktrees that need the user, and the working ones.
    const { needs, working } = rollup(node)
    const chips = element('span', 'chips')
    if (needs > 0) chips.appendChild(chip('needs', needs, t))
    if (working > 0) chips.appendChild(chip('working', working, t))
    if (chips.childElementCount > 0) el.appendChild(chips)
  } else if (!marks.hasStatus && node.unread && !row.expanded) {
    el.appendChild(element('span', 'dot'))
  }
  return el
}

/** Everything that shows on a row except the age, which is refreshed in place. */
function signature(row: Row, marks: RowMarks): string {
  const { node } = row
  return JSON.stringify([
    node.key,
    node.kind,
    node.label,
    node.detail,
    node.path,
    node.status,
    node.hostId,
    node.hostKind,
    node.online,
    row.offline,
    row.muted,
    node.kind === 'host' && marks.hasStatus ? [statusCounts(node.children), marks.scope?.hostId === node.hostId ? [...marks.scope.statuses] : null] : null,
    node.kind === 'worktree' || node.workspaceId !== null ? (node.hostId !== null ? marks.hostNames.get(node.hostId) : null) : null,
    node.unread,
    node.workspaceId === marks.currentWorkspaceId && node.workspaceId !== null,
    node.key === marks.selectedKey,
    row.depth,
    row.ancestors.map((ancestor) => ancestor === marks.activeGuideKey),
    row.expandable,
    row.expanded,
    marks.hasStatus,
    marks.hasStatus && node.workspaceId === null && row.expandable && !row.expanded ? rollup(node) : null
  ])
}

const cache = new Map<string, { readonly el: HTMLElement; readonly sig: string }>()

/** Sets the age label of every status row, from its `statusSince`; called after a redraw and as time passes. */
export function refreshAges(rows: readonly Row[], now: number, t: Strings): void {
  for (const row of rows) {
    if (row.node.kind === 'host' && row.node.online === false) {
      const detail = cache.get(row.node.key)?.el.querySelector('.detail')
      const text = offlineText(row.node, now, t)
      if (detail && detail.textContent !== text) detail.textContent = text
      continue
    }
    if (row.node.status === null || row.node.status === 'needs') continue
    const age = cache.get(row.node.key)?.el.querySelector('.age')
    const text = formatAge(row.node.statusSince, now)
    if (age && age.textContent !== text) age.textContent = text
  }
}

export function renderRows(tree: HTMLElement, rows: readonly Row[], marks: RowMarks, t: Strings): void {
  if (tree.firstElementChild && !tree.firstElementChild.classList.contains('row')) tree.replaceChildren()
  // The element for each row: the one already drawn when nothing about the row changed, else a new one.
  const elements = rows.map((row) => {
    const sig = signature(row, marks)
    const cached = cache.get(row.node.key)
    if (cached && cached.sig === sig && cached.el.parentElement === tree) return cached.el
    const el = rowElement(row, marks, t)
    cache.set(row.node.key, { el, sig })
    return el
  })
  // Drop what is no longer shown first, so the rows that stay are not moved (a move restarts their animation).
  const keep = new Set<Element>(elements)
  for (const child of Array.from(tree.children)) if (!keep.has(child)) child.remove()
  elements.forEach((el, index) => {
    const at = tree.children[index]
    if (at !== el) tree.insertBefore(el, at ?? null)
  })
  const wanted = new Set(rows.map((row) => row.node.key))
  for (const key of [...cache.keys()]) if (!wanted.has(key)) cache.delete(key)
  refreshAges(rows, marks.now, t)

  const selected = marks.selectedKey ? cache.get(marks.selectedKey)?.el : undefined
  if (selected) {
    tree.setAttribute('aria-activedescendant', selected.id)
    if (marks.reveal) selected.scrollIntoView({ block: 'nearest' })
  } else {
    tree.removeAttribute('aria-activedescendant')
  }
}

export function renderMessage(tree: HTMLElement, text: string, isError = false): void {
  cache.clear()
  const message = element('div', isError ? 'message error' : 'message')
  message.textContent = text
  tree.replaceChildren(message)
}
