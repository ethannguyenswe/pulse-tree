import { assert, test } from 'orca/testing'
import { resolveHost, splitByHost, tagHost, type HostData } from './hosts'
import { needsHosts, needsKeys, statusCounts } from './panel/rows'
import { buildHostTree, buildTree, displayPath, hostKey, migrateKey, shortBranch, splitPath, withHostNode } from './tree'
import type { HostInfo, RepoInfo, TreeNode, WorktreeInfo } from './types'

const HOME = '/Users/me'

function repo(id: string, path: string, kind: RepoInfo['kind'] = 'git'): RepoInfo {
  return { id, name: path === HOME ? '~' : (path.split('/').pop() ?? path), path, kind }
}

function worktree(repoId: string, path: string, fields: Partial<WorktreeInfo> = {}): WorktreeInfo {
  return {
    id: `${repoId}::${path}`,
    repoId,
    name: 'main',
    path,
    branch: 'refs/heads/main',
    isMain: true,
    parentId: null,
    unread: false,
    pinned: false,
    archived: false,
    hostId: 'local',
    identityKey: null,
    status: null,
    statusSince: null,
    ...fields
  }
}

/** The tree as indented lines: two spaces per level, then the label and any detail. */
function outline(nodes: readonly TreeNode[], depth = 0): string[] {
  return nodes.flatMap((node) => [
    `${'  '.repeat(depth)}${node.label}${node.detail ? ` (${node.detail})` : ''}`,
    ...outline(node.children, depth + 1)
  ])
}

const work = `${HOME}/Desktop/work`
const audio = `${work}/audio`
const repos = [
  repo('home', HOME, 'folder'),
  repo('ana', `${work}/data-ana`),
  repo('asr', `${audio}/asr-server`),
  repo('tts', `${audio}/tts-server`)
]
const singleWorktrees = [
  worktree('home', HOME, { name: '~', branch: null }),
  worktree('ana', `${work}/data-ana`, { name: 'master', branch: 'refs/heads/master' }),
  worktree('asr', `${audio}/asr-server`, { name: 'maas', branch: 'refs/heads/maas' }),
  worktree('tts', `${audio}/tts-server`)
]

test('groups projects under their shared folders and compacts single-child chains', () => {
  assert.deepEqual(outline(buildTree(repos, singleWorktrees, HOME)), [
    '~/Desktop/work',
    '  audio',
    '    asr-server (maas)',
    '    tts-server (main)',
    '  data-ana (master)',
    '~'
  ])
})

test('a project with one workspace opens it directly', () => {
  const [, home] = buildTree(repos, singleWorktrees, HOME)
  assert.equal(home.kind, 'home')
  assert.equal(home.workspaceId, `home::${HOME}`)
  assert.deepEqual(home.children, [])
})

test('a project with several worktrees lists them, main first, child worktrees nested', () => {
  const root = `${audio}/asr-server`
  const feature = worktree('asr', `${HOME}/orca/workspaces/asr/fix`, {
    name: 'fix',
    branch: 'refs/heads/fix/itn',
    isMain: false
  })
  const child = worktree('asr', `${HOME}/orca/workspaces/asr/fix-child`, {
    name: 'fix-child',
    isMain: false,
    branch: 'refs/heads/fix-child',
    parentId: feature.id,
    unread: true
  })
  const archived = worktree('asr', `${HOME}/orca/workspaces/asr/old`, { name: 'old', isMain: false, archived: true })
  const tree = buildTree([repo('asr', root)], [child, feature, archived, worktree('asr', root)], HOME)
  assert.deepEqual(outline(tree), ['asr-server', '  main', '  fix (fix/itn)', '    fix-child'])
  assert.equal(tree[0].workspaceId, null)
  assert.equal(tree[0].unread, true, 'an unread child marks its project')
})

test('a single project sits at the top level with no folder above it', () => {
  const only = repo('ana', `${work}/data-ana`)
  assert.deepEqual(outline(buildTree([only], [worktree('ana', only.path)], HOME)), ['data-ana (main)'])
})

test('sibling folders under a shared root keep relative labels', () => {
  const tree = buildTree([repo('a', `${work}/x/a`), repo('b', `${work}/y/b`)], [], HOME)
  assert.deepEqual(outline(tree), ['x', '  a', 'y', '  b'])
})

test('keys are stable and unique', () => {
  const keys = (nodes: readonly TreeNode[]): string[] => nodes.flatMap((node) => [node.key, ...keys(node.children)])
  const all = keys(buildTree(repos, singleWorktrees, HOME))
  assert.equal(new Set(all).size, all.length)
  assert.deepEqual(keys(buildTree(repos, singleWorktrees, HOME)), all)
})

test('empty input draws nothing', () => {
  assert.deepEqual(buildTree([], [], HOME), [])
})

test('path helpers', () => {
  assert.deepEqual(splitPath('C:\\code\\repo'), ['C:', 'code', 'repo'])
  assert.equal(shortBranch('refs/heads/feat/x'), 'feat/x')
  assert.equal(shortBranch(null), null)
  assert.equal(displayPath(`${HOME}/a/b`, HOME), '~/a/b')
  assert.equal(displayPath(HOME, HOME), '~')
  assert.equal(displayPath('/opt/x', HOME), '/opt/x')
  assert.equal(displayPath('/Users/meow', HOME), '/Users/meow')
})

// ---------------------------------------------------------------- hosts

function host(id: string, name: string, kind: HostInfo['kind'], online = true): HostInfo {
  const detail = kind === 'local' ? 'local' : kind === 'ssh' ? 'ssh' : `server · ${name}`
  return { id, name, kind, online, detail, lastSeenAt: null }
}

const mac = host('local', 'Mac', 'local')
const build = host('ssh-1', 'build-01', 'ssh')
const server = host('env-1', '172.16.1.30', 'environment')

function data(worktrees: WorktreeInfo[], repoList: RepoInfo[] = repos): HostData {
  return { repos: repoList, worktrees, hasStatus: worktrees.every((entry) => entry.status !== null) }
}

function flat(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) => [node, ...flat(node.children)])
}

test('worktrees are grouped by the host that owns them, and a project goes under each host it has a worktree on', () => {
  const onBuild = worktree('asr', `${audio}/asr-server`, { hostId: 'ssh-1' })
  const { hosts, parts } = splitByHost([mac, build], repos, [...singleWorktrees.filter((entry) => entry.repoId !== 'asr'), onBuild])
  assert.deepEqual(hosts.map((entry) => entry.id), ['local', 'ssh-1'])
  assert.deepEqual(parts.get('ssh-1')?.repos.map((repo) => repo.id), ['asr'])
  assert.deepEqual(parts.get('ssh-1')?.worktrees.map((entry) => entry.id), [onBuild.id])
  assert.deepEqual(parts.get('local')?.repos.map((repo) => repo.id), ['home', 'ana', 'tts'])
})

test('a project with no worktrees stays on this machine; a worktree of an unlisted host gets an offline host of its own', () => {
  const stray = worktree('ana', '/srv/x', { hostId: 'ssh-gone' })
  const { hosts, parts } = splitByHost([mac], [repo('empty', '/e'), repo('ana', '/srv/x')], [stray])
  assert.deepEqual(parts.get('local')?.repos.map((entry) => entry.id), ['empty'])
  const extra = hosts.find((entry) => entry.id === 'ssh-gone')
  assert.equal(extra?.online, false)
  assert.equal(parts.get('ssh-gone')?.worktrees.length, 1)
})

test('there is one host node per host, local first, then by name, whatever the input order', () => {
  const contents = [server, build, mac, host('ssh-0', 'alpha', 'ssh')].map((entry) => ({ host: entry, ...data([]) }))
  assert.deepEqual(buildHostTree(contents, HOME).map((node) => node.label), ['Mac', '172.16.1.30', 'alpha', 'build-01'])
  assert.deepEqual(buildHostTree(contents.slice().reverse(), HOME).map((node) => node.label), ['Mac', '172.16.1.30', 'alpha', 'build-01'])
})

test('the host level renders even with one host, and holds today’s folder tree', () => {
  const nodes = buildHostTree([{ host: mac, ...data(singleWorktrees) }], HOME)
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].kind, 'host')
  assert.equal(nodes[0].hostKind, 'local')
  assert.equal(nodes[0].online, true)
  assert.deepEqual(outline(nodes[0].children), outline(buildTree(repos, singleWorktrees, HOME)))
})

test('a host that is offline with no worktrees still shows, as a row with nothing under it', () => {
  const [node] = buildHostTree([{ host: host('ssh-2', 'github-personal', 'ssh', false), ...data([], []) }], HOME)
  assert.equal(node.online, false)
  assert.deepEqual(node.children, [])
})

test('keys carry the host prefix, stay stable across builds, and never collide between hosts', () => {
  const contents = [
    { host: mac, ...data(singleWorktrees) },
    { host: build, ...data(singleWorktrees.map((entry) => ({ ...entry, hostId: 'ssh-1' }))) }
  ]
  const keys = flat(buildHostTree(contents, HOME)).map((node) => node.key)
  assert.equal(new Set(keys).size, keys.length)
  assert.deepEqual(flat(buildHostTree(contents, HOME)).map((node) => node.key), keys)
  assert.equal(keys.includes(hostKey('local')), true)
  assert.equal(keys.filter((key) => key.startsWith('host:local/')).length > 0, true)
  assert.equal(keys.filter((key) => key !== 'host:local' && key !== 'host:ssh-1').every((key) => key.startsWith('host:local/') || key.startsWith('host:ssh-1/')), true)
})

test('stored keys from before hosts move under the local host, once', () => {
  assert.equal(migrateKey('dir:/Users/me/work'), 'host:local/dir:/Users/me/work')
  assert.equal(migrateKey('repo:abc'), 'host:local/repo:abc')
  assert.equal(migrateKey('wt:abc::/p'), 'host:local/wt:abc::/p')
  assert.equal(migrateKey('host:ssh-1/repo:abc'), 'host:ssh-1/repo:abc')
  assert.equal(migrateKey(migrateKey('repo:abc')), 'host:local/repo:abc')
  const real = flat(buildHostTree([{ host: mac, ...data(singleWorktrees) }], HOME))
  const old = flat(buildTree(repos, singleWorktrees, HOME))
  assert.deepEqual(old.map((node) => migrateKey(node.key)), real.filter((node) => node.kind !== 'host').map((node) => node.key))
})

test('paired-server rows are tagged with the server’s host id', () => {
  const tagged = tagHost([worktree('a', '/srv/a')], 'env-1')
  assert.equal(tagged[0].hostId, 'env-1')
})

function needing(id: string, hostId: string): WorktreeInfo {
  return worktree(id, `/srv/${id}`, { hostId, status: 'needs', statusSince: 5 })
}

test('an offline host keeps its last-known status and last-seen time', () => {
  const lastKnown = { ...data([needing('a', 'env-1')], [repo('a', '/srv/a')]), seenAt: 1000 }
  const down = resolveHost({ ...server, online: false }, null, lastKnown, 9000)
  assert.equal(down.view.host.online, false)
  assert.equal(down.view.host.lastSeenAt, 1000)
  assert.equal(down.view.data.worktrees[0].status, 'needs')
  assert.equal(down.snapshot, lastKnown, 'the remembered answer is not overwritten by a failure')
  const failed = resolveHost(server, null, lastKnown, 9000)
  assert.equal(failed.view.host.online, false, 'online host whose fetch failed is offline')
  assert.equal(failed.view.data, lastKnown)
})

test('a host that answers shows what it answered and is remembered; one never seen has nothing', () => {
  const fresh = data([needing('a', 'env-1')], [repo('a', '/srv/a')])
  const up = resolveHost(server, fresh, null, 7000)
  assert.equal(up.view.host.online, true)
  assert.equal(up.view.host.lastSeenAt, 7000)
  assert.equal(up.snapshot?.seenAt, 7000)
  const never = resolveHost({ ...build, online: false }, null, null, 7000)
  assert.equal(never.view.host.lastSeenAt, null)
  assert.deepEqual(never.view.data.worktrees, [])
})

test('an offline host’s last-known needs is never counted by the attention bar, but is still shown', () => {
  const nodes = buildHostTree(
    [
      { host: mac, ...data([needing('local-wt', 'local')], [repo('local-wt', '/srv/local-wt')]) },
      { host: { ...server, online: false }, ...data([needing('gone', 'env-1')], [repo('gone', '/srv/gone')]) }
    ],
    HOME
  )
  const all = flat(nodes)
  assert.equal(statusCounts(nodes).needs, 2, 'both are in the totals and chips')
  assert.equal(all.filter((node) => node.status === 'needs').length, 2)
  assert.equal(needsKeys(nodes).length, 1)
  assert.deepEqual(needsHosts(nodes), ['local'])
})

test('a fresh host node replaces the old one in place and keeps the host order', () => {
  const nodes = buildHostTree([mac, server].map((entry) => ({ host: entry, ...data([]) })), HOME)
  const updated = buildHostTree([{ host: { ...server, online: false }, ...data([]) }], HOME)[0]
  const next = withHostNode(nodes, updated)
  assert.deepEqual(next.map((node) => [node.key, node.online]), [['host:local', true], ['host:env-1', false]])
  const added = withHostNode(next, buildHostTree([{ host: host('env-0', '10.0.0.1', 'environment'), ...data([]) }], HOME)[0])
  assert.deepEqual(added.map((node) => node.label), ['Mac', '10.0.0.1', '172.16.1.30'])
})

// ---------------------------------------------------------------- what the worktree menu reads

function findNode(nodes: readonly TreeNode[], workspaceId: string): TreeNode | undefined {
  for (const node of nodes) {
    if (node.workspaceId === workspaceId) return node
    const below = findNode(node.children, workspaceId)
    if (below) return below
  }
  return undefined
}

test('a worktree row knows its project, whether it is the primary one, and whether it is a plain folder', () => {
  const rows = [
    worktree('p', '/r/p', { name: 'main' }),
    worktree('p', '/r/p-feat', { name: 'feat', isMain: false, parentId: 'p::/r/p' }),
    worktree('p', '/r/p-sub', { name: 'sub', isMain: false, parentId: 'p::/r/p-feat' })
  ]
  const [project] = buildTree([repo('p', '/r/p')], rows, HOME)
  const main = findNode([project], 'p::/r/p')
  const feat = findNode([project], 'p::/r/p-feat')
  const sub = findNode([project], 'p::/r/p-sub')
  assert.deepEqual([main?.repoId, main?.primary, main?.folder], ['p', true, false])
  assert.deepEqual([feat?.repoId, feat?.primary, feat?.folder], ['p', false, false])
  assert.deepEqual([sub?.primary, feat?.children.length], [false, 1])
})

test('a single-worktree project row carries the same fields; containers carry none', () => {
  const nodes = buildTree([repo('p', '/r/p'), repo('q', '/r/q')], [worktree('p', '/r/p'), worktree('q', '/r/q'), worktree('q', '/r/q2', { isMain: false, name: 'x' })], HOME)
  const single = nodes.find((node) => node.key === 'repo:p')
  const several = nodes.find((node) => node.key === 'repo:q')
  assert.deepEqual([single?.repoId, single?.primary, single?.folder], ['p', true, false])
  assert.deepEqual([several?.repoId, several?.primary, several?.folder, several?.workspaceId], [null, false, false, null])
})

test('a folder project’s root is primary and a folder; a folder workspace below it is deletable but still a folder', () => {
  const rows = [
    worktree('f', '/r/f', { name: 'f', branch: null }),
    worktree('f', '/r/f/sub', { name: 'sub', branch: null, isMain: false, parentId: 'f::/r/f' })
  ]
  const [project] = buildTree([repo('f', '/r/f', 'folder')], rows, HOME)
  const root = findNode([project], 'f::/r/f')
  const sub = findNode([project], 'f::/r/f/sub')
  assert.deepEqual([root?.primary, root?.folder], [true, true])
  assert.deepEqual([sub?.primary, sub?.folder], [false, true])
})

test('an archived worktree is not in the tree, so it has no row and no menu', () => {
  const rows = [worktree('p', '/r/p'), worktree('p', '/r/p-old', { name: 'old', isMain: false, archived: true })]
  const [project] = buildTree([repo('p', '/r/p')], rows, HOME)
  assert.equal(findNode([project], 'p::/r/p-old'), undefined)
})
