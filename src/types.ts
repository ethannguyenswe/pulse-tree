// Shapes shared by the worker (which builds the tree) and the panel (which draws it).

/** A project Orca knows: a Git repository or a plain folder. */
export interface RepoInfo {
  readonly id: string
  readonly name: string
  readonly path: string
  readonly kind: 'git' | 'folder'
}

/** What a worktree's agents need from the user, from its most urgent agent (see GLOSSARY.md). */
export type WorktreeStatus = 'needs' | 'working' | 'done' | 'idle'

export const STATUSES: readonly WorktreeStatus[] = ['needs', 'working', 'done', 'idle']

/** What kind of machine a host is: this one, an SSH target, or a paired Orca server (an "environment"). */
export type HostKind = 'local' | 'ssh' | 'environment'

/** A machine whose worktrees the panel shows (see GLOSSARY.md). */
export interface HostInfo {
  /** `local`, an SSH target id, or a paired server's environment id. */
  readonly id: string
  /** "PhuongNT MBP", "build-01", "172.16.1.30". */
  readonly name: string
  readonly kind: HostKind
  readonly online: boolean
  /** Muted text beside the name: `local`, `ssh`, `server` (a paired server's name is its address, so the row already shows it). The panel shows `offline · <ago>` instead when offline. */
  readonly detail: string
  /** When the host was last reachable (ms); null when never seen this session. */
  readonly lastSeenAt: number | null
}

/** One workspace (a Git worktree or a folder) inside a project. */
export interface WorktreeInfo {
  readonly id: string
  readonly repoId: string
  readonly name: string
  readonly path: string
  readonly branch: string | null
  readonly isMain: boolean
  readonly parentId: string | null
  readonly unread: boolean
  readonly pinned: boolean
  readonly archived: boolean
  /** The host that owns it: `local`, an SSH target, or a paired server. */
  readonly hostId: string
  /** Orca's stable identity for the worktree (`wt2:...`): what a paired server needs to open it. */
  readonly identityKey: string | null
  /** Null when agent status could not be read. */
  readonly status: WorktreeStatus | null
  /** When the status began (ms), for the age label; null when unknown. */
  readonly statusSince: number | null
}

/** `host` is a machine; `empty` is a panel-only placeholder line ("No worktrees match"). */
export type TreeNodeKind = 'host' | 'folder' | 'repo' | 'home' | 'worktree' | 'empty'

export interface TreeNode {
  /** Stable across reloads, so expansion state survives a refresh. */
  readonly key: string
  readonly kind: TreeNodeKind
  readonly label: string
  /** Secondary text, such as the branch of a single-worktree project. */
  readonly detail: string | null
  readonly path: string
  /** Set when pressing the row should open a workspace. */
  readonly workspaceId: string | null
  /** The workspace's own name and branch, to recognise it as the focused one. */
  readonly workspaceName: string | null
  readonly branch: string | null
  readonly unread: boolean
  /** The host that owns the row: a host node's own id, an openable row's host; null on folders and projects. */
  readonly hostId: string | null
  /** Host nodes only: what kind of machine it is. */
  readonly hostKind: HostKind | null
  /** Host nodes only: whether it is reachable. Everything under an offline host shows its last-known status. */
  readonly online: boolean | null
  /** Host nodes only: when it was last reachable (ms). */
  readonly lastSeenAt: number | null
  /** Openable rows only: see `WorktreeInfo.identityKey`. */
  readonly identityKey: string | null
  /** Agent status of an openable row; null on containers, or when status is unavailable. */
  readonly status: WorktreeStatus | null
  readonly statusSince: number | null
  /** Openable rows only: the project the worktree belongs to, which `orca worktree create` needs. */
  readonly repoId: string | null
  /** Openable rows only: the project's primary worktree (or a folder project's root), which cannot be deleted. */
  readonly primary: boolean
  /** Openable rows only: a plain-folder workspace, not a Git worktree. */
  readonly folder: boolean
  readonly children: readonly TreeNode[]
}

export interface ProjectTree {
  /** One `host` node per machine, local first. A paired server appears once its worktrees have been fetched. */
  readonly nodes: readonly TreeNode[]
  /** Every host Orca lists, so the panel knows which paired servers to poll. */
  readonly hosts: readonly HostInfo[]
  /** Where the data came from: the full `orca` CLI, or the plugin host's workspace list only. */
  readonly source: 'cli' | 'host'
  /** False when agent status could not be read: the panel then hides the status column and filter. */
  readonly hasStatus: boolean
  readonly loadedAt: number
}
