import { assert, test } from 'orca/testing'
import type { TreeNode, WorktreeStatus } from '../types'
import {
  activeGuideKey,
  anyExpanded,
  chipCounts,
  containerKeys,
  focusedWorkspaceId,
  formatAge,
  migrateCollapsed,
  jumpPosition,
  navigate,
  needsHosts,
  needsKeys,
  nextNeeds,
  parseStatusFilter,
  pathTo,
  planJump,
  pressStatus,
  rollup,
  selectedStatuses,
  statusCounts,
  toggleStatus,
  visibleRows
} from './rows'

function node(key: string, children: TreeNode[] = [], fields: Partial<TreeNode> = {}): TreeNode {
  return {
    key,
    kind: children.length > 0 ? 'folder' : 'worktree',
    label: key,
    detail: null,
    path: `/${key}`,
    workspaceId: children.length > 0 ? null : `ws-${key}`,
    workspaceName: children.length > 0 ? null : key,
    branch: null,
    unread: false,
    hostId: null,
    hostKind: null,
    online: null,
    lastSeenAt: null,
    identityKey: null,
    status: null,
    statusSince: null,
    repoId: null,
    primary: false,
    folder: false,
    children,
    ...fields
  }
}

// work/
//   audio/
//     asr
//     tts
//   ana
// home
const tree = [node('work', [node('audio', [node('asr'), node('tts')]), node('ana')]), node('home')]
const keys = (rows: ReturnType<typeof visibleRows>): string[] => rows.map((row) => row.node.key)

test('rows follow the tree, with depth and the guides above each row', () => {
  const rows = visibleRows(tree, new Set())
  assert.deepEqual(keys(rows), ['work', 'audio', 'asr', 'tts', 'ana', 'home'])
  assert.deepEqual(
    rows.map((row) => [row.depth, row.ancestors.join('>')]),
    [[0, ''], [1, 'work'], [2, 'work>audio'], [2, 'work>audio'], [1, 'work'], [0, '']]
  )
})

test('a collapsed container hides what it holds', () => {
  const rows = visibleRows(tree, new Set(['audio']))
  assert.deepEqual(keys(rows), ['work', 'audio', 'ana', 'home'])
  assert.equal(rows[1].expanded, false)
  assert.equal(rows[1].expandable, true)
})

test('a filter shows matches with the folders above them, even collapsed ones', () => {
  assert.deepEqual(keys(visibleRows(tree, new Set(['work', 'audio']), 'TT')), ['work', 'audio', 'tts'])
  assert.deepEqual(keys(visibleRows(tree, new Set(), 'audio')), ['work', 'audio', 'asr', 'tts'])
  assert.deepEqual(keys(visibleRows(tree, new Set(), 'nothing')), [])
})

test('the highlighted guide is the selected row’s container, or its own when open', () => {
  const rows = visibleRows(tree, new Set())
  assert.equal(activeGuideKey(rows, 'asr'), 'audio')
  assert.equal(activeGuideKey(rows, 'audio'), 'audio')
  assert.equal(activeGuideKey(rows, 'home'), null)
  assert.equal(activeGuideKey(visibleRows(tree, new Set(['audio'])), 'audio'), 'work')
  assert.equal(activeGuideKey(rows, 'missing'), null)
})

test('arrow keys move like VS Code’s explorer', () => {
  const rows = visibleRows(tree, new Set())
  assert.deepEqual(navigate(rows, 'asr', 'down'), { selectedKey: 'tts', toggle: null })
  assert.deepEqual(navigate(rows, 'work', 'up'), { selectedKey: 'work', toggle: null })
  assert.deepEqual(navigate(rows, 'asr', 'left'), { selectedKey: 'audio', toggle: null })
  assert.deepEqual(navigate(rows, 'audio', 'left'), { selectedKey: 'audio', toggle: { key: 'audio', expanded: false } })
  assert.deepEqual(navigate(rows, 'audio', 'right'), { selectedKey: 'asr', toggle: null })
  assert.deepEqual(navigate(rows, 'home', 'left'), { selectedKey: 'home', toggle: null })
  assert.deepEqual(navigate(rows, null, 'down'), { selectedKey: 'work', toggle: null })
  assert.deepEqual(navigate(rows, 'asr', 'end'), { selectedKey: 'home', toggle: null })
  const closed = visibleRows(tree, new Set(['audio']))
  assert.deepEqual(navigate(closed, 'audio', 'right'), { selectedKey: 'audio', toggle: { key: 'audio', expanded: true } })
  assert.deepEqual(navigate([], 'x', 'down'), { selectedKey: null, toggle: null })
})

test('the focused workspace is matched by name and branch, only when unique', () => {
  const twins = [node('a', [], { workspaceName: 'main', branch: 'main' }), node('b', [], { workspaceName: 'main', branch: 'main' })]
  const named = [...twins, node('c', [], { workspaceName: 'fix', branch: 'fix/x' })]
  assert.equal(focusedWorkspaceId(named, { displayName: 'fix', branch: 'refs/heads/fix/x' }, null), 'ws-c')
  assert.equal(focusedWorkspaceId(named, { displayName: 'main', branch: 'main' }, null), null)
  assert.equal(focusedWorkspaceId(named, { displayName: 'main', branch: 'main' }, 'ws-b'), 'ws-b')
  assert.equal(focusedWorkspaceId(named, { displayName: 'main', branch: 'main' }, 'ws-c'), null)
  assert.equal(focusedWorkspaceId(named, null, 'ws-c'), null)
})

test('pathTo and containerKeys', () => {
  assert.deepEqual(pathTo(tree, (candidate) => candidate.key === 'tts'), ['work', 'audio'])
  assert.deepEqual(pathTo(tree, (candidate) => candidate.key === 'home'), [])
  assert.equal(pathTo(tree, () => false), null)
  assert.deepEqual(containerKeys(tree), ['work', 'audio'])
})

test('anyExpanded: open while at least one container is not collapsed', () => {
  assert.equal(anyExpanded(tree, new Set()), true)
  assert.equal(anyExpanded(tree, new Set(['work'])), true)
  assert.equal(anyExpanded(tree, new Set(['work', 'audio'])), false)
})

test('anyExpanded: stale collapsed keys are ignored, and leaves are not containers', () => {
  assert.equal(anyExpanded(tree, new Set(['work', 'audio', 'gone', 'home'])), false)
  assert.equal(anyExpanded([node('home')], new Set()), false)
  assert.equal(anyExpanded([], new Set()), false)
})

test('anyExpanded flips with the toggle: collapsing everything, then expanding everything', () => {
  const collapsedAll = new Set(containerKeys(tree))
  assert.equal(anyExpanded(tree, collapsedAll), false)
  assert.equal(anyExpanded(tree, new Set()), true)
})

// ---------------------------------------------------------------- agent status

function wt(key: string, status: WorktreeStatus, children: TreeNode[] = [], hostId = 'local'): TreeNode {
  return node(key, children, { kind: 'worktree', workspaceId: `ws-${key}`, workspaceName: key, status, hostId })
}

// work/
//   audio/
//     asr      needs
//     tts      working
//   ana        idle
// home         done
//   child      needs   (a worktree nested under home)
const statusTree: TreeNode[] = [
  node('work', [node('audio', [wt('asr', 'needs'), wt('tts', 'working')]), wt('ana', 'idle')]),
  wt('home', 'done', [wt('child', 'needs', [], 'ssh-1')])
]
const all = new Set<WorktreeStatus>(['needs', 'working', 'done', 'idle'])
const only = (...statuses: WorktreeStatus[]): ReadonlySet<WorktreeStatus> => new Set(statuses)

test('with every status selected nothing is filtered', () => {
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), '', all)), keys(visibleRows(statusTree, new Set())))
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), '', null)), keys(visibleRows(statusTree, new Set())))
})

test('a status filter keeps the matching worktrees with the containers above them', () => {
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), '', only('needs'))), ['work', 'audio', 'asr', 'home', 'child'])
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), '', only('working'))), ['work', 'audio', 'tts'])
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), '', only('idle'))), ['work', 'ana'])
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), '', only('done', 'idle'))), ['work', 'ana', 'home'])
})

test('a filter prunes inside a container even when every child of it survives', () => {
  // Both projects keep a worktree, but each loses its idle one.
  const two = [
    node('p1', [wt('a', 'needs'), wt('b', 'idle')], { kind: 'repo' }),
    node('p2', [wt('c', 'needs'), wt('d', 'idle')], { kind: 'repo' })
  ]
  const top = node('top', two)
  assert.deepEqual(keys(visibleRows([top], new Set(), '', only('needs'))), ['top', 'p1', 'a', 'p2', 'c'])
})

test('a worktree that holds others shows when only a child matches', () => {
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), '', only('needs'))).slice(-2), ['home', 'child'])
})

test('status and text filters both have to match; an ancestor’s label counts', () => {
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), 'asr', only('needs'))), ['work', 'audio', 'asr'])
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), 'asr', only('working'))), [])
  assert.deepEqual(keys(visibleRows(statusTree, new Set(), 'audio', only('working'))), ['work', 'audio', 'tts'])
})

test('filtering shows containers open without changing the stored collapse state', () => {
  const stored = new Set(['work', 'audio', 'home'])
  const rows = visibleRows(statusTree, stored, '', only('needs'))
  assert.deepEqual(keys(rows), ['work', 'audio', 'asr', 'home', 'child'])
  assert.equal(rows.every((row) => !row.expandable || row.expanded), true)
  assert.deepEqual([...stored], ['work', 'audio', 'home'])
  // Without a filter the stored state applies again.
  assert.deepEqual(keys(visibleRows(statusTree, stored, '', all)), ['work', 'home'])
  // The toggle follows the stored state: everything is still collapsed.
  assert.equal(anyExpanded(statusTree, stored), false)
})

test('a status filter leaves a childless container out, and a text-only filter still keeps one that matches', () => {
  const empty = node('empty', [], { kind: 'repo', workspaceId: null, workspaceName: null })
  assert.deepEqual(keys(visibleRows([empty], new Set(), '', only('needs'))), [])
  assert.deepEqual(keys(visibleRows([empty], new Set(), 'emp')), ['empty'])
})

test('counts cover every worktree, and a collapsed container rolls up only needs and working', () => {
  assert.deepEqual(statusCounts(statusTree), { needs: 2, working: 1, done: 1, idle: 1 })
  assert.deepEqual(rollup(statusTree[0]), { needs: 1, working: 1 })
  assert.deepEqual(rollup(statusTree[0].children[0]), { needs: 1, working: 1 })
  assert.deepEqual(rollup(statusTree[1]), { needs: 1, working: 0 })
})

test('the last selected status cannot be switched off', () => {
  assert.deepEqual([...toggleStatus(all, 'idle')].sort(), ['done', 'needs', 'working'])
  assert.deepEqual([...toggleStatus(only('needs'), 'working')].sort(), ['needs', 'working'])
  assert.deepEqual([...toggleStatus(only('needs'), 'needs')], ['needs'])
})

test('pressing a chip flips its status, and Option/Alt shows only that one', () => {
  assert.deepEqual([...pressStatus(all, 'done', false)].sort(), ['idle', 'needs', 'working'])
  assert.deepEqual([...pressStatus(only('needs'), 'done', false)].sort(), ['done', 'needs'])
  assert.deepEqual([...pressStatus(all, 'working', true)], ['working'])
  assert.deepEqual([...pressStatus(only('needs', 'done'), 'idle', true)], ['idle'])
  assert.deepEqual([...pressStatus(only('needs'), 'needs', false)], ['needs'], 'the last status stays on')
})

test('the stored filter is read defensively and listed in a fixed order', () => {
  assert.deepEqual(selectedStatuses(parseStatusFilter(['working', 'needs', 'bogus'])), ['needs', 'working'])
  assert.deepEqual(selectedStatuses(parseStatusFilter(undefined)), ['needs', 'working', 'done', 'idle'])
  assert.deepEqual(selectedStatuses(parseStatusFilter([])), ['needs', 'working', 'done', 'idle'])
  assert.deepEqual(selectedStatuses(parseStatusFilter('needs')), ['needs', 'working', 'done', 'idle'])
})

test('jump goes through the needs worktrees in tree order and wraps round', () => {
  const order = needsKeys(statusTree)
  assert.deepEqual(order, ['asr', 'child'])
  assert.equal(nextNeeds(order, null), 'asr')
  assert.equal(nextNeeds(order, 'asr'), 'child')
  assert.equal(nextNeeds(order, 'child'), 'asr')
  assert.equal(nextNeeds(order, 'gone'), 'asr')
  assert.equal(nextNeeds([], null), null)
  assert.deepEqual(jumpPosition(order, null), null)
  assert.deepEqual(jumpPosition(order, 'child'), { index: 2, total: 2 })
  assert.deepEqual(jumpPosition(order, 'gone'), null)
  assert.deepEqual(needsHosts(statusTree).sort(), ['local', 'ssh-1'])
})

test('jump opens the folders above its target and adds needs back to a filter that hid it', () => {
  const plan = planJump(statusTree, null, new Set(['work', 'audio', 'other']), only('working'), '')
  assert.equal(plan?.key, 'asr')
  assert.deepEqual([...(plan?.collapsed ?? [])], ['other'])
  assert.deepEqual([...(plan?.statuses ?? [])].sort(), ['needs', 'working'])
  assert.equal(plan?.text, '')
})

test('jump clears a text filter only when it would hide the target', () => {
  assert.equal(planJump(statusTree, null, new Set(), all, 'zzz')?.text, '')
  assert.equal(planJump(statusTree, null, new Set(), all, 'asr')?.text, 'asr')
  assert.equal(planJump(statusTree, 'asr', new Set(), all, 'asr')?.text, '')
  assert.equal(planJump([wt('a', 'idle')], null, new Set(), all, ''), null)
})

test('the age label uses the largest whole unit', () => {
  const now = 10 * 24 * 3_600_000
  assert.equal(formatAge(null, now), '')
  assert.equal(formatAge(now - 20_000, now), '<1m')
  assert.equal(formatAge(now - 3 * 60_000, now), '3m')
  assert.equal(formatAge(now - 90 * 60_000, now), '1h')
  assert.equal(formatAge(now - 49 * 3_600_000, now), '2d')
  assert.equal(formatAge(now + 5_000, now), '<1m')
})

// ---------------------------------------------------------------- hosts

function hostNode(id: string, children: TreeNode[], fields: Partial<TreeNode> = {}): TreeNode {
  return node(`host:${id}`, children, { kind: 'host', hostId: id, hostKind: 'ssh', online: true, workspaceId: null, workspaceName: null, ...fields })
}

function leaf(key: string, hostId: string, status: WorktreeStatus): TreeNode {
  return node(key, [], { hostId, status })
}

const hosted = [
  hostNode('local', [node('host:local/dir', [leaf('host:local/a', 'local', 'working')])], { hostKind: 'local' }),
  hostNode('env', [leaf('host:env/b', 'env', 'needs')], { hostKind: 'environment' })
]

test('a host collapses on its own and keeps that state while a filter is active', () => {
  const collapsed = new Set(['host:local'])
  assert.deepEqual(keys(visibleRows(hosted, collapsed)), ['host:local', 'host:env', 'host:env/b'])
  // The filter does not reopen the collapsed local host; the open `env` host has no match, so it says so.
  assert.deepEqual(keys(visibleRows(hosted, collapsed, 'a')), ['host:local', 'host:env', 'host:env/empty'])
  const folderCollapsed = new Set(['host:local/dir'])
  assert.deepEqual(keys(visibleRows(hosted, folderCollapsed, 'a')).slice(0, 3), ['host:local', 'host:local/dir', 'host:local/a'])
})

test('an open host whose worktrees are all filtered out says so, and a collapsed one stays a single row', () => {
  const rows = visibleRows(hosted, new Set(), 'nothing-matches-this')
  assert.deepEqual(keys(rows), ['host:local', 'host:local/empty', 'host:env', 'host:env/empty'])
  assert.equal(rows[1].node.kind, 'empty')
  assert.equal(rows[0].expandable, true, 'the chevron stays so the host can still be collapsed')
  const shut = visibleRows(hosted, new Set(['host:local', 'host:env']), 'nothing-matches-this')
  assert.deepEqual(keys(shut), ['host:local', 'host:env'])
  const byStatus = visibleRows(hosted, new Set(), '', new Set<WorktreeStatus>(['done']))
  assert.deepEqual(keys(byStatus), ['host:local', 'host:local/empty', 'host:env', 'host:env/empty'])
})

test('rows under an offline host are marked offline, and the host row itself is', () => {
  const down = [hostNode('gone', [leaf('host:gone/x', 'gone', 'needs')], { online: false }), hosted[0]]
  const rows = visibleRows(down, new Set())
  assert.deepEqual(rows.map((row) => row.offline), [true, true, false, false, false])
})

test('keyboard navigation includes host rows and skips the placeholder line', () => {
  const rows = visibleRows(hosted, new Set(), 'nothing-matches-this')
  assert.equal(navigate(rows, 'host:local', 'down').selectedKey, 'host:env')
  assert.equal(navigate(rows, 'host:env', 'up').selectedKey, 'host:local')
  assert.equal(navigate(rows, 'host:env', 'end').selectedKey, 'host:env')
  const open = visibleRows(hosted, new Set())
  assert.deepEqual(navigate(open, 'host:local/a', 'left').selectedKey, 'host:local/dir')
  assert.deepEqual(navigate(open, 'host:local', 'left').toggle, { key: 'host:local', expanded: false })
})

test('the collapse-all toggle counts hosts as containers', () => {
  assert.equal(anyExpanded(hosted, new Set(['host:local/dir', 'host:env'])), true, 'the local host itself is still open')
  assert.equal(anyExpanded(hosted, new Set(['host:local/dir', 'host:env', 'host:local'])), false)
  assert.deepEqual(containerKeys(hosted), ['host:local', 'host:local/dir', 'host:env'])
})

test('the attention bar counts online hosts only, and Jump goes to an online host first', () => {
  const mixed = [hostNode('gone', [leaf('host:gone/x', 'gone', 'needs')], { online: false }), ...hosted]
  assert.deepEqual(needsKeys(mixed), ['host:env/b'])
  assert.deepEqual(needsHosts(mixed), ['env'])
  const plan = planJump(mixed, null, new Set(['host:env']), new Set<WorktreeStatus>(['needs', 'working', 'done', 'idle']), '')
  assert.equal(plan?.key, 'host:env/b')
  assert.equal(plan?.collapsed.has('host:env'), false, 'Jump opens the host that holds the row')
})

test('chip counts cover online hosts only, whatever is collapsed, and never the filter', () => {
  const mixed = [
    hostNode('gone', [leaf('host:gone/x', 'gone', 'needs'), leaf('host:gone/y', 'gone', 'done')], { online: false }),
    hostNode('here', [node('host:here/dir', [leaf('host:here/a', 'here', 'needs'), leaf('host:here/b', 'here', 'idle')]), leaf('host:here/c', 'here', 'needs')]),
    hostNode('empty', [])
  ]
  assert.deepEqual(chipCounts(mixed), { needs: 2, working: 0, done: 0, idle: 1 })
  assert.deepEqual(chipCounts([]), { needs: 0, working: 0, done: 0, idle: 0 })
  // Hosts with no status at all (the no-status fallback) count nothing.
  assert.deepEqual(chipCounts([hostNode('plain', [node('host:plain/p')])]), { needs: 0, working: 0, done: 0, idle: 0 })
})

test('the focused workspace is never a paired server’s worktree, so the same name there is no clash', () => {
  const here = node('host:local/wt', [], { workspaceId: 'ws-1', workspaceName: 'main', branch: 'main' })
  const there = node('host:env/wt', [], { workspaceId: 'ws-2', workspaceName: 'main', branch: 'main' })
  const nodes = [hostNode('local', [here], { hostKind: 'local' }), hostNode('env', [there], { hostKind: 'environment' })]
  assert.equal(focusedWorkspaceId(nodes, { displayName: 'main', branch: 'main' }, null), 'ws-1')
})

test('stored collapse state migrates to the local host, keeping its values', () => {
  assert.deepEqual(migrateCollapsed(['dir:/a', 'repo:r', 'host:ssh-1/repo:r', 'dir:/a']), ['host:local/dir:/a', 'host:local/repo:r', 'host:ssh-1/repo:r'])
  assert.deepEqual(migrateCollapsed(migrateCollapsed(['dir:/a'])), ['host:local/dir:/a'])
})
