// Turns Orca's flat project and workspace lists into a folder tree, the way VS Code's explorer
// shows nested folders: shared parent folders become collapsible nodes, a chain of single-child
// folders is compacted into one row ("~/Desktop/work"), and child worktrees nest under their parent.
import type { HostInfo, RepoInfo, TreeNode, WorktreeInfo } from './types'

const BRANCH_PREFIX = 'refs/heads/'

/** Splits a path into its segments, accepting `/` and `\` separators. */
export function splitPath(path: string): string[] {
  return path.split(/[\\/]+/).filter((segment) => segment.length > 0)
}

function joinSegments(segments: readonly string[], absolute: boolean): string {
  const joined = segments.join('/')
  return absolute ? `/${joined}` : joined
}

export function shortBranch(branch: string | null): string | null {
  if (!branch) return null
  return branch.startsWith(BRANCH_PREFIX) ? branch.slice(BRANCH_PREFIX.length) : branch
}

/** Shows a path under the home folder as `~/...`. */
export function displayPath(path: string, home: string | null): string {
  if (!home) return path
  const homeParts = splitPath(home)
  const parts = splitPath(path)
  const underHome = homeParts.every((segment, index) => parts[index] === segment)
  if (!underHome || parts.length < homeParts.length) return path
  const rest = parts.slice(homeParts.length)
  return rest.length === 0 ? '~' : `~/${rest.join('/')}`
}

function byLabel(a: TreeNode, b: TreeNode): number {
  return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
}

const KIND_ORDER: Record<TreeNode['kind'], number> = { host: 0, folder: 0, home: 1, repo: 1, worktree: 2, empty: 3 }

/** Folders first, then projects, each alphabetical: the order VS Code uses. */
function sortNodes(nodes: readonly TreeNode[]): TreeNode[] {
  return [...nodes].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || byLabel(a, b))
}

// ---------------------------------------------------------------- worktrees inside one project

function worktreeOrder(a: WorktreeInfo, b: WorktreeInfo): number {
  if (a.isMain !== b.isMain) return a.isMain ? -1 : 1
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

function worktreeDetail(worktree: WorktreeInfo): string | null {
  const branch = shortBranch(worktree.branch)
  return branch && branch !== worktree.name ? branch : null
}

/** The host-only fields, empty on every node that is not a host. */
const NOT_A_HOST = { hostKind: null, online: null, lastSeenAt: null } as const

/** The worktree-only fields, empty on every node that is not an openable row. */
const NOT_A_WORKTREE = { repoId: null, primary: false, folder: false } as const

/** What the context menu needs to know about a worktree: its project, whether it is primary, whether it is a plain folder. */
function worktreeFields(worktree: WorktreeInfo, repo: RepoInfo): Pick<TreeNode, 'repoId' | 'primary' | 'folder'> {
  const folder = repo.kind === 'folder'
  // A folder project's only entry is its root, which `orca worktree rm` refuses to remove.
  return { repoId: worktree.repoId, primary: worktree.isMain || (folder && worktree.path === repo.path), folder }
}

function worktreeNode(worktree: WorktreeInfo, all: readonly WorktreeInfo[], repo: RepoInfo): TreeNode {
  const children = all
    .filter((candidate) => candidate.parentId === worktree.id)
    .sort(worktreeOrder)
    .map((child) => worktreeNode(child, all, repo))
  return {
    key: `wt:${worktree.id}`,
    kind: 'worktree',
    label: worktree.name,
    detail: worktreeDetail(worktree),
    path: worktree.path,
    workspaceId: worktree.id,
    workspaceName: worktree.name,
    branch: shortBranch(worktree.branch),
    unread: worktree.unread,
    hostId: worktree.hostId,
    ...NOT_A_HOST,
    identityKey: worktree.identityKey,
    status: worktree.status,
    statusSince: worktree.statusSince,
    ...worktreeFields(worktree, repo),
    children
  }
}

/** Top-level worktrees of a project: those without a parent that is also listed. */
function rootWorktrees(worktrees: readonly WorktreeInfo[]): WorktreeInfo[] {
  const ids = new Set(worktrees.map((worktree) => worktree.id))
  return worktrees.filter((worktree) => !worktree.parentId || !ids.has(worktree.parentId))
}

function hasUnread(nodes: readonly TreeNode[]): boolean {
  return nodes.some((node) => node.unread || hasUnread(node.children))
}

/**
 * A project row. A project with one workspace and no child worktrees is a single row that opens
 * it directly (the branch shows beside the name); otherwise its workspaces are its children.
 */
export function repoNode(repo: RepoInfo, worktrees: readonly WorktreeInfo[], home: string | null): TreeNode {
  const own = worktrees.filter((worktree) => worktree.repoId === repo.id && !worktree.archived)
  const roots = rootWorktrees(own).sort(worktreeOrder)
  const kind = repo.kind === 'folder' && home && displayPath(repo.path, home) === '~' ? 'home' : 'repo'
  const base = { key: `repo:${repo.id}`, kind, label: repo.name, path: repo.path } as const
  const only = roots.length === 1 && own.length === 1 ? roots[0] : undefined
  if (only) {
    const branch = shortBranch(only.branch)
    return {
      ...base,
      detail: branch && branch !== repo.name ? branch : null,
      workspaceId: only.id,
      workspaceName: only.name,
      branch,
      unread: only.unread,
      hostId: only.hostId,
      ...NOT_A_HOST,
      identityKey: only.identityKey,
      status: only.status,
      statusSince: only.statusSince,
      ...worktreeFields(only, repo),
      children: []
    }
  }
  const children = roots.map((worktree) => worktreeNode(worktree, own, repo))
  const container = {
    detail: null,
    workspaceId: null,
    workspaceName: null,
    branch: null,
    hostId: null,
    ...NOT_A_HOST,
    identityKey: null,
    status: null,
    statusSince: null,
    ...NOT_A_WORKTREE
  }
  return { ...base, ...container, unread: hasUnread(children), children }
}

// ---------------------------------------------------------------- folders between projects

interface FolderTrie {
  readonly segments: readonly string[]
  readonly folders: ReadonlyMap<string, FolderTrie>
  readonly repos: readonly TreeNode[]
}

function emptyTrie(segments: readonly string[]): FolderTrie {
  return { segments, folders: new Map(), repos: [] }
}

function insertRepo(trie: FolderTrie, rest: readonly string[], repo: TreeNode): FolderTrie {
  if (rest.length === 0) return { ...trie, repos: [...trie.repos, repo] }
  const [head, ...tail] = rest
  const child = trie.folders.get(head) ?? emptyTrie([...trie.segments, head])
  const folders = new Map(trie.folders)
  folders.set(head, insertRepo(child, tail, repo))
  return { ...trie, folders }
}

function commonPrefix(lists: readonly (readonly string[])[]): string[] {
  if (lists.length === 0) return []
  const [first, ...others] = lists
  const prefix: string[] = []
  for (const [index, segment] of first.entries()) {
    if (!others.every((list) => list[index] === segment)) break
    prefix.push(segment)
  }
  return prefix
}

/** Merges a folder that holds exactly one folder and no projects into that folder. */
function compact(trie: FolderTrie): { trie: FolderTrie; skipped: number } {
  let current = trie
  let skipped = 0
  while (current.repos.length === 0 && current.folders.size === 1) {
    current = [...current.folders.values()][0]
    skipped += 1
  }
  return { trie: current, skipped }
}

interface LabelContext {
  readonly absolute: boolean
  readonly home: string | null
  /** True when the hidden shared root lies above the home folder, so top-level rows show `~/...`. */
  readonly rootAboveHome: boolean
}

function folderNodes(trie: FolderTrie, context: LabelContext, topLevel: boolean): TreeNode[] {
  const { absolute, home } = context
  const folders = [...trie.folders.values()].map((child) => {
    const { trie: merged, skipped } = compact(child)
    const path = joinSegments(merged.segments, absolute)
    const ownSegments = merged.segments.slice(merged.segments.length - skipped - 1)
    const label = topLevel && context.rootAboveHome ? displayPath(path, home) : ownSegments.join('/')
    const children = folderNodes(merged, context, false)
    return {
      key: `dir:${path}`,
      kind: 'folder',
      label,
      detail: null,
      path,
      workspaceId: null,
      workspaceName: null,
      branch: null,
      unread: hasUnread(children),
      hostId: null,
      ...NOT_A_HOST,
      identityKey: null,
      status: null,
      statusSince: null,
      ...NOT_A_WORKTREE,
      children
    } satisfies TreeNode
  })
  return sortNodes([...folders, ...trie.repos])
}

function parentSegments(repo: RepoInfo): string[] {
  return splitPath(repo.path).slice(0, -1)
}

/**
 * The whole tree: projects grouped under the folders that contain them. The deepest folder every
 * project shares is not shown, so the top level starts where the projects differ.
 */
export function buildTree(
  repos: readonly RepoInfo[],
  worktrees: readonly WorktreeInfo[],
  home: string | null
): TreeNode[] {
  if (repos.length === 0) return []
  const absolute = repos.some((repo) => repo.path.startsWith('/'))
  const parents = repos.map(parentSegments)
  const root = commonPrefix(parents)
  const trie = repos.reduce(
    (acc, repo, index) => insertRepo(acc, parents[index].slice(root.length), repoNode(repo, worktrees, home)),
    emptyTrie(root)
  )
  const homeParts = home ? splitPath(home) : []
  const rootAboveHome =
    home !== null && root.length < homeParts.length && root.every((segment, index) => homeParts[index] === segment)
  return folderNodes(trie, { absolute, home, rootAboveHome }, true)
}

// ---------------------------------------------------------------- hosts

/** The key of a host's own row. */
export function hostKey(hostId: string): string {
  return `host:${hostId}`
}

/** A child key made specific to a host, so the same project on two hosts never shares collapse state or a colour. */
export function prefixKey(hostId: string, key: string): string {
  return `${hostKey(hostId)}/${key}`
}

/**
 * A stored key in its host-prefixed form. Keys written before hosts existed (`dir:`, `repo:`, `wt:`)
 * belonged to this machine; keys that already carry a host pass through, so migrating twice changes nothing.
 */
export function migrateKey(key: string): string {
  return key.startsWith('host:') ? key : prefixKey('local', key)
}

function prefixed(node: TreeNode, hostId: string): TreeNode {
  return { ...node, key: prefixKey(hostId, node.key), children: node.children.map((child) => prefixed(child, hostId)) }
}

/** What one host shows: its projects and worktrees, as the folder tree `buildTree` makes. */
export interface HostContent {
  readonly host: HostInfo
  readonly repos: readonly RepoInfo[]
  readonly worktrees: readonly WorktreeInfo[]
}

/**
 * A host's row with its folders, projects and worktrees below. Every key below it is prefixed with the
 * host's key. Only this machine's paths are shown relative to `home`; a remote one has its own.
 */
export function hostNode(content: HostContent, home: string | null): TreeNode {
  const { host } = content
  const children = buildTree(content.repos, content.worktrees, host.kind === 'local' ? home : null).map((node) =>
    prefixed(node, host.id)
  )
  return {
    key: hostKey(host.id),
    kind: 'host',
    label: host.name,
    detail: host.detail,
    path: host.name,
    workspaceId: null,
    workspaceName: null,
    branch: null,
    unread: hasUnread(children),
    hostId: host.id,
    hostKind: host.kind,
    online: host.online,
    lastSeenAt: host.lastSeenAt,
    identityKey: null,
    status: null,
    statusSince: null,
    ...NOT_A_WORKTREE,
    children
  }
}

/** Local first, then by name; never by status, so rows do not jump when an agent changes state. */
export function compareHosts(a: TreeNode, b: TreeNode): number {
  const aLocal = a.hostKind === 'local'
  if (aLocal !== (b.hostKind === 'local')) return aLocal ? -1 : 1
  return byLabel(a, b) || a.key.localeCompare(b.key)
}

/** The tree: one host node per machine, always, even when there is only one. */
export function buildHostTree(contents: readonly HostContent[], home: string | null): TreeNode[] {
  return contents.map((content) => hostNode(content, home)).sort(compareHosts)
}

/** The tree with a host's node replaced by a fresh one (or added), keeping the host order. */
export function withHostNode(nodes: readonly TreeNode[], node: TreeNode): TreeNode[] {
  return [...nodes.filter((existing) => existing.key !== node.key), node].sort(compareHosts)
}
