import { assert, test } from 'orca/testing'
import { mapStatus, parseCliWorktree, parseStatusRow, withStatus, type AgentReport, type StatusReport } from './parse'

const NOW = 1_800_000_000_000

function agent(state: string | null, since: number | null = NOW - 60_000, interrupted = false): AgentReport {
  return { state, interrupted, since }
}

function report(agents: AgentReport[], fields: Partial<StatusReport> = {}): StatusReport {
  return { rollup: 'active', unread: false, lastActivityAt: null, agents, ...fields }
}

test('blocked, waiting, permission, failed and interrupted all mean needs you', () => {
  for (const state of ['blocked', 'waiting', 'permission', 'failed', 'interrupted']) {
    assert.equal(mapStatus(report([agent(state)])).status, 'needs')
  }
  assert.equal(mapStatus(report([agent('done', NOW, true)], { unread: true })).status, 'needs')
  for (const rollup of ['permission', 'failed', 'interrupted']) {
    assert.equal(mapStatus(report([], { rollup })).status, 'needs')
  }
})

test('the most urgent agent wins: needs, then working, then done, then idle', () => {
  const unread = { unread: true }
  assert.equal(mapStatus(report([agent('working'), agent('waiting'), agent('done')], unread)).status, 'needs')
  assert.equal(mapStatus(report([agent('done'), agent('working')], unread)).status, 'working')
  assert.equal(mapStatus(report([agent('done')], unread)).status, 'done')
  assert.equal(mapStatus(report([agent('done')])).status, 'idle')
})

test('done needs the worktree to be unread: reading it turns it idle', () => {
  assert.equal(mapStatus(report([agent('done')], { unread: true })).status, 'done')
  assert.equal(mapStatus(report([agent('done')], { unread: false })).status, 'idle')
})

test('a working roll-up counts even when no agent row says so', () => {
  assert.equal(mapStatus(report([], { rollup: 'working' })).status, 'working')
})

test('unconfirmed, monitoring, active, inactive and no agents are all idle', () => {
  for (const rollup of ['unconfirmed', 'monitoring', 'active', 'inactive']) {
    assert.equal(mapStatus(report([], { rollup, unread: true })).status, 'idle')
  }
  assert.equal(mapStatus(report([agent('unconfirmed')], { unread: true })).status, 'idle')
  assert.equal(mapStatus(report([agent(null)])).status, 'idle')
})

test('since is when the winning agents entered the state, the oldest of them', () => {
  const agents = [agent('waiting', 5000), agent('waiting', 3000), agent('working', 1000)]
  assert.deepEqual(mapStatus(report(agents)), { status: 'needs', since: 3000 })
  assert.deepEqual(mapStatus(report([agent('working', 9000), agent('done', 100)], { unread: true })), { status: 'working', since: 9000 })
  assert.deepEqual(mapStatus(report([agent('done', 700), agent('done', 400)], { unread: true })), { status: 'done', since: 400 })
})

test('since falls back to the last activity, and an idle worktree shows when its latest agent changed', () => {
  assert.deepEqual(mapStatus(report([agent('waiting', null)], { lastActivityAt: 42 })), { status: 'needs', since: 42 })
  assert.deepEqual(mapStatus(report([agent('done', 800), agent('done', 900)])), { status: 'idle', since: 900 })
  assert.deepEqual(mapStatus(report([], { lastActivityAt: 7 })), { status: 'idle', since: 7 })
  assert.deepEqual(mapStatus(report([])), { status: 'idle', since: null })
})

test('a ps row is read defensively, subagents included', () => {
  const row = parseStatusRow({
    worktreeId: 'r::/p',
    status: 'working',
    sidebarStatus: 'permission',
    unread: true,
    lastActivityAt: 99,
    agents: [
      {
        state: 'working',
        stateStartedAt: 10,
        mainAgent: { state: 'working', stateStartedAt: 20 },
        subagents: [{ state: 'blocked', stateStartedAt: 30 }, 'junk', null]
      },
      { state: 'done', stateStartedAt: 1, updatedAt: 2, interrupted: true },
      42
    ]
  })
  assert.deepEqual(row, {
    id: 'r::/p',
    report: {
      rollup: 'permission',
      unread: true,
      lastActivityAt: 99,
      agents: [
        { state: 'working', interrupted: false, since: 20 },
        { state: 'blocked', interrupted: false, since: 30 },
        { state: 'done', interrupted: true, since: 1 }
      ]
    }
  })
})

test('a malformed ps row is dropped, and missing fields have safe defaults', () => {
  assert.equal(parseStatusRow(null), null)
  assert.equal(parseStatusRow({ agents: [] }), null)
  assert.equal(parseStatusRow({ worktreeId: '' }), null)
  assert.deepEqual(parseStatusRow({ worktreeId: 'a', agents: 'nope', unread: 'yes', lastActivityAt: -4 }), {
    id: 'a',
    report: { rollup: null, unread: false, lastActivityAt: null, agents: [] }
  })
})

test('withStatus tags each worktree from its ps row, and a worktree without one is idle', () => {
  const base = parseCliWorktree({ id: 'r::/a', repoId: 'r', path: '/a', hostId: 'ssh-1' })
  const other = parseCliWorktree({ id: 'r::/b', repoId: 'r', path: '/b' })
  if (!base || !other) throw new Error('fixture did not parse')
  assert.equal(base.hostId, 'ssh-1')
  assert.equal(other.hostId, 'local')
  assert.equal(base.status, null)
  const tagged = withStatus([base, other], new Map([['r::/a', report([agent('blocked', 5)])]]))
  assert.deepEqual(tagged.map((w) => [w.status, w.statusSince]), [['needs', 5], ['idle', null]])
})
