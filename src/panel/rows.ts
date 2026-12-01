// Pure tree-view logic: which rows show, which indent guide is highlighted, where the keyboard
// moves the selection, and which row is the focused workspace. No DOM here, so it is unit-tested.
import { migrateKey, shortBranch } from '../tree'
import { STATUSES, type TreeNode, type WorktreeStatus } from '../types'

export interface Row {
  readonly node: TreeNode
  readonly depth: number
  /** Keys of the rows this one sits under, outermost first; one per indent guide. */
  readonly ancestors: readonly string[]
  readonly expandable: boolean
  readonly expanded: boolean
  /** True under an offline host: the row shows last-known status, muted. */
  readonly offline: boolean
}

/** A row's background colour: its own, else the nearest coloured row above it, so a folder tints its group. */
export function tintOf(row: Row, colors: Readonly<Record<string, string>>): string | null {
  const keys = [row.node.key, ...[...row.ancestors].reverse()]
  return keys.map((key) => colors[key]).find((color) => color !== undefined) ?? null
}

/** Stored colours, with anything that is not a #rrggbb value dropped. */
export function parseColors(stored: unknown): Record<string, string> {
  if (typeof stored !== 'object' || stored === null) return {}
  const valid = (entry: [string, unknown]): entry is [string, string] =>
    typeof entry[1] === 'string' && /^#[0-9a-f]{6}$/i.test(entry[1])
  return Object.fromEntries(Object.entries(stored).filter(valid))
}

/** Stored colours keyed the way hosts expect (see `migrateKey`); where two old keys map to one, the later wins. */
export function migrateColors(colors: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(colors).map(([key, color]) => [migrateKey(key), color]))
}

/** Stored collapse keys in host-prefixed form, without duplicates. */
export function migrateCollapsed(keys: readonly string[]): string[] {
  return [...new Set(keys.map(migrateKey))]
}

function matches(node: TreeNode, needle: string): boolean {
  return [node.label, node.detail, node.workspaceName].some((text) => text?.toLowerCase().includes(needle))
}

/** The statuses the tree shows; null (or all four) means no status filter. */
export type StatusFilter = ReadonlySet<WorktreeStatus> | null

/** True when the filter hides at least one status. */
export function statusFilterActive(statuses: StatusFilter): statuses is ReadonlySet<WorktreeStatus> {
  return statuses !== null && STATUSES.some((status) => !statuses.has(status))
}

/**
 * The node with only the parts that show. A worktree shows when its status is selected and it matches
 * the text (its own label or branch, or an ancestor's, in which case it keeps all it holds); a
 * container shows when anything in it does. With no status filter a matching container shows alone.
 */
function prune(node: TreeNode, needle: string, statuses: StatusFilter, ancestorMatched: boolean): TreeNode | null {
  const matched = ancestorMatched || (needle !== '' && matches(node, needle))
  const textMatch = needle === '' || matched
  const children = node.children
    .map((child) => prune(child, needle, statuses, matched))
    .filter((child): child is TreeNode => !!child)
  const own = !statusFilterActive(statuses) || (node.workspaceId !== null && node.status !== null && statuses.has(node.status))
  if (!((own && textMatch) || children.length > 0)) return null
  // Keep the original node when nothing below it was cut, so unchanged rows stay the same objects.
  return children.length === node.children.length && children.every((child, index) => child === node.children[index])
    ? node
    : { ...node, children }
}

/**
 * The tree as the text and status filters leave it. A host always stays, whatever it holds: its row and
 * summary are useful on their own, and an open one with nothing left shows "No worktrees match".
 */
export function filterTree(nodes: readonly TreeNode[], filter: string, statuses: StatusFilter = null): readonly TreeNode[] {
  const needle = filter.trim().toLowerCase()
  if (!needle && !statusFilterActive(statuses)) return nodes
  return nodes.flatMap((node) => {
    if (node.kind !== 'host') return prune(node, needle, statuses, false) ?? []
    const matched = needle !== '' && matches(node, needle)
    const children = node.children
      .map((child) => prune(child, needle, statuses, matched))
      .filter((child): child is TreeNode => !!child)
    return [children.length === node.children.length && children.every((child, index) => child === node.children[index]) ? node : { ...node, children }]
  })
}

/** The placeholder row of an open host whose worktrees are all filtered out. */
function emptyNode(host: TreeNode): TreeNode {
  return {
    key: `${host.key}/empty`,
    kind: 'empty',
    label: '',
    detail: null,
    path: '',
    workspaceId: null,
    workspaceName: null,
    branch: null,
    unread: false,
    hostId: host.hostId,
    hostKind: null,
    online: null,
    lastSeenAt: null,
    identityKey: null,
    status: null,
    statusSince: null,
    children: []
  }
}

/**
 * The rows to draw, in order. While a text or status filter is active every shown container is
 * open, whatever was collapsed; the stored collapse state is not touched.
 */
export function visibleRows(
  nodes: readonly TreeNode[],
  collapsed: ReadonlySet<string>,
  filter = '',
  statuses: StatusFilter = null
): Row[] {
  const filtering = filter.trim().length > 0 || statusFilterActive(statuses)
  const holds = new Map(nodes.map((node) => [node.key, node.children.length]))
  const walk = (list: readonly TreeNode[], ancestors: readonly string[], offline: boolean): Row[] =>
    list.flatMap((node) => {
      const host = node.kind === 'host'
      // A host keeps its chevron while a filter hides all it holds, and keeps its own collapse state.
      const expandable = node.children.length > 0 || (host && (holds.get(node.key) ?? 0) > 0)
      const expanded = expandable && ((filtering && !host) || !collapsed.has(node.key))
      // Under an offline host (and on its own row) everything shows muted, with last-known status.
      const dark = offline || (host && node.online === false)
      const row: Row = { node, depth: ancestors.length, ancestors, expandable, expanded, offline: dark }
      if (!expanded) return [row]
      const below = [...ancestors, node.key]
      if (host && node.children.length === 0) {
        return [row, { node: emptyNode(node), depth: below.length, ancestors: below, expandable: false, expanded: false, offline: dark }]
      }
      return [row, ...walk(node.children, below, dark)]
    })
  return walk(filterTree(nodes, filter, statuses), [], false)
}

/**
 * The container whose guide is highlighted, as in VS Code: the selected row's own guide when it is
 * an open container, else the guide of the container it sits in.
 */
export function activeGuideKey(rows: readonly Row[], selectedKey: string | null): string | null {
  const row = rows.find((candidate) => candidate.node.key === selectedKey)
  if (!row) return null
  if (row.expanded) return row.node.key
  return row.ancestors[row.ancestors.length - 1] ?? null
}

export type NavKey = 'up' | 'down' | 'left' | 'right' | 'home' | 'end'

export interface NavResult {
  readonly selectedKey: string | null
  /** A container to expand (`right` on a closed one) or collapse (`left` on an open one). */
  readonly toggle: { readonly key: string; readonly expanded: boolean } | null
}

/** Arrow-key behaviour of VS Code's explorer. */
export function navigate(all: readonly Row[], selectedKey: string | null, key: NavKey): NavResult {
  const rows = all.filter((row) => row.node.kind !== 'empty')
  if (rows.length === 0) return { selectedKey: null, toggle: null }
  const index = rows.findIndex((row) => row.node.key === selectedKey)
  const at = (i: number): NavResult => ({ selectedKey: rows[Math.max(0, Math.min(rows.length - 1, i))].node.key, toggle: null })
  if (index < 0 || key === 'home') return at(0)
  if (key === 'end') return at(rows.length - 1)
  if (key === 'up') return at(index - 1)
  if (key === 'down') return at(index + 1)
  const row = rows[index]
  if (key === 'right') {
    if (!row.expandable) return at(index)
    if (!row.expanded) return { selectedKey: row.node.key, toggle: { key: row.node.key, expanded: true } }
    return at(index + 1)
  }
  if (row.expanded) return { selectedKey: row.node.key, toggle: { key: row.node.key, expanded: false } }
  const parent = row.ancestors[row.ancestors.length - 1]
  return { selectedKey: parent ?? row.node.key, toggle: null }
}

export interface FocusedWorkspace {
  readonly displayName: string
  readonly branch: string
}

/** The openable rows Orca's own window can be showing: not a paired server's, which opens in the server's window. */
function workspaceNodes(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) =>
    node.hostKind === 'environment' ? [] : [...(node.workspaceId ? [node] : []), ...workspaceNodes(node.children)]
  )
}

/**
 * The workspace Orca has focused. Orca reports only its name and branch, so a match counts only
 * when it is unique; otherwise the previous answer stays if it still fits.
 */
export function focusedWorkspaceId(
  nodes: readonly TreeNode[],
  focused: FocusedWorkspace | null,
  previous: string | null
): string | null {
  if (!focused) return null
  const branch = shortBranch(focused.branch)
  const fits = (node: TreeNode): boolean =>
    node.workspaceName === focused.displayName && (!branch || !node.branch || node.branch === branch)
  const candidates = workspaceNodes(nodes).filter(fits)
  if (candidates.length === 1) return candidates[0].workspaceId
  return candidates.some((node) => node.workspaceId === previous) ? previous : null
}

/** Keys of the containers above a node, so a focused workspace inside a closed folder can be shown. */
export function pathTo(nodes: readonly TreeNode[], predicate: (node: TreeNode) => boolean): string[] | null {
  for (const node of nodes) {
    if (predicate(node)) return []
    const below = pathTo(node.children, predicate)
    if (below) return [node.key, ...below]
  }
  return null
}

export function containerKeys(nodes: readonly TreeNode[]): string[] {
  return nodes.flatMap((node) => (node.children.length > 0 ? [node.key, ...containerKeys(node.children)] : []))
}

/**
 * Whether any container is open, by the stored collapse state (a typed filter only shows folders
 * open, it does not change them). Decides if the Expand/Collapse-all toggle collapses or expands.
 */
export function anyExpanded(nodes: readonly TreeNode[], collapsed: ReadonlySet<string>): boolean {
  return containerKeys(nodes).some((key) => !collapsed.has(key))
}

// ---------------------------------------------------------------- agent status

export type StatusCounts = Readonly<Record<WorktreeStatus, number>>

function emptyCounts(): Record<WorktreeStatus, number> {
  return { needs: 0, working: 0, done: 0, idle: 0 }
}

function descend(nodes: readonly TreeNode[], visit: (node: TreeNode) => void): void {
  for (const node of nodes) {
    visit(node)
    descend(node.children, visit)
  }
}

/** How many worktrees have each status, whatever is collapsed or filtered out. */
export function statusCounts(nodes: readonly TreeNode[]): StatusCounts {
  const counts = emptyCounts()
  descend(nodes, (node) => {
    if (node.status !== null) counts[node.status] += 1
  })
  return counts
}

/** What a collapsed folder or project shows for the worktrees below it: only `needs` and `working`. */
export function rollup(node: TreeNode): { readonly needs: number; readonly working: number } {
  const { needs, working } = statusCounts(node.children)
  return { needs, working }
}

/** Flips one status in the filter; the last one cannot be switched off, so the tree is never empty by filter alone. */
export function toggleStatus(selected: ReadonlySet<WorktreeStatus>, status: WorktreeStatus): ReadonlySet<WorktreeStatus> {
  const next = new Set(selected)
  if (!next.delete(status)) next.add(status)
  return next.size === 0 ? selected : next
}

/** The stored filter: a list of statuses, anything else (or an empty list) meaning all. */
export function parseStatusFilter(stored: unknown): ReadonlySet<WorktreeStatus> {
  const valid = Array.isArray(stored) ? STATUSES.filter((status) => stored.includes(status)) : []
  return new Set(valid.length > 0 ? valid : STATUSES)
}

/** The selected statuses in a fixed order, for storage and for the "Showing ..." line. */
export function selectedStatuses(selected: ReadonlySet<WorktreeStatus>): WorktreeStatus[] {
  return STATUSES.filter((status) => selected.has(status))
}

/** The hosts that are reachable: an offline host's last-known `needs` is never counted. */
function onlineHosts(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.filter((node) => !(node.kind === 'host' && node.online === false))
}

/** Keys of the worktrees that need the user, in tree order, on online hosts (not hiding anything collapsed or filtered). */
export function needsKeys(nodes: readonly TreeNode[]): string[] {
  const keys: string[] = []
  descend(onlineHosts(nodes), (node) => {
    if (node.status === 'needs') keys.push(node.key)
  })
  return keys
}

/** The online hosts that have a worktree needing the user. */
export function needsHosts(nodes: readonly TreeNode[]): string[] {
  const hosts = new Set<string>()
  descend(onlineHosts(nodes), (node) => {
    if (node.status === 'needs' && node.hostId !== null) hosts.add(node.hostId)
  })
  return [...hosts]
}

/** The `needs` worktree after `after` in tree order, wrapping round; the first when `after` is not one. */
export function nextNeeds(keys: readonly string[], after: string | null): string | null {
  if (keys.length === 0) return null
  const at = after === null ? -1 : keys.indexOf(after)
  return keys[(at + 1) % keys.length]
}

/** The label of the Jump button: its plain name until it has jumped, then `n/total`. */
export function jumpPosition(keys: readonly string[], at: string | null): { index: number; total: number } | null {
  const index = at === null ? -1 : keys.indexOf(at)
  return index < 0 ? null : { index: index + 1, total: keys.length }
}

export interface JumpPlan {
  readonly key: string
  /** The collapse state with the target's ancestors opened. */
  readonly collapsed: ReadonlySet<string>
  /** The status filter, with `needs` added back if it was hidden. */
  readonly statuses: ReadonlySet<WorktreeStatus>
  /** The text filter, cleared if it would hide the target. */
  readonly text: string
}

/** Where Jump goes and what has to change on the way for the row to be on screen; null when nothing needs the user. */
export function planJump(
  nodes: readonly TreeNode[],
  after: string | null,
  collapsed: ReadonlySet<string>,
  statuses: ReadonlySet<WorktreeStatus>,
  text: string
): JumpPlan | null {
  const key = nextNeeds(needsKeys(nodes), after)
  if (key === null) return null
  const above = pathTo(nodes, (node) => node.key === key) ?? []
  const nextStatuses = statuses.has('needs') ? statuses : new Set<WorktreeStatus>([...statuses, 'needs'])
  const shown = visibleRows(nodes, collapsed, text, nextStatuses).some((row) => row.node.key === key)
  return {
    key,
    collapsed: new Set([...collapsed].filter((open) => !above.includes(open))),
    statuses: nextStatuses,
    text: shown ? text : ''
  }
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** `3m`, `1h`, `2d`: how long ago, in the largest whole unit; empty when unknown. */
export function formatAge(since: number | null, now: number): string {
  if (since === null) return ''
  const elapsed = Math.max(0, now - since)
  if (elapsed < MINUTE) return '<1m'
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`
  return `${Math.floor(elapsed / DAY)}d`
}
