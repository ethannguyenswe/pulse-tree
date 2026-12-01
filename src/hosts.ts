// Which worktrees belong to which host, and what an offline host shows. Pure functions: the worker
// does the fetching and hands the results here, so this is unit-tested without Orca.
import { LOCAL_HOST } from './parse'
import type { HostInfo, RepoInfo, WorktreeInfo } from './types'

/** What one host's fetch returned: its projects and worktrees, with status when it could be read. */
export interface HostData {
  readonly repos: readonly RepoInfo[]
  readonly worktrees: readonly WorktreeInfo[]
  /** True when every worktree carries an agent status. */
  readonly hasStatus: boolean
}

/** The last data a host answered with, kept so the host can still be browsed once it is offline. */
export interface Snapshot extends HostData {
  readonly seenAt: number
}

/** A host with the data its row and children show. */
export interface HostView {
  readonly host: HostInfo
  readonly data: HostData
}

/**
 * Splits the local runtime's lists by host. The local machine and its SSH targets share one runtime, so
 * its worktrees say which host owns them; a project goes under each host that has a worktree of it, and a
 * project with none stays on this machine. A worktree whose host `orca host list` did not name gets an
 * offline host of its own, so it is never dropped.
 */
export function splitByHost(
  hosts: readonly HostInfo[],
  repos: readonly RepoInfo[],
  worktrees: readonly WorktreeInfo[]
): { readonly hosts: HostInfo[]; readonly parts: ReadonlyMap<string, HostData> } {
  const known = new Set(hosts.map((host) => host.id))
  const strays = [...new Set(worktrees.map((worktree) => worktree.hostId))].filter((id) => !known.has(id))
  const all = [
    ...hosts,
    ...strays.map((id): HostInfo => ({ id, name: id, kind: 'ssh', online: false, detail: 'ssh', lastSeenAt: null }))
  ]
  const owners = new Map<string, Set<string>>()
  for (const worktree of worktrees) {
    owners.set(worktree.repoId, (owners.get(worktree.repoId) ?? new Set()).add(worktree.hostId))
  }
  const localId = all.find((host) => host.kind === 'local')?.id ?? LOCAL_HOST
  const parts = new Map<string, HostData>()
  for (const host of all) {
    parts.set(host.id, {
      repos: repos.filter((repo) => (owners.get(repo.id) ?? new Set([localId])).has(host.id)),
      worktrees: worktrees.filter((worktree) => worktree.hostId === host.id),
      hasStatus: worktrees.every((worktree) => worktree.status !== null) && worktrees.length > 0
    })
  }
  return { hosts: all, parts }
}

/** Tags worktrees fetched from a paired server: it calls its own worktrees `local`. */
export function tagHost(worktrees: readonly WorktreeInfo[], hostId: string): WorktreeInfo[] {
  return worktrees.map((worktree) => ({ ...worktree, hostId }))
}

/**
 * Decides what a host shows. A reachable host shows what it just answered, and that answer is
 * remembered. An unreachable one (or a fetch that failed) shows the last answer, so its worktrees keep
 * their last-known status, and falls back to whatever the fetch returned, or nothing, if it was never seen.
 */
export function resolveHost(
  host: HostInfo,
  fresh: HostData | null,
  previous: Snapshot | null,
  now: number
): { readonly view: HostView; readonly snapshot: Snapshot | null } {
  if (host.online && fresh) {
    return { view: { host: { ...host, lastSeenAt: now }, data: fresh }, snapshot: { ...fresh, seenAt: now } }
  }
  const offline: HostInfo = { ...host, online: false, lastSeenAt: previous?.seenAt ?? host.lastSeenAt }
  const data = previous ?? fresh ?? { repos: [], worktrees: [], hasStatus: false }
  return { view: { host: offline, data }, snapshot: previous }
}
