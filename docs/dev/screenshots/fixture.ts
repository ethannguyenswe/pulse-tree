// Sample data for the README screenshots: made-up hosts, projects and worktrees only. No real machine names, addresses or
// internal host names may go in here. Dev only: the plugin never loads this file.
import { buildHostTree } from '../../../src/tree'
import type { HostInfo, ProjectTree, RepoInfo, TreeNode, WorktreeInfo, WorktreeStatus } from '../../../src/types'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

type W = { name: string; status: WorktreeStatus; ago: number; branch?: string; main?: boolean; parent?: string }
type P = { name: string; dir: string; worktrees: W[] }

function content(host: HostInfo, home: string, projects: P[], now: number, mutate: (host: string, name: string) => WorktreeStatus | null) {
  const repos: RepoInfo[] = projects.map((p) => ({ id: `${host.id}-${p.name}`, name: p.name, path: `${home}/${p.dir}/${p.name}`.replace('//', '/'), kind: 'git' }))
  const worktrees: WorktreeInfo[] = projects.flatMap((p) =>
    p.worktrees.map((w, index) => {
      const repoId = `${host.id}-${p.name}`
      const path = w.main ? `${home}/${p.dir}/${p.name}` : `${home}/worktrees/${p.name}/${w.name}`
      return {
        id: `${repoId}::${path}`,
        repoId,
        name: w.name,
        path,
        branch: w.branch ?? w.name,
        isMain: w.main === true,
        parentId: w.parent ? `${repoId}::${home}/worktrees/${p.name}/${w.parent}` : null,
        unread: false,
        pinned: false,
        archived: false,
        hostId: host.id,
        identityKey: `wt2:${host.id}-${p.name}-${index}`,
        status: mutate(host.id, w.name) ?? w.status,
        statusSince: now - w.ago
      } satisfies WorktreeInfo
    })
  )
  return { host, repos, worktrees }
}

const local: HostInfo = { id: 'local', name: 'MacBook', kind: 'local', online: true, detail: 'local', lastSeenAt: null }
const build01: HostInfo = { id: 'env-build-01', name: 'build-01', kind: 'environment', online: true, detail: 'server', lastSeenAt: null }
const build02: HostInfo = { id: 'env-build-02', name: 'build-02', kind: 'environment', online: true, detail: 'server', lastSeenAt: null }

export function sampleTree(now: number, mutate: (host: string, name: string) => WorktreeStatus | null = () => null): ProjectTree {
  const home = '/Users/dev'
  const github: HostInfo = { id: 'ssh-github-personal', name: 'github-personal', kind: 'ssh', online: false, detail: 'ssh', lastSeenAt: now - 3 * HOUR }
  const mac = content(local, home, [
    { name: 'web-app', dir: 'code/apps', worktrees: [
      { name: 'main', status: 'idle', ago: 2 * DAY, main: true },
      { name: 'fix-login', status: 'needs', ago: 3 * MIN, branch: 'fix/login-redirect' },
      { name: 'feature-search', status: 'working', ago: 12 * MIN, branch: 'feat/search' },
      { name: 'search-ui', status: 'working', ago: 5 * MIN, parent: 'feature-search' },
      { name: 'refactor-auth', status: 'done', ago: 1 * HOUR }
    ] },
    { name: 'mobile-app', dir: 'code/apps', worktrees: [
      { name: 'main', status: 'idle', ago: 6 * DAY, main: true },
      { name: 'onboarding', status: 'idle', ago: 3 * DAY }
    ] },
    { name: 'api-server', dir: 'code/services', worktrees: [
      { name: 'main', status: 'idle', ago: 4 * DAY, main: true },
      { name: 'rate-limit', status: 'done', ago: 25 * MIN }
    ] },
    { name: 'auth-service', dir: 'code/services', worktrees: [{ name: 'main', status: 'idle', ago: 9 * DAY, main: true }] },
    { name: 'docs-site', dir: 'code', worktrees: [{ name: 'main', status: 'idle', ago: 12 * DAY, main: true }] }
  ], now, mutate)
  const b1 = content(build01, '/srv', [
    { name: 'monorepo', dir: 'repos', worktrees: [
      { name: 'main', status: 'idle', ago: 1 * DAY, main: true },
      { name: 'flaky-tests', status: 'needs', ago: 9 * MIN },
      { name: 'ci-cache', status: 'working', ago: 20 * MIN },
      { name: 'bump-deps', status: 'done', ago: 40 * MIN },
      { name: 'lint-rules', status: 'done', ago: 2 * HOUR },
      { name: 'docker-slim', status: 'done', ago: 3 * HOUR },
      { name: 'release-notes', status: 'idle', ago: 2 * DAY }
    ] },
    { name: 'infra', dir: 'repos', worktrees: [{ name: 'main', status: 'idle', ago: 5 * DAY, main: true }] }
  ], now, mutate)
  const b2 = content(build02, '/srv', [
    { name: 'render-farm', dir: 'repos', worktrees: [
      { name: 'main', status: 'idle', ago: 3 * DAY, main: true },
      { name: 'gpu-queue', status: 'working', ago: 31 * MIN },
      { name: 'thumbnails', status: 'done', ago: 50 * MIN }
    ] }
  ], now, mutate)
  const gh = content(github, '/home/dev', [
    { name: 'dotfiles', dir: 'code', worktrees: [{ name: 'main', status: 'idle', ago: 8 * DAY, main: true }] },
    { name: 'notes', dir: 'code', worktrees: [{ name: 'main', status: 'done', ago: 1 * DAY, main: true }] }
  ], now, mutate)
  const nodes: TreeNode[] = buildHostTree([mac, b1, b2, gh], home)
  return { nodes, hosts: [local, build01, build02, github], source: 'cli', hasStatus: true, loadedAt: now }
}

