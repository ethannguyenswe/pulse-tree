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
  /** A row kept in a host scope after its status stopped matching: it shows its new glyph, muted. */
  readonly muted: boolean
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
    repoId: null,
    primary: false,
    folder: false,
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
  statuses: StatusFilter = null,
  scope: HostScopeView | null = null
): Row[] {
  if (scope && nodes.some((node) => node.kind === 'host' && node.hostId === scope.hostId)) {
    return scopedRows(nodes, filter, scope)
  }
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
      const row: Row = { node, depth: ancestors.length, ancestors, expandable, expanded, offline: dark, muted: false }
      if (!expanded) return [row]
      const below = [...ancestors, node.key]
      if (host && node.children.length === 0) {
        return [row, { node: emptyNode(node), depth: below.length, ancestors: below, expandable: false, expanded: false, offline: dark, muted: false }]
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

// ---------------------------------------------------------------- host scope

/** A temporary view of one host's worktrees with chosen statuses. It replaces the status filter while open and is never stored. */
export interface HostScope {
  readonly hostId: string
  readonly statuses: ReadonlySet<WorktreeStatus>
}

/** A scope with the worktrees listed so far: those that matched when it opened or entered it since, which stay until it is left. */
export interface HostScopeView extends HostScope {
  readonly listed: ReadonlySet<string>
}

export type ScopeAction =
  | { readonly type: 'chip'; readonly hostId: string; readonly status: WorktreeStatus; readonly alt: boolean }
  /** A global status chip (or All) was pressed: the scope ends and the global filter applies. */
  | { readonly type: 'global' }
  /** Escape, or the scope bar's close button. */
  | { readonly type: 'leave' }

/**
 * What the scope is after an action. A plain click on a host's status chip scopes to that status, or leaves when
 * that host's chip is already the pressed one; Alt/Option+click adds or removes a status in the scope of the same
 * host (leaving when none is left), and starts a scope with that status anywhere else.
 */
export function reduceScope(scope: HostScope | null, action: ScopeAction): HostScope | null {
  if (action.type !== 'chip') return null
  const { hostId, status } = action
  const same = scope !== null && scope.hostId === hostId
  if (!action.alt) return same && scope.statuses.has(status) ? null : { hostId, statuses: new Set([status]) }
  if (!same) return { hostId, statuses: new Set([status]) }
  const next = new Set(scope.statuses)
  if (!next.delete(status)) next.add(status)
  return next.size === 0 ? null : { hostId, statuses: new Set(STATUSES.filter((one) => next.has(one))) }
}

interface ScopeEntry {
  /** The worktree as a flat row shows it: its name, with the project it belongs to where the branch normally is. */
  readonly node: TreeNode
  readonly source: TreeNode
  readonly project: string | null
}

/** Every worktree under a host that has a status, with the project it sits in (none when the project row is the worktree). */
function hostWorktrees(host: TreeNode): ScopeEntry[] {
  const walk = (nodes: readonly TreeNode[], project: string | null): ScopeEntry[] =>
    nodes.flatMap((node) => {
      const own = node.kind === 'repo' || node.kind === 'home' ? node.label : project
      const entry: ScopeEntry[] =
        node.workspaceId !== null && node.status !== null
          ? [{ node: { ...node, detail: node.kind === 'worktree' ? own : null, children: [] }, source: node, project: node.kind === 'worktree' ? own : null }]
          : []
      return [...entry, ...walk(node.children, own)]
    })
  return walk(host.children, null)
}

function findHost(nodes: readonly TreeNode[], hostId: string): TreeNode | undefined {
  return nodes.find((node) => node.kind === 'host' && node.hostId === hostId)
}

/** Most recent status change first; rows with no known time last, then by name. */
function bySince(a: ScopeEntry, b: ScopeEntry): number {
  const left = a.node.statusSince ?? -Infinity
  const right = b.node.statusSince ?? -Infinity
  if (left !== right) return left < right ? 1 : -1
  return byName(a.node, b.node)
}

function byName(a: TreeNode, b: TreeNode): number {
  return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) || a.key.localeCompare(b.key)
}

/** Keys of the worktrees on the scoped host whose status is in the scope right now. */
export function scopeKeys(nodes: readonly TreeNode[], scope: HostScope): ReadonlySet<string> {
  const host = findHost(nodes, scope.hostId)
  return new Set(host ? hostWorktrees(host).filter(({ node }) => node.status !== null && scope.statuses.has(node.status)).map(({ node }) => node.key) : [])
}

/**
 * The listed set after a data update: what was listed (minus what no longer exists) plus every worktree that now
 * matches, so a row that stops matching stays until the scope is left. The same set comes back when nothing changed.
 */
export function growListed(nodes: readonly TreeNode[], scope: HostScope, listed: ReadonlySet<string>): ReadonlySet<string> {
  const host = findHost(nodes, scope.hostId)
  const present = new Set(host ? hostWorktrees(host).map(({ node }) => node.key) : [])
  const next = new Set([...listed].filter((key) => present.has(key)))
  for (const key of scopeKeys(nodes, scope)) next.add(key)
  return next.size === listed.size && [...next].every((key) => listed.has(key)) ? listed : next
}

/** How many worktrees on the scoped host have a scoped status right now (what the scope bar counts). */
export function scopeCount(nodes: readonly TreeNode[], scope: HostScope): number {
  return scopeKeys(nodes, scope).size
}

/** True when the host (and so a scope on it) is still in the tree. */
export function scopeExists(nodes: readonly TreeNode[], scope: HostScope): boolean {
  return findHost(nodes, scope.hostId) !== undefined
}

/** The listed worktrees of a scoped host as flat rows, most recent status change first; the text filter applies. */
function scopedEntries(host: TreeNode, filter: string, scope: HostScopeView): { node: TreeNode; muted: boolean }[] {
  const needle = filter.trim().toLowerCase()
  const hostMatches = needle !== '' && matches(host, needle)
  return hostWorktrees(host)
    .filter(({ node }) => (node.status !== null && scope.statuses.has(node.status)) || scope.listed.has(node.key))
    .filter(({ source, project }) => needle === '' || hostMatches || matches(source, needle) || (project?.toLowerCase().includes(needle) ?? false))
    .sort(bySince)
    .map(({ node }) => ({ node, muted: node.status === null || !scope.statuses.has(node.status) }))
}

/**
 * The rows of a host scope: every host as a summary row (the other hosts closed, whatever the stored collapse
 * state, which is not touched), and under the scoped host a flat list of its worktrees.
 */
function scopedRows(nodes: readonly TreeNode[], filter: string, scope: HostScopeView): Row[] {
  return nodes.flatMap((node): Row[] => {
    if (node.kind !== 'host') return []
    const offline = node.online === false
    if (node.hostId !== scope.hostId) {
      return [{ node, depth: 0, ancestors: [], expandable: node.children.length > 0, expanded: false, offline, muted: false }]
    }
    const host: Row = { node, depth: 0, ancestors: [], expandable: true, expanded: true, offline, muted: false }
    const below = [node.key]
    const entries = scopedEntries(node, filter, scope)
    if (entries.length === 0) return [host, { node: emptyNode(node), depth: 1, ancestors: below, expandable: false, expanded: false, offline, muted: false }]
    return [host, ...entries.map(({ node: entry, muted }): Row => ({ node: entry, depth: 1, ancestors: below, expandable: false, expanded: false, offline, muted }))]
  })
}

/**
 * The row n / p (and Jump, in a scope) goes to: the next or previous key, wrapping round; the first (n) or last (p)
 * when `at` is not listed.
 */
export function stepListed(keys: readonly string[], at: string | null, direction: 1 | -1): string | null {
  if (keys.length === 0) return null
  const index = at === null ? -1 : keys.indexOf(at)
  if (index < 0) return direction === 1 ? keys[0] : keys[keys.length - 1]
  return keys[(index + direction + keys.length) % keys.length]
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

/**
 * The counts on the status chips: worktrees on online hosts only (an offline host's last-known status is
 * never counted), whatever is collapsed, and whatever the status and text filters hide.
 */
export function chipCounts(nodes: readonly TreeNode[]): StatusCounts {
  return statusCounts(onlineHosts(nodes))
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

/** What pressing a status chip leaves selected: with Option/Alt only that status, otherwise it is flipped. */
export function pressStatus(selected: ReadonlySet<WorktreeStatus>, status: WorktreeStatus, only: boolean): ReadonlySet<WorktreeStatus> {
  return only ? new Set([status]) : toggleStatus(selected, status)
}

/** The selected statuses in a fixed order, for storage. */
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
