// The panel: a VS Code-style project tree with indent guides. Orca wraps this module in a page.
import type {} from 'orca/frame'
import '../protocol'
import { withHostNode } from '../tree'
import { STATUSES, type ProjectTree, type TreeNode, type WorktreeStatus } from '../types'
import { statusName, strings } from './i18n'
import { icon, setIcon, statusGlyph, type IconName } from './icons'
import {
  activeGuideKey,
  anyExpanded,
  containerKeys,
  focusedWorkspaceId,
  jumpPosition,
  migrateCollapsed,
  navigate,
  needsHosts,
  needsKeys,
  parseStatusFilter,
  pathTo,
  planJump,
  selectedStatuses,
  statusCounts,
  statusFilterActive,
  toggleStatus,
  visibleRows,
  type FocusedWorkspace,
  type NavKey,
  type Row
} from './rows'
import { openMenu, type MenuEntry } from './contextMenu'
import { openCreateDialog, openDeleteDialog } from './dialogs'
import { CSS } from './style'
import { refreshAges, renderMessage, renderRows } from './view'
import { childTargets, descendantTargets, menuItems, targetOf } from '../worktrees'

const COLLAPSED_KEY = 'collapsed'
/** Where an earlier version kept per-row background colours; deleted once on load. */
const LEGACY_COLORS_KEY = 'colors'
const STATUS_FILTER_KEY = 'statusFilter'
/** Creating (with an agent and the project's setup) and deleting can take a while; a panel request may wait 120 s at most. */
const SLOW_REQUEST_MS = 120_000
const RELOAD_DELAY_MS = 400
const AGE_TICK_MS = 30_000
/** How often paired servers, which have no events, are asked again while the panel is visible. */
const REMOTE_POLL_MS = 5_000

interface State {
  readonly tree: ProjectTree | null
  readonly error: string | null
  readonly collapsed: ReadonlySet<string>
  readonly filter: string
  /** The statuses the tree shows (all four: no status filter). */
  readonly statuses: ReadonlySet<WorktreeStatus>
  /** The worktree Jump last went to, so the next press goes on to the following one. */
  readonly jumpKey: string | null
  readonly selectedKey: string | null
  readonly currentWorkspaceId: string | null
  readonly focused: FocusedWorkspace | null
}

const t = strings(orca.locale)
let state: State = {
  tree: null,
  error: null,
  collapsed: new Set(),
  filter: '',
  statuses: new Set(STATUSES),
  jumpKey: null,
  selectedKey: null,
  currentWorkspaceId: null,
  focused: null
}
let rows: Row[] = []

// ---------------------------------------------------------------- page

const style = document.createElement('style')
style.textContent = CSS
document.head.appendChild(style)

const toolbar = document.createElement('div')
toolbar.className = 'toolbar'
const search = document.createElement('input')
search.className = 'search'
search.type = 'search'
search.placeholder = t.filter
search.setAttribute('aria-label', t.filter)
const treeEl = document.createElement('div')
treeEl.className = 'tree'
treeEl.tabIndex = 0
treeEl.setAttribute('role', 'tree')
treeEl.setAttribute('aria-label', t.tree)
const footer = document.createElement('div')
footer.className = 'footer'

function toolButton(name: IconName, label: string, onPress: () => void): HTMLButtonElement {
  const button = document.createElement('button')
  button.className = 'tool'
  button.type = 'button'
  button.title = label
  button.setAttribute('aria-label', label)
  button.appendChild(icon(name))
  button.addEventListener('click', onPress)
  return button
}

const filterButton = toolButton('filter', t.statusFilter, () => togglePopover())
filterButton.hidden = true
filterButton.setAttribute('aria-haspopup', 'dialog')
filterButton.setAttribute('aria-expanded', 'false')
const filterBadge = document.createElement('i')
filterBadge.className = 'badge'
filterBadge.hidden = true
filterButton.appendChild(filterBadge)

// Order: search, Filter, Refresh, Expand/Collapse all, Sidebar.
const refreshButton = toolButton('refresh', t.refresh, () => void reload(true))
const toggleAllButton = toolButton('collapseAll', t.collapseAll, () => toggleAll())
toolbar.append(
  search,
  filterButton,
  refreshButton,
  toggleAllButton,
  toolButton('sidebar', t.toggleSidebar, () => void toggleSidebar())
)

const attention = document.createElement('div')
attention.className = 'attention'
attention.hidden = true
attention.setAttribute('role', 'status')
const attentionText = document.createElement('span')
attentionText.className = 'text'
const jumpButton = document.createElement('button')
jumpButton.type = 'button'
jumpButton.addEventListener('click', () => jump())
attention.append(attentionText, jumpButton)

const showing = document.createElement('div')
showing.className = 'showing'
showing.hidden = true
const showingText = document.createElement('span')
showingText.className = 'text'
const clearButton = document.createElement('button')
clearButton.type = 'button'
clearButton.textContent = t.clear
clearButton.addEventListener('click', () => setStatuses(new Set(STATUSES)))
showing.append(showingText, clearButton)

document.body.append(toolbar, attention, showing, treeEl, footer)

// ---------------------------------------------------------------- status filter popover

const popover = document.createElement('div')
popover.className = 'popover'
popover.id = 'status-popover'
popover.hidden = true
popover.setAttribute('role', 'dialog')
popover.setAttribute('aria-label', t.statusFilter)
filterButton.setAttribute('aria-controls', popover.id)
const popoverTitle = document.createElement('div')
popoverTitle.className = 'title'
popoverTitle.textContent = t.popoverTitle
popover.appendChild(popoverTitle)

const options = new Map<WorktreeStatus, { box: HTMLInputElement; count: HTMLElement }>()
for (const status of STATUSES) {
  const option = document.createElement('div')
  option.className = 'option'
  const label = document.createElement('label')
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.addEventListener('change', () => setStatuses(toggleStatus(state.statuses, status)))
  const name = document.createElement('span')
  name.textContent = statusName(t, status)
  label.append(box, statusGlyph(status), name)
  const count = document.createElement('span')
  count.className = 'count'
  const only = document.createElement('button')
  only.type = 'button'
  only.className = 'only'
  only.textContent = t.only
  only.setAttribute('aria-label', `${t.only}: ${statusName(t, status)}`)
  only.addEventListener('click', () => setStatuses(new Set([status])))
  option.append(label, count, only)
  popover.appendChild(option)
  options.set(status, { box, count })
}
const showAll = document.createElement('button')
showAll.type = 'button'
showAll.className = 'show-all'
showAll.textContent = t.showAll
showAll.addEventListener('click', () => setStatuses(new Set(STATUSES)))
popover.appendChild(showAll)
document.body.appendChild(popover)

const popoverOpen = (): boolean => !popover.hidden

function placePopover(): void {
  const anchor = filterButton.getBoundingClientRect()
  const { width } = popover.getBoundingClientRect()
  popover.style.top = `${anchor.bottom + 4}px`
  popover.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`
}

window.addEventListener('resize', () => {
  if (popoverOpen()) placePopover()
})

function onPopoverPointer(event: Event): void {
  const target = event.target instanceof Node ? event.target : null
  if (target && !popover.contains(target) && !filterButton.contains(target)) closePopover()
}

function onPopoverKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  closePopover()
}

function openPopover(): void {
  popover.hidden = false
  filterButton.setAttribute('aria-expanded', 'true')
  placePopover()
  document.addEventListener('pointerdown', onPopoverPointer, true)
  document.addEventListener('keydown', onPopoverKey, true)
  options.get(STATUSES.find((status) => state.statuses.has(status)) ?? 'needs')?.box.focus()
}

/** Closes the popover and gives focus back to the Filter button. */
function closePopover(): void {
  if (!popoverOpen()) return
  popover.hidden = true
  filterButton.setAttribute('aria-expanded', 'false')
  document.removeEventListener('pointerdown', onPopoverPointer, true)
  document.removeEventListener('keydown', onPopoverKey, true)
  filterButton.focus()
}

function togglePopover(): void {
  if (popoverOpen()) closePopover()
  else openPopover()
}

// ---------------------------------------------------------------- state

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/** One button for both directions: label, tooltip, aria-label and icon always name what it will do next. */
function updateToggleAll(): void {
  const open = anyExpanded(state.tree?.nodes ?? [], state.collapsed)
  const label = open ? t.collapseAll : t.expandAll
  toggleAllButton.title = label
  toggleAllButton.setAttribute('aria-label', label)
  const svg = toggleAllButton.querySelector('svg')
  if (svg) setIcon(svg, open ? 'collapseAll' : 'expandAll')
}

function toggleAll(): void {
  const nodes = state.tree?.nodes ?? []
  setCollapsed(anyExpanded(nodes, state.collapsed) ? new Set(containerKeys(nodes)) : new Set())
}

/** The status filter as the tree uses it: none when agent status is unavailable. */
function statusFilter(): ReadonlySet<WorktreeStatus> | null {
  return state.tree?.hasStatus ? state.statuses : null
}

function updateFooter(): void {
  const notes: string[] = []
  if (state.tree?.source === 'host') notes.push(t.hostSource)
  if (state.tree && !state.tree.hasStatus) notes.push(t.noStatusSource)
  const key = notes.join('\n')
  if (footer.dataset.notes === key) return
  footer.dataset.notes = key
  footer.replaceChildren(
    ...notes.map((note) => {
      const line = document.createElement('div')
      line.textContent = note
      return line
    })
  )
}

/** Filter button, "Showing ..." line, popover counts and the attention bar: all follow the loaded statuses. */
function updateStatusControls(): void {
  const tree = state.tree
  const hasStatus = tree?.hasStatus === true
  const nodes = tree?.nodes ?? []
  filterButton.hidden = !hasStatus
  const active = hasStatus && statusFilterActive(state.statuses)
  filterBadge.hidden = !active
  if (!hasStatus) closePopover()

  showing.hidden = !active
  if (active) showingText.textContent = t.showing(selectedStatuses(state.statuses).map((status) => statusName(t, status)).join(', '))

  const counts = statusCounts(nodes)
  for (const [status, { box, count }] of options) {
    box.checked = state.statuses.has(status)
    count.textContent = String(counts[status])
  }

  const needs = needsKeys(nodes)
  attention.hidden = !hasStatus || needs.length === 0
  if (!attention.hidden) {
    attentionText.textContent = t.attention(needs.length, needsHosts(nodes).length)
    const at = jumpPosition(needs, state.jumpKey)
    jumpButton.textContent = at ? `${at.index}/${at.total}` : t.jump
    jumpButton.setAttribute('aria-label', at ? `${t.jump} ${at.index}/${at.total}` : t.jump)
  }
}

function render(reveal = false): void {
  updateToggleAll()
  updateFooter()
  updateStatusControls()
  if (!state.tree) {
    renderMessage(treeEl, state.error ? `${t.loadFailed}: ${state.error}` : t.loading, state.error !== null)
    return
  }
  rows = visibleRows(state.tree.nodes, state.collapsed, state.filter, statusFilter())
  if (rows.length === 0) {
    renderMessage(treeEl, state.filter || statusFilterActive(statusFilter()) ? t.noMatch : t.empty)
    return
  }
  renderRows(
    treeEl,
    rows,
    {
      selectedKey: state.selectedKey,
      currentWorkspaceId: state.currentWorkspaceId,
      activeGuideKey: activeGuideKey(rows, state.selectedKey),
      hasStatus: state.tree.hasStatus,
      now: Date.now(),
      hostNames: new Map(state.tree.nodes.flatMap((node) => (node.kind === 'host' && node.hostId ? [[node.hostId, node.label] as const] : []))),
      reveal
    },
    t
  )
}

function setState(next: Partial<State>): void {
  // Scroll only when the selection moved: a background update must leave the scroll where the user put it.
  const reveal = 'selectedKey' in next && next.selectedKey !== state.selectedKey
  state = { ...state, ...next }
  render(reveal)
}

function setCollapsed(collapsed: ReadonlySet<string>): void {
  setState({ collapsed })
  orca.storage.set(COLLAPSED_KEY, [...collapsed]).catch((error: unknown) => {
    setState({ error: errorText(error) })
  })
}

function setStatuses(statuses: ReadonlySet<WorktreeStatus>): void {
  setState({ statuses })
  orca.storage.set(STATUS_FILTER_KEY, selectedStatuses(statuses)).catch((error: unknown) => {
    setState({ error: errorText(error) })
  })
}

/** Goes to the next worktree that needs the user, opening what hides it, and selects and scrolls to it. */
function jump(): void {
  if (!state.tree) return
  const plan = planJump(state.tree.nodes, state.jumpKey, state.collapsed, state.statuses, state.filter)
  if (!plan) return
  const collapsedChanged = plan.collapsed.size !== state.collapsed.size
  const statusesChanged = plan.statuses.size !== state.statuses.size
  search.value = plan.text
  setState({
    collapsed: plan.collapsed,
    statuses: plan.statuses,
    filter: plan.text,
    selectedKey: plan.key,
    jumpKey: plan.key
  })
  const failed = (error: unknown): void => setState({ error: errorText(error) })
  if (collapsedChanged) orca.storage.set(COLLAPSED_KEY, [...plan.collapsed]).catch(failed)
  if (statusesChanged) orca.storage.set(STATUS_FILTER_KEY, selectedStatuses(plan.statuses)).catch(failed)
}

/** The worktrees whose delete is running, so the menu shows "Deleting…" for them and refuses a second one. */
const deleting = new Set<string>()

/** The row's node as it is in the whole tree: a filter may hide children the row's own copy lacks. */
function wholeNode(key: string): TreeNode | null {
  const find = (nodes: readonly TreeNode[]): TreeNode | null => {
    for (const node of nodes) {
      if (node.key === key) return node
      const below = find(node.children)
      if (below) return below
    }
    return null
  }
  return find(state.tree?.nodes ?? [])
}

function fail(title: string, message: string): void {
  notify(title, message)
}

/** The server a worktree's commands go to: its host id (the worker turns that into `--environment` for a paired server). */
const hostOf = (node: TreeNode): string | null => node.hostId

async function createChild(parent: TreeNode, value: { name: string; agent: string | null; prompt: string }): Promise<void> {
  const target = targetOf(parent)
  if (!target || parent.repoId === null) throw new Error('this worktree has no project to create under')
  const created = await orca.plugin.request('worktree.createChild', {
    hostId: hostOf(parent),
    repoId: parent.repoId,
    parent: target,
    name: value.name,
    agent: value.agent,
    prompt: value.prompt
  }, { timeoutMs: SLOW_REQUEST_MS })
  if (!created.ok) throw new Error(created.message)
  // The new row shows at once, then opens in this window.
  if (parent.hostId !== null) await refreshHost(parent.hostId)
  await reload()
  const key = findKey(state.tree?.nodes ?? [], (node) => node.workspaceId === created.workspaceId)
  if (key) setState({ selectedKey: key })
  await open({ workspaceId: created.workspaceId, hostId: parent.hostId, identityKey: created.identityKey, label: value.name })
}

function showNewChild(node: TreeNode, returnFocus: HTMLElement | null): void {
  const target = targetOf(node)
  if (!target) return
  openCreateDialog({
    t,
    parentName: target.name,
    loadAgents: () => orca.plugin.request('agents.list', { hostId: hostOf(node), parent: target }).then((answer) => answer.agents),
    create: (value) => createChild(node, value),
    fail,
    returnFocus
  })
}

function showDelete(row: Row, returnFocus: HTMLElement | null): void {
  const node = wholeNode(row.node.key) ?? row.node
  const target = targetOf(node)
  if (!target || deleting.has(node.key)) return
  const children = childTargets(node)
  const descendants = descendantTargets(node)
  openDeleteDialog({
    t,
    target,
    children,
    descendants,
    folder: node.folder,
    checkChanges: () => orca.plugin.request('worktree.changes', { hostId: hostOf(node), path: target.path }),
    run: async (choice) => {
      deleting.add(node.key)
      try {
        return await orca.plugin.request('worktree.delete', { hostId: hostOf(node), target, choice, children, descendants }, { timeoutMs: SLOW_REQUEST_MS })
      } finally {
        deleting.delete(node.key)
      }
    },
    fail,
    onDeleted: () => {
      // The row goes now, not at the next event; selection moves to the project (or parent) it was in.
      setState({ selectedKey: row.ancestors[row.ancestors.length - 1] ?? null })
      if (node.hostId !== null) void refreshHost(node.hostId)
      void reload()
    },
    returnFocus
  })
}

/** Opens the worktree menu for a row (New Child Worktree…, Delete…). Other rows have no menu. */
function showWorktreeMenu(row: Row, rowEl: HTMLElement, at?: { x: number; y: number }): boolean {
  const node = wholeNode(row.node.key) ?? row.node
  const items = menuItems(node, { descendants: descendantTargets(node).length, pending: deleting.has(node.key) })
  if (!items) return false
  setState({ selectedKey: row.node.key })
  const box = rowEl.getBoundingClientRect()
  const label = { delete: items.delete.label === 'deleting' ? t.deletingItem : items.delete.label === 'deleteWithDescendants' ? t.deleteWithDescendants : t.deleteItem }
  const entries: MenuEntry[] = [
    ...(items.newChild ? [{ label: t.newChild, icon: 'branchPlus' as const, onSelect: () => showNewChild(node, treeEl) }] : []),
    ...(items.newChild ? ['separator' as const] : []),
    {
      label: label.delete,
      icon: 'trash' as const,
      destructive: true,
      disabled: items.delete.disabled,
      title: items.delete.primary ? t.primaryBlocked : undefined,
      onSelect: () => showDelete(row, treeEl)
    }
  ]
  openMenu(entries, { at: at ?? { x: box.left + 24, y: box.bottom }, fromKeyboard: at === undefined, label: t.worktreeMenu, returnFocus: treeEl })
  return true
}
function toggle(key: string, expanded: boolean): void {
  const next = new Set(state.collapsed)
  if (expanded) next.delete(key)
  else next.add(key)
  setCollapsed(next)
}

function findKey(nodes: readonly TreeNode[], predicate: (node: TreeNode) => boolean): string | null {
  for (const node of nodes) {
    if (predicate(node)) return node.key
    const below = findKey(node.children, predicate)
    if (below) return below
  }
  return null
}

/** Marks Orca's focused workspace and opens the folders above it, as VS Code reveals a file. */
function syncFocused(tree: ProjectTree | null, focused: FocusedWorkspace | null): Partial<State> {
  if (!tree) return { focused }
  const currentWorkspaceId = focusedWorkspaceId(tree.nodes, focused, state.currentWorkspaceId)
  if (!currentWorkspaceId || currentWorkspaceId === state.currentWorkspaceId) return { focused, currentWorkspaceId }
  const above = pathTo(tree.nodes, (node) => node.workspaceId === currentWorkspaceId) ?? []
  const collapsed = new Set([...state.collapsed].filter((key) => !above.includes(key)))
  const selectedKey = findKey(tree.nodes, (node) => node.workspaceId === currentWorkspaceId) ?? state.selectedKey
  return { focused, currentWorkspaceId, collapsed, selectedKey }
}

function setSpinning(spinning: boolean): void {
  refreshButton.classList.toggle('is-spinning', spinning)
  if (spinning) refreshButton.setAttribute('aria-busy', 'true')
  else refreshButton.removeAttribute('aria-busy')
}

let inflight = false
let queued = false
let wantRemote = false

/** The tree with one paired server's fresh node swapped in; the rest of the tree is untouched. */
function applyRemote(node: TreeNode): void {
  const tree = state.tree
  if (!tree) return
  const old = tree.nodes.find((existing) => existing.key === node.key)
  // `lastSeenAt` moves on every answer from a reachable server; only a real change should redraw.
  if (old && JSON.stringify({ ...old, lastSeenAt: null }) === JSON.stringify({ ...node, lastSeenAt: null }) && old.online === node.online) return
  const counts = statusCounts(node.children)
  const hasStatus = tree.hasStatus || STATUSES.some((status) => counts[status] > 0)
  setState({ tree: { ...tree, nodes: withHostNode(tree.nodes, node), hasStatus } })
}

const remoteJobs = new Map<string, Promise<void>>()

/** Asks one paired server again; a request already running for it is shared, never doubled. */
function refreshHost(hostId: string): Promise<void> {
  const running = remoteJobs.get(hostId)
  if (running) return running
  const job = orca.plugin
    .request('tree.remote', { hostId })
    .then(({ node }) => applyRemote(node))
    .catch(() => undefined)
    .finally(() => remoteJobs.delete(hostId))
  remoteJobs.set(hostId, job)
  return job
}

/** Every paired server at once, each landing as soon as it answers, so a slow one never holds up the rest. */
async function refreshRemote(): Promise<void> {
  const environments = (state.tree?.hosts ?? []).filter((host) => host.kind === 'environment')
  await Promise.all(environments.map((host) => refreshHost(host.id)))
}

/**
 * Loads the tree and redraws what changed. Only the Refresh button spins: an update from an event
 * is silent. A request that arrives while one is running waits for it, so answers never overtake each other.
 * A manual refresh also asks every paired server again.
 */
async function reload(manual = false): Promise<void> {
  if (manual) {
    setSpinning(true)
    wantRemote = true
  }
  if (inflight) {
    queued = true
    return
  }
  inflight = true
  try {
    const tree = await orca.plugin.request('tree.load')
    setState({ tree, error: null, ...syncFocused(tree, state.focused) })
    if (wantRemote) {
      wantRemote = false
      await refreshRemote()
    }
  } catch (error: unknown) {
    setState({ error: errorText(error) })
  } finally {
    inflight = false
    if (queued) {
      queued = false
      await reload()
    }
    setSpinning(false)
  }
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined
/** Coalesces a burst of events into one reload that runs shortly after the first. */
function reloadSoon(): void {
  if (reloadTimer !== undefined) return
  reloadTimer = setTimeout(() => {
    reloadTimer = undefined
    void reload()
  }, RELOAD_DELAY_MS)
}

function notify(title: string, body: string): void {
  void orca.host.call('notifications.show', { title, body }).catch(() => undefined)
}

/**
 * Opens a worktree. One on an offline host only shows a notification. One on a paired server is shown in this
 * window, attached to the server's live session; if that fails the server opens it in its own window and this
 * one says so.
 */
async function open(node: Pick<TreeNode, 'workspaceId' | 'hostId' | 'identityKey' | 'label'>): Promise<void> {
  const workspaceId = node.workspaceId
  if (!workspaceId) return
  const host = state.tree?.nodes.find((candidate) => candidate.kind === 'host' && candidate.hostId === node.hostId)
  if (host?.online === false) {
    notify(host.label, t.hostOffline(host.label, node.label))
    return
  }
  if (host?.hostKind !== 'environment') setState({ currentWorkspaceId: workspaceId })
  try {
    const result = await orca.plugin.request('tree.open', { workspaceId, hostId: node.hostId ?? undefined, identityKey: node.identityKey })
    // Only when this window could not show it does the server open it in its own window, and the user is told.
    if (result.remote && host) notify(host.label, t.openedRemote(host.label, node.label))
    else if (host?.hostKind === 'environment') setState({ currentWorkspaceId: workspaceId })
  } catch (error: unknown) {
    notify(t.openFailed, errorText(error))
  }
}

async function toggleSidebar(): Promise<void> {
  try {
    await orca.plugin.request('sidebar.toggle')
  } catch (error: unknown) {
    setState({ error: errorText(error) })
  }
}

/** Pressing a row: open its workspace, or open/close a folder. */
function activate(row: Row): void {
  setState({ selectedKey: row.node.key })
  if (row.node.workspaceId) void open(row.node)
  else if (row.expandable) toggle(row.node.key, !row.expanded)
}

// ---------------------------------------------------------------- input

treeEl.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null
  const rowEl = target?.closest<HTMLElement>('.row')
  const row = rows.find((candidate) => candidate.node.key === rowEl?.dataset.key)
  if (!row) return
  if (target?.closest('.twistie') && row.expandable) {
    setState({ selectedKey: row.node.key })
    toggle(row.node.key, !row.expanded)
    return
  }
  activate(row)
})

treeEl.addEventListener('contextmenu', (event) => {
  const rowEl = event.target instanceof Element ? event.target.closest<HTMLElement>('.row') : null
  const row = rows.find((candidate) => candidate.node.key === rowEl?.dataset.key)
  if (!row || !rowEl) return
  event.preventDefault()
  // Only worktree rows have a menu; the keyboard keys are handled below, so a pointer is always behind this event.
  showWorktreeMenu(row, rowEl, { x: event.clientX, y: event.clientY })
})

const NAV_KEYS: Record<string, NavKey> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'home',
  End: 'end'
}

treeEl.addEventListener('keydown', (event) => {
  const nav = NAV_KEYS[event.key]
  if (nav) {
    event.preventDefault()
    const result = navigate(rows, state.selectedKey, nav)
    setState({ selectedKey: result.selectedKey })
    if (result.toggle) toggle(result.toggle.key, result.toggle.expanded)
    return
  }
  // Shift+F10 and the context-menu key open the selected row's menu, under the row.
  if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
    const row = rows.find((candidate) => candidate.node.key === state.selectedKey)
    const rowEl = row ? treeEl.querySelector<HTMLElement>(`[data-key="${globalThis.CSS.escape(row.node.key)}"]`) : null
    event.preventDefault()
    if (row && rowEl) showWorktreeMenu(row, rowEl)
    return
  }
  if (event.key === 'Enter' || event.key === ' ') {
    const row = rows.find((candidate) => candidate.node.key === state.selectedKey)
    if (row) {
      event.preventDefault()
      activate(row)
    }
  }
})

search.addEventListener('input', () => setState({ filter: search.value }))
search.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    treeEl.focus()
    setState({ selectedKey: state.selectedKey ?? rows[0]?.node.key ?? null })
  } else if (event.key === 'Escape') {
    search.value = ''
    setState({ filter: '' })
  }
})

// ---------------------------------------------------------------- start

orca.on('workspace.changed', ({ context }) => {
  const focused = context ? { displayName: context.displayName, branch: context.branch } : null
  setState(syncFocused(state.tree, focused))
  reloadSoon()
})
orca.on('agent.status.changed', reloadSoon)
// The user viewed an agent pane in Orca: its Done turns Idle, on this machine and on paired servers alike.
orca.plugin.on('acks.changed', () => {
  reloadSoon()
  void refreshRemote()
})
orca.on('workspace.created', reloadSoon)
orca.on('workspace.removed', reloadSoon)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  reloadSoon()
  void refreshRemote()
})
// The worker watches Orca's profile state for viewed panes; Orca stops an idle worker after 5 minutes, so ask it now and then.
const WATCH_KEEPALIVE_MS = 60_000
const keepWatching = (): void => {
  if (document.visibilityState === 'visible') orca.plugin.request('acks.watch').catch(() => undefined)
}
setInterval(keepWatching, WATCH_KEEPALIVE_MS)
keepWatching()
// Paired servers have no events: while the panel is visible they are asked again every few seconds.
setInterval(() => {
  if (document.visibilityState === 'visible' && !inflight) void refreshRemote()
}, REMOTE_POLL_MS)

async function start(): Promise<void> {
  render()
  try {
    const stored = await orca.storage.get(COLLAPSED_KEY)
    const keys = Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : []
    const statuses = parseStatusFilter(await orca.storage.get(STATUS_FILTER_KEY))
    // Keys saved before hosts existed belonged to this machine: move them under its host, once.
    const collapsed = migrateCollapsed(keys)
    const failed = (error: unknown): void => setState({ error: errorText(error) })
    if (collapsed.length !== keys.length || collapsed.some((key, index) => key !== keys[index])) {
      orca.storage.set(COLLAPSED_KEY, collapsed).catch(failed)
    }
    // Background colours are gone: remove what an earlier version stored, once.
    if ((await orca.storage.get(LEGACY_COLORS_KEY)) !== null) orca.storage.delete(LEGACY_COLORS_KEY).catch(failed)
    state = { ...state, collapsed: new Set(collapsed), statuses }
  } catch (error: unknown) {
    state = { ...state, error: errorText(error) }
  }
  await reload(true)
}

// Ages ("3m") move on while nothing else changes.
setInterval(() => refreshAges(rows, Date.now(), t), AGE_TICK_MS)

void start()
